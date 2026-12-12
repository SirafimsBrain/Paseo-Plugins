import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import contribute from "../index.server";
import { memoryFlashClientSettings } from "../shared/settings";
import {
  checkConnection,
  clientStatus,
  conflictCheck,
  deleteConnection,
  listConnections,
  saveConnection,
} from "../shared/contracts";
import { saveConnection as persistConnection } from "../server/connections";
import {
  DEFAULT_AGENT_INSTRUCTIONS,
  renderAgentInstructions,
} from "../shared/agent-instructions";

/**
 * Server contribution tests: the agent.create hook is the heart of the
 * plugin, so it is exercised with a minimal fake PluginServerContext.
 * `PASEO_HOME` points at a temp directory for the connections file.
 */

interface FakeServer extends PluginServerContext {
  /** Calls an RPC handler registered through `server.handle`. */
  call<T>(name: string, input: unknown, context?: unknown): Promise<T>;
  /** Runs the `agent.create` before-hook over a fresh request. */
  runCreateHook(config: { provider?: string; mcpServers?: Record<string, unknown> }): Promise<{
    config: { provider?: string; mcpServers?: Record<string, unknown> };
  }>;
  /** Runs the `agent.session_open` before-hook over a fresh request. */
  runSessionOpenHook(
    request: Record<string, unknown>,
    context?: unknown,
  ): Promise<Record<string, unknown>>;
  setSettings(values: Record<string, unknown>): void;
  handlers: Map<string, (input: never, context: never) => unknown>;
}

/**
 * `paseo` stub for hook/RPC contexts: the repair RPC calls `reload()`, and a
 * hook context still carries the agent ref. Provider capability arrives on the
 * request (`capabilities`), not from this stub.
 */
function fakeContext(supportsMcpServers: boolean | null = true) {
  return {
    paseo: {
      agents: {
        ref: (agentId: string) => ({
          refresh: async () =>
            supportsMcpServers === null
              ? null
              : { agent: { id: agentId, capabilities: { supportsMcpServers } } },
          reload: async () => (supportsMcpServers === null ? null : { agent: { id: agentId } }),
        }),
      },
    },
    signal: new AbortController().signal,
  };
}

function createFakeServer(initial: Record<string, unknown>): FakeServer {
  const handlers = new Map<string, (input: never, context: never) => unknown>();
  const hooks = new Map<string, (input: never, context: never) => unknown>();
  let settingsState: { status: "ready"; revision: string; values: Record<string, unknown> } = {
    status: "ready",
    revision: "1",
    values: initial,
  };

  const server = {
    registerSettings() {
      return {
        async read() {
          return settingsState;
        },
        subscribe() {
          return () => {};
        },
      };
    },
    handle(contract: { name: string }, handler: (input: never, context: never) => unknown) {
      handlers.set(contract.name, handler);
    },
    addHook(name: string, handler: (input: never, context: never) => unknown) {
      hooks.set(name, handler);
      return () => {
        hooks.delete(name);
      };
    },
    on() {
      return () => {};
    },
    registerProvider() {},
    async call<T>(name: string, input: unknown, context?: unknown): Promise<T> {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`No handler registered for ${name}`);
      return (await handler(input as never, (context ?? fakeContext()) as never)) as T;
    },
    async runCreateHook(config: { provider?: string; mcpServers?: Record<string, unknown> }) {
      const hook = hooks.get("agent.create.before");
      if (!hook) throw new Error("agent.create.before hook not registered");
      const request = { config: { ...config } };
      const result = await hook({ request } as never, fakeContext() as never);
      return (result ?? request) as {
        config: { provider?: string; mcpServers?: Record<string, unknown> };
      };
    },
    async runSessionOpenHook(
      request: Record<string, unknown>,
      context?: unknown,
    ): Promise<Record<string, unknown>> {
      const hook = hooks.get("agent.open.before");
      if (!hook) throw new Error("agent.open.before hook not registered");
      // Paseo 0.21.1 always delivers `request.capabilities`; a case that needs a
      // provider without MCP support overrides `mcpServers` in the request.
      const withCapabilities = { capabilities: CAPABILITIES, ...request };
      const result = await hook({ request: withCapabilities } as never, (context ?? fakeContext()) as never);
      return (result ?? withCapabilities) as Record<string, unknown>;
    },
    setSettings(values: Record<string, unknown>) {
      settingsState = { status: "ready", revision: "2", values };
    },
    handlers,
  };
  return server as unknown as FakeServer;
}

/** Schema defaults, so the fake store behaves like the real one. */
function defaults(): Record<string, unknown> {
  return {
    injectIntoAgents: true,
    clientId: "",
    hostname: "",
    mcpServerName: "memory-flash",
    sendIdentityHeaders: true,
    agentInstructions: DEFAULT_AGENT_INSTRUCTIONS,
  };
}

let tempHome: string;
let previousHome: string | undefined;
let previousStateHome: string | undefined;
let previousServerUrl: string | undefined;

beforeEach(() => {
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-server-"));
  previousHome = process.env.PASEO_HOME;
  process.env.PASEO_HOME = tempHome;
  // The OpenCode service guard reads local state; keep it hermetic per test.
  previousStateHome = process.env.XDG_STATE_HOME;
  previousServerUrl = process.env.PASEO_OPENCODE_SERVER_URL;
  process.env.XDG_STATE_HOME = path.join(tempHome, "xdg-state");
  delete process.env.PASEO_OPENCODE_SERVER_URL;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = previousHome;
  if (previousStateHome === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = previousStateHome;
  if (previousServerUrl === undefined) delete process.env.PASEO_OPENCODE_SERVER_URL;
  else process.env.PASEO_OPENCODE_SERVER_URL = previousServerUrl;
  fs.rmSync(tempHome, { recursive: true, force: true });
});

/**
 * Writes a discovery file the way `opencode serve --service` does and points
 * `XDG_STATE_HOME` at it, so the hooks see a shared OpenCode v2 service.
 */
/** Writes provider settings into the daemon config the way Paseo stores them. */
function useProviderSettingsEnv(env: Record<string, string>): void {
  fs.writeFileSync(
    path.join(tempHome, "config.json"),
    JSON.stringify({ version: 1, agents: { providers: { opencode: { env } } } }),
  );
}

function useSharedOpenCodeService(): void {
  const dir = path.join(tempHome, "xdg-state", "opencode");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "service.json"),
    JSON.stringify({ version: "2.2.5", url: "http://127.0.0.1:37999", pid: process.pid }),
  );
}

function addConnection(input: { id?: string; label: string; url: string; secret: string; enabled?: boolean }): string {
  const result = persistConnection({
    id: input.id ?? "",
    label: input.label,
    url: input.url,
    secret: input.secret,
    enabled: input.enabled ?? true,
  });
  return result.id;
}

describe("agent.create hook", () => {
  it("injects a single enabled connection as an HTTP MCP server", async () => {
    addConnection({ label: "office", url: "http://100.64.0.2:8787/mcp", secret: "mf_live_aaa" });
    const server = createFakeServer({ ...defaults(), hostname: "studio-laptop" });
    const cleanup = contribute(server);

    const request = await server.runCreateHook({});
    const servers = request.config.mcpServers ?? {};
    expect(Object.keys(servers)).toEqual(["memory-flash"]);
    const config = servers["memory-flash"] as {
      type: string;
      url: string;
      headers: Record<string, string>;
      alwaysLoad: boolean;
    };
    expect(config.type).toBe("http");
    expect(config.url).toBe("http://100.64.0.2:8787/mcp");
    expect(config.headers.Authorization).toBe("Bearer mf_live_aaa");
    expect(config.alwaysLoad).toBe(true);
    // Identity headers carry the host name from settings and a generated UUID.
    expect(config.headers["X-Memory-Flash-Host"]).toBe("studio-laptop");
    expect(config.headers["X-Memory-Flash-Client-Id"]).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
    cleanup();
  });

  it("uses the pinned client UUID from settings", async () => {
    addConnection({ label: "office", url: "http://100.64.0.2:8787/mcp", secret: "mf_live_aaa" });
    const pinned = "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee";
    const server = createFakeServer({ ...defaults(), clientId: pinned, hostname: "laptop" });
    const cleanup = contribute(server);

    const request = await server.runCreateHook({});
    const config = (request.config.mcpServers?.["memory-flash"] ?? {}) as {
      headers: Record<string, string>;
    };
    expect(config.headers["X-Memory-Flash-Client-Id"]).toBe(pinned);
    expect(config.headers["X-Memory-Flash-Host"]).toBe("laptop");
    cleanup();
  });

  it("keeps the same generated UUID across agents", async () => {
    addConnection({ label: "office", url: "http://100.64.0.2:8787/mcp", secret: "mf_live_aaa" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const first = await server.runCreateHook({});
    const second = await server.runCreateHook({});
    const header = (key: string) =>
      ((first.config.mcpServers?.["memory-flash"] ?? {}) as { headers: Record<string, string> })
        .headers[key];
    expect(header("X-Memory-Flash-Client-Id")).toBe(
      ((second.config.mcpServers?.["memory-flash"] ?? {}) as { headers: Record<string, string> })
        .headers["X-Memory-Flash-Client-Id"],
    );
    cleanup();
  });

  it("suffixes names when several connections are enabled", async () => {
    const first = addConnection({ label: "a", url: "http://a:8787/mcp", secret: "mf_live_a" });
    addConnection({ label: "b", url: "http://b:8787/mcp", secret: "mf_live_b" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({});
    const names = Object.keys(request.config.mcpServers ?? {});
    expect(names).toHaveLength(2);
    expect(names).toContain(`memory-flash-${first}`);
    cleanup();
  });

  it("skips disabled connections and preserves existing MCP servers", async () => {
    addConnection({ label: "on", url: "http://a:8787/mcp", secret: "mf_live_a" });
    addConnection({ label: "off", url: "http://b:8787/mcp", secret: "mf_live_b", enabled: false });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ mcpServers: { other: { type: "stdio" } } });
    const servers = request.config.mcpServers ?? {};
    expect(Object.keys(servers).sort()).toEqual(["memory-flash", "other"]);
    cleanup();
  });

  it("does nothing when injection is off or no connection exists", async () => {
    addConnection({ label: "a", url: "http://a:8787/mcp", secret: "mf_live_a" });
    const off = createFakeServer({ ...defaults(), injectIntoAgents: false });
    const offCleanup = contribute(off);
    expect((await off.runCreateHook({})).config.mcpServers).toBeUndefined();
    offCleanup();

    fs.rmSync(path.join(tempHome, "plugins", "memory-flash-client", "connections.json"), {
      force: true,
    });
    const on = createFakeServer(defaults());
    const onCleanup = contribute(on);
    expect((await on.runCreateHook({})).config.mcpServers).toBeUndefined();
    onCleanup();
  });

  it("omits the identity headers when the toggle is off", async () => {
    addConnection({ label: "a", url: "http://a:8787/mcp", secret: "mf_live_a" });
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);
    const request = await server.runCreateHook({});
    const headers = (request.config.mcpServers?.["memory-flash"] ?? {}) as {
      headers: Record<string, string>;
    };
    expect(headers.headers["X-Memory-Flash-Client-Id"]).toBeUndefined();
    expect(headers.headers.Authorization).toBe("Bearer mf_live_a");
    cleanup();
  });
});

describe("RPC surface", () => {
  it("lists, saves and deletes connections without leaking secrets", async () => {
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const saved = await server.call<{ ok: boolean; id: string }>("memory-flash-client.connections-save", {
      connection: { id: "", label: "office", url: "100.64.0.2:8787", secret: "mf_live_supersecret", enabled: true },
    });
    expect(saved.ok).toBe(true);

    const listed = await server.call<{ connections: Array<Record<string, unknown>> }>(
      "memory-flash-client.connections",
      {},
    );
    expect(listed.connections).toHaveLength(1);
    expect(JSON.stringify(listed)).not.toContain("supersecret");

    const removed = await server.call<{ ok: boolean }>("memory-flash-client.connections-delete", {
      id: saved.id,
    });
    expect(removed.ok).toBe(true);
    cleanup();
  });

  it("reports the client status with connection counts", async () => {
    addConnection({ label: "a", url: "http://a:8787/mcp", secret: "mf_live_a" });
    addConnection({ label: "b", url: "http://b:8787/mcp", secret: "mf_live_b", enabled: false });
    const server = createFakeServer({ ...defaults(), hostname: "laptop" });
    const cleanup = contribute(server);

    const status = await server.call<{
      identityHost: string;
      totalConnections: number;
      enabledConnections: number;
      connectionsPath: string;
    }>("memory-flash-client.status", {});
    expect(status.identityHost).toBe("laptop");
    expect(status.totalConnections).toBe(2);
    expect(status.enabledConnections).toBe(1);
    expect(status.connectionsPath).toContain("memory-flash-client");
    cleanup();
  });

  it("reports a missing connection for the check RPC", async () => {
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    const result = await server.call<{ ok: boolean; error: string | null }>(
      "memory-flash-client.connections-check",
      { id: "nope" },
    );
    expect(result.ok).toBe(false);
    expect(result.error).toBe("Connection not found.");
    cleanup();
  });

  it("runs the coexistence check through the RPC", async () => {
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    const result = await server.call<{ conflict: boolean }>("memory-flash-client.conflict-check", {});
    expect(result.conflict).toBe(false);
    cleanup();
  });

  it("regenerates the client id and pins it in the injected config", async () => {
    addConnection({ label: "a", url: "http://a:8787/mcp", secret: "mf_live_a" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const before = await server.runCreateHook({});
    const idBefore = (
      (before.config.mcpServers?.["memory-flash"] ?? {}) as { headers: Record<string, string> }
    ).headers["X-Memory-Flash-Client-Id"];

    const regenerated = await server.call<{ clientId: string }>("memory-flash-client.regenerate-id", {});
    expect(regenerated.clientId).not.toBe(idBefore);

    const after = await server.runCreateHook({});
    const idAfter = (
      (after.config.mcpServers?.["memory-flash"] ?? {}) as { headers: Record<string, string> }
    ).headers["X-Memory-Flash-Client-Id"];
    expect(idAfter).toBe(regenerated.clientId);
    cleanup();
  });
});

/** Writes the agent record where the daemon keeps it: `$PASEO_HOME/agents/<ws>/<id>.json`. */
function writeAgentRecord(agentId: string, mcpServers: Record<string, unknown> | null): void {
  const dir = path.join(tempHome, "agents", "workspace-one");
  fs.mkdirSync(dir, { recursive: true });
  const body: Record<string, unknown> = mcpServers === null ? {} : { config: { mcpServers } };
  fs.writeFileSync(path.join(dir, `${agentId}.json`), JSON.stringify(body));
}

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** `request.capabilities` — 0.21.1 delivers the provider's effective answers. */
const CAPABILITIES = {
  tools: true,
  disabledTools: [],
  appendSystemPrompt: true,
  mcpServers: true,
};

describe("agent.session_open injection (0.3.2)", () => {
  it("contributes the remote server on open when the saved config lacks it", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    const server = createFakeServer({ ...defaults(), hostname: "studio-laptop" });
    const cleanup = contribute(server);

    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    const servers = out.mcpServers as Record<string, Record<string, unknown>>;
    expect(Object.keys(servers)).toEqual(["memory-flash"]);
    expect(servers["memory-flash"]).toMatchObject({
      type: "http",
      url: "https://office.example/mcp",
      alwaysLoad: true,
      headers: {
        Authorization: "Bearer mf_live_aaa",
        "X-Memory-Flash-Host": "studio-laptop",
      },
    });
    const injectedHeaders = servers["memory-flash"].headers as Record<string, string>;
    expect(injectedHeaders["X-Memory-Flash-Client-Id"]).toMatch(uuid);
    // 0.7.0: the same open also carries one instruction for the session, naming
    // the server this open actually registered.
    expect(out.appendSystemPrompt).toEqual([
      renderAgentInstructions(DEFAULT_AGENT_INSTRUCTIONS, ["memory-flash"]),
    ]);
    cleanup();
  });

  it("appends no instruction when the setting is empty, the open is history or nothing is injected", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    const off = createFakeServer({ ...defaults(), agentInstructions: "" });
    const offCleanup = contribute(off);
    const offRequest = await off.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    expect(Object.keys(offRequest.mcpServers as object)).toEqual(["memory-flash"]);
    expect(offRequest.appendSystemPrompt).toBeUndefined();
    offCleanup();

    const history = createFakeServer(defaults());
    const historyCleanup = contribute(history);
    const historyRequest = await history.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "history",
      mcpServers: {},
    });
    expect(historyRequest.appendSystemPrompt).toBeUndefined();
    historyCleanup();

    // Injection off: the agent keeps no remote server and gets no instruction.
    const gated = createFakeServer({ ...defaults(), injectIntoAgents: false });
    const gatedCleanup = contribute(gated);
    const gatedRequest = await gated.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    expect(gatedRequest.appendSystemPrompt).toBeUndefined();
    gatedCleanup();
  });

  it("suffixes names with the connection id when several connections are enabled", async () => {
    const idA = addConnection({ label: "office-a", url: "https://a.example/mcp", secret: "sk-a" });
    const idB = addConnection({ label: "office-b", url: "https://b.example/mcp", secret: "sk-b" });
    writeAgentRecord("agent-1", {});
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);

    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    const servers = out.mcpServers as Record<string, Record<string, unknown>>;
    // Set equality: the ids carry random suffixes, so their order is not fixed.
    expect(Object.keys(servers).sort()).toEqual(
      [`memory-flash-${idA}`, `memory-flash-${idB}`].sort(),
    );
    expect(servers[`memory-flash-${idB}`].headers).toEqual({ Authorization: "Bearer sk-b" });
    cleanup();
  });

  it("leaves a name the saved configuration already owns alone (collision is a hard open failure)", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {
      "memory-flash": { type: "http", url: "https://old.example/mcp" },
    });
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);

    // The saved entry is launched by the host itself; re-contributing the same
    // name would abort the open with `collides with agent saved configuration`.
    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    expect(out.mcpServers).toEqual({});
    cleanup();
  });

  it("hands creation to the agent.create hook (reason=create is skipped)", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);

    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "create",
      purpose: "interactive",
      mcpServers: {},
    });
    expect(out.mcpServers).toEqual({});
    cleanup();
  });

  it("fails safe when the record is missing/unusable or the provider has no MCP", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);
    const open = (context?: unknown, request: Record<string, unknown> = {}) =>
      server.runSessionOpenHook(
        { agentId: "agent-1", reason: "resume", purpose: "interactive", mcpServers: {}, ...request },
        context,
      );

    // No agents root at all: the saved set is unknown, so nothing is contributed.
    expect((await open()).mcpServers).toEqual({});
    // Record exists but carries no `config` object: same fail-safe.
    writeAgentRecord("agent-2", null);
    expect((await open(undefined, { agentId: "agent-2" })).mcpServers).toEqual({});
    // Provider reports no MCP support (0.21.1 `request.capabilities`): same fail-safe.
    writeAgentRecord("agent-1", {});
    expect(
      (
        await open(undefined, {
          capabilities: { ...CAPABILITIES, mcpServers: false },
        })
      ).mcpServers,
    ).toEqual({});
    cleanup();
  });

  it("stays out of the way when injection is off or there is nothing to inject", async () => {
    const connId = addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    const server = createFakeServer({ ...defaults(), injectIntoAgents: false });
    const cleanup = contribute(server);
    const untouched = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: { other: { type: "stdio", command: "x" } },
    });
    expect(Object.keys(untouched.mcpServers as object)).toEqual(["other"]);
    cleanup();

    // Injection on, but no enabled connection left: nothing is added.
    writeAgentRecord("agent-none", {});
    const empty = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanupEmpty = contribute(empty);
    await empty.call("memory-flash-client.connections-delete", { id: connId });
    const none = await empty.runSessionOpenHook({
      agentId: "agent-none",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    expect(Object.keys(none.mcpServers as object)).toEqual([]);
    cleanupEmpty();
  });
});

describe("shared OpenCode service (0.15.0 #7435)", () => {
  it("skips the remote servers on agent.create for the opencode provider", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    useSharedOpenCodeService();
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "opencode" });
    // Injecting here would make the host refuse the creation outright.
    expect(request.config.mcpServers).toBeUndefined();
    cleanup();
  });

  it("keeps other providers on the normal injection path", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    useSharedOpenCodeService();
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "claude" });
    expect(Object.keys(request.config.mcpServers ?? {})).toEqual(["memory-flash"]);
    cleanup();
  });

  it("honours the provider's PASEO_OPENCODE_SERVER_URL from $PASEO_HOME/config.json", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    useProviderSettingsEnv({ PASEO_OPENCODE_SERVER_URL: "http://127.0.0.1:4096" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "opencode" });
    expect(request.config.mcpServers).toBeUndefined();
    cleanup();
  });

  it("honours the provider's XDG_STATE_HOME from $PASEO_HOME/config.json", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    const stateDir = path.join(tempHome, "provider-state");
    fs.mkdirSync(path.join(stateDir, "opencode"), { recursive: true });
    fs.writeFileSync(
      path.join(stateDir, "opencode", "service.json"),
      JSON.stringify({ version: "2.2.5", url: "http://127.0.0.1:37999", pid: process.pid }),
    );
    useProviderSettingsEnv({ XDG_STATE_HOME: stateDir });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "opencode" });
    expect(request.config.mcpServers).toBeUndefined();
    cleanup();
  });

  it("skips the session-open contribution instead of failing the open", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    useSharedOpenCodeService();
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      provider: "opencode",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
    });
    expect(out.mcpServers).toEqual({});
    cleanup();
  });
});

describe("memory-flash-client.agent-reload", () => {
  it("reopens the agent session so session_open re-contributes the servers", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);

    const result = await server.call<{ ok: boolean; error: string | null }>(
      "memory-flash-client.agent-reload",
      { agentId: "agent-1" },
    );
    expect(result).toEqual({ ok: true, error: null });
    cleanup();
  });

  it("surfaces a refused reload instead of failing silently", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    const server = createFakeServer({ ...defaults(), sendIdentityHeaders: false });
    const cleanup = contribute(server);

    const result = await server.call<{ ok: boolean; error: string | null }>(
      "memory-flash-client.agent-reload",
      { agentId: "agent-1" },
      fakeContext(null), // reload() → null: agent not found / not reloadable
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("agent-1");
    cleanup();
  });
});

// The contract objects are imported to prove the RPC names the tests call
// are the ones the plugin registered.
expect(listConnections.name).toBe("memory-flash-client.connections");
expect(saveConnection.name).toBe("memory-flash-client.connections-save");
expect(deleteConnection.name).toBe("memory-flash-client.connections-delete");
expect(checkConnection.name).toBe("memory-flash-client.connections-check");
expect(clientStatus.name).toBe("memory-flash-client.status");
expect(conflictCheck.name).toBe("memory-flash-client.conflict-check");
expect(memoryFlashClientSettings.id).toBe("memory-flash-client");

describe("0.18.1 — per-agent opt-out label", () => {
  it("contributes nothing for an agent labelled memory-flash-client=off", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
      labels: { "memory-flash-client": "off" },
    });
    expect(out.mcpServers).toEqual({});
    expect(out.appendSystemPrompt).toBeUndefined();
    cleanup();
  });

  it("keeps the remote memory for an agent whose label is not an off value", async () => {
    addConnection({ label: "office", url: "https://office.example/mcp", secret: "mf_live_aaa" });
    writeAgentRecord("agent-1", {});
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const out = await server.runSessionOpenHook({
      agentId: "agent-1",
      reason: "resume",
      purpose: "interactive",
      mcpServers: {},
      labels: { "memory-flash-client": "on" },
    });
    expect(Object.keys(out.mcpServers as object)).toEqual(["memory-flash"]);
    cleanup();
  });
});
