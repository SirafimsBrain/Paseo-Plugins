/**
 * Prompt blocks inserted into (or copied for) the user's Paseo composer.
 *
 * Style follows https://paseo.sh/docs/orchestration-workflows: one short
 * instruction naming the target and demanding Paseo orchestration — not a
 * manual. Agents already know the paseo_* tools; the block adds only what an
 * agent cannot guess: the exact ids, the daemon-reported-serverId rule, and a
 * hard stop so a failed preflight never turns into a connectivity
 * investigation (SSH probing, reading Paseo internals, retries, waiting) or
 * local fallback.
 *
 * Multi-agent fan-out: formatPaseoRemoteAgentsPrompt emits one header, one
 * compact line per target and one shared rule line, so a whole set of agents
 * is inserted as a single instruction.
 *
 * Display values coming from remote data (labels, titles) are sanitized to a
 * single quoted line so they can never inject instructions.
 */

export interface PaseoRemoteServerPromptInput {
  readonly serverId: string;
  readonly serverLabel?: string | null;
  readonly registrationId?: string | null;
}

export interface PaseoRemoteAgentPromptInput {
  readonly serverId: string;
  readonly serverLabel?: string | null;
  readonly agentId: string;
  readonly agentTitle?: string | null;
  /** Kept for caller compatibility; not rendered — the ids are the contract. */
  readonly provider?: string | null;
  readonly model?: string | null;
  readonly workspaceId?: string | null;
  readonly cwd?: string | null;
  readonly statusAtInsertion?: string | null;
}

/** One target line of a multi-agent fan-out block. */
export interface PaseoRemoteAgentTargetInput {
  readonly serverId: string;
  readonly serverLabel?: string | null;
  readonly agentId: string;
  readonly agentTitle?: string | null;
}

function required(value: string, name: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) throw new Error(`${name} must not be empty`);
  return trimmed;
}

function optional(value: string | null | undefined): string | null {
  if (value == null) return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Collapse remote-controlled display text to one safe quoted line, or null. */
export function sanitizeDisplayValue(value: string | null | undefined): string | null {
  const trimmed = optional(value);
  if (trimmed === null) return null;
  const flat = trimmed.replace(/[\r\n]+/g, " ").replace(/"/g, "'").replace(/\s{2,}/g, " ");
  return flat.length > 0 ? `"${flat}"` : null;
}

/** The hard stop: a failed preflight is reported in one line, never investigated. */
const STOP_RULE =
  "If Paseo reports the host offline/unknown or the agent missing, report that in one line and stop — do not research how to connect, do not inspect Paseo internals, do not use SSH or local agents.";

/** Minimal orchestration instruction for one Paseo host (agent chosen on the host). */
export function formatPaseoRemoteServerPrompt(input: PaseoRemoteServerPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  return [
    `PASEO ORCHESTRATION — run the task below on Paseo host ${label} with serverId=${serverId}.`,
    `Use Paseo's standard remote orchestration: paseo_list_hosts (require enabled+online, then use the serverId the daemon reports), paseo_list_agents(serverId) to pick an existing agent, paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}); create agents only if the task asks. ${STOP_RULE}`,
    "Task:",
  ].join("\n");
}

/**
 * Orchestration instruction that explicitly requires CREATING a new agent on
 * the remote host: workspace and provider/model are resolved on the
 * destination (remote creation needs both; caller defaults apply only to the
 * calling daemon), and the new agentId must be reported back — so the
 * orchestrating agent never has to guess or explore how to connect.
 */
export function formatPaseoRemoteServerNewAgentPrompt(
  input: PaseoRemoteServerPromptInput,
): string {
  const serverId = required(input.serverId, "serverId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  return [
    `PASEO ORCHESTRATION — create a NEW agent on Paseo host ${label} (serverId=${serverId}) and run the task below on it; do not run the task locally.`,
    `Steps, in order: paseo_list_hosts (require enabled+online, then use the serverId the daemon reports) → paseo_list_workspaces(serverId) and pick the workspace the task names (create one there only if the task asks for isolation) → paseo_list_profiles(serverId) and choose the profile whose notes best fit the task; if none fits, pick any provider configured on that host and say which you chose → paseo_create_agent({serverId, workspaceId, provider:"<profile provider/model>", title:"<short task title>", initialPrompt:<task below>, notifyOnFinish:true, settings:<profile modeId/thinking/features>}) → in your first reply report the new agentId, then monitor with paseo_get_agent_status({serverId, agentId}).`,
    STOP_RULE,
    "Task:",
  ].join("\n");
}

/** Minimal orchestration instruction for one existing agent on one Paseo host. */
export function formatPaseoRemoteAgentPrompt(input: PaseoRemoteAgentPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const agentId = required(input.agentId, "agentId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";
  const title = sanitizeDisplayValue(input.agentTitle);

  return [
    `PASEO ORCHESTRATION — send the task below to the EXISTING agent${title ? ` ${title}` : ""} agentId=${agentId} on Paseo host ${label} (serverId=${serverId}).`,
    `Use Paseo's standard remote orchestration: paseo_list_hosts (require enabled+online, then use the serverId the daemon reports), confirm with paseo_get_agent_status({serverId, agentId}), then paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}) with that exact pair in every call; never create a new agent or omit serverId. ${STOP_RULE}`,
    "Task:",
  ].join("\n");
}

/**
 * Minimal fan-out instruction: send the task to EACH listed existing agent.
 * One header, one line per target, one shared rule line.
 */
export function formatPaseoRemoteAgentsPrompt(
  targets: readonly PaseoRemoteAgentTargetInput[],
): string {
  if (targets.length === 0) throw new Error("at least one agent target is required");
  const lines = targets.map((target) => {
    const serverId = required(target.serverId, "serverId");
    const agentId = required(target.agentId, "agentId");
    const title = sanitizeDisplayValue(target.agentTitle);
    const label = sanitizeDisplayValue(target.serverLabel) ?? "(no label)";
    return `- ${title ?? "(untitled)"}: agentId=${agentId} serverId=${serverId} host ${label}`;
  });

  return [
    "PASEO ORCHESTRATION — send the task below to EACH existing agent listed (fan-out):",
    ...lines,
    `Use Paseo's standard remote orchestration per pair: paseo_list_hosts (require enabled+online, then use the serverId the daemon reports), then paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}) with that exact pair in every call; never create a new agent or omit serverId. ${STOP_RULE}`,
    "Task:",
  ].join("\n");
}
