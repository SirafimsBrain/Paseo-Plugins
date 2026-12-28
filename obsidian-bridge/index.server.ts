import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { VerifyVaultResult } from "./shared/contracts";
import {
  agentIntegrationStatus,
  checkPlanDirectory,
  configureAgentMcp,
  configureAgentSkill,
  notePreviewSchema,
  openInObsidian,
  previewIndexFilters,
  readNote,
  reindexVault,
  removeAgentIntegration as removeAgentIntegrationRpc,
  searchVaultRpc,
  statusStream,
  testEnrichment,
  vaultStatus,
  verifyVault,
} from "./shared/contracts";
import { searchNotesForAttachment } from "./shared/attachments";
import { obsidianBridgeSettings, runtimeSettingsOf, type RuntimeSettings } from "./shared/settings";
import { readSavedMcpServers, savedServersInclude } from "./server/agent-record";
import { removeAgentIntegration } from "./server/agent-integration-remove";
import {
  DEFAULT_AGENT_INSTRUCTIONS,
  instructionApplies,
  renderAgentInstructions,
} from "./shared/agent-instructions";
import { createObsidianTools } from "./server/agent-tools";
import { normalizeRoleDir } from "./server/dirs";
import { embedQuery } from "./server/embed/query";
import { fuzzySearch } from "./server/enrichment";
import { VaultIndexer } from "./server/indexer";
import { createObsidianApi, ObsidianApi } from "./server/obsidian-api";
import { INJECTED_SERVER_NAME, mcpServerCommand, resolveInstalledMcpEntry } from "./server/mcp-launch";
import { ensureStableEntry, healStaleSavedEntries } from "./server/mcp-stable";
import { configureDataDir } from "./server/paths";
import {
  INJECTION_METADATA_KEY,
  injectionMarker,
  readInjectionMarker,
  withInjectionMarker,
  type AgentMetadata,
  type InjectionMode,
} from "./server/injection";
import {
  agentSkillStatus,
  installSkillRoot,
  removeSkillRoot,
  skillRootById,
  skillRootStatuses,
} from "./server/agent-skill";
import { agentMcpTarget, agentMcpTargets } from "./server/agent-mcp";
import { agentConfigCoversProvider } from "./server/opencode-mcp";
import { openRuntime } from "./server/mcp-tools";
import { planDirectoryState } from "./server/plan/folder";
import { searchIndex } from "./server/search";
import { parseSettingsFile } from "./server/settings-file";
import { writeSettingsMirror } from "./server/settings-mirror";
import { decideSessionOpen } from "./server/session-open";
import { checkVault, previewVaultFilters, readVaultNote } from "./server/vault";
import * as path from "node:path";

/**
 * Smallest gap between two `status-stream` pushes (0.32.3). One scan emits a
 * burst of notifications — start, a flush per changed note, finish — and every
 * event carries the whole status, so the handler coalesces the burst into one
 * push per window and still ends on the last state.
 */
const STATUS_PUSH_INTERVAL_MS = 400;

/**
 * Plugin server for Obsidian Bridge.
 *
 * Responsibilities:
 * 1. Register host-scoped settings (vault path, index policy, search budgets)
 *    — edited in Paseo Settings → Plugins → Obsidian Bridge, never by hand.
 * 2. Mirror those settings into a file the spawned MCP server can read.
 * 3. Own the index: scan, watch, reconcile. A missing vault path keeps the
 *    indexer idle, which is the "no path, no scan" gate.
 * 4. Contribute the MCP server (or the fallback agent tools) on
 *    `agent.open.before` — inertly: no probing, no scanning, no env changes
 *    (`__research.md` §2.7).
 * 5. Serve the plugin RPC surface for the knowledge-base panel.
 */

export default function contribute(server: PluginServerContext) {
  configureDataDir(server.dataDir);
  const settings = server.registerSettings(obsidianBridgeSettings);

  /**
   * Effective runtime settings: the host store when readable, the mirrored
   * file (plus env) otherwise, so a bad edit degrades instead of crashing.
   */
  async function readRuntimeSettings(): Promise<RuntimeSettings> {
    const state = await settings.read().catch(() => null);
    if (state?.status !== "ready") return parseSettingsFile();
    return runtimeSettingsOf(state.values);
  }

  async function mirrorSettings(): Promise<void> {
    try {
      const target = writeSettingsMirror(await readRuntimeSettings());
      console.log(`[obsidian-bridge] settings mirrored: ${target}`);
    } catch (cause) {
      console.warn(
        `[obsidian-bridge] could not write settings mirror: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    }
  }

  // Write once so the first agent already sees the user's configuration.
  void mirrorSettings();

  /**
   * The bundled server lives inside the versioned checkout, which
   * `paseo plugin update` replaces. An absolute path saved into an agent's
   * configuration (or into an OpenCode/Kilo/Cline config file) would then point
   * at a file that no longer exists, so every start publishes one stable copy
   * under the plugin's data directory and restores the files agents created by
   * an older version still name (0.9.11).
   */
  const installedBundle = resolveInstalledMcpEntry();
  ensureStableEntry(installedBundle);
  const healedEntries = healStaleSavedEntries(installedBundle, INJECTED_SERVER_NAME);
  if (healedEntries.length > 0) {
    console.log(
      `[obsidian-bridge] restored ${healedEntries.length} saved MCP entr${
        healedEntries.length === 1 ? "y" : "ies"
      } from an older checkout`,
    );
  }

  //
  // 0.29.25: registration is explicit. The settings screen has one row per
  // agent (MCP entry) and one row per skills root, each with Register/Install,
  // Re-register/Update and Remove. Nothing installs itself on load or on a
  // timer: an automatic pass would undo a removal the user just asked for.
  //
  const indexer = new VaultIndexer(readRuntimeSettings);
  void indexer.start().catch((cause) => {
    console.error(
      `[obsidian-bridge] indexer start failed: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
  });

  const removeSettingsListener = settings.subscribe(() => {
    void mirrorSettings();
    void indexer.reconfigure();
  });

  // -------------------------------------------------------------------------
  // Injection (inert)
  // -------------------------------------------------------------------------

  // -------------------------------------------------------------------------
  // Creation (saved configuration)
  // -------------------------------------------------------------------------

  /**
   * A new agent is created through `agent.create.before`, which is the only
   * hook whose change is saved with the agent. `agent.open.before` cannot do
   * this reliably: it fires before Paseo writes the agent record, and a
   * capability probe on an agent that has not started answers `null`, so the
   * launch-only path degraded to attached tools that OpenCode and Cline never
   * surface (fixed in 0.4.3).
   */
  /** This plugin's marker for a hook result, merged into the agent metadata. */
  function markedMetadata(
    metadata: AgentMetadata | null | undefined,
    mode: InjectionMode,
    reason: string,
  ) {
    return withInjectionMarker(metadata, injectionMarker(mode, reason));
  }

  const removeCreateHook = server.addHook("agent.create.before", async ({ request }) => {
    const state = await settings.read().catch(() => null);
    if (state?.status !== "ready" || !state.values.injectIntoAgents) {
      return {
        ...request,
        metadata: markedMetadata(request.metadata, "skipped", "injectIntoAgents is off"),
      };
    }
    // A saved server on an OpenCode agent makes Paseo refuse the session when
    // the shared service is in use; the config-file registration covers it.
    if (agentConfigCoversProvider(request.config.provider).covered) {
      return {
        ...request,
        metadata: markedMetadata(
          request.metadata,
          "config",
          "the provider's config file already carries the server",
        ),
      };
    }
    const { command, args } = mcpServerCommand();
    request.config.mcpServers = {
      ...(request.config.mcpServers ?? {}),
      [INJECTED_SERVER_NAME]: { type: "stdio", command, args, alwaysLoad: true } as const,
    };
    console.log(
      `[obsidian-bridge] MCP saved for the new agent: ${command} ${args.join(" ")}`,
    );
    // `agent.create.before` may return metadata, so the marker travels with the
    // agent Paseo persists. The open hook cannot do this in its result (0.16.0).
    return {
      ...request,
      metadata: markedMetadata(request.metadata, "mcp", "saved the MCP server for the new agent"),
    };
  });

  const agentTools = createObsidianTools(readRuntimeSettings);

  const removeOpenHook = server.addHook("agent.open.before", async ({ request }, context) => {
    const paseo = server.paseo ?? context.paseo;
    const values = await readRuntimeSettings().catch(() => null);
    // The host store is read a second time for the two UI-only values the
    // mirrored runtime settings do not carry: the injection switch and the
    // instruction text. An unreadable store keeps the default (on), matching
    // the create hook.
    const stored = await settings.read().catch(() => null);
    const injectEnabled = stored?.status === "ready" ? stored.values.injectIntoAgents : true;
    const instructionTemplate =
      stored?.status === "ready" ? stored.values.agentInstructions : DEFAULT_AGENT_INSTRUCTIONS;
    // How an earlier open provisioned this agent (0.9.11). A recorded `mcp` mode
    // makes the capability probe unnecessary: the provider already accepted a
    // server for this agent, and that answer cannot have changed.
    const known = readInjectionMarker(request.metadata);
    const base = {
      reason: request.reason,
      purpose: request.purpose,
      provider: request.provider,
      injectIntoAgents: values !== null && injectEnabled,
      serverName: INJECTED_SERVER_NAME,
      lookup: readSavedMcpServers(request.agentId),
      configCovered: agentConfigCoversProvider(request.provider).covered,
      supportsMcpServers: null as boolean | null,
      knownMode: known?.mode ?? null,
    };
    if (values === null) return request;

    // Paseo 0.21.1 delivers the provider's effective capabilities with the
    // request (`PluginSessionOpenRequest.capabilities`), so the hook needs no
    // `agents.ref(id).refresh()` round trip per open. An agent this plugin
    // already provisioned with the server answers without the field at all: the
    // marker records that the provider accepted it.
    const supportsMcpServers: boolean | null =
      known?.mode === "mcp" ? true : request.capabilities.mcpServers;

    const decision = decideSessionOpen({ ...base, supportsMcpServers });
    console.log(
      `[obsidian-bridge] session_open ${request.agentId} (${request.reason}/${request.purpose}): ${decision.why}`,
    );
    // The marker is written through the SDK, never returned: 0.16.0 lets this
    // hook change only `env`, `tools` and `mcpServers`, and a result that also
    // changes `metadata` fails the open (and every prompt after it).
    // Fire-and-forget, because awaiting a write to the agent being opened
    // deadlocks the open.
    const mode: InjectionMode = decision.injectMcp
      ? "mcp"
      : decision.attachTool
        ? "tool"
        : base.configCovered
          ? "config"
          : "skipped";
    if (request.purpose !== "history" && known?.mode !== mode) {
      const marker = injectionMarker(mode, decision.why);
      void paseo.agents
        .ref(request.agentId)
        .setMetadata({
          [INJECTION_METADATA_KEY]: {
            mode: marker.mode,
            reason: marker.reason,
            at: marker.at,
          },
        })
        .catch((cause: unknown) => {
          console.warn(
            `[obsidian-bridge] could not record the injection marker: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          );
        });
    }

    // 0.22.18: one instruction for the session, only when this open leaves the
    // agent with a working surface (or the create hook just saved one). The
    // prefix follows the transport: the attached tools are named
    // `obsidian_bridge_obsidian_*`, the MCP server is `obsidian-bridge`.
    const serverPrefix = decision.attachTool ? "obsidian_bridge" : INJECTED_SERVER_NAME;
    const instruction = instructionApplies({
      injectIntoAgents: values !== null && injectEnabled,
      purpose: request.purpose,
      reason: request.reason,
      injectMcp: decision.injectMcp,
      attachTool: decision.attachTool,
      configCovered: base.configCovered === true,
      savedHasServer: savedServersInclude(base.lookup, INJECTED_SERVER_NAME),
    })
      ? renderAgentInstructions(instructionTemplate, serverPrefix)
      : null;
    const withInstruction = (result: typeof request) =>
      instruction
        ? {
            ...result,
            appendSystemPrompt: [...(result.appendSystemPrompt ?? []), instruction],
          }
        : result;

    if (!decision.injectMcp && !decision.attachTool) return withInstruction(request);

    const tools = decision.attachTool
      ? [...request.tools, ...agentTools]
      : request.tools;
    let mcpServers = request.mcpServers;
    if (decision.injectMcp) {
      const { command, args } = mcpServerCommand();
      mcpServers = {
        ...request.mcpServers,
        [INJECTED_SERVER_NAME]: { type: "stdio", command, args, alwaysLoad: true } as const,
      };
    }
    return withInstruction({ ...request, tools, mcpServers });
  });

  // -------------------------------------------------------------------------
  // RPC surface
  // -------------------------------------------------------------------------

  server.handle(vaultStatus, async () => indexer.status());

  // Live status stream (0.9.11, Paseo 0.16.0 `addSubscription`): a complete
  // snapshot on subscribe, then the latest state after each burst of indexer
  // changes — a scan, a watched-note flush, a reconcile or a settings edit — so
  // the screen and the workspace tab no longer poll and a finished reindex shows
  // up on its own.
  server.handle(statusStream, async (_input, context) => {
    let closed = false;
    let pending: ReturnType<typeof setTimeout> | null = null;
    const push = () => {
      if (closed) return;
      void context
        .push({ at: new Date().toISOString(), status: indexer.status() })
        .catch((cause: unknown) => {
          console.warn(
            `[obsidian-bridge] status stream push failed: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          );
        });
    };
    const emit = () => {
      if (closed || pending !== null) return;
      pending = setTimeout(() => {
        pending = null;
        push();
      }, STATUS_PUSH_INTERVAL_MS);
    };
    push();
    const unsubscribe = indexer.subscribeStatus(emit);
    const stop = () => {
      closed = true;
      if (pending !== null) clearTimeout(pending);
      pending = null;
      unsubscribe();
    };
    if (context.signal.aborted) {
      stop();
      return stop;
    }
    context.signal.addEventListener("abort", stop, { once: true });
    // Paseo 0.21.1 closes a subscription whose `async` handler resolves to
    // `undefined`, so the cleanup is returned instead of swallowed.
    return stop;
  });

  // "Is the plugin actually installed for my agents?" — the settings screen
  // asks this directly instead of leaving the user to inspect config files.
  function integrationStatus() {
    return {
      refreshedAt: new Date().toISOString(),
      configs: agentMcpTargets().map((target) => ({
        id: target.id,
        label: target.label,
        ...target.status(),
      })),
      skills: skillRootStatuses(),
      skillSource: agentSkillStatus().source,
    };
  }

  server.handle(agentIntegrationStatus, async () => integrationStatus());

  // One row's button (0.29.25): register or remove this plugin's entry in one
  // agent's own MCP config file. The answer carries the new state, so the row
  // refreshes without a second round trip.
  server.handle(configureAgentMcp, async ({ agent, action }) => {
    const target = agentMcpTarget(agent);
    if (!target) {
      return { ok: false, error: `unknown agent '${agent}'`, status: integrationStatus() };
    }
    const result = action === "register" ? target.register() : target.unregister();
    if (!result.ok) {
      console.warn(`[obsidian-bridge] ${target.label} config not ${action === "register" ? "updated" : "cleaned"}: ${result.error}`);
    } else {
      console.log(
        `[obsidian-bridge] ${target.label} config ${action === "register" ? "carries the server" : "registration removed"}: ${target.status().path}`,
      );
    }
    return { ok: result.ok, error: result.error, status: integrationStatus() };
  });

  // One skills row's button: install (which repairs stale copies) or remove the
  // plugin's skills at that root only.
  server.handle(configureAgentSkill, async ({ root: rootId, action }) => {
    const root = skillRootById(rootId);
    if (!root) {
      return {
        ok: false,
        error: `unknown skills root '${rootId}'`,
        changed: [],
        status: integrationStatus(),
      };
    }
    if (action === "remove") {
      const outcome = removeSkillRoot(root);
      for (const dir of outcome.removed) console.log(`[obsidian-bridge] agent skill removed: ${dir}`);
      for (const error of outcome.errors) console.warn(`[obsidian-bridge] agent skill not removed: ${error}`);
      return {
        ok: outcome.errors.length === 0,
        error: outcome.errors.length === 0 ? null : outcome.errors.join("; "),
        changed: outcome.removed,
        status: integrationStatus(),
      };
    }
    const outcome = installSkillRoot(root);
    for (const target of outcome.targets) console.log(`[obsidian-bridge] agent skill installed: ${target}`);
    if (outcome.error) console.warn(`[obsidian-bridge] agent skill not installed: ${outcome.error}`);
    return {
      ok: outcome.ok,
      error: outcome.error,
      changed: outcome.targets,
      status: integrationStatus(),
    };
  });

  // The Installation card's removal action (0.26.22): the bulk version of the
  // per-row Remove buttons, including the MCP server saved into agents this
  // plugin created.
  server.handle(removeAgentIntegrationRpc, async () => {
    const outcome = removeAgentIntegration();
    for (const line of outcome.removed) {
      console.log(`[obsidian-bridge] agent integration removed: ${line}`);
    }
    for (const line of outcome.errors) {
      console.warn(`[obsidian-bridge] agent integration not removed: ${line}`);
    }
    return {
      ok: outcome.errors.length === 0,
      removed: outcome.removed,
      errors: outcome.errors,
      status: integrationStatus(),
    };
  });

  server.handle(verifyVault, async ({ path }) => {
    const check = checkVault(path);
    const result: VerifyVaultResult = {
      ok: check.exists && check.isDirectory && check.markdownFiles > 0,
      path: check.path,
      exists: check.exists,
      isDirectory: check.isDirectory,
      isObsidianVault: check.isObsidianVault,
      markdownFiles: check.markdownFiles,
      capped: check.capped,
      sample: check.sample,
      error:
        check.error ??
        (check.exists && check.isDirectory && check.markdownFiles === 0
          ? "No Markdown files found in this directory."
          : null),
    };
    return result;
  });

  // "Does my planning folder actually exist?" — the settings screen checks or
  // creates it without leaving Paseo. Only the base folder is addressed here;
  // the per-project subfolder stays the business of `plan_*`.
  server.handle(checkPlanDirectory, async ({ path: requested, create }) => {
    const runtimeSettings = await readRuntimeSettings();
    const state = planDirectoryState(runtimeSettings, {
      relPath: requested && requested.length > 0 ? requested : undefined,
      create: create === true,
    });
    return {
      folder: state.folder,
      absolute: state.path,
      exists: state.exists,
      isDirectory: state.isDirectory,
      created: state.created,
      error: state.error,
    };
  });

  server.handle(searchVaultRpc, async ({ query, limit, folder, semantic }) => {
    const runtimeSettings = await readRuntimeSettings();
    const requestedFolder = (folder ?? "").trim();
    const normalizedFolder = requestedFolder.length === 0 ? "" : normalizeRoleDir(requestedFolder);
    if (normalizedFolder === null) {
      const note = `'${requestedFolder}' is not a folder inside the configured directory.`;
      return {
        query,
        hits: [],
        text: note,
        tookMs: 0,
        signals: [],
        note,
        enrichment: { enabled: runtimeSettings.obsidianApiEnabled, used: false, error: null },
      };
    }
    const opened = openRuntime(runtimeSettings);
    if ("error" in opened) {
      return {
        query,
        hits: [],
        text: opened.error,
        tookMs: 0,
        signals: [],
        note: opened.error,
        enrichment: { enabled: runtimeSettings.obsidianApiEnabled, used: false, error: null },
      };
    }
    try {
      const semanticWanted = semantic === undefined ? runtimeSettings.semanticSearch : semantic;
      const embedding =
        semanticWanted && query.length > 0 ? await embedQuery(runtimeSettings, query) : null;
      const fuzzy = await fuzzySearch(runtimeSettings, query, 20);
      return searchIndex(opened.runtime.store, {
        query,
        limit,
        folder: normalizedFolder,
        budgetChars: runtimeSettings.searchBudgetChars,
        snippetChars: runtimeSettings.snippetChars,
        dirs: opened.runtime.dirs,
        semantic: embedding?.vector
          ? { vector: embedding.vector, modelId: embedding.modelId }
          : null,
        fuzzy: fuzzy.hits,
        enrichment: { enabled: fuzzy.enabled, error: fuzzy.error },
      });
    } finally {
      opened.runtime.store.close();
    }
  });

  // Counts for the settings screen's "Check filters" action (0.32.0): what the
  // include folders and exclude globs on screen would keep, before they are
  // saved and a scan drops a folder nobody meant to hide.
  server.handle(previewIndexFilters, async ({ includeFolders, excludeGlobs }) => {
    const runtimeSettings = await readRuntimeSettings();
    return previewVaultFilters(runtimeSettings.vaultPath, {
      includeFolders: includeFolders ?? runtimeSettings.includeFolders,
      excludeGlobs: excludeGlobs ?? runtimeSettings.excludeGlobs,
    });
  });

  server.handle(reindexVault, async () => {
    const outcome = await indexer.scanNow();
    if (!outcome) {
      const status = indexer.status();
      return {
        ok: false,
        notes: status.indexedNotes,
        chunks: status.indexedChunks,
        tookMs: 0,
        error:
          status.error ??
          (status.configured
            ? "Indexing is disabled or already running."
            : "Set the vault path in Settings → Plugins → Obsidian Bridge first."),
      };
    }
    return {
      ok: true,
      notes: outcome.notes,
      chunks: outcome.chunks,
      tookMs: outcome.tookMs,
      error: null,
    };
  });

  server.handle(readNote, async ({ path }) => {
    const runtimeSettings = await readRuntimeSettings();
    const opened = openRuntime(runtimeSettings);
    const empty = {
      path,
      title: path,
      frontmatter: "",
      headings: [],
      tags: [],
      links: [],
      backlinks: [],
      content: "",
      truncated: false,
    };
    if ("error" in opened) return notePreviewSchema.parse(empty);
    try {
      const note = readVaultNote(opened.runtime.root, path, {
        allowedExtensions: runtimeSettings.allowedExtensions,
      });
      if ("error" in note) {
        return notePreviewSchema.parse({ ...empty, content: note.error });
      }
      const api = createObsidianApi(runtimeSettings);
      const authority = api ? await api.noteLinks(path) : null;
      return notePreviewSchema.parse({
        path: note.path,
        title: note.parsed.title,
        frontmatter: note.parsed.frontmatterRaw,
        headings: note.parsed.headings.map((heading) => ({
          level: heading.level,
          text: heading.text,
        })),
        tags: note.parsed.tags,
        links: opened.runtime.store
          .outgoingLinks(path)
          .map((link) => ({ target: link.raw_target, resolved: link.target_path })),
        backlinks: authority?.links?.backlinks ?? opened.runtime.store.backlinksOf(path),
        content: note.text,
        truncated: note.truncated,
      });
    } finally {
      opened.runtime.store.close();
    }
  });

  server.handle(openInObsidian, async ({ path: notePath }) => {
    const runtimeSettings = await readRuntimeSettings();
    const api = createObsidianApi(runtimeSettings);
    if (!api) {
      return {
        ok: false,
        error:
          "Obsidian enrichment is off. Enable it in Settings → Plugins → Obsidian Bridge and start Obsidian with the Local REST API plugin.",
      };
    }
    const opened = openRuntime(runtimeSettings);
    if ("error" in opened) return { ok: false, error: opened.error };
    try {
      // Refuse paths outside the configured directory (and `.obsidian/`)
      // before handing anything to the API.
      const note = readVaultNote(opened.runtime.root, notePath, {
        maxBytes: 1024,
        allowedExtensions: runtimeSettings.allowedExtensions,
      });
      if ("error" in note) return { ok: false, error: note.error };
    } finally {
      opened.runtime.store.close();
    }
    return api.openNote(notePath);
  });

  server.handle(testEnrichment, async () => {
    const runtimeSettings = await readRuntimeSettings();
    const api = new ObsidianApi({
      url: runtimeSettings.obsidianApiUrl,
      apiKey: runtimeSettings.obsidianApiKey,
    });
    return api.probe();
  });

  server.handle(searchNotesForAttachment, async ({ query }) => {
    const runtimeSettings = await readRuntimeSettings();
    const opened = openRuntime(runtimeSettings);
    if ("error" in opened) return { items: [] };
    try {
      const result = searchIndex(opened.runtime.store, {
        query,
        limit: 8,
        budgetChars: 4000,
        snippetChars: 300,
        dirs: opened.runtime.dirs,
      });
      const items: Array<{
        id: string;
        identifier: string;
        title: string;
        subtitle: string;
        url: string;
        text: string;
        resourceType: string;
      }> = [];
      for (const hit of result.hits) {
        const note = readVaultNote(opened.runtime.root, hit.path, {
          maxBytes: 4 * 1024 * 1024,
          allowedExtensions: runtimeSettings.allowedExtensions,
        });
        if ("error" in note) continue;
        const absolute = path.join(opened.runtime.root, hit.path);
        const text =
          note.text.length > 40_000
            ? `${note.text.slice(0, 40_000)}\n\n[truncated by Obsidian Bridge]`
            : note.text;
        items.push({
          id: hit.path,
          identifier: hit.path,
          title: hit.title,
          subtitle: `${hit.role}${hit.heading.length > 0 ? ` · ${hit.heading}` : ""}`,
          url: `obsidian://open?path=${encodeURIComponent(absolute)}`,
          text,
          resourceType: "obsidian-note",
        });
      }
      return { items };
    } finally {
      opened.runtime.store.close();
    }
  });

  // -------------------------------------------------------------------------

  return () => {
    removeSettingsListener();
    removeCreateHook();
    removeOpenHook();
    // The config entry stays on shutdown. Paseo reloads the plugin on every
    // update, and a live OpenCode session drops a namespace that disappears
    // from its config mid-turn; a stale entry after an uninstall is the smaller
    // price, and the agent's Remove button still deletes it on request.
    void indexer.stop();
  };
}
