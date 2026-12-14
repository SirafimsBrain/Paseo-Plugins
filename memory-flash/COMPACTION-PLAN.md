# memory-flash — note compaction: analysis and design

Status: **implemented in 0.20.3** — schema v4, `memory_compact`, `memory_uncompact`,
`memory_clusters`, hidden superseded rows in `memory_search`, chain resolution in
`memory_get`, and the agent-initiated rule in the skill (see `__doc.md` §28). The
measurements in §2–§4 are the basis of the decision; the acceptance gates in §8 are
still open, because the feature has not yet run against the live base.

This document answers three questions: how a compaction mechanism fits the current
store, whether it is worth its cost, and what the smallest correct implementation
looks like.

Measurements below were taken on 2026-12-14 against a read-only copy of the live
database (`$PASEO_HOME/plugins/memory-flash/memory.db`, 3.4 MB, **467 records**).
Token counts are `characters / 4`, the same convention the plugin uses elsewhere
in its documentation; they are estimates, not tokenizer output.

## 1. The problem as stated

Agents write many small notes. As the base grows:

- a search returns a page of near-identical rows instead of one answer;
- outdated or superseded rows still compete for the top of the ranking;
- reading a single topic costs many `memory_get` calls and many turns;
- an id that a document or another note points at must keep resolving after its
  content has been merged elsewhere.

Compaction means: **create one consolidated note for one topic and mark the
source rows as superseded, keeping them.** The base does not shrink. The topic
becomes readable in one call, and every old id still leads to the live note.

## 2. What the base looks like today

| Measure | Value |
| --- | --- |
| Records | 467 |
| Content, total | 677,659 chars ≈ **169k tokens** |
| Content per record | avg 1,451 chars (≈360 tokens), median 1,189, p90 2,511, max 11,660 |
| Tags per record | 5.42 (2,517 tag rows) |
| Tags with ≥5 records | 105 |
| Records by project | `centurion` 338 (125k tokens), `Paseo Plugins` 58, `fail2ban-mikrotik` 40 |
| Revision history | 928 rows |

Clusters that a compaction would target, measured by tag inside `centurion`:

| Cluster | Records | Content | ≈Tokens |
| --- | --- | --- | --- |
| `css` | 32 | 46,960 | 11,740 |
| `docameron` | 32 | 62,536 | 15,634 |
| `htmx` | 28 | 64,312 | 16,078 |
| `grid` | 12 | 20,804 | 5,201 |
| `dark-theme` | 11 | 14,352 | 3,588 |
| `widgets` (tag) | 8 | 14,280 | 3,570 |
| records mentioning "widget" | 40 | 67,940 | 16,985 |

Two facts from the same snapshot matter for the decision:

- **Duplication is real, not hypothetical.** Ids 497 and 498 are copies of one
  11,660-char note (three copies exist in total): 8,745 tokens of the base, and
  two of the ten slots of any search page that matches it.
- **Clusters are large enough to hurt.** 40 records and 17k tokens on one topic
  is more than an agent will read in one turn; it will sample 8–12 rows and
  answer from a partial picture.

## 3. Cost of answering one topic question today

`memory_search` returns a line (≈70 chars) plus a snippet of up to 300 chars per
result, so a full page of 10 is ≈925 tokens. That page is cheap. The cost sits
in what follows it: the agent must open rows with `memory_get` (≈360 tokens
each on average, more for the long ones) and repeat the search with other wording
to make sure it saw the cluster.

For a 40-record topic (the "widget" case):

| Path | Tool calls | ≈Tokens |
| --- | --- | --- |
| 2 searches (different wording) | 2 | 1,850 |
| Open 10 of 40 rows to be reasonably sure | 10 | 3,600 |
| **Total** | **12** | **≈5,450** |

That is the *good* case. The answer is "reasonably sure", not complete: the
other 30 rows are never read.

With a consolidated note of 2,000 tokens on the same topic:

| Path | Tool calls | ≈Tokens |
| --- | --- | --- |
| 1 search | 1 | 925 |
| Open the consolidated note | 1 | 2,000 |
| **Total** | **2** | **≈2,925** |

So the saving is about **46% of tokens and 10 tool calls**, and the coverage goes
from 25% to 100% of the topic. Per record the reduction is ≈8× (17k tokens of
cluster content become one 2k note); per session it is ≈2×, because search
snippets were already cheap.

## 4. Does it pay?

The consolidated note is not free. Building it means reading the whole cluster
once and writing the summary:

- widget cluster: 16,985 + ≈2,000 = **≈19k tokens** for the compaction run;
- saving per later question: ≈2,500 tokens;
- **break-even ≈ 8 later questions on that same topic.**

Clusters of 10–15 records break even sooner in call count (10 calls → 2) but
later in tokens, because the cluster itself is small. The consequence is
uncomfortable and should drive the design: **compaction is worth it only for
topics that are asked repeatedly.** A base-wide "compact everything" run would
spend ~169k tokens to save tokens nobody was going to spend, and every summary
would start rotting immediately.

The second benefit does not appear in the token table and is the stronger one:
**search precision.** Today a `widget` query fills the page with 10 variants of
the same subject; 38 of 467 rows match the word at all, and two of them are
byte-identical. After compaction the page holds the summary plus distinct facts
from other topics. That is the "stale or irrelevant answer" complaint in the
request, and it is fixed by *removing superseded rows from the index*, not by
summarising.

## 5. Where compaction does not help

- **Database size.** Rows stay, so the file and the FTS index stay. Only a purge
  or a `VACUUM` changes size. This is intended: the id must keep resolving.
- **Vocabulary gap.** A summary written in different words is no easier to find
  than the rows it replaced. `memory_diagnose` will show the same retrieval
  failures. The write protocol (§2 of the skill) remains the fix.
- **Topics touched once.** Cost of the run exceeds any later saving.
- **A topic that keeps receiving new facts.** Every new fact makes the summary
  stale. Without a write-time rule, the base ends up with a confident summary
  that contradicts rows written after it — worse than no summary.

## 6. Proposed mechanism

Design constraints taken from the request: keep every row, keep ids resolvable,
compact one topic at a time, do it from the agent side.

### 6.1 Schema (v4 migration)

```sql
ALTER TABLE memories ADD COLUMN superseded_by INTEGER;      -- NULL = live
CREATE INDEX IF NOT EXISTS idx_memories_superseded ON memories(superseded_by);
UPDATE meta SET value = '4' WHERE key = 'schema_version';
```

One nullable column, no new table. A chain (`A → B → C`) is allowed and resolved
transitively with a depth cap; a cycle is rejected at write time.

### 6.2 Search: hide superseded rows

`search()` adds `m.superseded_by IS NULL` to the shared `WHERE`. This is the
single most important line in the design: without it a compaction *adds* 40 rows
that now compete with the summary it just wrote, and search gets worse.

`SearchOptions` gains `includeSuperseded: false` for the UI and diagnostics. The
FTS triggers stay untouched — the row text is unchanged, only its visibility.

### 6.3 `memory_get`: resolve the chain

`getById()` follows `superseded_by` (max depth 5) and returns the live note plus
a `supersededBy` field and the original id, so a document that cites `#123`
still reaches the current content. A `?id=123` link never breaks. This is the
requirement "оставлять ссылку на номер документа, в который данные перенесены",
enforced by the store instead of by prose in a stub.

A tombstone line is still useful to a human reader, so the superseded row keeps
its own title and content; the app shows a "superseded by #N" badge instead of
rewriting the text. Text rewriting would destroy the evidence the history exists
to keep.

### 6.4 `memory_compact` (new MCP tool + RPC)

```jsonc
// MCP: memory_compact
{
  "sourceIds": [12, 14, 19, 27],       // must be live rows
  "kind": "procedure",                  // of the consolidated note
  "title": "Centurion widgets — consolidated state",
  "content": "…",                       // the agent writes it after reading sources
  "tags": ["centurion", "widgets"],     // mandatory: project + topic
  "project": "centurion",
  "agentId": "opencode",
  "expectedRevision": { "12": 3 }       // optional optimistic guard per source
}
// → { "id": 41, "superseded": 4 }
```

`store.compact(input)` runs one `BEGIN IMMEDIATE` transaction: insert the
summary, set `superseded_by = newId` on every source, write history revisions
(`change_kind = 'update'`) for the sources and a `create` for the summary,
append one change-log row. All or nothing — a failed compaction never leaves a
summary with live sources or sources pointing at nothing.

`memory_uncompact({ id })` clears the pointers of the rows a summary owns and
deletes the summary. Cheap, because the links are data and the source rows were
never modified. This is the undo path that makes an agent-written summary safe to
attempt.

### 6.5 `memory_clusters` (read-only, ships first)

```jsonc
// MCP: memory_clusters
{ "project": "centurion", "minSize": 5, "limit": 20 }
// → [{ "tag": "css", "count": 32, "contentChars": 46960, "estTokens": 11740,
//      "newestAt": "2026-12-13T…", "compacted": false }]
```

Purpose: make the decision measurable instead of a guess. The agent (or the UI)
learns which topics are large, and only those are worth compaction. It changes
nothing, so it can ship without any write path.

### 6.6 Write-time rule in the skill

One new mandatory section, "Keep a consolidated note current":

- Before saving a fact, search the topic. If a hit is a consolidated note
  (`superseded_by` targets it, or it carries the `compacted` tag) and the new
  fact **changes** what it says, call `memory_update` on that note and append the
  fact — do not create a fourth note beside it.
- If the fact is new detail that does not change the summary, save it as its own
  note with the same topic tag; search will return it next to the summary.
- A summary must keep every literal error string, file path and command from the
  sources. Details that do not belong in a summary stay in the source rows,
  reachable by id.

Without this section the feature produces stale summaries, which is the failure
mode that would make the whole idea not worth doing.

### 6.7 UI (optional, last)

A "Cluster" column in the Memories tab and a *Compact topic* button that composes
the existing `memory-flash.delegate` prompt with the cluster tag and the source
ids. No new delegation mechanism is needed — §7 of `__doc.md` already supports
this.

## 7. Failure modes and their guards

| Failure | Guard |
| --- | --- |
| Stale summary contradicts newer rows | write-time rule (§6.6); `updated_at` visible in search lines; `memory_uncompact` |
| Bad summary hides good rows | rows are kept and resolve by id; undo is one call; history keeps the create revision |
| Search gets worse before it gets better | sources are hidden only when a live summary exists; acceptance run must not drop `memory_diagnose` recall@10 |
| Compaction of a topic nobody asks about | opt-in, `memory_clusters` ordering by size and recency, no bulk mode |
| Chain of summaries | depth cap 5, cycle rejected, `memory_get` returns the final target |
| Two agents compact the same topic concurrently | `BEGIN IMMEDIATE` + `expectedRevision` guard; second call fails readably |

## 8. Acceptance measurement

The project's standing rule is that a search change ships with a `memory_diagnose`
run before and after. Compaction changes what search returns, so the same rule
applies, plus one new metric:

1. **Recall must not drop.** Same control set, same ids (a superseded id is
   resolved to its summary, which counts as a hit). Gate: recall@10 not lower.
2. **Answer cost.** For 10 topic questions, sum the characters of every tool
   result the agent receives until it can answer. Gate: ≥40% fewer tokens and
   fewer calls on the compacted topics.
3. **Freshness.** After 20 new saves on compacted topics, the summary must
   either contain them or point at them; count summaries that contradict the
   base. Gate: 0 contradictions in the sample.

A prototype on the `widget` cluster (40 rows, 17k tokens) is enough to measure
all three before any code is committed to the plugin.

## 9. Recommendation

**Yes, with a narrow shape — and not as the first step.**

1. **Ship `memory_clusters` (read-only) and a duplicate report first.** The
   measured base already contains three copies of an 11.6k-char note; exact and
   near-duplicate detection is cheap, needs no schema change, and removes waste
   that compaction would otherwise preserve.
2. **Then ship link-based compaction** (schema v4, `memory_compact`,
   `memory_uncompact`, chain resolution in `memory_get`, exclusion in `search`).
   The exclusion is not optional: compaction without it degrades search.
3. **Do not build automatic or bulk compaction.** It spends more than it saves
   and creates staleness at scale.
4. **Do not delete rows.** Keeping them is what makes the id requirement and the
   undo path possible, and a deleted row cannot be un-compacted.

Expected gain on the current base: ≈2× fewer tokens and ≈6× fewer tool calls per
repeated topic question, and a cleaner search page on the 105 tags that carry 5
or more records. Expected gain on topics asked once: zero, which is why the
feature must stay opt-in.

Version rule if implemented as above: new functionality → `0.19.3 → 0.20.3`
(second number up, others unchanged).

## 10. Effort

| Part | Size |
| --- | --- |
| Migration v4 + `superseded_by` plumbing | ~40 lines in `server/store.ts` |
| `store.compact()` / `uncompact()` / chain resolution | ~90 lines, one transaction |
| `search()` exclusion + `getById()` resolution | ~20 lines |
| `memory_compact`, `memory_uncompact`, `memory_clusters` tools | ~120 lines in `server/mcp-tools.ts` + schemas in `shared/memories.ts` |
| Skill section §6.6 | ~40 lines in `server/skill.ts` |
| Tests (store, MCP dispatch, chain, cycle, undo) | ~200 lines |
| UI cluster column and button (optional) | ~80 lines in `client/memory-surface.tsx` |

Total: a single feature release of roughly 500 lines of code and tests, no new
dependency, no new process.
