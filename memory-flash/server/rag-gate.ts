/**
 * RAG readiness gate.
 *
 * Dense retrieval (the \"RAG\" half of search) is the one planned feature whose
 * cost is easy to state and whose benefit is easy to imagine — and that is
 * exactly why it has a numeric gate instead of an opinion. ROADMAP.md sets the
 * trigger: 40+ control queries, a knowledge base of 1000+ records, recall@10
 * below 85%, and misses that are *retrieval* failures rather than ranking
 * failures. `memory_diagnose` already measures every input; this module turns
 * those numbers into one decision, so \"should we implement RAG?\" has an answer
 * that can be reproduced.
 *
 * It is pure and deliberately conservative: unless every condition holds the
 * decision is `not-yet` (or `measure-more` when the evidence itself is too
 * thin), with the failing conditions spelled out. A gate that can say \"go\" on
 * incomplete evidence would be worse than no gate.
 */

/** Minimum records before a dense index is worth its operational cost. */
export const RAG_MIN_RECORDS = 1000;
/** Minimum control queries before recall@k means anything. */
export const RAG_MIN_CONTROL_QUERIES = 40;
/** Recall@10 at or above this level means hybrid FTS5 is adequate. */
export const RAG_RECALL_TARGET = 0.85;

export interface RagReadinessInput {
  /** Records in the database that was diagnosed. */
  records: number;
  /** Usable control queries the report was computed over. */
  controlQueries: number;
  /** recall@10 as a share (0..1), or null when it was not measured. */
  recallAt10: number | null;
  /** Queries whose answer never entered the probed pool. */
  retrievalFailures: number;
  /** Queries whose answer was retrieved but ranked below the largest cutoff. */
  rankingFailures: number;
}

export type RagDecision = "go" | "not-yet" | "measure-more";

export interface RagCheck {
  id: "control-queries" | "records" | "recall-headroom" | "retrieval-failures";
  ok: boolean;
  /** Human-readable value and the threshold it was compared with. */
  detail: string;
}

export interface RagReadiness {
  decision: RagDecision;
  /** One sentence a user can act on without reading the checks. */
  headline: string;
  /** Failed conditions, in the order they should be fixed. */
  reasons: string[];
  checks: RagCheck[];
}

/** Percentage with one decimal, without a trailing `.0`. */
function percent(value: number): string {
  const rounded = Math.round(value * 1000) / 10;
  return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded.toFixed(1)}%`;
}

/**
 * Evaluates the ROADMAP trigger. Never throws; a report over zero usable
 * queries resolves to `measure-more`, not to a decision.
 */
export function evaluateRagReadiness(input: RagReadinessInput): RagReadiness {
  const queryCheck: RagCheck = {
    id: "control-queries",
    ok: input.controlQueries >= RAG_MIN_CONTROL_QUERIES,
    detail: `${input.controlQueries} usable control queries (need ${RAG_MIN_CONTROL_QUERIES})`,
  };
  const recordCheck: RagCheck = {
    id: "records",
    ok: input.records >= RAG_MIN_RECORDS,
    detail: `${input.records} records (need ${RAG_MIN_RECORDS})`,
  };
  const recallCheck: RagCheck = {
    id: "recall-headroom",
    ok: input.recallAt10 !== null && input.recallAt10 < RAG_RECALL_TARGET,
    detail:
      input.recallAt10 === null
        ? "recall@10 was not measured"
        : `recall@10 ${percent(input.recallAt10)} (need below ${percent(RAG_RECALL_TARGET)})`,
  };
  const retrievalCheck: RagCheck = {
    id: "retrieval-failures",
    ok: input.retrievalFailures > 0 && input.rankingFailures === 0,
    detail:
      `${input.retrievalFailures} retrieval failures, ${input.rankingFailures} ranking failures ` +
      "(misses must be retrieval failures, so re-ranking cannot fix them)",
  };
  const checks = [queryCheck, recordCheck, recallCheck, retrievalCheck];

  if (!queryCheck.ok) {
    return {
      decision: "measure-more",
      headline:
        `Not enough evidence yet: ${input.controlQueries} usable control queries, ` +
        `${RAG_MIN_CONTROL_QUERIES} needed.`,
      reasons: [queryCheck.detail],
      checks,
    };
  }

  const reasons = checks.filter((check) => !check.ok).map((check) => check.detail);
  if (reasons.length > 0) {
    return {
      decision: "not-yet",
      headline: `Dense retrieval is not justified yet: ${reasons[0]}.`,
      reasons,
      checks,
    };
  }

  return {
    decision: "go",
    headline:
      `Dense retrieval is justified: recall@10 ${percent(input.recallAt10 ?? 0)} on ` +
      `${input.controlQueries} control queries over ${input.records} records, and every miss ` +
      "is a retrieval failure.",
    reasons: [],
    checks,
  };
}

/** One-line form for a diagnostic summary. */
export function formatRagReadiness(readiness: RagReadiness): string {
  return `RAG readiness ${readiness.decision} — ${readiness.headline}`;
}
