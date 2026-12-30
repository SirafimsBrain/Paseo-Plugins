import * as fs from "node:fs";
import * as path from "node:path";
import { parseNote, type ParsedNote } from "./parse";
import { resolveVaultRoot, settingsKeyHint } from "./paths";

/**
 * Vault filesystem helpers: path validation, bounded walking with the
 * include/exclude rules, and path-safe reads.
 *
 * Every read goes through `resolveInsideVault`, so a tool argument can never
 * escape the vault or reach Obsidian's configuration directory — not lexically
 * and not through a symlink, because the target's `realpath` is compared with
 * the root's. The read and edit tools additionally accept only the extensions
 * in `allowedExtensions` (`.md` by default) and refuse dot entries.
 */

/** Files larger than this are skipped: they are attachments, not notes. */
export const MAX_NOTE_BYTES = 4 * 1024 * 1024;

export interface VaultCheck {
  path: string;
  exists: boolean;
  isDirectory: boolean;
  isObsidianVault: boolean;
  markdownFiles: number;
  capped: boolean;
  sample: string[];
  error: string | null;
}

/** Splits a comma-separated setting into trimmed, non-empty entries. */
export function splitList(value: string): string[] {
  return value
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
}

/**
 * Converts the small glob dialect used by the settings (`*`, `**`) to a regexp.
 *
 * A double-star segment followed by a slash means "at any depth, the root
 * included", the way gitignore reads it: `**` then `/secrets.md` has to match
 * `secrets.md` as well as `notes/secrets.md`. Matching only a nested path would
 * silently index the note the user excluded (0.31.28). A double star between
 * folders (`a`, `**`, `b`) also matches `a/b`, and a trailing double star keeps
 * its "everything below" meaning.
 */
export function globToRegExp(glob: string): RegExp {
  let pattern = "";
  for (let index = 0; index < glob.length; index += 1) {
    const char = glob[index];
    if (char === "*") {
      if (glob[index + 1] === "*") {
        if (glob[index + 2] === "/") {
          pattern += "(?:.*/)?";
          index += 2;
        } else {
          pattern += ".*";
          index += 1;
        }
      } else {
        pattern += "[^/]*";
      }
      continue;
    }
    if (char === "?") {
      pattern += "[^/]";
      continue;
    }
    pattern += char.replace(/[.+^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${pattern}$`);
}

/** True when a vault-relative path matches any exclude glob. */
export function isExcluded(relPath: string, excludeGlobs: string): boolean {
  const normalized = relPath.replace(/\\/g, "/");
  for (const glob of splitList(excludeGlobs)) {
    const candidate = glob.replace(/\\/g, "/");
    if (candidate.endsWith("/**")) {
      const prefix = candidate.slice(0, -3);
      if (normalized === prefix || normalized.startsWith(`${prefix}/`)) return true;
      continue;
    }
    if (globToRegExp(candidate).test(normalized)) return true;
  }
  return false;
}

/** True when a vault-relative path is inside one of the include folders. */
export function isIncluded(relPath: string, includeFolders: string): boolean {
  const folders = splitList(includeFolders).map((folder) =>
    folder.replace(/\\/g, "/").replace(/\/+$/, ""),
  );
  if (folders.length === 0) return true;
  const normalized = relPath.replace(/\\/g, "/");
  return folders.some((folder) => normalized === folder || normalized.startsWith(`${folder}/`));
}

export function isMarkdownPath(relPath: string): boolean {
  return /\.md$/i.test(relPath);
}

/** An Obsidian Base (`.base`, YAML): indexed and readable, never written (0.34.0). */
export function isBasePath(relPath: string): boolean {
  return /\.base$/i.test(relPath);
}

/** An Obsidian Canvas (`.canvas`, JSON Canvas 1.0): indexed for search, edited by `canvas_*` (0.34.0). */
export function isCanvasPath(relPath: string): boolean {
  return /\.canvas$/i.test(relPath);
}

/** Files the index scans: Markdown notes, Bases and Canvases (0.34.0). */
export function isIndexablePath(relPath: string): boolean {
  return isMarkdownPath(relPath) || isBasePath(relPath) || isCanvasPath(relPath);
}

/** Default document extensions: Markdown only, the format Obsidian is for. */
export const DEFAULT_DOCUMENT_EXTENSIONS = ".md";

/**
 * Extensions the read and edit tools accept, from the comma-separated setting.
 *
 * `md`, `.md` and `MD` all normalize to `.md`; duplicates and empty entries are
 * dropped. An empty setting falls back to `.md` rather than to "everything": a
 * cleared field must never open the whole directory to the tools.
 */
export function parseExtensionList(value: string): string[] {
  const source = typeof value === "string" ? value : "";
  const entries = source
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0 && entry !== "*" && entry !== ".*")
    .map((entry) => (entry.startsWith(".") ? entry : `.${entry}`))
    .filter((entry) => /^\.[a-z0-9_+-]+$/.test(entry));
  const unique = [...new Set(entries)];
  return unique.length > 0 ? unique : [DEFAULT_DOCUMENT_EXTENSIONS];
}

/**
 * True when a vault-relative path names a document the tools may read or edit.
 *
 * Two rules, both deliberate:
 *
 * - the file name must carry an extension from the allowlist (`.md` by default),
 *   so `notes/readme.txt` is refused unless the user added `.txt`;
 * - no path segment may start with `.`, so `.env`, `.git/config`,
 *   `.obsidian/workspace.json` and extensionless files such as `LICENSE` are
 *   never readable through a document tool, whatever the allowlist says. The
 *   configured directory may be a project checkout, and its configuration and
 *   secrets are not notes.
 */
export function isAllowedDocumentPath(
  relPath: string,
  allowedExtensions: string,
  options: { base?: boolean } = {},
): boolean {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\.\//, "").trim();
  if (normalized.length === 0) return false;
  const segments = normalized.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0) return false;
  if (segments.some((segment) => segment.startsWith("."))) return false;
  const base = segments[segments.length - 1];
  const dot = base.lastIndexOf(".");
  if (dot <= 0) return false;
  const extension = base.slice(dot).toLowerCase();
  if (options.base === true && extension === ".base") return true;
  return parseExtensionList(allowedExtensions).includes(extension);
}

/** Agent-facing refusal for a path the extension allowlist does not cover. */
export function extensionRefusal(relPath: string, allowedExtensions: string): string {
  const allowed = parseExtensionList(allowedExtensions).join(", ");
  return (
    `'${relPath}' is not a document this plugin reads: only ${allowed} files inside the ` +
    "configured directory are available. Dot files and configuration (`.env`, `.git/config`, " +
    "`.obsidian/…`) and extensionless files are never readable, whatever the allowlist says. " +
    `Ask the user to add the extension: ${settingsKeyHint("allowedExtensions", "the document extensions")} ` +
    "Use it only if this file is really part of the knowledge base."
  );
}

/**
 * Planning system directories, hidden from the document tools everywhere.
 *
 * `__history` holds revision snapshots and `_archive` holds archived subtrees;
 * both are planning bookkeeping, not knowledge. They are excluded from the
 * walk (so they never reach FTS, search, listings or counts), the file watcher
 * ignores changes inside them, and `obsidian_read` refuses such a path —
 * snapshots are read only through the planning tools.
 */
export const PLAN_SYSTEM_DIRS = ["__history", "_archive"] as const;

/** True when a vault-relative path has a planning system directory segment. */
export function isPlanSystemPath(relPath: string): boolean {
  const segments = relPath.replace(/\\/g, "/").split("/");
  return segments.some((segment) =>
    (PLAN_SYSTEM_DIRS as readonly string[]).includes(segment),
  );
}

/**
 * Walks the vault and returns vault-relative indexable paths — Markdown
 * notes, `.base` files and `.canvas` boards (0.34.0) — that pass the
 * include/exclude rules. Bounded by `limit` so a misconfigured path cannot
 * hang a tool call.
 */
export function walkMarkdown(
  root: string,
  options: { includeFolders: string; excludeGlobs: string; limit?: number },
): { files: string[]; capped: boolean } {
  const files: string[] = [];
  const limit = options.limit ?? 200_000;
  const stack: string[] = [""];
  let capped = false;

  while (stack.length > 0) {
    const relDir = stack.pop() ?? "";
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(path.join(root, relDir), { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      const rel = relDir.length === 0 ? entry.name : `${relDir}/${entry.name}`;
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (isPlanSystemPath(rel)) continue;
        if (isExcluded(`${rel}/`, options.excludeGlobs)) continue;
        stack.push(rel);
        continue;
      }
      if (!entry.isFile() || !isIndexablePath(rel)) continue;
      if (!isIncluded(rel, options.includeFolders)) continue;
      if (isExcluded(rel, options.excludeGlobs)) continue;
      files.push(rel);
      if (files.length >= limit) {
        capped = true;
        return { files, capped };
      }
    }
  }

  files.sort();
  return { files, capped };
}

/**
 * True when the directory looks like an Obsidian vault: it has its own
 * `.obsidian` folder, or it lives directly inside one (the plugin may be
 * pointed at a project directory rather than at the vault root).
 */
export function looksLikeVault(root: string): boolean {
  const resolved = resolveVaultRoot(root);
  if (resolved.length === 0) return false;
  for (const candidate of [resolved, path.dirname(resolved)]) {
    try {
      if (fs.statSync(path.join(candidate, ".obsidian")).isDirectory()) return true;
    } catch {
      // keep looking
    }
  }
  return false;
}

/** Validates a candidate vault path and reports what was found. */
export function checkVault(candidate: string, sampleLimit = 8): VaultCheck {
  const resolved = resolveVaultRoot(candidate);
  const result: VaultCheck = {
    path: resolved.length > 0 ? resolved : candidate,
    exists: false,
    isDirectory: false,
    isObsidianVault: false,
    markdownFiles: 0,
    capped: false,
    sample: [],
    error: null,
  };
  if (resolved.length === 0) {
    result.error = "Set the directory available to Paseo first.";
    return result;
  }
  try {
    const stat = fs.statSync(resolved);
    result.exists = true;
    result.isDirectory = stat.isDirectory();
    if (!result.isDirectory) {
      result.error = "The path is a file, not a directory.";
      return result;
    }
  } catch (cause) {
    result.error = cause instanceof Error ? cause.message : String(cause);
    return result;
  }

  result.isObsidianVault = looksLikeVault(resolved);

  const walk = walkMarkdown(resolved, {
    includeFolders: "",
    excludeGlobs: ".obsidian/**, .trash/**, .git/**, .smart-env/**",
    limit: 5_000,
  });
  result.markdownFiles = walk.files.length;
  result.capped = walk.capped;
  result.sample = walk.files.slice(0, sampleLimit);
  return result;
}

export interface VaultFilterPreview {
  ok: boolean;
  total: number;
  included: number;
  excluded: number;
  capped: boolean;
  sampleExcluded: string[];
  error: string | null;
}

/**
 * Counts what the include folders and exclude globs keep and drop (0.32.0).
 *
 * The settings screen asks this before it saves a pattern, because one glob can
 * remove a whole folder from search and the index says nothing about it. The
 * walk is the one the scanner uses, so the numbers match a scan of the same
 * directory.
 */
export function previewVaultFilters(
  candidate: string,
  options: {
    includeFolders: string;
    excludeGlobs: string;
    limit?: number;
    sampleLimit?: number;
  },
): VaultFilterPreview {
  const empty: VaultFilterPreview = {
    ok: false,
    total: 0,
    included: 0,
    excluded: 0,
    capped: false,
    sampleExcluded: [],
    error: null,
  };
  const root = resolveVaultRoot(candidate);
  if (root.length === 0) {
    return { ...empty, error: "Set the directory available to Paseo first." };
  }
  try {
    if (!fs.statSync(root).isDirectory()) {
      return { ...empty, error: "The path is a file, not a directory." };
    }
  } catch (cause) {
    return { ...empty, error: cause instanceof Error ? cause.message : String(cause) };
  }

  const walk = walkMarkdown(root, {
    includeFolders: "",
    excludeGlobs: "",
    limit: options.limit ?? 5_000,
  });
  let included = 0;
  const sampleExcluded: string[] = [];
  const sampleLimit = options.sampleLimit ?? 5;
  for (const rel of walk.files) {
    if (isIncluded(rel, options.includeFolders) && !isExcluded(rel, options.excludeGlobs)) {
      included += 1;
      continue;
    }
    if (sampleExcluded.length < sampleLimit) sampleExcluded.push(rel);
  }
  return {
    ok: true,
    total: walk.files.length,
    included,
    excluded: walk.files.length - included,
    capped: walk.capped,
    sampleExcluded,
    error: null,
  };
}

/** True when `target` is `directory` itself or lies below it. */
function insideDirectory(directory: string, target: string): boolean {
  const prefix = directory.endsWith(path.sep) ? directory : `${directory}${path.sep}`;
  return target === directory || target.startsWith(prefix);
}

/**
 * Real path of `absolute`, or of its nearest existing ancestor.
 *
 * A path that is about to be created does not exist yet, but its parent does —
 * resolving the parent catches a symlinked directory before anything is read
 * or written through it. `null` when no ancestor resolves (an unreadable root).
 */
function nearestRealPath(absolute: string): string | null {
  let current = absolute;
  while (true) {
    try {
      return fs.realpathSync(current);
    } catch {
      const parent = path.dirname(current);
      if (parent === current) return null;
      current = parent;
    }
  }
}

/**
 * Resolves a vault-relative path, refusing anything outside the vault.
 *
 * Containment is checked twice, because a lexical check alone is defeated by a
 * symlink: `notes/link.md -> ~/.ssh/id_rsa` is lexically inside the vault and
 * still reads a file outside it, and a role directory that is a symlink to
 * `~/somewhere` makes every write of that role land outside. So after the
 * lexical test, the resolved `realpath` of the target (or of its nearest
 * existing ancestor, for a note that does not exist yet) must still be inside
 * the resolved `realpath` of the root. When the root itself does not resolve,
 * the lexical answer stands — nothing can be read or written there anyway.
 */
export function resolveInsideVault(root: string, relPath: string): string | null {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "").trim();
  if (normalized.length === 0) return null;
  const rootResolved = path.resolve(root);
  const target = path.resolve(rootResolved, normalized);
  const prefix = rootResolved.endsWith(path.sep) ? rootResolved : `${rootResolved}${path.sep}`;
  if (!target.startsWith(prefix)) return null;
  const rel = path.relative(rootResolved, target).replace(/\\/g, "/");
  // The vault's configuration and trash are never notes, whatever the settings
  // or the extension allowlist say; the walk skips them too.
  if (rel === ".obsidian" || rel.startsWith(".obsidian/")) return null;

  const realRoot = nearestRealPath(rootResolved);
  if (realRoot !== null) {
    const realTarget = nearestRealPath(target);
    if (realTarget === null || !insideDirectory(realRoot, realTarget)) return null;
  }
  return target;
}

export interface ReadNoteResult {
  path: string;
  text: string;
  parsed: ParsedNote;
  truncated: boolean;
}

/**
 * Reads and parses a vault note. `heading` selects one section (case-insensitive
 * match on the heading text) instead of the whole note.
 */
export function readVaultNote(
  root: string,
  relPath: string,
  options: { heading?: string; maxBytes?: number; allowedExtensions?: string } = {},
): ReadNoteResult | { error: string } {
  // Boundary first, format second: a path above the directory is an escape, not
  // a file of the wrong type, and the refusal has to say so.
  const absolute = resolveInsideVault(root, relPath);
  if (!absolute) {
    return {
      error:
        `'${relPath}' is outside the vault — outside the configured directory, or leading ` +
        "outside it through a symlink — so it cannot be read. The plugin reads only what is " +
        "inside that one directory; nothing above it and nothing beside it is reachable.",
    };
  }
  const allowed = options.allowedExtensions ?? DEFAULT_DOCUMENT_EXTENSIONS;
  if (isCanvasPath(relPath)) {
    return {
      error:
        `'${relPath}' is an Obsidian canvas board. Read it with \`canvas_read\` (nodes, edges ` +
        "and a text summary); `obsidian_read` returns note and Base text only.",
    };
  }
  if (!isAllowedDocumentPath(relPath, allowed, { base: true })) {
    return { error: extensionRefusal(relPath, allowed) };
  }
  let stat: fs.Stats;
  try {
    stat = fs.statSync(absolute);
  } catch {
    return { error: `Note '${relPath}' does not exist.` };
  }
  if (!stat.isFile()) return { error: `'${relPath}' is not a file.` };
  const maxBytes = options.maxBytes ?? MAX_NOTE_BYTES;
  const truncated = stat.size > maxBytes;
  let text: string;
  try {
    text = fs.readFileSync(absolute, "utf-8");
  } catch (cause) {
    return { error: cause instanceof Error ? cause.message : String(cause) };
  }
  const parsed = parseNote(text.slice(0, maxBytes), relPath);

  const heading = options.heading?.trim();
  if (heading && heading.length > 0) {
    const section = sectionOf(parsed.body, heading);
    if (section === null) return { error: `Heading '${heading}' not found in '${relPath}'.` };
    return { path: relPath, text: section, parsed, truncated };
  }
  return { path: relPath, text: parsed.body, parsed, truncated };
}

/** Extracts the content under `heading` (including nested subsections). */
export function sectionOf(body: string, heading: string): string | null {
  const wanted = heading.trim().toLowerCase();
  const lines = body.split("\n");
  let start = -1;
  let level = 0;
  for (let index = 0; index < lines.length; index += 1) {
    const match = /^(#{1,6})\s+(.*?)\s*#*\s*$/.exec(lines[index]);
    if (!match) continue;
    if (match[2].trim().toLowerCase() === wanted) {
      start = index;
      level = match[1].length;
      break;
    }
  }
  if (start === -1) return null;
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index += 1) {
    const match = /^(#{1,6})\s+/.exec(lines[index]);
    if (match && match[1].length <= level) {
      end = index;
      break;
    }
  }
  return lines.slice(start, end).join("\n").trim();
}
