import type { Connection } from "../shared/contracts";

/**
 * Connection health sweep (0.17.0 one-shot probe, periodic since 0.18.1).
 *
 * A saved connection starts with `status: "unknown"` and `checkedAt: null`;
 * before the 0.17.0 helper the only way to change that was pressing Check in the
 * UI, so a healthy remote host looked unverified forever. The plugin probes
 * every enabled connection that has never been checked once on load.
 *
 * A one-shot pass is not enough: a remote host that goes down, rotates its key
 * or comes back later leaves a verdict that is days old, and `clientStatus`
 * keeps reporting it as current. The sweep re-probes enabled connections whose
 * verdict is older than {@link SWEEP_STALE_AFTER_MS} on a timer, so the UI
 * reflects reality without the user pressing anything — while still never
 * hammering a host: the interval is minutes, the staleness window is hours, and
 * a connection that already has a fresh verdict is skipped.
 *
 * Pure enough to unit-test with fakes: no file or network access lives here, and
 * every clock and timer is injectable.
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

/** How often the sweep looks for stale connections (15 minutes). */
export const SWEEP_INTERVAL_MS = 15 * 60 * 1000;

/** How old a verdict may get before it is re-probed (6 hours). */
export const SWEEP_STALE_AFTER_MS = 6 * 60 * 60 * 1000;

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

/**
 * Enabled connections whose verdict is missing or older than `staleAfterMs`.
 *
 * An unparsable timestamp is treated as stale: a verdict nobody can date is a
 * verdict nobody can trust, and re-probing it is cheaper than reporting it.
 */
export function staleConnections(
  connections: readonly StartupProbeConnection[],
  now: number,
  staleAfterMs: number = SWEEP_STALE_AFTER_MS,
): StartupProbeConnection[] {
  return connections.filter((connection) => {
    if (!connection.enabled) return false;
    if (connection.checkedAt === null) return true;
    const checked = Date.parse(connection.checkedAt);
    if (Number.isNaN(checked)) return true;
    return now - checked >= staleAfterMs;
  });
}

/** Re-probes the stale connections; returns how many were probed. */
export async function probeStaleConnections(
  deps: StartupProbeDeps,
  options: { now?: () => number; staleAfterMs?: number } = {},
): Promise<number> {
  const now = (options.now ?? Date.now)();
  const pending = staleConnections(
    deps.list(),
    now,
    options.staleAfterMs ?? SWEEP_STALE_AFTER_MS,
  );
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

export interface SweepOptions {
  intervalMs?: number;
  staleAfterMs?: number;
  now?: () => number;
  /** Called after each pass with the number of connections probed. */
  onResult?: (probed: number) => void;
  /** Test seam: schedule a callback (default `setInterval`, unref'd). */
  schedule?: (run: () => void, intervalMs: number) => () => void;
}

/**
 * Starts the periodic sweep, running one pass immediately.
 *
 * Returns a stop function. Overlapping passes are impossible: a tick that
 * arrives while the previous probe round is still running is skipped, so a host
 * whose handshake hangs cannot pile up requests. The timer is `unref`'d, so it
 * never keeps the host process (or a test runner) alive on its own.
 */
export function startConnectionSweep(
  deps: StartupProbeDeps,
  options: SweepOptions = {},
): () => void {
  const intervalMs = options.intervalMs ?? SWEEP_INTERVAL_MS;
  const staleAfterMs = options.staleAfterMs ?? SWEEP_STALE_AFTER_MS;
  const now = options.now ?? Date.now;
  const schedule =
    options.schedule ??
    ((run: () => void, every: number) => {
      const timer = setInterval(run, every);
      // Node keeps the process alive for a pending interval; this sweep is
      // housekeeping and must never be the reason the plugin cannot unload.
      (timer as { unref?: () => void }).unref?.();
      return () => clearInterval(timer);
    });

  let running = false;
  let stopped = false;

  const pass = async (): Promise<void> => {
    if (running || stopped) return;
    running = true;
    try {
      const probed = await probeStaleConnections(deps, { now, staleAfterMs });
      if (probed > 0) options.onResult?.(probed);
    } catch {
      // A sweep is best effort: an unreadable connection list must not throw
      // into the host's timer or stop the next pass.
    } finally {
      running = false;
    }
  };

  void pass();
  const cancel = schedule(() => void pass(), intervalMs);

  return () => {
    stopped = true;
    cancel();
  };
}
