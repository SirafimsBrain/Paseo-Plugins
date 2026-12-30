---
name: obsidian-canvas
description: Draw on an Obsidian canvas through the obsidian-bridge tools — create a board, add text/file/link/group nodes, connect them with labeled edges, lay it out, and turn Markdown outlines into canvases or back. Use when the user asks for a canvas, diagram, mind map, whiteboard, flow or board in their Obsidian vault.
---

<!-- installed-by: obsidian-bridge -->

# Obsidian Canvas Skill

The deliverable is a `.canvas` board that answers the user's request. Read the request, draw the board
with the `canvas_*` tools, and report the file and its size in nodes and edges.

## Do the task, not a tour of the plugin

- **Content comes from the prompt** (and from the note or text the user points at), not from this plugin.
- **Do not inspect the plugin** — its source, README, `__doc.md`, settings or MCP configuration — to
  "understand" Canvas, and do not explain how the bridge works unless the user asks. The tool
  descriptions below the agent already carry the contract.
- **Do not survey the vault first.** If the user named a path, use it; call `canvas_read` only when that
  file already exists. `canvas_list` is for "which board do you mean?" when no path was given — not an
  opening move, and never a reason to browse unrelated boards.
- **Do not ask what the request already implies.** Pick the layout, colours and wording that fit, build
  it, and say what you chose. Ask only when the subject of the board or the target file is genuinely
  missing.
- **One request, one board** unless the user asks for more. Finish it in this turn: an empty
  `canvas_create` is not a result.

A canvas is a **JSON Canvas 1.0** file: one JSON object with `nodes` and `edges`. Obsidian draws the file
directly; nothing has to be open in Obsidian for the tools to work, and the user sees the board the next
time they open it. `obsidian_search` finds a board by the text on its cards and labels; such a hit
points at the `.canvas` file, which you then open with `canvas_read`.

The canvas tools draw; they are not memory (`memory-flash`) and not planning (`plan_*`). Use them when the
user asks for a picture — a diagram, mind map, flow, comparison board, architecture sketch or roadmap.

## The calls you need

| Call | What it does |
| --- | --- |
| `canvas_create` | creates the `.canvas`; refuses an existing file unless `overwrite: true` |
| `canvas_add_node` | adds one card; returns its `id` and where it landed |
| `canvas_add_edge` | connects two ids (`from` → `to`), optional `label` |
| `canvas_read` | nodes, edges and a text summary — read before editing |
| `canvas_layout` | repositions everything: `grid`, `roadmap` or `hub` |

The rest: `canvas_list` (find a board the user did not name), `canvas_update_node` (fix a card's text,
colour, position or size, and retarget a file/link card with `file`/`subpath`/`url`), `canvas_update_edge`
(change an edge's label, colour, sides or ends in place), `canvas_remove` (delete ids; attached edges go with a
node), and `canvas_from_markdown` / `canvas_to_markdown` (outline ⇄ board).

## Workflow

1. **Take the path from the request.** If the user gave a name, use it; otherwise choose a descriptive
   one and say where it went. Paths are vault-relative; without a folder the board lands at the vault
   root. Read the file first only when it already exists — `canvas_read` is how you get node ids.
2. **Create, then grow.** `canvas_create` with the path, then `canvas_add_node` per card. One node per
   call keeps ids and positions honest and reports each result; do not rewrite the JSON by hand.
3. **Connect by id.** `canvas_add_edge` takes the ids `canvas_add_node` returned. Use `label` for the
   relationship ("blocks", "depends on", "next"); the label is what makes a board readable. Change it later
   with `canvas_update_edge` instead of removing and re-adding the line — an edit keeps the edge id.
4. **Place deliberately, or not at all.** Omit `x`/`y` and the node is placed beside the existing ones —
   the right default. Pass coordinates when the shape matters (a row of phases, a grid of options).
   `canvas_layout` restyles the whole board at the end.
5. **Groups frame, they do not contain.** A `group` is a labelled rectangle at its coordinates; cards
   inside it are simply placed on top. Add the group first, size it generously, then place its cards
   inside the rectangle.
6. **Report the result.** Name the `.canvas` you wrote and how many nodes and edges it has.

## Node types

- `text` — Markdown body (`text`). The workhorse: a title card, a step, a comparison cell.
- `file` — a card that opens a vault note or attachment (`file`, optional `subpath: "#heading"`). Point
  at real notes instead of copying their text onto the board. Retarget it with `canvas_update_node`
  (`file`/`subpath`); recreating the card would lose its edges.
- `link` — a card that opens a URL (`url`). Retarget it with `canvas_update_node` (`url`) for the same reason.
- `group` — a labelled frame (`label`), optionally with a background image (`background`) and its
  rendering (`background_style`: `cover`, `ratio` or `repeat`). A group is a rectangle, not a
  container: it frames cards, it does not own them.

Sizes default to Obsidian's own (text 250×60, file/link 400×400, group 600×400). Colours are the preset
numbers `"1"` red … `"6"` purple, or a `#rrggbb` value; use at most one or two per board.

## Size and spacing

- Coordinates may be negative; `x` grows right, `y` grows down, and `(x, y)` is the top-left corner.
- Keep 50–100 px between cards and 20–50 px padding inside a group, so the board stays readable.
- Choose card sizes by content: a short text card 200–300×80–150, a medium one 300–450×150–300, a
  long one 400–600×300–500; a file or link card 300–500×200–400.
- Text in Chinese, Japanese or Korean is wider: make those cards about 1.5× wider to avoid cramped
  lines.
- Node array order is z-order: the first node is at the bottom, the last on top. A group placed
  before its cards sits under them.
- Text and file values are JSON strings: the tools serialize them, so never hand-edit the JSON.
  A line break inside a card is a real newline in `text`, not the two characters `\n`.

## Layouts

`canvas_layout` only moves nodes; ids, text, colours, edges and z-order stay as they are.

- `grid` — rows as wide as the widest card; the honest default for a set of options.
- `roadmap` — one left-to-right row in edge order; use for a sequence, flow or timeline.
- `hub` — the first node in the centre, the rest on a ring; use for "one idea, many aspects".

## Markdown both ways

`canvas_from_markdown` turns headings and list items into cards, each item connected to its parent, so an
existing outline or note section becomes a board in one call (`source` names a vault note, `markdown`
takes the text directly). `canvas_to_markdown` returns the board as a bullet outline — use it to
summarise a canvas in a message or append the structure to a note with `obsidian_write_document`.

## Paths and refusals

- Paths are relative to the configured Obsidian directory. A name is either extensionless (`.canvas` is
  added) or already ends in `.canvas`; a note path such as `Notes/Plan.md` is refused, not turned into
  `Plan.md.canvas`.
- Absolute paths (`/tmp/board`, `C:\boards\map`, `~/boards/map`) are refused: pass a vault-relative path.
- `..`, dot files and directories, `__history` and `_archive` are refused. Nothing outside the configured
  directory is reachable.
- `readOnly` blocks every canvas write with the same message as the document tools; `maxWriteChars`
  applies to the serialized file.
- An unknown node or edge id is refused before anything is written (`canvas_update_edge` included) — the file is unchanged, so read the
  board again instead of retrying with another id. A refusal is the answer; do not look for another write
  path.
- A malformed canvas is reported with the index of the offending node or edge; fix that entry, not the
  whole file.
- Every write is atomic and preserves fields this plugin does not know, so a canvas edited by a newer
  Obsidian is not flattened by an edit here.
