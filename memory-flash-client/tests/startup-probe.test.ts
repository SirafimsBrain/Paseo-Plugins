import { describe, expect, it } from "vitest";
import {
  probeUncheckedConnections,
  staleConnections,
  startConnectionSweep,
  type StartupProbeConnection,
} from "../server/startup-probe";

/** Minimal connection shape used by the startup probe. */
const conn = (
  id: string,
  overrides: Partial<StartupProbeConnection> = {},
): StartupProbeConnection => ({
  id,
  url: `http://${id}.example/mcp`,
  secret: `mf_live_${id}`,
  enabled: true,
  checkedAt: null,
  ...overrides,
});

describe("startup connection probe", () => {
  it("probes only enabled, never-checked connections and persists the verdict", async () => {
    const connections = [
      conn("fresh"),
      conn("disabled", { enabled: false }),
      conn("checked", { checkedAt: "2026-12-01T10:00:00.000Z" }),
    ];
    const probed: string[] = [];
    const persisted: Array<[string, "ok" | "error", string | null]> = [];
    const count = await probeUncheckedConnections({
      list: () => connections,
      probe: async (connection) => {
        probed.push(connection.id);
        return { ok: true, error: null };
      },
      persist: (id, status, error) => persisted.push([id, status, error]),
    });

    expect(count).toBe(1);
    expect(probed).toEqual(["fresh"]);
    expect(persisted).toEqual([["fresh", "ok", null]]);
  });

  it("persists a probe error and still continues with the next connection", async () => {
    const persisted: Array<[string, "ok" | "error", string | null]> = [];
    const count = await probeUncheckedConnections({
      list: () => [conn("down"), conn("up")],
      probe: async (connection) => {
        if (connection.id === "down") throw new Error("ECONNREFUSED");
        return { ok: false, error: "the host rejected the API key" };
      },
      persist: (id, status, error) => persisted.push([id, status, error]),
    });

    expect(count).toBe(2);
    expect(persisted).toEqual([
      ["down", "error", "ECONNREFUSED"],
      ["up", "error", "the host rejected the API key"],
    ]);
  });

  it("does nothing when every connection already has a verdict", async () => {
    let probed = 0;
    const count = await probeUncheckedConnections({
      list: () => [
        conn("ok", { checkedAt: "2026-12-01T10:00:00.000Z" }),
        conn("error", { checkedAt: "2026-12-01T10:00:00.000Z" }),
      ],
      probe: async () => {
        probed += 1;
        return { ok: true, error: null };
      },
      persist: () => {
        throw new Error("must not persist");
      },
    });

    expect(count).toBe(0);
    expect(probed).toBe(0);
  });
});

describe("connection sweep (0.18.1)", () => {
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 5));

  it("treats a missing or unparsable verdict as stale", () => {
    const now = Date.parse("2026-12-06T12:00:00.000Z");
    expect(
      staleConnections(
        [
          conn("never"),
          conn("old", { checkedAt: "2026-12-01T00:00:00.000Z" }),
          conn("fresh", { checkedAt: "2026-12-06T10:00:00.000Z" }),
          conn("broken", { checkedAt: "not-a-date" }),
          conn("off", { enabled: false }),
        ],
        now,
        6 * 60 * 60 * 1000,
      ).map((connection) => connection.id),
    ).toEqual(["never", "old", "broken"]);
  });

  it("probes once immediately, then only verdicts that went stale", async () => {
    let nowMs = Date.parse("2026-12-06T12:00:00.000Z");
    const checkedAt = new Map<string, string | null>([
      ["old", "2026-12-01T00:00:00.000Z"],
      ["fresh", "2026-12-06T10:00:00.000Z"],
    ]);
    const connections = [conn("never"), conn("old"), conn("fresh")];
    const list = () =>
      connections.map((connection) => ({
        ...connection,
        checkedAt: checkedAt.has(connection.id)
          ? (checkedAt.get(connection.id) ?? null)
          : connection.checkedAt,
      }));
    const probed: string[] = [];
    const persisted: Array<[string, "ok" | "error"]> = [];
    const holder: { tick: ((...args: never[]) => void) | null } = { tick: null };
    const runTick = () => (holder.tick as (() => void) | null)?.();
    let cancelled = 0;

    const stop = startConnectionSweep(
      {
        list,
        probe: async (connection) => {
          probed.push(connection.id);
          if (connection.id === "old") throw new Error("ECONNREFUSED");
          return { ok: true, error: null };
        },
        persist: (id, status) => {
          checkedAt.set(id, new Date(nowMs).toISOString());
          persisted.push([id, status]);
        },
      },
      {
        intervalMs: 1_000,
        staleAfterMs: 6 * 60 * 60 * 1000,
        now: () => nowMs,
        schedule: (run, every) => {
          expect(every).toBe(1_000);
          holder.tick = run;
          return () => {
            cancelled += 1;
          };
        },
      },
    );

    await settle();
    // The never-checked one and the days-old verdict are due; the ten-minute-old
    // verdict is not.
    expect(probed).toEqual(["never", "old"]);
    expect(persisted).toEqual([
      ["never", "ok"],
      ["old", "error"],
    ]);

    nowMs += 30 * 60 * 1000;
    runTick();
    await settle();
    // Every verdict is fresh now: a tick must not re-probe anything.
    expect(probed).toEqual(["never", "old"]);

    nowMs += 7 * 60 * 60 * 1000;
    runTick();
    await settle();
    expect(probed).toEqual(["never", "old", "never", "old", "fresh"]);

    stop();
    expect(cancelled).toBe(1);
    runTick();
    await settle();
    expect(probed).toHaveLength(5);
  });

  it("never runs two passes at once and survives a throwing list", async () => {
    let release: (() => void) | null = null;
    const holder: { tick: ((...args: never[]) => void) | null } = { tick: null };
    const runTick = () => (holder.tick as (() => void) | null)?.();
    const probed: string[] = [];
    const stop = startConnectionSweep(
      {
        list: () => [conn("a")],
        probe: async (connection) => {
          probed.push(connection.id);
          await new Promise<void>((resolve) => {
            release = resolve;
          });
          return { ok: true, error: null };
        },
        persist: () => {},
      },
      {
        schedule: (run) => {
          holder.tick = run;
          return () => {};
        },
      },
    );

    // The first probe is still in flight: a tick must not start a second one.
    runTick();
    expect(probed).toEqual(["a"]);
    (release as (() => void) | null)?.();
    await settle();
    stop();

    const throwing = startConnectionSweep(
      {
        list: () => {
          throw new Error("connections.json is unreadable");
        },
        probe: async () => ({ ok: true, error: null }),
        persist: () => {},
      },
      {
        schedule: (run) => {
          holder.tick = run;
          return () => {};
        },
      },
    );
    await settle();
    runTick();
    await settle();
    throwing();
  });
});
