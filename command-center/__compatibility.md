# Compatibility — command-center

Current: plugin **0.18.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`,
`@getpaseo/client ^0.23.0`. Verified against **Paseo 0.23.0 (2026-12-28)** — compatible,
**no deprecated API in use**.

## Plugin 0.18.0 — Paseo 0.23.0 API adoption (2026-12-28)

Minor release (0.17.3 → 0.18.0):

- **RPC permissions:** read-only RPCs and the activity subscription (`listCommands`, `listHistory`, `listCategories`, `searchCommandsForAttachment`, `browseFiles`, `exportCommands`, `eventsStream`) declare `daemon.read`; all five schedule RPCs declare `automation.manage`. Writes, runs, imports, reloads and history appends keep the default `daemon.manage`.
- **`server.dataDir`:** the server entry calls `configureDataDir(server.dataDir)` and moves `commands.json`, `history.json`, `categories.json`, `agent-mcp.json`, `schedules.json` and `workspace-trust.json` into `$PASEO_HOME/plugin-data/command-center` once. Without `server.dataDir` the legacy folder stays.
- **Background `server.paseo`:** the `agent.turn.after`, `workspace.create.after` and `agent.open.before` hooks use the plugin service-account client (falling back to the hook context in test doubles), so fire-and-forget metadata writes survive the caller-scoped `context.paseo` of 0.23.0. RPC handlers keep `context.paseo`.
- **Theme:** white text on accent buttons uses `theme.colors.accentForeground` instead of `#ffffff`.
- **Floor:** `requirements.paseo` `>=0.21.1` → `>=0.23.0`.
- Verified: `npm run typecheck` exit 0; `npm test` — **24 files / 222 tests** pass against SDK 0.23.0. Not verified live.

## Plugin 0.17.3 — Paseo 0.23.0 pass (2026-12-28)

Patch release (0.17.2 → 0.17.3): SDK pins, lockfile and documentation; no source file changed.
Release checked: [0.23.0](https://github.com/getpaseo/paseo/releases/tag/v0.23.0).

- **SDK `@getpaseo/plugin` and `@getpaseo/client` `0.22.2 → 0.23.0` are additive for every surface this plugin uses.** The `@deprecated` set is unchanged and none of it is referenced here.
- **RPC permissions:** 0.23.0 requires `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts and makes the handler's `paseo` caller-scoped. The `command-center.*` RPCs and the `eventsStream` subscription declare no `permissions`, so the default applies and the owner keeps access; `runCommand`, `runBatch`, `createSchedule` and `agentReload` now act as the calling account.
- **New in 0.23.0, not adopted:** `addCodeBlockRenderer`, `addMarkdownMatcher`, `PluginSurfaceProps` on button/popover/sidebar/chat-footer props, `theme.appearance`, `Markdown.workspace`, agent `lastUsage`/`sessionMetrics`/`pendingPermissions`, `PluginServerContext.host`/`dataDir`/`paseo`, access authenticators and `access.*` hooks, `agent.message.before`, provider `signInCommand`/`steerPendingPrompt`. The breaking host changes (OpenAI speech models, `@xterm/headless` fallback) do not reach this plugin.
- **Suggestions recorded, not implemented:** declare `automation.manage` on scheduler RPCs and `daemon.read` (or `workspace.read`) on read-only library/history RPCs so collaborators with narrower permissions can use the library on a protected host; use `server.dataDir` for plugin data instead of a path under `$PASEO_HOME`.
- Verified: `npm run typecheck` exit 0 (both packages at 0.23.0); `npm test` — **24 files / 222 tests** pass. Not verified live: no 0.23.0 window was opened.

## Plugin 0.17.2 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (0.17.1 → 0.17.2): SDK pins, documentation and one bugfix. Releases checked:
[0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **Bugfix — scheduler bridge URL on a wildcard listen.** `server/daemon-connection.ts` built the
  bridge URL straight from `daemon.listen`; a wildcard bind (`0.0.0.0:6767`, `*`, `[::]:6767`)
  produced `ws://0.0.0.0:6767/ws`, which is not dialable on every platform. The bridge now dials
  loopback with the same address family (`127.0.0.1` or `::1`).
- **`@getpaseo/plugin` `0.21.2 → 0.22.2`**: opt-in additions (`addSidebarFooterIcon`, the
  `workspace.archive.before` check hook, `PluginUsageSource.locatorEnvKeys`), nullable workspace
  project fields (`PluginWorkspaceSnapshot.project*`, `PluginHookWorkspace.projectId`) — this
  plugin normalizes those fields defensively and still compiles unchanged — and the same 23
  `@deprecated` marks, none used.
- **`@getpaseo/client` `0.21.2 → 0.22.2`**: additive (`inspectWorkspaceArchive`, `unarchiveAgent`,
  `archiveProviderSubagents`, `removeProject` options, `ProjectRemoveBlockedError`);
  `localCredential` on `DaemonClient` options is replaced by `legacyLocalCredential`, and the
  scheduler bridge passes neither. The `schedule*` surface it calls is unchanged.
- **0.22.0 breaking change** (`notifyOnFinish` removed from MCP `create_agent`/`send_agent_prompt`)
  does not reach this plugin: it uses SDK `waitForFinish`, which is unchanged.
- **0.22.1** fixed the `zod-aot` type errors of plugins built against 0.22.0; the 0.22.2 pin resolves it.
- Verified: `npm run typecheck` exit 0 (both packages at 0.22.2); `npm test` — **24 files / 222
  tests** pass (new `tests/daemon-connection.test.ts` covers the fix). Not verified live: no 0.22.x window was opened.

## Plugin 0.17.1 — Paseo 0.21.2 pass (2026-12-13)

Patch release (0.17.0 → 0.17.1): one subscription handler fixed, the SDK pin and documentation. No
RPC name, settings key, store field or scheduler contract changed. Release checked:
[0.21.2](https://github.com/getpaseo/paseo/releases/tag/v0.21.2).

### The defect: a live feed that would close on subscribe

Since 0.21 the subscription contract reads: *an `async` handler that resolves to `undefined` closes
the subscription; a synchronous `undefined` return keeps it open; a returned `PluginCleanup` function
runs when `signal` aborts.* The 0.21.1 pass fixed that shape in `bunny-search` and `obsidian-bridge`
but missed this plugin: the `eventsStream` handler in `index.server.ts` was still `async` and awaited
its first push, so on 0.21.2 the feed would close after the first snapshot — the History and
Schedules tabs, the dashboard, the workspace badge and the agent panel would stop refreshing.

The handler is now synchronous: it pushes the first snapshot without awaiting, keeps the abort
listener for older hosts, and returns its stop function. The floor stays `>=0.21.1`.

### The 0.21.2 SDK diff

`@getpaseo/plugin` `0.21.1 → 0.21.2` changes `package.json` only: every `dist/*.d.ts` file is
byte-identical and the `@deprecated` set stays at twenty-three marks, none referenced here. The
one change that reaches an install is the exact **zod peer 4.4.3 → 4.6.7**, so the dev pin moves to
`^4.6.7`. The release's other plugin notes (phone sidebar-view insets, the plugin-modal freeze, the
new Archived Command Center tab) do not apply: the plugin registers no sidebar view and opens its own
modals.

Verified: typecheck exit 0 (both `@getpaseo/plugin` and `@getpaseo/client` at 0.21.2) and `npm test`
passes. **Not verified live:** this machine runs daemon 0.20.3.

## Plugin 0.17.0 — the accepted 0.21.1 proposals (2026-12-11)

Minor release (0.16.1 → 0.17.0): a new chat footer item, plus two internal changes. No RPC name,
settings key, store field or schedule contract changed.

| Item | What changed |
| --- | --- |
| `client.addChatFooterItem` | **adopted**: `client/chat-footer.tsx` shows the latest run that targeted the open agent under its transcript; a press opens the History tab; nothing renders for an untouched agent |
| `PluginTheme.fontSize` | **adopted**: `shared/host-fonts.ts` builds the typography from the host's scaled sizes and `useHostTypography(theme)` memoizes it. `client/web.ts` is deleted; `tests/host-fonts.test.ts` pins the new function |
| `PluginSessionOpenRequest.capabilities` | **used** in `agent.open.before`: `request.capabilities.mcpServers` replaces the per-open `agents.ref(id).refresh()` probe |
| `requirements.paseo` | `>=0.17.0` → `>=0.21.1` — `addChatFooterItem` and `request.capabilities` are 0.21.1 surface |

Typography consequences: UI text inherits the host's `--paseo-ui-font` rule (the theme carries no
font families), monospace text falls back to its own `"monospace"` stack, and a host older than
0.21.1 gets the default sizes.

Evidence: `npm run typecheck` exit 0 against `@getpaseo/plugin` and `@getpaseo/client` 0.21.1;
`npm test` — **23 files / 219 tests**. Not verified live: no reload into a 0.21.1 daemon, and the
footer was reviewed against the SDK types and the styles, not rendered in a running chat.

## Plugin 0.16.1 — Paseo 0.21.1 pass (2026-12-11)

Patch release (0.16.0 → 0.16.1): pins, documentation and one test fix. No RPC name, settings key,
contribution, hook, schedule contract or store field changed.

| `@getpaseo/plugin` 0.20.0 → 0.21.1 | Reach here |
| --- | --- |
| `client.addChatFooterItem`, `PluginTheme.fontSize` | adopted in 0.17.0 — the chat footer item and the host-scaled typography |
| `client.sidebarView`, `client/ui` `ProjectIcon` | not adopted |
| `WorkspaceIndicator` gains `waiting` | not reached: the plugin's badge shows its own run status |
| `PluginNotificationSendResult` gains `{ status: "suppressed", reason: "focused" }` | not reached: the plugin sends no notification |
| `AgentToolContext.notifications` | reached only by the `command_center_run` test fake, which now supplies it |
| `PluginSessionOpenRequest.capabilities` (read-only) | used since 0.17.0 for `mcpServers`; the open hook also echoes the request, and the 0.21.1 host accepts the echo — `changesSessionOpenTarget` compares the value and answers with `previous.capabilities` |
| `server.handle` subscription handler may return a cleanup | not adopted: the event stream keeps its abort listener; both forms are supported |
| Deprecations | same set as 0.20.0; none in use |

Both dev pins move together again (the SDK 0.21.1 peer dependency names
`@getpaseo/client@0.21.1` exactly, so a lone plugin bump fails `npm install` with `ERESOLVE`).
The scheduler bridge still talks to `@getpaseo/client/internal/daemon-client`: the nine
`schedule*` methods it calls are unchanged across the step, and typecheck proves it.

Evidence: `npm run typecheck` exit 0 against `@getpaseo/plugin` and `@getpaseo/client` 0.21.1;
`npm test` — **23 files / 221 tests**. Not verified live: the plugin was not reloaded into this
machine's daemon for this pass.

## Plugin 0.16.0 — actions, keybinding and the library panel (2026-12-07)

Minor release (0.15.7 → 0.16.0, second digit +1: new functionality): the 0.20.0 recommendations of
§28.4 that this plugin can use. Everything below ships in one release; the panel is the large piece
and was kept as its own commit within it.

| Adopted | Where |
| --- | --- |
| `client.addAction` ×2 (context `workspace`) | *Open the Command Center library* and *Open the Command Center history* |
| `client.addKeybinding` | `Mod+Shift+K` for the library, rebindable in Settings → Shortcuts |
| `addWorkspacePanel` with `params` + `identity` + `minWidth: 480` | `command-center-library`, rendering the existing `CommandCenterSurface` |
| `tab.setTitle` | `Command Center — Commands / History / Schedules / Dashboard` |
| `workspaceLayout.open(..., { placement: { type: "beside" } })` | the workspace row and both actions, with `openScreen` as the fallback |
| `minWidth` | `380` on the Command Center agent panel |

`params: { view, q }`: the view keys the tab (`identity`), the query is a retargeting hint that
seeds the search box without creating a tab per search. The **screen remains** — a global entry and
`/cc` have no workspace to place a panel in — so the two surfaces share one component and one
`screenParams` link definition rather than diverging.

The Claude Code requirement is documented as a **capability**, not a version: a prompt command
that stores MCP servers creates an agent the 0.20.0 host gates on its stdin MCP transport, and the
plugin neither reads nor pins a CLI release.

## Plugin 0.15.7 — Paseo 0.20.0 compatibility pass (2026-12-07)

Patch release (0.15.6 → 0.15.7): pins and documentation. `requirements.paseo` stays `>=0.17.0` — no
0.20.0 API is adopted — and no RPC name, settings key, store field or schedule contract changed.

| Area | Change in `@getpaseo/plugin` 0.20.0 | Reach here |
| --- | --- | --- |
| Deprecations | set **unchanged** from 0.19.2 | none in use: `addScreen`, `addSidebarHeaderItem`, `addAgentPanel`, `addWorkspaceRowBadgeItem`, `addComposerItem`, `addSlashCommand`, `addAttachmentSource`, `addSettingsScreen`, `addHook`, `registerSettings`, `server.handle`, `defineSubscription`, `defineAgentTool` and `workspaceLayout.open` are all current |
| Actions and keybindings | `addAction`, `addKeybinding`, `useActionScope`, `useActionHandler`, `<Shortcut>`, `PluginCommandCenterActionItem` | not adopted; recorded as the next obvious step (`/cc` has no keybinding) |
| Composer pills | `addComposerPillItem`, `<ComposerPill>` | not adopted; the existing `addComposerItem` + `<Action>` is current API and keeps working |
| Panels | `params` schemas, `identity`, `tab.setTitle`, `minWidth` | not adopted; the agent panel is keyed by the host on `agentId`, which is already one tab per agent |
| Popovers | drawn on a raw bounded canvas; the plugin owns scrolling, padding and pinned footers | not reached: this plugin registers no popover (the composer item is an `<Action>`) |
| Screens | `PluginScreenProps.openScreen` added | additive; the screen keeps using `navigation` |
| Command Center | action rows and model/profile/file/theme sub-lists | host-side; the plugin's own global/workspace/agent items are unchanged |
| Link opening | `openExternalUrl` unified policy | the plugin opens no external URL |
| Agent MCP tools | caller lineage, cross-provider mode ceilings, reserved `paseo.*` labels | `command_center_run` is a `defineAgentTool` attachment, writes no label and requests no permission tier, so the new ceilings do not apply |

### The install-level finding

`@getpaseo/plugin@0.20.0` carries a **peer dependency on `@getpaseo/client@0.20.0`**. Bumping only the
plugin fails:

```
npm error ERESOLVE unable to resolve dependency tree
npm error Found: @getpaseo/client@0.19.3
… peer @getpaseo/client@"0.20.0" from @getpaseo/plugin@0.20.0
```

Both dev members moved together in this release (`^0.20.0` / `^0.20.0`). The runtime contract the
scheduler bridge uses — `@getpaseo/client/internal/daemon-client` and the nine `schedule*` methods on
it — is byte-identical across the step, so the bridge needed no change.

### Recorded, not coded

* **Claude Code must speak 0.20.0's stdin MCP transport** for agents carrying MCP servers (the
  release's breaking change). A prompt command that stores MCP servers creates exactly such an
  agent; the host rejects an older CLI, and this plugin pins no release and reads no version.
* The nine Command Center items could become `addAction` + `addKeybinding` rows so `/cc`-style runs
  are reachable from the keyboard, and the host would draw the shortcut badges.
* The library screen could become a workspace panel with a `params` schema (`tab`), so ⌘K can open a
  category beside the agent instead of replacing the workspace. Since 0.20 also merges parameterless
  panels into the main tab group, this is now a clean fit.
* `minWidth` on the agent panel and on that future workspace panel.
* `client.i18n` for the attachment source's English-only labels (`title`, `pickerTitle`,
  `searchPlaceholder`) — 0.20 localized the host's own picker chrome, not plugin strings.

Evidence: `npm run typecheck` exit 0 against `@getpaseo/plugin` and `@getpaseo/client` 0.20.0;
`npm test` — 22 files / **215 tests** pass (unchanged: no behaviour moved). Not verified live: the
plugin was not reloaded into this machine's daemon for this pass.

## Earlier passes

Verified against **Paseo 0.19.0 (2026-12-03)** — compatible, no API migration and
**no deprecated API in use**; see *Plugin 0.14.6 — Paseo 0.19.0 pass* first, then
*Plugin 0.14.5 — Paseo 0.18.1 pass*, *Plugin 0.14.4 — the 0.17.x improvements* and
*Plugin 0.13.4 — Paseo 0.17.1 pass* below.

This file holds the extended compatibility information that no longer lives in the root `README.md` (which keeps only the main verdict) or in this plugin's `README.md`. Technical evidence stays in [`__doc.md`](./__doc.md).

## Plugin 0.15.6 — the 0.19.0 recommendations, implemented (2026-12-03)

Minor (second digit +1: new functionality) on top of the 0.19.0 pass; no API breaks.

| 0.19.0 surface | Used for | Where |
| -------------- | -------- | ----- |
| `workspace.create.after`, `worktree.create.after`, `workspace.archive.after` | the untrusted-workspace ledger | `server/untrusted.ts`, `index.server.ts` |
| `agents.ref(id).queue.list()` | the `queued` field in run history | `index.server.ts` |
| `workspaceLayout.open()` with `placement: { type: "beside" }` | "Show agent beside" | `client/command-center-surface.tsx` |
| `ProviderIcon` (`@getpaseo/plugin/client/ui`) | the model picker and the history rows | `client/provider-model-picker.tsx` |

`untrusted` is published only on lifecycle snapshots in 0.19.0, so the plugin keeps its
own ledger and treats an unknown workspace as trusted.

## Plugin 0.14.6 — Paseo 0.19.0 pass (2026-12-03)

Maintenance patch (0.14.5 → 0.14.6, third digit +1): both SDK pins and documentation
only — **no source file changed, no new functionality, no behaviour change and no
deprecated API found**. Release checked:
[0.19.0](https://github.com/getpaseo/paseo/releases/tag/v0.19.0); full evidence in
[`__doc.md`](./__doc.md) §26.

- **The three new deprecations do not reach this plugin.** 0.19.0 adds exactly three
  `@deprecated` marks to 0.18.1's eighteen — `openPanel` on `PluginClientContext` and on
  the two command contexts — and removes none. command-center never calls `openPanel`: its
  five Command Center items use `openScreen`, and its agent panel and workspace badge are
  registrations, not openers. The eighteen older marks stay unused as well.
- **`@getpaseo/plugin` / `@getpaseo/client` `0.18.1 → 0.19.0`: additive only.** New
  workspace layout API (`workspaceLayout`, `useWorkspaceLayout`), `ProviderIcon`,
  `registerTunnelProvider`, `readonly untrusted` on the lifecycle snapshots, usage
  `retryAt` / `refresh`, and `paseo.agents.ref(id).queue`
  (`list` / `withdraw` / `promote` / `subscribe`) plus `backgroundWork` on the client, none
  of which is removed or reshaped. Every method this plugin calls kept its signature —
  including the four hooks (`agent.turn.after`, `workspace.create.after`,
  `agent.archive.after`, `agent.open.before`), all twenty-odd `server.handle` methods,
  `registerSettings`, `defineAgentTool`, `paseo.agents.ref().send / reload /
  waitForFinish`, `paseo.workspaces.ref().agents.create` and the scheduler bridge.
- **Floor unchanged (`requirements.paseo >=0.17.0`).** No 0.19.0 API is adopted, so the
  floor keeps recording the API promise the plugin actually makes (`appendSystemPrompt`,
  `focusHost`). Both dev pins moved to `^0.19.0` so the build type-checks against the
  current declarations.
- **Verified:** `npm run typecheck` (`tsc --noEmit`) exit 0 and `npm test`
  **22 suites / 215 tests** pass against SDK 0.19.0. **Not verified:** no daemon was
  started, so no hook, RPC, schedule or dashboard path was exercised live in a 0.19.0
  client.
- **Open improvement proposals:** recorded in [`__doc.md`](./__doc.md) §26.5 —
  `ProviderIcon` in the target pickers, opening a run's agent or terminal *beside* the
  history tab through the layout API, showing queued work with the new queue handle, an
  `untrusted`-workspace gate on the MCP contribution, and `requirements.app`.

## Plugin 0.14.5 — Paseo 0.18.1 pass (2026-11-28)

Maintenance patch (0.14.4 → 0.14.5, third digit +1): verification and the SDK pins
only — **no source file changed, no new functionality and no deprecated API found**.
Releases checked: [0.18.0](https://github.com/getpaseo/paseo/releases/tag/v0.18.0) and
[0.18.1](https://github.com/getpaseo/paseo/releases/tag/v0.18.1); full evidence in
[`__doc.md`](./__doc.md) §25.

- **`@getpaseo/plugin` `0.17.1 → 0.18.1`: additive only.** New `server.notifications`,
  the client `onNotificationOpen` handler and its types, `PluginHostNavigationActions`,
  `terminal.create.before` / `command.run.before`, launch wraps (`PluginLaunchWrap`,
  `wrap` on `agent.open.before`), `SpawnProcessOptions` / `resolveSpawnInvocation`,
  usage `provider` / `providers` hints and `parentWorkspace` on the workspace snapshot.
  Every declaration this plugin compiles against is unchanged: `addHook`,
  `registerSettings`, `server.handle`, `defineSubscription`, `defineAgentTool`,
  `defineAttachmentSource`, `addScreen` / `addSidebarHeaderItem` / `addSettingsScreen` /
  `addCommandCenterItem` / `addComposerItem` / `addAttachmentSource` /
  `addSlashCommand` / `addAgentPanel` / `addWorkspaceRowBadgeItem`,
  `useRpc` / `useSubscription` / `useSettings`, `paseo.agents.ref()`.
- **`@getpaseo/client` `0.17.1 → 0.18.1`:** `dist/index.d.ts` (the high-level SDK) is
  **byte-identical**, so nothing in the `PaseoApi` surface this plugin calls moved.
  `daemon-client.d.ts` changed, additively where it matters: `sendAgentMessage` /
  `sendMessage` now resolve `AgentMessageReceipt` (a superset of the previous
  `{ deliveryStatus?: "queued" }`), `registerPushToken` takes optional notification
  preferences, and `livenessHeartbeat`, `createNetworkTunnelTicket`,
  `setTailscaleEnabled` and `DaemonStatusOptions.includeProviders` are new. **All nine
  `schedule*` methods the scheduler bridge calls are byte-identical**
  (`scheduleCreate` … `scheduleUpdate`, plus the nine `schedule/*/response` message
  types), so the bridge needs no change.
- **Turn behaviour is compatible.** The protocol renamed `ActiveTurnBehavior` to
  `AgentActiveTurnBehavior` and added a third value, `"queue"` (an agent sender may
  queue; a human sender cannot). The plugin's own enum is `"interrupt" | "steer"`,
  both still valid, and runs keep sending their chip explicitly (`undefined` still means
  "daemon default" for fan-out targets).
- **Hooks used here are unchanged in 0.18:** `agent.turn.after`
  (`{ agent, turnId, outcome }`), `workspace.create.after`, `agent.archive.after` and
  `agent.open.before`. This plugin registers **no** `agent.create.before`, so the new
  `workspaceId` request field does not reach it.
- **Deprecated APIs on 0.18.1: none used, and no new mark.** The `@deprecated` set is
  identical to 0.17.1 (the `client/react-native` entry, `addSurface` /
  `addSidebarItem` / `openSurface`, panel `context` / `agentId`, `SettingsGroup`,
  `server.on` / `server.before`, provider report fields). The plugin's
  `context: "workspace"` / `context: "agent"` fields are the **required** discriminants
  of `addCommandCenterItem`, not the deprecated panel `context`, and
  `PluginSurfaceProps` is not deprecated.
- **Floor unchanged (`requirements.paseo >=0.17.0`)** — no 0.18-only API is adopted.
  Both pins moved to `^0.18.1` so the entries compile against the current SDKs.
- **Verified:** `npm run typecheck` (`tsc --noEmit`) exit 0 and `npm test`
  **22 suites / 215 tests** pass against SDK 0.18.1. **Live:** this machine runs daemon
  **0.18.1**, and the installed HEAD revision is `running` on it with
  `[paseo] Plugin ready` and its `agent.open.before` hook firing on five real session
  opens, with no hook, scheduler-bridge or contribution error. **Not verified:** a fresh
  install of the 0.14.5 build in an isolated 0.18.1 daemon, a real schedule round trip
  and a real prompt/shell dispatch after the bump, and the UI.

## Plugin 0.14.4 — the 0.17.x improvements (2026-11-22)

Feature release (0.13.4 → 0.14.4, second digit +1, third preserved). It implements
items 1, 2, 3 and 5 of the §23.5 recommendations; item 4 (a per-workspace header
button) has no viable registration path and stays a decision, and item 6 stays a
spike. Full design and evidence: [`__doc.md`](./__doc.md) §24.

| Improvement | Contract used | Notes |
| --- | --- | --- |
| Agent panel | `addAgentPanel` (0.15+) | Scoped to `params.agentId`: prompt commands run into that agent, last five runs repeatable; cannot retarget |
| History target links | `navigation.supportsFocusHost` + `focusHost` (0.17.0) | `openAgent`/`openWorkspace` for the entry's target, host selected; degrades when the client lacks it |
| Workspace row badge | `addWorkspaceRowBadgeItem` + `WorkspaceRowBadge` (0.16+) | Latest run of that workspace, success/danger, fed by `command-center.events`; nothing when untouched |
| Provenance instruction | `appendSystemPrompt` in the `agent.open.before` result (0.17.0) | Names the command and run id for agents a command created; appended, never persisted, skipped for `history` |

**Floor raised to `>=0.17.0`** because of `appendSystemPrompt`: a 0.16.x daemon rejects
an `agent.open.before` result carrying it and every interactive open of a stamped agent
would fail (the 0.13.3 `metadata` failure class). The 0.17.1 host allows the field
explicitly, and `focusHost` is gated on `supportsFocusHost` at runtime.

**Verified:** `npm run typecheck` exit 0 and `npm test` **22 suites / 215 tests** pass
against SDK 0.17.1, including the new instruction suite and three hook-level cases.
**Not verified:** no daemon was running, so the two new client contributions, the
history target links and the instruction reaching a live agent turn were not exercised.

## Plugin 0.13.4 — Paseo 0.17.1 pass (2026-11-22)

Patch release (0.13.3 → 0.13.4): verification, pin and comments only — **no new
functionality**. Release: <https://github.com/getpaseo/paseo/releases/tag/v0.17.1>;
evidence in [`__doc.md`](./__doc.md) §23.

- **`@getpaseo/plugin` `0.16.0 → 0.17.1`: additive only.** New
  `registerWorktreeManager` (+ `server/worktree.*`), `appendSystemPrompt` on the
  `agent.open.before` request, provider `installation` metadata, usage
  `durationSeconds`/`observedAt`/`UsageScope.launch`, `ProviderSlashCommand.kind`,
  `navigation.supportsFocusHost` + `focusHost`, and new ACP harness options.
  Nothing was removed, and every declaration this plugin compiles against is
  unchanged (`addHook`, `registerSettings`, `handle`, `defineSubscription`,
  `defineAgentTool`, `defineAttachmentSource`, `addScreen`/`addSidebarHeaderItem`/
  `addSettingsScreen`/`addCommandCenterItem`/`addComposerItem`/`addAttachmentSource`/
  `addSlashCommand`, `useRpc`/`useSubscription`/`useSettings`, `paseo.agents.ref()`).
- **`@getpaseo/client` `0.16.0 → 0.17.1`: one changed declaration file**
  (`daemon-client.d.ts`), additive: `listCheckoutWorktrees`,
  `inspectProviderInstallation`, `checkProviderUpdates`, the
  `provider.installation.update` message and the `CheckoutWorktree` type. The nine
  `schedule*` methods the scheduler bridge calls are byte-identical.
- **Deprecated APIs on 0.17.1: none used.** Same mark set as 0.16.0; the plugin's
  `context: "workspace"` / `context: "agent"` fields are the **required**
  discriminants of `addCommandCenterItem`, not the deprecated panel `context`, and
  `PluginSurfaceProps` (settings-screen component prop) is not deprecated.
- **One stale statement fixed, no behaviour change.** 0.17 documents the omitting
  rule for `activeTurnBehavior`: agent sources wait for the turn to end, human
  sources interrupt. The plugin always sends its chip explicitly, so runs keep
  their behaviour, but three code comments and the run-dialog hint still called
  interrupt "the daemon default"; all four now describe what actually happens.
- **Floor unchanged (`requirements.paseo >=0.16.0`)** — no 0.17-only API is adopted.
  The pins moved to `^0.17.1` so the build type-checks against the current SDKs;
  the host still supplies the runtime instances.
- **Verified:** `npm run typecheck` (`tsc --noEmit`) exit 0 and `npm test`
  **21 suites / 209 tests** pass against 0.17.1; local `paseo --version` → 0.17.1.
  **Not verified:** no daemon was running, so no `running` status, RPC or
  scheduler round trip is claimed for this pass.

## Plugin 0.13.3 — `agent.open.before` metadata fix (2026-11-16)

Patch release (0.13.2 → 0.13.3): a bug fix, no new functionality. Paseo 0.16.0
allows `agent.open.before` to change only `env`, `tools` and `mcpServers`; 0.13.x
also returned `metadata` there, so every session open — and with it every prompt —
failed with `Plugin command-center agent.open.before failed: agent.open.before
hooks can only change env, tools, and mcpServers`. The provisioning marker is now
written through `paseo.agents.ref(id).setMetadata(…)` (fire-and-forget) instead of
the hook result; the type-level permission for `metadata` in that result is not
honoured by the 0.16.0 daemon. Pin, floor and the compatibility verdict are
unchanged. Detail: [`__doc.md`](./__doc.md) §22.

## Paseo 0.16.0 compatibility (0.12.2, 2026-11-16)

Verified against the **stable Paseo 0.16.0** release (2026-11-16). Full evidence:
[`__doc.md`](./__doc.md) §20.

**Compatible; no API migration.** Nothing the plugin registers is deprecated in
0.16.0, and 0.16.0 removes nothing the plugin uses. Two typing-only changes
were needed against the new SDK:

| Change in 0.16.0 | What it did to this plugin |
| --- | --- |
| `agent.turn.after` no longer carries `timeline` (it is removed, not just empty) | nothing — the automation hook reads `event.outcome` only |
| `PluginHookAgent` gains required `background` + `metadata` | the agent-tool test fixture gained both |
| `server.handle` is overloaded for RPC **and** subscription, RPC output typed via `PluginWireInput` | the single non-`async` handler (`listSchedules`) was rewritten as an annotated `async` handler; behaviour identical |

**The scheduler bridge is unaffected:** all nine `schedule*` methods on
`@getpaseo/client` keep byte-identical signatures and payloads between 0.15.3
and 0.16.0. `featureValues` is newly `@deprecated` on send/create options (use
`options`); the plugin never passed it.

`requirements.paseo` stays **`>=0.15.0`** — the code needs no 0.16.0 API — while
both dev pins move to `^0.16.0` because that is what the entries are compiled and
tested against.

**Verification:** `tsc --noEmit` clean and vitest **19 suites / 194 tests** green
against both 0.16.0 SDKs; a **live isolated 0.16.0 daemon** (scratch home, own
loopback port, `pluginsEnabled: true`, production `~/.paseo` untouched) shows the
plugin `running` with `[paseo] Plugin ready`, a clean reload, and the RPC surface
answering over the daemon websocket — including `command-center.schedules` and
`command-center.schedule-runs`, which exercised the plugin's own `DaemonClient`
against 0.16.0's `schedule/list` and `schedule/logs` RPCs.

**Recommendations recorded by the pass** (§20.5): live schedule/history updates
via `addSubscription`, `metadata` markers on created agents and bootstrapped
workspaces, background fan-out, a “save as command” composer item, richer deep
links and screen titles, provider controls in the run dialog, and waiting for
the real outcome of a dispatched prompt. All are features, not compatibility
needs — 0.12.2 runs on 0.16.0 as it is.

**Not exercised live:** UI rendering, a real prompt/shell dispatch, the agent
tool call and streamed schedule output; they are covered by the hermetic suites
and were not touched by this pass.

## Summary (former root README row)

| [command-center](./README.md) | **0.14.0 (2026-11-01)** ³ | `@getpaseo/plugin@^0.14.0` + `@getpaseo/client@^0.14.0` (pins `^0.14.0`, `requirements.paseo >=0.14.0`) | **0.14.0: compatible, and the one deprecation Paseo left in it is now migrated — shipped as 0.5.3** (patch bump; with this, no live deprecated call remains anywhere in this repository), **and all four §12.3 recommendations are implemented the same day as 0.6.0**: a `command_center_run` agent tool via `defineAgentTool` (delivered through the session-open `tools` map — the SDK has no global tool registration), session-open MCP re-derivation for runs against an existing agent (per-agent registry, collision-checked against the daemon's own agent record, every unknown state fails safe to skip), a "Refresh Command Center tools on this agent" action on `agents.ref(id).reload()`, turn-aware dispatch (`activeTurnBehavior` is `interrupt`/`steer` — the protocol has no `queue` value), and `view`/`command`/`schedule` deep links through screen params used by `/cc` and the tabs' "Show command" actions. Because the 0.14.0 surface is now a hard requirement, the floor moved to `>=0.14.0` (the real host gate rejects 0.12.0 and accepts 0.14.0); evidence for 0.6.0: typecheck + vitest **13 suites / 149 tests**, both entries built by the real 0.14.0 host compiler with zero deprecated strings (negative control included), and `running` in an isolated 0.14.0 daemon with `[paseo] Plugin ready` and **21 RPC methods** after a clean reload — details in [§13](./__doc.md#13-version-060--implementing-the-123-recommendations-2026-11-01). Evidence for the 0.5.3 migration: `client/command-center-surface.tsx` imports `Modal` / `useToast` from `@getpaseo/plugin/client/ui` instead of the `client/react-native` entry that goes away on 2027-04-20 — both symbols exist in `client/ui` (verified in the npm tarballs), so the floor follows the API actually used: `requirements.paseo` moved off `>=0.11.0` to the first release whose `client/ui` exports them; the real 0.14.0 host gate (`assertPluginCompatibility`) rejects the manifest for a 0.12.0 daemon and accepts 0.14.0. The pins are real this time (`^0.14.0`, lockfile updated): `@getpaseo/client` is not host-supplied, so the scheduler bridge is bundled from the plugin's own `node_modules` and now ships 0.14.0's daemon client. The bridge itself is untouched by the SDK diff — all nine `schedule*` methods keep **byte-identical** option/payload types across that release — and the `agent.turn_ended` automation still reads only `event.outcome`. Evidence: typecheck + vitest **9 suites / 98 tests** against SDK 0.14.0, both entries built by the real 0.14.0 host compiler (`compileDirectoryPlugin`) with zero deprecated strings — plus a negative control that *does* find the old specifier — and `running` in an isolated 0.14.0 daemon (scratch home) with `[paseo] Plugin ready`, 20 RPC methods registered and a clean reload. **Recommendations recorded, not implemented** ([§12.3](./__doc.md#123-recommendations-for-improvement-recorded-not-implemented)): a native `command_center_run` agent tool via `defineAgentTool`, session-open MCP re-derivation for runs against an existing agent plus a "refresh command tools" action on `agents.ref(id).reload()`, turn-aware dispatch (`activeTurnBehavior`), and deep links through screen params. Details: [Compatibility](./__doc.md#6-compatibility), [§12](./__doc.md#12-paseo-0140--compatibility-pass-2026-11-01). |

## Details moved from this plugin's README.md

## Paseo 0.15.0 compatibility (0.7.0, 2026-11-09)

Verified against the **stable Paseo 0.15.0** release (2026-11-03). Full evidence:
[`__doc.md`](./__doc.md) §14.1.

**One mandatory migration:** 0.15.0 marks `server.on(...)` and
`server.before(...)` `@deprecated` ("Use addHook with the renamed hook.
Removed after 2027-04-30"). All four registrations this plugin owned used the
deprecated spelling and moved to `server.addHook`:

| Before | After | Payload |
| --- | --- | --- |
| `server.on("agent.turn_ended")` | `addHook("agent.turn.after")` | same (`outcome.kind`) |
| `server.on("workspace.created")` | `addHook("workspace.create.after")` | same (`workspace.id`) |
| `server.on("agent.archived")` | `addHook("agent.archive.after")` | same (`agent.id`); handler became `async` by type |
| `server.before("agent.session_open")` | `addHook("agent.open.before")` | same (`{ request }` in, request out) |

Bodies are untouched — `PluginHookPayload` wraps request hooks in `{ request }`
and `HookHandlers` returns `Promise<PluginHookResult>`. The 0.14.0 surface the
plugin adopted in 0.6.0 (`defineAgentTool` through `request.tools`, the request
`mcpServers` map, `agents.ref(id).reload()`) is unchanged in 0.15.0 and still
in use, and the nine `schedule*` methods the scheduler bridge calls are present
in `@getpaseo/client@0.15.3`.

Because `addHook` does not exist on 0.14.0, the floor moved to
`requirements.paseo >=0.15.0`; both SDK pins moved to `^0.15.3` (0.15.x patch
resolved by npm; the client pin is shipped because the bridge bundles its own
`DaemonClient`). Not adopted: `worktree.create.before` / `.after` — the plugin
creates branch-off worktrees but has no need to control their location, and
workflows deliberately do not branch off.

**Version 0.7.0 also ships workflows** — see [`__doc.md`](./__doc.md) §14.2 and
the "Deliberately limited" list in §14.3 (local-only, unscheduled, no output
chaining, no nesting).

**Verification:** typecheck clean and vitest **14 suites / 159 tests** against
`@getpaseo/plugin@0.15.3` + `@getpaseo/client@0.15.3`, no `server.on(` /
`server.before(` left in the plugin, and a fake server that exposes only
`addHook`. **Live:** installed from the working tree into an isolated 0.15.3
daemon (scratch home, own loopback port, `pluginsEnabled: true`, production
`~/.paseo` untouched) — `running`, `[paseo] Plugin ready`, 21 RPC methods,
zero `Unknown lifecycle hook` errors. Evidence detail: [`__doc.md`](./__doc.md)
§14.4.

## Paseo 0.14.0 compatibility

Verified against the **stable Paseo 0.14.0** release (2026-10-29), pass run
2026-11-01. Full evidence: [__doc.md](./__doc.md) §12. **The one deprecation left in the plugin is now migrated — shipped as `0.5.3`** (patch bump:
change to existing functionality).

- **Migrated off the deprecated UI entry point.**
  `client/command-center-surface.tsx` now imports `Modal` and `useToast`
  from `@getpaseo/plugin/client/ui` instead of
  `@getpaseo/plugin/client/react-native` (removal 2027-04-20). Both symbols exist in `client/ui` since the release the floor names — verified
  in the npm tarballs, not assumed — and no deprecated API remains anywhere in the plugin.
- **The floor follows the API actually used:** `requirements.paseo`
  `>=0.11.0` → the first release whose `client/ui` carries `Modal` /
  `useToast`. The real 0.14.0 host gate (`assertPluginCompatibility`) rejects
  the manifest for a 0.12.0 daemon and accepts 0.14.0.
- **Real pin bump:** `@getpaseo/plugin` and `@getpaseo/client` now pin
  `^0.14.0` (lockfile updated). The `@getpaseo/client` pin is shipped — the
  manifest's `npm ci` installs it and the scheduler bridge is bundled from
  the plugin's own `node_modules`, so the bridge now runs 0.14.0's daemon
  client.
- **The scheduler bridge is untouched by the SDK diff:** all nine `schedule*`
  methods keep **byte-identical** option/payload types across that step, and the `@getpaseo/client` daemon-client diff is additive only
  (`wholeTurns`, local speech models). The `agent.turn_ended` automation
  still reads only `event.outcome`, so the always-empty `timeline` does not
  bite.
- **Recommendations recorded by the pass** ([__doc.md](./__doc.md)
  §12.3) — a native `command_center_run` agent tool via `defineAgentTool`,
  session-open MCP re-derivation for runs against an existing agent plus a
  "refresh command tools" action on `agents.ref(id).reload()`, turn-aware
  dispatch (`activeTurnBehavior`), and deep links through screen params —
  **all four implemented in 0.6.0** (see above and §13).

**Verification:** typecheck clean against both 0.14.0 SDKs, vitest **9
suites / 98 tests** pass, both entries build with the **real 0.14.0 host
compiler** (from the installed `app.asar`) with zero deprecated strings —
plus a negative control that *does* find the old specifier — and the plugin
installs into an isolated 0.14.0 daemon (scratch home) as `running` with
`[paseo] Plugin ready`, 20 RPC methods registered and a clean reload.

## Paseo 0.12.0 spec conformance

Verified against the **stable Paseo 0.12.0** release (2026-10-21).
Full evidence: [__doc.md](./__doc.md) §10.

**What the new version changed for this plugin:**

- Both SDK diffs (`@getpaseo/plugin@0.10.1 → 0.12.0` and
`@getpaseo/client@0.10.1 → 0.12.0`) are **additive only** for every API this
plugin uses. The `0.11.0 → 0.12.0` client declarations are byte-identical,
so `requirements.paseo` is `>=0.11.0` — the API floor — not `>=0.12.0`.
- All eight `schedule*` methods on the low-level `DaemonClient` that the
scheduler bridge calls (`scheduleList`, `scheduleCreate`, `schedulePause`,
`scheduleResume`, `scheduleRunOnce`, `scheduleDelete`, `scheduleLogs`,
`scheduleUpdate`) are present in `@getpaseo/client@0.12.0` unchanged. The
only signature change in that class is an optional trailing `timeout` on
`readFile`, which this plugin does not call.
- The 0.10-era registrations this plugin used are `@deprecated` in the SDK
(`addSurface`, `addSidebarItem`, `openSurface`). They still work — the
0.12.0 host ships them as shims over `addScreen`/`addSidebarHeaderItem`/
`openScreen` — so this was a migration for correctness, not a breakage fix.
- **Correction to an earlier claim:** the previous release notes in this
repo said the host's compatibility shims were "scheduled for removal after
2027-03-29". That date belongs to *other* `COMPAT(...)` markers in the
0.12.0 sources (`codexFastPreference`, `pluginProviderLaunch`); the
surface/sidebar shims carry **no** removal marker in the shipped 0.12.0
app bundle, and the SDK's `@deprecated` tags state no removal version.
Treat their removal as *when it happens*, not as a dated deadline.

**Migrated in 0.5.2:**

| Before | After |
| ------ | ----- |
| `client.addSurface(id, Component)` | `client.addScreen({ id, title, Component })` |
| `client.addSidebarItem({ id, title, icon, surface })` | `client.addSidebarHeaderItem({ id, title, Component })` rendering `<SidebarRow icon="TerminalSquare" />` |
| `onSelect({ openSurface })` (both Command Center items) | `onSelect({ openScreen })` → `openScreen({ screenId })` |
| `/cc` slash command `onSubmit({ … openSurface })` | `onSubmit({ … openScreen })` — all five branches |
| screen component took `PluginSurfaceProps` | takes `PluginScreenProps` (adds `params`) |
| `requirements.paseo: ">=0.8.0"` | `">=0.11.0"` |
| `@getpaseo/plugin@0.10.1`, `@getpaseo/client@0.10.1` | `0.12.0` / `0.12.0` |

**Spec violation found and fixed:** 0.12.0's client audit says a
cross-platform module touching a DOM global outside `client/web.ts` is a
bug. `client/use-host-typography.ts` read `globalThis.localStorage`
directly. It now calls `readHostTypography()` from the new `client/web.ts`,
gated on `Platform.OS === "web"` with `null` on native so callers fall back
to defaults. The audit is clean after the change.

**Verification:** typecheck clean against both 0.12.0 SDKs, vitest
**9 suites / 98 tests** pass, no deprecated registrations remain in
`client/`, and every contribution ID conforms to the lowercase/hyphen rule.
Live-verified on a real 0.12.0 daemon in an isolated home: installs as
`running`, logs `Plugin ready`, reloads cleanly (`paseo plugin reload`,
the fixed #6306 flow), and the real 0.12.0 host compiler builds the
client entry with zero legacy API calls in the compiled bundle.

Still open, all optional and none conformance blockers:

1. **Audible run feedback** — `client.playAudio({ base64, mimeType })` for
   unattended scheduled/automated runs.
2. **Deep links through screen params** — `PluginScreenProps.params` lets
   history, schedules and `/cc` open the library on an exact command or
   schedule, and `PluginScreenTitle` can derive the header from them. New
   capability → second-digit bump.
3. **Multi-row sidebar** — `SidebarRow` / `SidebarSeparator` groups and an
   `addSidebarFooterItem` slot, host-native instead of in-screen tabs.
4. **Provider launch diagnostics** — `ProviderRegistration.command`/`status`
   so the run dialog can show *why* a provider will not start.
5. **Turn-aware dispatch** — `activeTurnBehavior` (queue vs. interrupt) for
   single-target runs against an existing agent.
6. **Usage reporting** — `server.registerUsageSource(...)`; still optional,
   and 0.12.0 does not change the earlier reasoning about it.

Technical details, design decisions, limitations and the roadmap: see [__doc.md](./__doc.md).


## Former root README footnotes

³ The 2026-11-01 continuation of the 0.14.0 pass, scoped to **command-center**, the last plugin left on an older verdict (release notes as in ¹). Same method: the `@getpaseo/plugin@0.14.0` and `@getpaseo/client@0.14.0` tarballs unpacked from npm and diffed against the previous release — `dist/client/` byte-identical, `daemon-client.d.ts` additive only, all nine `schedule*` option/payload types byte-identical — then installed with a real pin bump to `^0.14.0`, because the migration needs `client/ui`'s `Modal` / `useToast`, which the pinned 0.12.0 typings do not have. Evidence: typecheck + vitest **9 suites / 98 tests**; both entries built by the **real 0.14.0 host compiler** (`compileDirectoryPlugin` and `readPluginManifest` extracted from the installed `app.asar`) with no boundary errors and **zero deprecated strings** — plus a negative control that restores the old `client/react-native` import and does produce the hit; the floor enforced by the daemon's own `assertPluginCompatibility` (rejected at 0.12.0, accepted at 0.14.0); and an install **from the working tree into an isolated 0.14.0 daemon** — a scratch home on its own loopback port with `pluginsEnabled: true`, production home untouched — where it is `running` with `[paseo] Plugin ready`, 20 RPC methods registered and a clean `paseo plugin reload`. The migration ships as **command-center 0.5.3**; its improvement recommendations are recorded in [§12.3](./__doc.md#123-recommendations-for-improvement-recorded-not-implemented) and implemented the same day as **command-center 0.6.0** ([§13](./__doc.md#13-version-060--implementing-the-123-recommendations-2026-11-01)). luck-planner was not part of this pass.

## Appendix — Paseo SDK surface and passes (from root README.md, shared context)

### Paseo 0.15.0 — new and deprecated SDK surface (2026-11-03)

Everything below comes from the `@getpaseo/plugin` npm tarball diffed
`0.14.0 → 0.15.0`, cross-checked against the
[0.15.0 release notes](https://github.com/getpaseo/paseo/releases/tag/v0.15.0)
and the host files inside the installed `app.asar`. Per-plugin impact is in
each plugin's `__doc.md`.

**The whole SDK diff is server-side and it is one file family:** `diff -rq`
over the two unpacked tarballs reports exactly four changed paths —
`dist/server/index.d.ts`, `dist/server/lifecycle.d.ts`,
`dist/server/lifecycle.js`, `package.json` — plus the new export path
`./internal/lifecycle`, which is what the host imports. **`dist/client/` is
byte-identical to 0.14.0**, so every client registration in this repository
(screen, sidebar, settings screen, panels, Command Center items) is untouched
by construction.

**New in 0.15.0:**

| Surface | What it gives you |
| -------- | ----------------- |
| `server.addHook(name, handler)` on `PluginLifecycleRegistration` | The supported way to register lifecycle hooks: type-safe, name-validated against `pluginHookRegistry` (anything else throws `Unknown lifecycle hook: …`), handler `(payload, context) => Promise<result>`. For request hooks the payload is still `{ request }` and the return is still the request or `void` — the same shape the old `before` handlers had, so bodies do not move. |
| `worktree.create.before` | **Awaited.** Mutates `{ repoRoot, sourceCheckout, branch, slug, path, … }` before Git fetches refs or chooses a unique branch name, so a plugin can pick the worktree location and creation options (#8117). |
| `worktree.create.after` | **Awaited**, before workspace setup and agents start (#8081). Payload `{ worktree: { path, branch, sourceCheckout } }`. |
| `PluginHooks` / `PluginHookEvents` / `PluginHookRequests` / `PluginHookPayload` / `PluginHookResult` | Typing helpers for the hook family, re-exported from `@getpaseo/plugin/server`. |
| Host behaviour that reaches plugins | Daemon restarts keep terminal programs running; interrupted agents can resume in their existing conversations behind a new **opt-in** setting (Host → Agents → *Resume agents after restart*); `.worktreeinclude` copies ignored files into new worktrees before setup; plugin screens keep their local state across temporary host disconnections (#8105); discarded messages no longer return after rewinding a plugin conversation (#8368); redundant plugin streaming snapshots are released instead of being retained for the session (#7675). |

**Deprecated in 0.15.0 — both removal dates are 2027-04-30:**

| Deprecated | Replacement |
| ---------- | ----------- |
| `server.on(event, handler)` | `server.addHook(<renamed event>, handler)` |
| `server.before(request, handler)` | `server.addHook(<renamed request>, handler)` |

The renames, straight from the SDK's `legacyEvents` / `legacyRequests` maps:

| Old name | New name |
| -------- | -------- |
| `workspace.created` / `workspace.archived` | `workspace.create.after` / `workspace.archive.after` |
| `agent.created` / `agent.closed` / `agent.archived` | `agent.create.after` / `agent.close.after` / `agent.archive.after` |
| `agent.turn_started` / `agent.turn_ended` | `agent.turn.before` / `agent.turn.after` |
| `agent.permission_requested` / `agent.permission_resolved` | `agent.permission.before` / `agent.permission.after` |
| `agent.create` | `agent.create.before` |
| `agent.session_open` | `agent.open.before` |
| `workspace.create` | `workspace.create.before` |

Both old spellings **keep working on 0.15.0**: the SDK ships
`createLifecycleRegistration`, which maps them through those tables, and the
installed host builds the plugin `server` object with exactly that adapter
(`import { createLifecycleRegistration, pluginHookRegistry } from
"@getpaseo/plugin/internal/lifecycle"`). The migration is therefore driven by
the `@deprecated` mark, not by breakage — same story as `addSurface` /
`addSidebarItem` / `openSurface` in 0.11–0.14. **Two plugins in this
repository used the deprecated spellings and were migrated in this pass:**
bunny-search (two `before` hooks), session-manager (one `on` hook) and, in a
follow-up the same day, **luck-planner** (two `before` hooks, shipped as
0.39.8). command-center, memory-flash and memory-flash-client still call
`server.before(...)` / `server.on(...)` and need the same migration before
2027-04-30 — they were out of scope for this pass.

**One host behaviour that can break MCP-injecting plugins — recorded, it is
not an SDK change:** #7435 makes the OpenCode provider reuse a running v2
service. `requiresDedicatedV2Server()` is true for *any* agent whose config
carries `mcpServers`, and when `selectOpenCodeService()` finds a local service
(`$XDG_STATE_HOME/opencode/service.json`, default
`~/.local/state/opencode/service.json`, compatible `2.x`) instead of owning
the process, the host throws `Custom OpenCode MCP servers or process
environment require an isolated server and cannot be used with a shared
OpenCode service.` — the agent can then be neither created nor opened.
Reproduced and controlled on this machine; details and the proposed
plugin-side fix in
[bunny-search §16.3](../bunny-search/__doc.md#163-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150).


### Paseo 0.15.0 compatibility pass (2026-11-03)

**bunny-search**, **session-manager**, **remote-control** and **luck-planner**
were checked against stable 0.15.0 on 2026-11-03 (footnote ⁵; luck-planner in a
follow-up the same day). The other three plugins keep their 0.14.0 verdicts and
**still carry the now-deprecated `server.before` / `server.on` calls** —
command-center, memory-flash and memory-flash-client need the same migration
before 2027-04-30.

| Plugin | Deprecated call on 0.15.0 | Migrated to | Shipped as |
| ------ | ------------------------- | ----------- | ---------- |
| bunny-search | `server.before("agent.create")`, `server.before("agent.session_open")` | `server.addHook("agent.create.before")`, `server.addHook("agent.open.before")` | **0.5.3** |
| session-manager | `server.on("agent.closed")` | `server.addHook("agent.close.after")` | **0.3.4** |
| luck-planner | `server.before("agent.create")`, `server.before("agent.session_open")` | `server.addHook("agent.create.before")`, `server.addHook("agent.open.before")` | **0.39.8**, recommendations implemented in **0.40.8** |
| remote-control | none — no lifecycle hooks, no deprecated registration or option | — (nothing to migrate) | **1.0.0** (release; E1–E3: FreeRDP 3 discovery, window exit codes, RD Gateway; bugfix-only from here) |

Both floors moved with the API they now require — `requirements.paseo`
`>=0.14.0` → `>=0.15.0`, because `addHook` does not exist on a 0.14.0 host —
and both pins moved to `^0.15.0`. No behaviour changed: the hook bodies, the
gates and the returned requests are byte-for-byte what they were, and the
test doubles now register through `addHook` and assert the new names.

Details and evidence:
[bunny-search §16](../bunny-search/__doc.md#16-paseo-0150--compatibility-pass-2026-11-03),
[session-manager §19](../session-manager/__doc.md#19-paseo-0150--compatibility-pass-2026-11-03).
Recommendations for improvement were recorded, not implemented — see
[bunny-search §16.4](../bunny-search/__doc.md#164-recommendations-for-improvement-recorded-not-implemented)
and [session-manager §19.3](../session-manager/__doc.md#193-recommendations-for-improvement).
The first session-manager recommendation (also dropping the listing cache on
`agent.archive.after` / `workspace.archive.after`) was implemented the same day
in **0.3.5** — [session-manager §19.5](../session-manager/__doc.md#195-version-035--the-archive-hook-recommendation-2026-11-03).


### Paseo 0.14.0 — new and deprecated SDK surface (2026-10-29)

Everything below comes from the `@getpaseo/plugin`, `@getpaseo/client` and
`@getpaseo/protocol` npm tarballs diffed against the previous SDK release, cross-checked
against the [0.14.0 release notes](https://github.com/getpaseo/paseo/releases/tag/v0.14.0),
the deployed [plugin hooks reference](https://paseo.sh/docs/plugins/hooks.md)
and the host files inside the installed `app.asar`. It is the full inventory a
plugin of this repository has to care about; per-plugin impact is in each
plugin's `__doc.md`.

**New in 0.14.0** (all optional — none of it is a conformance requirement):

| Surface | What it gives you |
| -------- | ----------------- |
| `before("agent.session_open")` request gains `title`, `labels`, `tools`, `mcpServers` | Per-open, per-plugin **editable** maps: MCP servers and tools re-derived on every `create` / `resume` / `refresh` / `import` (`purpose` `interactive`/`history`), launch-only (never saved), merged in plugin-ID order, ignored for `purpose: "history"`. A name colliding with a *saved* server, the internal `paseo` server or another plugin **fails the session open**, and a provider without MCP support fails with it. Declaring the hook marks open sessions stale and reopens them before the next prompt — the mechanism that finally makes injected servers reach *existing* agents. |
| `defineAgentTool(...)` + `AgentToolDefinition` / `AgentToolContext` / `AgentToolResult` from `@getpaseo/plugin/server` | Give **individual agents** a plugin tool (selected by `agentId`, `provider`, `workspaceId` or `labels`) through Paseo's own tool transport, with no MCP config. Zod-validated input, `signal`, 10-minute call ceiling, a thrown error becomes `{ isError: true, text }`, and only metadata + inputs/results cross the process boundary. Names must match `/^[a-z][a-z0-9_]*$/`, ≤64 chars. |
| `PaseoAgentHandle.reload()` in `@getpaseo/client` | Reopen a provider session with current configuration, **rerunning session-open hooks**, interrupting a running turn, and return the refreshed snapshot — the programmatic form of "reconnect this agent's tools". |
| `FetchAgentTimelineOptions.wholeTurns` | Prefer whole-turn pages when the host supports them; older hosts keep item-based paging. |
| Provider capability `session.can_stop_runtime` (+ request/event) | Opt-in provider protocol addition; matters only to `registerProvider` authors. |
| `@getpaseo/client` `listLocalSpeechModels` / `downloadLocalSpeechModel` / `deleteLocalSpeechModel` | Backing for the new Voice settings and downloadable local models (SenseVoice, Whisper); not a plugin surface. |
| Host-side fixes that matter to plugins | Idle agent runtimes are released after an hour and the saved session resumes on the next prompt (a *session reopen* — exactly where `agent.session_open` re-injects); large Claude/OMP histories and plugin builds stall less; late tool updates no longer create duplicate timeline rows during overlapping turns. |

**Deprecated in 0.14.0: nothing new.** The `@deprecated` set in
`@getpaseo/plugin@0.14.0` is byte-identical to the previous release — the
`client/react-native` entry (removal 2027-04-20, with `useRevealedText`), panel
`context`/`agentId`, `addSurface`/`addSidebarItem`/`openSurface`,
`SettingsGroup`, the always-empty `agent.turn_ended` `timeline`, and
`CreateAgentRequestOptions.git`/`worktreeName`. Nothing had to be migrated in
this repository, and 0.14.0 removes nothing these plugins use.

**One documentation discrepancy worth recording:** the deployed hooks page
says `server.addHook("agent.open.before")` "is available from Paseo 0.14", but
neither `@getpaseo/plugin@0.14.0` nor the installed 0.14.0 host contains
`addHook` anywhere (`grep -r addHook` over the extracted `app.asar`'s
`@getpaseo/**` returns nothing; the daemon dispatches `before` hooks keyed
`agent.session_open` from `runtime.js`). The type-safe 0.14.0 surface is
`server.before("agent.session_open")`; adopt `addHook` only when the SDK
actually ships it. **Resolved in 0.15.0:** `addHook` now exists in the SDK
(`@getpaseo/plugin/internal/lifecycle`) and in the shipped host, which builds
the plugin `server` object with `createLifecycleRegistration(...)` — so the
recommendation in this section is superseded by
[Paseo 0.15.0](#paseo-0150--new-and-deprecated-sdk-surface-2026-11-03).

**The client half of the SDK did not move:** `diff -rq` over
`@getpaseo/plugin` reports changes only under `dist/server/` plus
`package.json`; `dist/client/` is byte-identical to the previous release, so every client
registration in this repository is untouched by construction.


### Paseo 0.14.0 compatibility pass (2026-10-29)

**memory-flash** and **memory-flash-client** were checked against stable
0.14.0 on 2026-10-29; **bunny-search** and **session-manager** followed on
2026-10-30 (footnote ²); **command-center** was the last one, on 2026-11-01
(footnote ³). **luck-planner** remains out of scope. Method and
evidence are in footnotes ¹, ² and ³; per-plugin detail is in each plugin's
`__doc.md`. What the passes found:

- **No code change was required for 0.14.0 anywhere.** Typecheck is clean and
every test suite is green against `@getpaseo/plugin@0.14.0`, so the SDK diff removes nothing these plugins use — and the diff is
additive server-side only; the client SDK is byte-identical.
- **No deprecated API exists in either plugin**, and 0.14.0 deprecates
nothing new. Both keep importing UI from `@getpaseo/plugin/client` and
`@getpaseo/plugin/client/ui` and register only `addScreen` /
`addSidebarHeaderItem` / `addSettingsScreen` / `addCommandCenterItem`.
- **Two code changes rode along.** First, the agent recommendation to use
memory-flash and memory-flash-client was strengthened (skill frontmatter,
a new *non-negotiable baseline* checklist, and the tool descriptions) ⇒
**memory-flash 0.8.3 → 0.8.4** and **memory-flash-client 0.2.1 → 0.2.2**,
each with its annotated tag.
- **The 0.14.0 surface itself is now implemented, not just recommended** —
**memory-flash 0.9.4**, **memory-flash-client 0.3.2** (memory-flash §18.5,
memory-flash-client §17.5): MCP injection in `before("agent.session_open")`
re-derived on every open (so it reaches already created agents and survives
the idle-hour release), collision-safe by reading the agent's saved `mcpServers`
from the daemon's own record and skipping/failing safe on every unknown state;
a "repair memory tools" Command Center action on the new
`agents.ref(id).reload()`; a read-only `memory_flash_recall` attached via
`defineAgentTool` (memory-flash only — the client's tools belong to the remote
host); and MCP `instructions` in `initialize` (memory-flash only). Because
those are 0.14.0 APIs, both plugins raised their floor to `requirements.paseo
>=0.14.0` and pinned `@getpaseo/plugin@^0.14.0` in this release.
- **Verified with the real host compiler, not a re-implementation:**
`compileDirectoryPlugin` and `readPluginManifest` were taken from the
installed 0.14.0 `app.asar`, so the boundary walk, the exempt list and the
manifest schema are the daemon's own. All four entries build with no boundary
errors, and a string scan of the bundles finds no deprecated calls.
- **Manifests and floors:** both `paseo-plugin.json` files pass the real
0.14.0 parser. The pass kept the floors at `>=0.11.0` (a floor is an API
promise, not a record of the newest host tested); the follow-up release
raised both to `>=0.14.0` because the adopted APIs are 0.14.0's.
- **Live:** memory-flash is `running` on this machine's 0.14.0 daemon with
`[memory-flash] MCP entry: … (exists)` + `[paseo] Plugin ready` and no plugin
errors; memory-flash-client is installed but `disabled`, so its result is
compiler- and test-level only.
- **The second batch (2026-10-30, footnote ²) found exactly one place in this
repository where a deprecation was still live.** **bunny-search** needed
nothing: no deprecated API, no code change, no version bump — the improvement
recommendations written into `bunny-search/__doc.md` §15.2
instead, headed by contributing the MCP server in `before("agent.session_open")`
as well so injection reaches agents that already exist and survives the new
idle-runtime release. **session-manager** still carried both hits that release left
in it — both are now migrated: the UI import moved from
`@getpaseo/plugin/client/react-native` (removal 2027-04-20) to
`@getpaseo/plugin/client/ui`, and the `@deprecated` `context: "workspace"`
field was dropped from `addWorkspacePanel` — with the shipped renderer read
first to confirm it accepts `undefined` and normalises it, while the
`context` fields on `addCommandCenterItem` were kept because there the field
is a required union discriminant. Because `client/ui` gained `ScrollView`
and `useToast` only in a later SDK release, `requirements.paseo` moved off
`>=0.8.0` to that release (the floor still follows the API actually used, not
the newest host tested) ⇒
**session-manager 0.2.3**. Recommendations for both plugins are recorded in
their `__doc.md` §15.2 / §18.3, and both sets were implemented the same day
when asked — each is new functionality and therefore its own second-digit
release: **bunny-search 0.5.2** (session-open injection, the
`bunny_web_search` agent tool, the repair action, label/provider gating and
MCP `instructions`; pin `^0.14.0`, floor `>=0.14.0`, 10 suites / 133 tests)
and **session-manager 0.3.3** (`agent.closed` cache invalidation, the refresh
action on `reload()`, `useTabState` filters; floor then raised to `>=0.14.0`,
9 suites / 74 tests). The one recommendation that could not be built is
session-manager's "stop runtime, keep the session": `session.can_stop_runtime`
is answered inside the provider protocol and consumed by the host's own
idle-runtime cleanup, and no plugin-facing call reaches it — evidence in
[§18.5](../session-manager/__doc.md#185-implementation-of-183-2026-10-30-shipped-as-033).
- **The third batch (2026-11-01, footnote ³) closed the repository's last
live deprecation.** **command-center** still imported `Modal` / `useToast`
from the deprecated `client/react-native` entry; the import now comes from
`client/ui`, `requirements.paseo` moved off `>=0.11.0` to the first release whose
`client/ui` exports those two symbols (the floor still follows the API actually
used), and both pins became `^0.14.0` (a real lockfile bump, since
`@getpaseo/client` is bundled from the plugin's own `node_modules`) ⇒
**command-center 0.5.3**. Its improvement recommendations are recorded in
[§12.3](./__doc.md#123-recommendations-for-improvement-recorded-not-implemented)
and implemented the same day as **command-center 0.6.0** (§13: the agent
tool, session-open MCP re-derivation, the reload action, turn-aware
dispatch and deep links; floor `>=0.14.0`). **luck-planner** is now the
only plugin not re-checked since its own pass.

- **The 0.16.0 additions were then adopted, not just tolerated (2026-11-16).**
  The same day's improvement pass (command-center `__doc.md` §20.5, shipped as
  **command-center 0.13.0 / 0.13.2**) uses `defineSubscription` +
  `useSubscription` for the activity feed, `addComposerItem` for "Save as
  command", the hook's `metadata` and `request.background` for the provisioning
  marker and the background policy, `agents.create({ metadata, background,
  options })` for the run stamp and quiet runs, `waitForFinish` for real
  workflow outcomes, and `providers.listControls` for provider controls.
  `requirements.paseo` moved `>=0.15.0 → >=0.16.0` for a concrete reason: the
  composer item and the screen subscription are registered on every client
  load, so on a 0.15 host the missing exports would break the plugin instead of
  degrading (bunny-search 0.7.5 keeps `>=0.15.0` because it registers both
  lazily). Typecheck clean, 21 suites / 208 tests; the 0.12.2 evidence for the
  bare compatibility pass is §20 of the same document.

