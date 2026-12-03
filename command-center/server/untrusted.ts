/**
 * Which workspaces on this host came from an untrusted source (0.15.6, §26.5 item 4).
 *
 * Paseo 0.19.0 exposes `untrusted` on the lifecycle workspace and worktree
 * snapshots — a workspace cut from a fork change request is attacker-influenced
 * content — but not on the per-agent hooks this plugin contributes through. The flag
 * is therefore *recorded* where Paseo hands it out and looked up when an agent opens:
 *
 *  - `workspace.create.after` → `{ workspace: { id, cwd, untrusted } }`
 *  - `worktree.create.after`  → `{ worktree: { path, untrusted } }`
 *
 * Why it matters here: `agent.open.before` adds the `command_center_run` tool and the
 * launch-only MCP servers of the last command that targeted the agent. Those servers
 * are the user's own configuration for their own projects; a third-party repository's
 * agent should not inherit them.
 *
 * An unknown workspace reads as *trusted*: the ledger only covers workspaces created
 * while the plugin was running, and treating every pre-existing workspace as
 * untrusted would strip orchestration from every agent. `skipUntrustedWorkspaces`
 * turns the gate off. Every failure degrades to "unknown", which is trusted.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

export interface TrustHint {
  workspaceId?: string | null;
  cwd?: string | null;
}

/** Paths and ids kept before the oldest entries are dropped. */
const MAX_PATHS = 2000;

interface Ledger {
  workspaces: Record<string, boolean>;
  paths: Record<string, boolean>;
}

let cached: Ledger | null = null;

function ledgerFile(): string {
  const home = process.env.PASEO_HOME ?? path.join(os.homedir(), ".paseo");
  return path.join(home, "plugins", "command-center", "workspace-trust.json");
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
    // A read-only or missing home must not break session opens.
  }
}

/** Records a workspace from `workspace.create.after`. */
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
 * True only when a record says the workspace is untrusted. An agent whose `cwd` sits
 * inside an untrusted worktree inherits the flag, because a provider's `cwd` is often
 * a package directory rather than the worktree root.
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
