import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * A single persisted agent session discovered on the daemon machine.
 *
 * `provider` is the stable store id (cline, opencode, kilo, qwen-code, kimi, pi,
 * acpx), not the Paseo provider label, so the UI can group and filter reliably.
 */
export const agentSessionSchema = z.object({
  provider: z.string(),
  id: z.string(),
  title: z.string().nullable(),
  cwd: z.string().nullable(),
  createdAt: z.string().nullable(),
  updatedAt: z.string().nullable(),
  sizeBytes: z.number().nullable(),
  /** True while the owning agent process is still running the session. */
  running: z.boolean(),
  /**
   * Messages waiting in the agent's Paseo queue (0.9.3, Paseo 0.19.0). The queue
   * lives on the host and survives daemon restarts, so a session can be quiet and
   * still have work behind it. `null` when it was not read (no linked agent, not
   * running) or the daemon did not answer.
   */
  queued: z.number().int().min(0).nullable().optional(),
  /**
   * The session's directory belongs to a workspace Paseo marked untrusted — a
   * worktree cut from a fork change request (0.9.3, Paseo 0.19.0). Unknown
   * workspaces read as trusted; see `server/untrusted.ts`.
   */
  untrusted: z.boolean().optional(),
  /** Set when a Paseo agent record references this session. */
  paseoAgent: z
    .object({
      id: z.string(),
      title: z.string().nullable(),
      archived: z.boolean(),
    })
    .nullable(),
});

export type AgentSession = z.infer<typeof agentSessionSchema>;

export const providerStatusSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** The store exists or the agent CLI was found on this machine. */
  detected: z.boolean(),
  /** Deletion is implemented and usable for this provider. */
  deletable: z.boolean(),
  /** Human readable source: session directory, database, or CLI path. */
  detail: z.string(),
  count: z.number(),
  /**
   * Size of the whole store. Database-backed agents keep every transcript in one
   * SQLite file, so per-session sizes are unknown and this is what the panel
   * shows instead.
   */
  storeBytes: z.number().nullable(),
  /**
   * The store keeps its sessions in SQLite, so it can be compacted with the
   * database's own `VACUUM` (`session-manager.compact`).
   */
  compactable: z.boolean(),
  error: z.string().nullable(),
});

export type ProviderStatus = z.infer<typeof providerStatusSchema>;

export const sessionTargetSchema = z.object({
  provider: z.string(),
  id: z.string(),
});

export type SessionTarget = z.infer<typeof sessionTargetSchema>;

export const listSessions = defineRpc({
  name: "session-manager.list",
  permissions: "daemon.read",
  input: z.object({
    /** Ignore the short-lived listing cache and rescan every provider. */
    refresh: z.boolean().optional(),
  }),
  output: z.object({
    sessions: z.array(agentSessionSchema),
    providers: z.array(providerStatusSchema),
    scannedAt: z.string(),
  }),
});

export const deleteSession = defineRpc({
  name: "session-manager.delete",
  input: z.object({
    provider: z.string(),
    id: z.string(),
    /** Delete even when the session is running or referenced by an open Paseo agent. */
    force: z.boolean().optional(),
  }),
  output: z.object({
    deleted: z.boolean(),
    error: z.string().nullable(),
  }),
});

export const deleteSessions = defineRpc({
  name: "session-manager.delete-batch",
  input: z.object({
    targets: z.array(sessionTargetSchema),
    force: z.boolean().optional(),
  }),
  output: z.object({
    deleted: z.number(),
    failures: z.array(
      z.object({
        provider: z.string(),
        id: z.string(),
        error: z.string(),
      }),
    ),
  }),
});

/**
 * Reopens the agent's provider session (`agents.ref(id).reload()`), which reruns
 * `before("agent.session_open")` and recomputes the runtime state a list/delete
 * relies on. The server side also drops its listing cache afterwards, so the panel's
 * next read is fresh instead of waiting out the 30-second TTL.
 *
 * The supported answer to a stale "still running" flag (§18.3 item 3): reopening is
 * the step that reconciles the session with its provider.
 */
export const refreshSession = defineRpc({
  name: "session-manager.refresh",
  input: z.object({ agentId: z.string().trim().min(1) }),
  output: z.object({
    ok: z.boolean(),
    /** Set when the reload was refused (unknown agent, busy session, …). */
    error: z.string().nullable(),
  }),
});

export const exportSession = defineRpc({
  name: "session-manager.export",
  permissions: "daemon.read",
  input: z.object({
    provider: z.string(),
    id: z.string(),
  }),
  output: z.object({
    exported: z.boolean(),
    /** Absolute path of the written export, on the daemon host. */
    path: z.string().nullable(),
    bytes: z.number().nullable(),
    error: z.string().nullable(),
  }),
});

export const sqliteDatabaseSchema = z.object({
  path: z.string(),
  label: z.string(),
  before: z.number().nullable(),
  after: z.number().nullable(),
  freed: z.number().nullable(),
  error: z.string().nullable(),
});

export type SqliteDatabaseOutcome = z.infer<typeof sqliteDatabaseSchema>;

/**
 * Standard SQLite compaction (`VACUUM` + `wal_checkpoint(TRUNCATE)`) of a
 * provider's session database.
 *
 * It rewrites the file from its live pages — no row changes — which is the only
 * supported way to return the space a deleted session left as free pages. A
 * provider that keeps its sessions as files reports `compactable: false`, and
 * the panel hides the button for it.
 */
export const compactStore = defineRpc({
  name: "session-manager.compact",
  input: z.object({ provider: z.string() }),
  output: z.object({
    /** True only when every database of the store was compacted. */
    ok: z.boolean(),
    /** Totals over the databases that exist on the host. */
    before: z.number().nullable(),
    after: z.number().nullable(),
    freed: z.number().nullable(),
    databases: z.array(sqliteDatabaseSchema),
    error: z.string().nullable(),
  }),
});
