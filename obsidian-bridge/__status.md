# Status — obsidian-bridge

Current: plugin **0.34.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`,
verified against **Paseo 0.23.0 (2026-12-28)** and **Obsidian 1.16.2 (2026-12-30)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible.

**Bases, canvases, vault settings and Obsidian CLI appends (0.34.0):** feature release (second digit +1). `obsidian_search` finds `.base` files (chunks per section and view) and `.canvas` boards (card text, labels, edges) with `kind: "base" | "canvas"`; `obsidian_read` returns a `.base` as YAML and points a `.canvas` at `canvas_read`; `obsidian_directories` returns `vaultSettings` (link format, new-link format, new-note folder, attachment and templates folder) read from a whitelist of `.obsidian/` keys; a new `useObsidianCli` setting (default on) appends to an existing note through `obsidian append ... inline` when the app is running, with plain ≤ 4,000-character text, and falls back to disk otherwise; the skills follow the vault link format and the new formats. Templates for new notes are recorded in the roadmap, not implemented. Evidence: typecheck exit 0; `npm test` — 64 files / 539 tests pass; `bash -n` exit 0. Not verified live: no running Obsidian window was driven through the CLI.

**Obsidian 1.16.2 pass and skill refresh (0.33.1):** no code, tool, setting, RPC or Paseo floor change. The 1.16 changes (Plugin API events, `registerPropertyType`, `createNewNote`, views as `ItemView`s, syntax-tree token names, Mermaid/Pele, lazy PIXI) are inside Obsidian's own Plugin API, which this bridge does not use; it reads the vault from disk and calls the Local REST API, whose routes did not change. Frontmatter with spaces or tabs after the closing `---` was already accepted by `splitFrontmatter`; tag renames reach the index through the watcher; `#invert` embeds and the date picker do not change what is parsed. Both core skills were refreshed from upstream `obsidian-skills` 1.2.4 (Markdown vocabulary, callouts, embeds, block ids, colored highlights, YAML rules; canvas groups, sizing, CJK widths). Evidence: typecheck exit 0; `npm test` — 61 files / 520 tests pass; `bash -n` exit 0. Not verified live: no Obsidian 1.16.2 window was opened.

**Paseo 0.23.0 API adoption (0.33.0):** read-only vault RPCs declare `workspace.read` and read-only status RPCs `daemon.read`; settings, indexes, models, locks and enrichment state move to `server.dataDir` with legacy fallback for the MCP server; stable `mcp-server.js` stays in the legacy folder and ownership accepts both roots; the open hook uses `server.paseo`; `SCRIPT_VERSION` moves to 0.33.0. `requirements.paseo` moves to `>=0.23.0`. Evidence: typecheck exit 0; `npm test` — 61 files / 520 tests pass; bundle exit 0. Not verified live.

**Paseo 0.23.0 pass (0.32.6):** no deprecated plugin API is in use and the 0.22.2 → 0.23.0 declarations add no new `@deprecated` mark; the diff is additive for the hooks, screens, panels, attachments and RPCs this plugin registers. Plugin RPCs, subscriptions and the attachment source now require `daemon.manage` by default on protected hosts and the handler's `paseo` is caller-scoped; no `permissions` are declared, so the default applies and the owner keeps access. `SCRIPT_VERSION` in `obsidian-bridge-install.sh` moves with the plugin. Suggested, not implemented: explicit `workspace.read`/`daemon.read` on read-only RPCs so collaborators can search the vault. Evidence: typecheck exit 0; `npm test` — 61 files / 520 tests pass against SDK 0.23.0; `npm run bundle` exit 0. Not verified live: no 0.23.0 window was opened.

**Evidence (0.32.3):** `npm run typecheck` exit 0; `npm test` — 61 files, 520 tests passed (Node 24.20.0, Linux);
`npm ci --ignore-scripts` passes with npm 10.9 (the release runner's npm) and with npm 12 (this machine) against the
regenerated lock; the `Release obsidian-bridge` workflow for tag `obsidian-bridge@0.32.3` finished `success`;
`npm run bundle` exit 0 (the two `dist/` bundles are built at install time and are not tracked).
`pi-mcp.test.ts` isolates `PASEO_HOME` alongside `HOME`, so the suite no longer depends on the shell's daemon home.

**Paseo 0.21.1 pass:** no deprecated plugin API is in use, and the release notes add no `@deprecated` mark. The
session-open hook reads `request.capabilities.mcpServers` instead of a per-open `agents.ref(id).refresh()` round trip,
the screens scale with `theme.fontSize` (so `client/web.ts` and the `localStorage` read are gone), and the `async`
`status-stream` handler returns its cleanup, which 0.21.1 requires. `requirements.paseo` rises to `>=0.21.1`.

**Paseo 0.20.0 pass:** no deprecated plugin API is in use. The plugin calls `addHook`, `addScreen`,
`addSidebarHeaderItem`, `addWorkspacePanel`, `addFilePanel`, `addWorkspaceRowBadgeItem`, `addComposerItem`,
`addAttachmentSource`, `addSlashCommand`, `addSettingsScreen`, `addCommandCenterItem`, `openScreen`, `useTabState`,
`useFileText`, `useSubscription` and `Settings*` from `@getpaseo/plugin/client/ui` — all current in 0.20. The new
`params`/`identity`/`minWidth`/`tab.setTitle` options, actions/keybindings and `<AgentChat>`/`<HtmlFrame>` are unused
and are listed as proposals instead of being adopted unasked.

## Release notes

- **0.34.0** — **Bases and canvases in search, vault settings, Obsidian CLI appends** (second digit +1: new capability). The scanner and watcher index `.base` and `.canvas` files; Bases are readable (never editable), canvases are read with `canvas_read`. `obsidian_directories` reports `vaultSettings` from three whitelisted groups of `.obsidian/`. Appends to existing notes use the running Obsidian's CLI when available (`useObsidianCli`, plain text ≤ 4,000 chars); the write result reports `via`. The agent skills follow `vaultSettings.linkFormat`. Templates for new notes are in the roadmap. Evidence: typecheck exit 0, **64 files / 539 tests** pass, `bash -n` exit 0. Not verified live.
- **0.33.1** — **Obsidian 1.16.2 pass and skill refresh** (third digit +1: no new capability). No source code changed; `SCRIPT_VERSION` in `obsidian-bridge-install.sh`, the two core skills and the documentation only. Obsidian 1.16.2 is compatible: the plugin uses no Obsidian Plugin API, the Local REST API route set is unchanged, closing `---` with trailing spaces/tabs was already parsed, and tag renames arrive through the watcher. `obsidian-bridge` and `obsidian-canvas` skills follow upstream `obsidian-skills` 1.2.4. Evidence: typecheck exit 0, **61 files / 520 tests** pass, `bash -n` exit 0. Not verified live: no Obsidian 1.16.2 window was opened.
- **0.32.5** — Paseo **0.22.0–0.22.2** pass (third digit +1: pin, `SCRIPT_VERSION` in `obsidian-bridge-install.sh` and documentation). The `@getpaseo/plugin` `0.21.2 → 0.22.2` diff is additive (opt-in `addSidebarFooterIcon`, `workspace.archive.before`, `PluginUsageSource.locatorEnvKeys`, ACP options; nullable workspace project fields the plugin does not read; same twenty-three `@deprecated` marks, none used). The 0.22.0 MCP breaking change (`notifyOnFinish` removed from Paseo's `create_agent`/`send_agent_prompt`) does not reach this plugin's own MCP server. Evidence: typecheck exit 0, **61 files / 520 tests** pass (MCP bundle rebuilt). Not verified live: no 0.22.x window was opened.
- **0.32.4** — Paseo **0.21.2** pass (third digit +1: pin and documentation only). The SDK diff `0.21.1 → 0.21.2` is `package.json` only (declarations byte-identical, same twenty-three `@deprecated` marks, none used); the exact zod peer moves to 4.6.7, so the dev pin and `package-lock.json` follow. The coalesced status stream from 0.32.3 already returns its cleanup. Evidence: typecheck exit 0, **61 files / 520 tests** pass. Not verified live: this machine runs daemon 0.20.3.
- **0.32.3** — **Code text marker, coalesced status stream, release lock fix** (third digit +1: no new capability). (1) The role map, the semantic line, the Obsidian line, a hit's path and the note preview are marked with the host's `data-pmono` flag through `client/mono-text.ts` (`dataSet` on web only, where the host's stylesheet reads it), so Paseo's interface-font rule stops painting them; the always-empty `monoFontFamily` plumbing is gone from `shared/host-fonts.ts` and `client/use-host-typography.ts`. Paseo 0.21.1 gives plugins no code font, so those spans now keep the host's default font. (2) `status-stream` coalesces a burst of indexer notifications into one push per 400 ms window and still ends on the last state, so indexing a large vault no longer sends one RPC event per changed note. (3) The tag `obsidian-bridge@0.32.2` failed its release workflow in the **Install** step: the runner's npm 10 refused the lock file that npm 12 wrote, because it left out nested `@esbuild/*` platform entries (`Missing: @esbuild/win32-x64@0.28.2 from lock file`). `package-lock.json` is regenerated with npm 10, and `npm ci --ignore-scripts` now passes under both npm 10 and npm 12. Evidence: typecheck exit 0, tests **61 files / 520 tests**.
- **0.32.2** — **Paseo 0.21.1 compatibility pass** (third digit +1: internal changes, no new capability). Typography now
  comes from `theme.fontSize`, so `client/web.ts` and the page-store read are gone and a size change reaches an open
  screen; `agent.open.before` takes `request.capabilities.mcpServers` instead of a per-open `agents.ref(id).refresh()`;
  and the `status-stream` handler returns `stop`, because 0.21.1 closes a subscription whose `async` handler resolves to
  `undefined`. `requirements.paseo` and the dev pin rise to `>=0.21.1` / `^0.21.1`, and `SCRIPT_VERSION` in the
  installer follows. Evidence: typecheck exit 0, **61 files / 520 tests**.
- **0.32.1** — **The release build installs again.** `package-lock.json` was out of sync with `package.json`: it had no
  entry for the `esbuild@0.28.2` that `vite` (under `vitest`) requires, so `npm ci` stopped with `EUSAGE` and
  `Missing: esbuild@0.28.2 from lock file` before typecheck or test could run. The lock is regenerated with npm 10.9.9
  (the npm that ships with Node 22, the version the release workflow pins) and only gains the missing `esbuild` and
  `@esbuild/*` platform entries — no other package changes version. No code, MCP tool, settings key or RPC change.
- **0.32.0** — **The knowledge base is one key away, and the quiet edges are explained.** The five improvements proposed
  after the 0.20.0 pass. (1) The workspace panel takes `params { query? }`, reuses one tab per workspace (`identity`) and
  sets its tab title from the query (`tab.setTitle`), with `minWidth: 480`. (2) Two bindable actions: `Mod+Shift+O` opens
  the knowledge base, `Mod+Shift+R` reindexes the vault; both rows appear in the Command Center, and the keys change in
  Settings → Shortcuts. (3) A new "Check filters" action and the `obsidian-bridge.preview-filters` RPC count the notes the
  include folders and exclude globs keep and drop before they are saved, with a sample of the hidden paths. (4) A full
  inotify table (`ENOSPC`) is described as a watch limit on the status line instead of a disk error, with the `sysctl` to
  raise it and the note that the reconcile timer still updates the index. (5) `obsidian_edit` gives its temp file a
  random suffix and sweeps temp files an earlier crashed edit left beside the same note. No MCP tool, settings key or
  settings-schema change; `requirements.paseo` stays `>=0.17.0`.
- **0.31.28** — **Paseo 0.20.0 compatibility pass and input-hygiene fixes.** No new tool, settings key or RPC shape.
  The dev pin moves to `@getpaseo/plugin ^0.20.2`; no deprecated API was found, so nothing was replaced. Fixes found by a
  top-down review: an `excludeGlobs` pattern beginning with a double star matches at the vault root too (`**/secrets.md`
  used to index a root-level `secrets.md`; `a/**/b` also matches `a/b`); an empty query in the screen and the workspace
  panel answers "Type a word or two…" instead of failing the RPC's `min(1)` check; a write title is collapsed onto one
  line, so it cannot inject frontmatter keys or close the block; a Dataview field named `__proto__`/`constructor` is an
  ordinary field instead of a parse crash; the watcher applies the scanner's 4 MiB limit before reading a note; an
  Obsidian event stream URL on another host is refused, so the Local REST API key is never sent to a host the user did
  not configure; and an unexpected throw in one MCP request answers JSON-RPC error `-32603` instead of rejecting the
  promise and ending the agent's server process.
- **0.31.27** — **Standalone defaults and direct agent registration.** `settings.example.json` now carries every runtime
  setting at its default. The standalone installer installs `obsidian-bridge-register-mcp.sh` and links it into
  `~/.local/bin`; `status`, `register` and `unregister` manage the server entry in OpenCode, Kilo, Cline and Pi (the same
  four agents the plugin handles directly), preserving other servers and refusing unparseable config files. Rules are in
  `AGENT-SETUP.md`; other agents get registration instructions in the `obsidian-bridge` skill. Documentation numbers
  corrected: 42 tools, two core skills by default, no duplicated README row.
- **0.30.27** — **Canvas edges and card targets are editable.** New `canvas_update_edge` changes an edge's label,
  colour, sides and ends in place, keeping its id (before this, the only way was remove + add, which produced a new id and
  broke anything that referred to the old one). `canvas_update_node` accepts `file`, `subpath` and `url`, so a file or
  link card can be retargeted without deleting it; its id and every attached edge survive. Wrong-kind arguments (a `url`
  on a file card, a `file` on a text card) are refused, as are an empty `file`/`url` and a `subpath` without `#`. The
  canvas skill documents both paths.
- **0.29.27** — **Canvas guards after the live run.** `canvas_remove` now refuses an edge id that is not in the file
  (it used to report it as removed) and refuses the whole call when any node or edge id is unknown, leaving the file
  untouched. A note path such as `Notes/Plan.md` is refused as "not a canvas file" instead of being extended to a
  nonexistent `Plan.md.canvas`, and absolute paths (`/tmp/board`, `C:\…`, `~/…`) are refused instead of being silently
  rewritten into the vault. The `obsidian-canvas` skill now opens with *Do the task, not a tour of the plugin*: build the
  board the prompt describes, do not read this plugin's source/README/settings to understand Canvas, and do not start
  with `canvas_list` when the user named a path.
- **0.29.26** — **No config for an agent that is not installed.** Pressing *Register* on OpenCode or Kilo used to
  create `~/.config/opencode` / `~/.config/kilo` and write an entry for a CLI the host did not have. Both now refuse with
  `<Agent> is not installed (<dir> is missing)`, like Cline and Pi already did, and the settings row renders its button
  dimmed and disabled while the agent is `not detected`. Skill currency is unchanged in behaviour — a copy is compared
  byte for byte with the `SKILL.md` of the checkout this plugin runs from, never with GitHub — but it is now documented
  in `__doc.md` §7, shown in the *Agent skills* card as the path being compared against, and covered by a test that
  replaces the checkout's file and expects the installed copy to turn stale.
- **0.29.25** — **Registration is an action, not a setting.** The declarative integration switches are gone: the
  settings screen now has an *Agent MCP registration* card with one row per agent (OpenCode, Kilo, Cline, Pi) and an
  *Agent skills* card with one row per skills root, each with its own **Register / Re-register** (or
  **Install / Update**) and **Remove** buttons — the same shape `memory-flash` uses. Registration is explicit, so the
  loader, the settings listener and the five-minute currency check no longer write anything back; a removed entry or
  skill copy stays removed. Skills are installed or repaired with `installSkillRoot`, removed with `removeSkillRoot`,
  and a root that does not exist is refused rather than created. Settings schema is 5: the thirteen declarative keys
  (`registerOpencodeMcp`, `registerKiloMcp`, `registerClineMcp`, `registerPiMcp`, `installAgentSkill`, the nine
  `installSkill*`) are dropped by the migration hook, while every other stored value survives. `injectIntoAgents` is
  unchanged.
- **0.28.25** — **Per-agent registration settings, and Pi.** Each agent now has its own registration switch
  (`registerOpencodeMcp`, `registerKiloMcp`, `registerClineMcp`, `registerPiMcp`) instead of one switch covering
  OpenCode and Kilo together, and each skills root has its own switch under the `installAgentSkill` master. Pi
  (`~/.pi/agent`, or `$PI_CODING_AGENT_DIR`) is served for both: the MCP entry goes into `<agent-dir>/mcp.json` and the
  skills into `<agent-dir>/skills`. Turning a switch off removes that agent's entry or copies only. Schema version stays
  4: every new key has a default. Known caveat: a user who turned the old shared OpenCode/Kilo switch off has to turn
  `registerKiloMcp` off once.
- **0.27.25** — **Obsidian Canvas.** Ten native `canvas_*` tools draw and edit `.canvas` files
  (JSON Canvas 1.0): list, read, create, add a text/file/link/group node, connect two ids
  with a labelled edge, update a node, remove nodes and edges, lay out as grid/roadmap/hub,
  and convert between a Markdown outline and a board. Nothing is installed for the format —
  the model, the validator, atomic writes and the three layouts are part of the bundle, and
  unknown fields of a file written by a newer Obsidian survive an edit. A fifth skill,
  `obsidian-canvas`, teaches the workflow. Writes use the same vault boundary and
  `readOnly`/`maxWriteChars` gate as the document tools.
- **0.26.25** — the standalone installer keeps the skills root it recorded in
  `install.json`: a plain update after an install made with `--skills-dir` used to
  copy the skills into `~/.agents/skills` afresh and leave the first root behind,
  where `--uninstall` no longer reached it. An explicit `--skills-dir` still wins.
- **0.26.24** — search asks for every word first: the FTS5 pass joins the query
  tokens with `AND` and the `OR` recall pass only tops the page up when fewer than
  three notes contain them all, marking those hits `weakMatch` in the structured
  result and `[weak: not every word]` in the text block. The live defect this
  closes: a query for a three-word note name answered with a long journal that
  shared one word. Also completes 0.26.23's semantic fix — the resolved package is
  a CommonJS build, and its `import()` namespace exposes `pipeline` only under
  `default`, so every query still failed with "transformers.pipeline is not a
  function"; the live install now reports `embedded 2931/2931` and
  `semantic.used: true`.
- **0.26.23** — fixes what the live planning test of 0.26.22 found: `null` reaches
  `brief`/`payload`/`plan` schemas, a filtered overview counts only its project,
  plan notes open with their name and description, incidents show the leaves they
  block, `notes` is empty instead of `—`, `plan_history` marks snapshots that a
  kind change made unrestorable, a leaf in the way is named, and semantic search
  reports `unavailable` instead of `done` when the installation cannot load the
  model (with correct vector counters and checkout-aware resolution).
- **0.26.22** — adds a *Remove agent integration* action that deletes the
  OpenCode/Kilo/Cline MCP entries, the installed skill directories and the saved MCP
  server of existing agents (finding entries an older name left behind by launch path and
  skill marker) and turns the four integration switches off.
- **0.25.22** — hardens the standalone MCP installation (safe uninstall, atomic 0600
  settings, explicit source precedence, namespaced opt-in skills, lexical-only standalone
  mode, standalone-only index refresh) and keeps the Paseo plugin's tools and inputs
  unchanged.
- **0.24.22** — keeps machine-specific home paths out of the shipped sources with a guard
  test, and shows the vault-path placeholder as `~/…`.
- **0.24.21** — installs the release its installer belongs to, so a `curl` from a tag URL
  builds and records that tag instead of `main`, and completes the release pipeline the
  first tag exposed: a lockfile regenerated for CI's npm (a stale `esbuild` entry), and
  `npm ci --ignore-scripts` in the workflow because `onnxruntime-node`'s postinstall
  downloads a CUDA asset that 404s on a runner. An OpenCode config test no longer depends
  on the developer's `~/.paseo`.
- **0.23.18** — installs the same MCP server standalone (no Paseo) with
  `obsidian-bridge-install.sh` into `~/.agents/obsidian-bridge-mcp`, with its own
  `settings.json`, index and `AGENT-SETUP.md`, and refreshes the index before a search.
- **0.22.18** — adds a per-open agent instruction via `appendSystemPrompt` (setting +
  `{server}` prefix, hence the 0.17 floor), `useTabState` for the workspace panel, a
  read-only Markdown file panel, an index badge on workspace rows and
  `/obsidian <query>`.
- **0.21.18** — found no deprecated API in use.

## Behaviour notes

- The plugin enforces its own boundary (symlinks resolved, configurable document
  extensions, `.md` by default).
- Planning is scoped by Paseo project, with the planning directory defaulting to
  `Projects`; the settings screen can check and create that folder.
- Planning operations were corrected from a live test (approval layout, archive scope,
  kind-change migration, nested frontmatter, search noise, index rebuild).
- The settings mirror is accepted only as plugin-written data.
- OpenCode/Kilo still get the server from their own config files.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
