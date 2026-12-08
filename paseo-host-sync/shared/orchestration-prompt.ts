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
 * Block privacy (0.5.2): every block ends with an ORCHESTRATION NOTICE line
 * and a "---" divider directly above "Task:". The divider makes the boundary
 * machine-explicit: everything above it is private instruction for the
 * orchestrating agent and must never reach the remote agent; only the text
 * below "Task:" is the payload to forward verbatim.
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

/** Payload scope: the remote prompt is exactly the text after `Task:`, nothing else. */
const TASK_PAYLOAD_RULE =
  'The remote prompt is ONLY the text below "Task:", verbatim and complete — never send anything from above the "---" divider, your own summary, or a paraphrase of it.';

/** 2026-12-08 16:30:00 - Block privacy: the instruction itself must never become the task. */
const ORCHESTRATION_NOTICE =
  'ORCHESTRATION NOTICE: everything above the "---" divider is a private instruction to you, the orchestrating agent — it is NOT task content. The remote agent must receive ONLY the text below "Task:": never this notice, never the rules or ids above the divider, no summary, no paraphrase, no "context". If a delegation draft repeats anything from above the divider, rebuild it from the task text only before sending.';

/** 2026-12-08 16:30:00 - Divider closing the instruction block; the user's task follows "Task:". */
const BLOCK_DIVIDER = "---";

/** Self-host guard: no remote hop onto the host the receiving agent already runs on. */
const SELF_HOST_RULE =
  "If paseo_list_hosts shows your own daemon is already the target host (self.serverId matches), do the work yourself instead of orchestrating a remote hop to the host you are on.";

/** Minimal orchestration instruction for one Paseo host (agent chosen on the host). */
export function formatPaseoRemoteServerPrompt(input: PaseoRemoteServerPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  return [
    `PASEO ORCHESTRATION — run the task below on Paseo host ${label} with serverId=${serverId}.`,
    `Use Paseo's standard remote orchestration: one preflight paseo_list_hosts (require enabled+online, then use the serverId the daemon reports; check nothing else), paseo_list_agents(serverId) to pick an existing agent, paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}); create agents only if the task asks. ${SELF_HOST_RULE} ${TASK_PAYLOAD_RULE} ${STOP_RULE}`,
    ORCHESTRATION_NOTICE,
    BLOCK_DIVIDER,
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
    `Steps, in order: paseo_list_hosts (require enabled+online, then use the serverId the daemon reports) → paseo_list_workspaces(serverId) and pick the workspace the task names (create one there only if the task asks for isolation) → paseo_list_profiles(serverId) and choose the profile whose notes best fit the task; if none fits, pick any provider configured on that host and say which you chose → paseo_create_agent({serverId, workspaceId, provider:"<profile provider/model>", title:"<short task title>", initialPrompt:<task below>, notifyOnFinish:true, settings:<profile modeId/thinking/features>}) → in your first reply report the new agentId, then monitor with paseo_get_agent_status({serverId, agentId}). If the target host is your own, create the agent locally with the same steps. ${TASK_PAYLOAD_RULE} ${STOP_RULE}`,
    ORCHESTRATION_NOTICE,
    BLOCK_DIVIDER,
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
    `Use Paseo's standard remote orchestration: one preflight paseo_list_hosts (require enabled+online, then use the serverId the daemon reports; check nothing else), confirm with paseo_get_agent_status({serverId, agentId}), then paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}) with that exact pair in every call; never create a new agent or omit serverId. ${SELF_HOST_RULE} If you ARE agent ${agentId}, just do the task. ${TASK_PAYLOAD_RULE} ${STOP_RULE}`,
    ORCHESTRATION_NOTICE,
    BLOCK_DIVIDER,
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
    `Use Paseo's standard remote orchestration per pair: one preflight paseo_list_hosts (require enabled+online, then use the serverId the daemon reports; check nothing else), then paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}) with that exact pair in every call; never create a new agent or omit serverId. ${SELF_HOST_RULE} If you are one of the listed agents, do the task instead of sending it to yourself. ${TASK_PAYLOAD_RULE} ${STOP_RULE}`,
    ORCHESTRATION_NOTICE,
    BLOCK_DIVIDER,
    "Task:",
  ].join("\n");
}
