import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";

/**
 * The standalone registration command, exercised as a user's shell runs it.
 *
 * The four config shapes are the ones the Paseo plugin's direct writers use
 * (server/opencode-mcp.ts, cline-mcp.ts, pi-mcp.ts); these tests pin them for a
 * standalone installation too.
 */

const root = path.resolve(__dirname, "..");
const script = path.join(root, "obsidian-bridge-register-mcp.sh");
const bases: string[] = [];

interface Sandbox {
  base: string;
  home: string;
  install: string;
  xdg: string;
  piDir: string;
  configs: {
    opencode: string;
    kilo: string;
    cline: string;
    pi: string;
  };
}

function sandbox(): Sandbox {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "ob-register-"));
  bases.push(base);
  const home = path.join(base, "home");
  const install = path.join(base, "install");
  const xdg = path.join(home, "xdg");
  const piDir = path.join(home, "pi-agent");
  const configs = {
    opencode: path.join(xdg, "opencode", "opencode.json"),
    kilo: path.join(xdg, "kilo", "kilo.jsonc"),
    cline: path.join(home, ".cline", "data", "settings", "cline_mcp_settings.json"),
    pi: path.join(piDir, "mcp.json"),
  };
  for (const file of Object.values(configs)) fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.mkdirSync(path.join(install, "dist"), { recursive: true });
  fs.writeFileSync(path.join(install, "dist", "mcp-server.js"), "// test server\n", "utf-8");
  return { base, home, install, xdg, piDir, configs };
}

function run(s: Sandbox, args: string[], invokedAs: string = script) {
  return spawnSync("bash", [invokedAs, ...args], {
    cwd: root,
    encoding: "utf-8",
    env: {
      ...process.env,
      HOME: s.home,
      XDG_CONFIG_HOME: s.xdg,
      PI_CODING_AGENT_DIR: s.piDir,
      OBSIDIAN_BRIDGE_HOME: s.install,
    },
  });
}

function readJson(file: string): Record<string, any> {
  return JSON.parse(fs.readFileSync(file, "utf-8")) as Record<string, any>;
}

afterEach(() => {
  for (const base of bases.splice(0)) fs.rmSync(base, { recursive: true, force: true });
});

describe("obsidian-bridge-register-mcp", () => {
  it("prints help without touching any config", () => {
    const s = sandbox();
    const result = run(s, ["--help"]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("unregister");
    expect(fs.existsSync(s.configs.opencode)).toBe(false);
  });

  it("reports all four agents as not installed when they have no entry", () => {
    const s = sandbox();
    const result = run(s, ["status"]);
    expect(result.status).toBe(0);
    for (const id of ["opencode", "kilo", "cline", "pi"]) {
      expect(result.stdout).toContain(`${id}:`);
      expect(result.stdout).toContain("installed=false");
    }
  });

  it("registers all four agents with the plugin's entry shapes and preserves other servers", () => {
    const s = sandbox();
    fs.writeFileSync(
      s.configs.opencode,
      JSON.stringify({ mcp: { other: { type: "local", command: ["x"] } }, theme: "dark" }) + "\n",
      "utf-8",
    );
    fs.writeFileSync(
      s.configs.cline,
      JSON.stringify({ mcpServers: { other: { transport: { type: "stdio", command: "x", args: [] } } } }) + "\n",
      "utf-8",
    );

    const result = run(s, ["register", "all"]);
    expect(result.status).toBe(0);
    const entry = path.join(s.install, "dist", "mcp-server.js");

    const opencode = readJson(s.configs.opencode);
    expect(opencode.theme).toBe("dark");
    expect(opencode.mcp.other).toBeDefined();
    expect(opencode.mcp["obsidian-bridge"]).toMatchObject({
      type: "local",
      enabled: true,
      timeout: 20000,
    });
    expect(Array.isArray(opencode.mcp["obsidian-bridge"].command)).toBe(true);
    expect(opencode.mcp["obsidian-bridge"].command[1]).toBe(entry);

    const kilo = readJson(s.configs.kilo);
    expect(kilo.mcp["obsidian-bridge"].command[1]).toBe(entry);

    const cline = readJson(s.configs.cline);
    expect(cline.mcpServers.other).toBeDefined();
    expect(cline.mcpServers["obsidian-bridge"].transport).toMatchObject({ type: "stdio" });
    expect(cline.mcpServers["obsidian-bridge"].transport.args).toEqual([entry]);

    const pi = readJson(s.configs.pi);
    expect(pi.mcpServers["obsidian-bridge"].args).toEqual([entry]);

    const after = run(s, ["status"]);
    expect(after.stdout).toContain("installed=true upToDate=true");
  });

  it("unregisters only its own entry and is a no-op when none exists", () => {
    const s = sandbox();
    expect(run(s, ["register", "pi"]).status).toBe(0);
    fs.writeFileSync(
      s.configs.pi,
      JSON.stringify({ mcpServers: { other: { command: "x", args: [] } } }) + "\n",
      "utf-8",
    );

    const first = run(s, ["unregister", "pi"]);
    expect(first.status).toBe(0);
    expect(readJson(s.configs.pi)).toEqual({ mcpServers: { other: { command: "x", args: [] } } });
    const second = run(s, ["unregister", "pi"]);
    expect(second.status).toBe(0);
    expect(second.stdout).toContain("not registered");
  });

  it("refuses a named agent whose runtime is not installed", () => {
    const s = sandbox();
    fs.rmSync(path.join(s.xdg, "kilo"), { recursive: true, force: true });
    const result = run(s, ["register", "kilo"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("Kilo is not installed");
    expect(fs.existsSync(s.configs.kilo)).toBe(false);
  });

  it("leaves an unparseable config file untouched", () => {
    const s = sandbox();
    const comment = '{ // comments are not JSON\n "mcp": {}\n}\n';
    fs.writeFileSync(s.configs.opencode, comment, "utf-8");
    const result = run(s, ["register", "opencode"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("cannot be parsed and is left untouched");
    expect(fs.readFileSync(s.configs.opencode, "utf-8")).toBe(comment);
  });

  it("resolves the installation through a symlink", () => {
    const s = sandbox();
    fs.copyFileSync(script, path.join(s.install, "obsidian-bridge-register-mcp.sh"));
    fs.chmodSync(path.join(s.install, "obsidian-bridge-register-mcp.sh"), 0o755);
    const link = path.join(s.base, "obsidian-bridge-register-mcp");
    fs.symlinkSync(path.join(s.install, "obsidian-bridge-register-mcp.sh"), link);

    const env = {
      ...process.env,
      HOME: s.home,
      XDG_CONFIG_HOME: s.xdg,
      PI_CODING_AGENT_DIR: s.piDir,
      OBSIDIAN_BRIDGE_HOME: "",
    };
    const result = spawnSync("bash", [link, "register", "opencode"], { cwd: root, encoding: "utf-8", env });
    expect(result.status).toBe(0);
    const entry = path.join(s.install, "dist", "mcp-server.js");
    expect(readJson(s.configs.opencode).mcp["obsidian-bridge"].command[1]).toBe(entry);
  });

  it("rejects an unknown agent id", () => {
    const s = sandbox();
    const result = run(s, ["register", "cursor"]);
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain("unknown agent: cursor");
  });
});
