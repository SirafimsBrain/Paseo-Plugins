import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import * as process from "node:process";
import { mcpServerCommand } from "./mcp-launch";
import { isPluginOwnedLaunch } from "./owned-entry";

/**
 * Direct MCP registration for the Pi coding agent (0.28.25).
 *
 * Pi reads user-level servers from `<agent-dir>/mcp.json`, where `<agent-dir>`
 * is `~/.pi/agent` unless `PI_CODING_AGENT_DIR` moves it (the variable is the
 * documented override, so it is honoured here rather than assumed). The file
 * uses the common MCP client shape:
 *
 * ```json
 * { "mcpServers": { "obsidian-bridge": { "command": "node", "args": ["…"] } } }
 * ```
 *
 * Pi's own adapter is an extension, so a missing file is normal: the entry is
 * created next to whatever the user already has, every other server is
 * preserved, and a file that does not parse is reported instead of rewritten.
 */

export const PI_MCP_SERVER_NAME = "obsidian-bridge";

/**
 * Pi's agent directory: `$PI_CODING_AGENT_DIR`, else `~/.pi/agent`.
 *
 * A `~` value is resolved against the home directory, the same way the plugin
 * resolves a vault path; a relative value is resolved against the home
 * directory as well, because the plugin host's working directory is not the
 * user's idea of where Pi keeps its configuration.
 */
export function piAgentDir(): string {
  const configured = (process.env.PI_CODING_AGENT_DIR ?? "").trim();
  if (configured.length === 0) return path.join(os.homedir(), ".pi", "agent");
  if (configured === "~") return path.resolve(os.homedir());
  if (configured.startsWith("~/")) return path.resolve(os.homedir(), configured.slice(2));
  if (path.isAbsolute(configured)) return path.resolve(configured);
  return path.resolve(os.homedir(), configured);
}

/** Absolute path of Pi's user-level MCP file. */
export function piMcpPath(): string {
  return path.join(piAgentDir(), "mcp.json");
}

export interface PiMcpStatus {
  path: string;
  /** Pi's agent directory exists on this machine. */
  detected: boolean;
  installed: boolean;
  upToDate: boolean | null;
  command: string | null;
  args: string[] | null;
  /** Why the file could not be read, when it is present but unparseable. */
  error: string | null;
}

interface PiEntry {
  command?: unknown;
  args?: unknown;
}

interface PiDocument {
  mcpServers?: Record<string, unknown>;
}

type Loaded =
  | { ok: true; document: PiDocument; exists: boolean }
  | { ok: false; error: string };

function readDocument(target: string): Loaded {
  if (!fs.existsSync(target)) return { ok: true, document: {}, exists: false };
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(target, "utf-8"));
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
      throw new Error("file is not a JSON object");
    }
    return { ok: true, document: parsed as PiDocument, exists: true };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}

function writeDocument(target: string, document: PiDocument): void {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const mode = fs.existsSync(target) ? fs.statSync(target).mode : undefined;
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(document, null, 2)}\n`, "utf-8");
  if (mode !== undefined) fs.chmodSync(temp, mode);
  fs.renameSync(temp, target);
}

function fromEntry(entry: unknown): { command: string; args: string[] } | null {
  if (typeof entry !== "object" || entry === null || Array.isArray(entry)) return null;
  const record = entry as PiEntry;
  if (typeof record.command !== "string" || !Array.isArray(record.args)) return null;
  return { command: record.command, args: (record.args as unknown[]).map(String) };
}

function toEntry(launch: { command: string; args: string[] }): PiEntry {
  return { command: launch.command, args: launch.args };
}

function isCurrent(registered: { command: string; args: string[] }): boolean {
  const launch = mcpServerCommand();
  return (
    registered.command === launch.command &&
    registered.args.length === launch.args.length &&
    registered.args.every((value, index) => value === launch.args[index]) &&
    fs.existsSync(registered.args[0] ?? "")
  );
}

export function piMcpStatus(): PiMcpStatus {
  const target = piMcpPath();
  const detected = fs.existsSync(piAgentDir());
  const loaded = readDocument(target);
  if (!loaded.ok) {
    return {
      path: target,
      detected,
      installed: false,
      upToDate: null,
      command: null,
      args: null,
      error: loaded.error,
    };
  }
  const registered = fromEntry(loaded.document.mcpServers?.[PI_MCP_SERVER_NAME]);
  return {
    path: target,
    detected,
    installed: registered !== null,
    upToDate: registered === null ? null : isCurrent(registered),
    command: registered?.command ?? null,
    args: registered?.args ?? null,
    error: null,
  };
}

/** Adds (or refreshes) the entry, preserving every other server. */
export function registerPiMcp(): { ok: boolean; error: string | null } {
  const dir = piAgentDir();
  if (!fs.existsSync(dir)) {
    return { ok: false, error: `Pi is not installed (${dir} is missing)` };
  }
  const target = piMcpPath();
  const loaded = readDocument(target);
  if (!loaded.ok) {
    return { ok: false, error: `${target}: ${loaded.error}; the file is left untouched` };
  }
  try {
    const servers = {
      ...(loaded.document.mcpServers ?? {}),
      [PI_MCP_SERVER_NAME]: toEntry(mcpServerCommand()),
    };
    writeDocument(target, { ...loaded.document, mcpServers: servers });
    return { ok: true, error: null };
  } catch (cause) {
    return { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
  }
}

export interface PiRemoval {
  /** One human-readable line per removed registration. */
  removed: string[];
  error: string | null;
}

/** Removes every server `shouldRemove` selects; other servers are left untouched. */
function removeEntries(shouldRemove: (name: string, entry: unknown) => boolean): PiRemoval {
  const target = piMcpPath();
  const loaded = readDocument(target);
  if (!loaded.ok) return { removed: [], error: `${target}: ${loaded.error}` };
  if (!loaded.exists) return { removed: [], error: null };
  const servers = loaded.document.mcpServers;
  if (!servers) return { removed: [], error: null };
  const names = Object.keys(servers).filter((name) => shouldRemove(name, servers[name]));
  if (names.length === 0) return { removed: [], error: null };
  try {
    const remaining = { ...servers };
    for (const name of names) delete remaining[name];
    const next: PiDocument = { ...loaded.document };
    if (Object.keys(remaining).length > 0) next.mcpServers = remaining;
    else delete next.mcpServers;
    writeDocument(target, next);
    return {
      removed: names.map((name) => `Pi mcpServers.${name}: ${target}`),
      error: null,
    };
  } catch (cause) {
    return { removed: [], error: cause instanceof Error ? cause.message : String(cause) };
  }
}

/** Removes the entry by name; other servers are left untouched. */
export function unregisterPiMcp(): { ok: boolean; error: string | null } {
  const result = removeEntries((name) => name === PI_MCP_SERVER_NAME);
  return { ok: result.error === null, error: result.error };
}

/**
 * Removes this plugin's registrations by name or by launch path — the path test
 * catches an entry a renamed version left under its old name.
 */
export function prunePiMcp(): PiRemoval {
  return removeEntries((name, entry) => {
    if (name === PI_MCP_SERVER_NAME) return true;
    const launch = fromEntry(entry);
    return launch !== null && isPluginOwnedLaunch(launch.command, launch.args);
  });
}
