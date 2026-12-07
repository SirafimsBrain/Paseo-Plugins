/**
 * Prompt blocks inserted into (or copied for) the user's Paseo composer.
 *
 * The blocks are deliberately compact: a few unambiguous lines, not a manual.
 * They must make the receiving agent use Paseo's standard connected-host
 * remote orchestration and must pre-empt the wrong conclusions seen in
 * practice ("server not registered in MCP", "agent not found") by naming the
 * exact ids and the preflight checks that disprove them.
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

/** Compact unambiguous target for orchestration on one registered Paseo server. */
export function formatPaseoRemoteServerPrompt(input: PaseoRemoteServerPromptInput): string {
  const serverId = required(input.serverId, "serverId");

  return [
    "PASEO REMOTE ORCHESTRATION TARGET — SERVER",
    `Run the task below on the Paseo connected host serverId=${serverId} using Paseo's standard remote orchestration (paseo_* tools through the current Paseo daemon). This host IS registered: do not use SSH, local shell, or local agents for it, and do not claim "server not registered", "host unknown", or "offline" before the preflight below proves it.`,
    `Preflight: paseo_list_hosts -> find serverId=${serverId}, require enabled=true and status="online". Pass serverId=${serverId} in EVERY remote Paseo call; omitting it routes to local self. Never substitute the label, registrationId, or cwd for serverId.`,
    `Agent work: paseo_list_agents(serverId=${serverId}) to pick an existing agentId, then paseo_send_agent_prompt({serverId:${serverId}, agentId, prompt:<task below>, notifyOnFinish:true}); monitor with paseo_get_agent_status/paseo_get_agent_activity on the same {serverId, agentId}. Create agents only if explicitly asked. On preflight error, report the actual Paseo output and stop — no SSH/local fallback.`,
    `serverId: ${serverId}`,
    `label: ${quoteOr(input.serverLabel, "(none)")} (display data only, not an id)`,
    `registrationId: ${quoteOr(input.registrationId, "(not supplied; diagnostic only)")}`,
    "Task:",
  ].join("\n");
}

/** Compact unambiguous target for one existing agent on one registered Paseo server. */
export function formatPaseoRemoteAgentPrompt(input: PaseoRemoteAgentPromptInput): string {
  const serverId = required(input.serverId, "serverId");
  const agentId = required(input.agentId, "agentId");
  const agentTitle = sanitizeDisplayValue(input.agentTitle);
  const provider = sanitizeDisplayValue(input.provider);
  const model = sanitizeDisplayValue(input.model);
  const workspaceId = sanitizeDisplayValue(input.workspaceId);
  const cwd = sanitizeDisplayValue(input.cwd);
  const status = sanitizeDisplayValue(input.statusAtInsertion);
  const serverLabel = sanitizeDisplayValue(input.serverLabel);

  const meta = [
    `agent: ${quoteOr(input.agentTitle, "(untitled)")}`,
    `provider/model: ${provider ?? "?"} / ${model ?? "?"} (informational)`,
    `workspaceId: ${workspaceId ?? "(none)"}  cwd: ${cwd ?? "(unknown)"}`,
    `statusAtInsertion: ${status ?? "(unknown)"} (a "closed" agent still exists; archivedAt is checked separately)`,
  ].join("\n");

  return [
    "PASEO REMOTE ORCHESTRATION TARGET — EXISTING REMOTE AGENT",
    `Send the task below to the EXISTING agent agentId=${agentId} on the Paseo connected host serverId=${serverId}, using Paseo's standard remote orchestration (paseo_* tools through the current Paseo daemon). Do not create a new agent or substitute another server, agent, workspace, or provider. This target IS registered: do not use SSH, local shell, or local agents, and do not claim "server not registered in MCP", "host unknown", or "agent not found" before the preflight below proves it.`,
    `Preflight: paseo_list_hosts -> serverId=${serverId} must be enabled and online; then paseo_get_agent_status({serverId:${serverId}, agentId:${agentId}}) -> verify this exact agent exists and check archivedAt.`,
    `Send: paseo_send_agent_prompt({serverId:${serverId}, agentId:${agentId}, prompt:<task below>, notifyOnFinish:true}). Monitor the same pair with paseo_get_agent_status/paseo_get_agent_activity. Pass both ids in EVERY call; omitting serverId checks local self, not this remote agent. If active-turn handling matters set activeTurnBehavior explicitly (steer/queue/interrupt). On error, report the actual Paseo output and stop — no SSH/local fallback.`,
    `serverId: ${serverId}`,
    `agentId: ${agentId}`,
    `serverLabel: ${serverLabel ?? "(none)"} (display data only)`,
    meta,
    "Task:",
  ].join("\n");
}
