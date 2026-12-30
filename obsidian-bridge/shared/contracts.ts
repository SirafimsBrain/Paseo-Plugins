import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";
import type { Continuation } from "./continuation";

/**
 * Shared contracts: value types used by the plugin server, the MCP bundle and
 * the Paseo UI, plus the plugin RPC surface (UI ↔ plugin server).
 */

/** One search hit as it leaves the retrieval layer. */
export const searchHitSchema = z.object({
  /** Vault-relative note path, e.g. `Projects/orion/Research/queue.md`. */
  path: z.string(),
  title: z.string(),
  /** Heading path inside the note, `""` for the introduction. */
  heading: z.string(),
  /** Highlighted snippet (FTS5 markers stripped, truncated). */
  snippet: z.string(),
  /** Fused relevance score, higher is better. */
  score: z.number(),
  /** Number of notes linking to this one. */
  backlinks: z.number().int(),
  /** Directory role the note lives in (`workspace` when outside every role). */
  role: z.enum(["workspace", "inbox", "out", "raw"]),
  /** Callout type when the hit answered from a callout block (`warning`), else null. */
  callout: z.string().nullable(),
  /**
   * `base` for an Obsidian `.base` file (read with `obsidian_read`), `canvas`
   * for a `.canvas` board (open with `canvas_read`). Absent for a note (0.34.0).
   */
  kind: z.enum(["base", "canvas"]).optional(),
  /**
   * True when the note matched only some query words, through the `OR` top-up
   * that runs when the `AND` pass found too little (0.26.24). Such a hit is
   * evidence of a shared word, not of an answer to the whole query.
   */
  weakMatch: z.boolean().optional(),
});

export type SearchHit = z.infer<typeof searchHitSchema>;

export const searchResultSchema = z.object({
  query: z.string(),
  hits: z.array(searchHitSchema),
  /** Text block packed into the configured character budget. */
  text: z.string(),
  tookMs: z.number().int(),
  /** Signals that actually contributed (e.g. ["chunks","titles","graph"]). */
  signals: z.array(z.string()),
  /** Set when the vault is not configured or the index is empty. */
  note: z.string().nullable(),
  /** Whether Obsidian's own fuzzy search joined the fusion, and why not. */
  enrichment: z.object({
    enabled: z.boolean(),
    used: z.boolean(),
    error: z.string().nullable(),
  }),
  /** Truncation protocol (0.18.12): total candidates and what was hidden. */
  total: z.number().int().nonnegative().optional(),
  omitted: z.number().int().nonnegative().optional(),
  truncated: z.boolean().optional(),
  continuation: z.custom<Continuation | null>().optional(),
});

export type SearchResult = z.infer<typeof searchResultSchema>;

/** Optional Obsidian enrichment (Local REST API plugin). */
export const enrichmentStatusSchema = z.object({
  enabled: z.boolean(),
  url: z.string(),
  reachable: z.boolean(),
  authenticated: z.boolean(),
  version: z.string().nullable(),
  /** True while vault event streams are connected (plugin process only). */
  events: z.boolean(),
  lastEventAt: z.string().nullable(),
  error: z.string().nullable(),
});

export type EnrichmentStatus = z.infer<typeof enrichmentStatusSchema>;

/** Live status of the vault and its index. */
export const vaultStatusSchema = z.object({
  vaultPath: z.string(),
  configured: z.boolean(),
  vaultExists: z.boolean(),
  /** True when the directory carries `.obsidian`. */
  isObsidianVault: z.boolean(),
  indexingEnabled: z.boolean(),
  indexedNotes: z.number().int(),
  indexedChunks: z.number().int(),
  indexedLinks: z.number().int(),
  unresolvedLinks: z.number().int(),
  indexBytes: z.number().int(),
  lastScanAt: z.string().nullable(),
  lastChangeAt: z.string().nullable(),
  /** Last scan summary (0.10.11): what it did, how long it took and what it skipped. */
  scan: z.object({
    full: z.boolean(),
    at: z.string().nullable(),
    tookMs: z.number().int(),
    scanned: z.number().int(),
    removed: z.number().int(),
    skipped: z.number().int(),
    unreadable: z.number().int(),
  }),
  /** Timestamp of the last full (forced) scan, persisted in the index. */
  lastFullScanAt: z.string().nullable(),
  watching: z.boolean(),
  indexRunning: z.boolean(),
  readOnly: z.boolean(),
  dbPath: z.string().nullable(),
  error: z.string().nullable(),
  /** Vault-relative directory map the agents are told about. */
  directories: z.object({
    workspace: z.string(),
    inbox: z.string().nullable(),
    out: z.string().nullable(),
    raw: z.string().nullable(),
  }),
  /**
   * Planning root (0.11.11): where `plan_*` works. `path` is null and `exists`
   * false when the configured directory does not exist yet.
   */
  plan: z.object({
    root: z.string(),
    path: z.string().nullable(),
    exists: z.boolean(),
  }),
  /** Optional Obsidian-side enrichment; `enabled: false` is a normal state. */
  enrichment: enrichmentStatusSchema,
  /** Semantic layer: model, vector coverage and background job. */
  embedding: z.object({
    enabled: z.boolean(),
    model: z.string(),
    dtype: z.string(),
    /** `unavailable` = enabled but the model could not be loaded. */
    state: z.enum(["idle", "running", "done", "error", "unavailable"]),
    chunks: z.number().int(),
    embedded: z.number().int(),
    stale: z.number().int(),
    done: z.number().int(),
    total: z.number().int(),
    modelLoaded: z.boolean(),
    rssMb: z.number().nullable(),
    error: z.string().nullable(),
    note: z.string().nullable(),
  }),
  /**
   * Memory of the process that answered. Policy (owner decision): up to 2 GB
   * is normal and silent, 2-4 GB is reported as a warning, and the project
   * never imposes a hard memory limit.
   */
  memory: z.object({
    rssMb: z.number(),
    level: z.enum(["ok", "warning", "high"]),
    note: z.string().nullable(),
  }),
});

export type VaultStatus = z.infer<typeof vaultStatusSchema>;

/** Result of validating a candidate vault path (settings screen "Check"). */
export const verifyVaultResultSchema = z.object({
  ok: z.boolean(),
  path: z.string(),
  exists: z.boolean(),
  isDirectory: z.boolean(),
  isObsidianVault: z.boolean(),
  /** Markdown files found in a bounded walk (capped, see `capped`). */
  markdownFiles: z.number().int(),
  capped: z.boolean(),
  /** A few note paths, to show the user what was found. */
  sample: z.array(z.string()),
  error: z.string().nullable(),
});

export type VerifyVaultResult = z.infer<typeof verifyVaultResultSchema>;

/** A note as rendered by the panel's preview. */
export const notePreviewSchema = z.object({
  path: z.string(),
  title: z.string(),
  frontmatter: z.string(),
  headings: z.array(z.object({ level: z.number().int(), text: z.string() })),
  tags: z.array(z.string()),
  links: z.array(z.object({ target: z.string(), resolved: z.string().nullable() })),
  backlinks: z.array(z.string()),
  content: z.string(),
  truncated: z.boolean(),
});

export type NotePreview = z.infer<typeof notePreviewSchema>;

// ---------------------------------------------------------------------------
// Plugin RPC surface (Paseo UI ↔ plugin server).
// ---------------------------------------------------------------------------

/** Current vault/index status; polled by the panel and the settings screen. */
export const vaultStatus = defineRpc({
  name: "obsidian-bridge.status",
  permissions: "daemon.read",
  input: z.object({}),
  output: vaultStatusSchema,
});

/**
 * Validates a candidate vault path without saving it. Backs the "Check path"
 * action so a typo is caught before indexing starts.
 */
export const verifyVault = defineRpc({
  name: "obsidian-bridge.verify-vault",
  permissions: "workspace.read",
  input: z.object({ path: z.string().trim().min(1).max(1024) }),
  output: verifyVaultResultSchema,
});

/**
 * State of the planning base folder (`<vaultPath>/<planRoot>`), used by the
 * settings screen's "Check folder" / "Create folder" actions.
 */
export const planDirectorySchema = z.object({
  /** Normalized vault-relative folder that was checked. */
  folder: z.string(),
  absolute: z.string().nullable(),
  exists: z.boolean(),
  isDirectory: z.boolean(),
  /** True only when the call itself created the folder. */
  created: z.boolean(),
  error: z.string().nullable(),
});

export type PlanDirectoryState = z.infer<typeof planDirectorySchema>;

/**
 * Checks that the configured planning folder exists, or creates it on request.
 * Confined to the configured directory; the per-project subfolder is still
 * created by `plan_*` itself.
 */
export const checkPlanDirectory = defineRpc({
  name: "obsidian-bridge.plan-directory",
  permissions: "workspace.read",
  input: z.object({
    /** Folder to check; empty uses the saved "Planning directory" setting. */
    path: z.string().trim().max(512).optional(),
    create: z.boolean().optional(),
  }),
  output: planDirectorySchema,
});

/** Agent whose own MCP config file the plugin can write (0.29.25). */
export const agentMcpIdSchema = z.enum(["opencode", "kilo", "cline", "pi"]);

export type AgentMcpId = z.infer<typeof agentMcpIdSchema>;

/**
 * Where the plugin registered itself: agent MCP config files and installed
 * skill copies. Backs the settings screen's per-agent rows.
 *
 * `configs` is one row per agent with a stable `id`, and `skills` is one row per
 * skills root with the counts the Install/Update/Remove row needs — the screen
 * acts on a row, so the row carries the identity the action takes.
 */
export const agentIntegrationStatusSchema = z.object({
  refreshedAt: z.string(),
  configs: z.array(
    z.object({
      id: agentMcpIdSchema,
      label: z.string(),
      path: z.string(),
      detected: z.boolean(),
      installed: z.boolean(),
      upToDate: z.boolean().nullable(),
      error: z.string().nullable(),
    }),
  ),
  skills: z.array(
    z.object({
      /** Stable root id, e.g. `shared` or `opencode-config`. */
      id: z.string(),
      label: z.string(),
      root: z.string(),
      detected: z.boolean(),
      /** Copies of the plugin's skills present at this root. */
      installed: z.number().int().nonnegative(),
      /** Skills the plugin ships. */
      total: z.number().int().nonnegative(),
      /** True when every shipped skill is present and current. */
      upToDate: z.boolean(),
    }),
  ),
  skillSource: z.string().nullable(),
});

export type AgentIntegrationStatus = z.infer<typeof agentIntegrationStatusSchema>;

/** Registration and skill state, refreshed on demand from the settings screen. */
export const agentIntegrationStatus = defineRpc({
  name: "obsidian-bridge.agent-integration",
  permissions: "daemon.read",
  input: z.object({}),
  output: agentIntegrationStatusSchema,
});

/**
 * Result of removing the plugin's integration from the agents: what was
 * deleted, what could not be, and the registration state afterwards (so the
 * screen refreshes without a second round trip).
 */
export const agentIntegrationRemovalSchema = z.object({
  ok: z.boolean(),
  removed: z.array(z.string()),
  errors: z.array(z.string()),
  status: agentIntegrationStatusSchema,
});

export type AgentIntegrationRemoval = z.infer<typeof agentIntegrationRemovalSchema>;

/**
 * One explicit registration action for one agent's MCP config file (0.29.25).
 *
 * `register` writes (or refreshes) the entry, `remove` deletes it. Nothing runs
 * on a timer behind the screen: the settings row the user pressed is the only
 * thing that changes a config file.
 */
export const configureAgentMcp = defineRpc({
  name: "obsidian-bridge.configure-agent-mcp",
  input: z.object({
    agent: agentMcpIdSchema,
    action: z.enum(["register", "remove"]),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable(),
    /** Registration state after the action, so the row updates in one round trip. */
    status: agentIntegrationStatusSchema,
  }),
});

/**
 * One explicit skill action for one skills root (0.29.25): install (which also
 * repairs stale copies) or remove. The plugin never edits a root the user did
 * not pick, and never creates a root that does not exist.
 */
export const configureAgentSkill = defineRpc({
  name: "obsidian-bridge.configure-agent-skill",
  input: z.object({
    root: z.string().trim().min(1).max(256),
    action: z.enum(["install", "remove"]),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable(),
    /** Files written (install) or deleted (remove). */
    changed: z.array(z.string()),
    status: agentIntegrationStatusSchema,
  }),
});

/**
 * Removes every entry the plugin wrote into agent configuration: the OpenCode,
 * Kilo, Cline and Pi MCP registrations, the installed skill directories, and
 * the saved MCP server of the agents this plugin created. Nothing is written
 * back afterwards, because registration only happens when a row is pressed.
 */
export const removeAgentIntegration = defineRpc({
  name: "obsidian-bridge.remove-agent-integration",
  input: z.object({}),
  output: agentIntegrationRemovalSchema,
});

/** Runs a retrieval query through the same engine the agents use. */
export const searchVaultRpc = defineRpc({
  name: "obsidian-bridge.search",
  permissions: "workspace.read",
  input: z.object({
    query: z.string().trim().min(1).max(1000),
    limit: z.number().int().min(1).max(50).optional(),
    folder: z.string().trim().max(512).optional(),
    /** Force the semantic signal on/off for this query. */
    semantic: z.boolean().optional(),
  }),
  output: searchResultSchema,
});

/** Forces a full reconcile of the index against the vault on disk. */
export const reindexVault = defineRpc({
  name: "obsidian-bridge.reindex",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    notes: z.number().int(),
    chunks: z.number().int(),
    tookMs: z.number().int(),
    error: z.string().nullable(),
  }),
});

/**
 * What the current include/exclude rules keep and drop (settings screen).
 *
 * The counts come from the same bounded walk the scanner uses, so the screen can
 * say "12 of 6400 notes are hidden" before the user saves a glob that quietly
 * removes a whole folder from search (0.32.0).
 */
export const indexFilterPreviewSchema = z.object({
  ok: z.boolean(),
  /** Markdown files the walk found, before the include/exclude rules. */
  total: z.number().int(),
  /** Files the rules keep. */
  included: z.number().int(),
  /** Files the rules drop. */
  excluded: z.number().int(),
  /** The walk stopped at its limit, so the counts are a floor. */
  capped: z.boolean(),
  /** A few dropped paths, to show what a glob matched. */
  sampleExcluded: z.array(z.string()),
  error: z.string().nullable(),
});

export type IndexFilterPreview = z.infer<typeof indexFilterPreviewSchema>;

/** Counts what the include folders and exclude globs keep, without saving them. */
export const previewIndexFilters = defineRpc({
  name: "obsidian-bridge.preview-filters",
  permissions: "workspace.read",
  input: z.object({
    includeFolders: z.string().max(2000).optional(),
    excludeGlobs: z.string().max(2000).optional(),
  }),
  output: indexFilterPreviewSchema,
});

/** Opens a note in the Obsidian application (Local REST API, optional). */
export const openInObsidian = defineRpc({
  name: "obsidian-bridge.open-in-obsidian",
  input: z.object({ path: z.string().trim().min(1).max(1024) }),
  output: z.object({ ok: z.boolean(), error: z.string().nullable() }),
});

/**
 * Live status stream (0.9.11, Paseo 0.16.0 `addSubscription`).
 *
 * The screen and the workspace tab no longer poll: the plugin pushes a complete
 * snapshot on subscribe and again whenever the indexer changes something (a scan,
 * a watched-note flush, a reconcile, a settings change). Every event carries the
 * whole status, so a subscriber that missed one is still correct after the next.
 */
export const statusStream = defineSubscription({
  name: "obsidian-bridge.status-stream",
  permissions: "daemon.read",
  input: z.object({}),
  event: z.object({
    at: z.string(),
    status: vaultStatusSchema,
  }),
});

/** Fresh probe of the Local REST API, used by the settings screen. */
export const testEnrichment = defineRpc({
  name: "obsidian-bridge.test-enrichment",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({
    ok: z.boolean(),
    authenticated: z.boolean(),
    version: z.string().nullable(),
    error: z.string().nullable(),
  }),
});

/** Full note preview for the panel. */
export const readNote = defineRpc({
  name: "obsidian-bridge.note",
  permissions: "workspace.read",
  input: z.object({ path: z.string().trim().min(1).max(1024) }),
  output: notePreviewSchema,
});
