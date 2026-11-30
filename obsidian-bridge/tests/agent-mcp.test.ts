import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { agentMcpTarget, agentMcpTargets } from "../server/agent-mcp";

/**
 * Per-agent registration (0.29.25): each settings row registers or removes the
 * server in exactly one agent's config file. These tests pin the registry that
 * maps a row id to its writer, and that one row's action leaves every other
 * agent alone — the property the per-agent switches were added for.
 */

let home = "";
const previous = {
  HOME: process.env.HOME,
  XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
  PI_CODING_AGENT_DIR: process.env.PI_CODING_AGENT_DIR,
  KIMI_CODE_HOME: process.env.KIMI_CODE_HOME,
};

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "obb-agent-mcp-"));
  process.env.HOME = home;
  process.env.XDG_CONFIG_HOME = path.join(home, "xdg");
  delete process.env.PI_CODING_AGENT_DIR;
  delete process.env.KIMI_CODE_HOME;
});

afterEach(() => {
  for (const [key, value] of Object.entries(previous)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  fs.rmSync(home, { recursive: true, force: true });
});

/** Creates the config directories of all four agents. */
function installAll(): void {
  for (const dir of [
    path.join(home, "xdg", "opencode"),
    path.join(home, "xdg", "kilo"),
    path.join(home, ".cline"),
    path.join(home, ".pi", "agent"),
  ]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

describe("agent MCP registry", () => {
  it("lists every agent whose own config file can carry the server", () => {
    expect(agentMcpTargets().map((target) => `${target.id}:${target.label}`)).toEqual([
      "opencode:OpenCode",
      "kilo:Kilo",
      "cline:Cline",
      "pi:Pi",
    ]);
  });

  it("resolves a row id and refuses an unknown one", () => {
    expect(agentMcpTarget("opencode")?.label).toBe("OpenCode");
    expect(agentMcpTarget("pi")?.label).toBe("Pi");
    expect(agentMcpTarget("cursor")).toBeNull();
  });

  it("registers one agent without touching the others", () => {
    installAll();
    const opencode = agentMcpTarget("opencode");
    expect(opencode).not.toBeNull();
    expect(opencode!.register().ok).toBe(true);

    const statuses = Object.fromEntries(
      agentMcpTargets().map((target) => [target.id, target.status()]),
    );
    expect(statuses.opencode?.installed).toBe(true);
    expect(statuses.kilo?.installed).toBe(false);
    expect(statuses.cline?.installed).toBe(false);
    expect(statuses.pi?.installed).toBe(false);
  });

  it("removes only the entry of the row that was pressed", () => {
    installAll();
    for (const target of agentMcpTargets()) {
      expect(target.register().ok, target.id).toBe(true);
    }
    expect(agentMcpTarget("pi")!.unregister().ok).toBe(true);

    const statuses = Object.fromEntries(
      agentMcpTargets().map((target) => [target.id, target.status()]),
    );
    expect(statuses.pi?.installed).toBe(false);
    expect(statuses.opencode?.installed).toBe(true);
    expect(statuses.kilo?.installed).toBe(true);
    expect(statuses.cline?.installed).toBe(true);
  });

  it("refuses every agent that is not installed and creates nothing", () => {
    for (const id of ["opencode", "kilo", "cline", "pi"] as const) {
      const target = agentMcpTarget(id)!;
      const result = target.register();
      expect(result.ok, id).toBe(false);
      expect(result.error, id).toMatch(/is not installed/);
      expect(target.status().detected, id).toBe(false);
      expect(target.status().installed, id).toBe(false);
    }
    // No config directory and no config file was invented for any of them.
    expect(fs.existsSync(path.join(home, "xdg"))).toBe(false);
    expect(fs.existsSync(path.join(home, ".config"))).toBe(false);
    expect(fs.existsSync(path.join(home, ".cline"))).toBe(false);
    expect(fs.existsSync(path.join(home, ".pi"))).toBe(false);
  });

  it("reports a missing agent instead of creating its directory", () => {
    const pi = agentMcpTarget("pi")!;
    const result = pi.register();
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Pi is not installed/);
    expect(fs.existsSync(path.join(home, ".pi"))).toBe(false);
    expect(pi.status().detected).toBe(false);
  });
});
