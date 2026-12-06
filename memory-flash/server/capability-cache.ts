/**
 * Cache for `capabilities.supportsMcpServers` per provider (0.18.1).
 *
 * Why: the `agent.open.before` hook has to know whether the provider can carry
 * an MCP server before it decides to contribute one, and the host only answers
 * that from an agent snapshot (`paseo.agents.ref(id).refresh()`). That is a
 * round trip on *every* session open — resume, refresh, import — for a value
 * that is a property of the provider, not of the agent.
 *
 * The cache keeps the answer for a bounded time instead of forever: a provider
 * is upgraded (or its plugin is updated) far more often than a TTL of ten
 * minutes, and a stale `false` would silently switch memory off for every agent
 * of that provider.
 *
 * `null` is never cached: a host that cannot answer (no snapshot, an older
 * daemon without the field) is asked again next time, which is exactly what the
 * decision matrix expects.
 */

/** How long one provider's answer is reused (10 minutes). */
export const CAPABILITY_TTL_MS = 10 * 60 * 1000;

interface CacheEntry {
  value: boolean;
  at: number;
}

export class AgentCapabilityCache {
  private readonly entries = new Map<string, CacheEntry>();

  constructor(
    private readonly ttlMs: number = CAPABILITY_TTL_MS,
    private readonly now: () => number = Date.now,
  ) {}

  /** Fresh answer for `provider`, or `null` when there is none. */
  get(provider: string): boolean | null {
    const entry = this.entries.get(provider);
    if (entry === undefined) return null;
    if (this.now() - entry.at > this.ttlMs) {
      this.entries.delete(provider);
      return null;
    }
    return entry.value;
  }

  /** Records an answered capability query. */
  set(provider: string, value: boolean): void {
    this.entries.set(provider, { value, at: this.now() });
  }

  /** Drops every entry (used on cleanup and by tests). */
  clear(): void {
    this.entries.clear();
  }

  get size(): number {
    return this.entries.size;
  }
}
