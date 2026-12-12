import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { AgentToolContext, PluginServerContext } from "@getpaseo/plugin/server";
import contribute from "../index.server";
import { agentReload } from "../shared/memories";
import { agentsRoot, paseoHome, readSavedMcpServers, savedServersInclude } from "../server/agent-record";
import { decideSessionOpen, type SessionOpenInput } from "../server/session-open";
import { createMemoryRecallTool } from "../server/agent-tools";
import { MemoryStore } from "../server/store";
import {
  handleJsonRpcRequest,
  MCP_INSTRUCTIONS,
  PROTOCOL_VERSION,
  negotiateProtocolVersion,
} from "../server/mcp-jsonrpc";
import {
  DEFAULT_AGENT_INSTRUCTIONS,
  renderAgentInstructions,
} from "../shared/agent-instructions";

/**
 * 0.9.4 coverage: the `agent.session_open` contribution, the read-only recall
 * tool, the repair RPC and the MCP `instructions`.
 *
 * The decision logic lives in `server/session-open.ts` and the record reader in
 * `server/agent-record.ts`, both pure/injectable, so most of the matrix below
 * runs without a daemon. The `contribute()` block then proves the wiring: the
 * hook is registered, reads settings, consults the daemon for capabilities and
 * returns the contribution Paseo merges.
 */

let tempHome: string;
let savedHome: string | undefined;
let savedStateHome: string | undefined;
let savedServerUrl: string | undefined;

beforeEach(() => {
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "memory-flash-hooks-"));
  savedHome = process.env.PASEO_HOME;
  process.env.PASEO_HOME = tempHome;
  // The OpenCode service guard reads local state; keep it hermetic per test.
  savedStateHome = process.env.XDG_STATE_HOME;
  savedServerUrl = process.env.PASEO_OPENCODE_SERVER_URL;
  process.env.XDG_STATE_HOME = path.join(tempHome, "xdg-state");
  delete process.env.PASEO_OPENCODE_SERVER_URL;
});

afterEach(() => {
  if (savedHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = savedHome;
  if (savedStateHome === undefined) delete process.env.XDG_STATE_HOME;
  else process.env.XDG_STATE_HOME = savedStateHome;
  if (savedServerUrl === undefined) delete process.env.PASEO_OPENCODE_SERVER_URL;
  else process.env.PASEO_OPENCODE_SERVER_URL = savedServerUrl;
  fs.rmSync(tempHome, { recursive: true, force: true });
});

/**
 * Writes a discovery file the way `opencode serve --service` does and points
 * `XDG_STATE_HOME` at it, so the hook sees a shared OpenCode v2 service.
 */
/** Writes provider settings into the daemon config the way Paseo stores them. */
function useProviderSettingsEnv(env: Record<string, string>): void {
  fs.writeFileSync(
    path.join(tempHome, "config.json"),
    JSON.stringify({ version: 1, agents: { providers: { opencode: { env } } } }),
  );
}

function useSharedOpenCodeService(info: Record<string, unknown> = {}): void {
  const dir = path.join(tempHome, "xdg-state", "opencode");
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, "service.json"),
    JSON.stringify({ version: "2.2.5", url: "http://127.0.0.1:37999", pid: process.pid, ...info }),
  );
}

/** Writes an agent record the way the daemon stores it. */
function writeAgentRecord(
  agentId: string,
  config: unknown,
  workspace = "ws-one",
): string {
  const dir = path.join(tempHome, "agents", workspace);
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${agentId}.json`);
  fs.writeFileSync(file, JSON.stringify({ id: agentId, createdAt: "2026-01-01T00:00:00.000Z", config }));
  return file;
}

// ---------------------------------------------------------------------------

describe("readSavedMcpServers", () => {
  it("reads the saved MCP names from the daemon's agent record", () => {
    writeAgentRecord("ag-1", { provider: "opencode", mcpServers: { "memory-flash": {}, other: {} } });
    const lookup = readSavedMcpServers("ag-1", agentsRoot());
    expect(lookup.status).toBe("found");
    expect(savedServersInclude(lookup, "memory-flash")).toBe(true);
    expect(savedServersInclude(lookup, "bunny-search")).toBe(false);
  });

  it("treats a record without mcpServers as an empty saved set", () => {
    writeAgentRecord("ag-2", { provider: "claude" });
    expect(readSavedMcpServers("ag-2", agentsRoot())).toEqual({
      status: "found",
      savedServers: [],
    });
  });

  it("reports a missing record instead of guessing", () => {
    // The root exists but holds no record for this agent.
    fs.mkdirSync(path.join(tempHome, "agents"), { recursive: true });
    expect(readSavedMcpServers("ag-missing", agentsRoot()).status).toBe("missing");
  });

  it("fails safe when the record has no config or is not JSON", () => {
    const dir = path.join(tempHome, "agents", "ws-one");
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, "ag-noconfig.json"), JSON.stringify({ id: "ag-noconfig" }));
    fs.writeFileSync(path.join(dir, "ag-bad.json"), "{not json");

    expect(readSavedMcpServers("ag-noconfig", agentsRoot()).status).toBe("unusable");
    expect(readSavedMcpServers("ag-bad", agentsRoot()).status).toBe("unusable");
  });

  it("fails safe when the agents root does not exist", () => {
    const lookup = readSavedMcpServers("ag-1", path.join(tempHome, "nope"));
    expect(lookup.status).toBe("unusable");
  });

  it("resolves the home from PASEO_HOME", () => {
    expect(paseoHome()).toBe(tempHome);
  });
});

// ---------------------------------------------------------------------------

function input(overrides: Partial<SessionOpenInput> = {}): SessionOpenInput {
  return {
    reason: "resume",
    purpose: "interactive",
    provider: "opencode",
    injectIntoAgents: true,
    serverName: "memory-flash",
    configCovered: false,
    lookup: { status: "found", savedServers: [] },
    supportsMcpServers: true,
    openCodeMcpBlock: null,
    ...overrides,
  };
}

describe("decideSessionOpen", () => {
  it("injects a launch-only server when the saved configuration lacks it", () => {
    const decision = decideSessionOpen(input());
    expect(decision.injectMcp).toBe(true);
    expect(decision.attachTool).toBe(false);
    expect(decision.why).toContain("saved configuration has no such server");
  });

  it("never injects on create — the agent.create hook owns that path", () => {
    const decision = decideSessionOpen(input({ reason: "create" }));
    expect(decision.injectMcp).toBe(false);
    expect(decision.attachTool).toBe(false);
    expect(decision.why).toContain("agent.create");
  });

  it("never injects a name the saved configuration already carries (collision)", () => {
    const decision = decideSessionOpen(
      input({ lookup: { status: "found", savedServers: ["memory-flash"] } }),
    );
    expect(decision.injectMcp).toBe(false);
    // The agent already has its MCP server, so nothing to attach either.
    expect(decision.attachTool).toBe(false);
    expect(decision.why).toContain("collision");
  });

  it("attaches the recall tool when the server cannot be contributed", () => {
    for (const overrides of [
      { supportsMcpServers: false },
      { supportsMcpServers: null },
      { lookup: { status: "missing" as const } },
      { lookup: { status: "unusable" as const, reason: "no config" } },
    ]) {
      const decision = decideSessionOpen(input(overrides));
      expect(decision.injectMcp, JSON.stringify(overrides)).toBe(false);
      expect(decision.attachTool, JSON.stringify(overrides)).toBe(true);
    }
  });

  it("honours the injectIntoAgents switch and the history purpose", () => {
    expect(decideSessionOpen(input({ injectIntoAgents: false }))).toMatchObject({
      injectMcp: false,
      attachTool: false,
    });
    expect(decideSessionOpen(input({ purpose: "history" }))).toMatchObject({
      injectMcp: false,
      attachTool: false,
    });
  });

  it("skips everything when a config-file registration covers the provider", () => {
    const decision = decideSessionOpen(input({ configCovered: true }));
    expect(decision.injectMcp).toBe(false);
    // The config file already provides the server, so attaching a second read
    // path would duplicate it (§13.1: one name, one owner).
    expect(decision.attachTool).toBe(false);
    expect(decision.why).toContain("0.8.2");
  });
});

// ---------------------------------------------------------------------------

interface FakeServer extends PluginServerContext {
  call<T>(name: string, input: unknown, context?: unknown): Promise<T>;
  runSessionOpenHook(
    request: Record<string, unknown>,
    context?: unknown,
  ): Promise<Record<string, unknown>>;
  runCreateHook(config: {
    provider?: string;
    mcpServers?: Record<string, unknown>;
  }): Promise<{ config: { provider?: string; mcpServers?: Record<string, unknown> } }>;
  setSettings(values: Record<string, unknown>): void;
  /** Notifications the plugin sent through `server.notifications` (0.18.1). */
  sentNotifications: Array<{ title: string; body: string; key: string }>;
  /** Runs the `agent.turn.after` hook over one outcome. */
  runTurnAfterHook(agent: { id: string; title?: string }, outcome: unknown): Promise<void>;
  handlers: Map<string, (input: never, context: never) => unknown>;
}

/** `paseo` stub for hook/RPC contexts; `supportsMcpServers` is configurable. */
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
          // 0.13.5 provenance marker; a host without `entityMetadata` rejects.
          setMetadata: async () => {},
        }),
      },
      // 0.13.5 workspace name map for the default project.
      workspaces: {
        list: async () => ({ entries: [] }),
      },
    },
    signal: new AbortController().signal,
  };
}

function createFakeServer(initial: Record<string, unknown>): FakeServer {
  const handlers = new Map<string, (input: never, context: never) => unknown>();
  const hooks = new Map<string, (input: never, context: never) => unknown>();
  const sentNotifications: Array<{ title: string; body: string; key: string }> = [];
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
    // Paseo 0.18 notification sink (0.18.1 reports background maintenance).
    notifications: {
      async send(input: { title: string; body: string; key: string }) {
        sentNotifications.push(input);
        return { status: "sent", notificationId: `n-${sentNotifications.length}` };
      },
    },
    registerProvider() {},
    async call<T>(name: string, input: unknown, context?: unknown): Promise<T> {
      const handler = handlers.get(name);
      if (!handler) throw new Error(`No handler registered for ${name}`);
      return (await handler(input as never, (context ?? fakeContext()) as never)) as T;
    },
    async runCreateHook(config: {
      provider?: string;
      mcpServers?: Record<string, unknown>;
    }) {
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
    async runTurnAfterHook(agent: { id: string; title?: string }, outcome: unknown) {
      const hook = hooks.get("agent.turn.after");
      if (!hook) throw new Error("agent.turn.after hook not registered");
      await hook({ agent, turnId: null, outcome } as never, fakeContext() as never);
    },
    sentNotifications,
    handlers,
  };
  return server as unknown as FakeServer;
}

function defaults(): Record<string, unknown> {
  return {
    injectIntoAgents: true,
    mcpServerName: "memory-flash",
    historyPerMemory: 50,
    defaultAgentId: "",
    httpEnabled: false,
    httpHost: "127.0.0.1",
    httpPort: 8787,
    agentInstructions: DEFAULT_AGENT_INSTRUCTIONS,
  };
}

const AGENT = "11111111-2222-4333-8444-555555555555";

/** `request.capabilities` — 0.21.1 delivers the provider's effective answers. */
const CAPABILITIES = {
  tools: true,
  disabledTools: [],
  appendSystemPrompt: true,
  mcpServers: true,
};

describe("agent.session_open hook (contribution wiring)", () => {
  it("contributes the launch-only server when the agent has none saved", async () => {
    writeAgentRecord(AGENT, { provider: "opencode" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });

    const servers = request.mcpServers as Record<string, unknown>;
    expect(Object.keys(servers)).toEqual(["memory-flash"]);
    expect(servers["memory-flash"]).toMatchObject({ type: "stdio", alwaysLoad: true });
    expect(request.tools).toEqual([]);
    // 0.14.0: the same open also carries one instruction for the session.
    expect(request.appendSystemPrompt).toEqual([
      renderAgentInstructions(DEFAULT_AGENT_INSTRUCTIONS, "memory-flash"),
    ]);
    cleanup();
  });

  it("appends no instruction to a recall-only open or when the setting is empty", async () => {
    // No record on disk → only the read-only recall tool is contributed, and an
    // instruction to save a bugfix would name an ability the agent lacks.
    const recallOnly = createFakeServer(defaults());
    const recallCleanup = contribute(recallOnly);
    const recallRequest = await recallOnly.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });
    expect(recallRequest.appendSystemPrompt).toBeUndefined();
    recallCleanup();

    // Empty setting switches the instruction off without affecting injection.
    writeAgentRecord(AGENT, { provider: "opencode" });
    const off = createFakeServer({ ...defaults(), agentInstructions: "   " });
    const offCleanup = contribute(off);
    const offRequest = await off.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });
    expect(Object.keys(offRequest.mcpServers as object)).toEqual(["memory-flash"]);
    expect(offRequest.appendSystemPrompt).toBeUndefined();
    offCleanup();
  });

  it("leaves the request untouched when the saved configuration already carries the server", async () => {
    writeAgentRecord(AGENT, { provider: "opencode", mcpServers: { "memory-flash": {} } });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const original = {
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    };
    const request = await server.runSessionOpenHook(original);
    expect(request.mcpServers).toEqual({});
    expect(request.tools).toEqual([]);
    // The saved server is launched by the host, so memory is still reachable and
    // the instruction still applies — nothing is duplicated, only explained.
    expect(request.appendSystemPrompt).toEqual([
      renderAgentInstructions(DEFAULT_AGENT_INSTRUCTIONS, "memory-flash"),
    ]);
    cleanup();
  });

  it("does nothing for reason=create and for purpose=history", async () => {
    writeAgentRecord(AGENT, { provider: "opencode" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    for (const overrides of [
      { reason: "create", purpose: "interactive" },
      { reason: "resume", purpose: "history" },
    ]) {
      const request = await server.runSessionOpenHook({
        agentId: AGENT,
        workspaceId: "ws",
        provider: "opencode",
        cwd: "/tmp/x",
        title: null,
        labels: {},
        tools: [],
        env: {},
        mcpServers: {},
        ...overrides,
      });
      expect(request.mcpServers).toEqual({});
      expect(request.tools).toEqual([]);
    }
    cleanup();
  });

  it("attaches the recall tool when the server cannot be contributed", async () => {
    // No record on disk → the saved set is unknown, so the MCP contribution is
    // refused and the read-only tool is offered instead.
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });

    expect(request.mcpServers).toEqual({});
    const tools = request.tools as Array<{ name: string }>;
    expect(tools.map((tool) => tool.name)).toEqual(["memory_flash_recall"]);
    cleanup();
  });

  it("does not contribute when the provider cannot use MCP servers", async () => {
    writeAgentRecord(AGENT, { provider: "weird" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runSessionOpenHook(
      {
        agentId: AGENT,
        workspaceId: "ws",
        provider: "weird",
        cwd: "/tmp/x",
        reason: "resume",
        purpose: "interactive",
        title: null,
        labels: {},
        capabilities: { ...CAPABILITIES, mcpServers: false },
        tools: [],
        env: {},
        mcpServers: {},
      },
    );

    expect(request.mcpServers).toEqual({});
    const tools = request.tools as Array<{ name: string }>;
    expect(tools.map((tool) => tool.name)).toEqual(["memory_flash_recall"]);
    cleanup();
  });

  it("skips the server when injection is turned off in settings", async () => {
    writeAgentRecord(AGENT, { provider: "opencode" });
    const server = createFakeServer({ ...defaults(), injectIntoAgents: false });
    const cleanup = contribute(server);

    const request = await server.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });

    expect(request.mcpServers).toEqual({});
    expect(request.tools).toEqual([]);
    cleanup();
  });

  it("registers and removes both hooks", async () => {
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    await server.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });
    cleanup();
    await expect(
      server.runSessionOpenHook({
        agentId: AGENT,
        workspaceId: "ws",
        provider: "opencode",
        cwd: "/tmp/x",
        reason: "resume",
        purpose: "interactive",
        title: null,
        labels: {},
        tools: [],
        env: {},
        mcpServers: {},
      }),
    ).rejects.toThrow(/not registered/);
  });
});

// ---------------------------------------------------------------------------

describe("shared OpenCode service (0.15.0 #7435)", () => {
  it("skips the agent.create injection for the opencode provider", async () => {
    useSharedOpenCodeService();
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "opencode" });
    // Injecting here would make the host refuse the creation outright.
    expect(request.config.mcpServers).toBeUndefined();
    cleanup();
  });

  it("keeps other providers on the normal injection path", async () => {
    useSharedOpenCodeService();
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "claude" });
    expect(Object.keys(request.config.mcpServers ?? {})).toEqual(["memory-flash"]);
    cleanup();
  });

  it("honours the provider's PASEO_OPENCODE_SERVER_URL from $PASEO_HOME/config.json", async () => {
    useProviderSettingsEnv({ PASEO_OPENCODE_SERVER_URL: "http://127.0.0.1:4096" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runCreateHook({ provider: "opencode" });
    expect(request.config.mcpServers).toBeUndefined();
    cleanup();
  });

  it("honours the provider's XDG_STATE_HOME from $PASEO_HOME/config.json", async () => {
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

  it("degrades session open to the recall tool instead of failing the open", async () => {
    useSharedOpenCodeService();
    writeAgentRecord(AGENT, { provider: "opencode" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);

    const request = await server.runSessionOpenHook({
      agentId: AGENT,
      workspaceId: "ws",
      provider: "opencode",
      cwd: "/tmp/x",
      reason: "resume",
      purpose: "interactive",
      title: null,
      labels: {},
      tools: [],
      env: {},
      mcpServers: {},
    });

    expect(request.mcpServers).toEqual({});
    const tools = request.tools as Array<{ name: string }>;
    expect(tools.map((tool) => tool.name)).toEqual(["memory_flash_recall"]);
    cleanup();
  });
});

// ---------------------------------------------------------------------------

describe("repair RPC (agents.ref().reload)", () => {
  it("reloads the agent and reports success", async () => {
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    const result = await server.call<{ ok: boolean; error: string | null }>(
      agentReload.name,
      { agentId: AGENT },
    );
    expect(result).toEqual({ ok: true, error: null });
    cleanup();
  });

  it("reports a refused reload instead of throwing", async () => {
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    const result = await server.call<{ ok: boolean; error: string | null }>(
      agentReload.name,
      { agentId: AGENT },
      fakeContext(null), // refresh/reload return null → not reloadable
    );
    expect(result.ok).toBe(false);
    expect(result.error).toContain("not found");
    cleanup();
  });
});

// ---------------------------------------------------------------------------

describe("memory_flash_recall tool", () => {
  let dir: string;
  let store: MemoryStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "memory-flash-recall-"));
    store = new MemoryStore({ dbPath: path.join(dir, "memory.db") });
  });

  afterEach(() => {
    try {
      store.close();
    } catch {
      // already closed
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it("returns matching memories with their snippet", () => {
    store.create(
      {
        kind: "bugfix",
        title: "Fix WAL checkpoint stall",
        content: "Symptom: writes stall until the checkpoint finishes.",
        tags: ["paseo-plugins", "sqlite"],
        project: "paseo-plugins",
        agentId: "tester",
      },
      "tester",
    );
    const tool = createMemoryRecallTool(store);
    const result = tool.execute(
      { query: "checkpoint stall" },
      fakeContextWithAgent(),
    ) as { text: string; structuredContent: { count: number; ids: number[] } };
    expect(result.structuredContent.count).toBe(1);
    expect(result.text).toContain("Fix WAL checkpoint stall");
    expect(result.text).toContain("memory-flash_* MCP tools");
  });

  it("fetches one memory by id", () => {
    const memory = store.create(
      {
        kind: "decision",
        title: "Use RRF",
        content: "Rank fusion over several FTS5 views.",
        tags: ["search"],
        project: null,
        agentId: null,
      },
      "tester",
    );
    const tool = createMemoryRecallTool(store);
    const result = tool.execute({ query: "", id: memory.id }, fakeContextWithAgent()) as {
      text: string;
    };
    expect(result.text).toContain("Use RRF");
    expect(result.text).toContain("Rank fusion");
  });

  it("explains an empty result instead of pretending the base is empty", () => {
    const tool = createMemoryRecallTool(store);
    const result = tool.execute({ query: "nothing here" }, fakeContextWithAgent()) as {
      text: string;
      structuredContent: { count: number };
    };
    expect(result.structuredContent.count).toBe(0);
    expect(result.text).toContain("retry with different words");
  });

  it("reports a missing id without failing", () => {
    const tool = createMemoryRecallTool(store);
    const result = tool.execute({ query: "", id: 999 }, fakeContextWithAgent()) as {
      text: string;
    };
    expect(result.text).toContain("No memory #999");
  });
});

function fakeContextWithAgent(): AgentToolContext {
  return {
    agent: {
      id: "tester",
      workspaceId: null,
      parentAgentId: null,
      provider: "opencode",
      cwd: "/tmp",
      title: null,
      // Paseo 0.16.0 added these to PluginHookAgent.
      background: false,
      metadata: {},
    },
    paseo: {} as never,
    // Paseo 0.21.0 hands an agent tool its own notifications sender.
    notifications: { send: async () => ({ status: "deduplicated" as const }) } as never,
    signal: new AbortController().signal,
  };
}

// ---------------------------------------------------------------------------

describe("MCP initialize instructions", () => {
  it("describes the mandatory workflow in the initialize result", () => {
    const response = handleJsonRpcRequest(
      { jsonrpc: "2.0", id: 1, method: "initialize" },
      { store: null as never, defaultAgentId: undefined },
      { name: "memory-flash", version: "0.1.1" },
    );
    const result = response?.result as {
      protocolVersion: string;
      instructions: string;
      serverInfo: { name: string };
    };
    expect(result.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(result.serverInfo.name).toBe("memory-flash");
    expect(result.instructions).toBe(MCP_INSTRUCTIONS);
    expect(result.instructions).toContain("mandatory, not optional");
    expect(result.instructions).toContain("2-4 differently worded memory_search calls");
    expect(result.instructions).toContain("memory_handoff");
  });

  it("negotiates the protocol revision with the client", () => {
    // A client that asks for an older revision keeps it — no behavior change
    // for agents that were written against 2024-11-05.
    expect(negotiateProtocolVersion("2024-11-05")).toBe("2024-11-05");
    expect(negotiateProtocolVersion("2025-03-26")).toBe("2025-03-26");
    expect(negotiateProtocolVersion(PROTOCOL_VERSION)).toBe(PROTOCOL_VERSION);
    // Unknown, missing and non-string values get the latest revision.
    expect(negotiateProtocolVersion("1999-01-01")).toBe(PROTOCOL_VERSION);
    expect(negotiateProtocolVersion(undefined)).toBe(PROTOCOL_VERSION);
    expect(negotiateProtocolVersion(3)).toBe(PROTOCOL_VERSION);
  });
});

// ---------------------------------------------------------------------------

describe("0.18.1 — per-agent opt-out and maintenance notifications", () => {
  async function openWithLabels(labels: Record<string, string>) {
    writeAgentRecord(AGENT, { provider: "opencode" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    try {
      const request = await server.runSessionOpenHook({
        agentId: AGENT,
        workspaceId: "ws",
        provider: "opencode",
        cwd: "/tmp/x",
        reason: "resume",
        purpose: "interactive",
        title: null,
        labels,
        mcpServers: {},
      });
      return request;
    } finally {
      cleanup();
    }
  }

  it("contributes nothing for an agent labelled memory-flash=off", async () => {
    const request = await openWithLabels({ "memory-flash": "off" });
    expect(request.mcpServers).toEqual({});
    expect(request.appendSystemPrompt ?? []).toEqual([]);
    expect(request.tools ?? []).toEqual([]);
  });

  it("keeps memory for an agent whose label is not an off value", async () => {
    const request = await openWithLabels({ "memory-flash": "on" });
    expect(Object.keys(request.mcpServers as object)).toEqual(["memory-flash"]);
  });

  it("notifies once when a delegated background maintenance task finishes", async () => {
    writeAgentRecord(AGENT, { provider: "opencode" });
    const server = createFakeServer(defaults());
    const cleanup = contribute(server);
    try {
      const context = {
        paseo: {
          agents: {
            list: async () => ({ entries: [{ id: AGENT, archivedAt: null }] }),
            ref: () => ({
              refresh: async () => ({
                agent: { id: AGENT, provider: "opencode", cwd: "/tmp/x" },
              }),
              send: async () => ({}),
            }),
            create: async () => ({ id: "bg-agent" }),
          },
          workspaces: { list: async () => ({ entries: [] }) },
        },
        signal: new AbortController().signal,
      };
      const result = await server.call<{
        ok: boolean;
        agentId: string | null;
        background: boolean;
      }>(
        "memory-flash.delegate",
        { agentId: AGENT, instruction: "delete stale notes", background: true },
        context,
      );
      expect(result).toMatchObject({ ok: true, agentId: "bg-agent", background: true });
      expect(server.sentNotifications).toEqual([]);

      await server.runTurnAfterHook(
        { id: "bg-agent", title: "Memory maintenance" },
        { kind: "failed", error: { message: "boom" } },
      );
      expect(server.sentNotifications).toEqual([
        expect.objectContaining({ title: "Memory maintenance failed", body: "boom" }),
      ]);

      // A turn of an agent this plugin did not create is not reported, and the
      // tracked child is reported only once.
      await server.runTurnAfterHook({ id: AGENT }, { kind: "completed" });
      await server.runTurnAfterHook({ id: "bg-agent" }, { kind: "completed" });
      expect(server.sentNotifications).toHaveLength(1);
    } finally {
      cleanup();
    }
  });
});
