import { describe, expect, it } from "vitest";
import {
  probeUncheckedConnections,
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
