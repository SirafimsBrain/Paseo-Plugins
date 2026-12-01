import type { Connection } from "../shared/contracts";

/**
 * Startup connection probe (0.17.0).
 *
 * A saved connection starts with `status: "unknown"` and `checkedAt: null`;
 * before this helper the only way to change that was pressing Check in the UI,
 * so a healthy remote host looked unverified forever. The plugin now probes
 * every enabled connection that has never been checked once on load.
 *
 * Connections that already have a verdict are left alone — a restart must not
 * hammer a remote host on every daemon boot. Manual Check remains the way to
 * re-probe a connection after the host changes.
 *
 * Pure enough to unit-test with fakes: no file or network access lives here.
 */

export type StartupProbeConnection = Pick<
  Connection,
  "id" | "url" | "secret" | "enabled" | "checkedAt"
>;

export interface StartupProbeOutcome {
  ok: boolean;
  error: string | null;
}

export interface StartupProbeDeps {
  list: () => readonly StartupProbeConnection[];
  probe: (connection: StartupProbeConnection) => Promise<StartupProbeOutcome>;
  persist: (id: string, status: "ok" | "error", error: string | null) => void;
}

/**
 * Probes each enabled, never-checked connection and persists its verdict.
 * Returns how many connections were probed. A failed probe is an "error" status
 * with its message, never an exception that aborts the remaining connections.
 */
export async function probeUncheckedConnections(deps: StartupProbeDeps): Promise<number> {
  const pending = deps.list().filter((connection) => connection.enabled && connection.checkedAt === null);
  for (const connection of pending) {
    let outcome: StartupProbeOutcome;
    try {
      outcome = await deps.probe(connection);
    } catch (cause) {
      outcome = { ok: false, error: cause instanceof Error ? cause.message : String(cause) };
    }
    deps.persist(connection.id, outcome.ok ? "ok" : "error", outcome.error);
  }
  return pending.length;
}
