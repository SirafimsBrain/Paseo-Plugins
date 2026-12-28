# Command Center

A personal command center for [Paseo](https://paseo.sh/): save reusable commands as templates, run them against any workspace or agent with a live preview, and browse the run history.

The idea is inspired by [stablyai/orca](https://github.com/stablyai/orca), but instead of a dropdown list it is a full surface with a command library, an editor, and a run dialog.

## What it does

- **Command library** — every command is a `{{...}}`-templated snippet stored on the daemon host in `$PASEO_HOME/plugins/command-center/commands.json`. Favorites float to the top.
- **Three command types**
  - `prompt` → renders the template and either sends it to an existing agent or creates a new agent (optionally branching off into a fresh git worktree of the target workspace).
  - `shell` → renders the template into a command line and writes it into a new terminal of the selected workspace.
  - `workflow` → runs an ordered chain of saved prompt/shell commands against the same target, each step gated by `always`, `on success` or `on failure` relative to the step before it. Steps keep their own provider, MCP servers and template defaults, and the whole chain records one history entry with a per-step summary.
- **Typed inputs** — every `{{input:…}}` can be marked `text`, `file` or `workspace` in the editor. A `file` input gets a path field plus a `Browse…` directory picker (local workspaces, read-only, through the daemon's file explorer); a `workspace` input renders the loaded workspaces as chips and inserts the chosen name. Undeclared inputs stay plain text.
- **Template tokens**
  - `{{input:name}}` / `{{input:name|default}}` — prompted at run time; the run dialog builds a form from them automatically.
  - `{{workspace.name}}`, `{{workspace.path}}` — resolved from the target workspace.
  - `{{date}}`, `{{time}}` — current date/time on the daemon clock.
  - Unknown tokens stay visible in the preview instead of silently disappearing.
- **Live preview** — the run dialog shows the fully rendered prompt/line before it is dispatched.
- **Categories** — every command can carry a free-form category label. The library shows a category chip row; picking a chip filters the list, and a new label typed in the editor is registered automatically on save.
- **Search** — a toggleable search field filters commands by name, category, template body, and variable prompts. Matching is case-insensitive and multi-term (AND).
- **Dashboard tab** — a fourth tab inside the Command Center screen (next to Commands, History and Schedules) with a read-only summary: command/run/failure counts, the most-used commands, the whole library with type/category/run counts, and recent runs. Reachable directly via `/cc dashboard`, the ⌘K item, or the `view=dashboard` screen params; it never leaves Paseo.
- **Usage analytics** — a `Most used` summary above the library (top three commands by successful runs) and a `Most used` ordering next to `A–Z`; every successful run increments the per-command counter.
- **Sharing** — the `Share` button exports the library as a versioned JSON bundle (copy it to the clipboard) and imports one by pasting it or fetching a raw JSON URL (a file in a git repository, a gist, any static host). `Merge` updates commands that already exist (matched by id, then by name) and adds the rest while keeping local favorites and run counters; `Add a copy` imports everything under fresh ids and names without touching the originals.
- **Targeting** — multi-select workspaces grouped by host (prompt and shell), run-time provider/model picker with live model lists (disabled providers hidden), optional existing agents — one or many, each receives the prompt and its workspace is not started again — and an optional branch-off worktree. One click fans out to many workspaces, agents and hosts with per-target results.
- **History** — the last N runs (configurable, default 50) with the rendered payload, target, used model/agent, and error; any entry can be repeated in one click with its values, target, and model prefilled.
- **MCP servers per command** — a prompt command can carry MCP server configs (`stdio`/`http`/`sse`), attached to every agent the command creates.
- **Automation** — optional server-side hooks, configured in the plugin settings: run a command (with template defaults) every time an agent finishes a turn successfully, and/or bootstrap every newly created workspace with a command.
- **Chat footer** — the last Command Center run that targeted the open agent sits under its transcript (command name, ok/failed, time) and opens the History tab; an agent Command Center never touched shows nothing.
- **Agent tool** — every agent gets a native `command_center_run` tool (delivered by Paseo's own tool transport, no MCP config): it runs a saved command by name or id — shell commands in a terminal of the agent's own workspace, prompt commands as a new agent in that workspace (never the calling agent itself).
- **MCP re-derivation for existing agents** — running a command with MCP servers against an *existing* agent registers them for that agent; the next session reopen (`resume`/`refresh`, including the idle-hour release) contributes the servers the agent's saved config lacks — launch-only, never saved, collision-checked against the daemon's own agent record, and every unknown state fails safe to skip. A "Refresh Command Center tools on this agent" Command Center action forces the reopen via `agents.ref(id).reload()`.
- **Turn-aware dispatch** — when a run targets an existing agent that is mid-turn, the run dialog asks: interrupt the turn (the daemon default) or steer the prompt into it.
- **Deep links** — the screen accepts `view` / `command` / `schedule` params: `/cc list`, `/cc history` and `/cc schedule …` land on the right tab (the new schedule expanded), and the history and schedules tabs can jump to the exact source command, which is border-highlighted in the library.
- **Settings screen** — Paseo Settings → Plugins → Command Center: history retention (10–500), default provider/model for new prompt commands, and the automation hooks.
- **Schedules** — any command (prompt or shell) can be scheduled on the standard Paseo scheduler, managed entirely from the plugin: the `Schedule` button next to `Edit` on a command card opens the form prefilled from the saved command (rendered prompt with default inputs, stored model, workspace), while the run dialog's `Schedule…` button freezes exactly the values you previewed. Pick a cadence preset or a cron expression, cap the number of runs, optionally fire once immediately; shell lines are wrapped into an agent instruction for each run. Schedules run on the daemon host (they also appear in the native Schedules sidebar), the plugin keeps the link to the creating command, and a dedicated tab offers pause/resume, run-now, an inline cadence editor and per-run tracking (status, timing, output/errors).
- **Composer attachment source** — saved commands are searchable from the composer's attachment picker; picking one inserts the template text into the message.
- **Agent panel (0.14.4)** — a `Command Center` panel scoped to the agent it was opened for: every prompt command runs straight into that agent with its stored provider and template defaults, and the last five runs that targeted the agent are listed and repeatable with their recorded values. It can never send to another agent or create one.
- **Workspace row badge (0.14.4)** — a sidebar badge on each workspace row showing the latest run that targeted it (command name, success/danger); a workspace Command Center never touched stays unchanged, and the badge follows the live event feed.
- **History target links (0.14.4)** — every history entry that targeted a known agent or workspace gets *Show agent* / *Show workspace*, which navigates there with Paseo 0.17's `focusHost` so the destination host is selected and sidebar filters cannot hide it.
- **Provenance instruction (0.14.4)** — an agent a prompt command created now learns, on every interactive session open, that a saved Command Center command (named, with its run id) produced it, through 0.17's `appendSystemPrompt`; appended to whatever the host already carries and never saved on the agent.
- **Entry points** — sidebar header row, Command Center item (⌘K), and a `/cc` slash command in agent chats (`/cc <name>` runs with defaults; `/cc list`, `/cc history`, `/cc schedule <name> <cron> [name]` open the Command Center screen / create a schedule).
- **Host typography** — text sizes on the screen are scaled by the interface text size from Paseo's Settings → Appearance, and a configured interface/code font family is applied to plugin text (see limitations in `__doc.md`).

## Install

```bash
paseo plugin add https://github.com/SirafimsBrain/Paseo-Plugins.git:command-center
```

Requires Paseo ≥ 0.17.0 (verified against the stable 0.17.1 release, 2026-11-21): 0.14.4 uses `appendSystemPrompt`, and a 0.16.x daemon rejects that field in an `agent.open.before` result. Versions from 0.7.0 on register all four lifecycle hooks through `server.addHook`, which does not exist on 0.14.0, so the real host gate rejects older daemons; the 0.14.0-only surface adopted in 0.6.0 (the `agent.open.before` tool/MCP maps and `agents.ref(id).reload()`) is in use as well, and earlier versions raised the floor to the first release whose `client/ui` exported `Modal` / `useToast`. 0.12.0 adds sharing, per-agent fan-out, typed inputs, usage analytics and the loopback dashboard on the same surface.

The plugin is installed into the Paseo home and runs from there: `~/.paseo/plugins/command-center/<revision>/checkout/command-center`, together with its dependencies. It talks to the standard Paseo scheduler through the low-level `@getpaseo/client` daemon client, which Paseo does **not** supply to plugins — so the manifest runs `npm ci` as its install-time build step, and the daemon installs the dependencies before bundling. That means the host needs npm-registry access at install and update time. Updates: `paseo plugin update command-center`.

See [__doc.md](./__doc.md) §5f for the bundler rules this plugin has to respect.

## Development

```bash
npm install
npm run typecheck
npm test
```

Storage layout on the daemon host:

```
$PASEO_HOME/plugins/command-center/
├── commands.json    # the command library
├── categories.json  # known category labels
├── history.json     # the last N runs (settings.historyLimit)
└── schedules.json   # scheduleId ↔ command links for the scheduler bridge
```

## Versions 0.8.0–0.12.1 — roadmap §8 features (2026-11-11)

Five roadmap items landed in sequence, each its own release and annotated tag:

- **0.8.0 — sharing.** A versioned JSON bundle (`command-center/commands`, v1)
  exports the whole library or a selection; imports accept the bundle or a bare
  `commands.json` array, by paste or by fetching a raw http(s) JSON URL.
  `merge` updates matching commands by id/name and keeps local favorites and run
  counters; `copy` adds fresh ids and de-duplicated names and remaps workflow
  step references. See [__doc.md](./__doc.md) §15.
- **0.9.0 — per-agent fan-out.** The run dialog targets any number of existing
  agents alongside the selected workspaces; a selected agent replaces the
  new-agent run for its own workspace, and each target carries its host so a
  remote agent without a loaded workspace still reaches its daemon. §16.
- **0.10.0 — typed parameters.** Inputs carry `kind` (`text` / `file` /
  `workspace`), picked per `{{input:…}}` token in the editor. Workspace inputs
  render a picker; file inputs add `Browse…`, a read-only directory browser
  backed by the local daemon's file explorer. §17.
- **0.11.0 — usage analytics.** A `Most used` summary (top three by successful
  runs) and a usage-first library ordering over the existing server-owned
  `useCount`. §18.
- **0.12.0 — read-only dashboard.** A read-only view of the library and recent
  runs, first shipped as a loopback web page. §19.
- **0.12.1 — dashboard moved into Paseo.** The external-browser page was
  replaced by a native `Dashboard` tab inside the Command Center screen, plus a
  `view=dashboard` deep link and a `/cc dashboard` subcommand; the loopback HTTP
  server and its token were removed. §19.

**Verification:** `tsc --noEmit` clean and vitest **19 suites / 194 tests** green
(35 new tests across `share`, `targets`, `variables`, `analytics` and
`dashboard`). The new UI surfaces were not rendered in the app during this
pass; the pure modules and RPC contracts they call are unit-tested.

Still open in §8: keyboard shortcuts (no keybinding API in the 0.15.3 SDK),
automatic cross-host store sync (the client-side `PaseoApi` has no plugin RPC),
and composer pills / timeline run cards (host constraints, §5e).

## Version 0.7.0 — Paseo 0.15.0 and workflows (2026-11-09)

Closes the two open stage items: the mandatory 0.15.0 hook migration and
roadmap item 1 (workflows). Full design notes and evidence: [__doc.md](./__doc.md)
§14. New functionality → second-digit bump; `requirements.paseo` raised to
`>=0.15.0`, both SDK pins to `^0.15.3`.

- **Lifecycle hooks migrated** — `server.on` / `server.before` are deprecated
  in 0.15.0 (removed after 2027-04-30), so all four registrations now use
  `server.addHook`: `agent.turn.after`, `workspace.create.after`,
  `agent.archive.after` and `agent.open.before`. Bodies and payloads are
  unchanged (the request hook still receives `{ request }` and returns it).
- **Workflows** — a `workflow` command is an ordered chain of saved
  prompt/shell commands with `always` / `on success` / `on failure`
  conditions, edited as step cards in the command form and shown as
  `A → B → C` in the library. Steps are validated before anything runs
  (no self-reference, no missing command, no nesting), run sequentially
  against the same workspace, keep their own provider and MCP servers, and
  produce one history entry with a per-step summary. Workflows are local,
  unscheduled and not offered as composer attachments, and steps do not chain
  output (see [__doc.md](./__doc.md) §14.3).

**Verification:** typecheck clean, vitest **14 suites / 159 tests**, no
`server.on(` / `server.before(` left in the plugin, and the fake server in the
RPC tests exposes `addHook` only. Live on an isolated 0.15.3 daemon (scratch
home, its own loopback port, production `~/.paseo` untouched): installed from
the working tree, status `running`, `[paseo] Plugin ready`, 21 RPC methods, no
`Unknown lifecycle hook` errors — the four `addHook` names are accepted by the
shipped host.

## Version 0.6.0 — the §12.3 recommendations (2026-11-01)

Implements all four recommendations recorded by the 0.14.0 pass; full
design notes and evidence: [__doc.md](./__doc.md) §13. New functionality →
second-digit bump; `requirements.paseo` raised one step, to `>=0.14.0`.

- **`command_center_run` agent tool** (`defineAgentTool`) — runs a saved
  command by name from inside any agent; delivered on every interactive
  session open through the hook's `tools` map (the SDK has no global tool
  registration). Shell → a terminal in the agent's own workspace; prompt →
  a **new** agent there with the stored provider and MCP servers, never the
  calling agent (no self-prompt recursion).
- **Session-open MCP re-derivation** — runs against an *existing* agent
  register the command's MCP servers in a per-agent registry; on the next
  `resume`/`refresh` reopen the hook contributes the names the agent's
  saved config lacks, launch-only, with the collision check reading the
  daemon's own agent record and failing safe to skip on any unknown state.
- **"Refresh Command Center tools on this agent"** — a `context: "agent"`
  Command Center action on the new `agents.ref(id).reload()`, which reopens
  the session and re-derives both contributions.
- **Turn-aware dispatch** — the run dialog asks what happens when the
  existing-agent target is busy: `interrupt` (daemon default) or `steer`.
  (The protocol has no `queue` value.)
- **Deep links** — `view`/`command`/`schedule` screen params, used by `/cc`
  and by the "Show command" actions in the history and schedules tabs.

**Verification:** typecheck clean, vitest **13 suites / 149 tests**, both
entries built by the real 0.14.0 host compiler with zero deprecated strings
(plus a negative control), the manifest gate rejecting an older daemon and accepting 0.14.0, and `running` with `[paseo] Plugin ready` and **21 RPC
methods** in an isolated 0.14.0 daemon.

## Version 0.13.0 — the §20.5 recommendations (2026-11-16)
The eight suggestions recorded in [`__doc.md`](./__doc.md) §20.5, all built on
the 0.16.0 surface:

- **Live activity feed** — a `command-center.events` subscription
  (`defineSubscription`). Every run, schedule change and session-open decision is
  pushed to the screen with the whole current feed (20 events), so History and
  Schedules refresh themselves and the dashboard shows a "Live activity" list.
- **Agent metadata** — a prompt run stamps `command-center: { commandId,
  commandName, runId, at }` on the agent it created, and every session open
  records `command-center.provisioning: { mode: mcp|tool|skipped, reason, at }`.
  A recorded `mcp` mode skips the next capability probe.
- **Idempotent workspace bootstrap** — the bootstrap automation stamps
  `command-center: { bootstrappedAt, commandId, commandName }` on the workspace
  via `setMetadata` and skips a workspace that already carries it.
- **Quiet runs** — a "Quiet run" toggle in the run dialog creates the agents as
  `background` agents (out of tabs, lists and attention); a new setting decides
  whether background agents get the agent tool and the launch-only MCP servers
  at all.
- **Save as command** — a composer item (`addComposerItem`) saves the current
  prompt into the `Inbox` category, named after its first line.
- **Deep links** — `run=<commandId>` opens the run dialog prefilled, and the
  screen title follows the params (`PluginScreenTitle` as a function).
- **Provider controls** — the run dialog and the command editor render what the
  provider declares (`providers.listControls`: toggles and selects); a command
  can pin them (`providerOptions`) and a run can override them.
- **Real workflow outcomes** — each workflow step waits for its agent's turn
  (`waitForFinish`, default 900 s, 30–3600 s) so `on success` / `on failure`
  gates on the actual result; a timeout or provider error records the step as
  failed.

**Verification:** typecheck clean, vitest **21 suites / 208 tests**.

## Compatibility

Paseo **0.23.0 (2026-12-28)** verified, `requirements.paseo >=0.23.0`, SDK `@getpaseo/plugin ^0.23.0` + `@getpaseo/client ^0.23.0` — compatible. **0.18.0 adopts the Paseo 0.23.0 APIs**: explicit `daemon.read`/`automation.manage` RPC permissions, `server.dataDir` storage with migration, `server.paseo` for background hook work, and `theme.colors.accentForeground` for accent text. **0.17.3 is the 0.23.0 pass** (pins and documentation only; no source change; the `@deprecated` set is unchanged and none is used; plugin RPCs and subscriptions declare no `permissions`, so the new `daemon.manage` default applies and the owner keeps access). Earlier, Paseo **0.21.1 (2026-12-11)** verified, `requirements.paseo >=0.17.0`, SDK `@getpaseo/plugin ^0.21.1` + `@getpaseo/client ^0.21.1` — compatible. **0.16.1 is the 0.21.1 pass**: the declarations add only opt-in surface (sidebar-view controller, chat footer items, `ProjectIcon`, `PluginTheme.fontSize`, a `waiting` indicator, notifications from agent tools, a `suppressed` notification result), none of it adopted; the session-open hook echoes the new read-only `capabilities` field and the 0.21.1 host accepts it, and the agent tool's test fake supplies the now-required `notifications`. Earlier, at 0.20.0 (2026-12-07), `@getpaseo/plugin ^0.20.0` + `@getpaseo/client ^0.20.0` was compatible, **no deprecated API in use**, and the 0.19.2 → 0.20.0 declarations add **no new `@deprecated` mark**. This release is pins and documentation only; the review found no defect to fix. Two things are worth knowing. First, the `@getpaseo/client` pin is not optional: `@getpaseo/plugin@0.20.0` declares `@getpaseo/client@0.20.0` as a peer, so `npm install` refuses to mix it with the 0.19 line (`ERESOLVE`) — the two moved together. Second, a Claude agent that carries stored MCP servers needs a Claude Code build that speaks 0.20.0's stdin MCP transport — the host enforces it, and this plugin pins no version. **0.16.0** adopts the 0.20.0 actions: *Open the Command Center library* (default `Mod+Shift+K`, rebindable in Settings → Shortcuts) and *Open the Command Center history* are plugin actions alongside the menu rows, and the agent panel declares `minWidth: 380`. The same 0.16.0 release also adds the library as a workspace **panel** (`view` + `q` params, one tab per view, `minWidth: 480`): the workspace row, both actions and `Mod+Shift+K` open it *beside* the agent, while the global entries and `/cc` keep opening the screen — the panel renders the same component, so there is one library, not two. The scheduler bridge keeps calling `schedule/*` on `@getpaseo/client/internal/daemon-client`; that surface is unchanged. Earlier, at 0.19.0 (2026-12-03), the plugin was verified with no API migration and **no deprecated API in use**. Paseo 0.19.0 deprecated `openPanel` in favour of the workspace layout API; this plugin never called it (the Command Center items use `openScreen`, and the agent panel and workspace badge are registrations), so nothing had to move. Earlier evidence remains valid: The 0.16.0 → 0.17.1 diff is additive for both packages (worktree management and hooks, provider installation metadata, `appendSystemPrompt`, `focusHost`; `listCheckoutWorktrees`/`inspectProviderInstallation`/`checkProviderUpdates` on the daemon client), nothing was removed, and the nine `schedule*` methods the scheduler bridge calls are unchanged. 0.13.4 moved only the pins so the build type-checked against the current SDKs; **0.14.4** then adopted 0.17's `appendSystemPrompt` (provenance instructions) and `focusHost` (history target links), which raised the floor to `>=0.17.0` — a 0.16.x daemon rejects `appendSystemPrompt` in the hook result and would fail every session open. Current plugin version: **0.14.6** — the 0.19.0 verification patch over **0.14.5** (0.18.1 verification) and **0.14.4**, which brought the 0.17.x improvements (agent panel, workspace row badge, history target links, provenance instruction), on top of the 0.13.4 verification, which also corrected four stale statements that called interrupt “the daemon default” (0.17 makes agent sources wait for the turn to end when the field is omitted) without changing behaviour, since every UI dispatch already sends its choice. 0.13.3 was the patch that keeps `metadata` out of the `agent.open.before` result (the 0.16.0 host rejects that change and fails every prompt) and records the provisioning marker through `setMetadata` instead.

Full detail: [__compatibility.md](./__compatibility.md); technical evidence: [`__doc.md`](./__doc.md) §20–§21.
