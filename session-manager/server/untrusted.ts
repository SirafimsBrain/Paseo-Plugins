/**
 * Which workspaces on this host came from an untrusted source (§27.7 item 5).
 *
 * Paseo 0.19.0 exposes `untrusted` on the lifecycle workspace and worktree
 * snapshots — but not on the per-agent hooks (`agent.open.before` /
 * `agent.create.before`), and not on the client SDK's workspace snapshot. The flag
 * therefore has to be *recorded* where Paseo hands it out and looked up later:
 *
 *  - `workspace.create.after` → `{ workspace: { id, cwd, untrusted } }`
 *  - `worktree.create.after`  → `{ worktree: { path, untrusted } }`
 *
 * The ledger lives in the plugin's own data directory. It is a hint, not a
 * security boundary: an unknown workspace reads as *trusted*, because guessing
 * "untrusted" for every workspace created before this ledger existed would block
 * export for everyone. A workspace the ledger knows to be untrusted is what the
 * panel warns about.
 *
 * Every failure (unreadable file, read-only home, malformed JSON) degrades to
 * "unknown", which is trusted — the same fail-open rule the rest of the plugin
 * applies to state it cannot prove.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface TrustHint {
  workspaceId?: string | null;
  cwd?: string | null;
}

/** A session opened deeper than `MAX_NESTED_LOOKUPS` directories below a known root
 * is treated as unrelated rather than scanned for. */
const MAX_PATHS = 2000;

interface Ledger {
  workspaces: Record<string, boolean>;
  paths: Record<string, boolean>;
}

let cached: Ledger | null = null;

function ledgerFile(): string {
  const home = process.env.PASEO_HOME ?? path.join(os.homedir(), ".paseo");
  return path.join(home, "plugins", "session-manager", "workspace-trust.json");
}

function load(): Ledger {
  if (cached !== null) return cached;
  try {
    const parsed = JSON.parse(fs.readFileSync(ledgerFile(), "utf8")) as Partial<Ledger>;
    cached = {
      workspaces:
        parsed.workspaces !== null && typeof parsed.workspaces === "object"
          ? parsed.workspaces
          : {},
      paths: parsed.paths !== null && typeof parsed.paths === "object" ? parsed.paths : {},
    };
  } catch {
    cached = { workspaces: {}, paths: {} };
  }
  return cached;
}

function persist(): void {
  const current = load();
  const keys = Object.keys(current.paths);
  if (keys.length > MAX_PATHS) {
    for (const key of keys.slice(0, keys.length - MAX_PATHS)) delete current.paths[key];
  }
  try {
    const file = ledgerFile();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(current), { mode: 0o600 });
  } catch {
    // A read-only or missing home must not break listing or export.
  }
}

/** Records a workspace from `workspace.create.after` / `workspace.archive.after`. */
export function recordWorkspaceTrust(workspace: {
  id: string;
  cwd: string;
  untrusted: boolean;
}): void {
  const current = load();
  current.workspaces[workspace.id] = workspace.untrusted;
  if (workspace.cwd) current.paths[path.resolve(workspace.cwd)] = workspace.untrusted;
  persist();
}

/** Records a worktree path from `worktree.create.after`. */
export function recordPathTrust(worktreePath: string, untrusted: boolean): void {
  if (!worktreePath) return;
  const current = load();
  current.paths[path.resolve(worktreePath)] = untrusted;
  persist();
}

/** Drops a workspace id after `workspace.archive.after`. */
export function forgetWorkspaceTrust(workspaceId: string): void {
  const current = load();
  if (!(workspaceId in current.workspaces)) return;
  delete current.workspaces[workspaceId];
  persist();
}

/**
 * True only when a record says the workspace is untrusted. A session opened in a
 * subdirectory of an untrusted worktree inherits the flag, because an agent's
 * `cwd` is often a package directory rather than the worktree root.
 */
export function isUntrusted(hint: TrustHint): boolean {
  const current = load();
  if (hint.workspaceId && current.workspaces[hint.workspaceId] === true) return true;
  if (!hint.cwd) return false;

  let resolved: string;
  try {
    resolved = path.resolve(hint.cwd);
  } catch {
    return false;
  }
  for (const [candidate, untrusted] of Object.entries(current.paths)) {
    if (!untrusted) continue;
    if (resolved === candidate || resolved.startsWith(candidate + path.sep)) return true;
  }
  return false;
}

/** Test seam: drop the in-memory copy so the next read hits the file again. */
export function resetTrustCache(): void {
  cached = null;
}
