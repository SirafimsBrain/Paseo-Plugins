# session-manager

A Paseo plugin that lists and deletes the on-disk sessions of the coding agents
connected to Paseo, so old transcripts stop filling the disk.

## Features

- **Workspace panel** titled "Agent sessions" (available in the `workspace` and
  `explorer` panel locations).
- **Per-agent panel** titled "Agent sessions" — opened on an agent, it lists only that
  agent's transcripts (every session the agent record links to), with the same export and
  two-step delete, and a force step while the session is running or the agent still
  references it. It can never act on another agent's sessions.
- **`/sessions` slash command** — `/sessions` opens the panel, `/sessions old [days]`
  (default 30) and `/sessions archived` open it pre-filtered with matching rows selected,
  `/sessions settings` opens the cleanup settings.
- **Command Center item** ("Open agent sessions") that opens the panel on demand.
- **Sidebar status row** — a footer entry point ("Agent sessions") that opens a
  summary popover: session counts per provider, whole-store sizes, the number of
  sessions due for cleanup and the number that need a forced delete. The scan
  runs when the popover opens (never at app start) and reuses the server-side
  listing cache, so the panel opens on the same data.
- **One list per agent** — Cline, OpenCode, Kilo, Qwen Code, Kimi Code, Pi and the standalone
  `acpx` ACP store are scanned in one pass and labelled per provider.
- **Filtering** — by provider and by age (`> 1 day`, `> 7 days`, `> 30 days`),
  with an "Archived Paseo agents" view and an oldest-first default order. A session that an
  open Paseo agent references links to that agent, and the link selects the agent's host
  (Paseo 0.17 `focusHost`) so sidebar filters cannot hide it.
- **Deletion** — single session or a multi-select batch, with a two-step confirm,
  a batch preview (counts, expected freed space, risky items), live progress,
  and toast feedback. Sizes are shown when the store exposes them; otherwise
  the row says "size unknown" and the provider's whole store size is shown.
- **Export before delete** — one transcript copy per session
  (`<dataDir>/exports`, i.e. `$PASEO_HOME/plugin-data/session-manager/exports`
  on hosts with `server.dataDir`; the legacy `$PASEO_HOME/session-manager-exports`
  folder on older hosts), from a row button or from the confirmation block.
- **Safety guards** — running sessions and sessions referenced by an open Paseo
  agent are refused unless you explicitly confirm the force delete.
- **SQLite compaction** — a **"Compact database (VACUUM)"** button next to every
  store that keeps its sessions in SQLite (Cline, OpenCode, Kilo). It runs the
  database's own `VACUUM` plus `wal_checkpoint(TRUNCATE)` and reports the
  before/after store size and the freed bytes. `VACUUM` rebuilds the file from
  its live pages, so it changes no session — it only returns the space that
  deleted transcripts left behind as free pages and WAL frames, which can be a
  large share of a multi-hundred-megabyte store. Stores with plain-file
  sessions (Qwen Code, Kimi Code, acpx) do not show the button.
- **Cleanup hints and shortcuts** — host-scoped settings drive a "due for
  cleanup" hint, default order, and export defaults; Command Center items open
  the panel pre-filtered ("older than 30 days", archived sessions, settings).
- **Agents under session-manager** — the settings screen lists every registered
  agent with an on/off switch (`disabledProviders`). A disabled agent is hidden
  from the panel, the sidebar summary and every listing, and its sessions cannot
  be deleted, exported or compacted through the plugin until it is turned on
  again. The agent's own files are never changed while it is off. The same
  screen takes an optional absolute executable path per agent (`binaryPaths`) for
  hosts where a same-named program shadows the CLI.
- **Extensible** — a new coding agent means one adapter file plus one line in the
  provider registry.
- **Host typography** — panel text sizes follow the interface text size from
  Paseo's Settings → Appearance, and a configured interface font is applied to
  panel text.

## How it works

Each agent keeps its own session store, so the plugin talks to each store its own
way (see [`__doc.md`](./__doc.md) for the verified paths):

| Provider    | Store                                                            | Delete strategy                     |
| ----------- | ---------------------------------------------------------------- | ----------------------------------- |
| `cline`     | `~/.cline/data/sessions/<id>/` + `~/.cline/data/db/sessions.db`   | `cline history delete --session-id` |
| `opencode`  | `~/.local/share/opencode/opencode.db`                            | `opencode session delete <id>`      |
| `kilo`      | `~/.local/share/kilo/kilo.db`                                    | `kilo session delete <id>`          |
| `qwen-code` | `~/.qwen/projects/<project>/chats/<id>.jsonl`                    | transcript (+ `plans`, `todos`, `file-history`) removed from disk |
| `kimi`      | `~/.kimi-code/sessions/<workDirKey>/<id>/` + `session_index.jsonl` | session directory + index entry removed from disk; export via `kimi export` (ZIP) |
| `pi`        | `$PI_CODING_AGENT_DIR/sessions/<--sanitized-cwd-->/<timestamp>_<id>.jsonl` (`~/.pi/agent` by default) | transcript file removed from disk; export via `pi --export` (HTML) |
| `acpx`      | `~/.acpx/sessions/index.json` + `*.json` + `*.stream.ndjson`     | record, stream and index entry removed |

Agents that expose their own session commands are driven through their CLI, so the
plugin never has to understand private database schemas. When a CLI cannot be
found the provider is reported as unavailable for deletion instead of the plugin
editing the store directly.

OpenCode 2.6 and Kilo 7.11 scope `session list` to the current project directory,
so a single call no longer sees every session. The Kilo adapter passes `--all`;
OpenCode has no such flag, so its adapter reads the project directories from
`opencode.db` (read-only, `session_v2` or legacy `session` table) and runs
`opencode session list` once per directory, merging the rows. The OpenCode CLI
is also checked with `--version` before use, so an unrelated program named
`opencode` earlier on `PATH` (for example the opencode-rune desktop app) is
skipped instead of being read as the CLI; an explicit path in the settings
screen overrides the search. The OpenCode `running` flag comes from the live
`session_v2` columns `time_busy`/`time_idle` (read-only). Export uses
`opencode session export` and falls back to the older top-level `opencode export`.
Kilo passes `--all` and retries without it on older builds.

The server exposes six RPCs (`session-manager.list`,
`session-manager.delete`, `session-manager.delete-batch`,
`session-manager.export`, `session-manager.refresh`, `session-manager.compact`)
implemented in `server/`
and consumed by the client panel and the sidebar status row. The row adds no
RPC of its own: it reads `session-manager.list` and derives its counts with
`shared/session-summary.ts`, the same module the panel's cleanup hint uses.

## Install

```bash
paseo plugin add https://github.com/SirafimsBrain/Paseo-Plugins.git:session-manager
```

The plugin is installed into the Paseo home and runs from there:
`~/.paseo/plugins/session-manager/<revision>/checkout/session-manager`. Every
import in this plugin is supplied by Paseo itself, so it has no install-time
build step and no registry access requirement — the command above is the whole
installation. Updates: `paseo plugin update session-manager`.

## Requirements

- Paseo `>=0.23.0` (declared in `paseo-plugin.json`). The floor follows the
  newest API used: 0.12.0 raised it from `>=0.22.2` for the `daemon.read` RPC
  permissions and `server.dataDir` adopted from Paseo 0.23.0 (`requirements.app`
  stayed `>=0.22.2`).
  The real host enforces it (a manifest with a higher floor is rejected by
  `assertPluginCompatibility` before the plugin loads).
- Verified against Paseo `0.23.0` (2026-12-28, SDK `@getpaseo/plugin@^0.23.0`): the
  0.22.4 → 0.23.0 SDK diff is additive for this plugin and no deprecated API is used;
  `npm run typecheck` and `npm test` (19 suites / 143 tests) pass. Earlier: Paseo
  `0.22.4` (2026-12-25, SDK `@getpaseo/plugin@^0.22.4`): the 0.21.1 → 0.22.4 SDK diff
  is additive for this plugin; `npm run typecheck` and `npm test` (18 suites / 136 tests)
  pass. Earlier: Paseo `0.17.1` (2026-11-22, SDK `@getpaseo/plugin@^0.17.1`): the
  0.16.0 → 0.17.1 diff is additive only, no deprecated API is used (the workspace panel
  passes no `context`, the Command Center `context` fields are required discriminants),
  and `npm run typecheck` / `npm test` (13 suites / 106 tests) pass. Paseo 0.17.1's
  #10049 fix (“plugin screens and settings failing to use plugin state hooks”) is what
  makes the panel's `useTabState` filters reliable. Earlier: Paseo `0.16.0` (2026-11-16, SDK `@getpaseo/plugin@^0.16.0`,
  installed with `npm install` so the lockfile carries it): the plugin is
  `running` in an isolated 0.16.0 daemon with `[paseo] Plugin ready` and all
  nine methods registered, including `session-manager.compact`. As of 0.6.0
  (2026-11-16) `npm run typecheck` and `npm test` (13 suites / 106 tests) pass.
  Earlier: Paseo `0.15.0` / SDK 0.15.0 (2026-11-03), Paseo `0.12.0` /
  SDK 0.12.0 (2026-10-21), Paseo `0.10.3` / SDK 0.10.1. See
  [__compatibility.md](./__compatibility.md).
- At least one of the agent CLIs on the daemon host for the CLI-backed providers:
  `cline`, `opencode`, `kilo`. Qwen Code, Kimi Code, Pi and `acpx` are read and
  written as files and need no CLI for listing or deletion (Kimi needs its CLI
  for `kimi export`, Pi for `pi --export`).
- `npm test` (vitest) and `npm run typecheck` run the server-side test suites;
  the tests build throwaway stores under the OS temp directory and stub every
  provider adapter, so a run never touches the real home stores and never spawns
  a vendor CLI.

## Version 0.14.0 — OpenCode running flag, Kilo fallback, CLI paths (2026-12-29)

Three follow-ups: OpenCode rows now report `running` from `time_busy`/`time_idle`
in `opencode.db` (read-only); the Kilo adapter retries `session list` without
`--all` when an older build rejects the flag; and the settings screen accepts an
explicit executable path per agent (`binaryPaths`), used before the automatic
search for Cline, OpenCode, Kilo, Kimi and Pi. `npm test` passes (19 suites /
143 tests).

## Version 0.13.0 — OpenCode v2 recovery and per-agent switches (2026-12-29)

The OpenCode store disappeared from the panel after the OpenCode update for two
reasons, both fixed: `opencode session list` is now scoped to the current
project directory (the plugin now lists every project directory found in
`opencode.db`), and a program named `opencode` earlier on `PATH`
(opencode-rune) shadowed the real CLI (the plugin now checks `--version` and
skips binaries that are not `opencode vX.Y...`). Kilo got `--all` for the same
project-scoping change, and OpenCode export uses `session export` with a
fallback to top-level `export`. The settings screen now lists every registered
agent with an on/off switch (`disabledProviders`). `npm test` passes (19 suites /
141 tests).

## Version 0.10.0 — per-provider tabs and actions (2026-12-07)

The panel takes a `provider` param: every store in the *Stores* list now carries **Open in
its own tab**, which opens the list filtered to that provider beside the current tab — named
`Sessions · <provider>` and reused on a second open instead of piling up copies. The param
seeds the persisted filter, and the chips still change it. `minWidth: 480` keeps the filter
row and the batch summary readable in the Explorer (`380` on the per-agent panel), and two
rebindable actions mirror the menu entries: *Open agent sessions* (`Mod+Shift+S`) and
*Select agent sessions older than 30 days*.

## Compatibility

Paseo **0.23.0 (2026-12-28)** verified, `requirements.paseo >=0.23.0`, `requirements.app >=0.22.2`, SDK `@getpaseo/plugin ^0.23.0` — compatible. **0.12.0 adopts the Paseo 0.23.0 APIs** (`daemon.read` on read-only RPCs, `server.dataDir` with one-time migration of trust data and exports). **0.11.1 is the 0.23.0 pass** (pin and documentation only; no source change; three disabled-API items unchanged). Earlier, Paseo **0.22.4 (2026-12-25)** verified, `requirements.paseo >=0.22.2`, `requirements.app >=0.22.2`, SDK `@getpaseo/plugin ^0.22.4` — compatible. **0.11.0 adds a compact sidebar footer icon with a session-count badge (`addSidebarFooterIcon`) and a `workspace.archive.before` warning for untrusted workspaces.** Earlier, Paseo **0.21.1 (2026-12-11)** verified, `requirements.paseo >=0.19.0`, SDK `@getpaseo/plugin ^0.21.1` — compatible. **0.10.1 is the 0.21.1 pass**: the declarations add only opt-in surface, none of it adopted, and the plugin registers neither an agent tool nor an `agent.open.before` hook, so the two new request fields never reach it. One security fix: "export before delete" now creates its directory `0700` and re-modes every written transcript `0600`, because a transcript holds the whole conversation and was world-readable on a default umask. Earlier, at 0.20.0 (2026-12-07), `@getpaseo/plugin ^0.20.0` was compatible, no API migration, and **0.9.4 fixes one 0.20.0 UI regression**: 0.20.0 draws plugin popovers on a raw bounded canvas and leaves scrolling, padding and pinned footers to the plugin, so the sidebar footer's summary popover — a provider list that grows with every detected CLI — is now scrolled inside its own `ScrollView` with the header and the actions kept outside it, instead of being clipped with no way down. 0.20.0 deprecates nothing new and the `openPanel` → `workspaceLayout.open` move already shipped in 0.9.3. Earlier, at 0.19.0 (2026-12-03), the plugin was compatible after **one deprecation migration**: Paseo 0.19.0 deprecated `openPanel` (removal after 2027-05-01) in favour of the workspace layout API, so `/sessions` and the four Command Center items now open the panel through `workspaceLayout.open({ panelId })`. The layout handle does not exist in an earlier SDK, so the floor moved with the API from `>=0.15.0` to `>=0.19.0` — the first time this plugin's floor follows a client API. Earlier evidence remains valid: the 0.16.0 → 0.17.1 SDK diff is additive only, and `agent.turn.after.timeline` (removed in 0.16.0) was never used here. At that point the floor stayed `>=0.15.0`: the per-agent panel (`addAgentPanel`) and `/sessions` (`addSlashCommand`) exist from 0.15.0, and the only 0.17-only field (`focusHost`) is gated at runtime on `navigation.supportsFocusHost`; it since followed the adopted APIs to `>=0.19.0` (0.8.3, workspace layout) and `>=0.23.0` (0.12.0, `daemon.read` RPC permissions and `server.dataDir`). Current plugin version: **0.14.0** (0.14.0: OpenCode `running` flag from `time_busy`/`time_idle`, Kilo `--all` fallback, `binaryPaths` CLI-path setting; 0.13.0: OpenCode v2 project-directory listing and per-agent enable switches; 0.12.0: Paseo 0.23.0 API adoption. Earlier: 0.8.3: Paseo 0.19.0 compatibility pass and the `openPanel` migration; 0.8.2: Paseo 0.18.1 verification; 0.8.1: Pi provider; 0.7.1: per-agent panel, `/sessions`, agent link via `focusHost`; 0.6.1: Paseo 0.17.1 verification; SQLite compaction since 0.6.0; sidebar status row since 0.5.0; Kimi Code provider since 0.4.0).

Full detail: [__compatibility.md](./__compatibility.md); technical evidence: [`__doc.md`](./__doc.md) (Compatibility sections).
