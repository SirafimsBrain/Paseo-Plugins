import { describe, expect, it } from "vitest";
import {
  evaluateRagReadiness,
  formatRagReadiness,
  RAG_MIN_CONTROL_QUERIES,
  RAG_MIN_RECORDS,
  type RagReadinessInput,
} from "../server/rag-gate";

/**
 * The gate is the answer to "should we implement dense retrieval now?".
 * These cases pin every branch, including the ones that exist to say *no*.
 */

const READY: RagReadinessInput = {
  records: 5000,
  controlQueries: 40,
  recallAt10: 0.7,
  retrievalFailures: 6,
  rankingFailures: 0,
};

describe("RAG readiness gate", () => {
  it("says go only when every ROADMAP condition holds", () => {
    const readiness = evaluateRagReadiness(READY);
    expect(readiness.decision).toBe("go");
    expect(readiness.reasons).toEqual([]);
    expect(readiness.checks.every((check) => check.ok)).toBe(true);
    expect(readiness.headline).toContain("justified");
  });

  it("asks for more evidence instead of deciding on a thin control set", () => {
    const readiness = evaluateRagReadiness({ ...READY, controlQueries: 12 });
    expect(readiness.decision).toBe("measure-more");
    expect(readiness.headline).toContain(String(RAG_MIN_CONTROL_QUERIES));
    expect(readiness.reasons[0]).toContain("12 usable control queries");
  });

  it("refuses a base smaller than the measured threshold", () => {
    const readiness = evaluateRagReadiness({ ...READY, records: 120 });
    expect(readiness.decision).toBe("not-yet");
    expect(readiness.reasons[0]).toContain(String(RAG_MIN_RECORDS));
  });

  it("refuses when recall is already adequate", () => {
    const readiness = evaluateRagReadiness({ ...READY, recallAt10: 0.9 });
    expect(readiness.decision).toBe("not-yet");
    expect(readiness.reasons[0]).toContain("recall@10 90%");
  });

  it("refuses when the misses are ranking failures, not retrieval failures", () => {
    const readiness = evaluateRagReadiness({ ...READY, rankingFailures: 3 });
    expect(readiness.decision).toBe("not-yet");
    expect(readiness.reasons.at(-1)).toContain("3 ranking failures");
  });

  it("treats an unmeasured recall as not measured, not as zero", () => {
    const readiness = evaluateRagReadiness({ ...READY, recallAt10: null });
    expect(readiness.decision).toBe("not-yet");
    expect(readiness.reasons[0]).toContain("not measured");
  });

  it("formats one line for the diagnostic summary", () => {
    const line = formatRagReadiness(evaluateRagReadiness(READY));
    expect(line).toMatch(/^RAG readiness go — /);
    expect(line).toContain("5000 records");
  });
});
