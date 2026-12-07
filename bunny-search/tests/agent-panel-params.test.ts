import { describe, expect, it } from "vitest";
import { agentPanelParams, seedFromPanelParams } from "../shared/agent-panel-params";

/**
 * 0.10.11 — the per-agent panel's params are declared to the host (Paseo 0.20.0).
 *
 * Before this, the panel read `q` out of whatever record the host passed, and a
 * second "search for this agent" open retargeted the tab with a new seed the panel
 * never adopted. The schema is now the contract the host validates a tab target
 * with, so both halves are pinned here.
 */
describe("agent panel params", () => {
  it("accepts the target the Command Center item sends", () => {
    const parsed = agentPanelParams.parse({ agentId: "7f3a1c2", q: "flaky test" });
    expect(parsed).toEqual({ agentId: "7f3a1c2", q: "flaky test" });
  });

  it("accepts an empty target", () => {
    expect(agentPanelParams.parse({})).toEqual({});
  });

  it("keeps the agent scope when only extra fields are sent", () => {
    // Whichever shape the host validates (extra fields or the whole target), the
    // agent the tab belongs to survives.
    expect(agentPanelParams.parse({ q: "query" })).toEqual({ q: "query" });
    expect(agentPanelParams.parse({ agentId: "abc" }).agentId).toBe("abc");
  });

  it("rejects a seed a tab target cannot carry", () => {
    expect(agentPanelParams.safeParse({ q: 42 }).success).toBe(false);
    expect(agentPanelParams.safeParse({ q: null }).success).toBe(false);
    expect(agentPanelParams.safeParse({ q: { text: "nested" } }).success).toBe(false);
    expect(agentPanelParams.safeParse({ agentId: "" }).success).toBe(false);
  });

  it("bounds the seed so a stored tab target stays small", () => {
    expect(agentPanelParams.safeParse({ q: "a".repeat(512) }).success).toBe(true);
    expect(agentPanelParams.safeParse({ q: "a".repeat(513) }).success).toBe(false);
  });

  it("derives the box seed from the params", () => {
    expect(seedFromPanelParams({})).toBe("");
    expect(seedFromPanelParams({ q: "flaky test" })).toBe("flaky test");
    // A retarget replaces the seed; that is what the panel adopts on `revision`.
    expect(seedFromPanelParams(agentPanelParams.parse({ q: "second" }))).toBe("second");
  });
});
