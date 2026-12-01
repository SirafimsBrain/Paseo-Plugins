#!/usr/bin/env bash
# obsidian-bridge-register-mcp.sh — register the standalone obsidian-bridge MCP
# server in the config file of an agent runtime (OpenCode, Kilo, Cline, Pi).
#
# This mirrors the direct-registration writers in the Paseo plugin
# (server/opencode-mcp.ts, server/cline-mcp.ts, server/pi-mcp.ts) so a standalone
# installation gets the same entries the plugin's settings screen would write.
# The installer links this script into ~/.local/bin as
# `obsidian-bridge-register-mcp`; the script resolves its own real path, so the
# symlink and an explicit OBSIDIAN_BRIDGE_HOME both work.
#
# Linux is the primary target; macOS is expected to work; Windows is not
# supported by this script (use WSL).
set -euo pipefail

usage() {
  cat <<'EOF'
Register (or remove) the standalone Obsidian Bridge MCP server in an agent.

Usage:
  obsidian-bridge-register-mcp <status|register|unregister> [agent ...]

Agents (the same four the Paseo plugin registers directly):
  opencode   $XDG_CONFIG_HOME/opencode/opencode.json (or opencode.jsonc)
  kilo       $XDG_CONFIG_HOME/kilo/kilo.jsonc (or kilo.json)
  cline      ~/.cline/data/settings/cline_mcp_settings.json
  pi         $PI_CODING_AGENT_DIR/mcp.json (else ~/.pi/agent/mcp.json)
  all        every agent above (the default); runtimes that are not installed
             are skipped, not treated as an error

Examples:
  obsidian-bridge-register-mcp status
  obsidian-bridge-register-mcp register all
  obsidian-bridge-register-mcp register opencode pi
  obsidian-bridge-register-mcp unregister cline

Environment:
  OBSIDIAN_BRIDGE_HOME  Installation directory (default: the directory of the
                        real script behind the ~/.local/bin symlink).
  XDG_CONFIG_HOME       Config root for OpenCode and Kilo (default ~/.config).
  PI_CODING_AGENT_DIR   Pi's agent directory (default ~/.pi/agent).

Every other server in a config file is preserved. A file that cannot be parsed
as JSON is never rewritten. Restart or reload the agent after registering.
EOF
}

if [ "$#" -eq 0 ]; then
  usage
  exit 2
fi

action="$1"
shift
case "$action" in
  status | register | unregister) ;;
  -h | --help | help)
    usage
    exit 0
    ;;
  *)
    printf 'obsidian-bridge-register-mcp: unknown action: %s (see --help)\n' "$action" >&2
    exit 2
    ;;
esac

if ! command -v node >/dev/null 2>&1; then
  printf 'obsidian-bridge-register-mcp: node is not on PATH\n' >&2
  exit 1
fi

node - "$0" "$action" "$@" <<'NODE'
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const [invokedAs, action, ...requested] = process.argv.slice(2);
const NAME = "obsidian-bridge";
const TOOL_TIMEOUT_MS = 20000;

function fail(message) {
  process.stderr.write(`obsidian-bridge-register-mcp: ${message}\n`);
  process.exitCode = 1;
}

function expandHome(value) {
  const trimmed = (value ?? "").trim();
  if (trimmed === "~") return path.resolve(os.homedir());
  if (trimmed.startsWith("~/")) return path.resolve(os.homedir(), trimmed.slice(2));
  if (path.isAbsolute(trimmed)) return path.resolve(trimmed);
  return path.resolve(os.homedir(), trimmed);
}

/** The installation that owns this script (symlinks are resolved first). */
function installDir() {
  const configured = (process.env.OBSIDIAN_BRIDGE_HOME ?? "").trim();
  if (configured) return expandHome(configured);
  let real = path.resolve(invokedAs);
  try {
    real = fs.realpathSync(real);
  } catch {
    // A vanished script is reported by the entry check below.
  }
  const fromScript = path.dirname(real);
  if (fs.existsSync(path.join(fromScript, "dist", "mcp-server.js"))) return fromScript;
  const fallback = path.join(os.homedir(), ".agents", "obsidian-bridge-mcp");
  if (fs.existsSync(path.join(fallback, "dist", "mcp-server.js"))) return fallback;
  throw new Error(
    `cannot find dist/mcp-server.js (script: ${real}); pass OBSIDIAN_BRIDGE_HOME`,
  );
}

let home;
try {
  home = installDir();
} catch (cause) {
  fail(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
const entry = path.join(home, "dist", "mcp-server.js");
if (!fs.existsSync(entry)) {
  fail(`${entry} is missing; install the standalone server first`);
  process.exit(1);
}
const nodeBin = process.execPath;

function configBase() {
  const xdg = (process.env.XDG_CONFIG_HOME ?? "").trim();
  return xdg ? path.resolve(expandHome(xdg)) : path.join(os.homedir(), ".config");
}

const AGENTS = [
  {
    id: "opencode",
    label: "OpenCode",
    dir: () => path.join(configBase(), "opencode"),
    files: ["opencode.json", "opencode.jsonc"],
    section: "mcp",
    entry: () => ({ type: "local", command: [nodeBin, entry], enabled: true, timeout: TOOL_TIMEOUT_MS }),
  },
  {
    id: "kilo",
    label: "Kilo",
    dir: () => path.join(configBase(), "kilo"),
    files: ["kilo.jsonc", "kilo.json"],
    section: "mcp",
    entry: () => ({ type: "local", command: [nodeBin, entry], enabled: true, timeout: TOOL_TIMEOUT_MS }),
  },
  {
    id: "cline",
    label: "Cline",
    dir: () => path.join(os.homedir(), ".cline"),
    files: ["data/settings/cline_mcp_settings.json"],
    section: "mcpServers",
    entry: () => ({ transport: { type: "stdio", command: nodeBin, args: [entry] } }),
  },
  {
    id: "pi",
    label: "Pi",
    dir: () => expandHome(process.env.PI_CODING_AGENT_DIR || path.join(os.homedir(), ".pi", "agent")),
    files: ["mcp.json"],
    section: "mcpServers",
    entry: () => ({ command: nodeBin, args: [entry] }),
  },
];

function candidates(agent) {
  return agent.files.map((file) => path.join(agent.dir(), file));
}

/**
 * Same rule as the plugin: an existing parseable file wins, an unparseable one
 * is reported and left untouched, and with no candidates the first is created.
 */
function resolveTarget(agent) {
  const files = candidates(agent);
  const failures = [];
  for (const file of files) {
    if (!fs.existsSync(file)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"));
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        throw new Error("file is not a JSON object");
      }
      return { ok: true, file, document: parsed, exists: true };
    } catch (cause) {
      failures.push(`${file} (${cause instanceof Error ? cause.message : String(cause)})`);
    }
  }
  if (failures.length > 0) {
    return { ok: false, file: files[0], error: `${failures.join("; ")} cannot be parsed and is left untouched` };
  }
  return { ok: true, file: files[0], document: {}, exists: false };
}

function writeDocument(file, document) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const mode = fs.existsSync(file) ? fs.statSync(file).mode : undefined;
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    fs.writeFileSync(temp, `${JSON.stringify(document, null, 2)}\n`, "utf-8");
    if (mode !== undefined) fs.chmodSync(temp, mode);
    fs.renameSync(temp, file);
  } finally {
    fs.rmSync(temp, { force: true });
  }
}

function launchOf(agent, value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (agent.id === "opencode" || agent.id === "kilo") {
    if (typeof value.type !== "string" || !Array.isArray(value.command)) return null;
    return [String(value.command[0] ?? ""), value.command.slice(1).map(String)];
  }
  if (agent.id === "cline") {
    const transport = value.transport;
    if (!transport || typeof transport.command !== "string" || !Array.isArray(transport.args)) return null;
    return [transport.command, transport.args.map(String)];
  }
  if (typeof value.command !== "string" || !Array.isArray(value.args)) return null;
  return [value.command, value.args.map(String)];
}

function statusOf(agent) {
  const target = resolveTarget(agent);
  if (!target.ok) {
    return { ...target, detected: fs.existsSync(agent.dir()), installed: false, upToDate: null, launch: null };
  }
  const value = target.document[agent.section]?.[NAME];
  const launch = launchOf(agent, value);
  const upToDate = launch
    ? launch[0] === nodeBin && launch[1].length === 1 && launch[1][0] === entry && fs.existsSync(launch[1][0])
    : null;
  return {
    ok: true,
    file: target.file,
    document: target.document,
    exists: target.exists,
    detected: fs.existsSync(agent.dir()) || target.exists,
    installed: launch !== null,
    upToDate,
    launch,
  };
}

const targets = requested.length === 0 || (requested.length === 1 && requested[0] === "all")
  ? AGENTS
  : requested.map((id) => {
      const agent = AGENTS.find((candidate) => candidate.id === id);
      if (!agent) {
        fail(`unknown agent: ${id} (expected opencode, kilo, cline, pi or all)`);
        process.exit(1);
      }
      return agent;
    });

if (process.exitCode) process.exit(process.exitCode);

let errors = 0;
for (const agent of targets) {
  const explicit = requested.length > 0 && requested[0] !== "all";
  const missingRuntime = !fs.existsSync(agent.dir());
  if (action === "register" && missingRuntime) {
    if (explicit) {
      fail(`${agent.label} is not installed (${agent.dir()} is missing)`);
      errors += 1;
    } else {
      process.stdout.write(`skip ${agent.id}: runtime not installed (${agent.dir()})\n`);
    }
    continue;
  }

  const state = statusOf(agent);
  if (!state.ok) {
    fail(`${agent.label}: ${state.error}`);
    errors += 1;
    continue;
  }

  if (action === "status") {
    process.stdout.write(
      `${agent.id}: ${state.file} — detected=${state.detected} installed=${state.installed} ` +
        `upToDate=${state.upToDate === null ? "unknown" : state.upToDate}\n`,
    );
    continue;
  }

  if (action === "register") {
    try {
      const section = { ...(state.document[agent.section] ?? {}) };
      section[NAME] = agent.entry();
      writeDocument(state.file, { ...state.document, [agent.section]: section });
      process.stdout.write(`registered ${NAME} in ${state.file}\n`);
    } catch (cause) {
      fail(`${agent.label}: ${cause instanceof Error ? cause.message : String(cause)}`);
      errors += 1;
    }
    continue;
  }

  // unregister: a missing file is already clean; other servers are preserved.
  if (!state.exists || state.document[agent.section]?.[NAME] === undefined) {
    process.stdout.write(`not registered in ${state.file}\n`);
    continue;
  }
  try {
    const remaining = { ...state.document[agent.section] };
    delete remaining[NAME];
    const next = { ...state.document };
    if (Object.keys(remaining).length > 0) next[agent.section] = remaining;
    else delete next[agent.section];
    writeDocument(state.file, next);
    process.stdout.write(`unregistered ${NAME} from ${state.file}\n`);
  } catch (cause) {
    fail(`${agent.label}: ${cause instanceof Error ? cause.message : String(cause)}`);
    errors += 1;
  }
}

if (errors > 0) process.exit(1);
NODE
