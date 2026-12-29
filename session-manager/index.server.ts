import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  listSessions,
  deleteSession,
  deleteSessions,
  exportSession,
  refreshSession,
  compactStore,
} from "./shared/session-manager";
import { sessionManagerSettings } from "./shared/settings";
import { formatBytes } from "./shared/session-summary";
import {
  invalidateListing,
  listAgentSessions,
  deleteAgentSession,
  deleteAgentSessionsBatch,
  setDisabledProviders,
} from "./server/session-manager";
import { configureDataDir } from "./server/data-dir";
import { setBinaryOverrides } from "./server/binary-overrides";
import { exportAgentSession } from "./server/exports";
import { compactAgentStores } from "./server/compact";
import {
  forgetWorkspaceTrust,
  isUntrusted,
  recordPathTrust,
  recordWorkspaceTrust,
} from "./server/untrusted";

export default function contribute(server: PluginServerContext) {
  configureDataDir(server.dataDir);
  const settings = server.registerSettings(sessionManagerSettings);

  // 0.13.0: agent enable/disable switches live in the settings screen. The
  // server mirrors `disabledProviders` into the session-manager module so every
  // listing and action respects the same set.
  const applySettings = (state: Awaited<ReturnType<typeof settings.read>>) => {
    if (state.status !== "ready") return;
    const values = state.values as { disabledProviders?: unknown } | null | undefined;
    const disabled = Array.isArray(values?.disabledProviders)
      ? values.disabledProviders.filter((id): id is string => typeof id === "string")
      : [];
    setDisabledProviders(disabled);
    const rawPaths = (state.values as { binaryPaths?: unknown } | null | undefined)?.binaryPaths;
    const paths: Record<string, string> = {};
    if (rawPaths && typeof rawPaths === "object" && !Array.isArray(rawPaths)) {
      for (const [id, value] of Object.entries(rawPaths as Record<string, unknown>)) {
        if (typeof value === "string" && value.trim().length > 0) {
          paths[id] = value.trim();
        }
      }
    }
    setBinaryOverrides(paths);
  };
  void settings.read().then(applySettings, () => undefined);
  const unsubscribeSettings = settings.subscribe((state) => {
    applySettings(state);
  });
  // The listing answers with the daemon in reach so a running session can report its
  // queue depth (0.9.3, Paseo 0.19.0). The handler context carries the SDK.
  server.handle(listSessions, (input, { paseo }) => listAgentSessions(input, paseo));
  server.handle(deleteSession, deleteAgentSession);
  server.handle(deleteSessions, deleteAgentSessionsBatch);
  server.handle(exportSession, exportAgentSession);

  // Standard SQLite compaction of a provider's session store (`VACUUM`). The
  // store size in the cached listing changes with it, so the entry is dropped
  // and the panel's next read reports the post-compaction numbers.
  server.handle(compactStore, async (input) => {
    const result = await compactAgentStores(input);
    invalidateListing(input.provider);
    console.log(
      `[session-manager] compacted ${input.provider}: ${
        result.ok ? `${result.before ?? 0} -> ${result.after ?? 0} bytes` : result.error
      }`,
    );
    // One closure-supplied notification per finished compaction (0.9.3, §27.7 item 4):
    // a `VACUUM` over a large store runs for minutes, and the settings screen it was
    // started from is easy to navigate away from. Sending is best-effort — a client
    // that never asks for notifications, or a daemon without the API, must not turn a
    // successful compaction into a failed RPC.
    void server.notifications
      .send({
        title: "Agent session store compacted",
        body: result.ok
          ? `${input.provider}: ${formatBytes(result.before)} -> ${formatBytes(result.after)}` +
            (result.freed !== null ? ` (${formatBytes(result.freed)} freed)` : "")
          : `${input.provider}: ${result.error ?? "compaction failed"}`,
        key: `compact:${input.provider}`,
        open: { type: "screen", screenId: "session-manager-settings" },
      })
      .catch(() => undefined);
    return result;
  });

  // The listing cache (30 s, see server/session-manager.ts) also carries the
  // "still running" and "due for cleanup" hints. Paseo 0.14.0 releases idle agent
  // runtimes after an hour and resumes them on the next prompt, so sessions now
  // close and reopen far more often — dropping the cache on every close keeps the
  // running flags honest instead of letting them age out (§18.3 item 1).
  // Registered through `server.addHook` — Paseo 0.15.0 renamed the event
  // `agent.closed` → `agent.close.after` and deprecated `server.on` (§19).
  const removeClosedHook = server.addHook("agent.close.after", async (event) => {
    invalidateListing();
    console.log(
      `[session-manager] agent closed (${event.agent.id}): listing cache invalidated`,
    );
  });

  // A close is not the only event that changes what the panel lists: archiving an
  // agent (or its workspace) removes it from the provider listing while its cached
  // entry — and the stale "still running" / "due for cleanup" hints derived from it
  // — keep being served for up to the TTL. Both archive events therefore drop the
  // cache as well (§19.3 item 1, shipped in 0.3.5).
  const removeAgentArchivedHook = server.addHook(
    "agent.archive.after",
    async (event) => {
      invalidateListing();
      console.log(
        `[session-manager] agent archived (${event.agent.id}): listing cache invalidated`,
      );
    },
  );

  // Paseo 0.22.2 `workspace.archive.before`: warn before an archive removes a
  // workspace whose data the trust ledger marks as untrusted (a fork change
  // request). The warning explains why the user may want to export first;
  // Paseo blocks the archive until the user forces it.
  const removeWorkspaceArchiveBeforeHook = server.addHook(
    "workspace.archive.before",
    async (event) => {
      const untrusted =
        event.workspace.untrusted ||
        isUntrusted({ workspaceId: event.workspace.id, cwd: event.workspace.cwd });
      if (!untrusted) return { warnings: [] };
      return {
        warnings: [
          {
            code: "session-manager-untrusted-workspace",
            message:
              "This workspace is marked untrusted (from a fork change request). " +
              "Archiving removes its agent session history; export the sessions you need first.",
          },
        ],
      };
    },
  );

  const removeWorkspaceArchivedHook = server.addHook(
    "workspace.archive.after",
    async (event) => {
      invalidateListing();
      forgetWorkspaceTrust(event.workspace.id);
      console.log(
        `[session-manager] workspace archived (${event.workspace.id}): listing cache invalidated`,
      );
    },
  );

  // --- Refresh: reopen the session so its runtime state is recomputed ----------
  // `reload()` reruns `agent.session_open`; invalidating here means the next list
  // reads the recomputed state rather than the cached snapshot (§18.3 item 3).
  server.handle(refreshSession, async (input, { paseo }) => {
    try {
      const result = await paseo.agents.ref(input.agentId).reload();
      if (result === null) {
        return { ok: false, error: `Agent ${input.agentId} not found or not reloadable.` };
      }
      invalidateListing();
      console.log(
        `[session-manager] reloaded agent ${input.agentId}: listing cache invalidated`,
      );
      return { ok: true, error: null };
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      console.error(`[session-manager] agent reload failed: ${message}`);
      return { ok: false, error: message };
    }
  });

  // -------------------------------------------------------------------------
  // Workspace trust ledger (0.9.3, Paseo 0.19.0 `untrusted`)
  //
  // Paseo marks a workspace cut from a fork change request as `untrusted`, but only
  // on the lifecycle snapshots — not on the client SDK and not on the agent hooks.
  // The flag is therefore recorded when Paseo hands it out, so the export action can
  // warn later. See `server/untrusted.ts` for why an unknown workspace is trusted.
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
          `[session-manager] workspace ${event.workspace.id} is untrusted: export will warn`,
        );
      }
    },
  );

  const removeWorktreeCreatedHook = server.addHook(
    "worktree.create.after",
    async (event) => {
      recordPathTrust(event.worktree.path, event.worktree.untrusted);
    },
  );

  return () => {
    unsubscribeSettings();
    removeClosedHook();
    removeAgentArchivedHook();
    removeWorkspaceArchiveBeforeHook();
    removeWorkspaceArchivedHook();
    removeWorkspaceCreatedHook();
    removeWorktreeCreatedHook();
  };
}
