import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";

/**
 * Shared contracts for the memory-flash-client plugin (Paseo UI ↔ plugin
 * server).
 *
 * A "connection" is one remote memory host: a machine running the
 * memory-flash plugin with its HTTP MCP endpoint enabled. The connection
 * carries the endpoint URL and the API key generated there; the key is
 * shown once on the memory host and pasted here by the user.
 *
 * The client identity (UUID + hostname) lives in plugin settings, not in
 * the connection, so every connection of this host presents the same
 * identity to the memory host.
 */

// ---------------------------------------------------------------------------
// Connections
// ---------------------------------------------------------------------------

/** Health of a connection, as observed by the last check. */
export const connectionStatusSchema = z
  .enum(["unknown", "ok", "error"])
  .default("unknown");

/** One remote memory host as shown in the UI. Never carries the full key. */
export const connectionSchema = z.object({
  id: z.string(),
  /** Human-readable name, e.g. "office-memory" or the host address. */
  label: z.string().min(1).max(80),
  /**
   * MCP endpoint URL of the memory host, e.g. `http://100.64.0.2:8787/mcp`.
   * The memory-flash plugin's HTTP server serves MCP at `/mcp`.
   */
  url: z.string().trim().min(1).max(500),
  /**
   * The API key (`mf_live_…`) generated on the memory host. The plugin
   * stores it verbatim in its private `connections.json` (mode 600) so it
   * can authenticate the injected MCP config; it is never sent to an
   * agent prompt, written to git, or logged. The UI shows only the prefix.
   */
  secret: z.string().min(1),
  /**
   * First characters of the secret, for recognizing it in the UI. A default
   * keeps a hand-edited `connections.json` that predates the field loadable;
   * `saveConnection` always writes the real prefix.
   */
  keyPrefix: z.string().default(""),
  /** Injected into agents when the connection is enabled. */
  enabled: z.boolean().default(true),
  status: connectionStatusSchema,
  lastError: z.string().nullable().default(null),
  checkedAt: z.string().nullable().default(null),
});

/** A connection as returned to the UI: the secret is stripped. */
export const connectionViewSchema = connectionSchema.omit({ secret: true });

export type Connection = z.infer<typeof connectionSchema>;
export type ConnectionView = z.infer<typeof connectionViewSchema>;

// ---------------------------------------------------------------------------
// Connection check (verify a host running memory-flash is reachable)
// ---------------------------------------------------------------------------

/**
 * Result of probing a memory host: `GET /healthz` (liveness) plus
 * `POST /mcp` `initialize` and `tools/list` with the Bearer key (the
 * handshake a real agent performs). All steps must pass for `ok`.
 */
export const connectionCheckSchema = z.object({
  ok: z.boolean(),
  status: z.enum(["ok", "error"]),
  latencyMs: z.number().int().nullable(),
  /** First failure, human-readable (401 → "the API key was rejected"). */
  error: z.string().nullable(),
  /** Server name reported by the memory host in the MCP handshake. */
  serverName: z.string().nullable(),
  /** Number of tools the memory host exposed to this key. */
  toolCount: z.number().int().nullable(),
  checkedAt: z.string(),
});

export type ConnectionCheck = z.infer<typeof connectionCheckSchema>;

// ---------------------------------------------------------------------------
// Conflict check (memory-flash-client next to memory-flash on one host)
// ---------------------------------------------------------------------------

/**
 * Coexistence report. memory-flash-client and memory-flash are *not*
 * mutually exclusive: the client may sit on the same machine as a memory
 * host, or next to a second memory-flash instance. The check makes the
 * situation explicit so a user who expected only a client (or expected a
 * memory host) sees why two plugins are present.
 */
export const conflictCheckSchema = z.object({
  /**
   * Always false today — the two plugins have disjoint surfaces and
   * store data. It is computed rather than hard-coded so that a future
   * real overlap (same MCP server name, same port, same store) has a
   * place to surface as a blocking conflict.
   */
  conflict: z.boolean(),
  /** Whether the memory-flash plugin is installed on this host. */
  memoryFlashInstalled: z.boolean(),
  /** Whether this client is the only memory-flash on the host (always true). */
  singleMemoryHost: z.boolean(),
  /**
   * Advisory note rendered in the UI when both plugins are present, e.g.
   * "memory-flash and memory-flash-client run on this host — this is
   * allowed; agents get the local stdio server and the remote HTTP one."
   */
  note: z.string().nullable(),
});

export type ConflictCheck = z.infer<typeof conflictCheckSchema>;

// ---------------------------------------------------------------------------
// Status
// ---------------------------------------------------------------------------

/** Runtime status of this client: identity + connection summary. */
export const clientStatusSchema = z.object({
  clientId: z.string(),
  hostname: z.string(),
  /** Effective host label shown to memory hosts (hostname override or OS name). */
  identityHost: z.string(),
  totalConnections: z.number().int(),
  enabledConnections: z.number().int(),
  okConnections: z.number().int(),
  injectIntoAgents: z.boolean(),
  mcpServerName: z.string(),
  /** Where the connections file lives (diagnostic; contains no secret). */
  connectionsPath: z.string(),
});

export type ClientStatus = z.infer<typeof clientStatusSchema>;

// ---------------------------------------------------------------------------
// RPC surface (Paseo UI ↔ plugin server)
// ---------------------------------------------------------------------------

export const listConnections = defineRpc({
  name: "memory-flash-client.connections",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({ connections: z.array(connectionViewSchema) }),
});

/** Create or update a connection. The secret is written, never returned. */
export const saveConnection = defineRpc({
  name: "memory-flash-client.connections-save",
  input: z.object({ connection: connectionSchema.omit({ keyPrefix: true, status: true, lastError: true, checkedAt: true }) }),
  output: z.object({ ok: z.boolean(), id: z.string(), error: z.string().nullable() }),
});

export const deleteConnection = defineRpc({
  name: "memory-flash-client.connections-delete",
  input: z.object({ id: z.string() }),
  output: z.object({ ok: z.boolean() }),
});

/** Probe a connection (health + MCP handshake with the stored key). */
export const checkConnection = defineRpc({
  name: "memory-flash-client.connections-check",
  permissions: "daemon.read",
  input: z.object({ id: z.string() }),
  output: connectionCheckSchema,
});

/** Probe an unsaved URL + key pair (the "Test" button in the add form). */
export const checkConnectionDraft = defineRpc({
  name: "memory-flash-client.connections-check-draft",
  permissions: "daemon.read",
  input: z.object({ url: z.string().trim().min(1).max(500), secret: z.string().min(1).max(400) }),
  output: connectionCheckSchema,
});

export const clientStatus = defineRpc({
  name: "memory-flash-client.status",
  permissions: "daemon.read",
  input: z.object({}),
  output: clientStatusSchema,
});

export const conflictCheck = defineRpc({
  name: "memory-flash-client.conflict-check",
  permissions: "daemon.read",
  input: z.object({}),
  output: conflictCheckSchema,
});

/**
 * Regenerates the client UUID. Rarely needed (e.g. the identity leaked);
 * the hostname is left untouched. Returns the new UUID.
 */
export const regenerateClientId = defineRpc({
  name: "memory-flash-client.regenerate-id",
  input: z.object({}),
  output: z.object({ clientId: z.string() }),
});

// ---------------------------------------------------------------------------
// Agent skill
//
// Installed on the *client* machine so its agents learn that the memory_*
// tools reach a shared team base owned by another machine, and use it as
// intensively as a local memory-flash agent would.
// ---------------------------------------------------------------------------

export const skillTargetSchema = z.object({
  id: z.string(),
  label: z.string(),
  /** Absolute directory that receives the skill folder. */
  path: z.string(),
  /** Whether the directory existed on this machine. */
  detected: z.boolean(),
});

export type SkillTarget = z.infer<typeof skillTargetSchema>;

export const skillStatusTargetSchema = skillTargetSchema.extend({
  installed: z.boolean(),
  /** True when the on-disk copy matches the bundled skill content. */
  upToDate: z.boolean().nullable(),
});

export type SkillStatusTarget = z.infer<typeof skillStatusTargetSchema>;

/** The bundled SKILL.md — shown as a preview in the settings screen. */
export const skillPreview = defineRpc({
  name: "memory-flash-client.skill-preview",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({ markdown: z.string() }),
});

export const installSkill = defineRpc({
  name: "memory-flash-client.skill-install",
  input: z.object({ targetId: z.string() }),
  output: z.object({ ok: z.boolean(), path: z.string().nullable(), error: z.string().nullable() }),
});

export const uninstallSkill = defineRpc({
  name: "memory-flash-client.skill-uninstall",
  input: z.object({ targetId: z.string() }),
  output: z.object({ ok: z.boolean(), error: z.string().nullable() }),
});

export const skillStatus = defineRpc({
  name: "memory-flash-client.skill-status",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({ targets: z.array(skillStatusTargetSchema) }),
});

/**
 * "Repair memory tools" (0.3.2): reopen the agent's provider session with its
 * current configuration, which reruns `before("agent.session_open")` and
 * re-contributes the remote HTTP MCP servers.
 *
 * This is the supported answer to a remote server that stopped reaching an
 * agent (the host only re-registers plugin servers while a session is being
 * opened): reload instead of recreating the agent.
 */
export const agentReload = defineRpc({
  name: "memory-flash-client.agent-reload",
  input: z.object({ agentId: z.string().trim().min(1) }),
  output: z.object({
    ok: z.boolean(),
    /** Set when the reload was refused (unknown agent, busy session, …). */
    error: z.string().nullable(),
  }),
});
