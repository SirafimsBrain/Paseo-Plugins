import { describe, expect, it, beforeEach, afterEach } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { MemoryStore } from "../server/store";
import { dispatchMcpTool } from "../server/mcp-tools";
import { COMPACTION_RESULT_THRESHOLD } from "../shared/memories";

/**
 * Note compaction (0.20.3). The feature is only correct when three things hold
 * at once: a superseded row disappears from search, it still resolves by id,
 * and the compaction can be undone without loss.
 */

let dir: string;
let store: MemoryStore;

const base = { query: "", kinds: [], tags: [], project: null, agentId: null, tagMode: "any" as const, limit: 10 };

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "memory-flash-compact-"));
  store = new MemoryStore({ dbPath: path.join(dir, "memory.db") });
});

afterEach(() => {
  try {
    store?.close();
  } catch {
    // already closed by a reopen test
  }
});

function seed(title: string, content: string, tags: string[] = ["widgets"]) {
  return store.create({
    kind: "note",
    title,
    content,
    tags,
    project: "centurion",
    agentId: "tester",
  });
}

describe("store.compact", () => {
  it("hides the sources from search and returns the consolidated note", () => {
    const a = seed("Widget A", "widget alpha detail");
    const b = seed("Widget B", "widget beta detail");
    const result = store.compact({
      sourceIds: [a.id, b.id],
      kind: "note",
      title: "Widgets — consolidated",
      content: "widget consolidated summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });

    expect(result.superseded).toEqual([a.id, b.id]);
    expect(store.getById(a.id)?.supersededBy).toBe(result.id);
    expect(store.getById(b.id)?.supersededBy).toBe(result.id);

    const found = store.search({ ...base, query: "widget" });
    expect(found.map((row) => row.memory.id)).toEqual([result.id]);
    expect(store.getById(result.id)?.tags).toContain("compacted");
  });

  it("still lists the sources when the caller asks for them", () => {
    const a = seed("Widget A", "widget alpha");
    const b = seed("Widget B", "widget beta");
    store.compact({
      sourceIds: [a.id, b.id],
      kind: "note",
      title: "Summary",
      content: "widget summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    const all = store.search({ ...base, query: "widget", includeSuperseded: true });
    expect(all).toHaveLength(3);
  });

  it("resolves a superseded id to the consolidated note", () => {
    const a = seed("Widget A", "widget alpha");
    const b = seed("Widget B", "widget beta");
    const summary = store.compact({
      sourceIds: [a.id, b.id],
      kind: "note",
      title: "Summary",
      content: "widget summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    const resolved = store.resolveSuperseded(a.id);
    expect(resolved?.memory.id).toBe(summary.id);
    expect(resolved?.requestedId).toBe(a.id);
    expect(resolved?.chain).toEqual([a.id, summary.id]);
    // A live id resolves to itself.
    expect(store.resolveSuperseded(summary.id)?.chain).toEqual([summary.id]);
  });

  it("skips sources that were already compacted and needs two live ones", () => {
    const a = seed("A", "widget alpha");
    const b = seed("B", "widget beta");
    const c = seed("C", "widget gamma");
    const d = seed("D", "widget delta");
    const first = store.compact({
      sourceIds: [a.id, b.id],
      kind: "note",
      title: "First",
      content: "widget first",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    const second = store.compact({
      sourceIds: [a.id, c.id, d.id],
      kind: "note",
      title: "Second",
      content: "widget second",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    expect(second.skipped).toEqual([a.id]);
    expect(second.superseded).toEqual([c.id, d.id]);
    expect(store.getById(a.id)?.supersededBy).toBe(first.id);

    expect(() =>
      store.compact({
        sourceIds: [a.id, b.id],
        kind: "note",
        title: "Nothing live",
        content: "widget none",
        tags: ["widgets"],
        project: "centurion",
        agentId: "tester",
      }),
    ).toThrow(/at least two live/i);
  });

  it("counts live and superseded matches without applying the limit", () => {
    const ids = [seed("W1", "widget one"), seed("W2", "widget two"), seed("W3", "widget three")].map((m) => m.id);
    expect(store.countMatches({ ...base, query: "widget", limit: 1 })).toEqual({ live: 3, superseded: 0 });
    store.compact({
      sourceIds: [ids[0], ids[1]],
      kind: "note",
      title: "Summary",
      content: "widget summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    expect(store.countMatches({ ...base, query: "widget", limit: 1 })).toEqual({ live: 2, superseded: 2 });
  });

  it("undoes a compaction without losing a source", () => {
    const a = seed("Widget A", "widget alpha");
    const b = seed("Widget B", "widget beta");
    const summary = store.compact({
      sourceIds: [a.id, b.id],
      kind: "note",
      title: "Summary",
      content: "widget summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    const undo = store.uncompact(summary.id);
    expect(undo).toEqual({ restored: 2, deleted: true });
    expect(store.getById(summary.id)).toBeNull();
    expect(store.getById(a.id)?.supersededBy).toBeNull();
    expect(store.getById(a.id)?.content).toBe("widget alpha");
    expect(store.search({ ...base, query: "widget" })).toHaveLength(2);
  });

  it("refuses to uncompact an ordinary memory", () => {
    const a = seed("Widget A", "widget alpha");
    expect(store.uncompact(a.id)).toEqual({ restored: 0, deleted: false });
    expect(store.getById(a.id)).not.toBeNull();
  });

  it("reports clusters by live count and flags an existing summary", () => {
    const a = seed("Widget A", "widget alpha");
    const b = seed("Widget B", "widget beta");
    seed("Widget C", "widget gamma");
    const before = store.clusters({ project: "centurion", minSize: 2, limit: 10 });
    expect(before.find((row) => row.tag === "widgets")).toMatchObject({
      liveCount: 3,
      supersededCount: 0,
      summaries: 0,
    });
    expect(before.find((row) => row.tag === "widgets")?.estTokens).toBeGreaterThan(0);

    store.compact({
      sourceIds: [a.id, b.id],
      kind: "note",
      title: "Summary",
      content: "widget summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    const after = store.clusters({ project: "centurion", minSize: 2, limit: 10 });
    expect(after.find((row) => row.tag === "widgets")).toMatchObject({
      liveCount: 2,
      supersededCount: 2,
      summaries: 1,
    });
  });

  it("migrates a v3 database without the superseded_by column", () => {
    const memory = seed("Widget A", "widget alpha");
    store.close();
    const raw = new DatabaseSync(path.join(dir, "memory.db"));
    raw.exec("ALTER TABLE memories DROP COLUMN superseded_by;");
    raw.prepare("UPDATE meta SET value = '3' WHERE key = 'schema_version'").run();
    raw.close();

    store = new MemoryStore({ dbPath: path.join(dir, "memory.db") });
    expect(store.getById(memory.id)?.supersededBy).toBeNull();
    const other = seed("Widget B", "widget beta");
    const result = store.compact({
      sourceIds: [memory.id, other.id],
      kind: "note",
      title: "Summary",
      content: "widget summary",
      tags: ["widgets"],
      project: "centurion",
      agentId: "tester",
    });
    expect(result.superseded).toEqual([memory.id, other.id]);
  });
});

describe("compaction over MCP", () => {
  const context = () => ({ store, defaultAgentId: "mcp-agent" });

  it("marks a wide search as a compaction candidate", () => {
    for (let i = 0; i < COMPACTION_RESULT_THRESHOLD; i += 1) {
      seed(`Widget ${i}`, `widget detail ${i}`);
    }
    const result = dispatchMcpTool("memory_search", { query: "widget", limit: 3 }, context());
    const payload = JSON.parse(result.content[0].text) as {
      matches: number;
      liveMatches: number;
      compactionCandidate: boolean;
      hint: string | null;
    };
    expect(payload.matches).toBe(3);
    expect(payload.liveMatches).toBe(COMPACTION_RESULT_THRESHOLD);
    expect(payload.compactionCandidate).toBe(true);
    expect(payload.hint).toContain("memory_compact");
  });

  it("does not mark a narrow search", () => {
    seed("Widget A", "widget alpha");
    seed("Widget B", "widget beta");
    const result = dispatchMcpTool("memory_search", { query: "widget" }, context());
    const payload = JSON.parse(result.content[0].text) as { compactionCandidate?: boolean };
    expect(payload.compactionCandidate).toBe(false);
  });

  it("compacts, reads a source id and undoes it", () => {
    const a = seed("Widget A", "widget alpha");
    const b = seed("Widget B", "widget beta");
    const compacted = dispatchMcpTool(
      "memory_compact",
      {
        sourceIds: [a.id, b.id],
        title: "Widgets — consolidated",
        content: "widget consolidated",
        tags: ["widgets"],
        project: "centurion",
      },
      context(),
    );
    expect(compacted.isError).toBeUndefined();
    const saved = JSON.parse(compacted.content[0].text) as { id: number; superseded: number[] };
    expect(saved.superseded).toEqual([a.id, b.id]);

    const read = dispatchMcpTool("memory_get", { id: a.id }, context());
    const memory = JSON.parse(read.content[0].text) as { id: number; requestedId: number; note: string };
    expect(memory.id).toBe(saved.id);
    expect(memory.requestedId).toBe(a.id);
    expect(memory.note).toContain(`#${saved.id}`);

    const undone = dispatchMcpTool("memory_uncompact", { id: saved.id }, context());
    expect(JSON.parse(undone.content[0].text)).toEqual({ restored: 2, deleted: true });
    expect(store.search({ ...base, query: "widget" })).toHaveLength(2);
  });

  it("rejects a compaction of a single memory", () => {
    const a = seed("Widget A", "widget alpha");
    const result = dispatchMcpTool(
      "memory_compact",
      { sourceIds: [a.id], title: "T", content: "C" },
      context(),
    );
    expect(result.isError).toBe(true);
  });

  it("errors on an unknown source instead of writing half a compaction", () => {
    const a = seed("Widget A", "widget alpha");
    const result = dispatchMcpTool(
      "memory_compact",
      { sourceIds: [a.id, 99999], title: "T", content: "C" },
      context(),
    );
    expect(result.isError).toBe(true);
    expect(store.getById(a.id)?.supersededBy).toBeNull();
  });

  it("lists clusters", () => {
    seed("Widget A", "widget alpha");
    seed("Widget B", "widget beta");
    const result = dispatchMcpTool("memory_clusters", { minSize: 2 }, context());
    const payload = JSON.parse(result.content[0].text) as {
      threshold: number;
      clusters: Array<{ tag: string; liveCount: number }>;
    };
    expect(payload.threshold).toBe(COMPACTION_RESULT_THRESHOLD);
    expect(payload.clusters.find((row) => row.tag === "widgets")?.liveCount).toBe(2);
  });
});
