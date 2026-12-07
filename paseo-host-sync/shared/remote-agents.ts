/** Compact remote-agent rows returned by Paseo `agents.list`. */
export interface RemoteAgentSummary {
  readonly id: string;
  readonly title: string | null;
  readonly provider: string;
  readonly model: string | null;
  readonly workspaceId: string | null;
  readonly cwd: string;
  readonly status: string;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly lastUserMessageAt: string | null;
  readonly archivedAt: string | null;
  readonly background: boolean;
}

/** Shape shared by Paseo snapshot versions this plugin reads. */
export interface PaseoAgentSnapshotLike {
  readonly id: string;
  readonly title?: string | null;
  readonly provider?: string;
  readonly model?: string | null;
  readonly workspaceId?: string | null;
  readonly cwd?: string;
  readonly status?: string;
  readonly createdAt?: string;
  readonly updatedAt?: string;
  readonly lastUserMessageAt?: string | null;
  readonly archivedAt?: string | null;
  readonly background?: boolean;
}

function nullable(value: string | null | undefined): string | null {
  return value == null || value.length === 0 ? null : value;
}

export function toRemoteAgentSummary(agent: PaseoAgentSnapshotLike): RemoteAgentSummary {
  return {
    id: agent.id,
    title: nullable(agent.title),
    provider: agent.provider ?? "(unknown provider)",
    model: nullable(agent.model),
    workspaceId: nullable(agent.workspaceId),
    cwd: agent.cwd ?? "",
    status: agent.status ?? "(unknown status)",
    createdAt: agent.createdAt ?? "",
    updatedAt: agent.updatedAt ?? "",
    lastUserMessageAt: nullable(agent.lastUserMessageAt),
    archivedAt: nullable(agent.archivedAt),
    background: agent.background ?? false,
  };
}

/** Hide archived entries; closed agents remain listed because Paseo can resume them. */
export function activeRemoteAgents(agents: readonly RemoteAgentSummary[]): RemoteAgentSummary[] {
  return agents
    .filter((agent) => agent.id.trim().length > 0 && agent.archivedAt === null)
    .slice()
    .sort((a, b) => activityTime(b) - activityTime(a));
}

/** Most recent activity first; unparseable timestamps sort last. */
function activityTime(agent: RemoteAgentSummary): number {
  const raw = agent.lastUserMessageAt ?? agent.updatedAt ?? agent.createdAt;
  const time = Date.parse(raw);
  return Number.isNaN(time) ? -1 : time;
}
