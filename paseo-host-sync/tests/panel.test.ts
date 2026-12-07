import { describe, expect, it } from "vitest";
import { hostSyncPanelIdentity, hostSyncPanelParams, hostSyncPanelTitle } from "../shared/panel";

describe("host-sync panel params (0.2.0, Paseo 0.20.0)", () => {
  it("accepts an empty target and a server id", () => {
    expect(hostSyncPanelParams.parse({})).toEqual({});
    expect(hostSyncPanelParams.parse({ host: "srv_1" })).toEqual({ host: "srv_1" });
  });

  it("rejects an empty or non-string host", () => {
    expect(hostSyncPanelParams.safeParse({ host: "" }).success).toBe(false);
    expect(hostSyncPanelParams.safeParse({ host: 7 }).success).toBe(false);
  });

  it("keeps one tab per host and one for the whole registry", () => {
    expect(hostSyncPanelIdentity({})).toBe("all");
    expect(hostSyncPanelIdentity({ host: "srv_1" })).toBe("srv_1");
    expect(hostSyncPanelIdentity({ host: "srv_2" })).not.toBe(
      hostSyncPanelIdentity({ host: "srv_1" }),
    );
  });

  it("names a host tab after the host, falling back to its id", () => {
    expect(hostSyncPanelTitle("centurion", "srv_1")).toBe("centurion · host sync");
    expect(hostSyncPanelTitle(null, "srv_1")).toBe("srv_1 · host sync");
    expect(hostSyncPanelTitle("   ", "srv_1")).toBe("srv_1 · host sync");
  });
});
