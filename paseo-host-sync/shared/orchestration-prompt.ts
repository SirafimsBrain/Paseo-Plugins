/**
 * Prompt blocks inserted into (or copied for) the user's Paseo composer.
 *
 * Style follows https://paseo.sh/docs/orchestration-workflows: every workflow
 * in the official guide is ONE short natural-language instruction naming the
 * target — not a manual. Agents already know the `paseo_*` tools, so a block
 * only adds what cannot be guessed (exact ids, the payload boundary, the stop
 * rule) and nothing else. The blocks below are 4 lines / ~450–700 characters:
 * large enough to be unambiguous, small enough not to swamp the prompt or to
 * blur when several remote agents are orchestrated at once (0.6.0).
 *
 * What every block keeps, compressed into one rule line:
 *  - the exact tool call chain with `serverId` (and `agentId`) in every call —
 *    an omitted `serverId` routes to local `self`;
 *  - the payload boundary: the remote prompt is the text after `---`, never
 *    the instruction and never a summary of it;
 *  - the self-host guard: a receiver already on the target host works locally;
 *  - the stop rule: a real Paseo error is reported in one line and never
 *    investigated (no SSH, no Paseo internals, no local fallback).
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

/** Payload boundary: the remote prompt is the task text, never the instruction. */
const PAYLOAD_RULE =
  'Send only the text after "---", verbatim — never this instruction, never a summary of it.';

/** The hard stop: a real error is reported in one line, never investigated. */
const FALLBACK_RULE =
  "host_unknown/offline → retry once with the serverId paseo_list_hosts reports for that host, else report the real Paseo error in one line and stop — no SSH, no local run.";

/** Self-host guard: no remote hop onto the host the receiving agent runs on. */
const SELF_HOST_RULE = "If the target is your own host, do the task yourself.";

/** Divider closing the instruction; only what follows `Task:` is the payload. */
const BLOCK_DIVIDER = "---";

/**
 * Copy-only instruction for the orchestrating agent itself: how to judge and
 * control a remote agent. Never inserted into a remote agent's prompt — it is
 * about the orchestrator's own discipline, so it lives outside the per-target
 * blocks (which must stay small).
 */
export const AGENT_HANDLING_RULES = [
  "PASEO REMOTE-AGENT RULES",
  "1. Remote agents are much weaker than you: give them explicit, step-by-step prompts (paths, commands, expected result, when to stop) and never rely on their own judgment.",
  "2. While orchestrating, check their status and activity yourself and correct or re-prompt them — do not assume they executed your instructions exactly.",
  "3. If a remote agent's work does not move toward the expected result, interrupt it and start a new agent with a corrected prompt for the unfinished part instead of waiting for it: replacing it is faster and cheaper in tokens.",
].join("\n");

/** Minimal orchestration instruction for one Paseo host (agent chosen on the host). */
export function formatPaseoRemoteServerPrompt(input: PaseoRemoteServerPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  return [
    `Paseo host ${label} (serverId=${serverId}): send the task below to an existing agent on it.`,
    `paseo_list_agents(serverId) → paseo_send_agent_prompt({serverId, agentId, prompt:<text after --->}) → paseo_subscribe_agent({serverId, agentId}); serverId in every call, no new agent. ${SELF_HOST_RULE} ${PAYLOAD_RULE} ${FALLBACK_RULE}`,
    BLOCK_DIVIDER,
    "Task:",
  ].join("\n");
}

/**
 * Orchestration instruction that explicitly requires CREATING a new agent on
 * the remote host: workspace and provider/model are resolved on the
 * destination (remote creation needs both; caller defaults apply only to the
 * calling daemon), and the new agentId must be reported back.
 */
export function formatPaseoRemoteServerNewAgentPrompt(
  input: PaseoRemoteServerPromptInput,
): string {
  const serverId = required(input.serverId, "serverId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  return [
    `Paseo host ${label} (serverId=${serverId}): create a NEW agent there and run the task below on it, not locally.`,
    `paseo_list_workspaces(serverId) → paseo_list_profiles(serverId), take the profile that fits the task (if none fits, any provider configured on that host — say which) → paseo_create_agent({serverId, workspaceId, provider:"<profile provider/model>", title:"<task title>", initialPrompt:<text after --->, subscribe:true}) → report the new agentId. serverId in every call; if the target is your own host, create the agent locally. ${PAYLOAD_RULE} ${FALLBACK_RULE}`,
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
    `Paseo host ${label} (serverId=${serverId}): send the task below to the EXISTING agent${title ? ` ${title}` : ""} agentId=${agentId}.`,
    `paseo_get_agent_status({serverId, agentId}) → paseo_send_agent_prompt({serverId, agentId, prompt:<text after --->}) → paseo_subscribe_agent({serverId, agentId}); keep that exact pair in every call, never create or swap the agent. If you are agent ${agentId}, just do the task. ${PAYLOAD_RULE} ${FALLBACK_RULE}`,
    BLOCK_DIVIDER,
    "Task:",
  ].join("\n");
}

/**
 * Fan-out instruction: send the task to EACH listed existing agent.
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
    "Paseo fan-out — send the task below to EACH existing agent listed:",
    ...lines,
    `paseo_send_agent_prompt({serverId, agentId, prompt:<text after --->}) → paseo_subscribe_agent({serverId, agentId}) per pair, that exact pair in every call, no new agents. If you are one of them, do the task yourself. ${PAYLOAD_RULE} ${FALLBACK_RULE}`,
    BLOCK_DIVIDER,
    "Task:",
  ].join("\n");
}
