import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { piAgentDir, piMcpPath, piMcpStatus, prunePiMcp, registerPiMcp, unregisterPiMcp } from "../server/pi-mcp";
import { mcpServerCommand } from "../server/mcp-launch";

/**
 * Pi reads user-level servers from `<agent-dir>/mcp.json` (0.28.25). The plugin
 * writes the same launch the other agent config files carry, keeps every other
 * server, honours the documented `PI_CODING_AGENT_DIR` override, and never
 * rewrites a file it cannot parse.
 */

let home = "";
const previousHome = process.env.HOME;
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const previousPaseoHome = process.env.PASEO_HOME;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "obb-pi-"));
  process.env.HOME = home;
  // Ownership checks resolve $PASEO_HOME; without this the real daemon home
  // makes the prune-by-path test depend on the shell's environment.
  process.env.PASEO_HOME = path.join(home, ".paseo");
  delete process.env.PI_CODING_AGENT_DIR;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  if (previousPaseoHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = previousPaseoHome;
  fs.rmSync(home, { recursive: true, force: true });
});

function makeAgentDir(): string {
  const dir = piAgentDir();
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readDocument(): { mcpServers?: Record<string, unknown> } {
  return JSON.parse(fs.readFileSync(piMcpPath(), "utf-8"));
}

describe("Pi MCP registration", () => {
  it("resolves ~/.pi/agent by default and honours PI_CODING_AGENT_DIR", () => {
    expect(piAgentDir()).toBe(path.join(home, ".pi", "agent"));
    process.env.PI_CODING_AGENT_DIR = "~/custom-pi";
    expect(piAgentDir()).toBe(path.join(home, "custom-pi"));
    process.env.PI_CODING_AGENT_DIR = path.join(home, "absolute-pi");
    expect(piAgentDir()).toBe(path.join(home, "absolute-pi"));
  });

  it("writes the stdio entry into mcp.json", () => {
    makeAgentDir();
    expect(registerPiMcp().ok).toBe(true);
    const entry = readDocument().mcpServers?.["obsidian-bridge"] as {
      command: string;
      args: string[];
    };
    expect(entry.command).toMatch(/node$/);
    expect(entry.args[0]).toMatch(/mcp-server\.js$/);
    const launch = mcpServerCommand();
    expect(piMcpStatus()).toMatchObject({
      detected: true,
      installed: true,
      upToDate: fs.existsSync(launch.args[0] ?? ""),
      error: null,
    });
  });

  it("preserves other servers and unrelated keys", () => {
    makeAgentDir();
    fs.writeFileSync(
      piMcpPath(),
      JSON.stringify({
        mcpServers: { memory: { command: "node", args: ["x.js"] } },
        theme: "dark",
      }),
      "utf-8",
    );
    registerPiMcp();
    const document = readDocument() as { theme?: string; mcpServers: Record<string, unknown> };
    expect(document.theme).toBe("dark");
    expect(Object.keys(document.mcpServers).sort()).toEqual(["memory", "obsidian-bridge"]);
  });

  it("reports an entry that points at an old install as outdated", () => {
    makeAgentDir();
    fs.writeFileSync(
      piMcpPath(),
      JSON.stringify({ mcpServers: { "obsidian-bridge": { command: "node", args: ["/gone.js"] } } }),
      "utf-8",
    );
    expect(piMcpStatus().upToDate).toBe(false);
    registerPiMcp();
    expect(piMcpStatus().args).toEqual(mcpServerCommand().args);
  });

  it("removes only its own entry", () => {
    makeAgentDir();
    fs.writeFileSync(
      piMcpPath(),
      JSON.stringify({ mcpServers: { memory: { command: "node", args: [] } } }),
      "utf-8",
    );
    registerPiMcp();
    expect(unregisterPiMcp().ok).toBe(true);
    expect(Object.keys(readDocument().mcpServers ?? {})).toEqual(["memory"]);
  });

  it("prunes an entry left under another name by a renamed version", () => {
    makeAgentDir();
    // Ownership follows the launch path into the plugin's own data directory,
    // which is how removal finds an entry whose key a rename changed.
    const ownedEntry = path.join(home, ".paseo", "plugins", "obsidian-bridge", "dist", "mcp-server.js");
    fs.writeFileSync(
      piMcpPath(),
      JSON.stringify({
        mcpServers: {
          "old-name": { command: "node", args: [ownedEntry] },
          memory: { command: "node", args: [] },
        },
      }),
      "utf-8",
    );
    const result = prunePiMcp();
    expect(result.error).toBeNull();
    expect(result.removed.length).toBe(1);
    expect(Object.keys(readDocument().mcpServers ?? {})).toEqual(["memory"]);
  });

  it("does nothing when Pi is not installed", () => {
    const result = registerPiMcp();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Pi is not installed/);
    expect(fs.existsSync(path.join(home, ".pi"))).toBe(false);
  });

  it("never overwrites a file it cannot parse", () => {
    makeAgentDir();
    const broken = "{ not json";
    fs.writeFileSync(piMcpPath(), broken, "utf-8");
    const result = registerPiMcp();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/left untouched/);
    expect(fs.readFileSync(piMcpPath(), "utf-8")).toBe(broken);
    expect(piMcpStatus().error).not.toBeNull();
  });
});
