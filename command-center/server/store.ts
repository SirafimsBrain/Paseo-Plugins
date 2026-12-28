import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { CommandCategory, CommandDefinition, HistoryEntry } from "../shared/commands";

export function paseoHome(): string {
  const configured = process.env.PASEO_HOME;
  return configured && configured.trim().length > 0
    ? configured
    : path.join(os.homedir(), ".paseo");
}

const PLUGIN_ID = "command-center";

let configuredDataDir: string | null = null;

/** Legacy location used before Paseo 0.23.0; created lazily on first write. */
export function legacyStoreRoot(): string {
  return path.join(paseoHome(), "plugins", PLUGIN_ID);
}

function defaultDataDir(): string {
  return path.join(paseoHome(), "plugin-data", PLUGIN_ID);
}

/**
 * Where the plugin stores its JSON files. Paseo 0.23.0 passes `server.dataDir`
 * (`$PASEO_HOME/plugin-data/command-center`); when it is configured it wins,
 * otherwise the new location is used once it exists, else the legacy folder.
 */
export function storeRoot(): string {
  if (configuredDataDir !== null) return configuredDataDir;
  const next = defaultDataDir();
  return fs.existsSync(next) ? next : legacyStoreRoot();
}

function movePath(source: string, target: string): void {
  if (path.resolve(source) === path.resolve(target)) return;
  try {
    if (!fs.existsSync(source) || fs.existsSync(target)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      fs.renameSync(source, target);
    } catch {
      fs.cpSync(source, target, { recursive: true });
      fs.rmSync(source, { recursive: true, force: true });
    }
  } catch {
    // Leave the legacy data in place when it cannot be moved.
  }
}

const DATA_FILES = [
  "commands.json",
  "history.json",
  "categories.json",
  "agent-mcp.json",
  "schedules.json",
  "workspace-trust.json",
] as const;

/** Adopts `server.dataDir` and moves legacy data files into it once. */
export function configureDataDir(dataDir: string | undefined): void {
  if (!dataDir) return;
  configuredDataDir = dataDir;
  const legacy = legacyStoreRoot();
  for (const name of DATA_FILES) {
    movePath(path.join(legacy, name), path.join(dataDir, name));
  }
}

function commandsFile(): string {
  return path.join(storeRoot(), "commands.json");
}

function historyFile(): string {
  return path.join(storeRoot(), "history.json");
}

function categoriesFile(): string {
  return path.join(storeRoot(), "categories.json");
}

function writeJsonAtomic(target: string, value: unknown): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
  fs.renameSync(temp, target);
}

function readJsonArray<T>(target: string): T[] {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, "utf-8"));
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function loadCommands(): CommandDefinition[] {
  return readJsonArray<CommandDefinition>(commandsFile());
}

export function saveCommands(commands: CommandDefinition[]): void {
  writeJsonAtomic(commandsFile(), commands);
}

export function loadHistory(): HistoryEntry[] {
  return readJsonArray<HistoryEntry>(historyFile());
}

/**
 * Configurable history limit (plugin settings, default 50). Module-level so
 * both the executor and RPC handlers trim consistently; a lower setting is
 * enforced lazily on the next append or history list call.
 */
let historyLimit = 50;

export function setHistoryLimit(limit: number): void {
  if (Number.isFinite(limit)) historyLimit = Math.max(10, Math.min(500, Math.floor(limit)));
}

export function trimHistory(entries: HistoryEntry[]): HistoryEntry[] {
  return entries.length > historyLimit ? entries.slice(0, historyLimit) : entries;
}

export function appendHistory(entries: HistoryEntry[], entry: HistoryEntry): HistoryEntry[] {
  const next = [entry, ...entries].slice(0, historyLimit);
  writeJsonAtomic(historyFile(), next);
  return next;
}

export function clearHistoryStore(): void {
  try {
    fs.rmSync(historyFile(), { force: true });
  } catch {
    // Already gone.
  }
}

/** Applies the configured limit to the stored file immediately. */
export function enforceHistoryLimit(): void {
  const entries = loadHistory();
  const trimmed = trimHistory(entries);
  if (trimmed.length !== entries.length) {
    writeJsonAtomic(historyFile(), trimmed);
  }
}

/**
 * Category labels live in their own file so a command keep no stale labels:
 * the stored list is the single source of truth for the picker, and command
 * `category` values that are not in the list are surfaced as "orphan" via
 * `collectImplicitCategories` (e.g. after a manual edit of commands.json).
 */
export function loadCategories(): CommandCategory[] {
  const parsed: unknown = (() => {
    try {
      return JSON.parse(fs.readFileSync(categoriesFile(), "utf-8"));
    } catch {
      return [];
    }
  })();
  if (!Array.isArray(parsed)) return [];
  const seen = new Set<string>();
  const categories: CommandCategory[] = [];
  for (const item of parsed) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    const name = typeof record["name"] === "string" ? record["name"].trim() : "";
    if (name.length === 0 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    categories.push({
      name,
      sortKey: typeof record["sortKey"] === "string" ? record["sortKey"] : name.toLowerCase(),
    });
  }
  return categories;
}

export function saveCategories(categories: CommandCategory[]): void {
  writeJsonAtomic(categoriesFile(), categories);
}

/** Lowercased category names referenced by commands but missing from the store. */
export function collectImplicitCategories(commands: CommandDefinition[]): string[] {
  const stored = new Set(loadCategories().map((category) => category.sortKey));
  const implicit = new Set<string>();
  for (const command of commands) {
    const value = typeof command.category === "string" ? command.category.trim() : "";
    if (value.length > 0 && !stored.has(value.toLowerCase())) implicit.add(value.toLowerCase());
  }
  return [...implicit].sort();
}
