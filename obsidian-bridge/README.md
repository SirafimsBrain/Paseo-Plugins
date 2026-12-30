# Obsidian Bridge

A bridge from [Paseo](https://paseo.sh/) to a local [Obsidian](https://obsidian.md/) vault: coding agents can look up
documents, plans, recommendations and research in the vault, cite the note they took an answer from, and write the
document they were asked for into the right folder.

**It is a reference library, not an agent's memory.** The tools are available to every agent so that an agent *can* answer
a request, but nothing here makes an agent consult the vault on its own, and nothing is read or written unless the prompt
asks for it. An agent's own working memory belongs to [`memory-flash`](../memory-flash/README.md); project planning is
handled by the `plan_*` tools in this plugin.

Technical description, design decisions and the roadmap: [__doc.md](./__doc.md). Research that led to this design:
[__research.md](./__research.md).

## What it does (0.24.22)

- **Bases and canvases in search, vault link format, and the Obsidian CLI (0.34.0).** `obsidian_search`
  now finds an Obsidian Base (`.base`) by its views, formulas and filters and a Canvas board (`.canvas`) by
  the text on its cards: hits carry `kind: "base"` or `kind: "canvas"`, a Base is read with
  `obsidian_read` (YAML, read-only), and a board is opened with `canvas_read`. `obsidian_directories`
  returns `vaultSettings` — the link format (wikilinks or Markdown links), new-link format, new-note
  folder, attachment folder and templates folder — read from three whitelisted groups of
  `.obsidian/app.json`, `templates.json` and `daily-notes.json`, so the skill no longer assumes wikilinks.
  When Obsidian is running with its command line interface, an append to an existing note goes through
  `obsidian append ... inline`, so the open editor stays in sync; plain text up to 4,000 characters only,
  and any other case writes to disk as before. The new setting **Append through the Obsidian CLI**
  (default on) turns this off. Details: [__compatibility.md](./__compatibility.md).
- **Obsidian 1.16.2 pass and refreshed skills (0.33.1).** Checked against the current Obsidian release
  (1.16.2, 2026-12-22): compatible, no code change. The 1.16 changes live in Obsidian's own Plugin API,
  which this bridge does not use, and the Local REST API route set did not change; tag renames arrive
  through the watcher and closing `---` with trailing spaces was already parsed. The two core skills now
  match the upstream `obsidian-skills` 1.2.4 text: block ids, PDF/audio embeds, foldable callouts with
  aliases, colored highlights, YAML quoting of wikilinks, footnotes; canvas groups with a background,
  sizing, spacing and CJK widths. Details: [__compatibility.md](./__compatibility.md).
- **One key away, and the quiet edges explained (0.32.0).** The knowledge base opens with `Mod+Shift+O` and reindexes with
  `Mod+Shift+R`; both are Paseo actions, so the keys can change in Settings → Shortcuts and both rows appear in the Command
  Center. The workspace panel takes a query from the caller, reuses one tab per workspace and titles that tab after the
  search. A new **Check filters** action counts the notes the include folders and exclude globs keep and drop — with a
  sample of the hidden paths — before a pattern is saved and a scan quietly drops a folder. A full inotify table (`ENOSPC`)
  now reads as a watch limit on the status line, with the `sysctl` that raises it and a note that indexing continues on the
  reconcile timer. `obsidian_edit` names its temp file with a random suffix and sweeps temp files an earlier crashed edit
  left beside the same note.
- **The server also installs without Paseo (0.23.18).** `obsidian-bridge-install.sh` builds the same bundle into
  `~/.agents/obsidian-bridge-mcp`, with its own settings file, index and `AGENT-SETUP.md`, for an agent runtime that has
  no Paseo daemon. The design, the measurements behind it and the rejected alternatives are in
  [__doc.md §19](./__doc.md); usage is [below](#standalone-mcp-server-no-paseo).
- **The agent is told when the vault matters (0.22.18).** Every session open that leaves the agent with the vault tools also
  appends one short instruction — search before answering from memory, cite the note path, write only when asked — for that
  session only (Paseo 0.17 `appendSystemPrompt`). The text is a setting, `{server}` expands to the prefix the tools carry,
  and an empty value switches it off.
- **A note as a Paseo file tab (0.22.18).** `.md`/`.markdown` files open in a read-only Markdown panel with their path and
  line range; the workspace tab keeps its query and preview across tab switches, a workspace-row badge shows a running
  index or an index error, and `/obsidian <query>` opens the knowledge base with the search already run.
- **Paseo 0.20.0 compatibility pass (0.31.28).** Reviewed against the 0.20.0 release and typechecked on SDK 0.20.2: no
  deprecated plugin API is used — the plugin registers screens, workspace and file panels, a sidebar header item, a
  composer item, an attachment source, a slash command and Command Center items, none of them a deprecated entry point
  — so nothing had to be replaced. The same pass fixed what a top-down review of the tool surface found: an
  `excludeGlobs` pattern that starts with a double star now matches at the vault root as well as deeper
  (`**/secrets.md` used to leave a root-level `secrets.md` indexed), an empty search box answers with a sentence
  instead of a schema error, a document title cannot inject frontmatter lines, a Dataview field named `__proto__` can no
  longer fail a note's parse, the file watcher applies the scanner's 4 MiB note limit, an event stream on another host
  is not followed (so the Local REST API key stays with the configured endpoint), and one failing MCP request answers
  with an error instead of taking the agent's server process down.
- **Paseo 0.17.1 compatibility pass (0.21.18).** Reviewed against the 0.17.1 release and typechecked on SDK 0.17.3: no
  deprecated plugin API is used (the plugin calls `addHook`, `addScreen`, `addSidebarHeaderItem`, `openScreen` and
  `SettingsSection`, not their deprecated predecessors), so nothing had to be replaced. The dev pin is
  `@getpaseo/plugin ^0.17.1`.
- **Indexes a directory from disk.** Notes, YAML frontmatter, tags, `[[wikilinks]]` and heading structure go into a local
  SQLite index with FTS5. Obsidian does not have to be running.
- **Hybrid search.** Full-text over heading chunks, fused (Reciprocal Rank Fusion) with title/alias matches, one-hop
  wikilink proximity and a local semantic signal, packed into a bounded answer with note paths, headings and the
  directory role.
- **Semantic search, in-process.** `@huggingface/transformers` runs a multilingual e5-small ONNX model inside Node — no
  Ollama, no Python, no Docker, no vector database. Vectors live in the same SQLite index and are built by a short-lived
  child process, so a full re-embedding does not pin gigabytes inside the daemon. Unchanged notes are never re-read
  into vectors, and an edited note only re-embeds the sections whose text changed.
- **Read tools.** `obsidian_search`, `obsidian_read` (whole note, one heading subtree or a character window),
  `obsidian_outline`, `obsidian_list`, `obsidian_links`, `obsidian_directories`, plus `obsidian_index`,
  `obsidian_diagnose` and `obsidian_status`. The workspace tab and the composer attachment picker use the same index.
- **Truncation has a next step (0.18.12).** When a tool cannot show everything it found, the result carries
  `[TRUNCATED]` and a `continuation` object. `obsidian_continue` re-runs exactly that call, so an agent never switches to
  file operations or guesses an offset. Search pages, note windows, note listings and integrity reports use it.
- **The plugin owns the planning hierarchy (0.19.12, corrected in 0.19.13 and 0.20.13).** It creates the planning
  directory (default `Projects`, used when the setting is empty) and a folder named after the current Paseo project —
  the root of its Git checkout, so a workspace opened in `repo/backend` shares the folder `repo`. All workspaces of that
  project share the tree; each plan file records the calling workspace by id in YAML (`workspace_id`). Scope is the
  project, never the workspace: a workspace whose project cannot be named is refused instead of being given a folder of
  its own. `plan_*` cannot reach another project, while `obsidian_*` may read its plans on an explicit task.
- **The planning folder can be checked and created from the settings screen (0.21.13).** Two actions next to
  "Planning directory" report whether `<directory>/<planning folder>` exists and create it with missing parents, so a
  typo is caught before the first `plan_*` call. Both are confined to the configured directory exactly like the tools;
  the per-project subfolder is still created by `plan_*` itself.
- **One writer at a time (0.21.17).** Every mutating `plan_*` call takes a write lock on its plan tree, the way
  SQLite allows one writer: a second agent waits up to ten seconds and is then told to repeat the call after reading the
  node again, instead of both read-modify-writing the same project. Lock directories live under the plugin's data
  directory, never in the vault, and a lock left by a crashed process is recovered by pid or age.
- **A restore puts text back, not lifecycle (0.21.17).** `plan_restore` keeps the live `status` and reports the
  snapshot's as `snapshot_status`; moving status stays `plan_set_status`. `plan_growth` names its new counters apart from
  the `previous` pair it replaced, and an identical `plan_link` repeat answers `action: "unchanged"` with
  `written: false` instead of an error.
- **The stable MCP copy follows the installed version (0.21.17).** After `paseo plugin update`, the next agent launch
  rewrites the stable bundle from the checkout, so agents stop starting the previous version while they wait for
  `paseo plugin reload`.
- **The plugin's boundary is enforced by the plugin (0.20.13).** The configured directory is the whole of what any tool
  may touch: paths above it, beside it and `.obsidian` are refused, and a symlink is resolved with `realpath` on both
  sides, so a symlinked note or role directory cannot step outside it. Reads and edits accept only the configured
  document extensions (`.md` by default) and never dot files, so a project checkout's `.env` or `.git/config` is not a
  note. `obsidian_edit` may change an existing note anywhere below the configured directory and nowhere above it; the
  refusal says exactly that, in words meant to end the attempt rather than invite a retry.
- **Append-only write tools.** `obsidian_write_document` (authored documents), `obsidian_write_scratch` (intermediate
  notes) and `obsidian_append_inbox` (add material to incoming sources). Every write names its note, appends a dated
  section, and never rewrites, moves or deletes anything.
- **An agent skill, shipped with the plugin.** `skills/obsidian-bridge/SKILL.md` teaches the read → cite workflow,
  where a write is allowed, the exact-fragment edit rule and the Obsidian Markdown vocabulary an agent actually needs.
  The settings screen lists every skills root that exists on this machine (`~/.agents/skills` first, then OpenCode,
  Cline, Kilo, Kimi, Qwen, Codex, Claude Code, Pi) and gives each row its own *Install / Update* and *Remove* buttons
  (0.29.25). Install writes the missing copies and leaves a current one alone, Update repairs a drifted copy, and Remove
  deletes the plugin's copies from that root only. A copy is called current only while it matches the `SKILL.md` in the
  installed checkout — the card prints that path — so a plugin update turns it outdated until *Update* is pressed;
  GitHub is never contacted. Nothing is installed automatically, so a removal is not undone by a later pass. The same screen shows the state of every agent config entry and skill row, so "is it installed correctly?"
  is a visible answer rather than a guess, and one *Remove agent integration* action deletes all of it again — config
  entries, skill directories and the saved MCP server of existing agents — recognising what an older name left behind by
  the launch path and the file marker. The official Obsidian skills (Obsidian Flavored Markdown, Bases, JSON Canvas, Obsidian CLI) are a separate,
  upstream project — [obsidianmd/obsidian-skills](https://github.com/obsidianmd/obsidian-skills); this plugin ships its own
  skill so the workflow can be reviewed and versioned together with the tools it describes.
- **Exact-fragment edit of any existing note below the configured directory.** `obsidian_edit` takes a path, an `old_text` that must occur exactly
  once and its `new_text`: the one tool that can change a note outside the inbox/out/raw roles (a note the user filed in a
  project folder, a moved document). The rest of the file — frontmatter, other sections, whitespace — is written back byte
  for byte; the file is replaced atomically and only when it did not change while being read; a symlink leading outside the
  directory is refused, and nothing is ever created.
- **Directory roles.** One directory is available to Paseo; inside it four roles tell an agent where to work. Nothing above
  the configured directory can be addressed at all.
- **Inert injection.** The MCP server is saved into a new agent on `agent.create.before` and re-contributed on
  `agent.open.before` — no probing, no scanning, no latency in the path that opens an agent. Providers without MCP support
  get the same operations as native agent tools.
- **OpenCode, Kilo, Cline and Pi config registration.** Paseo 0.15.x refuses custom MCP servers on an OpenCode agent
  that shares the local OpenCode service, and OpenCode does not surface attached tools, so the plugin also writes an
  `obsidian-bridge` entry into the agents' own `opencode.json`/`kilo.jsonc` MCP config; Cline never spawns a stdio
  server from the session payload, so its entry goes into `~/.cline/data/settings/cline_mcp_settings.json`; Pi reads
  user-level servers from `~/.pi/agent/mcp.json`. Each agent has its own row with *Register / Update* and *Remove*
  buttons (0.29.25), so registering one config does not write into another, and removing one leaves the others alone.
  Only an agent that is actually installed is written (0.29.26): a row whose config directory is missing is reported as
  `not detected`, its button is disabled, and the writer refuses rather than creating the directory. The entries survive
  the idle-runtime release and plugin updates; nothing writes them back after a removal.
- **Optional Obsidian enrichment.** With the Local REST API plugin, Obsidian's own fuzzy search joins retrieval, its
  metadata cache becomes the authoritative link source, vault events supplement the file watcher, and the panel can open
  a note in the app. Off or unavailable leaves everything else unchanged.
- **Composer attachment and workspace tab.** Attach a note to a prompt as a text snapshot from the composer's attachment
  picker, and search/preview the vault in a workspace tab beside agents and terminals.
- **Stable MCP path (0.9.11).** Every start publishes one copy of the bundled server at
  `$PASEO_HOME/plugins/obsidian-bridge/mcp-server.js` and injects/registers that path, so a `paseo plugin update`
  (which replaces the versioned checkout) no longer leaves already-created agents launching a file that is gone. The same
  start restores a missing bundle at the path such an agent still names, only inside the plugin's own directory.
- **Live status (0.9.11).** The screen and the workspace tab subscribe to `obsidian-bridge.status-stream` (Paseo 0.16.0
  `addSubscription`): the plugin pushes a complete snapshot on subscribe and after a scan, a watched-note flush, a
  reconcile or a settings change, so counts, freshness, semantic coverage and a finished reindex update without polling.
- **Citations from the composer (0.9.11).** An `Insert Obsidian note links` control searches the prompt you already typed
  and inserts one `[[note#heading|title]]` line per hit at the cursor — the lighter gesture next to attaching a whole note.
  Nothing is read or written in the vault, and the inserted links are ordinary editable text.
- **Actionable edit refusals (0.10.11).** When `obsidian_edit` cannot match a fragment, the refusal carries the
  closest text from that note with line numbers (or the places an ambiguous fragment occurs), so an agent corrects its
  fragment instead of re-reading the whole file. `ignore_whitespace: true` matches a re-wrapped or re-indented fragment,
  still under the exactly-once rule.
- **Callouts and Dataview fields (0.10.11).** Every chunk records the callout type it starts with (`> [!warning]` →
  `warning`), search hits show it (`[!warning]`) and the panels print it, and `obsidian_outline` returns Dataview inline
  fields (`key:: value`) as `inlineFields`.
- **Scan metrics and a quiet embedding period (0.10.11).** `obsidian_status` and the screen report the last scan (what it
  updated, skipped and could not read, and how long it took) and the time of the last full sync; embedding now waits for
  a short quiet period after watched-note changes, so a Git pull or a Syncthing burst becomes one job instead of several
  model loads.
- **Planning foundation (0.11.11).** A `planRoot` setting (default `Projects`) reserves a directory inside the vault
  for planning tools, and `plan_scope` reports whether that tree exists, what it holds and whether writes are enabled —
  without opening the index, creating a folder or touching a note. Planning never leaves that directory, and its
  `__history` (revision snapshots) and `_archive` (archived subtrees) are excluded from indexing, search and listings and
  refused by the reading tools, so history cannot mix with the live tree.
- **Reading a plan (0.12.11).** `plan_read` returns a project overview (root, trunks, counts, open incidents,
  proposed goals) or one node in context — ancestors, children, siblings, influences in both directions, blocking
  incidents, the goal and growth record, and `beeCycle` when influence edges close a loop. `plan_search` ranks plan
  documents with the same index the vault uses, but only inside the planning directory and with `kind`/`status`/`project`
  filters read from YAML frontmatter.
- **Writing a plan (0.13.11).** `plan_create_node` builds the tree (`version: 1`, `revision: 1`, the parent's `children`
  updated), `plan_update_node` changes description, brief, payload, notes or kind (revision +1, or version +1 with the
  revision reset to 1), `plan_set_status` performs one allowed lifecycle transition, and `plan_history` lists and reads
  the `__history` snapshots every write takes first. A stale `expected_revision`, a manual Obsidian edit, an illegal
  transition, or overriding a status the user set without a `reason` all refuse instead of overwriting, and every change
  appends one line to the project's `_journal.md`.
- **Links, incidents, goals and growth (0.14.11).** `plan_link` creates, updates and removes an influence between two
  leaves of one project (a self-loop and a cross-project edge are refused), `plan_incident` keeps `blocks:` and
  `blocked_by:` in sync on both sides while only `open`/`investigating` incidents block, `plan_goal` authors a goal
  (`create`, `update`, `propose`) for a human to approve, and `plan_growth` upserts the progress record of a node or
  goal, merging steps by title. Each write snapshots the previous state first and journals the change.
- **Agent-facing descriptions (0.17.12).** The tool contract, the `initialize` instructions and the shipped skills now
  point to this plugin's `plan_*` tools as the place for project planning; they no longer name the retired planning
  plugin. The behaviour of every tool is unchanged.
- **Four agent skills, three of them for planning (0.17.11).** `skills/obsidian-planning-create`,
  `skills/obsidian-planning-execute` and `skills/obsidian-planning-review` teach an agent to grow a plan tree, carry it
  through the work and review plan against fact;
  `obsidian-bridge` keeps the read → cite → write workflow. `server/agent-skill.ts` installs, verifies and removes a
  list of skills instead of one, and the `initialize` instructions now state the `planRoot` boundary and forbid direct
  file operations on plan files.
- **Integrity and import (0.16.11).** `plan_validate` is the report a directory of Markdown files needs in place of
  foreign keys: a dangling link, a body that no longer matches its frontmatter, an orphan, a missing or doubled root, a
  leaf with children, an invalid status or parent kind, duplicate ids, an influence cycle, an `op:start` that never got
  its `op:done`, and a file inside the planning root that is not a plan. `plan_import` rebuilds a `luck_tree_export`
  `.json.zip` (or its extracted `.json`) as plan files — folders, links, incidents, goals and growth, with the original
  row id kept in `legacy_id` — dry-run by default and idempotent by `legacy_id`.
- **Multi-file operations (0.15.11, corrected in 0.21.14).** `plan_move_node` moves a subtree and rewrites every link
  into it (`parent`, `children`, `influences`, `blocked_by`, `blocks`, `materialized`), `plan_archive_node` moves a
  subtree into `_archive/` and unlists it without deleting anything, `plan_approve_goal` materialises a proposed goal
  into a trunk → branch → leaves (an agent cannot approve the goal it created), and `plan_restore` writes a snapshot
  back as a new revision.
  Every operation journals `op:start`/`op:done`, snapshots each file it changes, and repeating it with the same `op_id`
  resumes an interrupted run instead of duplicating it.
- **Hardened by two live plan tests (0.21.14, 0.21.15).** Approving a goal produces the layout the schema requires;
  archiving takes the node's own folder and refuses a node whose kind and path disagree; a kind change between a leaf
  and a branching node moves the file, its snapshots and every link to it; nested frontmatter (`brief`, `plan`) is read
  as written; `plan_search` drops graph-only neighbours that contain none of the query words; and reindexing a note
  with repeated chunk text no longer fails on a duplicate embedding. Since 0.21.15 `plan_move_node` refuses a missing
  source instead of reporting a phantom resumed move, `plan_update_node` can change `## Заметки` alone, snapshots keep
  the notes section, `plan_history` accepts a branching node's folder path, `plan_read` returns `notes`, honours its
  `project` filter and lists approved goals, `plan_archive_node` rewrites internal links inside the archived subtree,
  and the indexer reconciles renames, deletes and moves into `_archive` instead of serving dead paths.
- **Per-agent injection marker (0.9.11).** Each hook records how an agent was provisioned
  (`obsidian-bridge: { mode: "mcp" | "tool" | "config" | "skipped", reason, at }`) in the daemon's agent `metadata`:
  via the create hook's result, and via `setMetadata` on later opens, because 0.16.0 lets `agent.open.before` change only
  `env`, `tools` and `mcpServers`. An agent whose marker says `mcp` also skips the capability probe on later opens.
- **Everything configured in Paseo.** Settings → Plugins → Obsidian Bridge. There is no separate HTTP configuration server.
- **Knowledge-base screen.** Status and index freshness, the role map, the same search engine the agents use, note preview
  with backlinks, and a reindex button.

## Directory roles

The plugin is given **one** directory it may touch at all — either a whole vault or a project directory inside one, for
example `~/.obsidian/Main/Paseo`. Agents cannot reach anything above it. Inside it three further roles are configured as
paths relative to that directory:

| Role | Default | What lives there | Agent behaviour |
| --- | --- | --- | --- |
| Directory available to Paseo | — | the project's working material | read everything inside; write only through the roles below |
| `inbox` | `Inbox` | converted documents, reference books, primary sources | read; append only when asked |
| `out` | `Documentation` | authored documents produced on request (guides, instructions, recommendations) | write here |
| `raw` | `raw` | clarifications, bugfix alternatives, intermediate notes that lose value after the work | write freely |

`obsidian_directories` returns this map (with the resolved absolute root, roles and whether writes are enabled), and the
same map is part of the MCP `initialize` instructions, so an agent asked to "write this into Obsidian" knows where the
document belongs. Every search hit and listing carries its role. Since 0.34.0 the same answer carries `vaultSettings`:
the vault's link format (`useMarkdownLinks`, `newLinkFormat`), new-note location, attachment folder and templates folder,
read from `.obsidian/app.json`, `templates.json` and `daily-notes.json`. This is the only read of the configuration
directory, it keeps whitelisted keys only, and `.obsidian/` stays unreachable for every tool path.

## Secrets

The bridge indexes the vault **as it is on disk** and never decrypts anything: parsing, search and the embedding model
are local, and no note text leaves the machine. Hiding secrets is the vault owner's responsibility. With an in-place
encryption plugin such as [Inline Secret Block](https://github.com/vnrtmnv/obsidian-inline-secret-block), a `secret`
fence is stored as `secret-lock` plus AES-256-GCM ciphertext, so the bridge chunks, indexes and embeds only ciphertext —
the plaintext never reaches the index, a snippet, an agent or a vector. There is deliberately no secret detection and no
frontmatter redaction: a heuristic that misses one note would be worse than a clear rule. Notes that must not be indexed at
all belong outside `vaultPath`/`includeFolders`, or under an `excludeGlobs` pattern (`**/secrets.md`, `**/*.key`,
`Private/**` — the same glob dialect as `*`/`**`, where a leading `**/` matches at any depth, the vault root included);
the next scan drops them from the index together with their chunks and
vectors. `excludeGlobs` is the plugin's only exclusion mechanism — there is no separate secret scanner to configure or
trust. Details: [__doc.md](./__doc.md) §12.

## Obsidian enrichment (optional)

Everything works with Obsidian closed. If you want the extra signals, install the
[Local REST API with MCP](https://github.com/coddingtonbear/obsidian-local-rest-api) community plugin, copy its API key
from **Settings → Local REST API with MCP**, and enable enrichment in the Paseo settings screen. It adds Obsidian's fuzzy
search as a lower-weighted retrieval signal, authoritative `links`/`backlinks` from Obsidian's metadata cache, live vault
events on top of the filesystem watcher, and **Open in Obsidian**. The default URL is `https://127.0.0.1:27124`; its
self-signed certificate is accepted only for loopback hosts. The key is stored locally (the mirrored settings file is
`0600`), never logged, and never sent anywhere except the configured URL. A closed app or a wrong key degrades search to
the normal lexical + graph + semantic path and is reported in the panel and `obsidian_status`.

## Requirements

- Paseo `>= 0.23.0` (the session-open hook reads `request.capabilities`, the screens scale with `theme.fontSize`, and the server uses `server.dataDir`, explicit RPC `permissions` and `server.paseo`); verified against the 0.23.0 release (typecheck, bundle and tests on SDK
0.23.0) — see [__compatibility.md](./__compatibility.md). **0.33.0 adopts the Paseo 0.23.0 APIs** and moves vault indexes, models, locks, settings mirror and enrichment state to `$PASEO_HOME/plugin-data/obsidian-bridge` with one-time migration and legacy fallback.
  **0.33.1** is the Obsidian 1.16.2 compatibility pass and skill refresh (compatible; no code change).
- Node.js `>= 22.13` (the index uses the built-in `node:sqlite` with FTS5, which needs no flag from 22.13; verified on
  Node 24). The same floor applies to the standalone server.
- Semantic search downloads a model once (~118 MB for the default q8 e5-small) into
  `$PASEO_HOME/plugins/obsidian-bridge/models`, then runs offline. ~0.5 GB RAM while the model is loaded; up to 2 GB is
  treated as normal, 2–4 GB shows a warning in the panel (never a hard limit).
- Optional: Obsidian running with the Local REST API with MCP plugin, for the fuzzy signal, authoritative backlinks,
  live events and "Open in Obsidian".
- A local directory of Markdown files. The Obsidian application itself is **not** required, and nothing needs to be
  installed into Obsidian.
- Linux is the primary target; macOS and Windows are future work ([__compatibility.md](./__compatibility.md)).

## Installation

The plugin directory is appended to the repository source with `:`:

```bash
paseo plugin add https://github.com/SirafimsBrain/Paseo-Plugins.git:obsidian-bridge
paseo plugin update obsidian-bridge
```

The install runs `npm ci` and `npm run bundle`, which builds the standalone stdio MCP server at `dist/mcp-server.js`.

## Standalone MCP server (no Paseo)

The same server installs on its own, for a runtime that has no Paseo daemon. `obsidian-bridge-install.sh` is the single
installation path: `curl` and `git clone` are only two ways to reach it, and both build from the same `server/` sources
with the same bundler, so a standalone installation cannot drift from the plugin.

```bash
curl -fsSL https://raw.githubusercontent.com/SirafimsBrain/Paseo-Plugins/main/obsidian-bridge/obsidian-bridge-install.sh \
  | bash -s -- --vault ~/Obsidian/Main
```

It installs into `~/.agents/obsidian-bridge-mcp` (or `--dir` / `OBSIDIAN_BRIDGE_HOME`) and leaves an installation an
agent can be pointed at without further instructions:

| File | Purpose |
| --- | --- |
| `dist/mcp-server.js` | The stdio server; the only file an MCP client launches. |
| `settings.json` | `vaultPath`, directory roles and search settings, in the same `writtenBy` format the plugin mirrors. Written `0600` and read on every request. |
| `settings.example.json` | A complete settings document with all runtime defaults for the prebuilt archive. |
| `install.json` | Version, git ref, install time and installed skills. Also how the server recognises its own home. |
| `installed-skills.txt` | The skills the installer copied; `--uninstall` removes only these marked directories. |
| `AGENT-SETUP.md` | The agent-facing document: client blocks, settings, the tool list, troubleshooting. |
| `data/` | Per-vault SQLite indexes. |

The installer prints the ready-to-paste `mcpServers` block, copies the `obsidian-bridge` and `obsidian-canvas` skills by
default (`--with-planning-skills` adds the three prefixed planning skills, `--no-skills` copies none), links the MCP
registration command into `~/.local/bin`, and runs on Node 22.13+ (or 23.4+). `--dry-run`, `--ref`, `--version`,
`--dir`, `--force`, `--skills-dir`, `--bin-dir`, `--no-bin-link` and `--uninstall` are listed in `--help`. See
[`obsidian-bridge/AGENT-SETUP.md`](./obsidian-bridge/AGENT-SETUP.md) for registration rules.

**The script installs the release it belongs to (0.31.27).** A copy fetched from a tag URL carries that tag's version and
builds it, so the bundle, `version` and `ref` in `install.json` all describe the installer that was read — not whatever
`main` happens to be now. The `main` URL installs the latest release; `--version <x.y.z>` moves between releases, and
`--ref <branch>` builds a branch. An explicit `--version`/`--ref` wins over checkout autodetection, and `--source`
cannot be combined with either. A local checkout or `--source` is recorded as `ref: "local"`.

What differs from the plugin, and why:

- **Data root.** The index, model cache and locks live under the installation instead of
  `$PASEO_HOME/plugins/obsidian-bridge`, so an install without Paseo never creates a `~/.paseo` directory.
- **Freshness.** No process watches the vault here, so `obsidian_search` runs an incremental scan when the last one is
  older than `indexRefreshSeconds` (default 15) and reports `index: {lastScanAt, scannedNow, notes, hint}`. A note
  written a moment ago is visible without calling `obsidian_index`, and an empty result explains whether the index is
  empty or the note is likely excluded. The Paseo plugin does not run this scan; its watcher owns the index.
- **Semantic search is Paseo-only.** Lexical search (FTS5, titles, tags, the wikilink graph) needs nothing beyond Node.
  A standalone installation has no job that builds vectors, so a query is never embedded: the answer says so instead
  of installing ~380 MB of runtime and loading a model it cannot use.
- **Settings have no plugin screen.** `settings.json` is the whole surface, and every runtime key also has an
  `OBSIDIAN_*` environment variable that wins over the file.
- **Skills are namespaced and opt-in.** The default copy is `obsidian-bridge`; `--with-planning-skills` adds
  `obsidian-planning-{create,execute,review}`, which cannot collide with a generic `planning-*` skill. `--uninstall`
  removes only directories recorded in `installed-skills.txt` and marked by the installer.

The Paseo plugin's hooks, screens, slash command and injection are Paseo-only and absent; the `server/` behaviour —
tools, boundaries, planning, write semantics — is identical.

## First run

1. Open **Settings → Plugins → Obsidian Bridge**.
2. Enter the path of the directory available to Paseo (a vault root, or a project directory inside one) and press
   **Check path**. Absolute paths, `~` and paths relative to your home directory all work (`~/.obsidian/Main/Paseo`,
   `.obsidian/Main/Paseo`). The check reports how many Markdown files it found.
3. Set the `Inbox`, `Documentation` and `raw` directories. Defaults match the layout above; clear one to disable that role.
4. Save. Saving a valid path starts the first scan — that is the only point at which the plugin touches the disk, and it is
   triggered by you, not by an agent.
5. Open **Obsidian Bridge** in the sidebar to see the index status, the role map and search the vault.
6. In the **Agent MCP registration** and **Agent skills** cards, press *Register* or *Install* for each agent you want
   to serve (0.29.25). Nothing is written into an agent's config or skills directory until you do, so an agent you
   leave alone is never touched. Rows for agents that are not installed on this machine are dimmed and refuse
   registration (0.29.26).

If the path is not configured, nothing is indexed and every tool answers with an instruction to configure it.

## Write semantics

- A write always names its note: there is no default document, and the inbox is never used as a fallback.
- Existing notes are **appended**: a `## <date> — <title>` section is added, the rest of the file is untouched.
- A missing note is created only when `create` is requested, with `title`, `kind` (role) and `created` frontmatter.
- An identical body already present in the document is reported as a duplicate and skipped.
- Documents larger than `maxWriteChars` (default 200 000 characters) are refused with a request to split them.
- The **Refuse writes** switch turns every write tool off without affecting reads.
- An append to an **existing** note uses the running Obsidian's CLI (`obsidian append ... inline`) when
  **Append through the Obsidian CLI** is on (default), the `obsidian` command is installed and Obsidian is
  already running. Only plain text without a backslash and up to 4,000 characters takes that path; anything
  else, a closed app or a missing CLI appends to disk directly, and the result reports `via: "file"` or
  `via: "obsidian-cli"`.
- Read and edit tools accept only the extensions in **Document extensions** (default `.md`). Add `.txt`, `.rst` or
  another extension only if those files really belong to the knowledge base; dot files (`.env`, `.git/config`) and
  extensionless files stay unreadable whatever the allowlist says. Obsidian `.base` files are readable (never
  editable), and indexing covers `.md`, `.base` and `.canvas` files.

## What agents get

| Tool | Purpose |
| --- | --- |
| `obsidian_directories` | The role map, whether writes are enabled, and `vaultSettings` (link format, new-note folder). |
| `obsidian_search` | Hybrid search: query, optional `folder`, `tags`, `scope`, `limit`, `budget_chars`. |
| `obsidian_read` | A note or one heading subtree; an Obsidian `.base` file as YAML. |
| `obsidian_outline` | Headings, frontmatter keys, tags, links and backlinks of one note. |
| `obsidian_list` | Notes under a folder with size, modification time and role. |
| `obsidian_links` | Resolved links and backlinks of a note, or the vault's unresolved links. |
| `obsidian_edit` | Replace one exact fragment (`old_text` → `new_text`) in an existing note by vault path. |
| `obsidian_write_document` | Append an authored document in `out`. |
| `obsidian_write_scratch` | Append a scratch note in `raw`. |
| `obsidian_append_inbox` | Append to a note in `inbox`. |
| `obsidian_index` | Rebuilds the index from disk. |
| `obsidian_diagnose` | recall@k of lexical vs hybrid retrieval over cases you supply. |
| `obsidian_status` | Directory, role map, counts, freshness, write state, vector coverage, memory. |
| `obsidian_continue` | Re-runs the tool named in a `[TRUNCATED]` result with the exact `continuation` object. |
| `canvas_list` | The `.canvas` files in the vault, with node and edge counts. |
| `canvas_read` | Nodes, edges and a text summary of one canvas — ids included, which every edit needs. |
| `canvas_create` | A new `.canvas`, optionally with nodes and edges; refuses an existing file without `overwrite`. |
| `canvas_add_node` | A `text`, `file`, `link` or `group` card; without `x`/`y` it is placed beside the others. |
| `canvas_add_edge` | Connects two node ids, with an optional label, sides and arrow ends; a duplicate is refused with its id. |
| `canvas_update_node` | Changes one node's text, label, colour, position or size, and retargets a file/link card (`file`/`subpath`, `url`) without losing its edges. |
| `canvas_update_edge` | Changes an edge's label, colour, sides or ends in place, keeping its id and endpoints (0.30.27). |
| `canvas_remove` | Removes nodes and/or edges; a node takes its edges with it and the result lists them. An unknown node or edge id refuses the call before writing (0.29.27). |
| `canvas_layout` | Repositions every node as `grid`, `roadmap` or `hub`. |
| `canvas_from_markdown` | Turns a Markdown outline (or a vault note) into a canvas. |
| `canvas_to_markdown` | Returns a canvas as a Markdown outline; read-only. |

Canvas paths are vault-relative: an extensionless name gets `.canvas`, while a foreign extension (`Notes/Plan.md`) and an
absolute path (`/tmp/board`, `C:\…`, `~/…`) are refused with an explanation instead of being rewritten (0.29.27).

The MCP server is registered under the name `obsidian-bridge`. When a provider cannot take an MCP server, the plugin
attaches the equivalent `obsidian_bridge_*` tools instead. Planning tools resolve their root to
`<planRoot>/<paseo-project>`; an empty `planRoot` uses the default `Projects`, and the calling workspace id goes into
each plan file's YAML.

Every tool description states the rule the plugin is built around: use it only when the user explicitly asks about their
Obsidian notes, never as a place to record agent memory.

Since 0.21.16 each of the seventeen `plan_*` descriptions also answers the questions an agent has before its first call:
what the tool is for and when to use it, what to pass (path form, what must exist), what comes back (the field the next
call needs) and what to do next. The allowed lifecycle transitions are printed in the description instead of being
discovered by a refusal, and the MCP `initialize` instructions carry the planning workflow in order. The boundary those
tools share is stated last, so it no longer hides the sentence that tells the tools apart.

## Agent skill

The plugin ships five [Agent Skills](https://agentskills.io/specification) and installs all of them on load into the
skills directories that exist: `~/.agents/skills` first, then OpenCode, Cline, Kilo, Kimi, Qwen, Codex and Claude Code.

| Skill | For |
| --- | --- |
| [`obsidian-bridge`](./skills/obsidian-bridge/SKILL.md) | reading the vault, citing a heading, writing in the right role, the exact-fragment edit |
| [`obsidian-canvas`](./skills/obsidian-canvas/SKILL.md) | drawing a board: JSON Canvas nodes and groups, labeled edges, layouts, Markdown conversion |
| [`obsidian-planning-create`](./skills/obsidian-planning-create/SKILL.md) | growing a plan tree: project, trunks, branches, first leaves, goals, import |
| [`obsidian-planning-execute`](./skills/obsidian-planning-execute/SKILL.md) | carrying a plan through the work: status, briefs, growth, links, incidents, moves |
| [`obsidian-planning-review`](./skills/obsidian-planning-review/SKILL.md) | plan against fact: snapshots, revisions, growth, integrity, restore |

Each lands as `<root>/<skill>/SKILL.md`. Unchanged copies are not rewritten; a row's *Remove* button deletes all five
directories at that root, and *Remove agent integration* removes them together with the MCP registrations. A runtime
that only scans skills at startup needs a restart to pick them up.

The official Obsidian skills are a separate upstream project, kept as the reference for the formats this plugin does not
cover — [github.com/obsidianmd/obsidian-skills](https://github.com/obsidianmd/obsidian-skills) (`obsidian-markdown`,
`obsidian-bases`, `json-canvas`, `obsidian-cli`, `obsidian-headless`, `defuddle`, `knap`).

## Roadmap

| Stage | Work |
| --- | --- |
| Next | **Templates for new notes.** Apply the vault's default template, daily-note and unique-note settings when a
  write tool creates a note, so a note created by an agent starts like one created in Obsidian. Separate and larger than
  the read-only `vaultSettings` of 0.34.0: it needs the template body, its variables and a rule for merging frontmatter.
  Recorded as a requirement, not scheduled. |
| Later | **Windows and macOS.** Path handling is already platform-neutral; the audit that remains is file locking on
  Windows (`rename` over a note held by Obsidian, retried and explained since 0.10.11), `node.exe` discovery (also
  0.10.11) and a verification pass on each platform. ONNX runs on CPU there; Metal/CoreML acceleration is not claimed. |
| Deferred | **Link-graph visualization.** An interactive graph of the vault's `[[wikilinks]]` in Paseo's screen is documented
  as a prospect in `__doc.md` §14 but deliberately not scheduled: the screen is a React Native surface with no SVG/DOM
  dependency, so it needs a bundled renderer, and the practical need (find isolated notes) is cheaper to serve from the
  index. |

## Notes and limits

- Notes are read from disk, so the index is authoritative for search but a note's content is always re-read when opened.
- The index lives outside the directory, in `$PASEO_HOME/plugins/obsidian-bridge/vaults/<vault-id>/index.db`; it is never
  synced and can be deleted at any time (a scan rebuilds it).
- Semantic search needs the model download on its first run and keeps ~0.5 GB resident while loaded. Memory is a
  warning, not a limit: the plugin reports 2–4 GB in the panel and never refuses work because of it.
- Obsidian-side enrichment needs the app and its Local REST API plugin; without them the index, search, reads and writes
  behave exactly as before. See [__doc.md](./__doc.md) §13.
- Larger local models and external RAG providers are deliberate post-1.0 work: the project stays on the Paseo/Node base
  unless a requirement genuinely cannot be met there.
- Excluded from indexing: `.obsidian/`, `.trash/`, `.git/`, `.smart-env/` and anything matching your exclude globs. A
  note that stops matching is removed from the index together with its chunks and vectors.
