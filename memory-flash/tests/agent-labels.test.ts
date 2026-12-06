import { describe, expect, it } from "vitest";
import { labelsDisableMemory, OPT_OUT_LABEL } from "../shared/agent-labels";
import { AgentCapabilityCache } from "../server/capability-cache";

/**
 * 0.18.1: the per-agent opt-out label and the provider capability cache.
 *
 * Both are pure, so the whole matrix runs without a daemon.
 */

describe("labelsDisableMemory", () => {
  it("reads the off spellings a human writes by hand", () => {
    for (const value of ["off", "OFF", " off ", "false", "no", "0", "disabled", "none"]) {
      expect(labelsDisableMemory({ [OPT_OUT_LABEL]: value }), value).toBe(true);
    }
  });

  it("keeps memory on for anything else", () => {
    for (const value of ["on", "true", "", "offf", "memory"]) {
      expect(labelsDisableMemory({ [OPT_OUT_LABEL]: value }), value).toBe(false);
    }
    // A missing label, an unrelated label or no label map at all.
    expect(labelsDisableMemory({})).toBe(false);
    expect(labelsDisableMemory({ "memory-flash-client": "off" })).toBe(false);
    expect(labelsDisableMemory({ other: "off" })).toBe(false);
    expect(labelsDisableMemory(undefined)).toBe(false);
    expect(labelsDisableMemory(null)).toBe(false);
  });

  it("is case-sensitive about the key, so a typo cannot switch memory off", () => {
    expect(labelsDisableMemory({ "Memory-Flash": "off" })).toBe(false);
    expect(labelsDisableMemory({ "memoryflash": "off" })).toBe(false);
  });
});

describe("AgentCapabilityCache", () => {
  it("answers from memory inside the TTL and forgets afterwards", () => {
    let now = 1_000;
    const cache = new AgentCapabilityCache(10_000, () => now);

    expect(cache.get("opencode")).toBeNull();
    cache.set("opencode", true);
    now += 9_000;
    expect(cache.get("opencode")).toBe(true);

    now += 1_001;
    expect(cache.get("opencode")).toBeNull();
    // The expired entry is removed instead of lingering as dead weight.
    expect(cache.size).toBe(0);
    expect(cache.get("opencode")).toBeNull();
  });

  it("keeps providers apart", () => {
    const cache = new AgentCapabilityCache();
    cache.set("opencode", true);
    cache.set("kilo", false);
    expect(cache.get("opencode")).toBe(true);
    expect(cache.get("kilo")).toBe(false);
    expect(cache.get("codex")).toBeNull();
  });

  it("clears on demand", () => {
    const cache = new AgentCapabilityCache();
    cache.set("opencode", false);
    cache.clear();
    expect(cache.get("opencode")).toBeNull();
  });
});
