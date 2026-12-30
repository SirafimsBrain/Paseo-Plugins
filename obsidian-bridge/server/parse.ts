import * as path from "node:path";
import { parse as parseYaml } from "yaml";

/**
 * Markdown/vault parsing.
 *
 * Everything here is derived from the file itself — no Obsidian process is
 * involved. That is what lets the index and the read path work with the app
 * closed (`__research.md` §7).
 */

/** One wikilink occurrence as written in a note. */
export interface ParsedLink {
  rawTarget: string;
  anchor: string | null;
  alias: string | null;
  kind: "link" | "embed";
}

export interface ParsedChunk {
  /** Heading path, `"Section › Subsection"`; `""` for the introduction. */
  heading: string;
  text: string;
  /**
   * Callout type of this chunk (`> [!warning]` → `"warning"`), or `null`. The
   * marker is already visible inside the chunk text; storing its type is what
   * lets a search hit say *what kind* of block answered.
   */
  callout?: string | null;
}

export interface ParsedNote {
  frontmatter: Record<string, unknown>;
  frontmatterRaw: string;
  body: string;
  title: string;
  headings: Array<{ level: number; text: string }>;
  tags: string[];
  aliases: string[];
  links: ParsedLink[];
  chunks: ParsedChunk[];
  /** Dataview inline fields (`key:: value`), by key (0.10.11). */
  inlineFields: Record<string, string[]>;
  wordCount: number;
}

/** Maximum characters in one chunk before it is split on paragraph boundaries. */
export const CHUNK_CHAR_LIMIT = 1200;

const FENCE = /^\s*(```|~~~)/;
const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const TAG = /(^|[\s([{,;:'"“])#([\p{L}\p{N}_/-]{1,64})/gu;
const WIKILINK = /(!?)\[\[([^\]|#]*)(?:#([^\]|]+))?(?:\|([^\]]+))?\]\]/g;
const CALLOUT = /^\s{0,3}(?:>\s*)+\[!([\p{L}\p{N}_-]+)\]/u;
/** `key:: value`, and Dataview's bracketed form `[key with spaces:: value]`. */
const INLINE_FIELD = /^\s*(?:\[([^\]]+?)\]|([\p{L}\p{N}_-]+))::\s*(.+?)\s*$/u;

/** Splits a note into frontmatter, its parsed keys and the body. */
export function splitFrontmatter(text: string): {
  raw: string;
  data: Record<string, unknown>;
  body: string;
} {
  const normalized = text.replace(/^\uFEFF/, "");
  if (!normalized.startsWith("---")) return { raw: "", data: {}, body: normalized };
  const match = /\n---[ \t]*(\r?\n|$)/.exec(normalized.slice(3));
  if (!match || match.index === undefined) return { raw: "", data: {}, body: normalized };
  const raw = normalized.slice(3, 3 + match.index).replace(/^\r?\n/, "");
  // Drop the blank lines that separate the closing `---` from the body, so a
  // note's first line is its first real line.
  const body = normalized
    .slice(3 + match.index + match[0].length)
    .replace(/^(?:[ \t]*\r?\n)+/, "");
  return { raw, data: parseYamlSubset(raw), body };
}

/**
 * Frontmatter as a mapping. The YAML parser keeps nested values intact
 * (`brief: {entryPoint, files, acceptance}`, `plan: [{id, title}]`,
 * `influences: [{target, status}]`), which is what a reader expects to see:
 * flattening or dropping a nested key made `obsidian_read` and
 * `obsidian_outline` disagree with the file on disk.
 *
 * A document the parser rejects (duplicate keys, broken indentation) falls back
 * to {@link parseYamlFlat}, so a malformed note still yields the flat fields the
 * index used before instead of losing its title and tags.
 */
export function parseYamlSubset(raw: string): Record<string, unknown> {
  if (raw.trim().length === 0) return {};
  try {
    const parsed = parseYaml(raw);
    if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // Fall back to the tolerant flat reader below.
  }
  return parseYamlFlat(raw);
}

/**
 * The fallback reader: `key: value` scalars, `[a, b]` inline lists and `- item`
 * block lists. It never throws, so a note with frontmatter the YAML parser
 * rejects still keeps its top-level fields.
 */
function parseYamlFlat(raw: string): Record<string, unknown> {
  const data: Record<string, unknown> = {};
  const lines = raw.split(/\r?\n/);
  let currentKey: string | null = null;
  let list: string[] | null = null;

  const flush = () => {
    if (currentKey && list) data[currentKey] = list;
    currentKey = null;
    list = null;
  };

  for (const line of lines) {
    const item = /^\s*-\s+(.*)$/.exec(line);
    if (item && currentKey) {
      list ??= [];
      list.push(unquote(item[1].trim()));
      continue;
    }
    const pair = /^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/.exec(line);
    if (!pair) continue;
    flush();
    const key = pair[1];
    const value = pair[2].trim();
    if (value.length === 0) {
      // A key with no inline value starts a block list (or is empty).
      currentKey = key;
      list = null;
      continue;
    }
    data[key] = parseScalar(value);
  }
  flush();
  return data;
}

function parseScalar(value: string): unknown {
  if (value.startsWith("[") && value.endsWith("]")) {
    return value
      .slice(1, -1)
      .split(",")
      .map((entry) => unquote(entry.trim()))
      .filter((entry) => entry.length > 0);
  }
  if (value === "true") return true;
  if (value === "false") return false;
  return unquote(value);
}

function unquote(value: string): string {
  if (value.length >= 2) {
    const first = value[0];
    const last = value[value.length - 1];
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return value.slice(1, -1);
    }
  }
  return value;
}

/** Removes fenced code blocks so tags/links inside code are not indexed. */
export function stripCodeBlocks(text: string): string {
  const out: string[] = [];
  let inFence = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (!inFence) out.push(line);
  }
  return out.join("\n");
}

export function extractHeadings(body: string): Array<{ level: number; text: string }> {
  const headings: Array<{ level: number; text: string }> = [];
  let inFence = false;
  for (const line of body.split("\n")) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = HEADING.exec(line);
    if (!match) continue;
    headings.push({ level: match[1].length, text: match[2].trim() });
  }
  return headings;
}

function asStringArray(value: unknown): string[] {
  if (typeof value === "string") {
    return value
      .split(",")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }
  if (Array.isArray(value)) {
    return value
      .filter((entry): entry is string => typeof entry === "string")
      .map((entry) => entry.trim())
      .filter((entry) => entry.length > 0);
  }
  return [];
}

/** Tags from frontmatter (`tags`, `tag`) and the body, normalized. */
export function extractTags(body: string, frontmatter: Record<string, unknown>): string[] {
  const tags = new Set<string>();
  const add = (raw: string) => {
    const tag = raw.trim().replace(/^#/, "").replace(/\/+$/, "");
    // Obsidian rejects purely numeric tags; matching it keeps noise out.
    if (tag.length === 0 || /^\d+$/.test(tag)) return;
    tags.add(tag.slice(0, 64));
  };
  for (const key of ["tags", "tag"]) {
    for (const entry of asStringArray(frontmatter[key])) add(entry);
  }
  const text = stripCodeBlocks(body);
  for (const match of text.matchAll(TAG)) add(match[2]);
  return [...tags];
}

export function extractLinks(body: string): ParsedLink[] {
  const links: ParsedLink[] = [];
  const text = stripCodeBlocks(body);
  for (const match of text.matchAll(WIKILINK)) {
    const rawTarget = match[2].trim();
    const anchor = match[3]?.trim() ?? null;
    const alias = match[4]?.trim() ?? null;
    if (rawTarget.length === 0 && anchor === null) continue;
    links.push({ rawTarget, anchor, alias, kind: match[1] === "!" ? "embed" : "link" });
  }
  return links;
}

/** Aliases that let `[[Some Alias]]` resolve to this note. */
export function extractAliases(frontmatter: Record<string, unknown>): string[] {
  return [...new Set([...asStringArray(frontmatter["aliases"]), ...asStringArray(frontmatter["alias"])])];
}

/**
 * Splits the body into chunks at headings (one chunk per section), keeping the
 * heading path so a result can cite `note.md § Section`. Oversized sections are
 * split on blank lines.
 */
/** First callout type in a chunk, lower-cased (`"warning"`), or `null`. */
export function extractCallout(text: string): string | null {
  let inFence = false;
  for (const line of text.split("\n")) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = CALLOUT.exec(line);
    if (match) return match[1].toLowerCase();
  }
  return null;
}

/**
 * Dataview inline fields (`key:: value`), collected per key.
 *
 * They are ordinary body text, so indexing already keeps them searchable; this
 * extraction is what makes them *readable as fields* by `obsidian_outline`.
 * Fenced code is skipped, and anything that is not a `key:: value` line is left
 * untouched.
 */
export function extractInlineFields(body: string): Record<string, string[]> {
  // A null-prototype record: a note is untrusted text, and a line such as
  // `__proto__:: value` must become an ordinary field instead of reaching
  // `Object.prototype` (which crashed the whole parse).
  const fields: Record<string, string[]> = Object.create(null) as Record<string, string[]>;
  let inFence = false;
  for (const line of body.split("\n")) {
    if (FENCE.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const match = INLINE_FIELD.exec(line);
    if (!match) continue;
    const key = (match[1] ?? match[2] ?? "").trim();
    const value = match[3].trim();
    if (key.length === 0 || value.length === 0) continue;
    const existing = fields[key];
    if (existing) existing.push(value);
    else fields[key] = [value];
  }
  return fields;
}

export function chunkNote(body: string): ParsedChunk[] {
  const lines = body.split("\n");
  const sections: Array<{ stack: string[]; lines: string[] }> = [{ stack: [], lines: [] }];
  const stack: string[] = [];
  let inFence = false;

  for (const line of lines) {
    if (FENCE.test(line)) inFence = !inFence;
    const match = !inFence ? HEADING.exec(line) : null;
    if (match) {
      const level = match[1].length;
      stack.length = Math.max(0, Math.min(stack.length, level - 1));
      stack[level - 1] = match[2].trim();
      sections.push({ stack: stack.slice(0, level), lines: [] });
      continue;
    }
    sections[sections.length - 1].lines.push(line);
  }

  const chunks: ParsedChunk[] = [];
  for (const section of sections) {
    const text = section.lines.join("\n").trim();
    if (text.length === 0) continue;
    const heading = section.stack.filter((entry) => entry !== undefined).join(" › ");
    for (const part of splitLongText(text)) {
      chunks.push({ heading, text: part, callout: extractCallout(part) });
    }
  }
  return chunks;
}

function splitLongText(text: string): string[] {
  if (text.length <= CHUNK_CHAR_LIMIT) return [text];
  const paragraphs = text.split(/\n{2,}/);
  const parts: string[] = [];
  let buffer = "";
  const flush = () => {
    if (buffer.trim().length > 0) parts.push(buffer.trim());
    buffer = "";
  };
  for (const paragraph of paragraphs) {
    if (paragraph.length > CHUNK_CHAR_LIMIT) {
      flush();
      for (let index = 0; index < paragraph.length; index += CHUNK_CHAR_LIMIT) {
        parts.push(paragraph.slice(index, index + CHUNK_CHAR_LIMIT));
      }
      continue;
    }
    if ((buffer + "\n\n" + paragraph).length > CHUNK_CHAR_LIMIT) flush();
    buffer = buffer.length === 0 ? paragraph : `${buffer}\n\n${paragraph}`;
  }
  flush();
  return parts.length > 0 ? parts : [text];
}

function titleOf(
  relPath: string,
  frontmatter: Record<string, unknown>,
  headings: Array<{ level: number; text: string }>,
): string {
  const fromFrontmatter = frontmatter["title"];
  if (typeof fromFrontmatter === "string" && fromFrontmatter.trim().length > 0) {
    return fromFrontmatter.trim();
  }
  const firstHeading = headings.find((heading) => heading.level === 1);
  if (firstHeading) return firstHeading.text;
  return path.basename(relPath).replace(/\.(?:md|base|canvas)$/i, "");
}

export function countWords(body: string): number {
  return body.split(/\s+/).filter((entry) => entry.length > 0).length;
}

function stringifyStructured(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  if (Array.isArray(value)) return value.map((entry) => stringifyStructured(entry)).join(", ");
  if (typeof value === "object" && value !== null) {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, entry]) => `${key}: ${stringifyStructured(entry)}`)
      .join("; ");
  }
  return "";
}

function pushStructuredChunk(chunks: ParsedChunk[], heading: string, text: string): void {
  const trimmed = text.trim();
  if (trimmed.length === 0) return;
  for (const part of splitLongText(trimmed)) chunks.push({ heading, text: part, callout: null });
}

/**
 * An Obsidian Base (`.base`, YAML): filters, formulas, properties, summaries
 * and views (0.34.0). The chunks make a base findable by its view names,
 * formula names and filter expressions; the body stays the raw YAML so
 * `obsidian_read` returns the file as Obsidian stores it.
 */
export function parseBaseNote(text: string, relPath: string): ParsedNote {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  let doc: unknown = null;
  try {
    doc = parseYaml(normalized);
  } catch {
    doc = null;
  }
  const record =
    typeof doc === "object" && doc !== null && !Array.isArray(doc)
      ? (doc as Record<string, unknown>)
      : null;
  const chunks: ParsedChunk[] = [];
  if (!record) {
    pushStructuredChunk(chunks, "", normalized);
  } else {
    const simple: Array<[string, unknown]> = [
      ["filters", record.filters],
      ["formulas", record.formulas],
      ["summaries", record.summaries],
      ["properties", record.properties],
    ];
    for (const [key, value] of simple) {
      if (value === undefined || value === null) continue;
      if (typeof value === "object" && !Array.isArray(value)) {
        const lines = Object.entries(value as Record<string, unknown>).map(
          ([name, entry]) => `${name}: ${stringifyStructured(entry)}`,
        );
        pushStructuredChunk(chunks, key, lines.join("\n"));
      } else {
        pushStructuredChunk(chunks, key, `${key}: ${stringifyStructured(value)}`);
      }
    }
    const views = Array.isArray(record.views) ? record.views : [];
    views.forEach((view, index) => {
      if (typeof view !== "object" || view === null) return;
      const entry = view as Record<string, unknown>;
      const name =
        typeof entry.name === "string" && entry.name.trim().length > 0
          ? entry.name.trim()
          : typeof entry.type === "string" && entry.type.trim().length > 0
            ? `${entry.type.trim()} ${index + 1}`
            : `view ${index + 1}`;
      const lines = Object.entries(entry)
        .filter(([key]) => key !== "name")
        .map(([key, value]) => `${key}: ${stringifyStructured(value)}`);
      pushStructuredChunk(chunks, `views › ${name}`, [`name: ${name}`, ...lines].join("\n"));
    });
  }
  const bodyText = chunks.map((chunk) => chunk.text).join("\n");
  return {
    frontmatter: {},
    frontmatterRaw: "",
    body: normalized,
    title: titleOf(relPath, {}, []),
    headings: [],
    tags: [],
    aliases: [],
    links: extractLinks(bodyText),
    chunks,
    inlineFields: {},
    wordCount: countWords(bodyText),
  };
}

function canvasNodeLabel(node: Record<string, unknown>): string {
  const type = typeof node.type === "string" ? node.type : "node";
  if (type === "text" && typeof node.text === "string") {
    const first = node.text
      .split("\n")
      .map((line) => line.replace(/^#{1,6}\s+/, "").trim())
      .find((line) => line.length > 0);
    if (first) return first.slice(0, 80);
  }
  if (type === "group" && typeof node.label === "string" && node.label.trim().length > 0) {
    return node.label.trim().slice(0, 80);
  }
  if (type === "file" && typeof node.file === "string") {
    return `${node.file}${typeof node.subpath === "string" ? node.subpath : ""}`.slice(0, 80);
  }
  if (type === "link" && typeof node.url === "string") return node.url.slice(0, 80);
  return typeof node.id === "string" ? node.id : type;
}

/**
 * An Obsidian Canvas (`.canvas`, JSON Canvas 1.0): node text, group labels,
 * file and link targets and edge labels become chunks, so a board is found by
 * what is written on it (0.34.0). The raw JSON stays the body; `canvas_read`
 * is the tool for reading the structure.
 */
export function parseCanvasNote(text: string, relPath: string): ParsedNote {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n");
  let doc: unknown = null;
  try {
    doc = JSON.parse(normalized);
  } catch {
    doc = null;
  }
  const record =
    typeof doc === "object" && doc !== null && !Array.isArray(doc)
      ? (doc as Record<string, unknown>)
      : null;
  const chunks: ParsedChunk[] = [];
  const textParts: string[] = [];
  if (!record) {
    pushStructuredChunk(chunks, "", normalized);
    textParts.push(normalized);
  } else {
    const nodes = Array.isArray(record.nodes) ? record.nodes : [];
    for (const node of nodes) {
      if (typeof node !== "object" || node === null) continue;
      const entry = node as Record<string, unknown>;
      const type = typeof entry.type === "string" ? entry.type : "node";
      const label = canvasNodeLabel(entry);
      let body = "";
      if (type === "text" && typeof entry.text === "string") body = entry.text;
      else if (type === "file" && typeof entry.file === "string") {
        body = `file: ${entry.file}${typeof entry.subpath === "string" ? entry.subpath : ""}`;
      } else if (type === "link" && typeof entry.url === "string") body = `link: ${entry.url}`;
      else if (type === "group") {
        body = [
          label,
          typeof entry.background === "string" ? `background: ${entry.background}` : "",
        ]
          .filter((part) => part.length > 0)
          .join("\n");
      }
      if (body.trim().length === 0) body = label;
      pushStructuredChunk(chunks, label, body);
      textParts.push(body, label);
    }
    const edges = Array.isArray(record.edges) ? record.edges : [];
    const edgeLines: string[] = [];
    for (const edge of edges) {
      if (typeof edge !== "object" || edge === null) continue;
      const entry = edge as Record<string, unknown>;
      const from = typeof entry.fromNode === "string" ? entry.fromNode : "?";
      const to = typeof entry.toNode === "string" ? entry.toNode : "?";
      const label = typeof entry.label === "string" && entry.label.trim().length > 0
        ? ` — ${entry.label.trim()}`
        : "";
      edgeLines.push(`${from} → ${to}${label}`);
    }
    if (edgeLines.length > 0) {
      pushStructuredChunk(chunks, "edges", edgeLines.join("\n"));
      textParts.push(edgeLines.join("\n"));
    }
  }
  const combined = textParts.join("\n");
  return {
    frontmatter: {},
    frontmatterRaw: "",
    body: normalized,
    title: titleOf(relPath, {}, []),
    headings: [],
    tags: extractTags(combined, {}),
    aliases: [],
    links: extractLinks(combined),
    chunks,
    inlineFields: {},
    wordCount: countWords(combined),
  };
}

/** Parses one vault file into everything the index needs. */
export function parseNote(text: string, relPath: string): ParsedNote {
  if (/\.base$/i.test(relPath)) return parseBaseNote(text, relPath);
  if (/\.canvas$/i.test(relPath)) return parseCanvasNote(text, relPath);
  const { raw, data, body } = splitFrontmatter(text);
  const headings = extractHeadings(body);
  return {
    frontmatter: data,
    frontmatterRaw: raw,
    body,
    title: titleOf(relPath, data, headings),
    headings,
    tags: extractTags(body, data),
    aliases: extractAliases(data),
    links: extractLinks(body),
    chunks: chunkNote(body),
    inlineFields: extractInlineFields(body),
    wordCount: countWords(body),
  };
}
