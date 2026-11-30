import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { indexPathFor } from "../server/paths";
import { scanVault } from "../server/scan";
import { BridgeStore } from "../server/store";
import { dispatchTool, MCP_TOOLS, mcpInstructions } from "../server/mcp-tools";
import { resolveRoleDirs } from "../server/dirs";
import { makeWorkspace, runtimeSettings, type TestWorkspace } from "./fixtures";

const workspaces: TestWorkspace[] = [];

function workspace(notes: Record<string, string>): TestWorkspace {
  const created = makeWorkspace(notes);
  workspaces.push(created);
  return created;
}

afterEach(() => {
  while (workspaces.length > 0) workspaces.pop()?.cleanup();
});

describe("tool catalogue", () => {
  it("exposes read-only tools only", async () => {
    const names = MCP_TOOLS.map((tool) => tool.name);
    expect(names).toEqual([
      "obsidian_directories",
      "obsidian_search",
      "obsidian_read",
      "obsidian_outline",
      "obsidian_list",
      "obsidian_links",
      "obsidian_edit",
      "obsidian_write_document",
      "obsidian_write_scratch",
      "obsidian_append_inbox",
      "obsidian_index",
      "obsidian_diagnose",
      "obsidian_status",
      "obsidian_continue",
      "plan_scope",
      "plan_read",
      "plan_search",
      "plan_create_node",
      "plan_update_node",
      "plan_set_status",
      "plan_history",
      "plan_link",
      "plan_incident",
      "plan_goal",
      "plan_growth",
      "plan_move_node",
      "plan_archive_node",
      "plan_approve_goal",
      "plan_restore",
      "plan_validate",
      "plan_import",
      "canvas_list",
      "canvas_read",
      "canvas_create",
      "canvas_add_node",
      "canvas_add_edge",
      "canvas_update_node",
      "canvas_update_edge",
      "canvas_remove",
      "canvas_layout",
      "canvas_from_markdown",
      "canvas_to_markdown",
    ]);
    for (const tool of MCP_TOOLS) {
      expect(
        tool.name.startsWith("obsidian_") ||
          tool.name.startsWith("plan_") ||
          tool.name.startsWith("canvas_"),
      ).toBe(true);
    }
  });

  it("names every tool in the initialize instructions", () => {
    // A client can truncate the tool catalogue (measured: OpenCode showed 2 of
    // 13 tools), and the agent then guesses names instead of calling search.
    // The instructions block arrives whole, so it carries the full index.
    const instructions = mcpInstructions(resolveRoleDirs(runtimeSettings("/tmp/vault")));
    expect(instructions).toContain(`Tools in this server (${MCP_TOOLS.length})`);
    for (const tool of MCP_TOOLS) expect(instructions).toContain(`\`${tool.name}\``);
    expect(instructions).toContain("do not probe for names");
    expect(instructions).toContain("`obsidian_search`");
    // The planning boundary and the skill names arrive with the same block.
    expect(instructions).toContain("`planRoot`");
    expect(instructions).toContain("obsidian-planning-create");
    expect(instructions).toContain("obsidian-planning-execute");
    expect(instructions).toContain("obsidian-planning-review");
    for (const name of ["plan_read", "plan_create_node", "plan_validate", "plan_import"]) {
      expect(instructions).toContain(`\`${name}\``);
    }
  });

  it("states the explicit-use contract in every content tool", async () => {
    const content = MCP_TOOLS.filter((tool) =>
      [
        "obsidian_directories",
        "obsidian_search",
        "obsidian_read",
        "obsidian_outline",
        "obsidian_list",
        "obsidian_links",
        "obsidian_edit",
        "obsidian_write_document",
        "obsidian_write_scratch",
        "obsidian_append_inbox",
      ].includes(tool.name),
    );
    for (const tool of content) {
      expect(tool.description).toContain("only when the user explicitly asks");
      expect(tool.description).toContain("memory-flash");
    }
  });
});

/**
 * 0.21.16: an agent must learn what a planning tool wants from its description,
 * not from a refusal. The shared boundary still travels with every tool, but it
 * may no longer be the first thing an agent reads — seventeen identical prefixes
 * made the catalogue indistinguishable.
 */
describe("plan tool descriptions", () => {
  const planTools = MCP_TOOLS.filter((tool) => tool.name.startsWith("plan_"));
  const descriptionOf = (name: string): string =>
    MCP_TOOLS.find((tool) => tool.name === name)?.description ?? "";
  const CONTRACT_OPENING = "Boundary: plan paths are relative to";

  it("covers every planning tool and states the contract in each one", () => {
    expect(planTools).toHaveLength(17);
    for (const tool of planTools) {
      expect(tool.description).toContain(CONTRACT_OPENING);
      // A tool-specific purpose comes first; the contract follows it.
      expect(tool.description.indexOf(CONTRACT_OPENING)).toBeGreaterThan(80);
      expect(tool.description.slice(0, tool.description.indexOf(CONTRACT_OPENING)).trim().length)
        .toBeGreaterThan(60);
    }
  });

  it("prints the lifecycle graph instead of leaving it to a refusal", () => {
    const status = descriptionOf("plan_set_status");
    expect(status).toContain("draft → ready|deferred|cancelled|superseded");
    expect(status).toContain("open → investigating|resolved|cancelled");
    expect(status).toContain("draft → proposed|cancelled");
    expect(descriptionOf("plan_growth")).toContain("active → stalled|done|cancelled");
  });

  it("names the result field and the next step of the tools easy to mistake", () => {
    // `revision` → `expected_revision` is the one hand-off an agent must not guess.
    expect(descriptionOf("plan_read")).toContain("expected_revision");
    expect(descriptionOf("plan_history")).toContain("`plan_restore`, not an edit");
    expect(descriptionOf("plan_history")).toContain("_journal.md");
    expect(descriptionOf("plan_archive_node")).toContain("no un-archive tool");
    expect(descriptionOf("plan_goal")).toContain("no `status` argument");
    expect(descriptionOf("plan_create_node")).toContain("never `<project>/<project>`");
    // 0.21.17: the three answers a live run misread.
    expect(descriptionOf("plan_restore")).toContain("`status` stay as the live file");
    expect(descriptionOf("plan_restore")).toContain("`snapshot_status`");
    expect(descriptionOf("plan_growth")).toContain("`previous` holds the pair");
    expect(descriptionOf("plan_link")).toContain('action: "unchanged"');
  });
});

describe("dispatchTool", () => {
  const notes = {
    "Projects/orion/Plan.md": [
      "---",
      "title: Orion plan",
      "tags: [plan, orion]",
      "---",
      "",
      "# Orion plan",
      "",
      "## Milestones",
      "Ship the queue in Q3 with bounded retries.",
      "",
      "See [[Projects/orion/Research/queue]].",
      "",
    ].join("\n"),
    "Projects/orion/Research/queue.md": "# Queue\n\nA bounded queue with retries and metrics.\n",
    "Inbox.md": "# Inbox\n\nLoose thoughts.\n",
  };

  function indexed(): { workspace: TestWorkspace; settings: ReturnType<typeof runtimeSettings> } {
    const created = workspace(notes);
    const settings = runtimeSettings(created.vault);
    const store = new BridgeStore(indexPathFor(created.vault), { stemming: false });
    scanVault({ root: created.vault, store, settings, force: true });
    store.close();
    return { workspace: created, settings };
  }

  it("searches, cites the heading and reports backlinks", async () => {
    const { settings } = indexed();
    const outcome = await dispatchTool("obsidian_search", { query: "bounded retries" }, settings);
    expect(outcome.isError).toBeUndefined();
    expect(outcome.text).toContain("Projects/orion/Research/queue.md");
    const structured = outcome.structuredContent as {
      hits: Array<{ path: string; heading: string; backlinks: number }>;
    };
    expect(structured.hits.length).toBeGreaterThan(0);
    expect(structured.hits[0].path).toContain("queue.md");
    expect(structured.hits[0].heading).toBe("Queue");
  });

  it("does not call an offset beyond the last hit a missing note", async () => {
    const { settings } = indexed();
    const outcome = await dispatchTool("obsidian_search", { query: "bounded retries", offset: 99 }, settings);
    expect(outcome.isError).toBeUndefined();
    expect(outcome.text).toContain("beyond the last result");
    expect(outcome.text).not.toContain("No notes matched");
    const structured = outcome.structuredContent as {
      index: { hint: string | null };
      hits: unknown[];
    };
    expect(structured.hits).toHaveLength(0);
    expect(structured.index.hint).toBeNull();
  });

  it("filters by folder and tags", async () => {
    const { settings } = indexed();
    const byFolder = await dispatchTool(
      "obsidian_search",
      { query: "queue", folder: "Projects/orion/Research" },
      settings,
    );
    const folderHits = (byFolder.structuredContent as { hits: Array<{ path: string }> }).hits;
    expect(folderHits.every((hit) => hit.path.startsWith("Projects/orion/Research"))).toBe(true);

    const byTags = await dispatchTool("obsidian_search", { query: "queue", tags: "plan" }, settings);
    const tagHits = (byTags.structuredContent as { hits: Array<{ path: string }> }).hits;
    expect(tagHits.every((hit) => hit.path === "Projects/orion/Plan.md")).toBe(true);
  });

  it("reads a whole note and a single heading subtree", async () => {
    const { settings } = indexed();
    const whole = await dispatchTool("obsidian_read", { path: "Projects/orion/Plan.md" }, settings);
    expect(whole.text).toContain("bounded retries");

    const section = await dispatchTool(
      "obsidian_read",
      { path: "Projects/orion/Plan.md", heading: "Milestones" },
      settings,
    );
    expect(section.text).toContain("Ship the queue in Q3");
    expect(section.text).not.toContain("Loose thoughts");

    const missing = await dispatchTool("obsidian_read", { path: "Nope.md" }, settings);
    expect(missing.isError).toBe(true);
  });

  it("returns the body in structuredContent, which some MCP clients render exclusively", async () => {
    const { settings } = indexed();
    const whole = await dispatchTool("obsidian_read", { path: "Projects/orion/Plan.md" }, settings);
    const structured = whole.structuredContent as { content: string; path: string; truncated: boolean };
    expect(structured.content).toContain("Ship the queue in Q3");
    expect(structured.content).toBe(whole.text);
    expect(structured.truncated).toBe(false);
  });

  it("ranks a small exact match above a long headingless file", async () => {
    // One converted export, no headings: its many chunks used to fuse into a
    // single entry and outrank the note that matches every query word.
    const noise = Array.from({ length: 400 }, (_, index) => `vnc viewer row ${index} alpha beta gamma delta`).join("\n");
    const created = workspace({
      "raw/export.md": noise,
      "Test obsidian-bridge/vnc.md": "# VNC\n\n## Выжимка\n\nvncpasswd Remmina KRDC gvncviewer.\n",
    });
    const settings = runtimeSettings(created.vault);
    const store = new BridgeStore(indexPathFor(created.vault), { stemming: false });
    scanVault({ root: created.vault, store, settings, force: true });
    store.close();

    const outcome = await dispatchTool("obsidian_search", { query: "vncpasswd Remmina KRDC gvncviewer" }, settings);
    const hits = (outcome.structuredContent as { hits: Array<{ path: string }> }).hits;
    expect(hits[0].path).toBe("Test obsidian-bridge/vnc.md");
    expect(hits.filter((hit) => hit.path === "raw/export.md").length).toBeLessThanOrEqual(1);
  });

  it("edits an existing note in a folder without a writable role", async () => {
    const { workspace: created, settings } = indexed();
    const outcome = await dispatchTool(
      "obsidian_edit",
      {
        path: "Projects/orion/Plan.md",
        old_text: "Ship the queue in Q3 with bounded retries.",
        new_text: "Ship the queue in Q4 with bounded retries.",
      },
      settings,
    );
    expect(outcome.isError).toBeUndefined();
    expect(outcome.structuredContent).toMatchObject({ path: "Projects/orion/Plan.md", role: "workspace" });
    expect(fs.readFileSync(path.join(created.vault, "Projects/orion/Plan.md"), "utf-8")).toContain(
      "Ship the queue in Q4",
    );
    // Append-only writers still cannot reach that path.
    const append = await dispatchTool("obsidian_write_document", { name: "Plan", body: "x" }, settings);
    expect(
      fs.readFileSync(path.join(created.vault, "Documentation/Plan.md"), "utf-8"),
    ).toContain("x");
    expect(append.isError).toBeUndefined();
  });

  it("refuses to edit when writes are switched off", async () => {
    const { workspace: created } = indexed();
    const settings = runtimeSettings(created.vault, { readOnly: true });
    const outcome = await dispatchTool(
      "obsidian_edit",
      { path: "Projects/orion/Plan.md", old_text: "Q3", new_text: "Q4" },
      settings,
    );
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toMatch(/readOnly/);
    expect(fs.readFileSync(path.join(created.vault, "Projects/orion/Plan.md"), "utf-8")).toContain("Q3");
  });

  it("refuses an edit above the vault", async () => {
    const { settings } = indexed();
    const outcome = await dispatchTool(
      "obsidian_edit",
      { path: "../../etc/hostname", old_text: "root", new_text: "nobody" },
      settings,
    );
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toMatch(/outside the configured directory/);
  });

  it("refuses a path outside the vault", async () => {
    const { settings } = indexed();
    const escape = await dispatchTool("obsidian_read", { path: "../../etc/passwd" }, settings);
    expect(escape.isError).toBe(true);
    expect(escape.text).toContain("outside the vault");
  });

  it("outlines a note with links and backlinks", async () => {
    const { settings } = indexed();
    const outcome = await dispatchTool("obsidian_outline", { path: "Projects/orion/Plan.md" }, settings);
    const outline = outcome.structuredContent as {
      headings: Array<{ text: string }>;
      tags: string[];
      links: Array<{ target_path: string | null }>;
      backlinks: string[];
    };
    expect(outline.headings.map((heading) => heading.text)).toEqual(["Orion plan", "Milestones"]);
    expect(outline.tags).toEqual(expect.arrayContaining(["plan", "orion"]));
    expect(outline.links[0].target_path).toBe("Projects/orion/Research/queue.md");
  });

  it("lists notes and reports status", async () => {
    const { settings } = indexed();
    const listed = await dispatchTool("obsidian_list", { folder: "Projects" }, settings);
    expect((listed.structuredContent as { count: number }).count).toBe(2);

    const status = await dispatchTool("obsidian_status", {}, settings);
    const snapshot = status.structuredContent as { notes: number; readOnly: boolean; isObsidianVault: boolean };
    expect(snapshot.notes).toBe(3);
    expect(snapshot.readOnly).toBe(false);
    expect(snapshot.isObsidianVault).toBe(true);
  });

  it("reindexes through the tool", async () => {
    const { workspace: created, settings } = indexed();
    created.write("Later.md", "# Later\n\nAdded after the first scan.\n");
    const outcome = await dispatchTool("obsidian_index", {}, settings);
    expect(outcome.isError).toBeUndefined();
    expect((outcome.structuredContent as { notes: number }).notes).toBe(4);
  });

  it("explains how to configure a missing vault instead of failing obscurely", async () => {
    const outcome = await dispatchTool("obsidian_search", { query: "x" }, runtimeSettings(""));
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("Settings → Plugins → Obsidian Bridge");
  });
});
