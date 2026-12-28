import type { PluginServerContext } from "@getpaseo/plugin/server";
import { commandCenterSettings } from "./shared/settings";
import {
  forgetWorkspaceTrust,
  isUntrusted,
  recordPathTrust,
  recordWorkspaceTrust,
} from "./server/untrusted";
import {
  agentReload,
  appendHistory,
  clearHistory,
  deleteCommand,
  listCategories,
  listCommands,
  listHistory,
  runBatch,
  runCommand,
  saveCategories,
  searchCommandsForAttachment,
  saveCommand,
  toggleFavorite,
  type CommandDefinition,
  type HistoryEntry,
  type RunResult,
} from "./shared/commands";
import { commandSchema, validateCommandForSave } from "./shared/commands";
import {
  buildShareBundle,
  exportCommands,
  importCommands,
  importCommandsFromUrl,
  parseShareBundle,
  planImport,
  type ImportResult,
} from "./shared/share";
import {
  createSchedule,
  listScheduleRuns,
  listSchedules,
  scheduleAction,
  updateSchedule,
  type ScheduleView,
} from "./shared/schedules";
import {
  appendHistory as appendHistoryEntry,
  clearHistoryStore,
  collectImplicitCategories,
  enforceHistoryLimit,
  loadCategories,
  loadCommands,
  loadHistory,
  saveCategories as persistCategories,
  saveCommands,
  setHistoryLimit,
  configureDataDir,
} from "./server/store";
import { executeBatch, executeCommand } from "./server/executor";
import { createCommandCenterTool } from "./server/agent-tool";
import { readSavedMcpServers } from "./server/agent-record";
import { forgetAgentMcp, loadAgentMcpRegistry } from "./server/agent-mcp";
import { decideSessionOpen } from "./server/session-open";
import { eventsStream, type CommandEvent } from "./shared/events";
import {
  notifyCommandEventListeners,
  publishCommandEvent,
  recentCommandEvents,
  subscribeCommandEvents,
} from "./server/event-bus";
import {
  PROVISIONING_METADATA_KEY,
  provisioningMarker,
  readProvisioningMarker,
  readRunStamp,
  readWorkspaceStamp,
  workspaceStamp,
  type ProvisioningMode,
} from "./server/metadata";
import { provenanceInstruction } from "./shared/agent-instructions";
import { renderTemplate } from "./shared/template";
import { browseFiles } from "./shared/variables";
import { getDaemonClient } from "./server/daemon-connection";
import {
  createScheduleFromCommand,
  fetchScheduleRuns,
  fetchScheduleViews,
  runScheduleAction,
  updateScheduleOnDaemon,
} from "./server/schedules";

function parseCommand(raw: unknown): CommandDefinition | null {
  const result = commandSchema.safeParse(raw);
  return result.success ? result.data : null;
}

export default function contribute(server: PluginServerContext) {
  configureDataDir(server.dataDir);
  const settings = server.registerSettings(commandCenterSettings);

  /**
   * Shared import path (0.8.0): parse a bundle, merge/copy it into the library,
   * save once, and register any category labels the bundle brought along so
   * the filter chips stay consistent. Used by both paste-import and URL import.
   */
  const applyImport = (json: string, mode: "merge" | "copy"): ImportResult => {
    const parsed = parseShareBundle(json);
    if (parsed.error) {
      return { ok: false, added: 0, updated: 0, skipped: 0, error: parsed.error };
    }
    const plan = planImport(loadCommands(), parsed.commands, { mode });
    if (plan.added + plan.updated > 0) saveCommands(plan.library);

    const categories = loadCategories();
    const known = new Set(categories.map((category) => category.sortKey));
    let categoriesChanged = false;
    for (const command of plan.library) {
      const name = typeof command.category === "string" ? command.category.trim() : "";
      const sortKey = name.toLowerCase();
      if (name.length === 0 || known.has(sortKey)) continue;
      known.add(sortKey);
      categories.push({ name, sortKey });
      categoriesChanged = true;
    }
    if (categoriesChanged) {
      categories.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
      persistCategories(categories);
    }

    return {
      ok: plan.added + plan.updated > 0,
      added: plan.added,
      updated: plan.updated,
      skipped: plan.skipped,
      error:
        plan.errors.length === 0
          ? null
          : `${plan.errors[0]}${plan.errors.length > 1 ? ` (+${plan.errors.length - 1} more)` : ""}`,
    };
  };

  // History retention: apply the configured limit at startup and on changes.
  void settings.read().then((state) => {
    if (state.status === "ready") setHistoryLimit(state.values.historyLimit);
    enforceHistoryLimit();
  });
  settings.subscribe((state) => {
    if (state.status === "ready") setHistoryLimit(state.values.historyLimit);
    enforceHistoryLimit();
    // A policy change (background agents, workflow waits) is worth a repaint of
    // the live feed, even though it produces no event of its own.
    notifyCommandEventListeners();
  });

  // Automation: run a configured command when an agent turn completes. The
  // command runs with template defaults in its default workspace — automation
  // has no user to answer input prompts. Errors are swallowed: a failing
  // auto-run must not break the agent that just finished.
  server.addHook("agent.turn.after", async (event, context) => {
    const paseo = server.paseo ?? context.paseo;
    if (event.outcome.kind !== "completed") return;
    const state = await settings.read();
    if (state.status !== "ready") return;
    const name = state.values.autoRunCommandOnTurnEnd.trim();
    if (name.length === 0) return;
    const command = loadCommands().find(
      (candidate) => candidate.name.toLowerCase() === name.toLowerCase(),
    );
    if (!command || command.type !== "prompt") return;
    await executeCommand(command, { values: {}, newWorktree: false }, { paseo }).catch(() => undefined);
  });

  // Automation: bootstrap every newly created workspace with a configured
  // command (install deps, lint…). Same defaults-and-swallow-errors policy.
  server.addHook("workspace.create.after", async (event, context) => {
    const paseo = server.paseo ?? context.paseo;
    // Idempotency (0.13.0): the stamp lives on the workspace itself, so a lost
    // plugin store cannot bootstrap the same workspace twice, and other plugins
    // can see what was run.
    if (readWorkspaceStamp(event.workspace.metadata) !== null) return;
    const state = await settings.read();
    if (state.status !== "ready") return;
    const name = state.values.bootstrapCommand.trim();
    if (name.length === 0) return;
    const command = loadCommands().find(
      (candidate) => candidate.name.toLowerCase() === name.toLowerCase(),
    );
    if (!command) return;
    const result = await executeCommand(
      command,
      { values: {}, newWorktree: false, workspaceId: event.workspace.id },
      { paseo },
    ).catch(() => null);
    if (!result?.ok) return;
    await paseo.workspaces
      .ref(event.workspace.id)
      .setMetadata({
        "command-center": workspaceStamp({
          commandId: command.id,
          commandName: command.name,
          bootstrappedAt: new Date().toISOString(),
        }),
      })
      .catch(() => undefined);
  });

  // The MCP registry tracks live agents only; an archived agent's entry is
  // worthless (a later reopen of the same id would be a different session).
  server.addHook("agent.archive.after", async (event) => {
    forgetAgentMcp(event.agent.id);
  });

  // -------------------------------------------------------------------------
  // Session-open re-derivation (Paseo 0.14.0, 0.6.0 — recommendations §12.3
  // items 1 and 2).
  //
  // Every interactive reopen re-derives two contributions:
  //
  // 1. the `command_center_run` agent tool — attached unconditionally (its
  //    only collision rule is against Paseo's own and other plugins' tools);
  // 2. the launch-only MCP servers of the last command that ran against this
  //    agent (the registry, `server/agent-mcp.ts`) — contributed only for the
  //    names the agent's *saved* configuration lacks, and only when the
  //    record on disk proves that (`server/agent-record.ts`); every unreadable
  //    or unknown state fails safe to *skip*, because a name collision aborts
  //    the session open (host `agent-manager.js`).
  //
  // Runs against *created* agents need none of this: their servers are saved
  // into the agent config at `agents.create` time and survive every reopen.
  // -------------------------------------------------------------------------

  const commandCenterTool = createCommandCenterTool();

  server.addHook("agent.open.before", async ({ request }, context) => {
    const paseo = server.paseo ?? context.paseo;
    const registry = loadAgentMcpRegistry()[request.agentId] ?? null;
    const state = await settings.read().catch(() => null);
    const values = state?.status === "ready" ? state.values : null;
    const background = request.background === true;
    // Background policy (0.13.0, Paseo 0.16.0): a background agent is a helper the
    // user asked to keep out of the way; with the setting off it gets neither the
    // agent tool nor the launch-only MCP servers.
    const backgroundExcluded = background && values?.injectIntoBackgroundAgents === false;
    // Untrusted workspace policy (0.15.6, Paseo 0.19.0 `untrusted`): an agent in a
    // worktree cut from a fork change request does not inherit the tool or the servers
    // the user configured for their own projects. Recorded by the hooks at the bottom
    // of this entry; an unknown workspace reads as trusted.
    const workspaceUntrusted = isUntrusted({
      workspaceId: request.workspaceId,
      cwd: request.cwd,
    });
    const untrustedExcluded = workspaceUntrusted && values?.skipUntrustedWorkspaces !== false;
    // Marker from an earlier open (0.13.0): a recorded `mcp` mode makes the daemon
    // capability probe unnecessary — the provider already accepted MCP servers
    // for this agent, so the answer cannot have changed.
    const known = readProvisioningMarker(request.metadata);
    const decisionInput = {
      reason: request.reason,
      purpose: request.purpose,
      lookup: readSavedMcpServers(request.agentId),
      registry,
      // Paseo 0.21.1 delivers the provider's effective capabilities with the
      // request, so no `agents.ref(id).refresh()` round trip is needed per open.
      supportsMcpServers: known?.mode === "mcp" ? true : request.capabilities.mcpServers,
      workspaceUntrusted,
      skipUntrustedWorkspaces: values?.skipUntrustedWorkspaces !== false,
    };

    const decision = backgroundExcluded
      ? {
          contribute: [] as string[],
          why: "skipped: background agent policy (injectIntoBackgroundAgents is off)",
        }
      : untrustedExcluded
        ? {
            contribute: [] as string[],
            why:
              "skipped: workspace is untrusted (fork change request) and " +
              "skipUntrustedWorkspaces is on",
          }
        : decideSessionOpen(decisionInput);
    const attachTool =
      request.purpose === "interactive" && !backgroundExcluded && !untrustedExcluded;
    const mode: ProvisioningMode =
      decision.contribute.length > 0 ? "mcp" : attachTool ? "tool" : "skipped";
    console.log(
      `[command-center] session_open ${request.agentId} (${request.reason}/${request.purpose}${background ? "/background" : ""}) [${mode}]: ${decision.why}`,
    );
    const marker = provisioningMarker(mode, decision.why);
    // Only a changed decision reaches the live feed: idle-runtime resumes reopen
    // agents constantly, and repeating the same line would drown the runs.
    if (known?.mode !== mode) {
      publishCommandEvent({
        kind: "provisioning",
        title: request.agentId,
        detail: decision.why,
        ok: mode !== "skipped",
      });
      // 0.13.3: the marker is persisted through the SDK instead of being returned
      // in the hook result. Paseo 0.16.0 lets `agent.open.before` change only
      // `env`, `tools` and `mcpServers`; a result that also changes `metadata`
      // fails the open — and every prompt that needs it — with "agent.open.before
      // hooks can only change env, tools, and mcpServers". The write is not
      // awaited on purpose: a hook that awaits a write to the agent being opened
      // deadlocks that open.
      if (request.purpose !== "history") {
        void paseo.agents
          .ref(request.agentId)
          .setMetadata({
            [PROVISIONING_METADATA_KEY]: {
              mode: marker.mode,
              reason: marker.reason,
              at: marker.at,
            },
          })
          .catch((cause: unknown) => {
            console.warn(
              `[command-center] could not record the provisioning marker: ${
                cause instanceof Error ? cause.message : String(cause)
              }`,
            );
          });
      }
    }

    // Provenance (0.14.4, Paseo 0.17.x `appendSystemPrompt`): a prompt command hands
    // the agent a rendered template with no visible origin. The stamp the run already
    // wrote into the agent's metadata names the command and the run, so the instruction
    // is appended for interactive opens only — a history replay never runs a turn, and
    // an agent without a stamp gets nothing. Appended, never replacing what the host or
    // another plugin already put there.
    const stamp = readRunStamp(request.metadata);
    const instruction = request.purpose === "interactive" ? provenanceInstruction(stamp) : null;
    const withProvenance = <T extends Record<string, unknown>>(result: T): T =>
      instruction === null
        ? result
        : ({
            ...result,
            appendSystemPrompt: [...(request.appendSystemPrompt ?? []), instruction],
          } as T);

    const tools = attachTool ? [...request.tools, commandCenterTool] : request.tools;
    if (decision.contribute.length === 0) {
      return withProvenance({ ...request, tools });
    }

    const contributed = Object.fromEntries(
      decision.contribute.map((name) => [name, registry!.servers[name]]),
    );
    console.log(
      `[command-center] session_open MCP contributed: ${decision.contribute.join(", ")}`,
    );
    return withProvenance({
      ...request,
      tools,
      mcpServers: { ...request.mcpServers, ...contributed } as typeof request.mcpServers,
    });
  });

  server.handle(listCommands, () => ({
    commands: loadCommands(),
  }));

  // Library sharing (0.8.0): the export is a versioned bundle; the import
  // accepts that bundle or a bare `commands.json` array.
  server.handle(exportCommands, (input) => {
    const bundle = buildShareBundle(loadCommands(), input.ids);
    return { json: JSON.stringify(bundle, null, 2), count: bundle.commands.length };
  });

  server.handle(importCommands, (input) => applyImport(input.json, input.mode));

  // File-input browser (0.10.0): a read-only listing of one directory through
  // the daemon's own file explorer. The plugin server has a single daemon
  // connection, so this answers for the local host; remote targets keep a
  // typed path.
  server.handle(browseFiles, async (input) => {
    try {
      const client = await getDaemonClient();
      const result = await client.listDirectory(input.cwd, input.path);
      const entries = result.entries.map((entry) => ({
        name: entry.name,
        path: entry.path,
        kind: entry.kind,
      }));
      entries.sort((a, b) =>
        a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === "directory" ? -1 : 1,
      );
      return {
        path: result.path,
        entries,
        error: null,
      };
    } catch (error) {
      return {
        path: input.path,
        entries: [],
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  // "Install from a repository" half of the roadmap item: a raw JSON file
  // hosted anywhere (including a git host) is a valid source. No git tooling is
  // invoked; the URL must point at the bundle itself. Time-boxed so a hanging
  // server cannot wedge the plugin.
  server.handle(importCommandsFromUrl, async (input) => {
    let url: URL;
    try {
      url = new URL(input.url.trim());
    } catch {
      return { ok: false, added: 0, updated: 0, skipped: 0, error: "Invalid URL." };
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return {
        ok: false,
        added: 0,
        updated: 0,
        skipped: 0,
        error: "Only http(s) URLs can be imported.",
      };
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) {
        return {
          ok: false,
          added: 0,
          updated: 0,
          skipped: 0,
          error: `The URL returned HTTP ${response.status}.`,
        };
      }
      return applyImport(await response.text(), input.mode);
    } catch (error) {
      return {
        ok: false,
        added: 0,
        updated: 0,
        skipped: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    } finally {
      clearTimeout(timer);
    }
  });

  server.handle(saveCommand, (input) => {
    if (input.deleteId) {
      const remaining = loadCommands().filter((command) => command.id !== input.deleteId);
      saveCommands(remaining);
    }
    const incoming = parseCommand(input.command);
    if (!incoming) {
      return { saved: false, id: null, error: "Command payload failed validation." };
    }
    const commands = loadCommands();
    // Per-type requirements the schema leaves out (workflow steps, template):
    // one shared definition with the editor and the tests.
    const invalid = validateCommandForSave(incoming, commands);
    if (invalid) {
      return { saved: false, id: null, error: invalid };
    }
    const existingIndex = commands.findIndex((command) => command.id === incoming.id);
    if (existingIndex >= 0) {
      // Preserve server-owned counters the client editor does not track.
      incoming.useCount = commands[existingIndex].useCount;
      commands[existingIndex] = incoming;
    } else {
      commands.push(incoming);
    }
    commands.sort((a, b) => a.name.localeCompare(b.name));
    saveCommands(commands);
    return { saved: true, id: incoming.id, error: null };
  });

  server.handle(deleteCommand, (input) => {
    saveCommands(loadCommands().filter((command) => command.id !== input.id));
    return { deleted: true };
  });

  server.handle(listCategories, () => {
    // Commands may reference labels that are not in the store (manual edits of
    // commands.json, or a sync race). Surface them so they are editable and
    // the filter never silently hides commands.
    const implicit = collectImplicitCategories(loadCommands());
    const stored = loadCategories();
    const known = new Set(stored.map((category) => category.sortKey));
    const merged = [
      ...stored,
      ...implicit
        .filter((key) => !known.has(key))
        .map((key) => ({ name: key, sortKey: key })),
    ];
    merged.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    return { categories: merged };
  });

  server.handle(saveCategories, (input) => {
    const commands = loadCommands();
    let categories = loadCategories();

    if (input.deleteName) {
      const key = input.deleteName.trim().toLowerCase();
      categories = categories.filter((category) => category.sortKey !== key);
      // Commands referencing the deleted label fall back to uncategorized.
      let changed = false;
      for (const command of commands) {
        if (typeof command.category === "string" && command.category.trim().toLowerCase() === key) {
          delete command.category;
          changed = true;
        }
      }
      if (changed) saveCommands(commands);
    }

    if (input.category) {
      const name = input.category.name.trim();
      if (name.length === 0) {
        return { ok: false, error: "Category name must not be empty." };
      }
      const sortKey = name.toLowerCase();
      const renameKey = input.renameFrom?.trim().toLowerCase() ?? null;
      if (renameKey !== null && renameKey !== sortKey) {
        // Rename: move commands over, drop the old label from the store.
        for (const command of commands) {
          if (typeof command.category === "string" && command.category.trim().toLowerCase() === renameKey) {
            command.category = name;
            command.updatedAt = new Date().toISOString();
          }
        }
        saveCommands(commands);
        categories = categories.filter((category) => category.sortKey !== renameKey);
      }
      categories = categories.filter((category) => category.sortKey !== sortKey);
      categories.push({ name, sortKey });
      categories.sort((a, b) => a.sortKey.localeCompare(b.sortKey));
    }

    persistCategories(categories);
    return { ok: true, error: null };
  });

  server.handle(toggleFavorite, (input) => {
    const commands = loadCommands();
    const target = commands.find((command) => command.id === input.id);
    if (!target) return { ok: false };
    target.favorite = input.favorite;
    saveCommands(commands);
    return { ok: true };
  });

  // The history answers with the daemon in reach so a run that targeted an agent can
  // report how much work is still queued behind it (0.15.6, Paseo 0.19.0
  // `agents.ref(id).queue`). Only recent entries are probed, and each probe is
  // bounded: a long history must not fan out into hundreds of daemon round trips.
  server.handle(listHistory, async (_input, context) => {
    const entries = loadHistory();
    // The context is always present in the daemon; the optional read keeps the
    // handler usable from a test double that answers without one (it then simply
    // reports no queue depth).
    const paseo = context?.paseo;
    if (paseo) await attachQueueDepth(entries, paseo);
    return { entries };
  });

  server.handle(clearHistory, () => {
    clearHistoryStore();
    return { ok: true };
  });

  server.handle(runCommand, async (input, { paseo }) => {
    const command = loadCommands().find((candidate) => candidate.id === input.commandId);
    if (!command) {
      const miss: RunResult = {
        ok: false,
        kind: "new-agent",
        workspaceId: null,
        agentId: null,
        terminalId: null,
        title: null,
        error: `Unknown command ${input.commandId}.`,
      };
      return miss;
    }
    const state = await settings.read().catch(() => null);
    const values = state?.status === "ready" ? state.values : null;
    const result = await executeCommand(
      command,
      {
        values: input.values,
        workspaceId: input.workspaceId,
        agentId: input.agentId,
        newWorktree: input.newWorktree ?? false,
        provider: input.provider,
        activeTurnBehavior: input.activeTurnBehavior,
        background: input.background,
        providerOptions: input.providerOptions,
        // Workflow steps wait for their agent's real outcome (0.13.0).
        waitForOutcome:
          command.type === "workflow" && values?.waitForWorkflowSteps !== false
            ? { timeoutMs: (values?.workflowStepTimeoutSeconds ?? 900) * 1000 }
            : undefined,
      },
      { paseo },
    );
    if (result.ok) {
      const commands = loadCommands();
      const stored = commands.find((candidate) => candidate.id === command.id);
      if (stored) {
        stored.useCount += 1;
        saveCommands(commands);
      }
    }
    return result;
  });

  server.handle(runBatch, async (input, { paseo }) => {
    const command = loadCommands().find((candidate) => candidate.id === input.commandId);
    if (!command) {
      return {
        results: input.targets.map(
          (): RunResult => ({
            ok: false,
            kind: "new-agent",
            workspaceId: null,
            agentId: null,
            terminalId: null,
            title: null,
            error: `Unknown command ${input.commandId}.`,
          }),
        ),
      };
    }
    const state = await settings.read().catch(() => null);
    const values = state?.status === "ready" ? state.values : null;
    const results = await executeBatch(
      command,
      {
        values: input.values,
        targets: input.targets,
        batchId: input.batchId,
        providerOptions: input.providerOptions,
        waitForOutcome:
          command.type === "workflow" && values?.waitForWorkflowSteps !== false
            ? { timeoutMs: (values?.workflowStepTimeoutSeconds ?? 900) * 1000 }
            : undefined,
      },
      { paseo },
    );
    const succeeded = results.filter((result) => result.ok).length;
    if (succeeded > 0) {
      const commands = loadCommands();
      const stored = commands.find((candidate) => candidate.id === command.id);
      if (stored) {
        stored.useCount += succeeded;
        saveCommands(commands);
      }
    }
    return { results };
  });

  server.handle(appendHistory, (input) => {
    const now = new Date();
    const entry = {
      ...input.entry,
      id: `h_${now.getTime()}_${Math.random().toString(36).slice(2, 8)}`,
      at: now.toISOString(),
    };
    appendHistoryEntry(loadHistory(), entry);
    // The client-side dispatcher (non-local hosts) records its own history; the
    // live feed still learns about the run here (0.13.0).
    publishCommandEvent({
      kind: "run",
      title: entry.commandName,
      detail:
        entry.kind === "terminal"
          ? "terminal"
          : entry.targetAgentId
            ? `agent ${entry.targetAgentId}`
            : "dispatched",
      ok: entry.ok,
    });
    return { ok: true, id: entry.id };
  });

  // --- Live activity feed (Paseo 0.16.0 `addSubscription`, 0.13.0) --------------
  // Pushes the current feed on subscribe and again on every event, so the History
  // and Schedules tabs refresh themselves and the dashboard can show what just
  // happened without a manual reload.
  server.handle(eventsStream, (_input, context) => {
    let closed = false;
    const emit = async (event: CommandEvent | null) => {
      await context.push({
        at: new Date().toISOString(),
        event,
        recent: recentCommandEvents(),
      });
    };
    // The first push is not awaited: an `async` handler that resolves closes the
    // subscription on Paseo 0.21 (see the `return stop` below).
    void emit(null).catch((cause: unknown) => {
      console.warn(
        `[command-center] event push failed: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    });
    const unsubscribe = subscribeCommandEvents((event) => {
      if (closed) return;
      void emit(event).catch((cause: unknown) => {
        console.warn(
          `[command-center] event push failed: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        );
      });
    });
    const stop = () => {
      closed = true;
      unsubscribe();
    };
    if (context.signal.aborted) {
      stop();
      return stop;
    }
    context.signal.addEventListener("abort", stop, { once: true });
    // Paseo 0.21 closes a subscription whose `async` handler resolves to
    // `undefined`, so the cleanup is returned instead of swallowed.
    return stop;
  });

  // Annotated return type: 0.16.0's `handle` is overloaded for RPC and
  // subscription contracts, and an unannotated `.then(...)` chain no longer
  // resolves against the RPC overload (the inferred type loses the output type).
  server.handle(
    listSchedules,
    async (): Promise<{ schedules: ScheduleView[] }> => ({
      schedules: await fetchScheduleViews(),
    }),
  );

  server.handle(createSchedule, async (input, { paseo }) => {
    // Resolve the workspace for template context and the run cwd via the
    // normal plugin API; the schedule itself is created on the daemon.
    // No workspaceId (e.g. `/cc schedule` from chat) falls back to the first
    // workspace — the same best-guess the run flow uses.
    let workspaceName: string | null = null;
    let workspaceDirectory: string | null = null;
    try {
      const result = await paseo.workspaces.list();
      const entries = result.entries;
      const record = (
        input.workspaceId
          ? entries.find(
              (entry) => (entry as { id?: string }).id === input.workspaceId,
            )
          : entries[0]
      ) as
        | {
            id?: string;
            name?: string | null;
            workspaceDirectory?: string | null;
            projectRootPath?: string | null;
          }
        | undefined;
      if (record) {
        workspaceName = record.name ?? null;
        workspaceDirectory = record.workspaceDirectory ?? record.projectRootPath ?? null;
      }
    } catch {
      // Workspace listing failed — fall back to the explicit cwd input.
    }
    // Workflows execute their steps synchronously against the scheduler's own
    // context, which the schedule bridge does not model — scheduling the
    // individual step commands is the supported equivalent.
    const scheduled = loadCommands().find((command) => command.id === input.commandId);
    if (!scheduled) {
      return { ok: false, id: null, view: null, error: `Unknown command ${input.commandId}.` };
    }
    if (scheduled.type === "workflow") {
      return {
        ok: false,
        id: null,
        view: null,
        error: "Workflows cannot be scheduled — schedule their steps instead.",
      };
    }
    const created = await createScheduleFromCommand({
      commandId: input.commandId,
      name: input.name ?? null,
      values: input.values,
      workspaceId: input.workspaceId ?? null,
      cwd: input.cwd ?? null,
      provider: input.provider,
      newWorktree: input.newWorktree,
      archiveOnFinish: input.archiveOnFinish,
      cron: input.cron,
      maxRuns: input.maxRuns ?? null,
      runOnCreate: input.runOnCreate,
      workspaceName,
      workspaceDirectory,
      render: renderTemplate,
    });
    if (created.ok && created.id) {
      publishCommandEvent({
        kind: "schedule",
        title: created.view?.name ?? input.commandId,
        detail: "scheduled",
        ok: true,
      });
    }
    return created;
  });

  server.handle(scheduleAction, async (input) => {
    const result = await runScheduleAction(input.id, input.action);
    if (result.ok) {
      publishCommandEvent({
        kind: "schedule",
        title: input.id,
        detail: input.action,
        ok: true,
      });
    }
    return result;
  });

  // "Refresh Command Center tools" (0.6.0): `agents.ref(id).reload()` (new in
  // 0.14.0) reopens the provider session with the current configuration,
  // rerunning `agent.session_open` — the programmatic answer to "this agent
  // lost its Command Center tools". A refused reload throws, which the client
  // surfaces as an error toast, so it is never silent.
  server.handle(agentReload, async (input, { paseo }) => {
    try {
      const result = await paseo.agents.ref(input.agentId).reload();
      return { ok: true, title: result?.agent?.title ?? null, error: null };
    } catch (error) {
      return {
        ok: false,
        title: null,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  });

  server.handle(searchCommandsForAttachment, (input) => {
    const query = input.query.trim().toLowerCase();
    const terms = query.length > 0 ? query.split(/\s+/) : [];
    const matches = (command: CommandDefinition): boolean =>
      terms.every((term) =>
        [command.name, command.template, command.category ?? ""]
          .join("\n")
          .toLowerCase()
          .includes(term),
      );
    return {
      items: loadCommands()
        // A workflow has no template of its own, so there is nothing to insert
        // into a composer message; it stays out of the attachment picker.
        .filter((command) => command.type !== "workflow")
        .filter(matches)
        .slice(0, 20)
        .map((command) => ({
          id: command.id,
          identifier: `command-center:${command.id}`,
          title: command.name,
          subtitle: command.category,
          url: `command-center://command/${command.id}`,
          text: command.template,
          resourceType: command.type === "shell" ? "shell-command" : "prompt-command",
        })),
    };
  });

  server.handle(listScheduleRuns, (input) =>
    fetchScheduleRuns(input.id).then((runs) => ({ runs })),
  );

  server.handle(updateSchedule, async (input) => {
    const result = await updateScheduleOnDaemon({
      id: input.id,
      cron: input.cron,
      maxRuns: input.maxRuns,
    });
    if (result.ok) {
      publishCommandEvent({
        kind: "schedule",
        title: input.id,
        detail: "cadence updated",
        ok: true,
      });
    }
    return result;
  });

  // -------------------------------------------------------------------------
  // Workspace trust ledger (0.15.6, Paseo 0.19.0 `untrusted`)
  //
  // The flag rides on the lifecycle workspace/worktree snapshots, not on the
  // per-agent hooks or the client SDK, so it is recorded when Paseo hands it out and
  // looked up when an agent opens. See server/untrusted.ts.
  // -------------------------------------------------------------------------
  const removeWorkspaceCreatedHook = server.addHook(
    "workspace.create.after",
    async (event) => {
      recordWorkspaceTrust({
        id: event.workspace.id,
        cwd: event.workspace.cwd,
        untrusted: event.workspace.untrusted,
      });
      if (event.workspace.untrusted) {
        console.log(
          `[command-center] workspace ${event.workspace.id} is untrusted: tools and MCP servers withheld`,
        );
      }
    },
  );

  const removeWorkspaceArchivedHook = server.addHook(
    "workspace.archive.after",
    async (event) => {
      forgetWorkspaceTrust(event.workspace.id);
    },
  );

  const removeWorktreeCreatedHook = server.addHook(
    "worktree.create.after",
    async (event) => {
      recordPathTrust(event.worktree.path, event.worktree.untrusted);
    },
  );

  return () => {
    removeWorkspaceCreatedHook();
    removeWorkspaceArchivedHook();
    removeWorktreeCreatedHook();
  };
}

/** Recent history entries that targeted an agent, probed at most once per listing. */
const MAX_QUEUE_PROBES = 15;
const QUEUE_PROBE_TIMEOUT_MS = 1_500;
const QUEUE_PROBE_WINDOW_MS = 60 * 60 * 1_000;

/**
 * Fills `queued` on the entries a queue can still exist for: an agent target, a
 * successful run, and an entry from the last hour. The queue lives on the host and
 * survives daemon restarts (Paseo 0.19.0), so a run recorded as dispatched can still
 * have work waiting — which is the difference between "re-run it" and "wait".
 * Every failure leaves the field unset rather than claiming zero.
 */
async function attachQueueDepth(
  entries: HistoryEntry[],
  paseo: {
    agents: {
      ref(agentId: string): {
        queue: {
          list(options?: { timeout?: number }): Promise<{ items: readonly unknown[] }>;
        };
      };
    };
  },
): Promise<void> {
  const cutoff = Date.now() - QUEUE_PROBE_WINDOW_MS;
  const candidates: HistoryEntry[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.targetAgentId === null || !entry.ok) continue;
    const at = new Date(entry.at).getTime();
    if (!Number.isFinite(at) || at < cutoff) continue;
    if (seen.has(entry.targetAgentId)) continue;
    seen.add(entry.targetAgentId);
    candidates.push(entry);
    if (candidates.length >= MAX_QUEUE_PROBES) break;
  }
  if (candidates.length === 0) return;

  const depthByAgent = new Map<string, number>();
  await Promise.all(
    candidates.map(async (entry) => {
      const agentId = entry.targetAgentId!;
      try {
        const result = await paseo.agents.ref(agentId).queue.list({
          timeout: QUEUE_PROBE_TIMEOUT_MS,
        });
        depthByAgent.set(agentId, Array.isArray(result.items) ? result.items.length : 0);
      } catch {
        // Leave it unset: unknown is honest, zero would be a claim.
      }
    }),
  );
  if (depthByAgent.size === 0) return;
  for (const entry of entries) {
    if (entry.targetAgentId === null) continue;
    const depth = depthByAgent.get(entry.targetAgentId);
    if (depth !== undefined) entry.queued = depth;
  }
}
