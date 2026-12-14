import {
  COMPACTION_RESULT_THRESHOLD,
  mcpClustersInputSchema,
  mcpCompactInputSchema,
  mcpSaveInputSchema,
  mcpSearchInputSchema,
  mcpUncompactInputSchema,
  memoryKindSchema,
  type Memory,
  type MemoryKind,
  type McpClustersInput,
  type McpCompactInput,
  type McpSearchInput,
  type McpSaveInput,
  type McpUncompactInput,
} from "../shared/memories";
import type { MemoryStore } from "./store";
import { diagnose, formatReport, type ControlQuery } from "./diagnose";
import { evaluateRagReadiness, formatRagReadiness } from "./rag-gate";

/**
 * MCP tool definitions and dispatch for the memory-flash server.
 *
 * The tool set follows the multi-agent memory pattern (see mcp-memory-service,
 * mcp-local-memory): save, search, read, update, delete, tag-oriented reads
 * and a handoff note. The dispatch layer is transport-independent so the stdio
 * server (mcp-server.ts) and tests share one implementation.
 */

export interface JsonSchemaProperty {
  type?: string;
  description?: string;
  items?: { type?: string; description?: string; enum?: string[] };
  enum?: string[];
  default?: unknown;
}

export interface McpToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: {
    type: "object";
    properties: Record<string, JsonSchemaProperty>;
    required?: string[];
  };
}

function str(description: string): JsonSchemaProperty {
  return { type: "string", description };
}

function strArray(description: string): JsonSchemaProperty {
  return { type: "array", items: { type: "string" }, description };
}

function num(description: string): JsonSchemaProperty {
  return { type: "number", description };
}

function numArray(description: string): JsonSchemaProperty {
  return { type: "array", items: { type: "number" }, description };
}

const KIND_DESCRIPTION =
  "One of: decision, procedure, handoff, bugfix, pattern, pitfall, reference, note.";

export const MCP_TOOLS: McpToolDefinition[] = [
  {
    name: "memory_save",
    title: "Save a memory",
    description:
      "Save a durable note into the shared team memory: a decision, procedure, " +
      "handoff note for the next agent, bugfix explanation, a pattern that " +
      "worked, a pitfall that did not, or a reference to a file/URL. Mandatory " +
      "step: call it the moment a bugfix, a decision or a working solution " +
      "exists — not at the end of the session, where it is written from memory " +
      "and loses the detail. Tags make the memory findable by other agents — " +
      "always tag with the project name and at least one topic.",
    inputSchema: {
      type: "object",
      properties: {
        kind: { type: "string", enum: ["decision", "procedure", "handoff", "bugfix", "pattern", "pitfall", "reference", "note"], description: KIND_DESCRIPTION },
        title: str("Short unique title (max 200 chars)."),
        content: str("Full memory body. Include file paths, commands and reasoning."),
        tags: strArray("Lowercase topic tags, e.g. ['auth', 'login-flow', project]."),
        project: str("Project or repository name; defaults to the current workspace."),
        agentId: str("Your agent id (e.g. 'opencode', 'cline'). Auto-set when omitted."),
      },
      required: ["title", "content"],
    },
  },
  {
    name: "memory_search",
    title: "Search shared memory",
    description:
      "Full-text search over the shared memory of ALL agents. Mandatory first " +
      "step of every non-trivial task: run it 2-4 times with different wording " +
      "to recall prior decisions, known bugs, procedures and handoffs — one " +
      "query that finds nothing is not a search. " +
      "Natural-language queries are fine (terms are ranked by relevance); " +
      "key=value pairs in the query (project=, kind=, tag=, agent=) act " +
      "as filters. Filters compose: query AND tags AND kind AND project.",
    inputSchema: {
      type: "object",
      properties: {
        query: str("Free-text query; empty returns the most recent memories. Quoted phrases match verbatim; key=value pairs (project=, kind=, tag=, agent=) act as filters."),
        tags: strArray("Filter: memories must carry at least one of these tags."),
        kinds: { type: "array", items: { type: "string" }, description: "Filter by memory kinds." },
        project: str("Filter by project name."),
        limit: num("Max results, 1-50 (default 10)."),
      },
    },
  },
  {
    name: "memory_get",
    title: "Read one memory",
    description: "Fetch a single memory by id, including its tags and metadata.",
    inputSchema: {
      type: "object",
      properties: { id: num("Memory id.") },
      required: ["id"],
    },
  },
  {
    name: "memory_update",
    title: "Update a memory",
    description:
      "Rewrite an existing memory (all fields are replaced). The previous " +
      "content stays in the revision history.",
    inputSchema: {
      type: "object",
      properties: {
        id: num("Memory id to update."),
        kind: { type: "string", enum: ["decision", "procedure", "handoff", "bugfix", "pattern", "pitfall", "reference", "note"], description: KIND_DESCRIPTION },
        title: str("New title."),
        content: str("New full body."),
        tags: strArray("Replacement tag list."),
        project: str("New project name."),
        agentId: str("New agent id."),
      },
      required: ["id", "title", "content"],
    },
  },
  {
    name: "memory_delete",
    title: "Delete a memory",
    description: "Delete an outdated or wrong memory by id. A tombstone is kept in history.",
    inputSchema: {
      type: "object",
      properties: { id: num("Memory id to delete.") },
      required: ["id"],
    },
  },
  {
    name: "memory_list_by_tag",
    title: "List memories by tag",
    description:
      "List recent memories carrying a specific tag (e.g. a project name or " +
      "'handoff'). Handy for picking up a topic without knowing what to search for. " +
      "Optionally narrow the listing to selected kinds (e.g. handoff and decision).",
    inputSchema: {
      type: "object",
      properties: {
        tag: str("Exact tag (case-insensitive)."),
        kinds: { type: "array", items: { type: "string", enum: ["decision", "procedure", "handoff", "bugfix", "pattern", "pitfall", "reference", "note"] }, description: KIND_DESCRIPTION },
        limit: num("Max results (default 20)."),
      },
      required: ["tag"],
    },
  },
  {
    name: "memory_diagnose",
    title: "Measure search quality",
    description:
      "Measure whether search actually finds the right memories. Pass control " +
      "queries together with the ids that answer them, and get back recall@1/" +
      "@5/@10/@50 plus, for every miss, WHETHER the answer was never retrieved " +
      "or merely ranked too low. Use this before and after changing search " +
      "behaviour: a 'not-retrieved' miss is a recall problem that no reordering " +
      "can fix, so it tells you whether to widen retrieval or only re-rank. " +
      "Read-only: it writes nothing.",
    inputSchema: {
      type: "object",
      properties: {
        queries: {
          type: "array",
          description:
            "Control set: [{ \"query\": \"<what an agent would type>\", \"expectedIds\": [<memory id>] }]. " +
            "Several ids are allowed when any of them answers the question.",
          items: { type: "object" },
        },
      },
      required: ["queries"],
    },
  },
  {
    name: "memory_handoff",
    title: "Write a handoff note",
    description:
      "Write a handoff for the next agent working on this project: what was " +
      "done, what was tried and failed, current state, and the next steps. " +
      "Required before you stop — on success as well as on failure, and even " +
      "when the task was short. Equivalent to memory_save with " +
      "kind='handoff' plus a 'handoff' tag.",
    inputSchema: {
      type: "object",
      properties: {
        title: str("Handoff title, e.g. 'Auth refactor — state after step 2'."),
        content: str("Done / failed attempts / current state / next steps."),
        project: str("Project name."),
        tags: strArray("Additional topic tags."),
        agentId: str("Your agent id."),
      },
      required: ["title", "content"],
    },
  },
  {
    name: "memory_clusters",
    title: "Find topics worth compacting",
    description:
      "List the topics (tags) that carry many live memories, with their record " +
      "count, content size and whether a consolidated note already exists. " +
      "Read-only. Run it when a search set looks too wide, then compact only the " +
      "topics you will need again.",
    inputSchema: {
      type: "object",
      properties: {
        project: str("Only count memories of this project."),
        minSize: num("Smallest number of live memories to list (default 5)."),
        limit: num("Max clusters, 1-100 (default 20)."),
      },
    },
  },
  {
    name: "memory_compact",
    title: "Compact a topic into one note",
    description:
      "Replace a topic with ONE consolidated note and mark the source memories " +
      "as superseded: they stay in the base and still resolve by id, but they " +
      "stop competing with the summary in search. Use it on your own initiative " +
      "when memory_search reports compactionCandidate (8 or more live matches on " +
      "one topic) and you will need that topic again. Read the sources first, " +
      "keep every error string, path and command. Skip it when the user asked to " +
      "work without compaction, and do not compact a topic you will not revisit. " +
      "Undo with memory_uncompact.",
    inputSchema: {
      type: "object",
      properties: {
        sourceIds: numArray("Live memory ids the note replaces (at least two)."),
        kind: { type: "string", enum: ["decision", "procedure", "handoff", "bugfix", "pattern", "pitfall", "reference", "note"], description: KIND_DESCRIPTION },
        title: str("Title of the consolidated note, e.g. 'Widgets — consolidated state'."),
        content: str("The consolidated body, written from the sources."),
        tags: strArray("Topic tags; always include the project and the topic."),
        project: str("Project name; defaults to the current workspace."),
        agentId: str("Your agent id."),
      },
      required: ["sourceIds", "title", "content"],
    },
  },
  {
    name: "memory_uncompact",
    title: "Undo a compaction",
    description:
      "Undo memory_compact: clear the pointers of the rows a consolidated note " +
      "owns and delete the note. The source memories come back into search " +
      "unchanged. Use it when a summary turned out wrong or stale.",
    inputSchema: {
      type: "object",
      properties: { id: num("Id of the consolidated note.") },
      required: ["id"],
    },
  },
  {
    name: "memory_stats",
    title: "Memory statistics",
    description: "Counts by kind, agent, project and top tags of the shared memory.",
    inputSchema: { type: "object", properties: {} },
  },
];

export type ToolResult = {
  content: Array<{ type: "text"; text: string }>;
  /**
   * Machine-readable copy of the same result (MCP 2025-06-18).
   *
   * Clients that understand structured content no longer have to parse the
   * pretty-printed JSON out of the text block; a client that does not ignores
   * the field and keeps reading `content`, which carries the identical value. No
   * `outputSchema` is declared, so nothing is promised about the shape — that is
   * an additive step for later, not a contract this release creates.
   */
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function text(result: unknown): ToolResult {
  const content = [{ type: "text" as const, text: JSON.stringify(result, null, 2) }];
  // `structuredContent` is defined for JSON *objects*; an array or a scalar
  // belongs in the text block only.
  return typeof result === "object" && result !== null && !Array.isArray(result)
    ? { content, structuredContent: result as Record<string, unknown> }
    : { content };
}

function error(message: string): ToolResult {
  return { content: [{ type: "text", text: message }], isError: true };
}

/** Formats one memory as a compact line for search results. */
function memoryLine(memory: Memory): string {
  const tags = memory.tags.length > 0 ? ` [${memory.tags.join(", ")}]` : "";
  const project = memory.project ? ` (${memory.project})` : "";
  return `#${memory.id} [${memory.kind}] ${memory.title}${project}${tags}`;
}

export interface McpDispatchContext {
  store: MemoryStore;
  /** Falls back into memory_save / memory_update when the client omits it. */
  defaultAgentId?: string;
  /**
   * Project used when a tool call names none (0.13.5): the agent's workspace
   * name from `PASEO_WORKSPACE_ID`, else the current directory.
   */
  defaultProject?: string | null;
}

export function dispatchMcpTool(name: string, args: unknown, context: McpDispatchContext): ToolResult {
  const { store } = context;
  const input = (args ?? {}) as Record<string, unknown>;

  // Normalize tool name: agents may prefix with server name (e.g. "memory-flash_memory_save")
  const normalizedName = name.startsWith("memory-flash_") ? name.slice("memory-flash_".length) : name;

  switch (normalizedName) {
    case "memory_save": {
      const parsed = mcpSaveInputSchema.safeParse(input);
      if (!parsed.success) return error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      const value: McpSaveInput = parsed.data;
      const agentId = value.agentId ?? (context.defaultAgentId || null);
      // 0.13.5: an agent that names no project is filed under its workspace
      // (stable across worktrees) instead of creating a second project bucket.
      const project = value.project ?? context.defaultProject ?? null;
      const memory = store.create({ ...value, project, agentId }, agentId ?? "mcp");
      return text({ saved: true, id: memory.id, kind: memory.kind, title: memory.title });
    }

    case "memory_search": {
      const parsed = mcpSearchInputSchema.safeParse(input);
      if (!parsed.success) return error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      const value: McpSearchInput = parsed.data;
      const options = {
        query: value.query,
        tags: value.tags,
        kinds: value.kinds,
        project: value.project,
        agentId: null,
        tagMode: "any" as const,
        limit: value.limit,
      };
      const results = store.search(options);
      // Compaction hint (0.20.3): the whole base is searched, not just the page,
      // so a wide match set is visible even when the page is short. The agent
      // decides whether to compact; the server never writes on its own.
      const counts = store.countMatches(options);
      const candidate = counts.live >= COMPACTION_RESULT_THRESHOLD;
      const hint = candidate
        ? `${counts.live} live memories match this query. This topic is a compaction candidate: ` +
          "read the matching rows, then call memory_compact with the ids that belong to one topic. " +
          "Compact only a topic you will need again, and skip it when the user asked to work without compaction."
        : null;
      if (results.length === 0) {
        return text({ matches: 0, liveMatches: counts.live, supersededMatches: counts.superseded, results: [] });
      }
      return text({
        matches: results.length,
        liveMatches: counts.live,
        supersededMatches: counts.superseded,
        compactionCandidate: candidate,
        hint,
        results: results.map((result) => ({
          line: memoryLine(result.memory),
          snippet: result.snippet ?? result.memory.content.slice(0, 300),
          id: result.memory.id,
          updatedAt: result.memory.updatedAt,
        })),
      });
    }

    case "memory_get": {
      const id = Number(input.id);
      if (!Number.isInteger(id) || id <= 0) return error("id must be a positive integer.");
      // Compaction (0.20.3): an id quoted in a document keeps working — the
      // chain is followed to the live note, and the answer says where it went.
      let resolved: ReturnType<MemoryStore["resolveSuperseded"]>;
      try {
        resolved = store.resolveSuperseded(id);
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : String(cause));
      }
      if (!resolved) return error(`Memory ${id} not found.`);
      const payload: Record<string, unknown> = { ...resolved.memory };
      if (resolved.memory.id !== id) {
        payload.requestedId = id;
        payload.supersededChain = resolved.chain;
        payload.note = `Memory #${id} was compacted into #${resolved.memory.id}; this is the consolidated note.`;
      }
      return text(payload);
    }

    case "memory_clusters": {
      const parsed = mcpClustersInputSchema.safeParse(input);
      if (!parsed.success) return error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      const value: McpClustersInput = parsed.data;
      // No workspace default here: the report answers "what is large in the base",
      // and a silent project filter would hide every other topic (found in the
      // live-base check, where it returned an empty list).
      const clusters = store.clusters({
        project: value.project,
        minSize: value.minSize,
        limit: value.limit,
      });
      return text({ threshold: COMPACTION_RESULT_THRESHOLD, clusters });
    }

    case "memory_compact": {
      const parsed = mcpCompactInputSchema.safeParse(input);
      if (!parsed.success) return error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      const value: McpCompactInput = parsed.data;
      const agentId = value.agentId ?? context.defaultAgentId ?? null;
      try {
        const result = store.compact(
          {
            sourceIds: value.sourceIds,
            kind: value.kind,
            title: value.title,
            content: value.content,
            tags: value.tags,
            project: value.project ?? context.defaultProject ?? null,
            agentId,
          },
          agentId ?? "mcp",
        );
        return text({
          compacted: true,
          id: result.id,
          superseded: result.superseded,
          skipped: result.skipped,
          note:
            `Sources are hidden from search and still readable by id. ` +
            `Undo with memory_uncompact { "id": ${result.id} }.`,
        });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : String(cause));
      }
    }

    case "memory_uncompact": {
      const parsed = mcpUncompactInputSchema.safeParse(input);
      if (!parsed.success) return error(`Invalid input: ${parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
      const value: McpUncompactInput = parsed.data;
      try {
        const result = store.uncompact(value.id, context.defaultAgentId ?? "mcp");
        if (!result.deleted) {
          return error(`Memory #${value.id} is not a consolidated note: no memories point at it.`);
        }
        return text({ restored: result.restored, deleted: true });
      } catch (cause) {
        return error(cause instanceof Error ? cause.message : String(cause));
      }
    }

    case "memory_update": {
      const id = Number(input.id);
      if (!Number.isInteger(id) || id <= 0) return error("id must be a positive integer.");
      const existing = store.getById(id);
      if (!existing) return error(`Memory ${id} not found.`);
      const agentId = (typeof input.agentId === "string" && input.agentId.trim()) || existing.agentId;
      const updated = store.update(
        id,
        {
          kind: (input.kind as McpSaveInput["kind"]) ?? existing.kind,
          title: String(input.title ?? existing.title),
          content: String(input.content ?? existing.content),
          tags: Array.isArray(input.tags) ? input.tags.map(String) : existing.tags,
          project: input.project !== undefined ? (input.project as string | null) : existing.project,
          agentId: agentId ?? null,
          changedBy: agentId ?? "mcp",
        },
        agentId ?? "mcp",
      );
      return text({ updated: true, id: updated.id, revision: updated.revision });
    }

    case "memory_delete": {
      const id = Number(input.id);
      if (!Number.isInteger(id) || id <= 0) return error("id must be a positive integer.");
      const existing = store.getById(id);
      if (!existing) return error(`Memory ${id} not found.`);
      const deleted = store.delete(id, existing.agentId ?? "mcp");
      return text({ deleted });
    }

    case "memory_list_by_tag": {
      const tag = String(input.tag ?? "").trim();
      if (tag.length === 0) return error("tag is required.");
      const limit = Math.max(1, Math.min(50, Number(input.limit) || 20));
      const kinds: MemoryKind[] = [];
      for (const raw of Array.isArray(input.kinds) ? input.kinds : []) {
        const parsed = memoryKindSchema.safeParse(raw);
        if (!parsed.success) {
          return error(`Invalid kind: ${String(raw)}. ${KIND_DESCRIPTION}`);
        }
        kinds.push(parsed.data);
      }
      const results = store.search({
        query: "",
        tags: [tag],
        kinds,
        project: null,
        agentId: null,
        tagMode: "any",
        limit,
      });
      return text({
        tag,
        matches: results.length,
        memories: results.map((result) => ({
          line: memoryLine(result.memory),
          snippet: result.memory.content.slice(0, 300),
          id: result.memory.id,
        })),
      });
    }

    case "memory_handoff": {
      const title = String(input.title ?? "").trim();
      const content = String(input.content ?? "").trim();
      if (title.length === 0 || content.length === 0) return error("title and content are required.");
      const tags = (Array.isArray(input.tags) ? input.tags.map(String) : []).concat("handoff");
      const agentId = (typeof input.agentId === "string" && input.agentId.trim()) || context.defaultAgentId || null;
      const memory = store.create(
        {
          kind: "handoff",
          title,
          content,
          tags,
          project:
            typeof input.project === "string" && input.project.trim()
              ? input.project.trim()
              : context.defaultProject ?? null,
          agentId,
        },
        agentId ?? "mcp",
      );
      return text({ saved: true, id: memory.id, kind: memory.kind });
    }

    case "memory_diagnose": {
      const raw = Array.isArray(input.queries) ? input.queries : [];
      const control: ControlQuery[] = [];
      for (const entry of raw) {
        if (entry === null || typeof entry !== "object") continue;
        const item = entry as Record<string, unknown>;
        const query = typeof item.query === "string" ? item.query : "";
        const expectedIds = Array.isArray(item.expectedIds)
          ? item.expectedIds.map((n) => Number(n)).filter((n) => Number.isInteger(n) && n > 0)
          : [];
        control.push({ query, expectedIds });
      }
      const skipped = control.filter((c) => c.query.trim().length === 0 || c.expectedIds.length === 0).length;
      const report = diagnose(store, control);
      if (report.total === 0) {
        return error(
          "No usable control queries. Each entry needs { \"query\": \"...\", \"expectedIds\": [<memory id>] } " +
            "— first find the id with memory_search, then record the query you would have typed.",
        );
      }
      const readiness = evaluateRagReadiness({
        records: store.stats().total,
        controlQueries: report.total,
        recallAt10: report.recallAt["10"] ?? null,
        retrievalFailures: report.retrievalFailures,
        rankingFailures: report.rankingFailures,
      });
      return text({
        summary: `${formatReport(report)} — ${formatRagReadiness(readiness)}`,
        ragReadiness: readiness,
        recallAt: report.recallAt,
        hitsAt: report.hitsAt,
        total: report.total,
        poolCeiling: report.poolCeiling,
        retrievalFailures: report.retrievalFailures,
        rankingFailures: report.rankingFailures,
        misses: report.misses,
        skipped,
        queries: report.queries,
      });
    }

    case "memory_stats": {
      return text(store.stats());
    }

    default:
      return error(`Unknown tool: ${name} (normalized: ${normalizedName})`);
  }
}
