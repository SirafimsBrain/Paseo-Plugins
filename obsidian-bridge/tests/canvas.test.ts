import * as fs from "node:fs";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { canvasFromMarkdown, canvasToMarkdown, layoutCanvas, normalizeCanvasPath, parseCanvasText, validateCanvas } from "../server/canvas/model";
import { dispatchTool } from "../server/mcp-tools";
import { makeWorkspace, runtimeSettings, type TestWorkspace } from "./fixtures";

/**
 * JSON Canvas support (0.27.25): the format, the boundary and the tool surface.
 *
 * The tools are native — no package is installed for them — so these cases are
 * the specification: what a canvas document must look like, which paths are
 * refused, and what one edit does to the rest of the file.
 */

const workspaces: TestWorkspace[] = [];

afterEach(() => {
  while (workspaces.length > 0) workspaces.pop()?.cleanup();
});

function workspace(extra: Record<string, string> = {}): TestWorkspace {
  const created = makeWorkspace(extra);
  workspaces.push(created);
  return created;
}

function readFile(created: TestWorkspace, relPath: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(path.join(created.vault, relPath), "utf-8")) as Record<string, unknown>;
}

describe("canvas format", () => {
  it("validates the JSON Canvas 1.0 shape and names the offending node", () => {
    const good = validateCanvas({
      nodes: [{ id: "a", type: "text", text: "hello", x: 0, y: 0, width: 250, height: 60 }],
      edges: [],
    });
    expect("canvas" in good).toBe(true);

    const badType = validateCanvas({ nodes: [{ id: "a", type: "sticky", x: 0, y: 0, width: 1, height: 1 }] });
    expect("error" in badType && badType.error).toContain("node 0");
    expect("error" in badType && badType.error).toContain("text, file, link, group");

    const dangling = validateCanvas({
      nodes: [{ id: "a", type: "text", text: "x", x: 0, y: 0, width: 10, height: 10 }],
      edges: [{ id: "e", fromNode: "a", toNode: "missing" }],
    });
    expect("error" in dangling && dangling.error).toContain("'missing'");
  });

  it("reports invalid JSON instead of throwing", () => {
    const parsed = parseCanvasText("{not json");
    expect("error" in parsed && parsed.error).toContain("not valid JSON");
  });

  it("normalizes the path, appending the extension and refusing escapes", () => {
    expect(normalizeCanvasPath("Projects/Map")).toEqual({ path: "Projects/Map.canvas" });
    expect(normalizeCanvasPath("./Map.canvas")).toEqual({ path: "Map.canvas" });
    expect("error" in normalizeCanvasPath("../outside")).toBe(true);
    expect("error" in normalizeCanvasPath(".obsidian/workspace")).toBe(true);
    expect("error" in normalizeCanvasPath("Projects/_archive/old")).toBe(true);
    expect("error" in normalizeCanvasPath("   ")).toBe(true);
  });

  it("refuses a foreign extension instead of appending .canvas to it (0.29.27)", () => {
    const note = normalizeCanvasPath("Notes/Plan.md");
    expect("error" in note && note.error).toContain("ends in '.canvas'");
    // The old message invented `Plan.md.canvas`, a file that never exists.
    expect("error" in note && note.error).not.toContain(".md.canvas");
    expect("error" in note && note.error).toContain("'Notes/Plan.canvas'");

    // A dot inside a name is not an extension (no digits/letters run to the end).
    expect(normalizeCanvasPath("Boards/Roadmap v1.2 final")).toEqual({ path: "Boards/Roadmap v1.2 final.canvas" });
    expect(normalizeCanvasPath("Boards/2026.plan.canvas")).toEqual({ path: "Boards/2026.plan.canvas" });
  });

  it("refuses absolute paths instead of rewriting them into the vault (0.29.27)", () => {
    for (const absolute of ["/tmp/board", "C:\\boards\\map", "C:/boards/map", "~/boards/map", "~", "\\\\server\\share\\board"]) {
      const outcome = normalizeCanvasPath(absolute);
      expect("error" in outcome && outcome.error).toContain("absolute path");
    }
  });

  it("keeps fields it does not know when it rewrites the file", () => {
    const parsed = validateCanvas({
      nodes: [{ id: "a", type: "text", text: "x", x: 0, y: 0, width: 10, height: 10, futureField: 42 }],
      edges: [],
      futureTopLevel: true,
    });
    expect("canvas" in parsed).toBe(true);
    if ("error" in parsed) return;
    expect((parsed.canvas.nodes[0] as Record<string, unknown>).futureField).toBe(42);
    expect(parsed.canvas.extra.futureTopLevel).toBe(true);
  });

  it("orders a roadmap by the edge graph and a hub around the first node", () => {
    const canvas = validateCanvas({
      nodes: [
        { id: "c", type: "text", text: "c", x: 9, y: 9, width: 100, height: 50 },
        { id: "a", type: "text", text: "a", x: 9, y: 9, width: 100, height: 50 },
        { id: "b", type: "text", text: "b", x: 9, y: 9, width: 100, height: 50 },
      ],
      edges: [{ id: "e1", fromNode: "a", toNode: "b" }],
    });
    if ("error" in canvas) throw new Error(canvas.error);
    layoutCanvas(canvas.canvas, "roadmap", 40);
    const byId = new Map(canvas.canvas.nodes.map((node) => [node.id, node]));
    // Sources first in file order (`c`, then `a`), each dependent after its source.
    expect(byId.get("c")?.x).toBe(0);
    expect(byId.get("a")?.x).toBe(140);
    expect(byId.get("b")?.x).toBe(280);
    expect(byId.get("a")?.y).toBe(0);

    layoutCanvas(canvas.canvas, "hub", 60);
    expect(byId.get("c")?.x).toBe(0);
    expect(byId.get("c")?.y).toBe(0);
  });

  it("converts a Markdown outline both ways", () => {
    const built = canvasFromMarkdown("# Plan\n\n- one\n  - two\n\n## Next\n");
    expect(built.canvas.nodes).toHaveLength(4);
    // Plan → one → two, and Plan → Next (`## Next` is shallower than the list item).
    expect(built.canvas.edges).toHaveLength(3);
    const outline = canvasToMarkdown(built.canvas);
    expect(outline).toContain("- Plan");
    expect(outline).toContain("  - one");
    expect(outline).toContain("    - two");
    expect(outline).toContain("  - Next");
  });
});

describe("canvas tools", () => {
  it("creates, grows, connects, reads and removes a board", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);

    const createdCanvas = await dispatchTool("canvas_create", { path: "Projects/Map" }, settings);
    expect(createdCanvas.isError).toBeUndefined();
    expect(createdCanvas.structuredContent).toMatchObject({ path: "Projects/Map.canvas", nodes: 0, edges: 0 });

    const first = await dispatchTool(
      "canvas_add_node",
      { path: "Projects/Map.canvas", text: "# Start", x: 0, y: 0 },
      settings,
    );
    const firstNode = (first.structuredContent as { node: { id: string; width: number; height: number } }).node;
    expect(firstNode.width).toBe(250);

    const second = await dispatchTool(
      "canvas_add_node",
      { path: "Projects/Map.canvas", text: "Next step", type: "text" },
      settings,
    );
    const secondNode = (second.structuredContent as { node: { id: string; x: number; y: number; width: number } }).node;
    // Automatic placement: beside the first card, never on top of it.
    expect(secondNode.x).toBeGreaterThanOrEqual(firstNode.width);

    const edge = await dispatchTool(
      "canvas_add_edge",
      { path: "Projects/Map.canvas", from: firstNode.id, to: secondNode.id, label: "then" },
      settings,
    );
    expect(edge.isError).toBeUndefined();

    const duplicate = await dispatchTool(
      "canvas_add_edge",
      { path: "Projects/Map.canvas", from: firstNode.id, to: secondNode.id, label: "then" },
      settings,
    );
    expect(duplicate.structuredContent).toMatchObject({ duplicate: true, created: false });

    const read = await dispatchTool("canvas_read", { path: "Projects/Map.canvas" }, settings);
    expect(read.structuredContent).toMatchObject({ node_count: 2, edge_count: 1 });
    expect(read.text).toContain(firstNode.id);

    const updated = await dispatchTool(
      "canvas_update_node",
      { path: "Projects/Map.canvas", id: secondNode.id, text: "Next step (revised)", color: "3" },
      settings,
    );
    expect(updated.structuredContent).toMatchObject({ node: { text: "Next step (revised)", color: "3" } });

    const removed = await dispatchTool(
      "canvas_remove",
      { path: "Projects/Map.canvas", nodes: [firstNode.id] },
      settings,
    );
    expect(removed.structuredContent).toMatchObject({ removed_nodes: [firstNode.id], nodes: 1, edges: 0 });
    expect(readFile(created, "Projects/Map.canvas")).toMatchObject({ edges: [] });
  });

  it("writes only the two JSON Canvas keys, not its own wrapper", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);
    await dispatchTool("canvas_create", { path: "Boards/Clean" }, settings);
    const first = await dispatchTool("canvas_add_node", { path: "Boards/Clean.canvas", text: "a" }, settings);
    const second = await dispatchTool("canvas_add_node", { path: "Boards/Clean.canvas", text: "b" }, settings);
    const a = (first.structuredContent as { node: { id: string } }).node.id;
    const b = (second.structuredContent as { node: { id: string } }).node.id;
    await dispatchTool("canvas_add_edge", { path: "Boards/Clean.canvas", from: a, to: b }, settings);
    await dispatchTool("canvas_update_node", { path: "Boards/Clean.canvas", id: b, text: "b2" }, settings);

    const stored = readFile(created, "Boards/Clean.canvas");
    expect(Object.keys(stored).sort()).toEqual(["edges", "nodes"]);
  });

  it("lists canvases and exports one as Markdown", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);
    await dispatchTool("canvas_create", { path: "Boards/Plan" }, settings);
    const list = await dispatchTool("canvas_list", {}, settings);
    expect(list.text).toContain("Boards/Plan.canvas");

    const fromMarkdown = await dispatchTool(
      "canvas_from_markdown",
      { path: "Boards/Outline", markdown: "# Root\n\n- child\n" },
      settings,
    );
    expect(fromMarkdown.structuredContent).toMatchObject({ nodes: 2, edges: 1 });

    const exported = await dispatchTool("canvas_to_markdown", { path: "Boards/Outline.canvas" }, settings);
    expect(exported.text).toContain("- Root");
    expect(exported.text).toContain("  - child");
  });

  it("edits an edge in place and keeps its id (0.30.27)", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);
    await dispatchTool("canvas_create", { path: "Boards/EdgeEdit" }, settings);
    const first = await dispatchTool("canvas_add_node", { path: "Boards/EdgeEdit.canvas", text: "a" }, settings);
    const second = await dispatchTool("canvas_add_node", { path: "Boards/EdgeEdit.canvas", text: "b" }, settings);
    const a = (first.structuredContent as { node: { id: string } }).node.id;
    const b = (second.structuredContent as { node: { id: string } }).node.id;
    const added = await dispatchTool(
      "canvas_add_edge",
      { path: "Boards/EdgeEdit.canvas", from: a, to: b, label: "blocks", color: "3", to_end: "arrow" },
      settings,
    );
    const edgeId = (added.structuredContent as { edge: { id: string } }).edge.id;

    const updated = await dispatchTool(
      "canvas_update_edge",
      { path: "Boards/EdgeEdit.canvas", id: edgeId, label: "depends on", color: "", from_side: "right", to_side: "left", to_end: "none" },
      settings,
    );
    expect(updated.isError).toBeUndefined();
    const edge = (updated.structuredContent as { edge: Record<string, unknown> }).edge;
    expect(edge).toMatchObject({ id: edgeId, fromNode: a, toNode: b, label: "depends on", fromSide: "right", toSide: "left", toEnd: "none" });
    expect(edge.color).toBeUndefined();
    expect(edge.fromEnd).toBeUndefined();

    const cleared = await dispatchTool("canvas_update_edge", { path: "Boards/EdgeEdit.canvas", id: edgeId, label: "" }, settings);
    expect((cleared.structuredContent as { edge: Record<string, unknown> }).edge.label).toBeUndefined();
    const stored = (readFile(created, "Boards/EdgeEdit.canvas") as { edges: Array<Record<string, unknown>> }).edges;
    expect(stored).toHaveLength(1);
    expect(stored[0].id).toBe(edgeId);

    expect((await dispatchTool("canvas_update_edge", { path: "Boards/EdgeEdit.canvas", id: "deadbeefdeadbeef", label: "x" }, settings)).text).toContain("not an edge");
    expect((await dispatchTool("canvas_update_edge", { path: "Boards/EdgeEdit.canvas", id: edgeId }, settings)).text).toContain("nothing to update");

    const before = fs.readFileSync(path.join(created.vault, "Boards/EdgeEdit.canvas"), "utf-8");
    const invalid = await dispatchTool("canvas_update_edge", { path: "Boards/EdgeEdit.canvas", id: edgeId, from_side: "diagonal" }, settings);
    expect(invalid.isError).toBe(true);
    expect(fs.readFileSync(path.join(created.vault, "Boards/EdgeEdit.canvas"), "utf-8")).toBe(before);
  });

  it("retargets file and link nodes without losing their edges (0.30.27)", async () => {
    const created = workspace({ "Notes/A.md": "# A\n", "Notes/B.md": "# B\n" });
    const settings = runtimeSettings(created.vault);
    await dispatchTool("canvas_create", { path: "Boards/Retarget" }, settings);
    const text = await dispatchTool("canvas_add_node", { path: "Boards/Retarget.canvas", text: "references" }, settings);
    const file = await dispatchTool(
      "canvas_add_node",
      { path: "Boards/Retarget.canvas", type: "file", file: "Notes/A.md", subpath: "#Intro" },
      settings,
    );
    const link = await dispatchTool(
      "canvas_add_node",
      { path: "Boards/Retarget.canvas", type: "link", url: "https://a.example" },
      settings,
    );
    const textId = (text.structuredContent as { node: { id: string } }).node.id;
    const fileId = (file.structuredContent as { node: { id: string } }).node.id;
    const linkId = (link.structuredContent as { node: { id: string } }).node.id;
    const toFile = await dispatchTool("canvas_add_edge", { path: "Boards/Retarget.canvas", from: textId, to: fileId, label: "reads" }, settings);
    const toLink = await dispatchTool("canvas_add_edge", { path: "Boards/Retarget.canvas", from: textId, to: linkId, label: "opens" }, settings);
    const fileEdge = (toFile.structuredContent as { edge: { id: string } }).edge.id;
    const linkEdge = (toLink.structuredContent as { edge: { id: string } }).edge.id;

    const movedFile = await dispatchTool(
      "canvas_update_node",
      { path: "Boards/Retarget.canvas", id: fileId, file: "Notes/B.md", subpath: "" },
      settings,
    );
    expect(movedFile.isError).toBeUndefined();
    expect(movedFile.structuredContent).toMatchObject({ node: { id: fileId, type: "file", file: "Notes/B.md" } });
    expect((movedFile.structuredContent as { node: Record<string, unknown> }).node.subpath).toBeUndefined();

    const anchor = await dispatchTool("canvas_update_node", { path: "Boards/Retarget.canvas", id: fileId, subpath: "#Details" }, settings);
    expect(anchor.structuredContent).toMatchObject({ node: { subpath: "#Details" } });

    const movedLink = await dispatchTool(
      "canvas_update_node",
      { path: "Boards/Retarget.canvas", id: linkId, url: "https://b.example/docs" },
      settings,
    );
    expect(movedLink.isError).toBeUndefined();
    expect(movedLink.structuredContent).toMatchObject({ node: { id: linkId, type: "link", url: "https://b.example/docs" } });

    // The ids and both edges survive the retarget.
    const read = await dispatchTool("canvas_read", { path: "Boards/Retarget.canvas" }, settings);
    expect(read.structuredContent).toMatchObject({ node_count: 3, edge_count: 2 });
    const edges = (read.structuredContent as { edges: Array<{ id: string; fromNode: string; toNode: string }> }).edges;
    expect(edges.map((entry) => entry.id).sort()).toEqual([fileEdge, linkEdge].sort());
    expect(edges.every((entry) => entry.fromNode === textId)).toBe(true);

    const updateFile = (extra: Record<string, unknown>) =>
      dispatchTool("canvas_update_node", { path: "Boards/Retarget.canvas", id: fileId, ...extra }, settings);
    expect((await updateFile({ file: "" })).text).toContain("file cannot be empty");
    expect((await updateFile({ subpath: "Details" })).text).toContain("must start with '#'");
    expect((await dispatchTool("canvas_update_node", { path: "Boards/Retarget.canvas", id: fileId, url: "https://x.example" }, settings)).text).toContain("url belongs to a link node");
    expect((await dispatchTool("canvas_update_node", { path: "Boards/Retarget.canvas", id: linkId, file: "Notes/A.md" }, settings)).text).toContain("belong to a file node");
    expect((await dispatchTool("canvas_update_node", { path: "Boards/Retarget.canvas", id: textId, file: "Notes/A.md" }, settings)).text).toContain("belong to a file node");
    expect((await dispatchTool("canvas_update_node", { path: "Boards/Retarget.canvas", id: linkId, url: "" }, settings)).text).toContain("url cannot be empty");
  });

  it("refuses unknown edge ids and leaves the file untouched (0.29.27)", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);
    await dispatchTool("canvas_create", { path: "Boards/Edges" }, settings);
    const first = await dispatchTool("canvas_add_node", { path: "Boards/Edges.canvas", text: "a" }, settings);
    const second = await dispatchTool("canvas_add_node", { path: "Boards/Edges.canvas", text: "b" }, settings);
    const a = (first.structuredContent as { node: { id: string } }).node.id;
    const b = (second.structuredContent as { node: { id: string } }).node.id;
    const edge = await dispatchTool("canvas_add_edge", { path: "Boards/Edges.canvas", from: a, to: b }, settings);
    const edgeId = (edge.structuredContent as { edge: { id: string } }).edge.id;
    const file = path.join(created.vault, "Boards/Edges.canvas");
    const before = fs.readFileSync(file, "utf-8");

    const ghost = await dispatchTool("canvas_remove", { path: "Boards/Edges.canvas", edges: ["deadbeefdeadbeef"] }, settings);
    expect(ghost.isError).toBe(true);
    expect(ghost.text).toContain("deadbeefdeadbeef");
    expect(ghost.text).toContain("not edges");
    expect(ghost.structuredContent).toMatchObject({ error: expect.stringContaining("deadbeefdeadbeef") });
    expect(fs.readFileSync(file, "utf-8")).toBe(before);

    // One unknown id refuses the whole call: the known node and edge stay.
    const mixed = await dispatchTool(
      "canvas_remove",
      { path: "Boards/Edges.canvas", nodes: [a], edges: [edgeId, "feedfacefeedface"] },
      settings,
    );
    expect(mixed.isError).toBe(true);
    expect(mixed.text).toContain("feedfacefeedface");
    expect(fs.readFileSync(file, "utf-8")).toBe(before);

    const removed = await dispatchTool("canvas_remove", { path: "Boards/Edges.canvas", edges: [edgeId] }, settings);
    expect(removed.isError).toBeUndefined();
    expect(removed.structuredContent).toMatchObject({ removed_edges: [edgeId], nodes: 2, edges: 0 });
    expect((readFile(created, "Boards/Edges.canvas") as { edges: unknown[] }).edges).toEqual([]);
  });

  it("reports a note path as not a canvas, without inventing a .canvas name (0.29.27)", async () => {
    const created = workspace({ "Notes/Plan.md": "# Plan\n" });
    const outcome = await dispatchTool("canvas_read", { path: "Notes/Plan.md" }, runtimeSettings(created.vault));
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("ends in '.canvas'");
    expect(outcome.text).not.toContain(".md.canvas");
  });

  it("refuses an absolute canvas path and creates nothing inside the vault (0.29.27)", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);
    const absolute = `/tmp/ob-canvas-absolute-${process.pid}`;
    const outcome = await dispatchTool("canvas_create", { path: absolute }, settings);
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("absolute path");
    expect(fs.existsSync(path.join(created.vault, "tmp"))).toBe(false);
    expect(fs.existsSync(`${absolute}.canvas`)).toBe(false);

    const fromMarkdown = await dispatchTool(
      "canvas_from_markdown",
      { path: "/tmp/ob-canvas-outline", markdown: "# Root\n" },
      settings,
    );
    expect(fromMarkdown.isError).toBe(true);
    expect(fromMarkdown.text).toContain("absolute path");
  });

  it("refuses to overwrite, to leave the vault, or to write when readOnly is on", async () => {
    const created = workspace();
    const settings = runtimeSettings(created.vault);
    await dispatchTool("canvas_create", { path: "Map" }, settings);

    const again = await dispatchTool("canvas_create", { path: "Map" }, settings);
    expect(again.isError).toBe(true);
    expect(again.text).toContain("already exists");

    const outside = await dispatchTool("canvas_read", { path: "../secrets.canvas" }, settings);
    expect(outside.isError).toBe(true);

    const dotPath = await dispatchTool("canvas_create", { path: ".obsidian/board" }, settings);
    expect(dotPath.isError).toBe(true);

    const readOnly = await dispatchTool(
      "canvas_add_node",
      { path: "Map.canvas", text: "nope" },
      runtimeSettings(created.vault, { readOnly: true }),
    );
    expect(readOnly.isError).toBe(true);
    expect(readOnly.text).toContain("readOnly");
  });

  it("reports a malformed canvas rather than rewriting it", async () => {
    const created = workspace({ "Broken.canvas": "{ \"nodes\": [ " });
    const outcome = await dispatchTool("canvas_read", { path: "Broken.canvas" }, runtimeSettings(created.vault));
    expect(outcome.isError).toBe(true);
    expect(outcome.text).toContain("not valid JSON");
  });

  it("keeps unknown per-node fields when a node is edited", async () => {
    const created = workspace({
      "Boards/Keep.canvas": JSON.stringify({
        nodes: [{ id: "n1", type: "text", text: "before", x: 0, y: 0, width: 200, height: 80, fromFuture: "yes" }],
        edges: [],
      }),
    });
    const settings = runtimeSettings(created.vault);
    const outcome = await dispatchTool("canvas_update_node", { path: "Boards/Keep.canvas", id: "n1", text: "after" }, settings);
    expect(outcome.isError).toBeUndefined();
    const stored = readFile(created, "Boards/Keep.canvas") as { nodes: Array<Record<string, unknown>> };
    expect(stored.nodes[0]).toMatchObject({ text: "after", fromFuture: "yes" });
  });
});
