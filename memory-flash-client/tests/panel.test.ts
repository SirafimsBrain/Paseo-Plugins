import { describe, expect, it } from "vitest";
import {
  HOSTS_PANEL_ID,
  HOSTS_PANEL_MIN_WIDTH,
  HOSTS_PANEL_TITLE,
  hostsPanelIdentity,
  hostsPanelParams,
  hostsPanelTitle,
} from "../shared/panel";

/**
 * 0.19.0 — the memory hosts as a workspace panel.
 *
 * The panel is opened through `workspaceLayout.open`, and the host validates
 * `params` against this schema before it hands them over, so the schema is the
 * first thing that can silently break the feature: a schema that rejects `{}`
 * removes the panel from the parameterless tab launchers, and one that accepts
 * a non-primitive would make a tab target unpersistable.
 */
describe("workspace panel params", () => {
  it("accepts the empty params a parameterless launcher sends", () => {
    const parsed = hostsPanelParams.parse({});
    expect(parsed).toEqual({});
    expect(parsed.connection).toBeUndefined();
  });

  it("accepts a connection id and keeps it", () => {
    expect(hostsPanelParams.parse({ connection: "3f45bb87" })).toEqual({
      connection: "3f45bb87",
    });
  });

  it("rejects a value the tab target cannot persist", () => {
    // Only flat string | number | undefined params survive a layout round trip.
    expect(hostsPanelParams.safeParse({ connection: 42 }).success).toBe(false);
    expect(hostsPanelParams.safeParse({ connection: null }).success).toBe(false);
    expect(hostsPanelParams.safeParse({ connection: { id: "x" } }).success).toBe(false);
    // An empty id names no host: the tab would show nothing.
    expect(hostsPanelParams.safeParse({ connection: "" }).success).toBe(false);
    expect(hostsPanelParams.safeParse("all").success).toBe(false);
  });

  it("keeps the contribution id a plain lowercase slug", () => {
    expect(HOSTS_PANEL_ID).toMatch(/^[a-z][a-z0-9-]*$/);
    // The host prefixes a bare panel id with the plugin id.
    expect(HOSTS_PANEL_ID.includes("/")).toBe(false);
  });

  it("declares a usable side-pane width", () => {
    expect(HOSTS_PANEL_MIN_WIDTH).toBeGreaterThanOrEqual(280);
  });
});

describe("workspace panel identity", () => {
  it("coalesces every parameterless open into one tab", () => {
    expect(hostsPanelIdentity({})).toBe("all");
  });

  it("gives each host its own tab", () => {
    expect(hostsPanelIdentity({ connection: "a" })).toBe("a");
    expect(hostsPanelIdentity({ connection: "b" })).toBe("b");
    expect(hostsPanelIdentity({ connection: "a" })).not.toBe(
      hostsPanelIdentity({ connection: "b" }),
    );
  });

  it("cannot collide with a generated connection id", () => {
    // server/connections.ts mints `conn_<base36>` ids, so the aggregate key can
    // never be a real host's id; a hand-written id has to spell "all" to clash.
    expect(/^conn_[a-z0-9]+$/.test("all")).toBe(false);
    expect(hostsPanelIdentity({ connection: "conn_abc123" })).toBe("conn_abc123");
  });
});

describe("workspace panel title", () => {
  it("names the tab after the host it shows", () => {
    expect(hostsPanelTitle("office")).toBe("Memory · office");
    expect(hostsPanelTitle("  office  ")).toBe("Memory · office");
  });

  it("falls back to the static title", () => {
    expect(hostsPanelTitle(null)).toBe(HOSTS_PANEL_TITLE);
    expect(hostsPanelTitle(undefined)).toBe(HOSTS_PANEL_TITLE);
    expect(hostsPanelTitle("")).toBe(HOSTS_PANEL_TITLE);
    expect(hostsPanelTitle("   ")).toBe(HOSTS_PANEL_TITLE);
  });

  it("is the same title the panel registers", () => {
    expect(HOSTS_PANEL_TITLE).toBe("Memory Hosts");
  });
});
