import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Read-only view of the vault's own Obsidian settings (`.obsidian/`).
 *
 * The document tools refuse `.obsidian/` on purpose, so an agent could not
 * follow the vault's link format or new-note folder and the skill used to
 * assume wikilinks (0.34.0). This module is the one exception: it reads three
 * whitelisted keys from `app.json`, `templates.json` and `daily-notes.json`
 * and never returns the file text. The values are surfaced by
 * `obsidian_directories` as `vaultSettings`; nothing here is indexed, logged
 * or exposed as a tool path.
 */

export interface VaultSettings {
  /** Configuration folder that was read. */
  configFolder: string;
  /** `markdown` when `useMarkdownLinks` is true, else `wikilink`. */
  linkFormat: "wikilink" | "markdown";
  useMarkdownLinks: boolean;
  newLinkFormat: "shortest" | "relative" | "absolute";
  newFileLocation: "root" | "current" | "folder";
  newFileFolderPath: string | null;
  attachmentFolderPath: string | null;
  templatesFolder: string | null;
  dailyNotesFolder: string | null;
  dailyNotesFormat: string | null;
}

/** Keeps a config read bounded: these files are tiny in a normal vault. */
const MAX_CONFIG_BYTES = 512 * 1024;

const LINK_FORMATS = ["shortest", "relative", "absolute"] as const;
const NEW_FILE_LOCATIONS = ["root", "current", "folder"] as const;

function readJsonObject(root: string, configDir: string, name: string): Record<string, unknown> {
  const folder = path.join(root, configDir);
  const absolute = path.join(folder, name);
  try {
    const stat = fs.statSync(absolute);
    if (!stat.isFile() || stat.size > MAX_CONFIG_BYTES) return {};
    // The same symlink rule as the note boundary: a config file that points
    // outside the vault or outside the config folder is not read.
    const real = fs.realpathSync(absolute);
    const realFolder = fs.realpathSync(folder);
    const prefix = realFolder.endsWith(path.sep) ? realFolder : `${realFolder}${path.sep}`;
    if (!real.startsWith(prefix)) return {};
    const parsed = JSON.parse(fs.readFileSync(absolute, "utf-8")) as unknown;
    return typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    // A missing or unreadable file means "default", never an error for a tool.
    return {};
  }
}

function pick<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
): T {
  return typeof value === "string" && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim().slice(0, 200) : null;
}

/**
 * Reads the whitelisted settings of one vault, or `null` when `root` is not a
 * readable directory. A missing `.obsidian/` or file answers Obsidian's own
 * defaults instead of failing.
 */
export function readVaultSettings(root: string): VaultSettings | null {
  if (root.trim().length === 0) return null;
  try {
    if (!fs.statSync(root).isDirectory()) return null;
  } catch {
    return null;
  }
  const configDir = ".obsidian";
  const app = readJsonObject(root, configDir, "app.json");
  const templates = readJsonObject(root, configDir, "templates.json");
  const daily = readJsonObject(root, configDir, "daily-notes.json");
  const useMarkdownLinks = app.useMarkdownLinks === true;
  return {
    configFolder: configDir,
    linkFormat: useMarkdownLinks ? "markdown" : "wikilink",
    useMarkdownLinks,
    newLinkFormat: pick(app.newLinkFormat, LINK_FORMATS, "shortest"),
    newFileLocation: pick(app.newFileLocation, NEW_FILE_LOCATIONS, "root"),
    newFileFolderPath: stringOrNull(app.newFileFolderPath),
    attachmentFolderPath:
      typeof app.attachmentFolderPath === "string" ? app.attachmentFolderPath.trim().slice(0, 200) : "/",
    templatesFolder: stringOrNull(templates.folder),
    dailyNotesFolder: stringOrNull(daily.folder),
    dailyNotesFormat: stringOrNull(daily.format),
  };
}

/** One compact line for the `obsidian_directories` text answer. */
export function describeVaultSettings(settings: VaultSettings | null): string {
  if (settings === null) return "Vault settings: not readable (the directory does not exist or is not a vault).";
  const link = settings.useMarkdownLinks
    ? `Markdown links ([Note Name](Note%20Name.md)), format: ${settings.newLinkFormat}`
    : `wikilinks ([[Note Name]], [[Note Name|Alias]]), file name format: ${settings.newLinkFormat}`;
  const location =
    settings.newFileLocation === "folder"
      ? `folder ${settings.newFileFolderPath ?? "(not set)"}`
      : settings.newFileLocation;
  return (
    `Vault settings (read from ${settings.configFolder}/, read-only): internal links use ${link}; ` +
    `new notes go to ${location}; attachments go to ${settings.attachmentFolderPath ?? "/"}; ` +
    `templates folder: ${settings.templatesFolder ?? "none"}.`
  );
}
