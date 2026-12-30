# Obsidian Bridge — compatibility

Detailed compatibility notes. The main README keeps only the summary table row and links here.

## Plugin 0.34.0 — Bases, canvases, vault settings and the Obsidian CLI (2026-12-30)

Feature release (0.33.1 → 0.34.0): the four accepted proposals from the Obsidian 1.16.2 pass. No MCP
tool is added or removed; every change is additive.

| Proposal | Implemented as |
| --- | --- |
| Read vault settings for link format and new-note folder | `server/vault-settings.ts` reads only six keys from `.obsidian/app.json`, `templates.json` and `daily-notes.json` (a whitelist, never the file text; a config symlink outside `.obsidian/` is ignored). `obsidian_directories` returns `vaultSettings` and `vaultSettingsNote`; the `obsidian-bridge` skill now tells agents to follow `vaultSettings.linkFormat` instead of assuming wikilinks. |
| Index and read Obsidian Bases (`.base`) | `parseBaseNote` turns filters, formulas, summaries, properties and each view (`views › <name>`) into chunks; `obsidian_read` returns the YAML; `obsidian_edit` refuses the format; the scanner and watcher treat `.base` as indexable. |
| Index canvases for search | `parseCanvasNote` indexes card text, group labels, file/link targets and edge labels; a search hit carries `kind: "canvas"`, the packed text says `open with canvas_read`, and `obsidian_read` on a `.canvas` path points at `canvas_read`. The search schema's new `kind` field is optional. |
| Use the Obsidian CLI for writes when Obsidian is running | New setting `useObsidianCli` (default on). For an append to an existing note, when Obsidian is already running (`/proc` scan on Linux; other platforms skip), the `obsidian` CLI exists and the text is plain (no backslash) and ≤ 4,000 characters, the section goes through `obsidian append path=… content=… inline`. Every other case, a CLI error or a missing app appends to disk as before; the write result reports `via: "file"` or `"via": "obsidian-cli"`. |
| Templates for new notes | Not implemented by decision; recorded in the Roadmap of `README.md` and `__doc.md` §8. |

- **Limits stated in the code:** the CLI path never launches Obsidian (the app must already run), never
  carries text with a backslash (the CLI expands `\n`, `\t` and `\x`), never carries more than 4,000
  characters, and does not target a heading (the append tools add a dated section at the end). The
  process check is Linux-only; macOS and Windows keep the direct disk append.
- **Compatibility:** built on the Obsidian 1.16.2 file formats (`.base` YAML, JSON Canvas 1.0) and the
  Obsidian CLI of 1.15/1.16 (`append ... inline`); no Obsidian Plugin API is used.
- Verified: `npm run typecheck` exit 0; `npm test` — **64 files / 539 tests** pass (new:
  `tests/vault-settings.test.ts`, `tests/base-canvas-index.test.ts`, `tests/obsidian-cli.test.ts`);
  `bash -n obsidian-bridge-install.sh` exit 0. Not verified live: no running Obsidian window was driven
  through the CLI; that path ran against a fake `obsidian` executable and an injected runner.

## Plugin 0.33.1 — Obsidian 1.16.2 pass and refreshed agent skills (2026-12-30)

Patch release (0.33.0 → 0.33.1). No code, MCP tool, settings key, RPC or Paseo floor change: the
Obsidian compatibility review and the upstream skill text only.

Obsidian release checked: [1.16.2](https://github.com/obsidianmd/obsidian-releases/releases/tag/v1.16.2)
(2026-12-22), which carries the 1.16 changes first shown in 1.16.0 (2026-12-02).

| 1.16 surface | State in this plugin |
| --- | --- |
| Obsidian Plugin API (`file-menu`/`property-menu` events, `Plugin.registerPropertyType`, `FileManager.createNewNote`, Files/Search/Tags as `ItemView`s, CSS classes and variables, `EditorView.visibleRanges`, `instanceof`/`Node.instanceOf` deprecations) | **not used** — the bridge runs outside Obsidian (vault on disk plus the optional Local REST API), so these changes do not reach it |
| Syntax-tree closing token names (`formatting-*-end`) | **not used** — the bridge parses notes itself; no CodeMirror tree is read |
| Mermaid drawn by Pele, `loadMermaid`/`window.pele`, lazy `PIXI` (`loadPixi`) | **not used** — a Mermaid block is indexed as text; nothing here renders it |
| `prepareFuzzySearch` / `prepareSimpleSearch` ignore accents | **benefit** — the Local REST API `/search/simple/` fuzzy signal follows the app and matches `cafe` to `café`; the plugin's own FTS index is unchanged |
| `getFrontMatterInfo()` accepts spaces or tabs after the closing `---` | **already matched** — `splitFrontmatter` in `server/parse.ts` matches `\n---[ \t]*`, so such a note is still read as frontmatter |
| Tags: Rename and Move to… (rewrites every note that carries the tag) | **handled** — the rewrite lands on disk and the watcher or reconcile timer reindexes the changed notes; no cache holds a tag apart from the file |
| Default template for new notes | **not adopted** — `obsidian_write_document`, `obsidian_write_scratch` and `obsidian_append_inbox` write their own `title`/`kind`/`created`/`source` frontmatter, and `.obsidian/` is outside the boundary by design |
| `#invert` image embeds, the embedded-heading preview fix, the date and time property picker and formats | **no change** — the embed parser records the attachment target and ignores its anchor; frontmatter is read as YAML with no date-format assumption |
| Canvas: card links written relative to the canvas | **not affected** — a `file` node stores its path verbatim and unknown fields are preserved on write |
| Local REST API with MCP 5.5.2 | **same routes** — `GET /`, `POST /search/simple/`, note JSON, `/open/` and the four `POST /events/vault/<event>/` + SSE streams; the 1.16 API changes do not touch them |

- **Agent skill refresh.** Both core skills are brought up to date from the upstream
  [obsidian-skills](https://github.com/obsidianmd/obsidian-skills) tree (plugin 1.2.4, 2026-12-14).
  `obsidian-bridge` gains block ids (`#^block-id`), PDF, audio and width×height embeds, foldable callouts
  with the full type and alias list, colored highlights (`==🔴…==`, Obsidian 1.14.1 and later), the rule
  that a link resolves by file name and not by `aliases`, YAML quoting of wikilinks, the blank line above
  a table, footnotes, and a note that the bridge never reads `.obsidian/` so the vault link format comes
  from the user. `obsidian-canvas` gains the group `background`/`background_style` fields, sizing and
  spacing guidance, CJK 1.5× widths, z-order and JSON-string rules. The References section lists the
  current upstream skills (`obsidian-markdown`, `obsidian-bases`, `json-canvas`, `obsidian-cli`,
  `obsidian-headless`, `defuddle`, `knap`).
- Verified: `npm run typecheck` exit 0; `npm test` — **61 files / 520 tests** pass; `bash -n
  obsidian-bridge-install.sh` exit 0. Not verified live: no Obsidian 1.16.2 window was opened.

## Plugin 0.33.0 — Paseo 0.23.0 API adoption (2026-12-28)

Minor release (0.32.6 → 0.33.0):

- **RPC permissions:** read-only vault RPCs (`verifyVault`, `checkPlanDirectory`, `searchVaultRpc`, `previewIndexFilters`, `readNote`, `searchNotesForAttachment`) declare `permissions: "workspace.read"`; read-only status and enrichment probes (`vaultStatus`, `agentIntegrationStatus`, `testEnrichment`, `statusStream`) declare `daemon.read`. Configuration, reindex, open and removal RPCs keep the default `daemon.manage`.
- **`server.dataDir`:** the server entry calls `configureDataDir(server.dataDir)` and moves `settings.json`, `vaults/`, `models/`, `locks/` and `enrichment-state.json` into `$PASEO_HOME/plugin-data/obsidian-bridge` once. The MCP server resolves the new location through `bridgeHome()` when it exists, else the legacy folder. The stable `mcp-server.js` copy and saved-entry healing stay in the legacy folder, and launch ownership accepts both roots.
- **Background `server.paseo`:** the `agent.open.before` hook uses the plugin service-account client (fallback to hook context for tests) for its fire-and-forget injection marker.
- **Version surfaces:** `requirements.paseo` `>=0.21.1` → `>=0.23.0`; `SCRIPT_VERSION` in `obsidian-bridge-install.sh` moves to `0.33.0`.
- Verified: `npm run typecheck` exit 0; `npm test` — **61 files / 520 tests** pass against SDK 0.23.0; `npm run bundle` exit 0. Not verified live.

## Plugin 0.32.6 — Paseo 0.23.0 pass (2026-12-28)

Patch release (0.32.5 → 0.32.6): SDK pin, lockfile, `SCRIPT_VERSION` in `obsidian-bridge-install.sh`, rebuilt bundles and documentation; no source file changed. Release checked: [0.23.0](https://github.com/getpaseo/paseo/releases/tag/v0.23.0).

- **SDK `@getpaseo/plugin` `0.22.2 → 0.23.0` is additive for every surface this plugin uses.** The `@deprecated` set is unchanged and none of it is referenced here.
- **RPC permissions:** 0.23.0 requires `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts and makes the handler's `paseo` caller-scoped. The `obsidian-bridge.*` RPCs, `statusStream` subscription and `searchNotesForAttachment` attachment source declare no `permissions`, so the default applies and the owner keeps access. The vault indexer and Local REST API calls are in-process work and unchanged.
- **New in 0.23.0, not adopted:** `addCodeBlockRenderer`, `addMarkdownMatcher`, `PluginSurfaceProps` on button/popover/sidebar/chat-footer props, `theme.appearance`, `Markdown.workspace`, agent `lastUsage`/`sessionMetrics`/`pendingPermissions`, `PluginServerContext.host`/`dataDir`/`paseo`, access authenticators and `access.*` hooks, `agent.message.before`, provider `signInCommand`/`steerPendingPrompt`. The breaking host changes (OpenAI speech models, `@xterm/headless` fallback) do not reach this plugin.
- **Suggestions recorded, not implemented:** declare `workspace.read` or `daemon.read` on read-only RPCs (`searchVaultRpc`, `readNote`, `vaultStatus`, `searchNotesForAttachment`) so collaborators can search the vault on a protected host, while write/configuration RPCs keep `daemon.manage`; `addCodeBlockRenderer` for `obsidian` or `md` code blocks is not relevant to a note bridge, but `Markdown.workspace` could resolve relative note links in plugin previews; use `theme.appearance` in future vault status colours.
- Verified: `npm run typecheck` exit 0; `npm test` — **61 files / 520 tests** pass against SDK 0.23.0; `npm run bundle` exit 0. Not verified live: no 0.23.0 window was opened.

## Plugin 0.32.5 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (0.32.4 → 0.32.5): SDK pin, `SCRIPT_VERSION` in `obsidian-bridge-install.sh` and documentation only. Releases checked:
[0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **SDK `@getpaseo/plugin` `0.21.2 → 0.22.2`**: opt-in additions only (`addSidebarFooterIcon`,
  `workspace.archive.before`, `PluginUsageSource.locatorEnvKeys`, ACP session-tree options);
  nullable workspace project fields were checked and this plugin does not read them; the
  `@deprecated` set stays at twenty-three marks, none used.
- **0.22.0 breaking change** (`notifyOnFinish` removed from Paseo's MCP `create_agent`/
  `send_agent_prompt`) is Paseo's agent-tool surface, not this plugin's own MCP server, so nothing
  here changed.
- **0.22.1** fixed `zod-aot` type errors of plugins built against 0.22.0; the 0.22.2 pin resolves it.
- Verified: `npm run typecheck` exit 0; `npm test` — **61 files / 520 tests** pass (MCP bundle
  rebuilt). Not verified live: no 0.22.x window was opened.

## Plugin 0.32.4 — Paseo 0.21.2 pass (2026-12-13)

Patch release (0.32.3 → 0.32.4): SDK pin and documentation only. Release checked:
[0.21.2](https://github.com/getpaseo/paseo/releases/tag/v0.21.2).

- **The `@getpaseo/plugin` `0.21.1 → 0.21.2` diff is `package.json` only**: every `dist/*.d.ts` file
  is byte-identical and the `@deprecated` set stays at twenty-three marks, none referenced here.
- **Exact zod peer `4.4.3 → 4.6.7`.** The dev pin moves to `^4.6.7` in the same install, because
  `npm install @getpaseo/plugin@^0.21.2` refuses the old 4.4.3 resolution with `ERESOLVE`.
- **The status stream is already correct** after 0.32.3: a synchronous handler that coalesces and
  returns its cleanup, so the 0.21 contract is satisfied.
- Verified: typecheck exit 0 and `npm test` **61 files / 520 tests** pass. **Not verified live:** this
  machine runs daemon 0.20.3.

## Plugin 0.32.3 — code text marker and a coalesced status stream (2026-12-12)

Patch release (0.32.2 → 0.32.3). No MCP tool, settings key, settings-schema version, RPC shape or event
shape change.

| Item | State in this plugin |
| --- | --- |
| `data-pmono` code marker | **adopted** on paths, directory roles, the semantic line, the Obsidian line, a hit's path and the note preview |
| `PluginTheme` font families | none exist in 0.21.1 (the theme is colors + `fontSize`), so the plugin applies none |
| `status-stream` event | unchanged; the handler only sends fewer of them |

- **Code text is marked, not styled.** The host paints the configured interface font on every element under
  the app root with `:is(#root, #overlay-root) *:not([data-pmono]):not([data-pmono] *)…`. `client/mono-text.ts`
  exports `MONO_TEXT_PROPS`, which sets `dataSet: { pmono: "" }` on web only: React Native Web writes that as the
  `data-pmono` attribute, a native client has no DOM, so the marker is skipped there. Paseo 0.21.1 styles the
  marker no further and hands plugins no code font, so those spans keep the host's default font instead of the
  interface font — the plugin no longer sets a family of its own, and the empty `monoFontFamily()` helper is
  deleted.
- **Coalesced status stream.** One scan emits a burst of notifications (start, a flush per changed note, finish).
  The handler now pushes the latest status at most once per `STATUS_PUSH_INTERVAL_MS` (400 ms) and pushes again
  when the burst settles, so a subscription sees the same final state with far fewer events. The first snapshot
  still arrives immediately on subscribe, and `stop` clears a pending push.
- **Release lock file.** The `obsidian-bridge@0.32.2` release workflow failed in **Install**: `npm ci` on the
  runner's npm 10 aborted with `Missing: @esbuild/win32-x64@0.28.2 from lock file`, because npm 12 had written
  the lock without the nested `vitest/node_modules/@esbuild/*` platform entries that npm 10 requires. The lock is
  regenerated with npm 10 and verified with `npm ci --ignore-scripts` under npm 10 and npm 12.

## Plugin 0.32.2 — Paseo 0.21.0 / 0.21.1 compatibility pass (2026-12-12)

Patch release (0.32.1 → 0.32.2). No MCP tool, settings key, settings-schema version or RPC shape change.

| 0.21.x surface | State in this plugin |
| --- | --- |
| `PluginSessionOpenRequest.capabilities` | **adopted** in `agent.open.before`: `request.capabilities.mcpServers` replaces the per-open `agents.ref(id).refresh()` round trip |
| `PluginTheme.fontSize` | **adopted**: `shared/host-fonts.ts` builds the typography from the host's scaled sizes (`typographyFromHostSizes`), and `useHostTypography(theme)` memoizes it |
| `addChatFooterItem`, sidebar-view controller, `ProjectIcon`, `waiting` indicator, plugin notifications | not used — opt-in surface this plugin has no place for |
| `@deprecated` marks | none added in 0.21.0 or 0.21.1, and no deprecated API is in use |

- **`request.capabilities.mcpServers`.** The open hook no longer asks the daemon for the provider's MCP support: Paseo
  0.21.1 delivers the effective answer with the request. An agent this plugin already provisioned with the server
  (`knownMode: "mcp"`) still answers `true` without reading the field, and every other branch of
  `server/session-open.ts` is unchanged. `needsCapabilityProbe` stays exported because its matrix is unit-tested.
- **Typography from the host.** `client/web.ts` is deleted: no `client/` module reads `localStorage` any more, and the
  Appearance → Interface / Content / Code sizes arrive in `theme.fontSize`. A size change reaches an open screen on its
  next render. UI text inherits the host's own interface-font rule, and the theme carries no font families, so the
  plugin no longer applies a configured code font to paths and code text — those spans inherit the interface font.
- **Subscription cleanup.** The `status-stream` handler is `async`, and 0.21.1 closes a subscription whose `async`
  handler resolves to `undefined`. It now returns `stop`, so the indexer subscription stays open until the client goes
  away.
- **Version and floor.** `requirements.paseo` `>=0.17.0` → `>=0.21.1`: `request.capabilities` is a required field of the
  0.21.1 request. The dev pin moves to `@getpaseo/plugin ^0.21.1`, and `SCRIPT_VERSION` in the standalone installer
  follows the plugin version, as its tag check requires.
- Evidence: `npm run typecheck` exit 0; `npm test` — 61 files, 520 tests passed; `npm run bundle` exit 0.
- Not verified live: the app was not reloaded, so the new typography and the status stream were not observed on screen.
- Linux first: verified on Linux (Node 24.20.0).

## Plugin 0.32.1 — lock file synced for the release build (2026-12-09)

Patch release (0.32.0 → 0.32.1) for the release pipeline only. No plugin behaviour changes.

- **Cause.** `package-lock.json` carried no `esbuild@0.28.2` entry and no `@esbuild/*` platform packages for it, although
  `vite` (pulled in by `vitest`) requires `^0.27.0 || ^0.28.0`. `npm ci` refuses an out-of-sync pair, so the workflow
  failed in step *Install* with `EUSAGE` / `Missing: esbuild@0.28.2 from lock file`. A local `npm ci` with npm 12
  reported success, which is why the gap passed the local checks; the workflow runs Node 22 (npm 10).
- **Fix.** The lock is regenerated with npm 10.9.9 and gains only the missing `esbuild`/`@esbuild` entries (512 added
  lines, no deletions outside the version fields).
- **Verification.** `npm ci --ignore-scripts` from a clean directory with Node 22.23.5 / npm 10.9.9 now resolves the
  whole tree, then `npm run typecheck`, `npm test` (61 files, 520 tests) and `npm run bundle` pass.
- Linux first: verified on Linux.

## Plugin 0.32.0 — actions, panel params, filter preview and quiet fixes (2026-12-09)

Minor release (0.31.28 → 0.32.0): five features on APIs shipped through Paseo 0.20, plus two fixes. No MCP tool, settings
key or settings-schema change; the host floor stays `>=0.17.0` and the dev pin stays `@getpaseo/plugin ^0.20.2`.

- **`params` / `identity` / `tab.setTitle` / `minWidth`.** The workspace panel now registers a `params` schema
  (`{ query?: string }`), an `identity` that keeps one tab per workspace, a tab title that follows the query, and a
  480 px minimum width for the Explorer. An open with `params.query` (a keybinding, a Command Center row or a link)
  retargets the open tab in place: the query lands in the box and runs once, and later typing is untouched. The `revision`
  field makes a repeated delivery observable, so the same query sent twice still runs.
- **Actions and keybindings (`addAction` + `addKeybinding`).** `open` (`Mod+Shift+O`) opens the knowledge-base screen;
  `reindex` (`Mod+Shift+R`) runs `obsidian-bridge.reindex`. Users can rebind both in Settings → Shortcuts. The reindex
  action adds a Command Center row that shows its keys, so the shortcut is discoverable without the settings screen.
- **Filter preview (`obsidian-bridge.preview-filters`).** A new read-only RPC and a "Check filters" action count what the
  include folders and exclude globs on screen keep and drop. The count comes from `previewVaultFilters`, the scanner's own
  bounded walk (5000 files), so the numbers match the next scan; a sample of hidden paths shows which folder a glob
  removed.
- **Watch failure in plain words.** A full inotify table surfaces as `ENOSPC`, which reads like a disk error. The status
  line now names the limit (`fs.inotify.max_user_watches`), the `sysctl` that raises it, and the fact that the reconcile
  timer still updates the index. Any other watch error passes through unchanged.
- **Temp-file hygiene in `obsidian_edit`.** The atomic replace names its temp file with a random suffix, so two edits of
  the same note cannot collide even in the same millisecond, and each edit sweeps temp files of that same note older
  than an hour. Only names this tool produces are removed, and a fresh temp file is never touched.
- **Not tested here:** the panel params, the two keybindings and the new settings action need a running Paseo app;
  they are typechecked and unit-covered only (the filter preview, the wait-error text and the temp sweep have tests).
- Linux first: verified on Linux (Node 24.20.0).

## Plugin 0.31.28 — Paseo 0.20.0 compatibility pass and input hygiene (2026-12-08)

Patch release (0.31.27 → 0.31.28). No new MCP tool, settings key, RPC shape or agent-visible behaviour change.

- **SDK.** The dev pin moves from `@getpaseo/plugin ^0.17.1` to `^0.20.2`; typecheck and the full suite run against it.
  `requirements.paseo` stays `>=0.17.0`: the plugin uses no API newer than 0.17, so the floor describes what it needs
  rather than the version it was tested on.
- **No deprecated API.** Checked against the 0.20.0 declarations: `addHook`, `addScreen`, `addSidebarHeaderItem`,
  `addWorkspacePanel`, `addFilePanel`, `addWorkspaceRowBadgeItem`, `addComposerItem`, `addAttachmentSource`,
  `addSlashCommand`, `addSettingsScreen`, `addCommandCenterItem`, `openScreen`, `useTabState`, `useFileText`,
  `useSubscription` and the `Settings*` components are all current. The deprecated entry points 0.17–0.20 marks
  (`addSidebarView`, `addSidebarFooterItem`, `openPanel`, `context: "workspace"` panel registration, the
  `@getpaseo/plugin/client/react-native` UI re-export) are not used by this plugin.
- **`excludeGlobs` `**` semantics.** A double-star segment followed by a slash now means "at any depth, the root
  included", matching gitignore: `**/secrets.md` matches `secrets.md`, `notes/secrets.md` and `a/b/secrets.md`, and
  `a/**/b` matches `a/b`. Before, the pattern required at least one directory, so the note a user excluded at the vault
  root was indexed, chunked and embedded anyway. The README's Secrets section documents the rule.
- **Empty search.** The knowledge-base screen and the workspace panel used to send `" "` for an empty box, which the RPC
  schema (`trim().min(1)`) rejects; both now answer "Type a word or two to search the vault." without a call.
- **Frontmatter titles.** `appendToNote` collapses a title's control characters and line breaks onto one line (and caps
  it at 200 characters) before writing `title:` — a title containing `\n---` could inject keys or close the block.
- **Dataview fields.** `extractInlineFields` builds a null-prototype record, so a note containing `__proto__:: value` or
  `constructor:: value` yields ordinary fields instead of a `TypeError` that failed the note's whole parse.
- **Watcher limit.** The watched-note flush now applies the scanner's 4 MiB `MAX_NOTE_BYTES` cap before reading, so a
  large attachment renamed to `.md` cannot be read into memory.
- **Event stream origin.** `subscribeEvents` refuses a stream URL whose protocol/host/port differ from the configured
  Local REST API endpoint (a different loopback spelling on the same port is still accepted). The `Authorization` header
  would otherwise be sent to whatever host the endpoint named.
- **MCP robustness.** `handleRequest` rejections are answered with JSON-RPC error `-32603` and logged to stderr; before,
  an unexpected throw was an unhandled rejection, which ends the agent's MCP process.
- Linux first: verified on Linux (Node 24.20.0). macOS and Windows remain development-in-perspective; no run on those
  platforms was performed.

  Deliberately not tested here: the event-stream origin rule needs a live Local REST API endpoint that returns a foreign
  URL, so it is covered by code only, not by a test.

Evidence: `npm run typecheck` exit 0; `npm test` — 59 files, 513 tests passed; `npm run bundle` exit 0.

## Plugin 0.31.27 — standalone defaults and agent registration command (2026-12-01)

Feature release (0.30.27 → 0.31.27). No new MCP tool, settings schema change or RPC change; the Paseo plugin itself behaves
as before. The standalone installation gains two operational pieces.

- `settings.example.json` now lists all 23 runtime settings at their defaults, matching `RuntimeSettings` in
  `shared/settings.ts` / `server/settings-file.ts`. `semanticSearch: false` is the standalone default (no vector builder)
  and intentionally differs from the plugin schema default `true`.
- `obsidian-bridge-register-mcp.sh` is installed and linked as `~/.local/bin/obsidian-bridge-register-mcp`. It registers
  or removes the server in OpenCode, Kilo, Cline and Pi — the same four agents the plugin registers directly — with
  `status|register|unregister [agent ...|all]`. `--bin-dir` / `OBSIDIAN_BRIDGE_BIN_DIR` relocate the link,
  `--no-bin-link` skips it, and uninstall removes only a link pointing at the removed installation.
- Rules and examples live in `AGENT-SETUP.md`; other agents are covered by the registration section added to the
  `obsidian-bridge` skill. Doc fixes: `tools/list` count 41 → 42, two core skills installed by default, and the duplicated
  `settings.example.json` row in the root README removed.
- Linux first: verified on Linux (Node 24.20.0). macOS and Windows remain development-in-perspective.

Evidence: `npm run typecheck` exit 0; `npm test` — suite result recorded in `__status.md`.

## Plugin 0.30.27 — Canvas edge editing and card retargeting (2026-11-30)

Feature release (0.29.27 → 0.30.27). The catalogue grows to 42 tools with `canvas_update_edge`; `canvas_update_node`
gains three optional inputs. No settings key, RPC shape or existing input changes.

- `canvas_update_edge` edits one existing edge by id: `label`, `color`, `from_side`/`to_side`, `from_end`/`to_end`. Only
  the fields passed change; an empty string clears an optional one; an unknown id, an empty patch or an invalid side/end
  is refused before writing. The edge keeps its id and endpoints, so references to it stay valid — remove + add used to
  produce a new id.
- `canvas_update_node` now accepts `file` and `subpath` on a file node and `url` on a link node, without deleting and
  recreating the card: the node id and its edges survive. Wrong-kind arguments are refused with the node's actual type;
  `file`/`url` cannot be empty; `subpath` must start with `#` and an empty string clears it.
- The `obsidian-canvas` skill documents both flows (edit the relationship, retarget the card); the task-first opening from
  0.29.27 is unchanged.
- Linux first: verified on Linux (Node 24.20.0). macOS and Windows remain development-in-perspective.

Evidence: `npm run typecheck` exit 0; `npm test` — 57 files, 498 tests passed.

## Plugin 0.29.27 — Canvas path and removal guards (2026-11-30)

Patch release (0.29.26 → 0.29.27). Tool names, input schemas, settings keys and RPC shapes are unchanged; three
behaviours a live Canvas run exposed are tightened.

- `canvas_remove` validates edge ids as well as node ids. An id that is not in the file is refused with
  `these ids are not edges of <path>: …`, and a mixed call with one unknown id writes nothing. Before this release the
  unknown edge id was accepted, echoed in `removed_edges` and reported as removed.
- `canvas_read` (and every other canvas tool) no longer appends `.canvas` to a file that already has another extension:
  `Notes/Plan.md` answers `'Notes/Plan.md' is not a canvas file … Pass 'Notes/Plan.canvas' …` instead of citing the
  impossible `Notes/Plan.md.canvas`. Extensionless names still get `.canvas`; a dot inside a name (`Roadmap v1.2
  final`) is not treated as an extension.
- Absolute paths are refused by the shared path normaliser: POSIX (`/tmp/board`), Windows drive (`C:\…`, `C:/…`), UNC
  and `~`/`~/…` paths fail with `is an absolute path. Canvas paths are relative to the configured Obsidian directory`.
  Previously the leading slash was stripped, so `/tmp/board` was written as `tmp/board.canvas` inside the vault.
- The `obsidian-canvas` skill now opens with *Do the task, not a tour of the plugin*: content comes from the user's
  prompt, the agent must not read plugin sources/README/`__doc.md`/settings to understand Canvas, `canvas_list` is for
  an unnamed board only, and the workflow ends by reporting the path and node/edge counts. The tool contract sentence
  repeats the instruction.
- Linux first: the guards were verified on Linux (Node 24.20.0). macOS and Windows remain development-in-perspective;
  the Windows/UNC spellings are rejected by string form and no run on those platforms was performed.

Evidence: `npm run typecheck` exit 0; `npm test` — 57 files, 496 tests passed. Live re-check through the installed
0.29.25 MCP bundle is not representative of these edits because the bundle predates them; the cases run in
`tests/canvas.test.ts` against the patched source.

## Plugin 0.29.26 — no config for an agent that is not installed (2026-11-30)

Patch release (0.29.25 → 0.29.26). No tool, input, prompt, settings key or RPC shape change.

- OpenCode and Kilo registration now refuses when the agent's config directory does not exist, instead of creating it.
  The answer is `<Agent> is not installed (<dir> is missing)` — the message Cline and Pi have always returned — and no
  file or directory is written. The settings row for such an agent shows `not detected on this host — install the agent
  first` and its *Register* button is dimmed and disabled.
- A directory the plugin created on an earlier version is not touched: it stays, so the row still reads `detected` and
  *Remove* is the action that cleans up.
- Skill currency is unchanged in code: the installed `SKILL.md` is compared byte for byte with the copy in the checkout
  the plugin runs from, never with the repository. The rule is now documented (`__doc.md` §7) and the *Agent skills*
  card prints the path being compared against, so a copy that was not refreshed after a plugin update is visible as
  `outdated` rather than assumed current.
- Linux first: the refusals were verified on Linux. macOS and Windows remain development-in-perspective; the paths are
  resolved through `os.homedir()`/XDG, but no run on those platforms was performed.

Evidence: `npm run typecheck` exit 0; `npm test` — 57 files, 491 tests passed.

## Plugin 0.29.25 — registration and skills as explicit actions (2026-11-29)

Feature release (0.28.25 → 0.29.25). No tool, input, prompt or agent-instruction change. The integration
switches are removed: the settings screen now has one row per agent and one row per skills root, each with its own
Register/Install, Update and Remove buttons — the layout `memory-flash` uses.

| Agent | MCP row id | Config file | Skills row id | Skills root |
| --- | --- | --- | --- | --- |
| OpenCode | `opencode` | `~/.config/opencode/opencode.json` / `~/.opencode/opencode.json` | `opencode-config`, `opencode-home` | `~/.config/opencode/skills`, `~/.opencode/skills` |
| Kilo | `kilo` | `~/.config/kilo/kilo.jsonc` | `kilo` | `~/.kilo/skills` |
| Cline | `cline` | `~/.cline/data/settings/cline_mcp_settings.json` | `cline` | `~/.cline/skills` |
| Pi | `pi` | `~/.pi/agent/mcp.json` (or `$PI_CODING_AGENT_DIR/mcp.json`) | `pi` | `<agent-dir>/skills` |
| Shared | — | — | `shared` | `~/.agents/skills` |
| Kimi Code CLI | — | — | `kimi` | `$KIMI_CODE_HOME/skills` |
| Qwen Code | — | — | `qwen` | `~/.qwen/skills` |
| Codex CLI | — | — | `codex` | `~/.codex/skills` |
| Claude Code | — | — | `claude` | `~/.claude/skills` |

Compatibility notes:

- Settings schema is now 5. The migration hook keeps every stored value; the schema drops the thirteen removed keys
  (`registerOpencodeMcp`, `registerKiloMcp`, `registerClineMcp`, `registerPiMcp`, `installAgentSkill`, the nine
  `installSkill*`). A stored version-4 document opens normally and needs no manual step.
- Behaviour change: a fresh installation registers nothing on its own. Nothing is written into an agent's config file
  or skills directory until its row is pressed, and *Remove* stays removed — the loader, the settings listener and the
  five-minute check no longer install anything.
- Behaviour change: a drifted entry or skill copy is no longer repaired in the background. Its row reports
  `outdated` and **Update** writes the current entry or repairs the copies.
- `injectIntoAgents` and the agent instruction are unchanged, and the `agent.create.before` / `agent.open.before`
  paths behave as before.
- Linux first: these paths were verified on Linux. macOS and Windows remain development-in-perspective; the code
  resolves them through `os.homedir()`/XDG and `PI_CODING_AGENT_DIR`, but no run on those platforms was performed.

Evidence: `npm run typecheck` exit 0; `npm test` — 57 files, 488 tests passed.

## Plugin 0.28.25 — per-agent registration settings, and Pi (2026-11-29)

Feature release (0.27.25 → 0.28.25). No tool, input or prompt changes; the integration switches become per-agent and
Pi joins the served agents.

| Agent | Registration switch | Config file | Skill switch | Skills root |
| --- | --- | --- | --- | --- |
| OpenCode | `registerOpencodeMcp` | `~/.config/opencode/opencode.json` / `~/.opencode/opencode.json` | `installSkillOpencode` | `~/.config/opencode/skills`, `~/.opencode/skills` |
| Kilo | `registerKiloMcp` (new) | `~/.config/kilo/kilo.jsonc` | `installSkillKilo` | `~/.kilo/skills` |
| Cline | `registerClineMcp` | `~/.cline/data/settings/cline_mcp_settings.json` | `installSkillCline` | `~/.cline/skills` |
| Pi | `registerPiMcp` (new) | `~/.pi/agent/mcp.json` (or `$PI_CODING_AGENT_DIR/mcp.json`) | `installSkillPi` (new) | `<agent-dir>/skills` |
| Shared | — | — | `installSkillShared` | `~/.agents/skills` |
| Kimi Code CLI | — | — | `installSkillKimi` | `$KIMI_CODE_HOME/skills` |
| Qwen Code | — | — | `installSkillQwen` | `~/.qwen/skills` |
| Codex CLI | — | — | `installSkillCodex` | `~/.codex/skills` |
| Claude Code | — | — | `installSkillClaude` | `~/.claude/skills` |

`installAgentSkill` remains the master switch for all skill roots; every agent switch is subordinate to it. A switch
turned off removes only that agent's entry or copies, and the five-minute currency check verifies the enabled roots only.

Compatibility notes:

- Schema version stays 4 — every new key has a default, so existing documents validate without a migration.
- Behaviour change: the old grouped `registerOpencodeMcp` switch also removed the Kilo entry. A user who turned it off
to stay out of Kilo now sees the new `registerKiloMcp` on and must turn it off once.
- An existing `installAgentSkill: false` keeps every root off through the master switch.
- Linux first: the paths above were verified on Linux. macOS and Windows are development-in-perspective; the code
  resolves them through `os.homedir()`/XDG and `PI_CODING_AGENT_DIR`, but no run on those platforms was performed.

Evidence: `npm run typecheck` exit 0; `npx vitest run tests/pi-mcp.test.ts tests/agent-skill.test.ts
tests/settings-migration.test.ts` green (28 tests).

## Plugin 0.27.25 — native Obsidian Canvas (2026-11-25)

Feature release (0.26.25 → 0.27.25). Ten `canvas_*` tools are added and the fifth Agent Skill
(`obsidian-canvas`) ships with them; no existing tool, input or setting changes. The format is implemented
in the plugin — no npm package and no external MCP server is installed for it — following JSON Canvas 1.0
(`jsoncanvas.org/spec/1.0`) and the tool surface the ecosystem converged on
(`@lifeng688/obsidian-canvas-mcp`, `obsidian-cli-mcp`, the `json-canvas` skills).

| Surface | Behaviour |
| --- | --- |
| `canvas_list` | `.canvas` files with node and edge counts; a file that does not parse is listed with its error, not skipped |
| `canvas_read` | `nodes`, `edges` and a text summary (`id`, type, first line, position, size); the summary is windowed by `offset`/`limit` and says so |
| `canvas_create` | creates a `.canvas` with optional `nodes`/`edges`; ids are generated; an existing file needs `overwrite: true` |
| `canvas_add_node` | `text`/`file`/`link`/`group` node with Obsidian's default sizes; without `x`/`y` it is placed beside the existing nodes |
| `canvas_add_edge` | `from` → `to` by id, optional `label`, sides and ends; an identical edge answers with its id instead of duplicating (`allow_duplicate` overrides) |
| `canvas_update_node` | partial update of text, label, colour, position and size |
| `canvas_remove` | removes nodes/edges atomically; a node takes its incident edges, and the result lists them |
| `canvas_layout` | `grid`, `roadmap` (edge order) or `hub`; only `x`/`y` change, so z-order and ids stay |
| `canvas_from_markdown` | headings and list items become cards connected to their parent; `source` reads a vault note |
| `canvas_to_markdown` | a canvas as a bullet outline; read-only |
| safety | the same vault boundary (symlinked escapes included), `readOnly` and `maxWriteChars`; dot paths, `..`, `__history` and `_archive` are refused |
| fidelity | tab indentation and a trailing newline like Obsidian; fields the model does not know are preserved on write; a malformed file names the offending node or edge |

Not included, stated as a limit: `.canvas` files are not indexed, so `obsidian_search` does not return a board
(it is the roadmap item). The tools are MCP tools; the attached `obsidian_bridge_*` set for providers without
MCP support is unchanged.

Evidence: `npm run typecheck` exit 0; full `npm test` green (`tests/canvas.test.ts` covers the format, the
boundary, the full create → add → connect → update → remove flow, layouts, Markdown both ways, `readOnly` and
field preservation).

## Plugin 0.26.25 — strict-first retrieval, a working semantic pass, a sticky skills root (2026-11-25)

Bugfix release (0.26.23 → 0.26.25). No tool is added or removed; `obsidian_search` gains one optional hit field and
two signal names, and a query that used to be answered by a single shared word is now answered by the note that
contains every word. 0.26.25 adds the third finding of the same live update run: the installer now records the
skills root in `install.json` and reuses it on a plain update, so an installation made with `--skills-dir` no longer
gets a second copy in the default root while the first stays behind (and out of `--uninstall`'s reach). An explicit
`--skills-dir` still overrides the recorded value; installations written by 0.26.24 and earlier have no such field
and keep the default.

| Surface | Behaviour |
| --- | --- |
| `obsidian_search` ranking | the FTS5 pass joins the query tokens with `AND`; a long note that shares one word no longer outranks a short note that matches all of them |
| `obsidian_search` recall | the `OR` pass runs only when the strict pass found fewer than three notes (and fewer than `limit`), and only for notes the strict pass did not return. It is reported as the `chunks-or` / `titles-or` signal |
| `obsidian_search` hits | a hit that only the recall pass matched carries `weakMatch: true`, and is rendered as `[weak: not every word]`. When every hit on the page is weak, `note` says that no note contains every query word |
| semantic query | `@huggingface/transformers` resolves to its CommonJS build (`transformers.node.cjs`); `import()` of that file exposes the API under `default` only, so `pipeline` was `undefined` and every query failed with "transformers.pipeline is not a function". The provider now unwraps `default` |
| installer update | `install.json` gains `skillsDir`; an update without `--skills-dir` replaces the skills in the recorded root instead of installing them into `~/.agents/skills` again, and `--uninstall` removes them from there |

Measured on the live Paseo installation (Linux, Node 24.20.0, plugin 0.26.24 after `paseo plugin update` + `reload`):
`obsidian_status` reports `embedding.state: "done"`, `embedded 2931/2931`, `stale 0`; `obsidian_search` on
`"how does the queue design handle retries"` reports `semantic.used: true` with signals `chunks`, `titles`, `semantic`.
The defect query `"Kilo standalone 7734"` (no note carries those words) now answers only weak matches instead of
ranking a journal that shares the word "kilo" first as a normal hit.

Installer update, measured in a scratch home: 0.26.23 installed with `--skills-dir /tmp/ob-upd-skills`, then updated to the
new tag without that flag — the version and `ref` moved to the tag, `vaultPath` and a hand-set `semanticSearch: true`
survived, the opt-in planning skills stayed installed, and the skills were written to the recorded root. `--dry-run`
printed the same planned root, `--version 0.26.99` exited 1 with the tag-not-found message, and `--uninstall` removed the
installation and the four marked skill directories.

Evidence: `npm run typecheck` exit 0; full `npm test` green (`tests/search.test.ts` covers the strict pass, the
suppressed top-up and the all-weak page; `tests/installer.test.ts` covers the recorded skills root on update and
uninstall).

## Plugin 0.26.23 — planning readability and semantic availability (2026-11-24)

Bugfix release (0.26.22 → 0.26.23). No tool is added or removed; four inputs gain a documented `null` form, four outputs
gain a field, and the generated note body gains an opening. Everything below comes from the live planning test of
0.26.22 (`obsidian-bridge-live-test-report.md`).

| Surface | Behaviour |
| --- | --- |
| `brief`, `payload` (`plan_update_node`) | the schema accepts `null` (`type: ["object", "null"]`), so a client no longer drops it before the call; the field is then deleted from the frontmatter, which is what 0.26.22 already did once a `null` reached the handler |
| `plan` (`plan_goal`) | same `null` form, so "clear the steps" reaches the tool |
| `plan_read` overview | `documents` counts the projects the answer returns; a `project` filter no longer reports the whole planning root (D3). `plan_scope.documents` is unchanged and documented as the whole root |
| `plan_read` node | new `materialized` (the trunk an approved goal was materialised into), so a goal can be followed from the goal itself (D9) |
| note body | generated bodies open with `# <name>` and the description paragraph before `## Влияния`; snapshots already wrote the title, so the live file is no longer less readable than its history (D4). `plan_validate` compares from the first generated section, so files written by 0.26.22 are not reported as divergent |
| `## Блокировки` | lists `blocked_by` and `blocks`, so an incident shows the leaves it blocks instead of `—` (D10) |
| `plan_read.notes` | the empty-section placeholder `—` is returned as `""`, not as text an agent could mistake for a note (D6) |
| `plan_history` | each entry carries `kind`, `restorable` and `restore_blocked`, and the list carries `kind`/`restorable_count`: a snapshot taken under another kind is readable but not restorable, and now says so before `plan_restore` refuses it (D5) |
| `plan_create_node` | a path below a leaf answers "'…' is a leaf and cannot have children" instead of "would have no parent" (D11) |
| semantic status | `obsidian_status.embedding.state` is `unavailable` (already in the schema) when the installation cannot load `@huggingface/transformers`, with the remedy in `error`; the index being complete no longer reports `done` for a copy that cannot embed a query (D1) |
| semantic resolution | the package is looked up from the plugin checkout (`plugins.obsidian-bridge.path` in `config.json`) before the bundle's own directory and loaded by absolute path, so the stable copy agents launch no longer fails just because it has no `node_modules` beside it (D1) |
| vector counters | `embedded`/`stale` count vectors joined to a live chunk, and the embedding worker drops orphan vectors, so `embedded` can no longer exceed `chunks` (D1) |

Not changed, stated as a limit: the archived subtree's root keeps its `parent` link while the live parent no longer lists
it in `children` (D8, documented archive behaviour), and the Obsidian Local REST API enrichment can still answer 404
for a note that exists (D7, environment). Existing notes with an incident `blocks` list or a hand-edited body are
reported by `plan_validate` as `body_divergence` until their next tool write re-renders them — that is the validator
doing its job, not a lost change.

Evidence (Linux, Node 24.20.0): `npm run typecheck` exit 0; full `npm test` green.

## Plugin 0.26.22 — removing the agent integration (2026-11-24)

Feature release (0.25.22 → 0.26.22). No MCP tool, input or setting is added or changed; the settings screen gains one
removal action and the Installation card can now undo everything it reports.

| Surface | Behaviour |
| --- | --- |
| new RPC | `obsidian-bridge.remove-agent-integration` removes the OpenCode, Kilo and Cline MCP registrations, the four installed skill directories and the saved MCP server of the agents this plugin created; it answers `{ ok, removed, errors, status }`, so the screen refreshes in one round trip |
| ownership | an entry is removed when it carries the plugin's name **or** its launch points into `$PASEO_HOME/plugins/obsidian-bridge`, so an entry left under an old name by a renamed server is still found; a foreign server under another name is never removed |
| skills | a directory is removed when its name is one of the shipped skills **or** its `SKILL.md` carries `<!-- installed-by: obsidian-bridge -->`, so a renamed skill is still found; a skill without the marker is untouched |
| saved agents | `config.mcpServers` in `$PASEO_HOME/agents/<workspace>/<agentId>.json` loses the plugin's entry; every other key, server and metadata stays; an unparseable record is skipped, a write failure is reported |
| switches | the screen turns `injectIntoAgents`, `registerOpencodeMcp`, `registerClineMcp` and `installAgentSkill` off in the same step, so the loader, the settings listener and the five-minute check do not install the entries again |
| confirmation | the action takes two presses (`Press again to remove`), and reports how many items were removed or which ones failed |

Limitation, stated in the documentation: the record is the file Paseo reads on the next open. Paseo keeps a live
agent's configuration in memory, so a later save from the daemon can write the entry back; a running session keeps the
tools it already started with until it is reopened.

Evidence (Linux, Node 24.20.0): `npm run typecheck` exit 0; full `npm test` green; `tests/agent-integration-remove.test.ts`
covers removal from all three config files, a renamed skill and a renamed server entry, preservation of foreign entries,
idempotence and the untouched unparseable record.

## Plugin 0.25.22 — standalone installation hardening (2026-11-23)

Feature/bugfix release (0.24.22 → 0.25.22). The Paseo plugin, the 31 MCP tool names and their inputs are unchanged; the
standalone installer, its settings surface, the skill names and the server's standalone-only behaviour change.

| Change | Behaviour |
| --- | --- |
| installer exit status | `--dry-run` and `--uninstall` now exit 0 on success; the EXIT trap no longer returns the status of an empty variable |
| explicit source | `--source` conflicts with `--ref`/`--version`; `--version`/`--ref` skip checkout autodetection and build the requested ref |
| uninstall safety | requires `install.json` (or `--force`), canonicalises the path, refuses `/`, `$HOME`, ancestors of `$HOME`, the skills root and a vault; install refuses a non-empty foreign directory without `--force` |
| settings | atomic write, always `0600`, foreign file backed up; `semanticSearch` is preserved on update and only defaults to `false` in a new standalone file; settings are re-read per request |
| skills | `obsidian-bridge` by default; planning skills are `obsidian-planning-{create,execute,review}` and opt-in with `--with-planning-skills`; `installed-skills.txt` records them and uninstall removes only marked copies; legacy `planning-*` needs `--force` |
| semantic | no `--with-semantic`: the standalone server is lexical + graph and rejects the flag; `--no-semantic` is accepted for older scripts |
| paths | `OBSIDIAN_BRIDGE_HOME` expands `~`; `--dir`/`--skills-dir` are absolute; standalone detection is resolved once through `realpath` |
| freshness | automatic scan only standalone, bounded by `indexRefreshSeconds` (default 15) / `OBSIDIAN_INDEX_REFRESH_SECONDS` |
| search paging | `offset` beyond the last hit answers with a paging message instead of "No notes matched" |
| build | exact build-tool versions, `--ignore-scripts`; `install.json` is written last |
| archive | ships `settings.example.json`; the archive still needs a manual `settings.json` and does not copy skills into `~/.agents/skills` |

The four skill directories in the repository were renamed from `planning-*` to `obsidian-planning-*`; the Paseo plugin
installs the new names and leaves existing generic `planning-*` copies untouched. Existing Paseo installations keep
working, but the old skill directories are not removed automatically.

Evidence (Linux, Node 24.20.0): `npm run typecheck` exit 0; `npm test` 52 suites / 440 tests pass, including
`tests/installer.test.ts`; `bash -n obsidian-bridge-install.sh` exit 0.

## Plugin 0.24.22 — no machine-specific home paths in the sources (2026-11-23)

Bugfix release (0.24.21 → 0.24.22). No plugin behaviour, tool or setting changed: one test was neutralised, one UI
placeholder now uses `~/`, and a guard test was added.

Every home directory the plugin touches is resolved at run time — `os.homedir()`, `$HOME`, `$PASEO_HOME`,
`$OBSIDIAN_BRIDGE_HOME`, or a `~/…` value handed to `resolveVaultRoot`. Nothing in `server/`, `shared/` or `client/`
named a user's home, but the settings screen still showed `/home/you/.obsidian/Main/Paseo` as a placeholder, which read
as an example of a literal path rather than of the `~` form the field also accepts.

| Change | Behaviour |
| --- | --- |
| `tests/no-hardcoded-home.test.ts` | fails on any `/home/<name>` literal in `server/`, `shared/`, `client/`, reporting file, line and match; a second case feeds the detector a literal, an `os.homedir()` call and a `~/…` value so the test cannot pass by matching nothing |
| `tests/plan-import.test.ts` | the export fixture uses `/home/user/projects/helios` instead of the developer's home |
| settings screen | the vault-path placeholder is `~/.obsidian/Main/Paseo` |

The guard covers the bundled code only: fixtures, documentation and the installer (which uses `${HOME}`) are out of scope.

Evidence (Linux, Node 24.20.0): `bash -n obsidian-bridge-install.sh` exit 0, `npm run typecheck` exit 0, `npm test`
51 suites / 429 tests pass.

## Plugin 0.24.21 — the installer installs the release it belongs to (2026-11-23)

Feature release (0.23.21 → 0.24.21). The plugin, the server and every MCP tool are unchanged; only
`obsidian-bridge-install.sh` and the release workflow change.

`curl …/obsidian-bridge@<tag>/…/obsidian-bridge-install.sh | bash` used to build `main` and record `"ref":"main"`,
because a piped script cannot see the URL it came from. The build was correct only while `main` was the release; from an
older tag it would have installed newer code, and `install.json` described neither the tag the user chose nor the code
that was built.

| Change | Behaviour |
| --- | --- |
| `SCRIPT_VERSION` in the installer | the installer names its own release, so the default source is `obsidian-bridge@$SCRIPT_VERSION` instead of `main`; the header and the summary print `Release: <ref>` |
| `install.json` | `ref` records the tag that was built, `local` for a working tree (`--source` or the script inside a checkout), or the explicit `--ref`/`--version` value |
| tag/version guard | with the default ref, a downloaded source whose `package.json` disagrees with `SCRIPT_VERSION` is refused with the version it found, instead of installing quietly |
| missing tag | a `curl | bash` from `main` before the version is tagged fails at the download and suggests `--ref main` rather than silently falling back |
| workflow | new step `Check the installer names the released version`: a tag whose installer carries another `SCRIPT_VERSION` is not published |
| `--help` | states that the default ref is the release the script belongs to, not `main` |

Unchanged: `--version` and `--ref` behave as before, and a local checkout still builds the working tree (it now records
`ref: "local"` instead of `"main"`).

Evidence (Linux, Node 24.20.0): `bash -n` exit 0. The documented `curl | bash` from the tag URL
`…/obsidian-bridge@0.24.21/…` installed into `/tmp/ob-tag-home` with `--no-semantic`: exit 0, `install.json` =
`{"version":"0.24.21","ref":"obsidian-bridge@0.24.21","installedAt":…,"semantic":false}`, the server answered
`initialize` with version 0.24.21 and 31 tools, and `obsidian_search` found a note. `--ref` and `--dry-run` were rerun to
confirm they still override and only print the plan. The workflow on tag `obsidian-bridge@0.24.21` passed and published
the release, including the new installer step.

## Plugin 0.23.21 — host-independent OpenCode/Kilo config tests (2026-11-23)

Bugfix release (0.23.20 → 0.23.21). No plugin or server code changed; one test file became self-contained.

The 0.23.20 run reached the test step and failed two cases of `tests/opencode-mcp.test.ts`
(`configStatus().upToDate` expected `true`, received `false`). The launch command is resolved from
`$PASEO_HOME/config.json` → `plugins.obsidian-bridge.path` → `dist/mcp-server.js`, and `upToDate` also requires that
file to exist. On this workstation `~/.paseo/config.json` names the repository and the bundle is built, so the cases
passed by accident; a runner has no Paseo home, the fallback path does not exist, and `upToDate` is `false`.

| Change | Behaviour |
| --- | --- |
| `tests/opencode-mcp.test.ts` | `beforeEach` writes a temporary `$PASEO_HOME` whose `config.json` points at a temporary checkout with a real `dist/mcp-server.js`, and restores `PASEO_HOME` in `afterEach`. The case now describes the launch command instead of inheriting it |

Evidence (Linux, Node 24.20.0): with `~/.paseo/config.json` moved aside and `PASEO_HOME` unset — the runner's situation —
`tests/opencode-mcp.test.ts` passes (7/7), and the full suite passes again (49 suites / 425 tests) with the real home
restored afterwards.

The tag `obsidian-bridge@0.23.21` run then passed all eleven workflow steps and published GitHub Release
`obsidian-bridge@0.23.21`: `obsidian-bridge-mcp-0.23.21.tar.gz`, `obsidian-bridge-install.sh` and `SHA256SUMS` (both
checksums verified after download; the archive carries `install.json` with version 0.23.21). The documented `curl | bash`
install was also run end to end from the tag URL: exit 0, and the installed server answered `initialize`
(`2025-06-18`, version 0.23.21, 31 tools) and found a note through `obsidian_search` without any Paseo home.

## Plugin 0.23.20 — release workflow install fix (2026-11-23)

Bugfix release (0.23.19 → 0.23.20). No plugin or server code changed.

The 0.23.19 run got past the lockfile check and then failed inside `npm ci`: the postinstall of
`onnxruntime-node@1.21.0` (an optional path of `@huggingface/transformers`) found no `nvcc`, assumed CUDA 12 and tried to
download `onnxruntime-linux-x64-gpu-1.21.0.tgz`, which answers 404, so the whole install exited 1. This never showed up
locally because the workstation's npm 12 blocks install scripts by default.

| Change | Behaviour |
| --- | --- |
| workflow `Install` step | `npm ci --ignore-scripts`. No tool, test or bundle step needs a native runtime binary; `esbuild` resolves its binary from the platform package, so the bundler and vitest work without scripts |
| version | 0.23.20, so the tag matches `package.json` |

Evidence: a clean clone of the repository, `npx npm@10 ci --ignore-scripts` exit 0, then `npm run typecheck` exit 0, the
bundle script written (`dist/mcp-server.js` 1.4 MB, `embed-worker.js` 287 KB), and `npm test` **49 suites / 425 tests**
pass — the same numbers as under the workstation's npm 12 install.

## Plugin 0.23.19 — release workflow lockfile fix (2026-11-23)

Bugfix release (0.23.18 → 0.23.19). No plugin or server code changed: settings schema, the MCP catalogue (31 tools),
every tool input and the host floor are as in 0.23.18.

The first tag run of `.github/workflows/release-obsidian-bridge.yml` failed at its `Install` step with
`npm error code EUSAGE … Missing: esbuild@0.28.2 from lock file`. `package-lock.json` was stale: the locked
`vitest@4.1.12` resolves `vite@8.3.8`, whose `esbuild` peer range is `^0.27.0 || ^0.28.0`, while the lock still carried
only the root `esbuild@0.25.12` and no nested 0.28 entry. npm 12 (this workstation) installs such a tree anyway; npm 10,
which Node 22 ships in CI, validates the tree and refuses.

| Change | Behaviour |
| --- | --- |
| `package-lock.json` | regenerated with npm 10. `npx npm@10 ci --dry-run` now exits 0; the added packages are the `esbuild@0.28.2` binary set that `vite@8.3.8` needs |
| version | 0.23.19, so the new tag matches `package.json` again |

Evidence (Linux, Node 24.20.0): `npx npm@10 ci --dry-run` exit 0 (was the CI error above); `npx npm@10 install
--package-lock-only` exit 0. That run then failed one step later inside the same `npm ci`, which is what 0.23.20 fixes.

## Plugin 0.23.18 — standalone MCP installation (2026-11-23)

Feature release (0.22.18 → 0.23.18). The MCP server now also installs **without Paseo**, through
`obsidian-bridge-install.sh`, into `~/.agents/obsidian-bridge-mcp`. No Paseo API is used by that path, so the host floor
and the SDK pin are unchanged; settings schema version 4, the MCP tool catalogue (31 tools) and every tool input are
unchanged.

| Change | Behaviour |
| --- | --- |
| `OBSIDIAN_BRIDGE_HOME` (0.23.18) | new root for a standalone installation: settings (`settings.json`), per-vault indexes (`data/vaults/<hash>/index.db`), model cache (`data/models/`) and plan locks (`data/locks/`). Unset, every path is exactly the Paseo one. A bundle that sits next to `install.json` is recognised by its own path, so the client block needs no variable |
| stable-entry refresh | skipped when the server runs standalone; it used to write `$PASEO_HOME/plugins/obsidian-bridge/mcp-server.js` from a process that has no Paseo checkout, creating a `~/.paseo` tree on a machine that has none |
| index freshness | `obsidian_search` runs an incremental `scanVault` when `last_scan_ms` is older than 15 s (or absent) and adds `index: {lastScanAt, scannedNow, notes, hint}` to its answer. Under Paseo the watcher already keeps the index current, so the scan is normally skipped. A note added after the last scan is now found instead of `No notes matched` |
| semantic guard | a query is embedded only when the vault has vectors (`embedded > 0`). Without the embedding stack a standalone search stays lexical and says so in `semantic.note`, instead of downloading the model for a signal it cannot use |
| protocol negotiation | `initialize` echoes the client's revision when it is `2024-11-05`, `2025-03-26` or `2025-06-18`, and answers `2024-11-05` otherwise. The transport and tool surface are identical in all three |
| standalone instructions | the `initialize` instructions gain one paragraph naming the settings file when the server runs standalone |
| refusals | an unconfigured vault names `settings.json`/`--vault` instead of a Paseo settings screen when standalone |

New files: `obsidian-bridge-install.sh` (the installer), `AGENT-SETUP.md` (agent-facing setup document),
`.github/workflows/release-obsidian-bridge.yml` (tag → release with prebuilt archive and `SHA256SUMS`). The documented
Node floor rises to `>= 22.13`, which is where `node:sqlite` needs no flag — the code never required 22.5, the docs did.

Evidence (Linux, Node 24.20.0): `npm run typecheck` exit 0; `npm test` **49 suites / 425 tests** pass, including the new
`tests/standalone-paths.test.ts` and the updated semantic-fallback case. The installer was run end to end into
`/tmp/ob-test-home` with `--vault` and a temporary skills root: the bundle built (20 MB of build tools, 1.8 MB installed),
the settings file was written `0600` with the `writtenBy` marker, and four skills were copied. A real stdio session with
**no `OBSIDIAN_BRIDGE_HOME`** (home inferred from `install.json`) answered `initialize` (echoing `2025-06-18`, version
`0.23.18`), listed 31 tools, read the vault from the installation's `settings.json`, auto-scanned on the first search
(`scannedNow: true`, one note found) and explained an empty result. `~/.paseo` was not written.

**Not checked:** the `curl | bash` path (the installer was exercised from a local checkout), a real model download
(`--with-semantic` installs the stack but no search was run with it), and the GitHub Actions workflow (the YAML has not
run on GitHub; its steps mirror the local commands above). macOS and Windows remain future work, as before.

## Plugin 0.22.18 — instructions, tab state, file panel, badge and slash command (2026-11-22)

Feature release (0.21.18 → 0.22.18) adopting the 0.17.x plugin surface this plugin can use. **Host floor rises to
`>=0.17.0`** because `agent.open.before` now returns `appendSystemPrompt`, a 0.17 field that a 0.16 daemon rejects; the SDK
dev pin stays `@getpaseo/plugin ^0.17.1` (verified on 0.17.3). Settings schema stays version 4 (one new key with a
default), the MCP catalogue and every tool input are unchanged.

| Change | Behaviour |
| --- | --- |
| agent instruction (0.22.18) | `agent.open.before` appends one instruction when the open leaves the agent a working vault surface — MCP injection, attached fallback tools, a provider config file, a saved server, or `reason: create` — and `purpose` is not `history`. Text is the new `agentInstructions` setting (max 2000, empty switches it off); `{server}` is replaced with `obsidian-bridge` for the MCP server and `obsidian_bridge` for the attached tools, so the tool names match the transport. Never saved on the agent, never contains a secret |
| injection switch honoured on open | the open hook now reads `injectIntoAgents` from the host store; previously it treated "settings readable" as "on". Off now stands both hooks down consistently |
| workspace panel keeps its state | `useTabState` persists the query and the previewed note path across tab switches; the preview text is re-read from the index when the tab returns |
| Markdown file panel | `addFilePanel` registers `obsidian-note` for `.md` and `.markdown`: an opened note becomes a read-only Paseo file tab rendered by `Markdown`, with its path and requested line range in the header. Editing stays in Obsidian or `obsidian_edit` |
| workspace row badge | `addWorkspaceRowBadgeItem` renders `Indexing` while a scan runs and `Obsidian error` on a failed index; a healthy idle vault renders nothing |
| `/obsidian <query>` | `addSlashCommand` (workspace context) opens the knowledge-base screen with the query and runs the search once |

Known limits: the file panel claims every `.md`/`.markdown` file Paseo opens, not only notes inside the configured vault (it is
a plain read-only Markdown view either way). The badge holds one `status-stream` subscription per workspace row, and the
slash command needs a workspace context. The instruction is not added on the very first turn of an agent created through
`saved configuration` when the agent record is not written yet; the next open carries it.

Evidence: `npm run typecheck` exit 0; `npm test` **48 suites / 423 tests** pass, including the new
`tests/agent-instructions.test.ts` (rendering for both prefixes, the gating matrix, setting default and empty value).
`pretest` rebuilt `dist/mcp-server.js`. **Not live-checked:** the Paseo daemon is not running on this machine, so the
instruction round-trip, the file panel, the badge, the slash command and the persisted panel state were not observed in a
running app. Linux remains the primary target; macOS and Windows remain future work.

## Plugin 0.21.18 — Paseo 0.17.1 compatibility pass (2026-11-22)

Patch release (0.21.17 → 0.21.18). The [0.17.1 release notes](https://github.com/getpaseo/paseo/releases/tag/v0.17.1)
were reviewed change by change, the plugin was typechecked and tested against the current SDK, and every Paseo API call in
it was checked against the SDK's `@deprecated` markers. **No deprecated method or function is used, so nothing had to be
replaced.** The only change is the dev pin `@getpaseo/plugin ^0.16.0` → `^0.17.1` (resolved and verified on **0.17.3**,
the installed Paseo CLI); the host floor stays `>=0.15.0`, because the plugin uses no 0.17-only API. Tool catalogue,
settings schema version, MCP server and every tool input are unchanged.

### Deprecation audit (SDK 0.17.3)

| Deprecated API | State in the plugin |
| --- | --- |
| `server.before(name, …)` | not used — both hooks register through `server.addHook("agent.create.before")` / `("agent.open.before")` |
| `server.on(name, …)` with legacy event names (`agent.created`, `agent.session_open`, …) | not used — no event-style lifecycle registration at all |
| `client.addSurface` | not used — `client.addScreen` |
| `client.addSidebarItem` | not used — `client.addSidebarHeaderItem` with a `PluginSidebarItemProps` component |
| `client.openSurface` | not used — `openScreen({ screenId })` in the sidebar item and both Command Center entries |
| `PluginWorkspacePanelContribution.context` | not used — `addWorkspacePanel` passes no `context`, and the component does not read the deprecated `context` prop |
| `SettingsGroup` | not used — the settings screen imports `SettingsSection` |
| `@getpaseo/plugin/client/react-native` | not used — UI imports come from `@getpaseo/plugin/client/ui`; `react-native` primitives are imported from the `react-native` package itself |
| provider `options` / `settings` deprecations | not applicable — the plugin registers no provider |

### 0.17.1 changes and their impact here

| 0.17.1 change | Impact |
| --- | --- |
| **Plugin agent instructions** (`appendSystemPrompt` on `agent.open.before`, #9781) | not used yet; an additive opportunity — the plugin already decides on every open whether the agent actually gets the server |
| **`focusHost` navigation option** (#5574) | none — the plugin opens screens, not agents or workspaces, so there is no destination to focus |
| **Plugin control of worktree creation, removal and restoration** (#10278) | none — the plugin does not create or manage worktrees |
| Fixed plugin screens and settings failing to use plugin state hooks (#10049) | no code change; relevant only if the plugin adopts state. `PluginScreenProps` still has no `tab` in 0.17.3, so `useTabState` remains usable from a panel (`PluginWorkspacePanelProps.tab`), not from the screen or the settings screen |
| Fixed plugin agents failing to reopen after their provider closes the session (#10153), Antigravity approvals/history, provider updates and quota views | host-side fixes; the plugin's `agent.open.before` path benefits without a change |

The 0.16.0 contract this plugin relies on is unchanged: `agent.open.before` may still change only `env`, `tools` and
`mcpServers`, and the OpenCode shared-service guard around config-file registration is still required.

Evidence: `npm run typecheck` (three-project `tsc -b`) exit 0 against SDK **0.17.3**; `npm test` **47 suites / 414 tests**
pass, `pretest` rebuilt `dist/mcp-server.js`. **Not live-checked:** the Paseo daemon on this machine is not running
(`paseo plugin ls` answers "Daemon is not running"), so the plugin was not reloaded on a 0.17.1+ host in this pass and no
settings screen or tool was exercised in a running app. Linux remains the primary target; macOS and Windows remain
future work.

## Plugin 0.21.15 — fixes from the second live plan test (2026-11-20)

Patch release (0.21.14 → 0.21.15). A second full plan (71 live nodes) was written through the installed `plan_*` tools on
a real vault; the deviations below were reproduced in tests. No Paseo API change: SDK `@getpaseo/plugin ^0.16.0`, host
floor `>=0.15.0`, settings schema version 4, MCP catalogue and every existing tool input are unchanged. `plan_read`
additionally returns `notes`, and `plan_validate` gains the `growth_incomplete` rule.

| Finding | Behaviour after the fix |
| --- | --- |
| `plan_move_node` reported `ok: true, action: "resumed"` for a source that never existed, journaled `op:start`/`op:done` and bumped the destination revision | a missing source is refused with `is not a plan node` unless the same `op_id` already has an `op:start` marker; nothing is journaled and no revision moves. Passing a branching node's folder as `to` for a leaf now answers that `to` must be the new leaf file path |
| `plan_update_node` could not change only `## Заметки` | `notes` counts as a change on its own and appears in the "Nothing to update" hint |
| a snapshot did not keep `## Заметки`, so a restore mixed snapshot fields with live notes | snapshots store the notes section; `plan_restore` writes it back with the rest of the content |
| `plan_history` returned `count: 0` for a branching node's folder path | it uses the same resolver as `plan_read`/`plan_restore`; an unknown node is refused with suggestions instead of zero |
| `plan_validate` reported the plugin's own `_journal.md` as `not_a_plan`, attributed issues to `Projects` and let the project filter hide them | the journal is not a skipped document; `project` is the first folder under `planRoot`, so the filter keeps real issues. A `done` growth record with pending/in-progress steps is reported as `growth_incomplete` |
| `plan_read` ignored `project` in the overview and omitted notes; the overview hid approved goals | the overview honours `project` (an unknown project is an error) and lists `proposed` **and** `approved` goals; a node result carries `notes` |
| `plan_archive_node` left `parent`/`children`/`influences` inside the archived subtree pointing at live paths | every internal link is rewritten to the archived address; the archived root is marked `archived` in the same pass |
| influence edges cached the target's `version`/`revision` and went stale | new and updated edges carry no counters; `plan_read` reports the target's current counters, and legacy cached fields are dropped on update |
| search served paths of archived/renamed notes until a manual `obsidian_index` | a watcher event for a directory, a delete or a path in `_archive`/`__history` schedules a debounced reconciliation; the per-file flush drops a note that moved into a system folder |
| `plan_create_node` accepted `path: "<project>/<project>"` for a root and created a nested project | a root must be a single project folder (`<project>` → `<project>/<project>.md`) |

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 397 tests** pass, including new cases for the phantom
move, a leaf's folder destination, notes-only updates, notes in snapshots/restore, folder-path history, the overview
filter and approved goals, `notes` in `plan_read`, archived internal links, the journal exclusion, project attribution,
`growth_incomplete` and the canonical root path. The indexer change is covered by the existing scan tests; the watcher
path itself is not exercised by an automated test. Not deployed and not exercised against a live Paseo daemon or
Obsidian application in this pass; Linux is the target platform, macOS and Windows remain future work.

## Plugin 0.21.14 — fixes from the live plan test (2026-11-19)

Patch release (0.21.13 → 0.21.14). A 57-document plan was written through `plan_*` on a real vault and its failures were
reproduced in tests. No Paseo API change: SDK `@getpaseo/plugin ^0.16.0`, host floor `>=0.15.0`, settings schema version
4, MCP catalogue and every tool input are unchanged.

| Finding | Behaviour after the fix |
| --- | --- |
| `plan_approve_goal` put leaves directly under a trunk | approval writes root → trunk → branch (`steps`) → leaves; `materialized` points at the trunk, and `plan_validate` no longer reports `invalid_parent_kind` after a normal approval |
| `plan_archive_node` moved the parent folder after a kind change | the archive path comes from the node's own slug (`<project>/_archive/<slug>/<slug>.md`); a node whose kind and folder disagree is refused before the rename, so siblings and their `__history` stay in the live tree; a leaf gets its own archive folder |
| a kind change left the file and tags at the old layout | a leaf ↔ branching change moves the file, its snapshots (rewriting `snapshot_of`) and every link to it (`parent`, `children`, `influences`, `blocked_by`, `blocks`, `materialized`, `goal`); `tags` follow `plan/<kind>`; `plan_validate` gains `layout_mismatch` and `kind_tag_mismatch` |
| `obsidian_read` lost nested frontmatter | YAML is parsed as a mapping (nested `brief`, `plan`, `influences` preserved); a rejected document falls back to the flat reader. `plan_read` returns `formal_text`, `plan`, `brief`, `payload`, `tags`, and a goal's `description` falls back to `formal_text` |
| `obsidian_outline` returned `links: []` for a fresh plan note | outgoing links fall back to the note's own parsed body while the index has not flushed it; a `404` from Obsidian's metadata cache for a just-created note is still reported as `enrichmentError`, but it no longer erases the links |
| `obsidian_index` failed with `UNIQUE constraint failed: embeddings.chunk_id` | carried vectors are deduplicated per model and upserted, so repeated chunk text in one note cannot insert two rows for one new chunk id |
| `plan_search` returned nodes with no lexical match | a hit that contains none of the query words is dropped and counted as `unmatched` |
| docs vs implementation | a snapshot is refused only when its `kind` differs from the live node's; `planning_available` means the directory resolves, an empty tree is `empty: true, reason: null` |

An archive still leaves incoming links dangling by design; `plan_validate` reports them as `unresolved_link`.

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 386 tests** pass, including new cases for nested
frontmatter, the approval layout, kind-change migration, the archive layout refusal, both new validation rules, goal
fields in `plan_read` and the duplicate-chunk reindex. Not deployed and not exercised against a live Paseo daemon or
Obsidian application in this pass; symlink and layout behaviour was verified on Linux. macOS and Windows remain future
work.

## Plugin 0.21.13 — planning folder check and create in the settings screen (2026-11-19)

Feature release (0.20.13 → 0.21.13). No Paseo API change: SDK `@getpaseo/plugin ^0.16.0`, host floor `>=0.15.0`, settings
schema version 4, MCP catalogue and every tool input are unchanged. This is a UI + RPC addition only.

| Change | Behaviour |
| --- | --- |
| settings screen | "Planning directory" gains **Check folder** and **Create folder**, with the result shown in the section and cleared when the field changes |
| RPC `obsidian-bridge.plan-directory` | input `{ path?, create? }`, output `{ folder, absolute, exists, isDirectory, created, error }`; without `path` it uses the saved setting, with an empty setting it uses `Projects` |
| creation | `mkdir -p` for the configured folder only, and only on an explicit click; checking is read-only. The per-project subfolder stays the business of `plan_*` |
| boundary | `normalizeRoleDir` then `resolveInsideVault`, so `..`, absolute paths, `.obsidian` and a symlinked parent that leads out of the configured directory are refused before anything is created; an existing file in the folder's place is reported as such |

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 379 tests** pass, including the new
`tests/plan-folder.test.ts`. Not deployed and not exercised against a live Paseo daemon in this pass — the two new
buttons were not clicked in a running app, and the screen was not viewed.

## Plugin 0.20.13 — the plugin enforces its own boundary (2026-11-19)

Feature release (0.19.13 → 0.20.13) from a permission audit of the tool surface. No Paseo API change: the SDK stays
`@getpaseo/plugin ^0.16.0` and the host floor `>=0.15.0`; the settings schema stays version 4, because every new key has a
default. The MCP catalogue, the attached tools and every tool input are unchanged — this release tightens behaviour.

| Change | Behaviour |
| --- | --- |
| setting `planRoot` | default is now `Projects` (was `Workspaces`); a stored value is kept, so nothing moves for an existing install |
| setting `allowedExtensions` | new, default `.md`. Read and edit tools accept only these extensions; add `.txt`, `.rst` if those files belong to the knowledge base |
| boundary of reads (`R1`) | `resolveInsideVault` also compares the `realpath` of the target (or its nearest existing ancestor) with the root's, so a symlinked note that points outside is refused |
| boundary of writes (`R2`) | the same resolver guards `appendToNote`, so a role directory that is a symlink out of the directory can no longer receive files |
| dot files and non-documents (`R3`) | `.env`, `.git/config`, `.obsidian/…` and extensionless files are never readable or editable, whatever the allowlist says; indexing remains Markdown-only |
| `obsidian_edit` (`R4`) | may rewrite an existing note anywhere below the configured directory and nowhere above it; the refusal states the boundary and that retrying through another path or tool is not the way forward |
| planning scope (`R8`) | the project folder is the Git root of `PASEO_AGENT_CWD` (then the last path segment), so `repo/backend` and its worktrees share `repo`; a workspace whose project cannot be named is refused instead of getting a private tree; the workspace-id fallback is gone |
| settings mirror (`R5`) | accepted only as plugin data: regular file, current user, not group/other writable, marked `writtenBy: "obsidian-bridge"`; otherwise ignored as a whole and defaults/env apply (an empty `vaultPath` is the closed state) |
| documentation | `__doc.md` §16 records the audit registry; R6/R7 (host-wide injection) and R9 (skill ownership) are recorded but not implemented; R10/R11/R12 and the import limits stay open |

Evidence: `npm run typecheck` exit 0; `npm test` **45 suites / 371 tests** pass, including the new
`tests/boundary.test.ts`. Not deployed and not exercised against a live Paseo daemon or Obsidian application in this pass;
symlink behaviour was verified on Linux (the primary target). macOS and Windows remain future work — the `realpath`
comparison is platform-neutral, the uid and mode checks of the mirror are skipped where `process.getuid` does not exist.

## Plugin 0.19.13 — project-scoped planning tree, workspace id in YAML (2026-11-18)

Patch release (0.19.12 → 0.19.13). 0.19.12 made the plugin create the planning directory and named the folder after the
Paseo **workspace**; the user clarified that all workspaces of one Paseo project are orchestrated together and must
share one planning tree. 0.19.13 corrects the folder to the **project** and records the calling workspace by id in the
plan YAML. No new tool, setting, SDK or host requirement.

| Change | Behaviour |
| --- | --- |
| project identity | `server/plan/project.ts` reads `PASEO_AGENT_CWD` for the project name (override: `OBSIDIAN_PROJECT_NAME`) and keeps `PASEO_WORKSPACE_ID` as the value written to YAML |
| directory creation | `resolvePlanRoot()` creates `<planRoot>/<project>` with `recursive: true`; `plan_scope` reports a fresh empty tree as `planning_available: true`, `empty: true`, `reason: null` |
| status side effects | `obsidian_status` uses `{ create: false }`, so reporting never changes the vault |
| `plan_*` boundary | paths are relative to the project folder; all workspaces of that project share it; `..`, absolute paths and sibling project names are refused; hierarchy and naming inside it remain free for the agent |
| plan YAML | `workspace_id` is written by `plan_create_node`, `commitNodeChange` and `plan_import`, ordered after `project_key` |
| `obsidian_*` | unchanged: may read another project's plans when the user's task requires it, never writes plan files |
| instructions | `PLAN_CONTRACT_SENTENCE`, `initialize`, the settings hint and the three planning skills describe the project tree and the YAML field |

Evidence: `npm run typecheck` exit 0; `npm test` **44 suites / 358 tests** pass. Not deployed and not exercised against a
live Paseo host in this pass; workspace/project identity is derived from the agent environment observed on this machine.
Linux remains the primary target; macOS and Windows remain future work.

## Plugin 0.18.12 — continuation for truncated results (2026-11-18)

Feature release (0.17.12 → 0.18.12). The SDK (`@getpaseo/plugin ^0.16.0`), host floor (`>=0.15.0`) and Node requirement
are unchanged. The MCP catalogue grows from 30 to 31 tools; the attached Paseo tool set grows from 8 to 9. Existing
tool inputs gain optional parameters only. The one breaking field rename is `plan_validate.truncated` (a count in older
releases): it is now a boolean and the count lives in `truncated_count`.

| Change | Behaviour |
| --- | --- |
| tool `obsidian_continue` | takes the `continuation` object from a `[TRUNCATED]` result verbatim, validates it, and re-runs the named target through the shared dispatcher; malformed objects, unknown targets and recursion are refused |
| `obsidian_search` | `offset` plus counters from `packHitsDetailed()` produce a continuation when hits were omitted by the budget or the page limit |
| `obsidian_read` | `char_offset`/`max_chars` windows for large notes, with the next window supplied as a continuation |
| `obsidian_list`, `plan_validate` | `offset` continuations for further pages of notes or integrity issues |
| both transports | `mcp-server.ts` and `agent-tools.ts` normalize the text channel so `[TRUNCATED]` and the exact next call reach clients that ignore `structuredContent` |
| skills | `CONTRACT_SENTENCE`, `initialize` and all four `SKILL.md` files teach the continuation protocol and forbid substituting file tools |

Evidence: `npm run typecheck` exit 0; `npm test` **43 suites / 354 tests** pass. Not deployed and not exercised against a
live Paseo host in this pass. Checking permission boundaries and detecting tools that escape them is a separate task.
Linux remains the primary target; macOS and Windows remain future work.

## Plugin 0.17.12 — agent-facing descriptions (2026-11-18)

Patch release (0.17.11 → 0.17.12). SDK, host floor and the 30-tool catalogue are unchanged; only descriptions change.

| Change | Behaviour |
| --- | --- |
| `initialize` block and `CONTRACT_SENTENCE` comment | project planning is attributed to the `plan_*` tools in this server, not to the retired planning plugin |
| `skills/obsidian-bridge/SKILL.md` | same wording in the read → cite → write skill |
| `skills/planning-create/SKILL.md` | frontmatter and the import section describe a legacy archive, without naming the retired plugin |
| `README.md` | introduction points planning to `plan_*`; the change is listed under "What it does" |

Evidence: `npm run typecheck` exit 0; `npm test` **42 suites / 348 tests** pass. `agent-skill.test.ts` now isolates
`PASEO_HOME` alongside `HOME`, so a daemon config pointing at an older installed checkout cannot supply stale skill text
during a repair assertion. No new tool, schema or host requirement. Linux remains the primary target; macOS and Windows
remain future work.

## Plugin 0.17.11 — four agent skills, three of them for planning (2026-11-18)

Feature release (0.16.11 → 0.17.11), stage 8 of the migration. The SDK, host floor and tool catalogue (30 tools) are
unchanged; the change is agent-facing documentation and the skill installer.

| Change | Behaviour |
| --- | --- |
| skills | `skills/planning-create`, `skills/planning-execute` and `skills/planning-review` join `skills/obsidian-bridge`; each has Agent Skills frontmatter naming its tools and no machine-specific absolute path |
| installer | `server/agent-skill.ts` installs, verifies and removes the whole list; `skillStatuses()` returns one row per root per skill; only roots that exist are written, unchanged copies are not rewritten |
| removal | turning `installAgentSkill` off removes all four directories and spares another plugin's skill |
| instructions | `CONTRACT_SENTENCE` and the `initialize` block state the `planRoot` boundary, the ban on `obsidian_edit`/`obsidian_write_*`/`shell`/`write`/`patch` against plan files, `plan_history` as the only snapshot reader, and the four skill names |

Evidence: `npm run typecheck` exit 0; `npm test` **42 suites / 348 tests** pass. Not deployed and not exercised against a
live Paseo host: the installer was driven over temporary HOME directories, and the instructions were read through
`mcpInstructions`. Linux is the primary target; macOS and Windows remain future work for the plugin as a whole.

## Plugin 0.16.11 — integrity report and import from luck_tree_export (2026-11-18)

Feature release (0.15.11 → 0.16.11), stage 7 of the migration. The SDK and host floor are unchanged; the MCP catalogue
grows from 28 to 30 tools. The only boundary change is `resolvePlanRoot(settings, { allowMissing })`, used by
`plan_import` alone: it may plan against a missing planning root and creates that root only when it writes.

| Change | Behaviour |
| --- | --- |
| tool `plan_validate` | `valid`, `issue_count`, `counts.byKind`, `issues[]`, `truncated`; `project` and `limit` scope the answer; never writes |
| tool `plan_import` | reads `.json.zip` / `.json`, validates the whole graph, rebuilds folders, links, incidents, goals and growth, keeps `legacy_id`; `dry_run` default true; refuses a non-empty different project |
| import of a real export | the `.json.zip` path is read through the zip central directory (stored and deflate entries), no new dependency; `content` accepts the JSON for a file kept outside the vault |
| incidents and goals | an export's bugs and goals keep their text and status; archived nodes are imported flagged (`include_archived: false` skips them with a warning); an attachment with a missing end is a warning, not a drop |

Evidence: `npm run typecheck` exit 0; `npm test` **42 suites / 344 tests** pass. The import fixture is built from the
source plugin's `exportDocumentSchema` (`luck-planner/shared/export.ts`); no export file from a live install exists on
this machine, so that is the one acceptance item still to confirm by hand. Not deployed and not exercised against a live
Paseo host: the tools were driven through `dispatchTool`, the same path the stdio server uses.

## Plugin 0.15.11 — multi-file operations: move, archive, approve, restore (2026-11-18)

Feature release (0.14.11 → 0.15.11), stage 6 of the migration. The SDK and host floor are unchanged; the MCP catalogue
grows from 24 to 28 tools. Existing plan files stay valid: incidents and goals in the fixture now carry `version: 1`,
which the schema always required.

| Change | Behaviour |
| --- | --- |
| tool `plan_move_node` | moves a folder or leaf, rewrites every link into it, snapshots each changed file; refuses a root, an occupied destination, a move inside itself and a missing new parent |
| tool `plan_archive_node` | moves the subtree to `<project>/_archive/<slug>`, sets `archived`, unlists it from the parent; nothing deleted, history preserved |
| tool `plan_approve_goal` | proposed goal → trunk plus one leaf per step; refuses a goal the same agent created, a non-proposed goal, an already materialised goal and an empty `plan:` |
| tool `plan_restore` | snapshot → `revision + 1` with `restored_from`; content only, relations kept, version never rolled back, kind changes refused |
| operation markers | `op:start <uuid>` / `op:done <uuid>` in `_journal.md`; `op_id` turns a retry into a resume, and a finished id answers `already_done` |
| fixture | incidents and goals carry `version: 1` like every other plan file |

Evidence: `npm run typecheck` exit 0; `npm test` **40 suites / 327 tests** pass. Not deployed and not exercised against a
live Paseo host; the tools were driven through `dispatchTool`, the same path the stdio server uses.

## Plugin 0.14.11 — links, incidents, goals and growth (2026-11-18)

Feature release (0.13.11 → 0.14.11), stage 5 of the migration. The SDK and host floor are unchanged; the MCP catalogue
grows from 20 to 24 tools. Existing plan files stay valid: no key, status or layout changed, and the new tools only write
fields the schema already defined.

| Change | Behaviour |
| --- | --- |
| tool `plan_link` | one bee per call: create/update/remove, leaf-to-leaf inside one project, self-loop refused, an illegal bee transition lists the allowed targets, `remove` on a missing edge is a no-op |
| tool `plan_incident` | create or update `<project>/_incidents/<slug>`; `blocks:`/`blocked_by:` written on both sides; only `open`/`investigating` block; status moves go through `plan_set_status` |
| tool `plan_goal` | `create`/`update`/`propose`; approval is not available here |
| tool `plan_growth` | upsert `growth:` (status, summary, progress 0–100, steps) on a node or goal; steps merge by title, `replace: true` starts over |
| shared write path | `loadWritableNode` and `commitNodeChange` are exported from `server/plan/write.ts`; every new write takes a snapshot first and bumps the revision once |
| journal | each new tool appends one line (`plan_link`, `plan_incident`, `plan_goal`, `plan_growth`) |

Evidence: `npm run typecheck` exit 0; `npm test` **36 suites / 311 tests** pass. Not deployed and not exercised against a
live Paseo host; the tools were driven through `dispatchTool`, the same path the stdio server uses.

## Plugin 0.13.11 — writing a plan: create, update, status, history (2026-11-18)

Feature release (0.12.11 → 0.13.11), stage 4 of the migration. The SDK and host floor are unchanged; the MCP catalogue
grows from 16 to 20 tools and the document write tools share the extracted write gate.

| Change | Behaviour |
| --- | --- |
| tool `plan_create_node` | node file at its layout path, `v1 r1`, parent `children` updated, journal line; refuses an existing file, an orphan or a forbidden child kind |
| tool `plan_update_node` | description/name/brief/payload/notes/kind; snapshot before write; revision +1 or version +1 with revision 1; `expected_revision`, `accept_external` |
| tool `plan_set_status` | one allowed transition (nodes, incidents, goals); illegal and same-status moves refuse; a user-set status needs `reason` |
| tool `plan_history` | list snapshots or read one by version/revision; the only reader of `__history` |
| snapshot rule | snapshots are taken before the write and are never rewritten; an existing snapshot for the same v/r is left alone |
| concurrency | atomic temp + rename with an mtime re-check; a manual edit newer than `updated` needs `accept_external: true` |
| journal | `<project>/_journal.md` receives `at · tool · node · v/r` lines; a journal failure is reported, never silent |

Evidence: `npm run typecheck` exit 0; `npm test` **33 suites / 289 tests** pass. Not deployed and not exercised against a
live Paseo host; the tools were driven through `dispatchTool`, the same path the stdio server uses.

## Plugin 0.12.11 — reading a plan: overview, node context, search (2026-11-18)

Feature release (0.11.12 → 0.12.11), stage 3 of the `luck-planner` migration. The SDK, host floor and every existing
setting/tool are unchanged; the MCP catalogue grows from 14 to 16 tools.

| Change | Behaviour |
| --- | --- |
| tool `plan_read` | without `path`: project overview (root, trunks, counts, open incidents, proposed goals); with `path`: node, ancestors, children, siblings, influences, reverse influences, blocking incidents, goal, growth, `beeCycle` |
| path forms | folder (`centurion/backend/auth`), file (`…/auth.md`) or project (`centurion`); unknown paths return `suggestions` |
| tool `plan_search` | vault index restricted to `planRoot`; `kind`/`status`/`project` filters from frontmatter; one row per note; empty index reported instead of an empty answer |
| boundary | `plan_read` and `plan_search` refuse `__history`/`_archive` and anything outside `planRoot`; search also re-checks the prefix after ranking |
| `beeCycle` | influence loops over `active`/`watching` edges, returned as plan-relative paths |

Evidence: `npm run typecheck` exit 0; `npm test` **30 suites / 262 tests** pass. Not deployed and not exercised against a
live Paseo host; both tools were driven through `dispatchTool`, which is the same path the stdio server uses.

## Plugin 0.11.12 — plan file format and snapshots (2026-11-18)

Patch release (0.11.11 → 0.11.12): internal migration stage 2, no tool or setting changed. The SDK, host floor and
tool catalogue stay as in 0.11.11.

| Change | Behaviour |
| --- | --- |
| dependency `yaml` (^2.9.1) | frontmatter parsed and written through one library instead of a hand-written parser; duplicate keys are an error |
| `server/plan/model.ts` | kinds, status dictionaries, `ALLOWED_CHILD_KINDS`, leaf transitions, snapshot reasons, canonical key order |
| `server/plan/frontmatter.ts` | parse/serialize a plan file, key order preserved, body untouched, unparsable files refused rather than rewritten |
| `server/plan/sections.ts` | `## Влияния`, `## Блокировки`, `## Дети`, `## Журнал` rendered from frontmatter, `## Заметки` kept, `—` for an empty section |
| `server/plan/snapshot.ts` | `<dir>/__history/<slug>.v<v>.r<r>.md`, snapshot frontmatter with the counters of the state being replaced, relation fields dropped |

Evidence: `npm run typecheck` exit 0; `npm test` **28 suites / 241 tests** pass. Nothing was deployed or checked against a
live Paseo host; the new module surface is not reachable from any tool yet.

## Plugin 0.11.11 — planning root and its boundary (2026-11-18)

Feature release (0.10.11 → 0.11.11), first stage of the `luck-planner` migration. No Paseo API change: the SDK stays
`@getpaseo/plugin ^0.16.0` and the floor `>=0.15.0`.

| Change | Behaviour |
| --- | --- |
| setting `planRoot` | vault-relative, default `Workspaces`; empty = planning not configured; `OBSIDIAN_PLAN_ROOT` overrides it for a standalone MCP process |
| setting schema | stays version 4 — a key with a default validates an older stored document, so no migration is required |
| `VaultStatus.plan` | `{ root, path, exists }` in `obsidian-bridge.status` and its stream; `plan` also appears in `obsidian_status` |
| tool `plan_scope` | 14th tool; answered without opening or creating the index; `planning_available: false` with `reason` `not_configured`/`invalid`/`missing`/`empty` |
| `__history` and `_archive` | never walked, watched, indexed, searched or listed; refused by `obsidian_read`, `obsidian_outline` and `obsidian_edit` |
| path boundary | a `plan_*` argument is vault-relative to `planRoot`; absolute paths, `..`, `.obsidian` and symlinks out of the root are refused |

Evidence: `npm run typecheck` exit 0; `npm test` **24 suites / 195 tests** pass. Nothing was deployed or verified against a
live Paseo host in this stage; the change is server-side plus one settings field.

Explicitly not built yet (by plan): reading and writing plan nodes, snapshots, links, goals, incidents, growth,
`plan_validate`, `plan_import`, the three planning skills and the dashboard.

## Plugin 0.10.11 — edit recovery, Obsidian formats, scan truth (2026-11-17)

Feature release (0.9.11 → 0.10.11), independent of the host version: no Paseo API
changed, the SDK stays `@getpaseo/plugin ^0.16.0` and the floor `>=0.15.0`.

| Change | Behaviour |
| --- | --- |
| `obsidian_edit` `ignore_whitespace` | matches a re-wrapped fragment; still exactly one occurrence |
| `obsidian_edit` refusals | `suggestions` with line numbers (closest text, or the places an ambiguous fragment occurs), in text and `structuredContent` |
| `chunks.callout` | callout type stored per chunk, shown on hits as `[!warning]`; `SCHEMA_VERSION` 3, `ALTER TABLE` migration, no forced reindex |
| `obsidian_outline.inlineFields` | Dataview `key:: value` pairs as fields |
| `VaultStatus.scan` / `lastFullScanAt` | what the last scan updated, skipped and could not read, its duration and the last full sync |
| embedding quiet period | 12 s after the last watched change, so a burst is one job; job progress pushes status |
| Windows lock retry, `node.exe` lookup | `rename` retried on `EPERM`/`EBUSY`/`EACCES` with a readable message; Node discovered as `node.exe` first on Windows |

Explicitly not built, by decision: Obsidian Canvas (declared the next stage, §14.1)
and link-graph visualization (deferred, §14.2).

Evidence: `npm run typecheck` exit 0; `npm test` **22 suites / 164 tests** pass. The
live host check for this release is the same plugin start path verified for 0.9.11.

## Plugin 0.9.11 — the 0.16.0 recommendations implemented (2026-11-17)

Feature release (0.8.11 → 0.9.11). It adopts four capabilities the same 0.16.0 SDK
already ships; the host floor stays `>=0.15.0` and the old surface is unchanged.

| Capability | Used for | Contract |
| --- | --- | --- |
| stable bundle copy + saved-entry healing | an injected/registered MCP path that survives `paseo plugin update` | `$PASEO_HOME/plugins/obsidian-bridge/mcp-server.js`, only this plugin's saved key touched |
| `defineSubscription` + `useSubscription` | live index status in the screen and the workspace tab | `obsidian-bridge.status-stream` (`{ at, status }`, full snapshot) |
| `addComposerItem` + `useComposer()` | *Insert Obsidian note links* control | host `Action`, `composer.insertText`, no vault write |
| hook `metadata` (`agent.create.before` result; `agent.open.before` through `setMetadata`) | per-agent `obsidian-bridge: { mode, reason, at }` marker; a recorded `mcp` mode skips the capability probe | own metadata key only |

Degradation on an older host is unchanged and safe: `addComposerItem`,
`useSubscription` and hook `metadata` simply do not exist before 0.16.0, so the
control and the stream never render and the panels keep their one-shot status
read; the stable copy works on every host.

Evidence: `npm run typecheck` exit 0; `npm test` **17 suites / 138 tests** pass
(new: `tests/mcp-stable.test.ts` 5, `tests/injection.test.ts` 8 including the
citation text, `tests/session-open.test.ts` 13). Not proven by this build on its
own: a live `addSubscription` push and a rendered composer control inside a real
daemon — both are host-rendered behaviour.

## Paseo 0.16.0 pass (2026-11-17, 0.8.11)

Patch release: a verified compatibility pass, no behaviour change, no new
functionality. `requirements.paseo` stays `>=0.15.0` because no 0.16.0-only API
is used; the dev pin moved from `^0.15.0` to `^0.16.0` so typecheck and tests run
against the current SDK.

| Check | Result |
| --- | --- |
| Release notes | [Paseo v0.16.0](https://github.com/getpaseo/paseo/releases/tag/v0.16.0) reviewed for plugin-facing changes |
| SDK | `@getpaseo/plugin` `0.16.0` installed for the pass (the range `^0.16.0` resolves to `0.16.1`, also typechecked) |
| `npm run typecheck` | exit 0 (three-project `tsc -b`) against SDK 0.16.0 |
| `npm test` | **15 suites / 123 tests pass**, `pretest` rebuilt `dist/mcp-server.js` |
| Live host | Paseo **0.16.1** on this machine, the installed 0.8.10 `running`: `[paseo] Plugin ready`, settings mirror written, agent skill verified over 8 roots, `session_open … (resume/interactive): skipped: the provider's config file already carries the server`, and no host error |
| Host errors | no `agent.open.before hooks can only change env, tools, and mcpServers`, no collision or refusal in the plugin log |

### 0.16.0 plugin changes and their impact here

| 0.16.0 change | Impact |
| --- | --- |
| **Breaking:** `agent.turn.after.timeline` removed (#9573) | none — the plugin registers only `agent.create.before` and `agent.open.before` |
| Hook payloads gain `metadata` and `background`; the `agent.open.before` result may change only `env`, `tools` and `mcpServers` | compliant — the hook returns either `request` unchanged or `{ ...request, tools, mcpServers }`; it never returns a changed `metadata`, which is the shape that failed `bunny-search` 0.7.5/`command-center` 0.13.2 on this host |
| Plugin RPCs with transform schemas fixed (#8550) | works in the plugin's favour — every RPC input uses `z.string().trim()`, a transform |
| OpenCode v2 session-scoped plugin tool discovery fixed (#9426) | works in the plugin's favour where the attached-tool fallback is used; the OpenCode/Kilo config-file registration remains the primary path |
| Plugin subscriptions, composer controls, sidebar views, badges, binary RPC payloads | not used; additive opportunities only (see §11, 0.8.11 recommendations) |
| Settings → Plugins opens a plugin's settings from a cog with a tab per screen | presentational; `addSettingsScreen` still registers one screen, no API change |

**The OpenCode shared-service guard is still required.** Paseo 0.16.x still
refuses an OpenCode agent whose config carries custom MCP servers when the local
OpenCode service is shared, so `agentConfigCoversProvider` and the config-file
registration stay exactly as they are.

### Not verified in this pass

- The MCP-injection branch of `agent.open.before` and of `agent.create.before` on
a live agent: the only live session open on this host took the config-covered
path (OpenCode). The decision matrix stays covered by `tests/session-open.test.ts`.
- Cline and Kilo live registration, and the Obsidian Local REST API enrichment
  (last verified live on 0.15.4, 2026-11-14).

## Verified (2026-11-14, 0.8.8)

| Component | Version | Notes |
| --- | --- | --- |
| Paseo | `0.15.4` | Installed from Git (`paseo plugin update`), plugin `running`; `npm ci` + `npm run bundle` run in the managed checkout. |
| Obsidian Local REST API with MCP | `5.5.2` (API route set of 5.x) | Live, not a fake server: `GET /` probe (`authenticated: true`), `POST /search/simple/?query=…&maxResults=…`, note JSON with `Accept: application/vnd.olrapi.note+json`, and four `POST /events/vault/<event>/` + SSE subscriptions held open by the plugin process. |
| Semantic search | `Xenova/multilingual-e5-small` q8 | Model cache in `$PASEO_HOME/plugins/obsidian-bridge/models` (130 MB); 1 684/1 684 chunks embedded, query embedding ready, `obsidian_diagnose` recall@5 = 1.0 lexical and hybrid. |
| MCP injection into agents | OpenCode provider | 0.4.3 saved the server via `agent.create.before`, but Paseo 0.15.4 refuses a saved MCP server on an OpenCode agent that shares the local OpenCode service (`Custom OpenCode MCP servers … require an isolated server`) and reports `supportsMcpServers: false`; attached tools are not surfaced by OpenCode either. 0.5.4 registers `mcp.obsidian-bridge` in OpenCode's (and Kilo's) own config file and stands both hooks down for such a provider. |
| Cline MCP registration | `~/.cline/data/settings/cline_mcp_settings.json` | Live: a Cline agent saw the skill and no `obsidian_*` tool before the entry existed; after registration the same agent answers `obsidian_status`. Cline connects only remote MCP servers from the session payload, so the file is the only working path. |
| OpenCode config | `~/.config/opencode/opencode.json`, `mcp[].type = "local"` | Live: the plugin writes and refreshes the entry on load, and a real OpenCode agent then sees `obsidian-bridge_obsidian_status` and the rest of the tools. |

## Verified (2026-11-13, 0.4.1)

| Component | Version | Notes |
| --- | --- | --- |
| Paseo | `>= 0.15.0` | Uses `server.addHook("agent.open.before")`, `defineAgentTool`, `defineSettings`, `defineRpc`, `addScreen`, `addSidebarHeaderItem`, `addSettingsScreen`, `addCommandCenterItem`, `addWorkspacePanel`, `addAttachmentSource`. |
| Node.js (daemon host) | `v24.20.0` verified; `>= 22.5` required | `node:sqlite` with FTS5 is used directly; no native modules, no `sqlite-vec`, no `npm` dependency at runtime. |
| OS | Linux (primary) | Paths, `fs.watch(recursive)` and the bundled MCP server were exercised here. |
| Obsidian | installed at `/opt/Obsidian/obsidian` | **Not required.** 0.2.0 reads the vault from disk, so the app can be closed, absent from `PATH`, or a different version. No community plugin is required in the vault. |
| Vault | any directory of Markdown files | `.obsidian` is used only as a hint in the path check; it is never read. The version of the installed Obsidian app is irrelevant in 0.2.0. |
| MCP client | stdio, protocol `2024-11-05` | `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`. Verified with a real spawned process in `tests/mcp-server-e2e.test.ts`. |
| Obsidian Local REST API (optional) | 5.x API surface | Probe, fuzzy search, note JSON links/backlinks, `/open/`, and vault SSE streams. Exercised against a loopback fake server in `tests/enrichment.test.ts`; live verification against a real Obsidian instance is the next manual step (0.4.0). |

## Behaviour without the Obsidian application

Nothing in 0.2.0 depends on a running app:

| Capability | Obsidian running | Obsidian closed |
| --- | --- | --- |
| Scan, watch, reconcile | works | works |
| Search, read, outline, list, links | works | works |
| Append / create in `inbox`, `out`, `raw` | works | works |
| Semantic signal (e5-small q8, ONNX Runtime) | works (Node 24, Paseo/Electron 44) | untested |
| Short-lived embedding process | works, exits and returns ~1 GB | untested |
| Authoritative backlinks from Obsidian's own index | used when enrichment is on, index fallback otherwise | index only |
| Obsidian fuzzy-search signal | added to fusion (weight 0.6) | absent, search still works |
| Live vault events (SSE) | supplement the filesystem watcher | filesystem watcher only |
| "Open note in Obsidian" | works | reported as unavailable |

Enrichment through the Obsidian Local REST API plugin is optional and off by default. The bridge never requires the app:
when it is closed every capability above falls back to the disk index and status reports the reason.

## Known limitations

- **A native binary is now part of the plugin.** `onnxruntime-node` ships prebuilt N-API binaries for linux-x64 (and other
  platforms); npm 12's blocked install scripts are fine because the binaries are inside the tarball. This is still a
  platform-specific artifact, unlike the pure-Node FTS path.
- **First semantic run needs network.** The model (~118 MB for `q8`) is downloaded from Hugging Face into
  `$PASEO_HOME/plugins/obsidian-bridge/models` and cached there; every later run is offline.
- **RAM:** ~0.5 GB while the query model is loaded, ~1.1 GB peak for the embedding process. Inside 2 GB the plugin says
  nothing; 2–4 GB is a warning in the panel and in status; there is no hard limit, by product decision.
- **Vocabulary and language** are the model's; `Xenova/multilingual-e5-small` covers Russian and English, a monolingual
  model would not.

- **Agent skills.** Paseo 0.15.4 exposes no skill API, so the plugin's skill is installed as a file
  (`<skills-root>/obsidian-bridge/SKILL.md`) into roots that already exist: `~/.config/opencode/skills` (OpenCode 2.3.0),
  `~/.opencode/skills`, `~/.agents/skills` (Codex-style), `~/.claude/skills`. Skills are discovered at runtime start, so a
  running agent needs a restart. The official skills ([obsidianmd/obsidian-skills](https://github.com/obsidianmd/obsidian-skills))
  are the upstream reference for Bases, Canvas and the CLI and are not vendored.
- **Writes.** Documents are created and appended inside the `inbox`/`out`/`raw` roles; `obsidian_edit` (0.6.7) additionally
  replaces one exact fragment in an existing note anywhere under the configured `vaultPath`. Nothing is moved, renamed or
  deleted, `.obsidian` is never addressed, and a symlink leading outside the directory is refused.
- **Retrieval needs either vocabulary or the local model.** FTS + graph cover exact terms; a query with no shared
  vocabulary relies on the semantic signal, which needs the model download and a built vector index (or Obsidian's fuzzy
  signal when enrichment is on).
- **Obsidian's link graph is approximated.** Basename/alias resolution plus ambiguity detection covers ordinary
  `[[wikilink]]` use, but Obsidian's own resolution of duplicate basenames and block references may differ; ambiguous
  basenames are reported as unresolved rather than guessed.
- **Dataview, Canvas, bases and rendered content are not evaluated.** Only literal file content is indexed.
- **Large vaults.** Chunk BM25 and brute-force-free retrieval keep search fast, but the first scan is linear in note count;
  a very large vault is a one-off wait plus a reconcile every `reconcileMinutes`.
- **One vault.** A single `vaultPath` per plugin installation. A multi-vault registry is not implemented.
- **Enrichment needs a running Obsidian** and its Local REST API plugin. It is optional; without it the fuzzy signal, live
  events, authoritative link metadata and "Open in Obsidian" are simply absent. The API key sits in the mirrored settings
  file (`0600`), because the agent-side MCP process reads the same settings.
- **Attachment metadata.** Non-Markdown files are listed only if they appear as embed targets; binary content is not read.

## Platform plans

- **Linux** — primary target, verified.
- **macOS** — planned. `node:sqlite` and `fs.watch(recursive)` behave the same; the unresolved item is the MCP bundle's
  Node discovery on machines where only the desktop app ships a runtime.
- **Windows** — planned. Path handling already normalizes separators; `O_APPEND` semantics and the vault path format need
  verification before it is claimed as supported.

## Paseo API surface used

| API | Where | Minimum |
| --- | --- | --- |
| `server.registerSettings` | `index.server.ts` | 0.15.0 |
| `server.addHook("agent.open.before")` | `index.server.ts` | 0.15.0 |
| `defineAgentTool` | `server/agent-tools.ts` | 0.15.0 |
| `defineRpc` / `server.handle` | `shared/contracts.ts`, `index.server.ts` | 0.15.0 |
| `client.addScreen`, `addSidebarHeaderItem`, `addSettingsScreen`, `addCommandCenterItem` | `index.client.tsx` | 0.15.0 |
| `client.addWorkspacePanel`, `client.addAttachmentSource` | `index.client.tsx` | 0.15.0 |
| `client.addFilePanel`, `addWorkspaceRowBadgeItem`, `addSlashCommand` | `index.client.tsx` | 0.15.0 |
| `useTabState` | `client/workspace-panel.tsx` | 0.15.0 |
| `appendSystemPrompt` on `agent.open.before` | `index.server.ts` | 0.17.0 |
| `useSettings`, `useRpc`, `SidebarRow`, settings UI primitives | `client/*` | 0.15.0 |
