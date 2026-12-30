import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parseNote } from "../server/parse";
import { indexPathFor } from "../server/paths";
import { scanVault } from "../server/scan";
import { BridgeStore } from "../server/store";
import { dispatchTool } from "../server/mcp-tools";
import { makeWorkspace, runtimeSettings, type TestWorkspace } from "./fixtures";

/**
 * 0.34.0: Obsidian Bases (`.base`) and canvases (`.canvas`) join the index, so
 * `obsidian_search` finds a Base by its views and formulas and a board by the
 * text on its cards. A Base is readable; a canvas is read with `canvas_read`.
 */

const workspaces: TestWorkspace[] = [];

function workspace(notes: Record<string, string>): TestWorkspace {
  const created = makeWorkspace(notes);
  workspaces.push(created);
  return created;
}

afterEach(() => {
  while (workspaces.length > 0) workspaces.pop()?.cleanup();
});

const BASE = [
  "filters:",
  "  and:",
  "    - 'status == \"active\"'",
  "formulas:",
  "  quarterly_score: 'price * 4'",
  "views:",
  "  - type: table",
  "    name: Revenue pipeline",
  "    order:",
  "      - file.name",
  "      - formula.quarterly_score",
].join("\n");

const CANVAS = JSON.stringify({
  nodes: [
    { id: "aaaaaaaaaaaaaaaa", type: "text", x: 0, y: 0, width: 250, height: 60, text: "# Migration roadmap\nMove the queue to SQLite" },
    { id: "bbbbbbbbbbbbbbbb", type: "group", x: -50, y: -50, width: 600, height: 400, label: "Phase one" },
    { id: "cccccccccccccccc", type: "file", x: 500, y: 0, width: 400, height: 400, file: "Projects/orion/Plan.md" },
  ],
  edges: [
    { id: "dddddddddddddddd", fromNode: "aaaaaaaaaaaaaaaa", toNode: "cccccccccccccccc", label: "blocks" },
  ],
});

function indexed(notes: Record<string, string>) {
  const created = workspace(notes);
  const settings = runtimeSettings(created.vault);
  const store = new BridgeStore(indexPathFor(created.vault), { stemming: false });
  const outcome = scanVault({ root: created.vault, store, settings, force: true });
  store.close();
  return { created, settings, outcome };
}

describe("Obsidian Bases", () => {
  it("parses a .base into searchable views, formulas and filters", () => {
    const parsed = parseNote(BASE, "Boards/Pipeline.base");
    expect(parsed.title).toBe("Pipeline");
    expect(parsed.body).toContain("quarterly_score");
    expect(parsed.chunks.some((chunk) => chunk.heading === "views › Revenue pipeline")).toBe(true);
    expect(parsed.chunks.some((chunk) => chunk.text.includes("price * 4"))).toBe(true);
    expect(parsed.chunks.some((chunk) => chunk.heading === "filters")).toBe(true);
  });

  it("falls back to one raw chunk when the YAML is broken", () => {
    const parsed = parseNote("filters: [unclosed", "Broken.base");
    expect(parsed.chunks.length).toBeGreaterThan(0);
    expect(parsed.chunks[0].text).toContain("filters:");
  });

  it("is indexed, found by search and readable with obsidian_read", async () => {
    const { settings, outcome } = indexed({
      "Projects/orion/Plan.md": "# Plan\n\nQueue work.\n",
      "Boards/Pipeline.base": BASE,
      "Boards/Roadmap.canvas": CANVAS,
    });
    expect(outcome.notes).toBe(3);

    const found = await dispatchTool("obsidian_search", { query: "Revenue pipeline quarterly" }, settings);
    const first = (found.structuredContent as { hits: Array<{ path: string; kind?: string }> }).hits[0];
    expect(first.path).toBe("Boards/Pipeline.base");
    expect(first.kind).toBe("base");

    const read = await dispatchTool("obsidian_read", { path: "Boards/Pipeline.base" }, settings);
    expect(read.isError).toBeUndefined();
    expect((read.structuredContent as { content: string }).content).toContain("quarterly_score");

    // A Base is read-only for the edit tool.
    const edited = await dispatchTool(
      "obsidian_edit",
      { path: "Boards/Pipeline.base", old_text: "price * 4", new_text: "price * 5" },
      settings,
    );
    expect(edited.isError).toBe(true);
    expect(fs.readFileSync(path.join(settings.vaultPath, "Boards/Pipeline.base"), "utf-8")).toContain("price * 4");
  });
});

describe("Obsidian Canvases in the index", () => {
  it("indexes node text, labels and edges and reports the canvas kind", async () => {
    const { settings } = indexed({
      "Projects/orion/Plan.md": "# Plan\n\nQueue work.\n",
      "Boards/Roadmap.canvas": CANVAS,
    });

    const found = await dispatchTool("obsidian_search", { query: "Migration roadmap SQLite" }, settings);
    const result = found.structuredContent as {
      hits: Array<{ path: string; heading: string; kind?: string }>;
    };
    expect(result.hits[0].path).toBe("Boards/Roadmap.canvas");
    expect(result.hits[0].kind).toBe("canvas");
    expect(result.hits[0].heading).toContain("Migration roadmap");
    expect(found.text).toContain("open with canvas_read");

    const parsed = parseNote(CANVAS, "Boards/Roadmap.canvas");
    expect(parsed.title).toBe("Roadmap");
    expect(parsed.chunks.some((chunk) => chunk.heading === "Phase one")).toBe(true);
    expect(parsed.chunks.some((chunk) => chunk.heading === "edges" && chunk.text.includes("blocks"))).toBe(true);
    expect(parsed.links.some((link) => link.rawTarget.length > 0)).toBe(false);
  });

  it("refuses obsidian_read on a canvas and points at canvas_read", async () => {
    const { settings } = indexed({ "Boards/Roadmap.canvas": CANVAS });
    const read = await dispatchTool("obsidian_read", { path: "Boards/Roadmap.canvas" }, settings);
    expect(read.isError).toBe(true);
    expect(read.text).toContain("canvas_read");
    const canvas = await dispatchTool("canvas_read", { path: "Boards/Roadmap.canvas" }, settings);
    expect(canvas.isError).toBeUndefined();
  });

  it("tolerates a malformed canvas without failing the scan", () => {
    const parsed = parseNote("{ not json", "Broken.canvas");
    expect(parsed.title).toBe("Broken");
    expect(parsed.chunks[0].text).toContain("not json");
  });
});
