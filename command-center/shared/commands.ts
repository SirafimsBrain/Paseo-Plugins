import { defineRpc } from "@getpaseo/plugin";
import { z } from "zod";
import { inputVariablesOf } from "./template";

/**
 * Commands are templates rendered into a prompt or shell line. A command never
 * executes on the daemon by itself: the client resolves the target workspace
 * and agent, then the daemon-side API creates the agent or sends the prompt.
 */
export const commandTypeSchema = z.enum(["prompt", "shell", "workflow"]);

/**
 * When a workflow step runs. `always` runs unconditionally; `on-success` only
 * when the immediately previous executed step succeeded and no earlier step
 * failed (so a cleanup step that succeeds does not re-arm it, and a first step
 * never runs under this condition); `on-failure` only when the immediately
 * previous executed step failed.
 */
export const workflowStepConditionSchema = z.enum(["always", "on-success", "on-failure"]);

export type WorkflowStepCondition = z.output<typeof workflowStepConditionSchema>;

/**
 * One step of a `workflow` command: another saved command plus its condition.
 * Steps reference prompt/shell commands only — nesting a workflow is rejected,
 * because it would make conditions and history summaries recursive.
 */
export const workflowStepSchema = z.object({
  commandId: z.string().min(1),
  condition: workflowStepConditionSchema.default("always"),
});

export type WorkflowStep = z.infer<typeof workflowStepSchema>;

/**
 * First-class input kinds (0.10.0). `text` is the historical free-form input;
 * `workspace` renders a picker of the loaded workspaces (the value is the
 * workspace name); `file` renders a path field with a directory browser backed
 * by the local daemon's file explorer. Stored commands without `kind` parse as
 * `text`, so the field is backward compatible.
 */
export const commandVariableKindSchema = z.enum(["text", "file", "workspace"]);

export type CommandVariableKind = z.output<typeof commandVariableKindSchema>;

/**
 * `{{input:name}}` / `{{input:name|default}}` — prompted at run time.
 * `{{workspace.name}}`, `{{workspace.path}}` — run-time workspace context.
 * `{{date}}` — current date, `{{time}}` — current time (server clock).
 */
export const commandVariableSchema = z.object({
  name: z.string().min(1),
  prompt: z.string().min(1),
  defaultValue: z.string().optional(),
  /** `text` for every pre-0.10.0 record (zod default). */
  kind: commandVariableKindSchema.default("text"),
});

/**
 * Provider-declared option values (0.13.0): the keys a provider publishes through
 * `providers.listControls` (`thinking`, mode flags, …). Stored on a command so
 * a saved command can pin them, and sent per run as `options`.
 */
export const providerOptionsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.boolean(), z.null()]),
);

export type ProviderOptions = z.infer<typeof providerOptionsSchema>;

export const commandSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  type: commandTypeSchema.default("prompt"),
  /**
   * Prompt text or shell line. Empty for `workflow` commands, which have no
   * template of their own; the editor and `validateCommandForSave` enforce the
   * per-type requirement (prompt/shell need a template, a workflow needs steps).
   */
  template: z.string().default(""),
  variables: z.array(commandVariableSchema).max(12).default([]),
  /** Workflow commands only: the ordered steps (max 20). Empty otherwise. */
  steps: z.array(workflowStepSchema).max(20).default([]),
  /** `agent` commands run against one workspace and never target a new one. */
  scope: z.enum(["global", "workspace"]).default("global"),
  /** Shell commands only: a title for the created terminal. */
  terminalName: z.string().optional(),
  /** Prompt commands only: `provider/model` of the agent created for a run. */
  provider: z.string().optional(),
  /**
   * Prompt commands only: provider option values the command pins (0.13.0), the
   * same keys `providers.listControls` reports (thinking level, mode flags, …).
   * A run-time pick in the run dialog overrides them for that run only.
   */
  providerOptions: providerOptionsSchema.optional(),
  /**
   * Prompt commands only: MCP servers attached to every agent created by this
   * command. Keys are server names, values are daemon MCP configs
   * (`McpServerConfig`: stdio `{type:"stdio",command,args?,env?}`, http
   * `{type:"http",url,headers?}`, sse `{type:"sse",url,headers?}`), e.g.
   * `{ "github": { "type": "http", "url": "https://api.github.com/mcp" } }`.
   * Sending to an existing agent does not change its MCP configuration.
   */
  mcpServers: z
    .record(
      z.string(),
      z.union([
        z.object({
          type: z.literal("stdio"),
          command: z.string().min(1),
          args: z.array(z.string()).optional(),
          env: z.record(z.string(), z.string()).optional(),
          alwaysLoad: z.boolean().optional(),
        }),
        z.object({
          type: z.literal("http"),
          url: z.string().min(1),
          headers: z.record(z.string(), z.string()).optional(),
          alwaysLoad: z.boolean().optional(),
        }),
        z.object({
          type: z.literal("sse"),
          url: z.string().min(1),
          headers: z.record(z.string(), z.string()).optional(),
          alwaysLoad: z.boolean().optional(),
        }),
      ]),
    )
    .optional(),
  /** Free-form grouping label managed via the categories RPCs; empty = uncategorized. */
  category: z.string().trim().max(40).optional(),
  favorite: z.boolean().default(false),
  createdAt: z.string(),
  updatedAt: z.string(),
  /** Monotonic usage counter for the "most used" ordering. */
  useCount: z.number().int().min(0).default(0),
});

export type CommandDefinition = z.infer<typeof commandSchema>;
export type CommandVariable = z.infer<typeof commandVariableSchema>;

/**
 * Per-type validation the Zod schema deliberately leaves out: `template` has a
 * default so stored workflow records parse, and `steps` defaults to [] for the
 * existing command types. Returns a user-facing message, or null when valid.
 *
 * Pure and library-aware, so the server save handler and `tests/workflows`
 * share exactly one definition of "a valid workflow".
 */
export function validateCommandForSave(
  command: CommandDefinition,
  library: CommandDefinition[],
): string | null {
  if (command.type === "workflow") {
    if (command.steps.length === 0) return "A workflow needs at least one step.";
    const byId = new Map(library.map((entry) => [entry.id, entry]));
    for (const [index, step] of command.steps.entries()) {
      if (step.commandId === command.id) {
        return `Step ${index + 1} points at the workflow itself.`;
      }
      const target = byId.get(step.commandId);
      if (!target) return `Step ${index + 1} references a command that no longer exists.`;
      if (target.type === "workflow") {
        return `Step ${index + 1} is a workflow; workflows cannot be nested.`;
      }
    }
    return null;
  }
  if (command.template.trim().length === 0) return "Template is required.";
  return null;
}

/**
 * Input values a stored command starts from: declared variables first, then
 * `{{input:...}}` names discovered in the template (the same merge the run
 * dialog performs). Used to prefill the schedule dialog straight from the
 * saved command without opening the run dialog first.
 */
export function defaultValuesForCommand(command: CommandDefinition): Record<string, string> {
  const values: Record<string, string> = {};
  for (const variable of command.variables) values[variable.name] = variable.defaultValue ?? "";
  for (const variable of inputVariablesOf(command.template)) {
    if (!(variable.name in values)) values[variable.name] = variable.defaultValue ?? "";
  }
  return values;
}

/** One selectable model of a provider, as reported by the daemon. */
export interface ProviderModelInfo {
  id: string;
  label: string;
  isDefault: boolean;
}

/** An enabled provider with its models, qualified by host. Client-safe. */
export interface ProviderWithModels {
  id: string;
  serverId: string;
  hostLabel: string;
  models: ProviderModelInfo[];
}

/**
 * Full `provider/model` reference for `PaseoAgentConfig.provider`.
 *
 * The daemon splits the reference on the FIRST "/" (provider id) and looks up
 * the REMAINDER in that provider's model catalog — while the catalog lists
 * model ids that may themselves contain slashes (e.g. provider `opencode`
 * lists model id `opencode/mimo-v2.6-flash-free`). Hence the reference must
 * ALWAYS be composed as `<providerId>/<modelIdAsListed>`, even when the model
 * id already contains slashes: `opencode` + `opencode/mimo-v2.6-flash-free` =
 * `opencode/opencode/mimo-v2.6-flash-free`. Sending the model id alone
 * (`opencode/mimo-v2.6-flash-free`) does not error — the daemon silently falls
 * back to the provider default model instead.
 */
export function fullModelRef(providerId: string, modelId: string): string {
  return `${providerId}/${modelId.trim()}`;
}

/**
 * Resolves a stored or typed provider value against the live catalog.
 * Returns a verified full reference, or "" when nothing matches (callers fall
 * back to the default model). Handles stale values written before the
 * always-compose rule: a stored `opencode/mimo-v2.6-flash-free` is re-qualified
 * to `opencode/opencode/mimo-v2.6-flash-free` when that reference exists.
 */
export function resolveModelRef(providers: ProviderWithModels[], stored: string | null | undefined): string {
  const trimmed = (stored ?? "").trim();
  const known = new Set<string>();
  for (const provider of providers) {
    for (const model of provider.models) known.add(model.id);
  }
  if (trimmed.length > 0 && known.has(trimmed)) return trimmed;
  const slash = trimmed.indexOf("/");
  if (slash > 0) {
    const providerId = trimmed.slice(0, slash);
    const candidate = `${providerId}/${trimmed}`;
    if (known.has(candidate)) return candidate;
  }
  const all = providers.flatMap((provider) => provider.models);
  return (all.find((model) => model.isDefault) ?? all[0])?.id ?? "";
}

/** True when the value is usable as `PaseoAgentConfig.provider`. */
export function isFullModelRef(value: string | null | undefined): boolean {
  if (!value) return false;
  const trimmed = value.trim();
  const slash = trimmed.indexOf("/");
  return slash > 0 && slash < trimmed.length - 1;
}

/**
 * Normalizes a daemon `models` array into picker-ready entries, storing the
 * full `provider/model` reference as `id`. Non-selectable entries are dropped.
 * Returns null when the input is not an array (caller should fall back to
 * `listModels`), or an empty array when nothing usable was reported.
 */
export function normalizeProviderModels(raw: unknown, providerId: string): ProviderModelInfo[] | null {
  if (!Array.isArray(raw)) return null;
  const models: ProviderModelInfo[] = [];
  for (const item of raw) {
    if (typeof item !== "object" || item === null) continue;
    const record = item as Record<string, unknown>;
    if (record["isSelectable"] === false) continue;
    const rawId = record["id"];
    if (typeof rawId !== "string" || rawId.trim().length === 0) continue;
    const label = typeof record["label"] === "string" && record["label"].length > 0 ? record["label"] : rawId.trim();
    models.push({
      id: fullModelRef(providerId, rawId),
      label,
      isDefault: record["isDefault"] === true,
    });
  }
  return models;
}

/** One history entry per run, appended after the run is dispatched. */
export const historyEntrySchema = z.object({
  id: z.string(),
  commandId: z.string(),
  commandName: z.string(),
  /** Rendered prompt (input filled in) or shell line, as it was dispatched. */
  rendered: z.string(),
  targetWorkspaceId: z.string().nullable(),
  targetAgentId: z.string().nullable(),
  kind: z.enum(["new-agent", "existing-agent", "terminal", "workflow"]),
  ok: z.boolean(),
  error: z.string().nullable(),
  at: z.string(),
  /**
   * Messages still queued for `targetAgentId` when the history was read (0.15.6,
   * Paseo 0.19.0 `agents.ref(id).queue`). Unset when it was not read or the daemon
   * did not answer — unknown is not the same as zero.
   */
  queued: z.number().int().min(0).optional(),
  /** Workflow runs only: one entry per step, in execution order (0.7.0). */
  steps: z
    .array(
      z.object({
        commandId: z.string(),
        commandName: z.string(),
        condition: workflowStepConditionSchema,
        kind: z.enum(["new-agent", "existing-agent", "terminal", "workflow"]),
        ok: z.boolean(),
        error: z.string().nullable(),
        /** True when the condition kept the step from running. */
        skipped: z.boolean(),
      }),
    )
    .optional(),
  /** Full `provider/model` reference the run used; absent on old entries and shell runs. */
  provider: z.string().nullable().optional(),
  /** Input values the run was rendered with (for "Repeat"); absent on old entries. */
  values: z.record(z.string(), z.string()).optional(),
  /** Groups entries of one fan-out run; null for single runs. Absent on old entries. */
  batchId: z.string().nullable().optional(),
});

export type HistoryEntry = z.infer<typeof historyEntrySchema>;

/**
 * Turn-aware dispatch (`SendMessageOptions.activeTurnBehavior`, 0.11+ protocol,
 * `@getpaseo/client`): `interrupt` stops the running turn, `steer` delivers the
 * prompt into the running turn. No `queue` value exists — verified in
 * `@getpaseo/protocol@0.14.0`. 0.17 documents the omission rule instead of a
 * single default: an omitted value makes agent sources wait for the turn to end
 * and human sources interrupt, so every UI dispatch passes its chip explicitly.
 */
export const activeTurnBehaviorSchema = z.enum(["interrupt", "steer"]);

export type ActiveTurnBehavior = z.output<typeof activeTurnBehaviorSchema>;

export const runResultSchema = z.object({
  ok: z.boolean(),
  kind: z.enum(["new-agent", "existing-agent", "terminal", "workflow"]),
  workspaceId: z.string().nullable(),
  agentId: z.string().nullable(),
  terminalId: z.string().nullable(),
  title: z.string().nullable(),
  error: z.string().nullable(),
});

export type RunResult = z.infer<typeof runResultSchema>;

export const listCommands = defineRpc({
  name: "command-center.list",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({
    commands: z.array(commandSchema),
  }),
});

export const saveCommand = defineRpc({
  name: "command-center.save",
  input: z.object({
    /** Missing id means "create"; an unknown id is also treated as create. */
    command: commandSchema.partial({ id: true, createdAt: true }).optional(),
    /** When set together with `command`, `delete` runs after the save. */
    deleteId: z.string().optional(),
  }),
  output: z.object({
    saved: z.boolean(),
    id: z.string().nullable(),
    error: z.string().nullable(),
  }),
});

export const deleteCommand = defineRpc({
  name: "command-center.delete",
  input: z.object({ id: z.string() }),
  output: z.object({ deleted: z.boolean() }),
});

export const toggleFavorite = defineRpc({
  name: "command-center.favorite",
  input: z.object({ id: z.string(), favorite: z.boolean() }),
  output: z.object({ ok: z.boolean() }),
});

export const listHistory = defineRpc({
  name: "command-center.history",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({ entries: z.array(historyEntrySchema) }),
});

export const clearHistory = defineRpc({
  name: "command-center.history-clear",
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
});

export const runCommand = defineRpc({
  name: "command-center.run",
  input: z.object({
    commandId: z.string(),
    /** Final values for every declared variable, already validated client-side. */
    values: z.record(z.string(), z.string()),
    /** Required for `workspace` scope and for shell commands. */
    workspaceId: z.string().optional(),
    /** Send to an existing agent instead of creating a new one. */
    agentId: z.string().optional(),
    /** Create the agent in a branch-off worktree of the target workspace. */
    newWorktree: z.boolean().optional(),
    /** Run-time provider/model override; falls back to the stored command provider. */
    provider: z.string().optional(),
    /**
     * Turn-aware dispatch for runs against an existing agent (0.6.0): what
     * happens when the target agent is mid-turn. Omitted = the daemon decides by
     * message source (0.17: agent sources wait for the turn to end, human sources
     * interrupt); the run dialog always sends the chip it showed.
     */
    activeTurnBehavior: activeTurnBehaviorSchema.optional(),
    /**
     * Create the agent as a background agent (0.13.0, Paseo 0.16.0): hidden from
     * tabs, default lists and attention, still addressable by id. Ignored for
     * existing-agent and shell targets.
     */
    background: z.boolean().optional(),
    /** Run-time provider option overrides (0.13.0); merged over the command's own. */
    providerOptions: providerOptionsSchema.optional(),
  }),
  output: runResultSchema,
});

/** One fan-out target inside a batch run. All fields optional; the executor
 * falls back to the stored command defaults and the best-guess workspace. */
export const runTargetSchema = z.object({
  workspaceId: z.string().optional(),
  agentId: z.string().optional(),
  provider: z.string().optional(),
  newWorktree: z.boolean().optional(),
  /** Only meaningful for targets with an existing `agentId`. */
  activeTurnBehavior: activeTurnBehaviorSchema.optional(),
  /** Create the new agent for this target as a background agent (0.13.0). */
  background: z.boolean().optional(),
});

export type RunTarget = z.infer<typeof runTargetSchema>;

export const runBatch = defineRpc({
  name: "command-center.run-batch",
  input: z.object({
    commandId: z.string(),
    /** Final values for every declared variable, already validated client-side. */
    values: z.record(z.string(), z.string()),
    targets: z.array(runTargetSchema).min(1).max(20),
    /** Groups the recorded history entries; generated server-side when omitted. */
    batchId: z.string().optional(),
    /** Run-time provider option overrides (0.13.0); merged over the command's own. */
    providerOptions: providerOptionsSchema.optional(),
  }),
  output: z.object({
    results: z.array(runResultSchema),
  }),
});

/**
 * Attachment-source search: finds commands by name/template for the composer
 * attachment picker. Resolved items insert the rendered-free template text
 * (raw template — inputs stay as `{{input:…}}` tokens for the user to fill).
 */
export const searchCommandsForAttachment = defineRpc({
  name: "command-center.attachment-search",
  permissions: "daemon.read",
  input: z.object({ query: z.string() }),
  output: z.object({
    items: z.array(
      z.object({
        id: z.string(),
        identifier: z.string(),
        title: z.string(),
        subtitle: z.string().optional(),
        url: z.string(),
        text: z.string(),
        resourceType: z.string(),
      }),
    ),
  }),
});

/** One stored category label. `sortKey` is its lowercase name for stable ordering. */
export const categorySchema = z.object({
  name: z.string().trim().min(1).max(40),
  sortKey: z.string(),
});

export type CommandCategory = z.infer<typeof categorySchema>;

export const listCategories = defineRpc({
  name: "command-center.categories",
  permissions: "daemon.read",
  input: z.object({}),
  output: z.object({ categories: z.array(categorySchema) }),
});

/**
 * Save and/or delete categories in one call (the editor does not need two
 * round-trips). `deleteName` is matched exactly; commands referencing the
 * deleted category fall back to uncategorized server-side.
 */
export const saveCategories = defineRpc({
  name: "command-center.categories-save",
  input: z.object({
    /** Add or rename: missing `renameFrom` means create. */
    category: categorySchema.optional(),
    renameFrom: z.string().optional(),
    deleteName: z.string().optional(),
  }),
  output: z.object({
    ok: z.boolean(),
    error: z.string().nullable(),
  }),
});

export const appendHistory = defineRpc({
  name: "command-center.history-append",
  input: z.object({
    entry: historyEntrySchema.omit({ id: true, at: true }),
  }),
  output: z.object({
    ok: z.boolean(),
    id: z.string().nullable(),
  }),
});

/**
 * "Refresh Command Center tools" (0.6.0, recommendation §12.3 item 2): reopens
 * the agent's provider session through `agents.ref(id).reload()` (new in
 * 0.14.0), which reruns `before("agent.session_open")` — re-deriving the
 * `command_center_run` tool and the launch-only MCP servers of the last
 * command run against this agent. The supported answer to "this agent lost
 * its Command Center tools".
 */
export const agentReload = defineRpc({
  name: "command-center.agent-reload",
  input: z.object({ agentId: z.string().min(1) }),
  output: z.object({
    ok: z.boolean(),
    /** Refreshed agent title, when the daemon returned a snapshot. */
    title: z.string().nullable(),
    error: z.string().nullable(),
  }),
});
