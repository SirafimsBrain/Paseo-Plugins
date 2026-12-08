/**
 * Prompt blocks inserted into (or copied for) the user's Paseo composer.
 *
 * The blocks are deliberately compact: a few unambiguous lines, not a manual.
 * They must make the receiving agent use Paseo's standard connected-host
 * remote orchestration and must pre-empt the failure modes seen in practice:
 * - claiming "server not registered in MCP" / "agent not found" without a
 *   preflight (pre-empted by naming the exact ids and the checks);
 * - over-claiming reachability (the block states only that a host ENTRY
 *   exists; the daemon connected-host status is verified by preflight);
 * - turning a failed preflight into a connectivity investigation (SSH tests,
 *   port checks, host re-registration, retries). The block forbids that and
 *   requires a one-line report plus an immediate stop.
 * The app-side serverId may differ from the id the daemon reports, so the
 * block resolves identity through paseo_list_hosts (serverId, else label) and
 * mandates using the daemon-reported id in every subsequent call.
 *
 * Display values coming from remote data (labels, titles) are sanitized to a
 * single quoted line so they can never inject instructions.
 */

export interface PaseoRemoteServerPromptInput {
  readonly serverId: string;
  readonly serverLabel?: string | null;
  readonly registrationId?: string | null;
}

export interface PaseoRemoteAgentPromptInput extends PaseoRemoteServerPromptInput {
  readonly agentId: string;
  readonly agentTitle?: string | null;
  readonly provider?: string | null;
  readonly model?: string | null;
  readonly workspaceId?: string | null;
  readonly cwd?: string | null;
  readonly statusAtInsertion?: string | null;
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

function quoteOr(value: string | null | undefined, fallback: string): string {
  return sanitizeDisplayValue(value) ?? fallback;
}

/** The stop rule that keeps a failed preflight from becoming a connectivity investigation. */
const PREFLIGHT_STOP_RULE =
  'If preflight fails (no matching entry, enabled=false, status not "online", or no serverId): output ONE line — "Paseo host <label> is not available for remote orchestration (<observed state>)" — and STOP. Do not troubleshoot: no SSH/transport/port checks, no host add/inspect/reconnect, no retries, no waiting, no running the task locally instead. Connectivity is the user\'s to fix.';

/** Compact unambiguous target for orchestration on one Paseo host entry. */
export function formatPaseoRemoteServerPrompt(input: PaseoRemoteServerPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  return [
    "PASEO REMOTE ORCHESTRATION TARGET — SERVER",
    `Run the task below on the Paseo host ${label} using Paseo's standard remote orchestration (paseo_* tools through the current Paseo daemon). A host entry exists in the app/registry; its connected-host status is NOT guaranteed — the preflight below decides.`,
    `Preflight (one check, then act): paseo_list_hosts -> find this host by serverId=${serverId}, else by label ${label}. Proceed only if the entry is enabled=true and status="online". From then on pass the serverId the daemon reports in EVERY remote Paseo call; omitting it routes to local self. Never substitute the label, registrationId, or cwd for serverId.`,
    PREFLIGHT_STOP_RULE,
    `Work: paseo_list_agents(serverId) to pick an existing agentId, then paseo_send_agent_prompt({serverId, agentId, prompt:<task below>, notifyOnFinish:true}); monitor with paseo_get_agent_status/paseo_get_agent_activity on the same {serverId, agentId}. Create agents only if explicitly asked.`,
    `serverId (app-side): ${serverId}`,
    `label: ${label} (for preflight matching; not an id)`,
    `registrationId: ${quoteOr(input.registrationId, "(not supplied; diagnostic only)")}`,
    "Task:",
  ].join("\n");
}

/** Compact unambiguous target for one existing agent on a Paseo host entry. */
export function formatPaseoRemoteAgentPrompt(input: PaseoRemoteAgentPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const agentId = required(input.agentId, "agentId");
  const agentTitle = sanitizeDisplayValue(input.agentTitle);
  const provider = sanitizeDisplayValue(input.provider);
  const model = sanitizeDisplayValue(input.model);
  const workspaceId = sanitizeDisplayValue(input.workspaceId);
  const cwd = sanitizeDisplayValue(input.cwd);
  const status = sanitizeDisplayValue(input.statusAtInsertion);
  const label = sanitizeDisplayValue(input.serverLabel) ?? "(no label)";

  const meta = [
    `agent: ${quoteOr(input.agentTitle, "(untitled)")}`,
    `provider/model: ${provider ?? "?"} / ${model ?? "?"} (informational)`,
    `workspaceId: ${workspaceId ?? "(none)"}  cwd: ${cwd ?? "(unknown)"}`,
    `statusAtInsertion: ${status ?? "(unknown)"} (a "closed" agent still exists; archivedAt is checked separately)`,
  ].join("\n");

  return [
    "PASEO REMOTE ORCHESTRATION TARGET — EXISTING REMOTE AGENT",
    `Send the task below to the EXISTING agent agentId=${agentId} on the Paseo host ${label}, using Paseo's standard remote orchestration (paseo_* tools through the current Paseo daemon). Do not create a new agent or substitute another server, agent, workspace, or provider. A host entry exists in the app/registry; its connected-host status is NOT guaranteed — the preflight below decides.`,
    `Preflight (one check, then act): paseo_list_hosts -> find this host by serverId=${serverId}, else by label ${label}; require enabled=true and status="online". Then paseo_get_agent_status({serverId:<daemon serverId>, agentId:${agentId}}) -> verify this exact agent exists and check archivedAt. From then on pass the daemon-reported serverId in EVERY call; omitting it checks local self, not this remote agent.`,
    PREFLIGHT_STOP_RULE,
    `Send: paseo_send_agent_prompt({serverId:<daemon serverId>, agentId:${agentId}, prompt:<task below>, notifyOnFinish:true}). Monitor the same pair with paseo_get_agent_status/paseo_get_agent_activity. If active-turn handling matters set activeTurnBehavior explicitly (steer/queue/interrupt).`,
    `serverId (app-side): ${serverId}`,
    `agentId: ${agentId}`,
    `serverLabel: ${label} (for preflight matching; not an id)`,
    meta,
    "Task:",
  ].join("\n");
}
