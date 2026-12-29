# session-manager — Technical Documentation

## Overview

`session-manager` is a Paseo plugin that browses and deletes the **native
session stores** of the coding agents connected to Paseo. It exists because
Paseo can *import* an agent session, but nothing in Paseo or its SDK removes the
transcripts that accumulate on disk.

The plugin runs in the Paseo daemon subprocess (full filesystem and process
access on the daemon host) and renders a React Native panel in the Paseo app.

### Host typography (plugin 0.2.0)

Since 0.10.2 the panel takes its scale from `theme.fontSize` (Paseo 0.21.1
`PluginFontSizes`, already scaled by Settings → Appearance) through
`typographyFromHostSizes` in `shared/host-fonts.ts` — an identical module to
command-center (see that plugin's `__doc.md` § 5b for the reasoning). Every
hardcoded `fontSize: N` goes through `scaledFont(N, typography)`. No `fontFamily`
is set: the host's `--paseo-ui-font` rule applies the interface font itself, and
the theme carries no font families, so monospace text uses its own `"monospace"`
stack. Before 0.10.2 the module parsed `@paseo:app-settings` out of web
`localStorage` in `client/web.ts`; that file is deleted and no `client/` module
reads page storage any more.

## Compatibility

Current: **verified against Paseo `0.16.0` (2026-11-16, SDK
`@getpaseo/plugin@^0.16.0`)** — compatible with **no API migration**: the one
breaking 0.16.0 change (`agent.turn.after.timeline` removed) does not reach a
plugin that registers no turn hook, and every registration, hook name and UI
import this plugin uses is unchanged and non-deprecated. Only the development
pin moved (`^0.15.0` → `^0.16.0`); `requirements.paseo` stays `>=0.15.0`
because 0.6.0 adopts no newer host API (§22).

Earlier, **verified against Paseo `0.15.0` (2026-11-03, SDK
`@getpaseo/plugin@^0.15.0`)** — compatible after a mandatory migration: the
only lifecycle hook this plugin registers moved from the deprecated
`server.on("agent.closed")` to `server.addHook("agent.close.after")`, shipped
as `0.3.4`, with `requirements.paseo` `>=0.14.0` → `>=0.15.0` and the SDK pin
`^0.14.0` → `^0.15.0` (§19).

Earlier, **verified against Paseo `0.14.0` (2026-10-30, SDK
`@getpaseo/plugin@^0.14.0`)** — compatible, and the two deprecations this
plugin carried were **migrated** (the `client/react-native` UI entry and the
`addWorkspacePanel` `context` field), shipped as `0.2.3`; the manifest range
moved `>=0.8.0` → `>=0.14.0`, following the `agents.ref(id).reload()` call that
`session-manager.refresh` introduced (§18).

Earlier, verified against Paseo `0.12.0` (2026-10-21, SDK
`@getpaseo/plugin@0.12.0`) — no API migration was needed; the one change is
the `client/web.ts` DOM-global fix (§16).

Earlier, verified against Paseo `0.10.1` (2026-09-29, SDK `@getpaseo/plugin@0.10.1`):
no code changes required, and the manifest range `>=0.8.0` already covered it.

### Installation

```bash
paseo plugin add https://github.com/SirafimsBrain/Paseo-Plugins.git:session-manager
```

Every import in this plugin is supplied by Paseo itself (`@getpaseo/plugin/*`, `zod`, `react`, `react-native`, `@tanstack/react-query`, `@types/node`, Node built-ins), so the manifest declares no `build` step: the daemon clones the repository into `~/.paseo/plugins/session-manager/<revision>/checkout/session-manager`, bundles it there and needs no npm-registry access — the command above is the whole installation. Verified on 2026-10-02 against Paseo `0.10.3` with a static reproduction of the host's bundler boundary check against a staged copy: no boundary errors in either bundle; the live Git install on 0.10.3 reached status `running` with an empty checkout of 4.2 MB (no `node_modules`). The host-side rules this relies on are documented in [command-center's __doc.md](../command-center/__doc.md#5f-version-051--install-time-resolution-and-the-host-bundler-boundary).

### 0.10.x changes affecting this plugin

Paseo 0.10.0 (2026-09-28) and 0.10.1 (2026-09-29) are **additive** for every API this plugin uses:

- **OpenCode v2 support** added — the plugin's OpenCode provider adapter uses the vendor CLI (`opencode session list/delete/export`), which is automatically compatible with OpenCode v2 when the CLI is updated. The adapter does not depend on internal schemas.
- **Password checks for relay connections** added — this is a daemon/network-layer change; the plugin runs in the daemon subprocess and accesses local files/CLI directly, so it is unaffected.
- **Settings reorganization** — the plugin registers its own host-scoped settings screen via `client.addSettingsScreen`; the Paseo Settings UI reorganization does not affect plugin settings screens.
- **Bug fixes** (workspace sidebar persistence, agent import, daemon startup, Pi/OpenCode/Codex edge cases) — none affect the plugin's RPC surface, provider adapters, or client contributions.

The 0.9.0 → 0.10.0 SDK diff touches only additive declarations and bug fixes. The version was bumped to 0.2.1 (patch) to reflect the SDK dependency update.

Verification (with `@getpaseo/plugin@0.10.1` installed):
- `npm run typecheck` passes
- `npm test` passes (8 suites, 70 tests)

<details>
<summary>Historical: 0.9.0 compatibility notes</summary>

Verified against Paseo `0.9.0` (2026-09-22, SDK `@getpaseo/plugin@0.9.0`):
no code changes required, and the manifest range `>=0.8.0` already covers it.

- The 0.9.0 plugin changelog is additive for every API this plugin uses:
  `defineRpc`, `server.handle`, `defineSettings` / `server.registerSettings`
  (the new `read()` / `subscribe()` settings handle is optional and unused
  here), `client.addWorkspacePanel` / `addSettingsScreen` /
  `addCommandCenterItem`, `useRpc` / `useSettings`, and
  `navigation.openAgent({ agentId })` (the new optional `serverId` changes
  nothing at the existing call site). The changed `assistant_message` /
  `tool_call` transformer behaviour does not apply: the plugin registers no
  timeline transformers.
- The SDK diff `0.8.0 → 0.9.0` touches only additive declarations
  (`useHosts`, `getPaseoClient`, `openExternalUrl`, `ExternalLink`,
  `navigation.openBrowser`, the server settings handle, sub-agent
  `parentSessionId` / `toolCallId`) plus a heartbeat-lease fix.
- Verification (throwaway copy with `@getpaseo/plugin@0.9.0` installed):
  `npm run typecheck` passes, `npm test` passes (8 suites, 70 tests).
</details>

## Session store audit (verified 2026-09-21, Paseo 0.8.0)

The original revision of this plugin only managed `~/.acpx/sessions/`. That
store belongs to the **standalone `acpx` CLI** (`npm i -g acpx`, package
`acpx@0.13.2`, repository `openclaw/acpx`), which is a separate product from
Paseo:

- `/opt/Paseo/resources/app.asar` contains **zero** occurrences of the string
  `acpx` (case-insensitive grep).
- Paseo spawns each provider directly, e.g. `npx -y cline@3.0.46 --acp`,
  `kilo acp`, `npx -y @qwen-code/qwen-code@0.20.1 --acp`, and the built-in
  opencode provider. Paseo's own agent records live in
  `$PASEO_HOME/agents/<sanitized-workspace>/<agentId>.json`.

Conclusion: the acpx store is unrelated to Paseo agents, so the plugin had to be
extended to the real stores. The verified layout on a Linux host:

| Agent               | Store location                                                        | Notes |
| ------------------- | --------------------------------------------------------------------- | ----- |
| Cline (`cline@3.x`) | `~/.cline/data/sessions/<sessionId>/<sessionId>.{json,messages.json,compaction.json}` and SQLite `~/.cline/data/db/sessions.db` (`sessions` table), `session-search.db`, `tasks.db`, `teams.db`, `hub-events-hub-production.db` | Deleting only the directory leaves a dangling row in `sessions.db`, which is why deletion goes through `cline history delete` |
| OpenCode (`opencode-ai@1.18.x`) | SQLite `~/.local/share/opencode/opencode.db` (`session`, `message`, `part`, FK `ON DELETE CASCADE`), plus `storage/session_diff/`, `snapshot/`, `tool-output/` | The database reached 543 MB on the audited machine |
| Kilo CLI (`@kilocode/cli@7.7.x`) | SQLite `~/.local/share/kilo/kilo.db` (same schema family as OpenCode), plus `storage/session_diff/`, `snapshot/` | Kilo is an OpenCode fork and keeps the same `session` commands |
| Qwen Code (`@qwen-code/qwen-code@0.20.x`) | `~/.qwen/projects/<sanitized-cwd>/chats/<sessionId>.jsonl`, sidecars `~/.qwen/plans/<sessionId>.md`, `~/.qwen/todos/<sessionId>.json`, runtime registry `~/.qwen/sessions/<pid>.json` | `qwen sessions list` exists, `qwen sessions` has no delete command |
| Kimi Code CLI (`@moonshot-ai/kimi-code`) | `~/.kimi-code/sessions/<workDirKey>/<sessionId>/` with `state.json`, plus master index `~/.kimi-code/session_index.jsonl` (NDJSON) and occupancy locks under `~/.kimi-code/locks/sessions/` | No `session list`/`delete` CLI: sessions are listed and deleted from disk directly; export via `kimi export <id> -o <path>` (ZIP) |
| Pi (`@earendil-works/pi-coding-agent@1.6.x`) | `$PI_CODING_AGENT_DIR/sessions/<--sanitized-cwd-->/<timestamp>_<sessionId>.jsonl` (default `~/.pi/agent`), one JSONL transcript per session whose first line is the `session` header | No `session list`/`delete` command: sessions are listed and deleted from disk directly; export via `pi --export <file> <output>` (HTML), §25 |
| acpx CLI (`acpx@0.13.x`) | `~/.acpx/sessions/index.json` (`schema`, `files`, `entries`), `<id>.json`, `<id>.stream.ndjson` | Unrelated to Paseo, kept for parity |

Paseo agent records reference the native session through
`persistence.sessionId`, `persistence.nativeHandle`, and `runtimeInfo.sessionId`,
which is what the plugin uses to detect that a transcript is still owned by a
Paseo agent.

## Architecture

```
session-manager/
├── paseo-plugin.json            # Plugin manifest (id, description, requirements)
├── index.server.ts              # Server entry: settings + RPC bindings
├── index.client.tsx             # Client entry: panel, settings screen, Command Center items
├── shared/
│   ├── session-manager.ts       # Zod schemas + defineRpc contracts
│   ├── session-summary.ts       # Due/risky/size aggregation shared by panel + sidebar row
│   ├── settings.ts              # Host-scoped settings definition
│   ├── providers.ts             # Client-safe provider catalog (labels, CLI binaries)
│   ├── panel-params.ts          # Workspace panel params/identity/title (per-provider tabs)
│   ├── agent-sessions.ts        # Per-agent panel filtering of the shared listing
│   └── host-fonts.ts            # Host Appearance settings parsing + font scale math
├── server/
│   ├── session-manager.ts       # Aggregation, safety guards, RPC handlers, listing cache
│   ├── exports.ts               # "Export before delete" file writer
│   ├── paseo-agents.ts          # Paseo agent records -> session id index
│   ├── exec.ts                  # CLI discovery, execution, tolerant JSON parsing
│   ├── util.ts                  # Home paths, sizes, atomic index writes, formatting
│   ├── compact.ts               # SQLite VACUUM compaction of a provider store
│   ├── data-dir.ts              # server.dataDir adoption + legacy data migration (0.12.0)
│   ├── binary-overrides.ts      # Explicit per-agent CLI paths from settings (0.14.0)
│   ├── sqlite-read.ts           # Read-only string/row queries over opencode.db (0.13.0)
│   ├── untrusted.ts             # Untrusted-workspace ledger for export warnings (0.9.3)
│   └── providers/
│       ├── types.ts             # ProviderAdapter contract
│       ├── registry.ts          # Registry of all providers
│       ├── cli.ts               # Factory for CLI-backed providers
│       ├── cline.ts
│       ├── opencode.ts
│       ├── kilo.ts
│       ├── qwen.ts
│       ├── kimi.ts              # Kimi Code CLI (0.4.0)
│       ├── pi.ts                # Pi (0.8.1)
│       └── acpx.ts
├── client/
│   ├── session-manager-panel.tsx
│   ├── agent-sessions-panel.tsx # Per-agent sessions panel (addAgentPanel, 0.7.1)
│   ├── settings-screen.tsx      # Editor for the host-scoped settings
│   ├── sidebar-item.tsx         # Footer status row + summary popover (0.5.0)
│   ├── intent.ts                # Panel filters handed over by Command Center items
│   ├── present.ts               # Display helpers shared by both panels (0.7.1)
│   ├── session-slash.ts         # /sessions slash-command grammar (0.7.1)
│   └── use-host-typography.ts   # hook: host font settings → scale + families
└── tests/                       # vitest suites (`npm test`)
```

### Provider adapter contract (`server/providers/types.ts`)

```ts
interface ProviderAdapter {
  id: string;      // stable store id, matches the Paseo provider id where one exists
  label: string;   // display label
  list(): Promise<ProviderListResult>;
  delete(ids: string[]): Promise<ProviderDeleteResult>;
  // Optional: dump one session to `outPath` so it survives a delete.
  exportSession?(input: { id: string; outPath: string }): Promise<ProviderExportResult>;
  exportExtension?: string;
}
```

`ProviderListResult` reports the sessions, whether the store/CLI was
`detected`, the `detail` string shown in the UI (path or CLI binary), whether
`deletable` is currently possible, the whole-store size (`storeBytes`), and a
non-fatal `error`.

Storage strategy per adapter:

- **CLI-backed** (`cline`, `opencode`, `kilo`): listing and deletion are driven
  by the vendor's own session commands through `createCliProvider`
  (`server/providers/cli.ts`). This keeps the plugin independent of private
  schemas and lets the agent clean up its own indexes, snapshots and rows.
  Cline falls back to scanning `~/.cline/data/sessions` for listing when its CLI
  is missing, but then reports `deletable: false` instead of editing the SQLite
  history by hand.
- **File-backed** (`qwen-code`, `kimi`, `pi`, `acpx`): transcripts and records are
  removed directly, because none of these agents offers a delete command.
- **Exports**: every adapter implements `exportSession`. The CLI factory uses
  the vendor command when one exists (`opencode export` / `kilo export` print
  JSON on stdout, `cline history export --output` writes an HTML transcript);
  the file adapters copy the raw transcript (`*.jsonl` for Qwen, record + stream
  `.ndjson` for acpx), Kimi shells out to `kimi export <id> -o <path>` for a
  ZIP (`exportExtension: "zip"`, §20) and Pi shells out to
  `pi --export <transcript> <output>` for an HTML transcript
  (`exportExtension: "html"`, §25). Verified 2026-09-21 against the
  installed CLIs (`cline@3.x`, `opencode-ai@1.18.x`, `@kilocode/cli@7.7.x`).
- **Qwen sidecars**: deleting a session removes the transcript, `plans/<id>.md`,
  `todos/<id>.json`, and `file-history/<id>/`. The `file-history` directories
  are keyed by session id (verified against `chats/<id>.jsonl` on a live store),
  and Qwen itself cleans that tree with its own `.file-history-cleanup` marker,
  so removing the session's own directory is the documented behaviour, not a
  guess. The runtime registry `~/.qwen/sessions/<pid>.json` is never touched.
- **Kimi index**: deleting a Kimi session removes the session directory under
  `sessions/<workDirKey>/<id>/` and then rewrites `session_index.jsonl` without
  that id (best effort: a failed prune is swallowed because the directory
  removal already decided, §20).
- **Sizes**: file-backed stores report an exact `sizeBytes` per row (transcript
  plus sidecars, the whole session directory for Kimi). OpenCode and Kilo keep transcripts in SQLite tables, where
  per-session byte attribution is only possible by reading the private schema,
  which this plugin does not do for sizes; rows report `sizeBytes: null` and the
  panel shows the whole database size (`opencode.db` + `-wal` + `-shm`) under
  "Stores". (Read-only exceptions since 0.13.0/0.14.0, §32–§33: OpenCode project
  directories and the `running` flag come from `opencode.db` queries, never writes.)

### CLI discovery (`server/exec.ts`)

The daemon is usually started from the desktop session, whose `PATH` frequently
misses version managers, so `resolveBinary` searches `PATH` first and then
`~/.local/bin`, `~/bin`, `~/.opencode/bin`, `~/.bun/bin`, `~/.local/share/pnpm`,
`~/.volta/bin`, `~/.nvm/versions/node/*/bin`, `/usr/local/bin`,
`/opt/homebrew/bin`, and the Windows npm/pnpm locations. An explicit
`binaryPaths` setting (0.14.0) is tried before that search
(`server/binary-overrides.ts`), and CLI-backed adapters can require a
`--version` pattern so a same-named program shadowing the real CLI on `PATH`
is skipped (OpenCode, 0.13.0, §32.1). Binaries run through
`execFile` without a shell, with a timeout and bounded output; `parseJsonLoose`
recovers JSON from output that carries banners or log lines (the `kilo` CLI
prints an ASCII banner).

### Safety guards and the listing cache (`server/session-manager.ts`)

Before deleting, the handler reads the provider's session list and refuses when:

1. the session is still **running** — detected from Cline's `status`/`pid`,
   Qwen's `~/.qwen/sessions/<pid>.json` registry with a `kill(pid, 0)` check,
   Kimi's occupancy lock directory `~/.kimi-code/locks/sessions/<id>`, an
   open (not closed) acpx record, Kilo's CLI `status.type !== "idle"`, or
   OpenCode's read-only `session_v2.time_busy`/`time_idle` columns (0.14.0, §33.1); or
2. a Paseo agent record references the session id and is **not archived** —
   deleting it would break resume for that agent in Paseo.

Both refusals carry an actionable message; the panel exposes a force delete that
the user has to confirm explicitly. Archived Paseo agents never block deletion,
because that is exactly the stale-session case this plugin targets.

Provider listings live in a module-level cache with a 30 s TTL, because a
delete request always re-reads the same store a list request already paid for,
and every CLI-backed scan costs a process spawn. The cache is the reason the
guards stay fast, and the reason a `list → delete → list` sequence does not see
stale data:

- every successful or failed delete invalidates the entry of the touched
  provider, so the next guard or list call reads fresh state;
- the panel's "Rescan" sends `refresh: true` and bypasses the cache entirely;
- the 30 s staleness window is bounded: a guard that reads a warm listing points
  at a session deleted elsewhere, and the vendor CLI reports that as a failure,
  it does not delete the wrong session.

### RPC surface (`shared/session-manager.ts`)

| RPC | Input | Output |
| --- | --- | --- |
| `session-manager.list` | `{ refresh? }` | `{ sessions, providers, scannedAt }` |
| `session-manager.delete` | `{ provider, id, force? }` | `{ deleted, error }` |
| `session-manager.delete-batch` | `{ targets: [{ provider, id }], force? }` | `{ deleted, failures }` |
| `session-manager.export` | `{ provider, id }` | `{ exported, path, bytes, error }` |
| `session-manager.refresh` | `{ agentId }` | `{ ok, error }` (0.3.3: `agents.ref(id).reload()` + listing-cache invalidation) |
| `session-manager.compact` | `{ provider }` | `{ ok, before, after, freed, databases[], error }` (SQLite `VACUUM`, §22.3) |

Since 0.12.0, `list` and `export` declare `permissions: "daemon.read"`; the
other four keep the default `daemon.manage`.

`list` runs every adapter in parallel with `Promise.all`; a failing adapter
degrades to a provider entry with an `error` instead of failing the whole scan.
The batch handler checks every target through the same guards first, groups the
allowed ids per provider so the vendor CLI is invoked once per store, and
returns per-session failures for everything the guards or the CLI refused.

### Settings (`shared/settings.ts`, `client/settings-screen.tsx`)

The plugin registers host-scoped settings that the panel reads back through
`useSettings` (`@getpaseo/plugin/client`):

| Field | Values | Default | Effect |
| ----- | ------ | ------- | ------ |
| `cleanupDays` | `0` (off) / `30` / `90` | `30` | "Due for cleanup" hint in the panel and pre-filtered Command Center commands |
| `sortOldestFirst` | boolean | `true` | Default order of the session list |
| `exportBeforeDelete` | boolean | `false` | Pre-selected "Export first" toggle in the confirmation block |
| `disabledProviders` | string[] (provider ids) | `[]` | Agents turned off in the settings screen (0.13.0): hidden from every listing, refused by delete/export/compact |
| `binaryPaths` | record (provider id → absolute path) | `{}` | Explicit CLI path per agent (0.14.0), used before the PATH search |

Every field has a zod default, because Paseo parses the stored document (`{}`
on a fresh install) before the client ever sees it. Deliberately, nothing here
triggers scheduled deletion: there is no daemon-side timer and no silent
automation — the reminder only highlights and pre-selects, the user confirms.

### Client (`client/session-manager-panel.tsx`)

- `useRpc(listSessions)` in a `@tanstack/react-query` query keyed
  `["session-manager", "sessions"]`.
- Provider chips (only providers with sessions), age chips
  (any / > 1d / > 7d / > 30d), an "Archived Paseo agents" chip, selection
  toggling, "Select all shown", and delete of a single row or the whole
  selection.
- Sort chips switch between oldest-first (the default) and newest-first; unknown
  timestamps sink to the end in both orders.
- The confirmation block previews the batch: per-provider counts with known
  sizes, the size the batch is expected to free (unknown stores are counted as
  unknown, never as zero), risky sessions, and providers where deletion is
  unavailable. Batch deletion runs in chunks of 25 with a live "Deleting x / y"
  indicator.
- One row shows "Export" (a transcript copy under `<dataDir>/exports`, the
  legacy `$PASEO_HOME/session-manager-exports` on hosts without `server.dataDir`)
  next to "Delete..."; the confirmation block offers an "Export first" toggle
  with progress and per-file failures.
- Rows linked to a Paseo agent offer "Open agent in Paseo" when the host exposes
  navigation (`navigation.openAgent`).
- The "Stores" section reports the whole-store size of every detected provider,
  so a 543 MB `opencode.db` is visible even where per-session sizes are unknown.
  A "due for cleanup" hint highlights sessions older than the configured
  threshold.
- Command Center items open the panel pre-filtered through
  `client/intent.ts`: sessions older than 30 days and archived-agent sessions
  (both pre-select the matching rows), plus the settings screen.
- All colors come from `theme.colors`; padding follows `layout.compact`;
  scrolling uses the host `ScrollView` from `@getpaseo/plugin/client/ui`.
- The confirm block lists the risks and switches the action label to
  "Yes, delete anyway" when force is required.

### Sidebar footer row (`client/sidebar-item.tsx`, 0.5.0)

`client.addSidebarFooterItem({ id: "session-manager-status", title: "Agent
sessions", Component })` adds a read-only entry point at the bottom of the
sidebar. The host passes `openScreen` / `openPopover` — **not** `openPanel`,
which exists only on the `PluginClientContext` and on Command Center callbacks
— so the row cannot open the workspace panel itself. It renders a `SidebarRow`
(icon `Database`, title as label) whose press opens a summary popover:

| Element | Source |
| --- | --- |
| Trailing badge (total, plus `· N due` when due > 0) | `summarizeSessions(...)` from `shared/session-summary.ts`; warning color while sessions are due |
| "X sessions in Y stores · Z known" | `session-manager.list` response (`sessions`, `providers`, per-session `sizeBytes`) |
| Due count / "Cleanup hint is off" | `useSettings(sessionManagerSettings).cleanupDays`, the same setting the panel reads |
| "N need force delete" | sessions with `running` or a non-archived Paseo agent |
| One row per detected provider | `ProviderStatus`: label, count, due count, whole-store size or "size unknown", and its error line |
| "Rescan" | `listRpc({ refresh: true })`, bypassing the 30 s listing cache |
| Footer hint | points at the workspace panel, which owns delete/export |

The listing is fetched **only when the popover opens** (`useEffect` in the
popover, not on mount): every scan spawns the vendor CLIs for `cline`,
`opencode` and `kilo`, and an always-visible footer row must not pay that on app
start. The popover writes the last summary back to the row, so the badge
survives closing it. Because the server caches listings for 30 s, a scan started
here is reused by the panel when it opens right after.

The "due" definition lives in `shared/session-summary.ts`
(`isOldEnough` + `needsForce` + `formatBytes`), imported by both the panel and
the row so the two surfaces cannot drift; `tests/summary.test.ts` pins it.

## Extending to a new coding agent

1. Add `server/providers/<agent>.ts` exporting a `ProviderAdapter`. If the agent
   ships session commands, reuse `createCliProvider` with its list/delete argv
   and a row mapper.
2. Append it to `providers` in `server/providers/registry.ts`.

No other file changes: list, delete, batch delete, guards, status reporting and
the UI adapt automatically. Prefer a provider id equal to the Paseo provider id
so Paseo agent links can be matched.

## Data flow

```
Client panel ──useRpc──▶ shared contracts ──▶ index.server.ts `server.handle`
                                                   │
                                                   ▼
                          server/session-manager.ts (guards + aggregation)
                                                   │
        ┌────────────────────┼───────────────────────┬──────────────────────────┐
        ▼                    ▼                       ▼                          ▼
 providers/cline|         providers/qwen          providers/kimi            providers/acpx
 opencode|kilo            (~/.qwen/projects/…)    (~/.kimi-code/sessions)   (~/.acpx/sessions)
 (vendor CLI)             file store + sidecars   file store + NDJSON index record + stream
```

## Local development

```bash
cd session-manager
npm install         # installs @getpaseo/plugin and the other host modules
npm run typecheck
npm test            # vitest: guards, providers, JSON recovery, settings
paseo plugin reload session-manager
paseo plugin logs session-manager
```

## 23. Paseo 0.17.1 — compatibility pass (2026-11-22, plugin 0.6.1)

Verified against the **stable Paseo 0.17.1** release
(<https://github.com/getpaseo/paseo/releases/tag/v0.17.1>) on this machine
(`paseo --version` → 0.17.1). Patch bump 0.6.0 → 0.6.1: SDK pin and documentation
only — **no source file changed and no deprecated API was found**.

### 23.1 Surface this plugin uses, re-checked against 0.17.1

| Plugin usage | 0.17.1 contract | Verdict |
| --- | --- | --- |
| `server.addHook("agent.close.after")` + `agent.archive.after` / `workspace.archive.after` | `HookHandlers` unchanged | unchanged, not deprecated |
| `server.handle` × 6 (`list`, `delete`, `delete-batch`, `export`, `refresh`, `compact`) | `defineRpc` / handler contracts unchanged | unchanged |
| `client.addWorkspacePanel({ id, title, icon, locations, Component })` | `PluginWorkspacePanelContribution`; `context` stays optional and deprecated | already migrated (0.2.3); **no `context` passed** |
| `client.addSettingsScreen` + `defineSettings` | unchanged | unchanged |
| `client.addSidebarFooterItem` → `openPopover` | unchanged | unchanged |
| `client.addCommandCenterItem` × 4 (three `context: "workspace"`, one `context: "agent"`) | `context` is a **required** union discriminant, not a deprecated field | correct as-is |
| `useRpc`, `useSettings`, `useTabState` | unchanged | unchanged; see 23.2 for `#10049` |
| `ScrollView`, `useToast`, `SidebarRow` from `client/ui` | unchanged | unchanged; the deprecated `client/react-native` entry is still not imported |
| `refreshSession` → `paseo.agents.ref(id).reload()` | `agents.ref().reload()` unchanged | unchanged |
| `PluginPopoverProps`, `PluginWorkspacePanelProps`, `PluginSurfaceProps` | unchanged, not deprecated | unchanged |

### 23.2 What 0.17.1 actually changes for this plugin

**The SDK diff 0.16.0 → 0.17.1 is additive only for `@getpaseo/plugin`.** New:
`registerWorktreeManager` and the `worktree.*` hooks, `appendSystemPrompt` on the
`agent.open.before` request, provider `installation` metadata, usage
`durationSeconds`/`observedAt`/`launch`, `ProviderSlashCommand.kind`,
`navigation.supportsFocusHost` + `focusHost`, and new ACP harness options. Nothing this
plugin calls was removed or re-typed, which is why typecheck and the full suite pass with
no source change.

One host fix lands on this plugin directly: **#10049, “Fixed plugin screens and settings
failing to use plugin state hooks”**. The panel keeps its provider filter, age filter and
archived view in `useTabState`, so the fix that makes plugin state hooks work inside plugin
screens is the reason those filters can now be trusted on 0.17.1 (18.5 and §21 introduced
them on 0.15.0/0.16.0).

The floor stays `requirements.paseo >=0.15.0`: no 0.17-only API is adopted, and the
plugin's imports are all host-supplied, so it still needs no install-time build step. The
dev pin moved to `^0.17.1` so the build type-checks against the current SDK.

### 23.3 Verification (2026-11-22)

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) against SDK 0.17.1 | **exit 0** |
| `npm test` | **13 suites / 106 tests pass** |
| Deprecated-API scan (`addSurface`, `addSidebarItem`, `openSurface`, `SettingsGroup`, `addWorkspacePanel` with `context`, `server.on(`, `server.before`, `client/react-native`) | **no hits** |
| Live daemon | **not run** — no daemon was up, so the panel, the summary popover, the six RPCs and the filters were not exercised against 0.17.1 by hand |

### 23.4 Recommendations for improvement

Ranked by value per unit of risk. None is implemented yet; each is a decision for the user.

1. **Make the “referenced by an open agent” link jump to that agent, with `focusHost`.**
   The panel already renders that link and calls `navigation.openAgent({ agentId })`
   (`client/session-manager-panel.tsx`), but on 0.17 it does not select the agent's host,
   so on a multi-host setup the jump can land on the wrong sidebar filter. Adding
   `navigation.supportsFocusHost ? { focusHost: true } : {}` is a three-line change with
   no new API surface. *Small.*
2. **A per-agent sessions panel (`addAgentPanel`).** “The transcripts of *this* agent” is
   the question a user actually asks before deleting; today the panel is workspace-scoped
   and the agent link only shows the reference. A `Sessions` agent panel could scope the
   list to the agent's provider + working directory, keep the guard/export flow, and
   delete only sessions no open agent references. The RPCs already take the filters —
   this is client surface, not new server logic. *Medium; the most useful of the five.*
3. **A `/sessions` slash command.** `addSlashCommand` exists since 0.15.0 and the plugin
   already has the intent channel (`setSessionManagerIntent`) that the Command Center
   items use; `/sessions`, `/sessions old 30`, `/sessions archived` would open the panel
   pre-filtered without going through ⌘K. Cheap, but duplicates existing entry points.
   *Small.*
4. **A sidebar view instead of the popover (`addSidebarView`).** The footer row opens a
   read-only summary popover; a real sidebar view could host the provider breakdown with
   actions. Only worth it if the popover proves too small — it is a rewrite of the row,
   not an addition. *Medium, low priority.*
5. **Do not adopt `appendSystemPrompt` or a workspace row badge here.** The provenance
   instruction is for agents a plugin *created*; this plugin deletes files and must not
   put text into unrelated agent sessions. A row badge would have to show a store-wide
   due count on every workspace row, which misleads because session stores are not
   per-workspace. Both are recorded as considered-and-rejected.

## 24. Version 0.7.1 — the §23.4 recommendations, items 1–3 (2026-11-22)

Items 1, 2 and 3 of §23.4 are shipped; item 4 (a real sidebar view) stays deferred and
item 5 stays rejected. New functionality → second digit (0.6.1 → 0.7.1), floor unchanged
(`>=0.15.0`: `addAgentPanel` and `addSlashCommand` exist from 0.15.0, and `focusHost` is
gated at runtime).

### 24.1 What was built

| # | Capability | Where | Behaviour |
| --- | --- | --- | --- |
| 1 | `focusHost` on the agent link | `client/session-manager-panel.tsx` | The “Open agent in Paseo” link on a referenced session now passes `focusHost: true` when `navigation.supportsFocusHost` is set, so the destination host is selected and sidebar filters cannot hide the agent. Clients without it navigate exactly as before |
| 2 | Per-agent sessions panel (`addAgentPanel`) | `client/agent-sessions-panel.tsx`, registered as `session-manager-agent` | `params.agentId` is the only target: the panel filters the existing listing to sessions whose `paseoAgent.id` is that agent (`shared/agent-sessions.ts`), newest/oldest by the user's order setting, with Export, a two-step delete and the same force step for a running session or one the agent still references. No second RPC: the listing already carries the link, so the panel reuses the workspace panel's query cache |
| 3 | `/sessions` slash command | `client/session-slash.ts`, registered with `addSlashCommand` (`context: "workspace"`) | `/sessions` opens the panel, `/sessions old [days]` (default 30) and `/sessions archived` open it pre-filtered with matching rows selected, `/sessions settings` opens the cleanup settings. It writes the same intent the Command Center items write, so the panel's application path is unchanged |

The display helpers the two panels share (`ageLabel`, `sessionKey`, `sortSessions`,
`errorMessage`) moved from the workspace panel to `client/present.ts` in the same change,
so the per-agent panel cannot drift from the wording of the main list.

### 24.2 Why items 4 and 5 were not built

Item 4 (a real sidebar view instead of the popover) is a rewrite of the existing
read-only row, not an addition, and the summary popover has not been shown to be too
small — it stays deferred until that is known. Item 5 stays rejected for the reasons
recorded in §23.4.

### 24.3 Verification (2026-11-22)

| Check | Result |
| --- | --- |
| `npm run typecheck` against SDK 0.17.1 | **exit 0** |
| `npm test` | **15 suites / 116 tests pass** (10 new) |
| `tests/slash.test.ts` | the whole `/sessions` grammar: no args, `old` → 30, `old 7`, `older 90`, a bare number, `archived`, `archived old 30`, `settings`, an unknown word opening plainly, and `old 0` falling back to 30 |
| `tests/agent-sessions.test.ts` | only the agent's linked sessions, an archived agent still included, an empty id matching nothing |
| Live daemon | **not run** — no daemon was up, so neither panel, the slash command nor `focusHost` navigation was exercised in a real 0.17.1 client |

## Limitations

- Deletion happens on the **daemon host**; a remote daemon deletes its own
  sessions, which is the intended scope.
- OpenCode (0.14.0) and Kilo do expose a "running" signal — OpenCode via the
  read-only `session_v2.time_busy`/`time_idle` columns (§33.1; legacy `session`
  rows report `running: false`), Kilo via the CLI's `status.type !== "idle"` —
  so an open session is refused without the force step, exactly like one
  linked to a non-archived Paseo agent. Their
  transcripts still cannot be attributed per session without reading the
  private SQLite schema for sizes, which the plugin does not do; the panel
  shows the whole `*.db` store size instead.
- Sizes are only computed where cheap: Cline session directories, Qwen
  transcripts with their sidecars, Kimi session directories, and acpx record +
  stream files. CLI-listed agents (OpenCode, Kilo) report `null`, shown as
  "size unknown".
- Kimi sessions are discovered from the `sessions/<workDirKey>/<id>/`
  directories, not from the index: an index line without a directory is not
  listed, and pruning the index on delete is best effort. Listing and deletion
  need no `kimi` binary; only export does.
- Pi keeps no per-session occupancy marker, so its rows always report
  `running: false` and an open Pi session can be deleted unless a non-archived
  Paseo agent references it. Listing and deletion need no `pi` binary; only
  export does. A transcript without a `session` header is not listed, because Pi
  cannot open it either (§25).
- The sidebar status row shows counts from a full scan when its popover opens
  and cannot open the workspace panel (the host gives sidebar items no
  `openPanel`); the panel remains the only surface for delete and export.
- The process-level listing cache serves repeated reads for at most 30 seconds;
  any delete invalidates the affected provider, and "Rescan" bypasses it.
- The plugin never archives or deletes Paseo agent records; use the Paseo UI for
  that. It only protects them from accidental transcript deletion.
- Exports land under `<dataDir>/exports` (`$PASEO_HOME/plugin-data/session-manager/exports`
  where the host provides `server.dataDir`; the legacy `$PASEO_HOME/session-manager-exports`
  folder otherwise); they are plain copies the plugin never cleans up by itself.

## Planned improvements with Paseo 0.11.0

Compatibility with the 0.11.0 prerelease (`v0.11.0-beta.5`, verified 2026-10-06)
is established: the SDK diff `@getpaseo/plugin@0.10.1 → 0.11.0-beta.5` is purely
additive for every API this plugin uses; `npm run typecheck` and `npm test`
(8 suites, 70 tests) pass against the 0.11.0 SDK; the real host compiler
(`compilePlugin` from 0.11.0-beta.5) bundles the plugin with SDK 0.11.0, with
the faithful 0.10.1 lockfile, and with host-supplied imports only; the manifest's
`requirements.paseo >=0.8.0` passes `assertPluginCompatibility` for a
0.11.0-beta.5 daemon and app; and a live Git install on an isolated
0.11.0-beta.5 daemon reached status `running` with `Plugin ready` in the logs.
No code changes are required for 0.11.0.

The following new 0.11.0 capabilities are relevant to this plugin. **They are
planned for implementation after the stable Paseo 0.11.0 release, on request:**

1. **Host-managed process execution** — `spawnProcess`, `execCommand` and
   `terminateProcess` from `@getpaseo/plugin/server` (new in 0.11.0) are the
   SDK-native replacement for the plugin's own `node:child_process` usage in
   `server/exec.ts` (the CLI discovery/deletion path used by the Cline, OpenCode
   and Kilo adapters). Beyond moving process lifecycle under the host's
   management, they add correct launching of Windows `.cmd`/`.bat` commands,
   which the current hand-rolled spawn does not handle.
2. **`agent.closed` lifecycle event** — new hook payload
   (`"agent.closed": { agent: PluginHookAgent }`). The plugin could invalidate
   its 30-second listing cache and re-evaluate the "due for cleanup" hint the
   moment an agent closes, instead of waiting for TTL expiry or a manual
   Rescan.
3. **Sidebar contributions** — `addSidebarFooterItem` (new footer slot) and the
   multi-row `SidebarRow` / `SidebarSeparator` components from `client/ui`
   provide additional entry points for the panel. Note for the future migration:
   this plugin does **not** use the deprecated `addSurface` / `addSidebarItem` /
   `openSurface` API (it contributes a workspace panel, a settings screen and a
   Command Center item), so there is nothing to migrate ~~before the
   compatibility shims are removed after 2027-03-29~~ (**the 2027-03-29 date
   was wrong — see §16.1; and §16.2 confirms it: nothing had to be migrated in
   the 0.12.0 audit either**) — only optional new surfaces to adopt.

## 16. Paseo 0.12.0 — spec conformance (2026-10-21)

Audited against the stable `0.12.0` release (2026-10-19).
Release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.12.0>.
The general spec rules (screen/sidebar API, `requirements.paseo` semantics,
ID charset, the `client/web.ts` DOM-global rule, manifest fields) are
spelled out in bunny-search §13; this section records what is specific to
session-manager.

This plugin is the **only one in the repository that needed no registration
migration**, so its 0.12.0 diff is the smallest of the five — and it is also
the plugin with the most DOM-global violations, which is a useful reminder
that "no API migration" is not the same as "conformant".

### 16.1 What 0.12.0 changed for this plugin

| Check | Result |
| --- | --- |
| Registrations used | `client.addWorkspacePanel`, `client.addSettingsScreen`, `client.addCommandCenterItem` (×4) — **none deprecated** in 0.12.0. Command Center callbacks use `openPanel(id)` and `openSettings(id)`, both current. |
| `addSurface` / `addSidebarItem` / `openSurface` | **Not used anywhere** in this plugin (confirmed by grep over `index.client.tsx` and `client/`). Nothing to migrate. This was already noted in §15 item 3 before 0.12.0 existed. |
| SDK diff `@getpaseo/plugin@0.10.1 → 0.12.0` | **Additive only** for every API used here: `registerSettings`, `server.handle`, `server.on`/`server.before`, `useRpc`, `useSettings`, `usePaseo`, `@tanstack/react-query`, `PluginWorkspacePanelProps` (incl. `navigation.openAgent`, which the panel already guards as optional). |
| `0.11.0 → 0.12.0` declarations | `client/contracts.d.ts` and `client/ui.d.ts` byte-identical. |
| **The "2027-03-29" removal date** | §15 item 3 said the compatibility shims "are removed after 2027-03-29". **Wrong for 0.12.0**: that date belongs only to `COMPAT(codexFastPreference)` and `COMPAT(pluginProviderLaunch)`. The surface/sidebar shims have no COMPAT marker and no date; the SDK tags state no removal version. Moot for this plugin (it uses none of those APIs) but the claim is struck through in §15 and corrected in the README. |
| `#7023` (protocol type imports) | No effect: this plugin imports no `@getpaseo/protocol` and — like memory-flash-client — has **no install-time build step**, because every import it references is on the host-supplied list. That property is unchanged. |
| `#6306` | `paseo plugin reload` no longer fails with a 60 s timeout while the reload is still running. |
| Other 0.12.0 plugin fixes (`#6760`, `#6690`, `#7253`, `#7110`, `#7270`, `#7341`) | None apply: no timeline items, no composer pills, no ACP agent, no `waitForReady`, no plugin preview. |
| 0.12.0 features that would matter here | `spawnProcess`/`execCommand`/`terminateProcess` (§15.1) and the `agent.closed` hook (§15.2) — both still optional adoption, neither a conformance requirement. |

### 16.2 Why `requirements.paseo` stays `>=0.8.0`

The spec says *"Raise the minimum when adopting a newer API"*. This plugin
adopts none: every registration and callback it calls exists in the 0.8-era
SDK surface, and the one 0.10-era prop it uses (`navigation.openAgent`) is
explicitly optional — the panel already renders its "Open agent in Paseo"
link only when `navigation` is present, so an older app degrades instead of
crashing. Raising the floor would lock out hosts that can run the plugin
perfectly well.

The four plugins that *did* migrate to `addScreen`/`addSidebarHeaderItem`/
`openScreen` therefore carry `>=0.11.0`, while this one keeps `>=0.8.0`. That
difference is deliberate and is the honest per-plugin floor in each case.

What did change: the SDK pin is now `@getpaseo/plugin@0.12.0` for
typecheck/tests, and 0.12.0 is the version verified.

### 16.3 The 0.12.0 cross-platform audit — two violations, fixed

The 0.12.0 client audit flags a DOM global (`window`, `document`,
`localStorage`, `navigator`, `location`) in any `client/` module other than
`client/web.ts` as a bug, and forbids HTML elements, `className` and `onClick`.

This plugin had **two** DOM-global sites — one more than any other plugin
here, because the panel builds its whole style sheet inside a `useMemo` and
inline-did the typography read:

| Target | Before | After |
| --- | --- | --- |
| `client/use-host-typography.ts` | read `globalThis.localStorage` directly | calls `readHostTypography()` from the new `client/web.ts` |
| `client/session-manager-panel.tsx` (inside the `styles` `useMemo`) | inline `readHostTypographyFromLocalStorage((globalThis as …).localStorage)` | calls the same `readHostTypography()`; the import of `readHostTypographyFromLocalStorage` is gone from the panel |
| `client/settings-screen.tsx` | clean — the one raw regex hit is the word "document" inside a JSDoc comment ("an unset or invalid document degrades to the…") | unchanged |
| HTML elements / `className` / `onClick` in `client/` | none | none |
| `"DOM"` in `lib`, `/// <reference lib="dom" />` | none | none |
| `shared/host-fonts.ts` | takes the storage object as a **parameter**, never reaches for a global | unchanged |

`client/web.ts` gates every export on `Platform.OS === "web"` and returns
`null` on native, so callers keep the `?? defaultHostTypography()` fallback —
behaviour is identical on every platform.

### 16.4 Verification (2026-10-21, this machine)

| Check | Result |
| --- | --- |
| `npm install` with `@getpaseo/plugin@0.12.0` | exit 0; lockfile updated |
| `npm run typecheck` (`tsc --noEmit`) | **exit 0** |
| `npm test` | **8 suites / 70 tests pass** |
| 0.12.0 client audit (DOM globals outside `client/web.ts`, HTML, `className`, `onClick`) | **clean** (one prose hit in a comment, no code) |
| Remaining deprecated registrations | **none** — none existed |
| Contribution ID charset | conforms (`session-manager`, `session-manager-settings`, `open-session-manager`, `open-session-manager-old`, `open-session-manager-archived`, `open-session-manager-settings`) |
| `requirements.paseo` | **unchanged `>=0.8.0`** — deliberately, §16.2 |
| Install-time build step | **none** — every import is host-supplied, so installation still needs no npm-registry access |
| Live install on a running 0.12.0 daemon | **PASS** — installed from the working tree into an isolated 0.12.0 daemon (scratch home, production config untouched): status `running`, `Plugin ready` in the log, no errors. The real 0.12.0 host compiler (`compilePlugin`) built the client entry (neither the deprecated nor the new contribution API is used, as designed). `paseo plugin reload session-manager` exits 0 and the plugin restarts cleanly (the 0.12.0 #6306 fix). |

### 16.5 Not adopted (from §15; 0.12.0 changes none of them)

1. **Host-managed processes** — `spawnProcess`/`terminateProcess`/
   `execCommand` in `server/exec.ts` (the CLI discovery/deletion path behind
   the Cline, OpenCode and Kilo adapters). Still a server-behavior change
   needing its own test pass; `node:child_process` remains legal under
   `server/`.
2. **`agent.closed` lifecycle event** — invalidate the 30-second listing
   cache and re-evaluate the "due for cleanup" hint the moment an agent
   closes. New functionality.
3. **Extra sidebar entry points** — `addSidebarFooterItem`, multi-row
   `SidebarRow`/`SidebarSeparator`. New capability.

Version `0.2.1` → `0.2.2` (the DOM-global audit fix, no API and no new
capability → last digit), annotated tag `session-manager@0.2.2`.

## 18. Paseo 0.14.0 — compatibility pass (2026-10-30)

Audited against the stable `0.14.0` release (2026-10-29).
Release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.14.0>.
The repository-wide inventory of what 0.14.0 adds and deprecates is in the
root [README](../README.md#paseo-0140--new-and-deprecated-sdk-surface-2026-10-29);
this section records what is specific to session-manager.

**Result: compatible, two deprecated APIs migrated, shipped as `0.2.3`**
(patch bump — a migration creates no new functionality), with the annotated
tag `session-manager@0.2.3`. §18.3's recommendations were then implemented on
request the same day, which is new functionality and shipped as **0.3.3**
(§18.5) with the annotated tag `session-manager@0.3.3` and the floor raised to
`requirements.paseo >=0.14.0`, because `agents.ref(id).reload()` only exists
in the 0.14.0 client (verified against the npm tarball of the release before
it, which has no `reload` member).

### 18.1 What 0.14.0 changed for this plugin

| Check | Result |
| --- | --- |
| New deprecations in 0.14.0 | **None.** The `@deprecated` set in `@getpaseo/plugin@0.14.0` is byte-identical to the previous SDK release, and `diff -rq` over the SDK shows `dist/client/` unchanged — only `dist/server/` moved (`defineAgentTool`, and `before("agent.session_open")`'s request gaining `title` / `labels` / `tools` / `mcpServers`). |
| Deprecated UI entry point | **Used → migrated.** `client/session-manager-panel.tsx` imported `ScrollView` and `useToast` from `@getpaseo/plugin/client/react-native` (exempt list `COMPAT(pluginReactNativeEntrypoint)`, **removal 2027-04-20**, with `useRevealedText`). Now imported from `@getpaseo/plugin/client/ui`, which exports both. The move happened in the same release that bumped the floor, because a `client/ui` import is not satisfiable by an older host. |
| Deprecated panel `context` | **Used → migrated.** `index.client.tsx` no longer passes `context: "workspace"` to `addWorkspacePanel` (the field's `@deprecated` text is literally *Omit context*). Runtime-verified in the shipped renderer: `addWorkspacePanel(e){ if("agent"===e.context) …; if(void 0!==e.context&&"workspace"!==e.context) throw …; return K({...e,context:"workspace"}) }` — `undefined` is accepted and normalised, so behaviour is identical. |
| The four `addCommandCenterItem` `context: "workspace"` fields | **Kept deliberately.** They are not deprecated: in `PluginCommandCenterItemContribution` the field is a required union discriminant (`global` / `workspace` / `agent`), and the renderer rejects a missing or unknown value. |
| Registrations used | `client.addWorkspacePanel`, `client.addSettingsScreen`, `client.addCommandCenterItem` (×4) — none deprecated. |
| Server side | Only `server.registerSettings` + four `server.handle` calls. No `server.on` / `server.before`, so the always-empty `agent.turn_ended` `timeline` and the `addHook` documentation gap are both moot here. |
| `SettingsGroup` → `SettingsSection`, panel `params.agentId` / `addAgentPanel`, `CreateAgentRequestOptions.git` / `worktreeName` | None used; the plugin creates no agent and contributes no panel of those kinds. |
| Client audit (DOM globals outside `client/web.ts`) | Still clean — §16.3's fix holds; 0.14.0 changes neither the rule nor these files. |
| Manifest | Passes the real 0.14.0 `readPluginManifest` with the new `requirements.paseo >=0.14.0` (§18.5); the same real host code **rejects the manifest for an older daemon** with its own message (`Plugin "session-manager" requires Paseo >=0.14.0. Your daemon is …`) and accepts 0.14.0. |
| SDK pin | `package.json` / `package-lock.json` moved `@getpaseo/plugin` `0.12.0` → `^0.14.0`, because the migration now needs an API (`client/ui`'s `ScrollView` / `useToast`) that the 0.12.0 typings do not have — a pin bump is unavoidable whenever code changes, so it rides along with 0.2.3. |
| Install-time build step | Still none; every import remains on the host-supplied list (`@getpaseo/plugin`, `/client`, `/client/ui`, `/server`, `zod`, `react`, `react-native`, `@tanstack/react-query`, `@types/node`, Node built-ins) — verified against the 0.14.0 `plugin-sdk-specifiers.js`. |
| New host behaviour relevant to this plugin | **Idle agent runtimes are released after one hour** (`agents.idleRuntimeCleanup`, default on) and the saved session resumes on the next prompt — a session reopen that fires `agent.closed` and re-runs `agent.session_open`. See §18.3. |

### 18.2 Why the floor moved off `>=0.8.0`

§16.2's argument was that the floor must follow the APIs actually used, and
that this plugin used none above 0.8. That stops being true with this
migration: `ScrollView` and `useToast` are exported from
`@getpaseo/plugin/client/ui`, so a host whose `ui` entry predates them would
compile a bundle that cannot satisfy the import. The floor therefore rose to
match the API the code actually calls — a floor is an API promise rather than
a record of the newest host tested.

### 18.3 Recommendations for improvement (recorded during the pass, implemented in 0.3.3)

Each item is **new functionality** → second digit if adopted (`0.2.3 →
0.3.3`). They were recorded here rather than built during the pass, because
that task asked for a compatibility check and the migration of deprecated
API; items 1, 3 and 4 were then implemented when asked to, and item 2 was
found not to be implementable from a plugin at all. The original wording is
kept unchanged — what was actually built (and why item 2 was not) is in
§18.5.

1. **Invalidate the listing cache on `server.on("agent.closed")`.** The
   30-second listing cache and the "due for cleanup" hint currently only
   age out (see *Safety guards and the listing cache* above). With 0.14.0
   releasing idle runtimes after an hour and resuming on the next prompt,
   agents now close and reopen far more often, so the event is both cheaper
   to observe and more valuable to observe. The hook is not deprecated; this
   plugin simply does not register one yet — this is item 2 of the README's
   open list.
2. **A "stop runtime, keep the session" action on the new
   `session.can_stop_runtime` capability.** 0.14.0 adds the provider-protocol
   request/response that reports whether a live session runtime can be
   stopped. It gives the panel a middle ground — release the provider process
   and its context window pressure without deleting the transcript — which is
   exactly the trade-off this plugin's users are making today with the binary
   choice "delete".
3. **A "refresh session list" Command Center action on the new
   `agents.ref(id).reload()`.** Memory-flash ships this pattern in 0.9.4; here
   it would reopen a session and re-run `agent.session_open`, which is the
   step that invalidates stale runtime state before a list/delete.
4. **`useTabState` for the panel's filters** — survives panel reloads instead
   of resetting.
5. **Explicitly not recommended: `defineAgentTool`.** Exposing listing,
   export or **deletion** of on-disk transcripts as a tool callable by the
   agent itself inverts the trust model of this plugin — it exists so a human
   can reclaim disk. Skip it even though it is the headline 0.14.0 feature.

### 18.4 Verification (2026-10-30, this machine)

| Check | Result |
| --- | --- |
| SDK installation | `npm install` with the new pin — `package.json` and `package-lock.json` now record `@getpaseo/plugin@^0.14.0` / `0.14.0`, intentionally (§18.1). |
| `npm run typecheck` (`tsc --noEmit`) against 0.14.0 | **exit 0** |
| `npm test` | **8 suites / 70 tests pass** |
| Real 0.14.0 host compiler (`compileDirectoryPlugin` + `readPluginManifest` from the installed `app.asar`) | **Both entries compile, no boundary errors, 0 warnings**; scan finds **zero** `addSurface` / `addSidebarItem` / `openSurface` / `SettingsGroup` / `useRevealedText` / `client/react-native`. Client bundle 48 456 chars, server bundle 45 628 chars. |
| Negative control | A copy of this plugin with the old `client/react-native` import restored compiles to a bundle containing `client/react-native` (1 hit) — the scan detects the deprecated specifier rather than reporting nothing by construction. |
| 0.14.0 manifest schema + floor | Accepted with the floor this release uses; an older daemon is rejected with the host's own message. |
| Live on an isolated 0.14.0 daemon | **PASS** — scratch home (`/tmp/paseo-scratch`, `daemonVersion "0.14.0"`, own loopback port, production home untouched) with `pluginsEnabled: true`, plugin installed **from the working tree**: status `running`, `[paseo] Plugin ready`, all seven RPC methods registered (`session-manager.delete`, `.delete-batch`, `.export`, `.list`, `settings.session-manager.read` / `.reset` / `.write`), no plugin or client-contribution errors in the daemon log. The only stderr lines are Node's own `DEP0176` runtime warning, not a Paseo plugin-API deprecation. |
| Post-check cleanup | Scratch daemon stopped and its home removed; the production home was never touched. `git status` contains only the changes this pass made. |

**Not re-verified here (unchanged from §16.4):** the scratch-home install and
`paseo plugin reload` flow — the running daemon had already loaded the plugin,
and reloading a plugin the user is actively using is a live-system action this
pass did not take.

### 18.5 Implementation of §18.3 (2026-10-30, shipped as 0.3.3)

Items 1, 3 and 4 are implemented; item 2 turned out **not to be implementable
from a plugin at all** (evidence below) and item 5 stays deliberately not
done. New functionality → second digit: `0.2.3 → 0.3.3`, annotated tag
`session-manager@0.3.3`.

One consequence follows the code: **`requirements.paseo` moved to `>=0.14.0`**,
because `agents.ref(id).reload()` exists only in the 0.14.0 client — checked
against the npm tarball of the release before it, which has no `reload` member
at all. The other two adopted APIs are older, so `reload()` alone sets the
floor. Verified with the real host parser: an older daemon is rejected with the
host's own message, 0.14.0 is accepted.

| # | Recommendation (§18.3) | Status |
| --- | --- | --- |
| 1 | Invalidate the listing cache on `server.on("agent.closed")` | **Implemented.** `index.server.ts` registers the hook and calls `invalidateListing()` (no argument → clears every provider entry), so the 30-second cache and the "due for cleanup" hint no longer have to age out after a runtime release or a crash. One `console.log` per close, visible in `paseo plugin logs session-manager`. |
| 2 | "Stop runtime, keep the session" on `session.can_stop_runtime` | **Not implementable from a plugin — documented instead of faked.** See the evidence below. |
| 3 | "Refresh session list" Command Center action on `agents.ref(id).reload()` | **Implemented.** New `session-manager.refresh` RPC: `paseo.agents.ref(id).reload()` followed by `invalidateListing()`, exposed as a `context: "agent"` command. The command then writes a `{ refresh: true }` intent (new field on `SessionManagerIntent`) and opens the panel, so the visible list rescans immediately with `refresh: true` instead of waiting for react-query to consider the data stale. A refused reload throws and the host shows an error toast. |
| 4 | `useTabState` for the panel's filters | **Implemented.** `providerFilter` / `ageDays` / `archivedOnly` moved from three `useState` hooks to one `useTabState(tab, filterStateSchema, DEFAULT_FILTER_STATE)` — validated per tab, so a stale or foreign value falls back to the defaults. The Command Center intent now writes the whole filter set in one call (three independent setters derived from one stored object would race), and the archived chip toggles from the current state because a `useTabState` setter takes a value, not an updater. |
| 5 | `defineAgentTool` for deletion | **Unchanged — still deliberately not done**, for the reason stated in §18.3. |

**Why item 2 cannot be built (evidence, Paseo 0.14.0).**
`session.can_stop_runtime` exists only in the *provider* protocol: it is
declared in `@getpaseo/plugin/dist/server/provider.d.ts` and answered by the
host's `ProviderRuntimeSession.canStopRuntime()`
(`server/agent/plugin-provider.js`), which is consulted by exactly one
internal caller — the idle-runtime cleanup
(`server/agent/idle-runtime-cleanup/index.js`, after which it calls the
host-internal `runtime.closeIfEligible()`). Nothing on the plugin's side of
the API can ask for it: `PaseoAgentHandle` in `@getpaseo/client` exposes
`refresh`, `reload`, `send`, `respondToPermission`, `run`, `waitForFinish`,
`commands`, `archive`, `detach` and `subscribe`, and neither `PaseoApi` nor
the daemon client has a stop/close/release call — `detachAgent`
(`agent.detach.request`) only detaches a subagent from its parent. Reaching
the capability would mean *being* the provider of that session, which this
plugin is not: it reads the on-disk stores of other agents' CLIs. So the
middle ground the recommendation wanted is simply absent from the 0.14.0
plugin surface; recording that is more honest than a button that would have
to shell out and kill processes itself.

**Verification of 0.3.3 (2026-10-30, this machine)**

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) against 0.14.0 | **exit 0** |
| `npm test` | **9 suites / 74 tests pass** — up from 8 / 70: the new `tests/hooks.test.ts` proves the `agent.closed` invalidation *behaviourally* (prime the cache through `listAgentSessions()`, fire the hook, observe the provider scanned again) and covers both branches of the refresh RPC. |
| Real 0.14.0 host compiler (`compileDirectoryPlugin` + `readPluginManifest` from the installed `app.asar`) | **both entries compile, no boundary errors, 0 warnings, `deprecatedHits: []`**; client bundle 49 677 chars, server 46 237 chars. |
| Manifest floor | an older daemon is rejected with the host's own message (`requires Paseo >=0.14.0`), 0.14.0 is accepted. |
| Live daemon | **Not re-run for 0.3.3** — the isolated scratch home of §18.4 was removed after that pass; the new code is covered by the unit suites and the real host compiler above. |

## 19. Paseo 0.15.0 — compatibility pass (2026-11-03)

Audited against the stable `0.15.0` release (2026-11-03).
Release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.15.0>.
The repository-wide inventory of what 0.15.0 adds and deprecates is in the
root [README](../README.md#paseo-0150--new-and-deprecated-sdk-surface-2026-11-03);
this section records what is specific to session-manager.

**Result: compatible, but only after a mandatory migration — `server.on` is
`@deprecated` in 0.15.0, so the plugin's single lifecycle hook moved to
`server.addHook("agent.close.after")`. Shipped as `0.3.4`,
`requirements.paseo` `>=0.14.0` → `>=0.15.0`, SDK pin `^0.14.0` → `^0.15.0`.**

### 19.1 What 0.15.0 changed for this plugin

| Check | Result |
| --- | --- |
| SDK diff `@getpaseo/plugin@0.14.0 → 0.15.0` | **Server-only.** `diff -rq` over the two unpacked npm tarballs reports exactly four changed files: `dist/server/index.d.ts`, `dist/server/lifecycle.d.ts`, `dist/server/lifecycle.js`, `package.json`. **`dist/client/` is byte-identical**, so `addWorkspacePanel` / `addSettingsScreen` / `addCommandCenterItem`, `useTabState` and the `client/ui` imports are untouched by construction. |
| **Deprecated: `server.on(...)` (and `server.before(...)`)** | Both carry `/** @deprecated Use addHook with the renamed hook. Removed after 2027-04-30. */` on `PluginLifecycleRegistration`. They still work on 0.15.0 — the SDK adapter maps them through `legacyEvents` / `legacyRequests` — so the migration is deprecation-driven, not a breakage. |
| Replacement: `server.addHook(name, handler)` | Type-safe and name-validated against `pluginHookRegistry` (throws `Unknown lifecycle hook: …` for anything else). Handlers are typed `(payload, context) => Promise<result>`, so the previously synchronous close handler became `async` — the host does not wait for this event (`waits: false`), the `async` is required by the type, and the body is unchanged. |
| Hook rename used here | `agent.closed` → **`agent.close.after`**. Payload is the same object (`{ agent }`), so `event.agent.id` still works. |
| Host support | The installed 0.15.0 `app.asar` builds the plugin `server` object with `createLifecycleRegistration(...)` from `@getpaseo/plugin/internal/lifecycle`, and contains the literal `agent.close.after` — `addHook` is live on the shipped host, and the legacy `on` spelling still resolves through the same adapter. |
| Panel `context` / `client/react-native` (the pair migrated in 0.2.3) | Unaffected — `dist/client/` did not move, and neither deprecation mark changed. |
| `agent.turn_ended` `timeline` (always empty) | Not applicable — this plugin registers no turn hooks. |
| New hooks, not adopted | `worktree.create.before` / `worktree.create.after` (plugin-chosen worktree locations, the awaited `worktree.create.after` before workspace setup) — a worktree does not touch the provider session stores this plugin reads and deletes, so there is nothing to invalidate or re-scan there. See §19.3. |
| 0.15.0 host behaviour | Daemon restarts keep terminal programs running and agent recovery after a host restart is a new **opt-in** setting; both reopen sessions, which only makes the `agent.close.after` cache invalidation fire more predictably, exactly as 0.14.0's idle-runtime release did (§18.3). Plugin screens keep their local state across host disconnections (#8105) — a benefit for this panel's `useTabState` filters. |
| OpenCode shared-service finding (bunny-search §16.3) | **Not applicable.** This plugin injects no MCP servers and registers no create hook, so `requiresDedicatedV2Server` is never triggered on its behalf. |

### 19.2 Migration performed (0.3.3 → 0.3.4)

| Before (deprecated on 0.15.0) | After |
| --- | --- |
| `server.on("agent.closed", (event) => { … })` | `server.addHook("agent.close.after", async (event) => { … })` |
| test double exposing `before()` / `on()` and asserting `onHooks.has("agent.closed")` | one `addHook()` entry point and `hooks.has("agent.close.after")` |

The body is untouched: `invalidateListing()` plus one `console.log`. The
`async` is there because `HookHandlers` returns `Promise<result>`; the host
fires this event without awaiting (`pluginHookRegistry["agent.close.after"].waits
=== false`), so behaviour is identical to the synchronous version.

`paseo-plugin.json`: `requirements.paseo` `>=0.14.0` → `>=0.15.0`, because
`addHook` does not exist on a 0.14.0 host. `package.json`: `@getpaseo/plugin`
`^0.14.0` → `^0.15.0`, version `0.3.3` → `0.3.4` (deprecated-API replacement,
no new capability → last digit), annotated tag `session-manager@0.3.4`.

### 19.3 Recommendations for improvement

1. **Invalidate the listing cache on the archive events too — implemented in
   0.3.5 (§19.5).** Archiving an agent (and `workspace.archive.after` for a
   workspace) changes what the panel lists, but only `agent.close.after` dropped
   the 30-second cache, so an archived entry could stay visible — with its stale
   "still running" / "due for cleanup" hints — until the TTL aged out. Both
   events now call the same `invalidateListing()`; no new settings, patch-level.
2. **Host-managed processes — long-term prospect, deliberately not scheduled**
   (carried from §15.1). Moving the adapters that shell out onto
   `spawnProcess` / `terminateProcess` / `execCommand` from
   `@getpaseo/plugin/server` would buy two things: `.cmd` / `.bat` resolution on
   Windows, and a process tree the host owns and reaps on timeout instead of
   `node:child_process` doing it locally. Both are Windows-shaped benefits, and
   **Windows is not a priority for this plugin right now**, so the migration
   stays a future-development note rather than a planned change:
   `node:child_process` is legal in `server/` and already works on the macOS /
   Linux hosts the plugin is used on. Revisit it when Windows support becomes a
   goal, or when an adapter starts needing a structured exit code / kill
   semantics that `execFile` cannot express.
3. **Extra sidebar entry points** (carried from §18.3): `addSidebarFooterItem`
   and multi-row `SidebarRow` / `SidebarSeparator` for a status or count row.
   New capability → second-digit bump. **Implemented in 0.5.0** as a footer
   status row with a summary popover (§21). `SidebarSeparator` was not needed:
   the row opens one popover instead of rendering several sidebar rows.
4. **`defineAgentTool` stays deliberately unused** — unchanged decision: it
   would offer destructive delete operations to agent processes (§18.5).

**Not applicable in 0.15.0:** `worktree.create.before` / `worktree.create.after`
let a plugin choose worktree locations and run before workspace setup, but a
worktree is a directory, not a session store — nothing this plugin lists or
deletes lives there.

### 19.4 Verification of 0.3.4 (2026-11-03, this machine)

| Check | Result |
| --- | --- |
| SDK installation | `npm install` with `@getpaseo/plugin@^0.15.0` → `package.json` / `package-lock.json` record `^0.15.0`. |
| `npm run typecheck` (`tsc --noEmit`) against 0.15.0 | **exit 0** |
| `npm test` | **9 suites / 74 tests pass** — unchanged from 0.3.3, `tests/hooks.test.ts` now asserting the `agent.close.after` registration name. |
| Deprecated-call scan | the plugin contains **no** `server.on(` / `server.before(` call any more (only historical prose in earlier §16–§18 records). |
| Live daemon | **PASS** — installed from the working tree into an **isolated 0.15.0 daemon** (scratch home under `.tmp/`, own loopback port 6799, `pluginsEnabled: true`, production home untouched): status `running`, `[paseo] Plugin ready`, **zero** `Unknown lifecycle hook` errors in the daemon log. |
| Hook actually fires | **PASS** — `[session-manager] agent closed (<id>): listing cache invalidated` appeared on a real agent stop and again on the delete of that agent. |
| Manifest floor | `>=0.15.0` accepted by the real 0.15.0 parser (the plugin loaded and reached `running`). |

### 19.5 Version 0.3.5 — the archive-hook recommendation (2026-11-03)

Implements §19.3 item 1: the listing cache is now dropped on archiving as well
as on closing, so an archived agent or workspace stops being served from the
30-second listing cache together with the "still running" / "due for cleanup"
hints that were derived from it. Existing functionality hardened, no new
capability → patch bump `0.3.4` → `0.3.5`, annotated tag
`session-manager@0.3.5`. The manifest floor and the SDK pin do not move: both
hooks exist since 0.15.0, which `requirements.paseo` `>=0.15.0` already requires.

| Hook | Payload field used | Body |
| --- | --- | --- |
| `agent.close.after` (0.3.4) | `event.agent.id` | `invalidateListing()` + one log line |
| `agent.archive.after` (new) | `event.agent.id` | same |
| `workspace.archive.after` (new) | `event.workspace.id` | same |

All three registrations are collected and removed by the cleanup function
`contribute()` returns, so a reload unregisters them exactly as before. The
cache is global rather than per provider on this path (`invalidateListing()`
without an argument), because an archive does not tell the plugin which
provider store changed.

Verification (2026-11-03, this machine):

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | **exit 0** |
| `npm test` | **9 suites / 77 tests pass** (+3: registration/cleanup of both hooks, and one behavioural cache-drop assertion per archive hook) |
| Live, isolated 0.15.0 daemon (scratch home, own loopback port, `pluginsEnabled: true`, production home untouched) | plugin `running`, `[paseo] Plugin ready`, no `Unknown lifecycle hook` — the new hook names are accepted by the shipped host |
| `paseo workspace archive <id>` on that daemon | `[session-manager] workspace archived (wks_…): listing cache invalidated` |
| `paseo archive <agent-id>` on that daemon | `[session-manager] agent archived (…): listing cache invalidated` — followed by `agent closed (…): listing cache invalidated` from the existing hook, both in the daemon log |

## 20. Kimi Code provider (0.4.0, 2026-11-09)

Kimi Code CLI (`@moonshot-ai/kimi-code`) was added as the sixth provider. The
change is server-only — `server/providers/kimi.ts` plus one line in
`server/providers/registry.ts` — and needs **no new Paseo API**, so the manifest
floor (`>=0.15.0`) and the SDK pin (`^0.15.0`) did not move. New capability →
second digit: `0.3.5` → `0.4.0`, annotated tag `session-manager@0.4.0`.

### 20.1 Store and paths

Root is `$KIMI_CODE_HOME`, defaulting to `~/.kimi-code`:

| Path | Use |
| --- | --- |
| `sessions/<workDirKey>/<sessionId>/` | one directory per session, holding `state.json` and the transcript files |
| `session_index.jsonl` | master NDJSON index: one JSON object per line, may carry `id`/`sessionId`, `title`, `cwd`, timestamps |
| `locks/sessions/<sessionId>` | occupancy lock directory: its presence means the session is open in a live Kimi process |

There is **no `session list` / `session delete` CLI**, so listing and deletion
read and write the store directly (the same strategy as Qwen Code and acpx).
Only export goes through the vendor binary.

### 20.2 Adapter behaviour

| Operation | Implementation |
| --- | --- |
| `list()` | `discoverSessions()` walks `sessions/*/*/`, reads each `state.json`, joins the matching index line, and maps via `mapSession()`. `detected` is `isDirectory(sessions/<…>)`; `detail` is the sessions directory; `storeBytes` is `pathSize(~/.kimi-code)`; `deletable: true`. A malformed index line is skipped, never fatal. |
| Timestamps | `state.json` first (`createdAt`/`startedAt`, `lastActivity`/`updatedAt`/`lastUpdate`), then the index line, then the directory mtime for `updatedAt`. Formatting goes through `toIso`. |
| `running` | `true` while `locks/sessions/<id>` exists. A lock whose name matches no session directory is ignored, so a stale lock cannot invent a row. |
| `sizeBytes` | `directorySize(sessionDir)` — the whole session directory, which is exact and cheap. |
| `delete(ids)` | Resolves each id to its `sessions/<workDirKey>/<id>/` directory, removes it, then rewrites `session_index.jsonl` without those ids (`pruneIndex`). Directory removal decides the result; a failed prune is swallowed. A missing directory is reported per id as `session directory not found`. |
| `exportSession()` | `resolveBinary("kimi")` + `kimi export <id> -o <path>` (ZIP, `exportExtension: "zip"`, 120 s timeout). Without the CLI it returns `CLI "kimi" not found; cannot export`; an unwritten output file is reported as a failure. |

Because `running` is part of the standard `ProviderSession`, the universal safety
guard ("running sessions need an explicit force delete") works for Kimi without
an adapter-specific branch in `server/session-manager.ts`.

### 20.3 Verification (2026-11-09)

| Check | Result |
| --- | --- |
| `tests/kimi.test.ts` | **8 tests pass** — disk listing and state mapping, mtime fallback, lock-based `running`, foreign lock names ignored, missing store, directory+index deletion, already-gone session, export without the CLI |
| `npm run typecheck` | **exit 0** |
| `npm test` | **11 suites / 94 tests pass** (the whole suite, see §21.3) |
| Live daemon | **not re-run for 0.4.0** — the provider is covered by its unit suite against throwaway stores; no host API changed, so the 0.3.5 live evidence in §19.5 still describes the plugin/host contract |

## 21. Version 0.5.0 — sidebar status row and test isolation (2026-11-09)

Implements §19.3 item 3 (`addSidebarFooterItem` + `SidebarRow`), which was the
last open improvement idea, and closes the test-isolation defect found in the
0.4.0 audit. New capability → second digit: `0.4.0` → `0.5.0`, annotated tag
`session-manager@0.5.0`. No Paseo API moved: `addSidebarFooterItem` and
`SidebarRow` exist in the 0.15.0 SDK the plugin already requires.

### 21.1 The footer row

See *Sidebar footer row* above for the element table. Two design decisions are
worth recording:

1. **A popover, not the panel.** `PluginSidebarItemProps` exposes `openScreen`
   and `openPopover` only — `openPanel` lives on `PluginClientContext` and on
   Command Center callbacks. A sidebar row therefore cannot open the Agent
   sessions workspace panel; registering a duplicate screen would fork the whole
   900-line panel. The popover answers "what is on this disk, and how much of it
   is due?" and the footer text says where the destructive flow lives.
2. **Lazy scan.** The listing runs when the popover opens, never on mount. A
   full scan spawns `cline`, `opencode` and `kilo`; measured on this machine it
   costs ~0.5–2.3 s per CLI provider. The row shows a badge only after the first
   successful scan and keeps it after the popover closes.

`shared/session-summary.ts` is new and holds the pure aggregation shared with
the panel (`formatBytes`, `isOldEnough`, `needsForce`, `summarizeSessions`); the
panel's local copies were removed so the two surfaces cannot drift.

### 21.2 Test isolation fix

`tests/hooks.test.ts` primed the listing cache with the real `listAgentSessions()`
while stubbing only `providers[0]`. Every other adapter still read the machine's
home stores and spawned vendor CLIs, so the three cache assertions needed 2–3
full scans (~7 s) and hit vitest's 5 s timeout — the suite was red on this
machine even though the plugin logic was fine (measured per scan: `cline`
1245 ms, `kilo` 2266 ms, `opencode` 467 ms, `qwen-code` 8 ms, `kimi` 5 ms,
`acpx` 1 ms). `beforeEach` now stubs **every** adapter: `providers[0]` counts
calls, the rest resolve an empty listing instantly. The suite went from 20.5 s
with 4 failures to 560 ms with all green, and the README's claim that the tests
never touch the real home stores is now true.

### 21.3 Verification (2026-11-09, this machine)

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) | **exit 0** |
| `npm test` | **11 suites / 94 tests pass**, 560 ms — `hooks.test.ts` back to 7 fast tests, plus the new `tests/summary.test.ts` (9 tests: `formatBytes`, `isOldEnough`, `needsForce`, `summarizeSessions` incl. `cleanupDays: 0` and unknown sizes) |
| Version files | `package.json` and `package-lock.json` both `0.5.0` (the lockfile still said `0.3.5`, a leftover from the 0.4.0 bump, now corrected) |
| Footer row on a live daemon | **not exercised in this pass** — it is a client contribution; typecheck proves the `addSidebarFooterItem` / `SidebarRow` / `PluginPopoverProps` usage against the 0.15.0 typings, and the host's own sidebar renderer was not started. Open the sidebar footer once against a real daemon to confirm the row and the popover. |

## 22. Paseo 0.16.0 — compatibility pass, store audit and SQLite compaction (2026-11-16)

Scope of this pass: verify the plugin against Paseo 0.16.0, re-check that each
adapter manages its store correctly, and add a standard SQLite compaction for the
database-backed stores. New functionality → second digit: `0.5.0` → `0.6.0`,
annotated tag `session-manager@0.6.0`.

### 22.1 SDK diff 0.15.4 → 0.16.0 and why nothing had to migrate

The tarballs of `@getpaseo/plugin@0.15.4` and `@0.16.0` were unpacked and
diffed (`diff -rq`). For this plugin the whole diff is additive or irrelevant:

* **Breaking: `agent.turn.after.timeline` removed (#9573).** The plugin
  registers no `agent.turn.*` hook, so the removal cannot reach it. Its three
  hooks — `agent.close.after`, `agent.archive.after`, `workspace.archive.after`
  — keep their payloads; `PluginHookAgent` gained `background` and `metadata`,
  which the hook bodies do not read (they use `agent.id` / `workspace.id` only).
* **`PluginSessionOpenRequest` may now return a partial result** (optional
  `background` / `metadata`). This plugin registers no `agent.open.before`.
* **New `PluginSubscriptionContext` / `addSubscription`.** Deliberately not
  adopted in this release — see §22.5 recommendation 1.
* **`SettingsDefinition.scope` widened to `"host" | "device"`.** Additive; the
  plugin keeps `scope: "host"`, because its values describe the daemon's disk,
  not the device the panel is rendered on.
* **Client additions only** (`useComposer`, `useNewWorkspace`, `useSubscription`,
  reference API, sidebar views, workspace row badges, composer controls). No new
  `@deprecated` mark, and every symbol the plugin imports —
  `addWorkspacePanel`, `addSettingsScreen`, `addSidebarFooterItem`,
  `addCommandCenterItem`, `ScrollView`, `useToast`, `useRpc`, `useSettings`,
  `useTabState`, `SidebarRow` — is unchanged.

The plugin adopts none of the new API, so the floor stays `>=0.15.0`; only the
development pin moved to `^0.16.0`.

### 22.2 Store-management audit (read-only, this machine, 2026-11-16)

Every adapter's data source was compared with the store it reports, without
deleting anything:

| Store | Observation | Verdict |
| --- | --- | --- |
| Cline | `~/.cline/data/sessions/` holds 6 directories, `db/sessions.db` 6 rows in the `sessions` table, `cline history --json` 6 entries | consistent — the CLI, the database and the directories agree, so a listing row is always deletable through `cline history delete` |
| Cline | `~/.cline/data` is 245 MB, of which **204 MB are `hub-events-hub-production.db` plus its WAL** — hub telemetry, not sessions | **fixed**: `clineStoreBytes()` now counts the session directories plus `db/sessions.db` and `db/session-search.db` only (27.5 MB here instead of 233 MB) |
| OpenCode | `opencode.db` 744 MB, `-wal` 70 KB; `session list --max-count 500` returns 12 sessions | database is the single source of truth; nothing else needed — the size is what the compaction button is for |
| Kilo | `kilo.db` 42 MB, `session list` returns 50 sessions, each row carries `status: { type: "idle" }` | **fixed**: `running` was hard-coded `false`, so a busy Kilo session could be deleted. `status.type !== "idle"` now means running (missing status keeps `false`) |
| Qwen Code | `~/.qwen/projects/*/chats/*.jsonl` plus `plans/`, `todos/`, `file-history/` sidecars; `~/.qwen/sessions/<pid>.json` is a runtime registry | unchanged; the registry entry is never deleted (§4) |
| Kimi Code | `sessions/<workDirKey>/<id>/` + `session_index.jsonl`; lock directories mark occupancy | unchanged |
| acpx | `index.json` + `<id>.json` + `<id>.stream.ndjson` | unchanged |

One limit is recorded rather than changed: the CLI-backed adapters ask for at
most 500 sessions (`listLimit`). A store with more sessions than that hides the
older ones from both the panel and the delete guard (§22.5 recommendation 4).

### 22.3 SQLite compaction — design

* **Capability on the adapter, not a provider list in the UI.** `ProviderAdapter`
  gained an optional `sqliteStores?: () => SqliteStore[]`; only Cline
  (`db/sessions.db`, `db/session-search.db`), OpenCode (`opencode.db`) and Kilo
  (`kilo.db`) declare it. `listSessions()` reports it as
  `providers[].compactable`, and the panel renders the button only there — Qwen
  Code, Kimi Code and acpx keep their sessions as files and have nothing to
  vacuum.
* **The operation is SQLite's own.** `server/compact.ts` runs
  `VACUUM; PRAGMA wal_checkpoint(TRUNCATE);`. `VACUUM` rebuilds the file from
  its live pages, so no row is created, changed or removed: the whole point is
  to return the space a deleted transcript left as free pages. The checkpoint
  then folds the WAL back in and truncates it, which is why the reported "after"
  size is the real size on disk (`before`/`after` come from `sqliteSize()`, i.e.
  `db` + `-wal` + `-shm`).
* **Two execution paths.** The `sqlite3` CLI when `resolveBinary("sqlite3")`
  finds it (600 s timeout — VACUUM rewrites a multi-hundred-megabyte file),
  otherwise `node:sqlite` resolved through `createRequire(process.execPath)` so a
  bundler never has to know a builtin that only exists from Node 22.5. When
  neither is available the RPC answers with an instruction instead of failing
  silently.
* **RPC `session-manager.compact`** (`{ provider }` →
  `{ ok, before, after, freed, databases[], error }`). `databases[]` reports per
  file: `path`, `label`, `before`, `after`, `freed`, `error`, so a Cline store
  whose `session-search.db` is locked still reports the successful
  `sessions.db`. A missing database is **skipped** (an agent that never ran has
  no file); a store where no database exists answers “has not written a session
  database on this host”.
* **Cache coherence.** The handler drops the provider's listing entry after the
  run, because the store size in it just changed; the panel also sets its
  `forceRefresh` flag and invalidates the react-query key, so the Stores section
  shows the new numbers immediately.
* **Failure surface.** A locked database (the agent is writing) comes back as
  `ok: false` with `"database is locked"` and the file label; the panel shows a
  toast error and does not pretend anything was freed. Nothing is retried
  automatically.

### 22.4 Verification (2026-11-16, this machine)

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc --noEmit`) against `@getpaseo/plugin@0.16.0` | **exit 0** |
| `npm test` | **13 suites / 106 tests pass**, 644 ms — new `tests/compact.test.ts` (10 tests: unknown provider, non-SQLite store, freed-byte math incl. WAL, both Cline databases, hub telemetry untouched, missing database, never-written store, locked database, partial failure) and `tests/kilo.test.ts` (3 tests: idle / busy / no status) |
| Exact SQLite invocation | `sqlite3 test.db "VACUUM; PRAGMA wal_checkpoint(TRUNCATE);"` on a 10.2 MB database with 4 990 of 5 000 rows deleted → 28 KB, exit 0 (the `PRAGMA` prints `0|-1|-1` to stdout, which the runner ignores) |
| Real store end to end | `compactAgentStores({ provider: "kilo" })` with the default vacuum against a consistent `.backup` copy of the machine's `kilo.db`: `ok: true`, 41 959 424 → 41 062 400 bytes, **897 024 bytes freed** |
| Live 0.16.0 daemon | isolated scratch home on its own loopback port, `pluginsEnabled: true`, production home untouched, installed from the working tree: status `running`, `[paseo] Plugin ready`, **nine methods** registered (`session-manager.list/delete/delete-batch/export/refresh/compact` + three settings methods), **zero** `Unknown lifecycle hook`, boundary or contribution errors; the three lifecycle hooks registered without complaint |
| Cline size correction | recomputed on the live store: 27.5 MB instead of the 233 MB the panel used to report, the difference being the hub telemetry databases |

Not verified in this pass: the compaction button and the corrected Stores
section were not clicked through in a running Paseo window (they are covered by
typecheck against the 0.16.0 typings and by the live daemon's method
registration), and no live store was compacted — the real-database run used a
copy, so the user's own `opencode.db`/`kilo.db` are untouched.

### 22.5 Recommendations for improvement (recorded, not implemented)

1. **Live store changes through `addSubscription` (new in 0.16.0).** The
   listing cache (30 s TTL, dropped on close/archive) and the manual Rescan
   exist because the plugin can only pull. A daemon-side subscription that
   invalidates the listing when an agent session is created or closed would
   remove the rescan button and the stale-window entirely.
2. **Compact after a batch delete, as one step.** Deleting 5 000 OpenCode
   sessions returns nothing to the filesystem until a VACUUM runs, and today
   that is a second, separate click. A confirm-block option (“compact the store
   after delete”) would make one gesture free the space it reports.
3. **Per-session sizes for SQLite stores.** OpenCode and Kilo report
   `sizeBytes: null`, so “freed space” is estimated per provider. A read-only
   `SELECT length(...)` aggregate per session (or `dbstat`) would give real
   numbers, at the cost of coupling to the schema this plugin deliberately
   avoids; worth doing behind a setting, not by default.
4. **Lift the 500-session listing limit.** `--max-count 500` hides older
   sessions from the panel *and* from the delete guard, which then answers
   “Session not found”. Paginating, or raising the limit with a per-provider
   setting, closes that gap.
5. **Parallel deletes in the CLI adapters.** `createCliProvider.deleteMany()`
   spawns one process per session sequentially (~0.5–2 s each on this machine),
   which is why the panel chunks batches. A small concurrency limit (2–4) would
   cut a large cleanup proportionally without changing any behaviour.
6. **Auto-compaction reminder.** The Stores section shows the sizes but not the
   share held by free pages. A cheap `PRAGMA freelist_count` (read-only) would
   let the panel mark a store as “N% free pages” and suggest compaction only
   when it is worth the rewrite.

## 25. Version 0.8.1 — Pi provider (2026-11-27)

New functionality → second digit (0.7.1 → 0.8.1). No Paseo API is adopted, so
`requirements.paseo` stays `>=0.15.0` and the SDK pin stays `^0.17.1`: this is one
adapter file plus one registry line, which is exactly the extension path the plugin
documents. Annotated tag `session-manager@0.8.1`.

### 25.1 The store, as Pi itself resolves it

Pi (`@earendil-works/pi-coding-agent`, the `pi` CLI) is a terminal coding agent whose
data root is the **agent directory**:

- `$PI_CODING_AGENT_DIR` when set, else `~/.pi/agent` (Pi's own `getAgentDir()`).
- Next to `sessions/` that directory holds `auth.json`, `settings.json`,
  `models-store.json`, `mcp.json`, `skills/` and `bin/` (`rg`, `fd`). None of that is
  session state, so the adapter reports `storeBytes` as the size of `sessions/` only —
  counting `bin/` would report the helper binaries as transcript bloat.

Sessions live one transcript per file:

```
<agent dir>/sessions/<--sanitized-cwd-->/<timestamp>_<sessionId>.jsonl
```

`--sanitized-cwd--` is the session's working directory with the leading separator
removed and `/` and `:` replaced by `-` (`/home/ana` → `--home-ana--`). Pi drops the
per-cwd directory entirely when a session directory is passed explicitly with
`--session-dir` or `$PI_CODING_AGENT_SESSION_DIR`, writing
`<session dir>/<timestamp>_<id>.jsonl` instead; the adapter scans **both** layouts, so
it lists sessions whatever way `pi` was started.

Each file is NDJSON. The first entry is the header:

```json
{"type":"session","version":3,"id":"01935f0a-…","timestamp":"2026-11-26T18:09:00.000Z","cwd":"/home/ana/project","parentSession":"…"}
```

followed by `message`, `session_info`, `model_change`, `thinking_level_change`,
`compaction`, `custom` and `context_edit` entries (version 3 since Pi 1.5; older files
are migrated by Pi on open, and the adapter only needs the header). **The session id is
in the header, not in the file name** — the file name carries it too, but forks and
resumed sessions are the reason the adapter trusts the header, and Pi's own
`SessionManager.findById` does the same.

### 25.2 Adapter behaviour (`server/providers/pi.ts`)

| Aspect | Implementation |
| --- | --- |
| Discovery | every `*.jsonl` directly under the session root (custom session dir) plus every `*.jsonl` one level down (`sessions/<--cwd-->/`). A file without a `session` header is skipped, exactly as Pi's own session discovery skips it |
| `id` | `header.id` |
| `title` | the last `session_info.name` in the file's last 64 KiB (Pi appends it, so `--name` / `/name` may have been changed late), else the first user message's text blocks, truncated to 90 chars — the same two candidates Pi's session picker shows |
| `cwd` | `header.cwd` |
| `createdAt` | `header.timestamp` |
| `updatedAt` | file mtime, which advances on every appended entry |
| `sizeBytes` | exactly the transcript file: Pi keeps no sidecars, so the row size is what a delete frees |
| `running` | always `false` — Pi takes no per-session lock or pid file, so a live session cannot be proven from disk. The guard that still applies is the Paseo agent reference (a non-archived agent is refused without force), and the panel's force step remains the user's explicit override |
| Delete | removes the transcript file. Pi has no `session delete`; the file is the session, and `--continue` / `--resume` read exactly that file, so removing it removes the session from Pi's history. Forks copy their entries at creation time, so deleting a `parentSession` does not damage its children |
| Export | `pi --export <transcript> <outPath>` renders the JSONL as a standalone HTML transcript (`exportExtension: "html"`), the same renderer behind Pi's share/export flow. Needs the `pi` binary; listing and deletion do not |
| SQLite | none; Pi keeps every session as a file, so the adapter declares no `sqliteStores` and the panel shows no compaction button |

### 25.3 What was verified (2026-11-27)

| Check | Result |
| --- | --- |
| Real `pi` binary | `pi --version` → **1.6.1** on this machine; agent directory detected at `~/.pi/agent` (`sessions/--home-sirafim--/`, `skills/memory-flash/SKILL.md`, `mcp.json`) |
| Session format source | read out of Pi's own bundled code (`getAgentDir`, `getDefaultSessionDirPath`, `_SessionManager.getSessionFile`, `buildSessionInfo`), not guessed: header shape, `session_info` name entries, per-cwd directory sanitising, the custom-session-dir layout and the `*.jsonl` discovery rule all come from there |
| Export end to end | a synthetic v3 transcript (header + user message + `session_info`) handed to the installed CLI: `PI_CODING_AGENT_DIR=<tmp> pi --export <file> <out.html>` → exit 0, `Exported to: …`, 285 500-byte HTML — the format this adapter parses and the command it runs are both the real thing |
| `npm run typecheck` (`tsc --noEmit`) | **exit 0** |
| `npm test` | **16 suites / 125 tests pass** (9 new in `tests/pi.test.ts`) |
| `tests/pi.test.ts` | header id/cwd/timestamp, `session_info` title, first-message fallback, custom session dir at the top level, non-transcript files skipped, missing store, delete removes only the target, missing session, CLI export and the no-CLI export error |
| Live daemon | **not run** — no Paseo daemon was up, so the Pi rows were not rendered in a real panel and no live Pi session was created or deleted. The store on this machine had no transcripts yet (`sessions/--home-sirafim--/` was empty), which is why the format evidence above is the CLI export plus Pi's own code |

### 25.4 Verified layout note

`~/.pi/agent/sessions/--home-sirafim--/` exists but was empty at audit time: Pi only
creates a transcript once a session has a conversation, and a run started with
`--no-session` never writes one. The adapter therefore reports `detected: true` with
zero rows for such a store (the directory exists), and `detected: false` only when the
session root is missing.

## 26. Paseo 0.18.1 — compatibility pass (2026-11-28, plugin 0.8.2)

Maintenance patch (0.8.1 → 0.8.2, third digit +1): verification and the SDK pin. No
source file changed, no new functionality and no deprecated API. Releases checked:
[0.18.0](https://github.com/getpaseo/paseo/releases/tag/v0.18.0) and
[0.18.1](https://github.com/getpaseo/paseo/releases/tag/v0.18.1).

### 26.1 Method

The `@getpaseo/plugin` tarballs `0.17.1` and `0.18.1` were packed from npm, unpacked and
compared path by path, the `@deprecated` JSDoc sets were diffed, the plugin's own sources
were grepped for every deprecated spelling, and the plugin was type-checked and tested
against the 0.18.1 declarations.

### 26.2 SDK diff 0.17.1 → 0.18.1, as it touches this plugin

| Surface | Kind | Content |
| ------- | ---- | ------- |
| `dist/client/contracts.d.ts` | additive | `onNotificationOpen`, `PluginHostNavigationActions` and the notification types; every registration this plugin uses is unchanged |
| `dist/client/ui.d.ts` | unchanged apart from the inherited marks | `ScrollView`, `useToast`, `SidebarRow`, `SettingsSection` are the same |
| `dist/server/contracts.d.ts` | additive | `server.notifications` |
| `dist/server/lifecycle.d.ts` | additive | `terminal.create.before`, `command.run.before`, `PluginLaunchWrap`, `wrap` on `agent.open.before`, `readonly workspaceId` on `agent.create.before` |
| `dist/server/process.d.ts`, `usage.d.ts`, `contracts.d.ts` | additive | `SpawnProcessOptions`, usage hints, `parentWorkspace` |

Nothing was removed and no declaration this plugin compiles against changed shape:
`addWorkspacePanel` (registered **without** `context`), `addAgentPanel`,
`addSettingsScreen`, `addCommandCenterItem` (×4), `addSidebarFooterItem`, `addSlashCommand`,
`ScrollView` / `useToast` / `SidebarRow` from `client/ui`, `useTabState`,
`useRpc` / `useSettings`, and the three lifecycle hooks.

### 26.3 What it means for this plugin

| 0.18 change | Impact here |
| ----------- | ----------- |
| The three hooks it registers | **Unchanged.** `agent.close.after` (`{ agent }`), `agent.archive.after` (`{ agent, archivedAt }`) and `workspace.archive.after` (`{ workspace }`) keep their payloads, so the listing-cache invalidation and the agent-session filter behave exactly as before. |
| `readonly workspaceId` on `agent.create.before` | Not applicable — this plugin registers no create hook. |
| `terminal.create.before` / `command.run.before`, launch wraps | Not adopted; the plugin starts no processes Paseo launches. |
| `server.notifications` / `onNotificationOpen` | Not adopted. The sidebar status row and the popover are the plugin's reporting surface. |
| New provider stores in 0.18 | None of the release notes' provider work changes a store layout this plugin scans (`~/.pi/agent`, Cline/OpenCode/Kilo/Qwen/Kimi stores and `acpx`). |

### 26.4 Deprecated API audit

The `@deprecated` set of `@getpaseo/plugin@0.18.1` is identical to 0.17.1, so 0.18 adds
no deprecation. This plugin migrated the only two marks it ever carried in 0.2.3 (the
`client/react-native` UI entry → `client/ui`, and the panel `context` field dropped), and
a grep over `index.client.tsx`, `index.server.ts`, `client/`, `server/` and `shared/`
still returns no hit for `addSurface`, `addSidebarItem`, `openSurface`, `SettingsGroup`,
`useRevealedText`, `server.on(`, `server.before(` or `client/react-native`.
**Nothing to replace.**

### 26.5 Verification

| Check | Result |
| ----- | ------ |
| `npm run typecheck` (`tsc --noEmit`) against SDK 0.18.1 | **exit 0** |
| `npm test` | **16 suites / 125 tests pass** |
| Deprecated-API scan over the plugin sources | **no hits** |
| Live daemon | **0.18.1** on this machine; the installed HEAD revision is `running` with `[paseo] Plugin ready` and no hook or contribution error |
| Not verified | a fresh install of the 0.8.2 build in an isolated 0.18.1 daemon, a hook firing after the bump (no agent was stopped or archived in that window), and the UI |

## 27. Paseo 0.19.0 — compatibility pass (2026-12-03, plugin 0.8.3)

Maintenance patch over 0.8.2 (third digit +1): the SDK pin, **one deprecation
migration** and documentation. Release checked:
[0.19.0](https://github.com/getpaseo/paseo/releases/tag/v0.19.0).

This pass was run top-down as well as bottom-up: every user-facing entry point of the
plugin (`/sessions`, the four Command Center items, the workspace panel, the agent
panel, the sidebar footer row, the settings screen, the export/compact RPCs) was walked
back to the registration and the host contract behind it, instead of only grepping for
removed symbols. That is what surfaced the one deprecation: the panel-open path is a
*callback* (`openPanel`), not a registration, so a search driven by the registration
table would have missed it.

### 27.1 The migration

Paseo 0.19.0 deprecated `openPanel` on `PluginClientContext`,
`PluginWorkspaceCommandContext` and `PluginAgentCommandContext`, and added the workspace
layout API that replaces it (removal announced for after **2027-05-01**):

| Before (0.8.2) | After (0.8.3) |
| -------------- | ------------- |
| `onSubmit({ openPanel })` → `openPanel("session-manager")` | `onSubmit({ workspaceLayout })` → `openSessionsPanel(workspaceLayout)` |
| `onSelect({ openPanel })` → `openPanel("session-manager")` (×3) | `onSelect({ workspaceLayout })` → `openSessionsPanel(workspaceLayout)` |
| `onSelect({ agent, rpc, openPanel })` → `openPanel("session-manager")` | `onSelect({ agent, rpc, workspaceLayout })` → `openSessionsPanel(workspaceLayout)` |

The helper itself is three lines and lives in `index.client.tsx`:

```ts
function openSessionsPanel(layout: PluginWorkspaceLayout): void {
  layout.open({ panelId: PANEL_ID });
}
```

`PANEL_ID` (`"session-manager"`) is now shared by the `addWorkspacePanel` registration
and the opener, so a rename cannot desynchronise them. A bare panel id is resolved by
the layout to the calling plugin's own panel — the qualified `session-manager/<id>` form
is only needed to reach another plugin's or Paseo's own panel.

**Behaviour preserved:** `workspaceLayout.open` with the default `reveal` intent reuses
an open tab of the same panel and focuses it, otherwise adds one to the focused pane —
which is what the deprecated callback did.

**Behaviour changed, deliberately:**

1. `open` throws `PluginWorkspaceUnavailableError` when this client does not know the
   workspace on the plugin's host (host workspaces not loaded yet, workspace removed).
   The callback could not fail. The host renders a thrown command as an error toast, so
   the failure becomes visible instead of silent — the right trade for "open the cleanup
   panel".
2. `open` arranges and does not navigate; the deprecated path could also reveal the
   workspace. Every call site is a Command Center item or a `/sessions` submission made
   from a workspace the user is already viewing, so no `navigation.openWorkspace` is
   needed. Were a global entry point added later, it would need one.

### 27.2 Floor and pin

`requirements.paseo` `>=0.15.0` → **`>=0.19.0`**; `@getpaseo/plugin` `^0.18.1` →
`^0.19.0`.

The layout handle is not a 0.18 API, and this was checked against the published
packages rather than inferred from the docs:

| SDK | `dist/client/workspace-layout.*` | `openPanel` deprecation mark |
| --- | -------------------------------- | ---------------------------- |
| 0.18.1 | absent | absent |
| 0.18.2 | absent | absent |
| 0.19.0 | present | present (×3) |

A 0.18.x host would therefore load the bundle and then fail on the first Command Center
item, which is exactly the failure class the manifest gate exists to prevent. It is the
first time this plugin's floor is set by a *client* API — the three lifecycle hooks it
registers (`agent.close.after`, `agent.archive.after`, `workspace.archive.after`) are
untouched by 0.19.0.

### 27.3 SDK diff `@getpaseo/plugin` `0.18.1 → 0.19.0`

Both tarballs were installed and `diff -rq` / `diff -u` over `dist/`:

| Path | Kind | Content |
| ---- | ---- | ------- |
| `dist/client/workspace-layout.*` | **new** | `PluginWorkspaceLayout` (`open`, `focus`, `close`, `move`, `closePane`, `explorer.show/hide/toggle`, `get`, `subscribe`), `useWorkspaceLayout`, `PluginWorkspaceLayoutState`, `PluginPane`, `PluginLayoutTab`, `PluginTabLocation`, `PluginPanelTarget`, `PluginTabPlacement`, `PluginOpenTabOptions`, `PluginWorkspaceUnavailableError` |
| `dist/client/contracts.d.ts` | additive + 3 marks | `workspaceLayout(workspaceId)` on `PluginClientContext`; `workspaceLayout` on both command contexts; `readonly id` on `PluginTab`; `PluginProviderIconProps`; the three `openPanel` deprecations |
| `dist/client/ui.d.ts`, `client/index.d.ts`, `client/host.d.ts` | additive | `ProviderIcon`, the new exports and the layout provider used by the host |
| `dist/server/tunnel.*` | **new** | `TunnelProviderRegistration` and `PluginServerContext.registerTunnelProvider` |
| `dist/server/lifecycle.d.ts` | additive | `readonly untrusted` on `PluginHookWorkspace` and `PluginHookWorktree` |
| `dist/server/usage.d.ts` | additive | `retryAt` on a failed usage report; `refresh: "automatic" \| "manual"` on a usage source |
| `dist/server/acp.d.ts`, `acp-internal/elicitation.*`, `provider.d.ts` | additive | `interruptGraceMs` / `interruptKillGraceMs`, `includeToolCall`, `turnEnd`, `parseProviderInput` / `parseProviderEvent`, `AcpFormElicitation` — provider authors only |

Nothing was removed and no declaration this plugin compiles against changed shape.

### 27.4 Deprecated set

0.19.0 adds exactly **three** marks to 0.18.1's eighteen — the three `openPanel`
declarations — and removes none. The unmigrated marks are the `client/react-native`
entry (with `useRevealedText`), `addSurface` / `addSidebarItem` / `openSurface` /
`PluginSidebarContribution`, the panel `context` / `agentId` fields, `SettingsGroup`,
`server.on` / `server.before` (removal after 2027-04-30) and the provider report fields.
This plugin references none of them.

### 27.5 Verification

| Check | Result |
| ----- | ------ |
| `npm run typecheck` (`tsc --noEmit`) against SDK 0.19.0 | **exit 0** |
| `npm test` | **16 suites / 125 tests pass** |
| Deprecated-API scan (`openPanel`, `openSurface`, `addSurface`, `addSidebarItem`, `SettingsGroup`, `useRevealedText`, `client/react-native`, `server.on(`, `server.before(`) over `index.client.tsx`, `index.server.ts`, `client/`, `server/`, `shared/`, `tests/` | **no call left**; the only `openPanel` matches are the comment in `client/sidebar-item.tsx`, rewritten to name the layout handle |
| `paseo-plugin.json` | parses; `requirements.paseo` = `>=0.19.0` |
| Live daemon | **not run** — no daemon was started for this pass. The migration is a client-side call swap covered by typecheck against the real 0.19.0 declarations and by the 125-test suite; the panel actually opening in a 0.19.0 client is unverified here |

### 27.6 What 0.19.0 changes for users of this plugin

- **Plugin approval prompt** (#11717): the app asks once per host before running plugin
  code; a General setting turns it off. The first activation of session-manager on a host
  shows that prompt. Worth one line in a support answer, nothing in code.
- **Node.js 22.16.0 or later** is required by the CLI and daemon (#11410). The plugin
  subprocess runs on that Node, so it is the effective runtime floor for the `node:sqlite`
  compaction path and the vendor CLI spawns. No source change was needed.
- **Chat history and queued messages now live on the host** (#11410, and the queue
  survives restarts). This plugin scans session stores, not the Paseo chat store, so the
  move does not affect it — but it does mean the daemon's own agent records are now the
  only place a conversation lives, which is worth remembering before recommending a
  "delete everything" cleanup.

### 27.7 Recommendations for improvement (recorded, not implemented)

1. **Open an agent beside the sessions panel.** The panel's "open agent" action goes
   through `navigation.openAgent`, which navigates away and drops the list. With the
   layout handle a row could instead call
   `useWorkspaceLayout(workspaceId).open({ panelId: "paseo/agent", params: { agentId } }, { placement: { type: "beside" } })`
   so the transcript and the session list are visible together — the workflow the panel
   exists for (decide which old session to delete *while* reading it).
2. **Use `requirements.app`.** 0.19.0 gives the manifest a separate `requirements.app`
   floor (#11494). This plugin's client half now needs a 0.19.0 *app* even if a 0.19.0
   daemon is present; declaring `"app": ">=0.19.0"` would state that explicitly instead
   of over-constraining the daemon. Held back here because the key is only understood by
   0.19.0+ hosts and the pass could not exercise an older host's manifest parser.
3. **Show queued work on the "still running" hint.** 0.19.0 exposes
   `paseo.agents.ref(id).queue` (`list`, `withdraw`, `promote`, `subscribe`). The
   running/cleanup hints currently read the process and the store only; an agent with a
   long queued backlog can look idle. Reading `queue.list()` would let the panel say
   "running, 3 queued" and offer to withdraw them before deleting a session.
4. **Notify when a long compaction finishes.** `server.notifications.send()` (0.18.0) is
   unadopted; the store compaction is the one operation long enough for a user to
   navigate away from the settings screen mid-run.
5. **Respect `untrusted` workspaces in export.** 0.19.0 adds `readonly untrusted` to the
   `PluginHookWorkspace` / `PluginHookWorktree` snapshots (available in
   `workspace.create.after`, `workspace.archive.after` and `worktree.create.after`, not
   on the per-agent hooks this plugin uses). A workspace created from a fork change
   request carries transcript paths and provider CLIs a user may not want exported by a
   one-click action; recording the flag at creation and warning on export is a cheap
   guard.

## 28. Plugin 0.9.3 — untrusted workspaces, queue depth, beside-open (2026-12-03)

The four recommendations recorded in §27, implemented. The version moves to **0.9.3**
(second digit +1: new functionality); `requirements.app` is `>=0.19.0`.

### 28.1 A trust ledger, because the flag is not on the panel's inputs

Paseo 0.19.0 sets `untrusted` on the workspace and worktree snapshots it hands to the
`workspace.create.after` and `worktree.create.after` hooks. Nothing the panel reads
carries it. `server/untrusted.ts` therefore records the flag when Paseo publishes it
(ids and resolved paths in `~/.paseo/plugins/session-manager/workspace-trust.json`,
mode `0600`, oldest paths dropped past 2000 entries), and `isUntrusted()` looks it up
for a workspace id or a `cwd` (a `cwd` inside an untrusted worktree inherits the flag,
because a provider's `cwd` is often a package directory rather than the worktree root).
An unrecorded workspace is **trusted**: the ledger only covers workspaces created while
the plugin was running. `workspace.archive.after` drops the id. Every failure — no
file, unreadable file, unwritable home — degrades to "unknown", which is trusted.

### 28.2 Queued messages

`listAgentSessions(input, queueProbe)` takes an optional probe and fills `queued` on
every session; `attachQueueDepth()` calls `agents.ref(id).queue.list()` for at most 25
agents with a 1500 ms timeout each, in parallel, and leaves the field unset when the
daemon does not answer — unknown, not zero. The panel appends `· N queued` and the
export confirmation names the queue.

### 28.3 Beside, not instead

`openLinkedAgent()` calls `useWorkspaceLayout(workspaceId).open({ panelId:
"paseo/agent", params: { agentId } }, { placement: { type: "beside" } })` and falls
back to `navigation.openAgent` when the handle throws (a workspace the client does not
know on this host) or the panel is not available.

### 28.4 Untrusted export

Exporting from a workspace the ledger marks untrusted asks twice: the first press
explains that the archive carries conversation transcripts, the second one writes it.
A trusted workspace keeps the single press.

## 29. Plugin 0.9.4 — Paseo 0.20.0 pass: the popover scrolls itself (2026-12-07)

Patch release in the 0.20.0 compatibility pass: one defect fixed, pin and documentation. The
0.19.2 → 0.20.0 declarations add no `@deprecated` mark and remove nothing this plugin compiles
against, so there was no migration — `openPanel` had already moved to `workspaceLayout.open` in
0.9.3.

### 29.1 The regression

Paseo 0.20.0 changed plugin popovers to *a raw bounded canvas so plugins own their scrolling,
padding and pinned footers* (`#12088`). Before that, popover content was hosted inside a scrolling
container the host provided; after it, anything taller than the canvas is clipped.

`SessionSummaryPopover` (`client/sidebar-item.tsx`) is exactly that shape: a title row, a summary
line, a divider, one row per detected provider store — the list grows with every agent CLI the
machine has — and a Rescan action at the bottom. On 0.20.0 the middle of that list became
unreachable.

### 29.2 The fix

The popover now owns the scroll region, which is the contract 0.20.0 asks for:

```
View (styles.root: padding, gap, minWidth, surface1)
├── View (styles.headerRow: title + Close, pinned)
├── ScrollView (styles.body: flexShrink 1)
│     contentContainerStyle = styles.bodyContent (gap 8)
│     └── loading / error / provider rows
└── View (styles.actions: Rescan, pinned)
```

Header and actions stay outside the `ScrollView` deliberately: the release note names "pinned
footers", and a Close button that scrolls away is the failure mode to avoid. `padding` and
`backgroundColor` were already on the root, so the raw canvas needed no other change, and a host that
still provides its own scroll container simply gets a nested scrollable that fits.

### 29.3 Verification

`npm run typecheck` exit 0 against SDK 0.20.0; `npm test` 17 files / 130 tests pass — this plugin's
suites cover the pure modules (`session-summary`, provider discovery, the untrusted ledger), not JSX,
so the fix is covered by the typecheck and the styles rather than by an assertion.

**Not verified live:** the plugin was not loaded into a 0.20.0 app in this pass, so the popover's
scroll region was reviewed against the release note and the styles, not observed on screen.

### 29.4 Recorded, not implemented

* `params` schema (`provider`) with `identity` and `tab.setTitle` on the agent panel: "clean this
  provider's sessions" as a tab named after it.
* `minWidth` for the `explorer` location.
* Actions + keybindings for `/sessions` and the two cleanup items.

## 30. Plugin 0.10.0 — per-provider tabs and actions (2026-12-07)

Second minor of the 0.20.0 work: all three recommendations of §29.4, implemented where the data
allows. No RPC name, settings key or SQLite shape changed; `requirements.paseo` stays `>=0.19.0`.

### 30.1 The provider params landed on the workspace panel

§29.4 proposed `params: { provider }` on the **agent** panel. Nothing can supply that field: an
agent panel is opened by the host for an agent, and the plugin has no per-agent provider picker to
run before the open — a schema no caller can fill is a contract with no instance. The same idea has
a real caller on the workspace panel, so it landed there instead:

```ts
sessionsPanelParams = z.object({ provider: z.string().min(1).max(64).optional() });
sessionsPanelIdentity = (params) => params.provider ?? "all";
```

Each detected store in the *Stores* list carries **Open in its own tab**, which calls
`workspaceLayout.open({ panelId, params: { provider } }, { placement: { type: "beside" } })`. The
tab is named with `tab.setTitle(sessionsPanelTitle(label, provider))`, the param seeds the persisted
provider filter on arrival, and a second open for the same provider retargets that tab rather than
adding a copy. The filter is a hint, not a lock: the chips still move it, and the persisted filter
in `tab.state` is untouched until the param says otherwise.

`minWidth: 480` on the workspace list (the filter chips and the batch summary need the room) and
`380` on the agent panel.

### 30.2 Actions and keybindings

`open-sessions` (`workspace`, `Mod+Shift+S`) and `cleanup-old-sessions` (`workspace`, no default
key) reuse `openSessionsPanel` and the intent store, so an action, `/sessions`, a Command Center row
and the status popover all drive one path. `run` is defined on both: the plugin mounts no action
handler.

### 30.3 Verification

`npm run typecheck` exit 0 against SDK 0.20.0; `npm test` 18 files / 135 tests pass (17 / 130
before; `tests/panel-params.test.ts` pins the schema, identity and title). Not verified live: no
0.20.0 app was opened, so the per-provider tab and the keybinding rest on the types and the styles.

## 30. Plugin 0.10.1 — Paseo 0.21.1 pass (2026-12-11)

Patch release: the pin, one security fix in `server/exports.ts` and this documentation. No RPC,
settings key, hook, panel field or provider adapter changed.

### 30.1 The SDK step 0.20.0 → 0.21.1

Additive only, no new `@deprecated` mark: `client.sidebarView`, `addChatFooterItem`, `ProjectIcon`,
`PluginTheme.fontSize`, a `waiting` workspace indicator, `notifications` on `AgentToolContext`,
`capabilities` on the session-open request, a `suppressed` notification result and a subscription
handler that may return a cleanup. This plugin registers RPCs and four event hooks only, so the two
new request fields cannot arrive, and the compaction notice already ignored the notification result.

### 30.2 The export permission defect

`exportAgentSession()` writes a whole transcript before a destructive delete. The directory was
created with the process umask and each adapter wrote its own file, so on a default Linux account
the export was `0644` inside a `0755` directory — readable by every local user. A transcript holds
paths, source code and anything the user pasted into the chat.

The directory is now created `0o700`, and after an adapter reports success the file is re-moded to
`0o600`. The mode is applied in `exports.ts` rather than in the six adapters, so a new adapter
either inherits it or is caught by the same call. A filesystem that refuses `chmod` keeps the export
and reports success — the file is still inside the user's own home.

### 30.3 Verification and open items

`npm run typecheck` exit 0 against SDK 0.21.1; `npm test` 18 files / 135 tests. Not verified live:
no reload and no real export for this pass.

Proposal (1) was accepted and implemented in 0.10.2 — §31. Proposal (2) stays open: the export
path and its `0600` mode are not shown in the settings screen yet.

## 31. Plugin 0.10.2 — typography from `theme.fontSize` (2026-12-11)

Patch release (0.10.1 → 0.10.2): one internal change, no RPC, settings key, hook, panel field or
behavior changed.

`shared/host-fonts.ts` no longer rebuilds the scale from `@paseo:app-settings` in web
`localStorage`: `typographyFromHostSizes(theme.fontSize)` takes the sizes Paseo already scaled
(0.21.1). Both panels that build their style sheet from typography call it with the `theme` they
already receive, and `client/use-host-typography.ts` passes the theme through its hook.
`client/web.ts` — the plugin's only DOM accessor — is deleted, so no `client/` module reads page
storage any more.

Consequences: UI text inherits the host's `--paseo-ui-font` rule (the theme carries no font
families), monospace text falls back to its own `"monospace"` stack, and a host older than 0.21.1
falls back to the default sizes. `requirements.paseo` stays `>=0.19.0`: `theme.fontSize` is
optional in the 0.21.1 types, and the fallback is what an older host gets.

Verification: `npm run typecheck` exit 0; `npm test` — **18 files / 135 tests**. Not verified live:
the panels were not opened in a 0.21.1 window, so the sizes were reviewed against the theme types
and the style sheets.

## 32. Plugin 0.13.0 — OpenCode v2 recovery and per-agent enable switches (2026-12-29)

Minor release (0.12.0 → 0.13.0, second digit +1: new functionality).

### 32.1 Critical audit of session-store access

| Provider | Finding | Action |
| --- | --- | --- |
| OpenCode | OpenCode 2.6.7 moved the store to a v2 schema (`session` → `session_v2`) and made `opencode session list` **project-scoped** ("List top-level sessions in the current project"). The plugin ran it once with no cwd, so it returned 0 rows from the daemon's working directory instead of the 21 rows stored under 4 project directories. `opencode export` moved to `opencode session export`. | Fixed: project directories read from `opencode.db` (read-only) and listed one by one; export tries `session export`, falls back to `export`. |
| OpenCode | `/usr/bin/opencode` on this host is **opencode-rune 2.7.0**, a desktop program with the same name. `resolveBinary` returned it before the real `@opencode/cli` under `~/.nvm/.../bin`, and its output is not JSON, so the provider reported "returned unexpected output" and showed no sessions (and the GUI started a background service on every scan). | Fixed: `createCliProvider` accepts an optional `versionPattern`; candidates from `resolveBinaries` are probed with `--version` and the first match is used (`/^opencode\s+v?\d+\.\d+/im` rejects `opencode-rune`). |
| Kilo | Kilo 7.11.2 forks the same project-scoped `session list` (87 rows with `--all`, a handful without). | Fixed: list args pass `--all`. |
| Cline, Qwen, Kimi, Pi, acpx | Paths, sidecar handling, locks and index writes reviewed; no defect found. Cline's `cline history delete` has no `--all`/project scoping issue; the disk fallback stays `deletable: false`. | None. |
| Guards | Disabled agents need the same protection as unknown ids. | Covered in 32.3. |

OpenCode rows still report `running: false` at 0.13.0: the vendor CLI prints no live-status field, and the
v2 table has `time_busy`/`time_idle`, which the plugin does not read yet (private schema for behavior,
not for listing). The open Paseo agent link remains the only live guard. (Superseded in 0.14.0, §33.1:
the running flag is now read from those columns.)

### 32.2 New files and changes

- `server/sqlite-read.ts` — read-only string-column query (`node:sqlite` first, `sqlite3` CLI fallback).
- `server/providers/cli.ts` — `versionPattern`, `contexts` (per-cwd list + merge by id), `export.fallbackArgs`, binary cache keyed by `PATH`, and re-resolve after a failed run. `detail` reports the chosen binary path.
- `server/providers/opencode.ts` — `opencodeProjectDirectories()` (`session_v2`, then legacy `session`), `versionPattern`, `session export` with fallback.
- `server/providers/kilo.ts` — `--all`.
- `server/exec.ts` — `resolveBinaries(name)` returns every candidate in search order.

### 32.3 Agents under session-manager (settings screen)

`shared/settings.ts` adds `disabledProviders: z.array(z.string()).default([])` (version stays 1:
a stored document without the key parses to the default). `shared/providers.ts` holds the
client-safe catalog `PROVIDER_CATALOG`; `tests/opencode.test.ts` checks it matches the registry.

`index.server.ts` reads the settings once at startup and on every `subscribe` callback, and calls
`setDisabledProviders` in `server/session-manager.ts`. That set filters `collect()` (so disabled
providers disappear from the panel, the sidebar summary and the cleanup hint), invalidates the
30 s listing cache, and makes `checkTarget`, `exportAgentSession` and `compactAgentStores` refuse a
disabled provider with `<label> is disabled in session-manager settings`. The agent's own store is
never touched while it is off.

`client/settings-screen.tsx` renders a second `SettingsSection` "Agents under session-manager"
with one `SettingsSwitch` per catalog entry (on = serviced, off = in `disabledProviders`); the
switches edit the same draft that "Save" submits, so enabling/disabling is saved with the other
settings and "Reset" turns every agent back on.

### 32.4 Verification (2026-12-29)

| Check | Result |
| --- | --- |
| `npm run typecheck` | **exit 0** |
| `npm test` | **19 files / 141 tests pass** (new `tests/opencode.test.ts`: shadowing binary, per-project merge, `session export` + legacy fallback, catalog vs registry; new disabled-provider guard test) |
| Live listing | OpenCode 2.6.7 on this host: **21 sessions** across all 4 project directories (`Cinnamon`, `Paseo plugins`, `centurion`, `/tmp`), `detail` = the nvm CLI, not `/usr/bin/opencode` |
| Live UI | **not run** — settings screen switches were checked by typecheck and unit tests only |

## 33. Plugin 0.14.0 — OpenCode running flag, Kilo fallback, CLI paths (2026-12-29)

Minor release (0.13.0 → 0.14.0, second digit +1: new functionality). The three
suggestions of §32.1/§32.3 review are implemented.

### 33.1 OpenCode running flag

`session_v2` carries `time_busy` (when the session became busy) and `time_idle` (when it
became idle again); the CLI prints neither. `opencodeRunningSessionIds()` runs the read-only
query `select id, time_busy, time_idle from session_v2 where time_busy is not null` through
`server/sqlite-read.ts` (`queryRows`), and a row is running while `time_idle` is missing or
`time_busy > time_idle`. On the audited store all 15 rows with `time_busy` had
`time_busy <= time_idle` (nothing running at scan time). The CLI factory gained
`enrichList(sessions)` so the adapter maps the set onto the merged listing once instead of
querying per row.

### 33.2 Kilo legacy fallback

`listArgsFallback` in the CLI factory retries a failed list command with the older argv.
Kilo uses `--all` first and retries without it, so builds that predate the flag still list
sessions. Covered by `tests/kilo.test.ts` (fake CLI rejects `--all`, second call succeeds).

### 33.3 Explicit CLI paths (`binaryPaths`)

- Setting: `binaryPaths: z.record(z.string(), z.string()).default({})` in `shared/settings.ts`,
  keyed by provider id.
- `server/binary-overrides.ts` holds the map (`setBinaryOverrides`, `binaryOverrideFor`);
  `index.server.ts` fills it from `applySettings` together with `disabledProviders`.
- `server/providers/cli.ts` tries the override before the PATH candidates and still runs the
  `--version` probe, so a wrong path falls back to the automatic search; the cache key
  includes the override. Kimi and Pi export use `binaryOverrideFor("kimi" | "pi")` when the
  file exists.
- `shared/providers.ts` gained `binary` on the catalog entries (Cline, OpenCode, Kilo, Kimi,
  Pi); the settings screen renders one `SettingsInput` per entry with a binary under
  "Agent CLI paths". Empty field = automatic search.

### 33.4 Verification (2026-12-29)

| Check | Result |
| --- | --- |
| `npm run typecheck` | **exit 0** |
| `npm test` | **19 files / 143 tests pass** (new: opencode `running` from DB, explicit-path override, Kilo `--all` retry) |
| Live UI | **not run** — the new inputs were checked by typecheck and unit tests only |
