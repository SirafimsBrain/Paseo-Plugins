# Compatibility — bunny-search

Current: plugin **0.14.1**, `requirements.paseo >=0.23.0`, `requirements.app >=0.22.2`,
`@getpaseo/plugin ^0.23.0`. Verified against **Paseo 0.23.0 (2026-12-28)** — compatible,
no API migration needed and **no deprecated API in use**. 0.14.0 adds no Paseo API surface:
the Keenable provider is an outbound MCP-over-HTTP client in `server/providers.ts` (§32 of `__doc.md`).

## Plugin 0.13.0 — Paseo 0.23.0 API adoption (2026-12-28)

Minor release (0.12.1 → 0.13.0):

- **RPC permissions:** `connectionTest`, `connectionStatus`, `runSearch` and the `statusStream` subscription declare `permissions: "daemon.read"`; `agentReload` keeps the default `daemon.manage`.
- **`server.dataDir`:** the server entry calls `configureDataDir(server.dataDir)` and moves `settings.json` and `workspace-trust.json` into `$PASEO_HOME/plugin-data/bunny-search` once. The settings mirror is written there; the MCP server reads the new file when it exists and falls back to the legacy one. The stable `mcp-server.js` copy stays in the legacy folder because saved agent configurations name that path.
- **Background `server.paseo`:** the `agent.open.before` hook uses the plugin service-account client (fallback to hook context for tests) for its fire-and-forget provisioning marker.
- **Theme:** button text uses `theme.colors.accentForeground` instead of `#ffffff`.
- **Floor:** `requirements.paseo` `>=0.22.2` → `>=0.23.0`.
- Verified: `npm run typecheck` exit 0; `npm test` — **15 files passed, 1 skipped; 207 tests passed, 2 skipped** against SDK 0.23.0; `dist/mcp-server.js` rebuilt at 0.13.0. Not verified live.

## Plugin 0.12.1 — Paseo 0.23.0 pass (2026-12-28)

Patch release (0.12.0 → 0.12.1): SDK pin, lockfile, rebuilt `dist/mcp-server.js` and documentation; no source file changed. Release checked: [0.23.0](https://github.com/getpaseo/paseo/releases/tag/v0.23.0).

- **SDK `@getpaseo/plugin` `0.22.4 → 0.23.0` is additive for every surface this plugin uses.** The `@deprecated` set is unchanged and none of it is referenced here.
- **RPC permissions:** 0.23.0 requires `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts and makes the handler's `paseo` caller-scoped. The `bunny-search.*` RPCs and `statusStream` subscription declare no `permissions`, so the default applies and the owner keeps access; `agentReload` now acts as the calling account.
- **New in 0.23.0, not adopted:** `addCodeBlockRenderer`, `addMarkdownMatcher`, `PluginSurfaceProps` on button/popover/sidebar/chat-footer props, `theme.appearance`, `Markdown.workspace`, agent `lastUsage`/`sessionMetrics`/`pendingPermissions`, `PluginServerContext.host`/`dataDir`/`paseo`, access authenticators and `access.*` hooks, `agent.message.before`, provider `signInCommand`/`steerPendingPrompt`. The breaking host changes (OpenAI speech models, `@xterm/headless` fallback) do not reach this plugin.
- **Suggestions recorded, not implemented:** declare `workspace.read` or `daemon.read` on read-only RPCs (`connectionStatus`, `runSearch`) so collaborators can search on a protected host; use `theme.appearance` for any future provider badge contrast; expose the mirrored settings path through `server.dataDir` when Paseo owns it.
- Verified: `npm run bundle` exit 0 (`dist/mcp-server.js` reports 0.12.1); `npm run typecheck` exit 0; `npm test` — **15 passed + 1 skipped files / 207 passed + 2 skipped tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.

## Plugin 0.12.0 — Paseo 0.22.2–0.22.4 feature release (2026-12-25)

Minor release (0.11.4 → 0.12.0): adopts two 0.22.2 plugin surfaces and raises the floor.

- **`addSidebarFooterIcon`** — `bunny-search-footer` footer icon added beside the existing footer row.
- **`workspace.archive.before`** — check hook returns a warning when the workspace looks untrusted and `skipUntrustedWorkspaces !== false`, so the host can confirm before archiving.
- **Blocked:** `terminateProcessWith` is declared in SDK 0.22.4 but is not exported from `@getpaseo/plugin/server`; the process helper stays unchanged.
- **0.22.3 and 0.22.4** add no plugin API change; all new surface comes from 0.22.2.
- Verified: `npm run typecheck` exit 0; `npm test` — **15 passed + 1 skipped files, 207 passed + 2 skipped tests** against SDK 0.22.4. Not verified live: no 0.22.4 window was opened.

## Plugin 0.11.4 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (0.11.3 → 0.11.4): SDK pin and documentation; no source file changed. Releases checked:
[0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **SDK `@getpaseo/plugin` `0.21.2 → 0.22.2`**: opt-in additions only (`addSidebarFooterIcon`,
  `workspace.archive.before`, `PluginUsageSource.locatorEnvKeys`, ACP options); nullable workspace
  project fields were checked and this plugin does not read them; the `@deprecated` set stays at
  twenty-three marks, none used.
- **0.22.0 breaking change** (`notifyOnFinish` removed from Paseo's MCP `create_agent`/
  `send_agent_prompt`) does not reach this plugin: it registers its own `web_search` MCP tool and
  its own agent tool, none of which used `notifyOnFinish`.
- **0.22.1** fixed `zod-aot` type errors of plugins built against 0.22.0; the 0.22.2 pin resolves it.
- Verified: `npm run typecheck` exit 0; `npm test` — **15 files passed / 1 skipped, 205 tests passed /
  2 skipped** (bundle rebuilt). Not verified live: no 0.22.x window was opened.

## Plugin 0.11.3 — Paseo 0.21.2 pass (2026-12-13)

Patch release (0.11.2 → 0.11.3): SDK pin and documentation only. Release checked:
[0.21.2](https://github.com/getpaseo/paseo/releases/tag/v0.21.2).

- **The `@getpaseo/plugin` `0.21.1 → 0.21.2` diff is `package.json` only**: every `dist/*.d.ts` file
  is byte-identical and the `@deprecated` set stays at twenty-three marks, none referenced here.
  The 0.21.1 verification below therefore applies unchanged.
- **Exact zod peer `4.4.3 → 4.6.7`**, so the dev pin moves to `^4.6.7`; the old pin made
  `npm install @getpaseo/plugin@^0.21.2` fail with `ERESOLVE`.
- **The `statusStream` handler is already correct:** it returns its cleanup function and does not
  resolve an `async` handler to `undefined` (fixed in the 0.21.1 pass). The 0.21.2 plugin notes
  (phone sidebar-view insets, plugin-modal freeze) do not apply: the plugin has a screen, not a
  sidebar view, and opens no modal over a host sheet.
- Verified: `npm run bundle` and typecheck exit 0, `npm test` passes. **Not verified live:** this
  machine runs daemon 0.20.3.

## Plugin 0.11.2 — the accepted 0.21.1 proposals (2026-12-11)

Patch release (0.11.1 → 0.11.2). No RPC name, settings key, contribution, hook or output shape
changed.

| Item | What changed |
| --- | --- |
| `PluginTheme.fontSize` | **adopted**: `shared/host-fonts.ts` builds the typography from the host's scaled sizes (`typographyFromHostSizes`) and `useHostTypography(theme)` memoizes it. `client/web.ts` is deleted — no `client/` module reads `localStorage` any more |
| `PluginSessionOpenRequest.capabilities` | **used** in `agent.open.before`: `request.capabilities.mcpServers` replaces the per-open `agents.ref(id).refresh()` probe |
| Subscription handler cleanup | **used** by the `status-stream` handler: an async handler that resolves to `undefined` closes the subscription in 0.21.1, so the handler returns its `stop` cleanup |
| `requirements.paseo` | `>=0.17.0` → `>=0.21.1` — `request.capabilities` is a required field of the 0.21.1 request |

Typography consequences: UI text inherits the host's `--paseo-ui-font` rule instead of setting
`fontFamily` (the theme carries no font families), monospace plugin text falls back to its own
`"monospace"` stack, and a host older than 0.21.1 gets the default sizes.

Evidence: `npm run typecheck` exit 0 against SDK 0.21.1; `npm test` — **15 files / 205 tests**
(2 live-search tests skipped). Not verified live: no reload into a 0.21.1 daemon, so the
subscription lifetime rests on the SDK contract, not on a running screen.

## Plugin 0.11.1 — Paseo 0.21.1 pass and one file-mode fix (2026-12-11)

Patch release (0.11.0 → 0.11.1): pins, documentation, one security fix and one test fix. No
RPC name, settings key, contribution, hook or behaviour changed.

| `@getpaseo/plugin` 0.20.0 → 0.21.1 | Reach here |
| --- | --- |
| `client.sidebarView` (`PluginSidebarViewController`) | not adopted: the plugin registers no sidebar view |
| `client.addChatFooterItem` | not adopted |
| `client/ui` `ProjectIcon` | not adopted |
| `PluginTheme.fontSize` / `PluginFontSizes` (host-scaled sizes) | adopted in 0.11.2 — the plugin builds its typography from these sizes and no longer reads web `localStorage` |
| `WorkspaceIndicator` gains `waiting` | not reached: the plugin renders no host status |
| `PluginNotificationSendResult` gains `{ status: "suppressed", reason: "focused" }` | not reached: the plugin sends no notification |
| `AgentToolContext.notifications` | reached only by the `bunny_web_search` test fake, which now supplies it |
| `PluginSessionOpenRequest.capabilities` (read-only) | used since 0.11.2 for `mcpServers`; the open hook also echoes the request, and the 0.21.1 host accepts the echo — `changesSessionOpenTarget` compares the value and answers with `previous.capabilities` |
| `server.handle` subscription handler may return a cleanup | adopted in 0.11.2: the status stream returns its cleanup, which keeps it open (`undefined` would close it) |
| Deprecations | same set as 0.20.0; none in use |

**The security fix.** `server/settings-mirror.ts` writes `settings.json`, the document the MCP
process reads and the only file that carries the provider `apiKey`. It was written with the
process umask (0644 on a default Linux user), so any local account could read the key. The temp
file is now created `0o600` and the renamed file is re-moded to `0o600`, which also repairs a
file an older version created. A filesystem that refuses `chmod` keeps the previous behaviour.

**The test fix.** `tests/agent-hooks.test.ts` built an `AgentToolContext` without
`notifications`, which 0.21.0 made required; the fake supplies a sender that answers
`deduplicated`, because the tool never notifies.

Evidence: `npm run bundle` exit 0 (`SERVER_VERSION = "0.11.1"`), `npm run typecheck` exit 0
against SDK 0.21.1, `npm test` — **16 files / 205 tests** (2 live-search tests skipped without
`BUNNY_LIVE=1`). Not verified live: the plugin was not reloaded into this machine's daemon, and
the 0.21.1 host rule was read from the installed app bundle (`validateBeforeResult`,
`changesSessionOpenTarget`), not exercised by a session open.

## Plugin 0.11.0 — the action, the width, and the CLI wording (2026-12-07)

Minor release (0.10.11 → 0.11.0, second digit +1: new functionality). No API change, no new
requirement; `requirements.app` stays `>=0.20.0` because the panel `params` schema below is still
the newest API in use.

| Adopted in 0.11.0 | Where |
| --- | --- |
| `client.addAction` (context `agent`) | `index.client.tsx` — *Search the web for this agent's task*, `run` = the same beside-open the Command Center item uses |
| `client.addKeybinding` | `Mod+Shift+B`, rebindable in Settings → Shortcuts |
| `minWidth` on a panel | `380` on the agent panel |

The Claude Code requirement is documented as a **capability**, not a version: the plugin reads no
CLI version and depends on no Claude Code release. Paseo 0.20.0's stdin MCP transport is enforced
by the host when it opens the agent, so a minimum written here would be a constant nothing checks.

## Plugin 0.10.11 — Paseo 0.20.0 compatibility pass (2026-12-07)

Patch release (0.10.10 → 0.10.11): no new capability, one defect fixed, and the pin moved.
`requirements.paseo` stays `>=0.17.0`; **`requirements.app` rises `>=0.19.0` → `>=0.20.0`**,
because the panel now declares a `params` schema, which only a 0.20.0 app validates and routes.

| Area | Change in `@getpaseo/plugin` 0.20.0 | Reach here |
| --- | --- | --- |
| Deprecations | the set is **unchanged** (the same marks as 0.19.2: `server.before` / `server.on`, `addSurface`, `addSidebarItem`, `openSurface`, `openPanel`, the panel `context` / `agentId` fields, `SettingsGroup`, the `client/react-native` entry, `useRevealedText`, the provider report fields) | none used: the plugin registers `addHook`, `addScreen`, `addSidebarHeaderItem`, `addAgentPanel`, `addComposerItem`, `addSettingsScreen`, `addCommandCenterItem`, `addSlashCommand` and one `defineAgentTool` |
| Actions and keybindings | `addAction`, `addKeybinding`, `useActionScope`, `useActionHandler`, `<Shortcut>`, `PluginCommandCenterActionItem` | not adopted (recorded as a recommendation: a keybinding for `/bunny-search`) |
| Composer pills | `addComposerPillItem`, `<ComposerPill>`, popover props with `workspaceId` / `agentId` | not adopted; the current `addComposerItem` + `<Action>` registration still works unchanged |
| Panels | `params` zod schemas, `identity(params)`, `tab.setTitle`, `minWidth` | **adopted for the agent panel** (below) |
| Embedded UI | `<AgentChat>`, `<HtmlFrame>` | not adopted |
| Screens | `PluginScreenProps.openScreen` added | additive; the screen keeps using the navigation handle |
| Link opening | `openExternalUrl` now applies the unified policy (`javascript:` / `data:` / `file:` blocked) | the plugin opens one URL, the search service's web UI from the plugin settings (http(s)); an unusable scheme is now ignored by the host instead of being handed to the OS |
| Agent MCP tools | caller lineage, cross-provider mode ceilings, reserved `paseo.*` label names | not reached: `bunny_web_search` is a `defineAgentTool` attachment, it writes no label and requests no permission |

### The defect: undeclared panel params, and a retarget nobody read

`index.client.tsx` opened `{ panelId: "bunny-search-agent", params: { q, agentId } }` while the
panel declared no schema, and `agent-panel.tsx` read the seed through
`(params as Readonly<Record<string, string | undefined>>).q`. Two consequences:

1. The seed was an undocumented pass-through: 0.20's documented contract is "`params` validated by
   the panel's schema", and a panel without one gets `{ agentId }` as its *type*, so the cast was the
   only thing keeping `q` alive.
2. `q` was read once, in `useState`. 0.20 reuses an open tab for a same-panel open, **replaces
   `params`, and bumps `revision`** instead of adding a tab — so a second "Search the web for this
   agent's task" updated the params and the box kept the previous query.

Fixed: `shared/agent-panel-params.ts` declares
`z.object({ agentId: z.string().min(1).optional(), q: z.string().max(512).optional() })`.
`agentId` is host-enforced and is declared anyway so the schema validates a whole tab target
whichever way the host hands it over (extra fields only, or the complete record), and so the agent a
panel belongs to can never be stripped by validation. The panel is typed
`PluginAgentPanelProps<AgentPanelParams>`, uses `seedFromPanelParams`, and
`useEffect(() => setQuery(seed), [seed])` adopts a new seed while leaving what the user typed alone
when a reveal re-sends the same one. `addAgentPanel` passes the schema, so the host validates the
target and the duplicate-tab behaviour becomes explicit.

The 512-character cap mirrors `MAX_SLASH_QUERY_LENGTH`: a title longer than that (the seed is the
agent's title) would otherwise fail validation and drop the action into its screen fallback.

Evidence: `npm run bundle` exit 0 (`dist/mcp-server.js` reports `SERVER_VERSION = "0.10.11"`),
`npm run typecheck` exit 0 against SDK 0.20.0, `npm test` — **16 files / 205 tests** (0.10.10: 15 /
199; the new file is `tests/agent-panel-params.test.ts`). Not verified live: the plugin was not
reloaded into this machine's daemon, so the retarget was exercised through the schema and the pure
seed helper, not by opening the panel twice in a real app.

## Earlier passes

Verified against **Paseo 0.19.0 (2026-12-03)** — compatible, no API migration needed
and **no deprecated API in use**; see *Plugin 0.9.10 — Paseo 0.19.0 pass* first, then
*Plugin 0.9.9 — Paseo 0.18.1 pass*, *Plugin 0.8.7 — the 0.17.x improvements*,
*Plugin 0.7.7 — Paseo 0.17.1 pass*, *Plugin 0.7.6 — `agent.open.before` metadata fix*,
*Plugin 0.7.5 — 0.16.0 capabilities adopted* and *Plugin 0.6.5 — Paseo 0.16.0 pass*
below.

This file holds the extended compatibility information that no longer lives in the root `README.md` (which keeps only the main verdict) or in this plugin's `README.md`. Technical evidence stays in [`__doc.md`](./__doc.md).

## Plugin 0.10.10 — the 0.19.0 recommendations, implemented (2026-12-03)

Minor (second digit +1: new functionality) on top of the 0.19.0 pass, with no API breaks.

| 0.19.0 surface | Used for | Where |
| -------------- | -------- | ----- |
| `workspace.create.after`, `worktree.create.after`, `workspace.archive.after` | the trust ledger | `server/untrusted.ts`, `index.server.ts` |
| `workspaceLayout.open()` with `placement: { type: "beside" }` | the `search-for-agent` Command Center item | `index.client.tsx` |

`untrusted` is published only on lifecycle snapshots in 0.19.0, so the plugin keeps its
own ledger and treats an unknown workspace as trusted; `skipUntrustedWorkspaces`
(default on) turns the gate off.

## Plugin 0.9.10 — Paseo 0.19.0 pass (2026-12-03)

Maintenance patch (0.9.9 → 0.9.10, third digit +1): the SDK pin and documentation only —
**no source file changed, no new functionality, no behaviour change and no deprecated
API found**. Release checked:
[0.19.0](https://github.com/getpaseo/paseo/releases/tag/v0.19.0); full evidence in
[`__doc.md`](./__doc.md) §26.

- **The three new deprecations do not reach this plugin.** 0.19.0 adds exactly three
  `@deprecated` marks to 0.18.1's eighteen — `openPanel` on `PluginClientContext`, on
  `PluginWorkspaceCommandContext` and on `PluginAgentCommandContext` — and removes none.
  bunny-search has never called `openPanel`: it opens its screen with `openScreen` and
  its agent panel is registered, not opened, by the plugin. The other eighteen marks
  (the `client/react-native` entry with `useRevealedText`, `addSurface` /
  `addSidebarItem` / `openSurface` / `PluginSidebarContribution`, the panel `context` /
  `agentId` fields, `SettingsGroup`, `server.on` / `server.before`, the provider report
  fields) stay unused.
- **`@getpaseo/plugin` `0.18.1 → 0.19.0`: additive only.** New workspace layout API
  (`workspaceLayout`, `useWorkspaceLayout`, `PluginWorkspaceLayout`), `ProviderIcon`,
  the new `dist/server/tunnel.*` surface with `registerTunnelProvider`, `readonly
  untrusted` on the lifecycle workspace/worktree snapshots, usage `retryAt` and `refresh`,
  and ACP-only additions. Nothing was removed; every declaration this plugin compiles
  against kept its shape (`addHook` ×2, `registerSettings`, `server.handle`,
  `defineSubscription`, `defineAgentTool`, `addScreen` / `addSidebarHeaderItem` /
  `addSettingsScreen` / `addCommandCenterItem` / `addComposerItem` / `addSlashCommand` /
  `addAgentPanel`, `usePaseo` / `useRpc` / `useSettings` / `useSubscription` /
  `useComposer`, `paseo.agents.ref()` — `refresh` / `reload` / `setMetadata`,
  `SidebarRow`).
- **The two hooks are untouched.** `agent.create.before` and `agent.open.before` keep
  their payload and their allowed result fields (`env`, `tools`, `mcpServers`,
  `appendSystemPrompt`); the new `untrusted` flag rides on the *workspace* and *worktree*
  snapshots, not on these requests, so it cannot arrive unannounced.
- **Floor unchanged (`requirements.paseo >=0.17.0`).** No 0.19.0 API is adopted, so the
  floor keeps recording the API promise this plugin actually makes
  (`appendSystemPrompt`, `focusHost`, `addAgentPanel`). The dev pin moved to `^0.19.0`
  so the build type-checks against the current declarations; the host still supplies
  the runtime instance.
- **Verified:** `npm run typecheck` (`tsc -b`, server / client / tests projects) exit 0
  and `npm test` **14 suites / 199 tests** pass (1 suite / 2 live-search tests skipped
  without `BUNNY_LIVE=1`) against SDK 0.19.0. **Not verified:** a live daemon, a fresh
  install of the 0.9.10 build, the hooks firing and the UI surfaces — no daemon was
  started for this pass.
- **Open improvement proposals:** recorded in [`__doc.md`](./__doc.md) §26.5 — an
  `untrusted`-workspace gate for the injected MCP server, the agent panel opened *beside*
  the chat through the layout API, and `requirements.app`.

## Plugin 0.9.9 — Paseo 0.18.1 pass (2026-11-28)

Maintenance patch (0.9.8 → 0.9.9, third digit +1): verification, the SDK pin and one
stale comment only — **no new functionality, no behaviour change and no deprecated API
found**. Releases checked: [0.18.0](https://github.com/getpaseo/paseo/releases/tag/v0.18.0)
and [0.18.1](https://github.com/getpaseo/paseo/releases/tag/v0.18.1); full evidence in
[`__doc.md`](./__doc.md) §25.

- **`@getpaseo/plugin` `0.17.1 → 0.18.1`: additive only.** New `server.notifications`
  (`PluginNotifications.send()`), its client counterpart `onNotificationOpen` with
  `PluginNotificationOpenHandler` / `PluginNotificationOpenEvent` /
  `PluginNotificationOpenContext`, the `PluginHostNavigationActions` type, two waiting
  hooks (`terminal.create.before`, `command.run.before`), launch wraps
  (`PluginLaunchWrap`, plus `wrap` on the `agent.open.before` request and result),
  `SpawnProcessOptions` / `resolveSpawnInvocation`, usage `provider` / `providers`
  hints and `PluginWorkspaceSnapshot.parentWorkspace`. Nothing was removed, and every
  declaration this plugin compiles against is unchanged (`addHook`,
  `registerSettings`, `server.handle`, `defineSubscription`, `defineAgentTool`,
  `addScreen` / `addSidebarHeaderItem` / `addSettingsScreen` / `addCommandCenterItem` /
  `addComposerItem` / `addSlashCommand` / `addAgentPanel`,
  `usePaseo` / `useRpc` / `useSettings` / `useSubscription` / `useComposer`,
  `paseo.agents.ref()` — `refresh` / `reload` / `setMetadata`, `SidebarRow`).
- **`agent.create.before` now receives `workspaceId`** (`string | null`, read-only;
  the 0.18 result type is the request minus `workspaceId` plus an optional read-only
  `workspaceId`). The hook spreads the request into its result, so the field rides
  along unchanged; the host documents `workspaceId` as unchangeable, so the echo is a
  no-op. No code change was needed — the comment that said the request "carries only
  `config` and `env` — no labels" now names `metadata` and `workspaceId` as well, so a
  later reader checking the label-gate deferral finds the current payload.
- **Deprecated APIs on 0.18.1: none used, and no new mark.** The `@deprecated` set is
  identical to 0.17.1 (18 marks; only line numbers moved): the `client/react-native`
  entry, `useRevealedText`, `addSurface` / `addSidebarItem` / `openSurface` /
  `PluginSidebarContribution`, the panel `context` / `agentId` fields, `SettingsGroup`,
  `server.on` / `server.before`, and the provider report fields. This plugin references
  none of them (grep over `index.client.tsx`, `index.server.ts`, `client/`, `server/`,
  `shared/`).
- **Floor unchanged (`requirements.paseo >=0.17.0`).** No 0.18 API is adopted, so the
  floor keeps recording the API promise this plugin actually makes
  (`appendSystemPrompt`, `focusHost`, `addAgentPanel`). The dev pin moved to `^0.18.1`
  so the build type-checks against the current declarations; the host still supplies
  the runtime instance.
- **Verified:** `npm run typecheck` (`tsc -b`, server / client / tests projects) exit 0
  and `npm test` **14 suites / 199 tests** pass (2 live-search tests skipped without
  `BUNNY_LIVE=1`) against SDK 0.18.1. **Live:** this machine runs daemon **0.18.1**, and
  the installed HEAD revision of the plugin is `running` on it — `[paseo] Plugin ready`,
  the settings mirror written, and the `agent.open.before` hook fired on five real
  session opens with no hook, boundary or contribution error. **Not verified:** a fresh
  install of the 0.9.9 build in an isolated 0.18.1 daemon, a live `agent.create.before`
  firing after the bump (no agent was created in that window), and the UI surfaces.

## Plugin 0.9.8 — provider verification patch (2026-11-24)

Documentation-only patch (0.9.7 → 0.9.8, third digit +1). No SDK surface, host
contract, settings, argument list or version floor changed, so the Paseo
compatibility verdict of 0.8.7/0.9.7 stands unmodified. It records which search
providers were verified live on 2026-11-24 — DuckDuckGo (HTML), Tavily and DDGS
Python work; DuckDuckJS is blocked upstream from this machine — and the
intermittent *"ddgs library not found"* report from the Python provider. Details:
[`__status.md`](./__status.md), technical notes: [`__doc.md`](./__doc.md) §24.

## Plugin 0.8.7 — the 0.17.x improvements (2026-11-22)

Feature release (0.7.7 → 0.8.7, second digit +1, third preserved). It implements
the five recommendations recorded in §21.5 of [`__doc.md`](./__doc.md); the sixth
(`spawnProcess` probe) stays a Windows-oriented prospect. Full design and evidence:
[§22](./__doc.md).

| Improvement | Contract used | Notes |
| --- | --- | --- |
| Agent instructions | `appendSystemPrompt` in the `agent.open.before` **result** (0.17.0) | One instruction per open, that session only; `{tool}` becomes `web_search` or `bunny_web_search`; empty setting, gated-off agents and `history` opens add nothing; appends to instructions the host already carries |
| `focusHost` links | `navigation.supportsFocusHost` + `focusHost` (0.17.0) | *Recent agents* rows open the agent; inert when the client has no `openAgent` |
| `/bunny-search` | `addSlashCommand` (0.15.0) | Runs the search RPC, inserts into that agent's composer, throws on an empty query or provider error |
| Agent panel | `addAgentPanel` (0.15.0) | Scoped to `params.agentId`; explicit insert into that agent's composer |
| Sidebar status dot | `SidebarRow.trailing` (0.11+) + `statusStream` | Green/red/muted dot on the existing row; no duplicate footer row |

**Floor raised to `>=0.17.0`.** `appendSystemPrompt` is absent from the 0.16.0 and
0.16.2 declarations, and a 0.16.x daemon rejects an `agent.open.before` result that
carries it — since the instruction is on by default, loading there would fail every
session open (the failure class 0.7.6 fixed for `metadata`). The host allows the field
explicitly (`agent.open.before hooks can only change env, tools, mcpServers, and
appendSystemPrompt`, read from the 0.17.1 app bundle) and treats an omitted field as
"unchanged".

**Verified:** `npm run typecheck` exit 0 and `npm test` **14 suites / 199 tests** pass
(1 suite / 2 live tests skipped) against SDK 0.17.1, including the new instruction
renderer/decision suite and six hook-level cases. **Not verified:** no daemon was
running, so the instruction reaching a real agent turn and the new UI surfaces
(panel, slash command, sidebar dot, `focusHost` press) were not exercised in a live
0.17.1 client.

## Plugin 0.7.7 — Paseo 0.17.1 pass (2026-11-22)

Maintenance patch (0.7.6 → 0.7.7): verification, SDK pin and documentation only —
**no source file changed, no new functionality, no deprecation found**. Releases:
0.17.1 (<https://github.com/getpaseo/paseo/releases/tag/v0.17.1>) and 0.17.0
(no published body); evidence in [`__doc.md`](./__doc.md) §21.

- **SDK diff `@getpaseo/plugin@0.16.0 → 0.17.1`: additive only.** New
  `registerWorktreeManager` (+ `server/worktree.*`), `appendSystemPrompt` on the
  `agent.open.before` request, provider `installation` metadata (install/update
  URLs, `inspect`/`checkForUpdates`/`update`), usage `durationSeconds` /
  `observedAt` / `UsageScope.launch`, `ProviderSlashCommand.kind`,
  `navigation.supportsFocusHost` + `focusHost`, and new ACP harness options.
  Nothing was removed; every declaration this plugin compiles against is
  unchanged (`addHook`, `registerSettings`, `handle`, `addScreen`,
  `addSidebarHeaderItem`, `addSettingsScreen`, `addCommandCenterItem`,
  `addComposerItem`, `usePaseo`/`useRpc`/`useSettings`/`useSubscription`/
  `useComposer`, `paseo.agents.ref()` — `refresh`/`reload`/`setMetadata`,
  `SidebarRow`, `Settings*`, `Action`).
- **Deprecated APIs on 0.17.1: none used.** The mark set is identical to
  0.16.0. Not used here: `addSurface`, `addSidebarItem`, `openSurface`,
  `PluginSidebarContribution`, `SettingsGroup`, panel `context`/`agentId` and
  `addWorkspacePanel`, `server.on`, `server.before`, the
  `@getpaseo/plugin/client/react-native` entry, and the deprecated provider
  report fields. Two grep hits are comments explaining the 0.15.0 rename.
  `PluginSurfaceProps` is not deprecated and stays as the settings-screen prop
  type.
- **Floor unchanged (`requirements.paseo >=0.15.0`)** — no adopted API is newer
  than 0.15.0, and a floor records the API promise, not the newest host tested.
  The dev-dependency pin moved to `^0.17.1` so the build type-checks against the
  current SDK declarations; the host still supplies the runtime instance.
- **Verified:** `npm run typecheck` (`tsc -b`, server / client / tests projects)
  exit 0 and `npm test` **13 suites / 183 tests** pass (1 suite / 2 live tests
  skipped without `BUNNY_LIVE=1`) against SDK 0.17.1; local `paseo --version`
  reports 0.17.1. **Not verified live:** no daemon was running on this machine,
  so no plugin `running` / hook firing is claimed for this pass — nothing in the
  0.17.1 diff touches the hooks or the RPC transport (§18.3 live evidence stands).
- **Open improvement proposals** (not implemented, decision pending): agent
  instructions via `appendSystemPrompt`, `focusHost` links from *Recent agents*,
  a `/bunny-search` slash command, a sidebar-footer status row, a per-agent
  results panel. Detail and effort: [`__doc.md`](./__doc.md) §21.5.

## Summary (former root README row)

| [bunny-search](./README.md) | **0.15.0 (2026-11-03)** ⁵, **0.14.0 (2026-10-30)** ² | `@getpaseo/plugin@^0.15.0` (pin `^0.15.0`, `requirements.paseo >=0.15.0`) | **0.15.0: compatible after a mandatory migration — shipped as 0.5.3** (patch bump: a deprecated-API replacement, no new capability, tag `bunny-search@0.5.3`). `server.before("agent.create")` and `server.before("agent.session_open")` are `@deprecated` on 0.15.0 (removal after 2027-04-30) and moved to `server.addHook("agent.create.before")` / `server.addHook("agent.open.before")` — payload, return value and hook bodies unchanged, so only the registration and the names moved; the floor followed the API (`addHook` does not exist on 0.14.0) and the SDK diff left `dist/client/` byte-identical, so nothing client-side could move. **One host-side finding, recorded with a proposed fix:** 0.15.0's #7435 makes the OpenCode provider reuse a running v2 service, and an agent carrying custom MCP servers is then rejected (`Custom OpenCode MCP servers … require an isolated server …`) whenever a local OpenCode service is registered — every agent this plugin injects into, `opencode` provider only; reproduced and controlled in the isolated 0.15.0 daemon, mechanism and fix in [§16.3](./__doc.md#163-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150). Evidence: typecheck + vitest **10 suites / 133 tests** against SDK 0.15.0, no `server.before(` / `server.on(` left in the plugin, `running` in an isolated 0.15.0 daemon with `[paseo] Plugin ready`, the settings mirror written, zero `Unknown lifecycle hook` errors, and both hooks proven to fire on a real agent creation and a real `paseo send` (`[bunny-search] MCP injected: …`). Recommendations recorded by the pass: [§16.4](./__doc.md#164-recommendations-for-improvement-recorded-not-implemented) — item 1 shipped in **0.6.3**, the rest stay open. **0.14.0: compatible, no code change and no deprecated API in it** — it stayed **0.4.2** through the pass, with no bump and no tag, because the pass touched only documentation; the same day's implementation release is **0.5.2**. 0.14.0 adds no new `@deprecated` marks (byte-identical to the previous release) and its `dist/client/` did not move, and `server.before("agent.create")` — the plugin's only hook — is still the supported spelling: `server.addHook` is claimed by the deployed hooks page but exists neither in `@getpaseo/plugin@0.14.0` nor in the installed host. Evidence: typecheck + vitest **9 suites / 95 tests** (2 live-search tests skipped by default) against SDK 0.14.0, both entries built by the real 0.14.0 host compiler with zero deprecated calls, the manifest accepted with its `>=0.11.0` floor (rejected for a 0.10.0 daemon), `running` in an isolated 0.14.0 daemon with `[paseo] Plugin ready` and the settings mirror written. **0.5.2 implements all five recommendations of [§15.2](./__doc.md#152-recommendations-for-improvement-recorded-during-the-pass-implemented-in-052)** — recorded by the pass, built when it was asked for; what was built is in [§15.4](./__doc.md#154-implementation-of-152-2026-10-30-shipped-as-052): MCP injection in `before("agent.session_open")` re-derived on every open (so it reaches agents created before `injectIntoAgents` was switched on and survives the idle-runtime release), collision-safe because the agent's saved `mcpServers` are read from the daemon record and every unreadable state fails safe to *skip*; a native `bunny_web_search` tool via `defineAgentTool` for providers without MCP support; a "repair search tools" Command Center action on `agents.ref(id).reload()`; per-agent gating by label (`labelGateKey`) and provider (`skipProviders`); and MCP `instructions` in `initialize`. Because those APIs are 0.14.0's, the pin became `^0.14.0` and the floor `>=0.11.0` → `>=0.14.0`. Evidence for 0.5.2: typecheck + vitest **10 suites / 133 tests** (2 live-search tests skipped), both entries built by the real 0.14.0 host compiler with `deprecatedHits: []`, manifest rejected for an older daemon and accepted for 0.14.0. Details: [Compatibility](./__doc.md#7-compatibility), [§15](./__doc.md#15-paseo-0140--compatibility-pass-2026-10-30). |

## Plugin 0.7.6 — `agent.open.before` metadata fix (2026-11-16)

Patch release (0.7.5 → 0.7.6): a bug fix, no new functionality, no API or floor
change. Paseo 0.16.0 allows `agent.open.before` to change only `env`, `tools` and
`mcpServers`; 0.7.5 also returned `metadata` there, so every session open — and
with it every prompt — failed with `Plugin bunny-search agent.open.before failed:
agent.open.before hooks can only change env, tools, and mcpServers`. The
provisioning marker is now written through `paseo.agents.ref(id).setMetadata(…)`
(fire-and-forget) instead of the hook result; the type-level permission for
`metadata` in that result is not honoured by the 0.16.0 daemon. Detail and
verification: [§20](./__doc.md).

## Plugin 0.7.5 — 0.16.0 capabilities adopted (2026-11-16)

Feature release (second digit +1, third preserved: 0.6.5 → 0.7.5). It consumes
four capabilities the same SDK already ships — no new pin, no new floor, no API
migration:

| Capability | Used for | Contract |
| --- | --- | --- |
| `defineSubscription` + `addSubscription`/`useSubscription` | live status dot, latency and the *Recent agents* provisioning list | `bunny-search.status-stream` |
| `addComposerItem` + `useComposer()` | *Search* control that searches the draft and inserts results | host `Action` |
| hook `metadata` (`agent.create.before`, `agent.open.before`) | `bunny-search: { mode, reason, at }` per agent; skips the capability probe when the marker says `mcp` | own metadata key only |
| `request.background` | documented background-agent policy plus the `skipBackgroundAgents` switch | setting, default off |

Also new in 0.7.5, independent of the host version: the TTL response cache, the
`cacheTtlSeconds` / `skipBackgroundAgents` settings (`BUNNY_SEARCH_CACHE_TTL_SECONDS`
for the MCP process) and four providers (Tavily, Exa, Kagi, Perplexity).

Host floor: **Paseo 0.15.0 unchanged** — `addSubscription`, `addComposerItem` and
hook `metadata` do not exist on older hosts, and the plugin degrades without them:
the screen keeps its one-shot `connectionStatus` read, and the composer item and
subscription simply never render because registration is a no-op on a host that
does not know the contribution kind. If a daemon older than 0.16.0 is used with a
0.16.0-era client, expect the visible status to refresh only on open.

Evidence: `npm run typecheck` exit 0; `npm test` **12 suites / 179 tests** passing
(2 live tests skipped without `BUNNY_LIVE=1`), including new suites for the keyed
providers, the cache, the provisioning marker/log and the background gate. Not
proven by this build on its own: a live `addSubscription` push and a rendered
composer item inside a real 0.16.0 daemon — see [`__doc.md`](./__doc.md) §19.10.

## Plugin 0.6.5 — Paseo 0.16.0 pass (2026-11-16)

Verified against the **stable Paseo 0.16.0** release
(<https://github.com/getpaseo/paseo/releases/tag/v0.16.0>). Full evidence:
[`__doc.md`](./__doc.md) §18.

**No API migration was needed.** The plugin already sits on the 0.15.0 surface
(`addHook` ×2, `server.handle`, `registerSettings` + `settings.subscribe`,
`defineAgentTool`, `agents.ref().reload()` / `.refresh()`) and none of it moved:

| 0.16.0 change | Impact here |
| --- | --- |
| **Breaking:** `agent.turn.after.timeline` removed (#9573) | none — the plugin registers `agent.create.before` and `agent.open.before`, no turn hook |
| Hook payloads gain `metadata` (`Record<string, JsonValue>`) and `background`; `agent.open.before` may now return a **partial** result (`background` / `metadata` optional) | none — the hooks never read those fields, and the `{ ...request, tools, mcpServers }` return stays assignable to the widened result type (checked by typecheck, not assumed) |
| New `PluginSubscriptionContext` / `server.addSubscription` | not adopted; recorded as improvement §18.4 item 1 |
| Settings `scope` widened to `"host" \| "device"` | additive; the plugin stays `scope: "host"` (its values belong to the daemon host that spawns the MCP server) |
| Client additions (composer controls, `useSubscription`, sidebar views, workspace row badges, `Toggle`/`Select`/`Action`/`Combobox`) | additive, and **no new `@deprecated` mark**; `addScreen`, `addSidebarHeaderItem`, `addSettingsScreen`, `addCommandCenterItem`, `PluginScreenProps`, `useRpc`, `useSettings`, `useTabState`, `SidebarRow` are unchanged |

**The OpenCode shared-service guard is still required.** The plugin's 0.6.3 /
0.6.4 mitigation exists because #7435 refuses any agent whose config carries
custom MCP servers on a shared OpenCode v2 service. That rule is **unchanged in
the 0.16.0 host**: the shipped `configuration.js` still contains
`requiresDedicatedV2Server(config, launch)` returning `true` for a non-empty
`config.mcpServers` and for any launch env key outside `V2_SESSION_ENV_KEYS`,
and the service lease still throws
`Custom OpenCode MCP servers or process environment require an isolated server
and cannot be used with a shared OpenCode service`. So the degradation must
stay exactly as it is.

**One 0.16.0 fix works in the plugin's favour:** *“Fixed OpenCode v2 failing to
discover plugin tools available only to its session”* (#9426) — the fallback
that the guard leaves in place is the session-scoped `bunny_web_search` agent
tool, which is precisely that kind of tool. On 0.16.0 the tool-only path is
therefore more reliable than it was on 0.15.0.

`requirements.paseo` stays `>=0.15.0` (the plugin adopts no 0.16.0 API); the
development pin and lockfile moved to `@getpaseo/plugin@^0.16.0`, which is what
the patch release `0.6.5` records — no behaviour changed, so no feature bump.

**Verification.**

| Check | Result |
| --- | --- |
| `npm run typecheck` (`tsc -b`, three projects) against `@getpaseo/plugin@0.16.0` | **exit 0** |
| `npm test` (`pretest` rebuilds `dist/mcp-server.js`) | **11 suites / 156 tests pass**, 1 suite / 2 tests skipped (the live-search suite without `BUNNY_LIVE=1`) |
| Live daemon | **0.16.0**, isolated scratch home on its own loopback port with `pluginsEnabled: true`, production home untouched: plugin `running`, `[paseo] Plugin ready`, settings mirror written, four RPC methods plus the three settings methods registered, no `Unknown lifecycle hook`, boundary or contribution errors |
| Host rule re-read, not assumed | `requiresDedicatedV2Server` and the refusal message read out of the installed 0.16.0 `app.asar` |

**Not verified in this pass:** the two hooks were not fired on a live agent in
the isolated daemon (no agent was created there); their decision matrix is
covered by `tests/agent-hooks.test.ts` (43 tests), and the hook registration on
0.16.0 was confirmed by the plugin reaching `running` with no hook errors.

## Details moved from this plugin's README.md

## Paseo 0.15.0 compatibility

Verified against the **stable Paseo 0.15.0** release (2026-11-03).
Full evidence: [__doc.md](./__doc.md) §16. **Compatible after a mandatory
migration — shipped as `0.5.3`**, with `requirements.paseo` `>=0.14.0` →
`>=0.15.0` and the SDK pin `^0.14.0` → `^0.15.0`.

**Deprecated in 0.15.0 and used here — both migrated:**

| Deprecated (`@deprecated`, removal after **2027-04-30**) | Migration in 0.5.3 |
| ---------- | ------------------ |
| `server.before(...)` | `server.addHook(...)`, with the renamed hook: `agent.create` → **`agent.create.before`**, `agent.session_open` → **`agent.open.before`**. Payload (`{ request }`) and return (the request or `void`) are unchanged, so the hook bodies did not move — only the registration and the names did. |
| `server.on(...)` | not used by this plugin (it registers no event hooks), listed because it carries the same deprecation mark. |

The legacy spellings still work on 0.15.0 — the SDK maps them through
`legacyRequests` / `legacyEvents` — so this is a deprecation-driven
migration, not a breakage. `addHook` exists on the shipped host: the
installed `app.asar` builds the plugin `server` object with
`createLifecycleRegistration(...)` from `@getpaseo/plugin/internal/lifecycle`.
Because `addHook` does not exist on a 0.14.0 host, the manifest floor had to
move with it.

**Nothing else changed for this plugin.** The 0.14.0 → 0.15.0 SDK diff is
server-only (`dist/server/lifecycle.*`, `dist/server/index.d.ts`,
`package.json`); **`dist/client/` is byte-identical**, so the screen, sidebar,
settings-screen and Command Center registrations and the `client/ui` imports
are untouched by construction. New 0.15.0 hooks (`worktree.create.before` /
`worktree.create.after`) have no search-shaped purpose here.

**One host-side finding, recorded with a recommended fix (implemented in 0.6.3):** on 0.15.0 the
host reuses a running OpenCode v2 service (#7435), and an agent that carries
custom MCP servers is then **rejected** with `Custom OpenCode MCP servers or
process environment require an isolated server …` — which hits every agent
this plugin injects into, for the `opencode` provider only, whenever a local
OpenCode service is registered (`~/.local/state/opencode/service.json`).
Reproduced and controlled (plugin on / plugin off / discovery removed) in the
isolated 0.15.0 daemon; the mechanism, the exact scope and the proposed fix
are in [__doc.md](./__doc.md) §16.3, the fix itself as recommendation
§16.4 item 1. **Implemented in 0.6.3** ([§17](./__doc.md#17-shared-opencode-service--graceful-degradation-063)):
the plugin detects the shared service itself and withholds the MCP server on
the `opencode` provider, so the agent opens normally with the native
`bunny_web_search` tool. Since **0.6.4** the detection also reads
`agents.providers.opencode.env` from `$PASEO_HOME/config.json` and overlays it
on `process.env` exactly as the host does, so a URL or `XDG_STATE_HOME` set in
Paseo's provider settings is honoured. Adding `opencode` to `skipProviders` is no longer
needed for this failure — and it also removes the native tool.

**Recommendations for improvement — recorded, not implemented in the pass:**
[__doc.md](./__doc.md) §16.4. Item 1 (skip MCP for `opencode` while a shared
OpenCode service is discoverable, falling back to the native
`bunny_web_search` tool) shipped in 0.6.3; still open are deep-link quick
search through `PluginScreenProps.params` with an `addSidebarFooterItem` status
row, registry metadata (`name` / `icon` / `media` + `OVERVIEW.md`), response
caching and per-project presets, and more providers behind the same adapter.

**Verification:** typecheck clean (three-project `tsc -b`) and vitest
**10 suites / 133 tests** green against `@getpaseo/plugin@^0.15.0` (2
live-search tests skipped without `BUNNY_LIVE=1`), no `server.before(` /
`server.on(` call left in the plugin, and **live on the real 0.15.0 daemon**:
installed from the working tree into an isolated scratch home, `running` with
`[paseo] Plugin ready`, the settings mirror written, zero `Unknown lifecycle
hook` errors — and both hooks proven to fire on a real agent creation and a
real `paseo send` (`[bunny-search] MCP injected: …`).

## Paseo 0.14.0 compatibility

Verified against the **stable Paseo 0.14.0** release (2026-10-30).
Full evidence: [__doc.md](./__doc.md) §15. **No code change was needed and no
deprecated API exists in this plugin** — it stays `0.4.2` (no bump, no tag:
this pass changed no code) and `requirements.paseo` stays `>=0.11.0`.

**Nothing deprecated reaches it.** The `@deprecated` set in
`@getpaseo/plugin@0.14.0` is byte-identical to the release before it, and `dist/client/` did not
change at all across that step, so `addScreen` /
`addSidebarHeaderItem` / `addSettingsScreen` / `addCommandCenterItem` and the
`client/ui` imports are exactly what they were. `server.before("agent.create")`
— the plugin's only hook — is still the supported spelling in 0.14.0.

**One documentation discrepancy, recorded:** the deployed hooks page says
`server.addHook("agent.open.before")` "is available from Paseo 0.14", but
neither `@getpaseo/plugin@0.14.0` nor the installed 0.14.0 host contains
`addHook` anywhere. Keep `server.before(...)` / `server.on(...)` until the SDK
ships it — see the root
[README](../README.md#paseo-0140--new-and-deprecated-sdk-surface-2026-10-29).

**Recommendations for improvement — implemented in 0.5.2:** the original
recommendations stay in [__doc.md](./__doc.md) §15.2, what was built is in
§15.4. The search server is now also contributed in
`before("agent.session_open")`, so injection reaches agents created before
`injectIntoAgents` was switched on and survives 0.14.0's new idle-runtime
release — collision-safe, because the agent's saved `mcpServers` are read from
the daemon's own record and every unreadable state fails safe to *skip*; a
native `bunny_web_search` tool rides along through `defineAgentTool` (the
fallback for providers without MCP support); a **"repair search tools"**
Command Center action runs the new `agents.ref(id).reload()`; injection can be
gated per agent by a **label** (`labelGateKey`) or excluded per **provider**
(`skipProviders`); and the MCP `initialize` response now carries
`instructions` telling agents when to search and to open the returned URLs.

**Verification:** typecheck clean and vitest **10 suites / 133 tests** green
(2 live-search tests skipped without `BUNNY_LIVE=1`) against
`@getpaseo/plugin@0.14.0`, now pinned `^0.14.0` in `package.json` and
`package-lock.json` because the code needs those APIs. Both entries build with
the **real 0.14.0 host compiler** (`compileDirectoryPlugin` extracted from the
installed `app.asar`) with no boundary errors and **zero deprecated calls**,
and the manifest passes the real 0.14.0 parser with its `>=0.14.0` floor
(an older daemon is rejected, 0.14.0 is accepted). The live evidence
belongs to the 0.4.2 compatibility pass: `running` in an **isolated 0.14.0
daemon** (scratch home, production config untouched) installed from the
working tree — `[paseo] Plugin ready`, six RPC methods registered and
`[bunny-search] settings mirrored: …` in the plugin log, with no plugin or
contribution errors in the daemon log. 0.5.2 was not re-run live; it is
covered by the unit/e2e suites and the host compiler above.

## Paseo 0.12.0 spec conformance

Verified against the **stable Paseo 0.12.0** release (2026-10-21).
Full evidence: [__doc.md](./__doc.md) §13.

**What the new version changed for this plugin:**

- The SDK diff `@getpaseo/plugin@0.10.1 → 0.12.0` is **additive only** for
every API this plugin uses — nothing removed, nothing changed in meaning.
The `0.11.0 → 0.12.0` client declarations are byte-identical: the
screen/sidebar API landed in 0.11.0, so `requirements.paseo` is
`>=0.11.0`, not `>=0.12.0`.
- The 0.10-era client registrations this plugin used are now marked
`@deprecated` in the SDK (`addSurface`, `addSidebarItem`, `openSurface`).
They still work — the 0.12.0 host ships them as shims over
`addScreen`/`addSidebarHeaderItem`/`openScreen` — so this was a migration
for correctness, not a breakage fix.
- 0.12.0's `#7023` lets a plugin import Paseo *protocol types* without a
plugin-local install. This plugin deliberately does not import
`@getpaseo/protocol`, so it is unaffected either way. 0.12.0's `#6306`
fixes the 60-second `paseo plugin reload` timeout.

**Migrated in 0.4.2:**

| Before | After |
| ------ | ----- |
| `client.addSurface(id, Component)` | `client.addScreen({ id, title, Component })` |
| `client.addSidebarItem({ id, title, icon, surface })` | `client.addSidebarHeaderItem({ id, title, Component })` rendering `<SidebarRow icon="Globe" />` |
| `onSelect({ openSurface })` | `onSelect({ openScreen })` → `openScreen({ screenId })` |
| screen component took `PluginSurfaceProps` | takes `PluginScreenProps` (adds `params`, enabling future deep links) |
| `requirements.paseo: ">=0.10.0"` | `">=0.11.0"` — the API floor actually used |
| `@getpaseo/plugin@0.10.1` | `@getpaseo/plugin@0.12.0` (typecheck/tests target) |

**One real spec violation found and fixed:** 0.12.0's client audit says a
cross-platform module touching a DOM global outside `client/web.ts` is a
bug. `client/use-host-typography.ts` read `globalThis.localStorage`
directly. It now calls `readHostTypography()` from the new `client/web.ts`,
which is gated on `Platform.OS === "web"` and returns `null` on native so
callers fall back to defaults. The audit is clean after the change.

**Verification:** typecheck clean against SDK 0.12.0, vitest **9 suites /
95 tests** pass, the MCP bundle rebuilds, no deprecated registrations
remain in `client/`, and every contribution ID conforms to the
lowercase/hyphen rule. Live-verified on a real 0.12.0 daemon in an
isolated home: installs as `running`, logs `Plugin ready`, reloads
cleanly (`paseo plugin reload`, the fixed #6306 flow), and the real
0.12.0 host compiler builds the client entry with zero legacy API
calls in the compiled bundle.

Still open, all optional and none of them conformance blockers:

1. **Host-managed processes** — `spawnProcess` / `terminateProcess` in
   `server/probe.ts`, for correct Windows `.cmd` launching and descendant
   cleanup (§10.2 item 1).
2. **Deep-link quick search** — pass `?q=` through
   `PluginScreenProps.params`, and move the connection status into an
   `addSidebarFooterItem` row with `SidebarRow` / `SidebarSeparator`. New
   capability, so it would be a second-digit bump.
3. **Registry readiness** — `name` / `icon` / `media` in
   `paseo-plugin.json` plus an `OVERVIEW.md`, required only for a plugin
   registry listing, not for installation (§10.2 item 3).
4. **Usage source** — deferred: no in-scope backend exposes quota data and
   the account-based `registerUsageSource()` model fits poorly (see
   [__doc.md](./__doc.md) §10.2 item 4). 0.12.0 does not change this.

Technical details, design decisions, alternatives considered, limitations and the roadmap: see [__doc.md](./__doc.md).


## Former root README footnotes

² The 2026-10-30 continuation of the same 0.14.0 pass, scoped to the two plugins footnote ¹ left out — **bunny-search and session-manager** (release notes as in ¹). Same method: `@getpaseo/plugin@0.14.0` unpacked from npm, installed into bunny-search with `npm install --no-save --package-lock=false` so its `package.json` / `package-lock.json` keep the `0.12.0` pin on purpose, and into session-manager with a real pin bump to `^0.14.0` (its migration needs `client/ui`'s `ScrollView` / `useToast`, which 0.12.0's typings do not have). Evidence: typecheck + vitest green against the 0.14.0 SDK — bunny-search **9 suites / 95 tests** (2 live tests skipped by default), session-manager **8 suites / 70 tests**; both entries of both plugins built by the **real 0.14.0 host compiler** (`compileDirectoryPlugin` and `readPluginManifest` extracted from the installed `app.asar`) with no boundary errors, **0 warnings** and zero deprecated calls; the floors enforced by that same host code (bunny-search accepted at 0.11.0 / 0.14.0 and rejected at 0.10.0, session-manager accepted at 0.14.0 and rejected at 0.12.0); and both installed **from the working tree into an isolated 0.14.0 daemon** — a scratch home on its own loopback port with `pluginsEnabled: true`, production home untouched — where each is `running` with `[paseo] Plugin ready`, its RPC methods registered and no plugin or contribution errors in the daemon log (bunny-search also wrote its settings mirror). One negative control: a copy of session-manager with the old `client/react-native` import restored compiles to a bundle that *does* contain the deprecated specifier, so the clean scans are meaningful. bunny-search needed no code change (stays 0.4.2, no tag); session-manager migrated the two deprecations it had carried ⇒ **0.2.3** with its annotated tag. command-center and luck-planner were not part of this pass; command-center was picked up on 2026-11-01 (footnote ³), and luck-planner keeps its earlier verdict.

⁵ The 2026-11-03 pass against the stable **0.15.0** release (2026-11-03) — release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.15.0>. Scope: **bunny-search and session-manager**, the two plugins the first task named, then **remote-control**, and then **luck-planner** (its own pass, the fourth request of the day, which also re-diffed the SDK and re-ran the live daemon checks for itself). Method: the `@getpaseo/plugin@0.14.0` and `@getpaseo/plugin@0.15.0` tarballs unpacked from npm and diffed — four changed paths only (`dist/server/index.d.ts`, `dist/server/lifecycle.d.ts`, `dist/server/lifecycle.js`, `package.json`), **`dist/client/` byte-identical** — then a real pin bump to `^0.15.0`, because the migration needs `addHook`, which 0.14.0's typings do not have. Evidence: typecheck + vitest green against `@getpaseo/plugin@0.15.0` — bunny-search **10 suites / 133 tests** (2 live-search tests skipped by default), session-manager **9 suites / 74 tests**; no `server.before(` / `server.on(` call left in either plugin; both installed **from the working tree into an isolated 0.15.0 daemon** — a scratch home under `.tmp/` on its own loopback port with `pluginsEnabled: true`, production home untouched — where each is `running` with `[paseo] Plugin ready`, **zero** `Unknown lifecycle hook` errors in the daemon log, and the migrated hooks proven to *fire*: `agent.create.before` logged `[bunny-search] MCP injected: …` on a real agent creation, `agent.open.before` logged the session-open decision on a real `paseo send`, and `agent.close.after` logged `[session-manager] agent closed (<id>): listing cache invalidated` on a real agent stop and delete. The same daemon was also used for the OpenCode finding below (plugin on / plugin off / discovery removed). One host-side problem was found and recorded by the pass (fixed later in **0.6.3**): **#7435 makes the OpenCode provider reuse a running v2 service, and an agent carrying custom MCP servers is then rejected outright** (`Custom OpenCode MCP servers or process environment require an isolated server …`) whenever a local OpenCode service is registered — which is every agent bunny-search injects into, for the `opencode` provider only; details and the proposed plugin-side fix in [bunny-search §16.3](./__doc.md#163-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150). **remote-control** joined the pass later the same day (this repository's third request), checked against the **SDK version the plugin pins for development**, which trails the runtime, so its diff spans two minor versions: `@getpaseo/plugin`'s `dist/client/` is byte-identical across them and `@getpaseo/client`'s `terminals/` declarations did not move, and it uses **no deprecated API at all** — no lifecycle hooks (`server.before` / `server.on` are simply absent; only `server.handle(...)` ×7), no deprecated client registration or option, and the one breaking type change in its range (`TerminalStreamEvent`'s `snapshot`/`restore` → `replay`) does not reach it because it never subscribes to terminal output. Evidence: typecheck (both projects) + vitest **14 suites / 137 tests** against `@getpaseo/plugin@0.15.0` installed with `--no-save --package-lock=false` (pin and floor stay put — no 0.15.0 API is needed), zero deprecated markers in both compiled bundles with a negative control, and `running` in the same isolated 0.15.0 daemon with all seven RPC methods and an end-to-end console check (`/` 200 HTML, `/health` reporting 0.24.11, `/api/*` 200 with the token and 401 without it). It therefore stays **0.24.11**, no bump and no tag — that pass is documentation only. **luck-planner** was the fourth plugin of the day: the same two tarballs diffed again (same four changed paths, `dist/client/` byte-identical), a real pin bump to `^0.15.0` because its two hooks need `addHook`, and the same isolated 0.15.0 daemon **installed from the working tree** — `running`, `[paseo] Plugin ready`, 15 plugin RPCs + 3 settings methods, **zero** `Unknown lifecycle hook` errors, and both migrated hooks proven to fire on a real agent creation (`[luck-planner] MCP injected: …` from `agent.create.before`, `[luck-planner] session_open … agent.create.before …` from `agent.open.before`); the published MCP entry answered `initialize` (0.39.8) / `tools/list` (**14 tools**) and the dashboard answered `/health` and `/api/tree` (`200` with the token, **`401`** without). Evidence: typecheck (both configurations) + vitest **41 suites / 687 tests**, no `server.before(` / `server.on(` left in the plugin ⇒ **0.39.8**, tag `luck-planner@0.39.8`. That daemon also reproduced the OpenCode shared-service finding for this plugin (injection on: creation fails; `XDG_STATE_HOME` pointed at an empty directory: creation succeeds **with** the injection applied) — analysis and the D4 config-file workaround in [luck-planner §10.10.4](../_archive/luck-planner/__doc.md#10104-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150). Its five recommendations shipped the same day as **0.40.8**, and implementing them produced two facts the pass could not have known: the host rejects a shared-service agent for a custom **environment** as well as for custom MCP servers (measured three ways on the same daemon: plugin disabled → created; guard on but env stamped → refused; guard on and no env → created), and with the create hook gated the `reason=create` open must attach the native tool or a fresh agent has no way to write. Evidence: vitest **43 suites / 722 tests**; the guard, both seeding hooks (`workspace.create.after`, `worktree.create.after`) and the rebuilt MCP entry (0.40.8, 14 tools) observed live on the same isolated daemon — [luck-planner §10.11](../_archive/luck-planner/__doc.md#1011-version-0408--implementing-10105-2026-11-03). **Recommendations recorded, not implemented:** [bunny-search §16.4](./__doc.md#164-recommendations-for-improvement-recorded-not-implemented), [session-manager §19.3](../session-manager/__doc.md#193-recommendations-for-improvement) and [luck-planner §10.10.5](../_archive/luck-planner/__doc.md#10105-recommendations-for-improvement-recorded-not-implemented).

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
Reproduced and controlled on this machine; details in
[bunny-search §16.3](./__doc.md#163-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150),
and the fix **implemented in bunny-search 0.6.3** in
[bunny-search §17](./__doc.md#17-shared-opencode-service--graceful-degradation-063).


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
[bunny-search §16](./__doc.md#16-paseo-0150--compatibility-pass-2026-11-03),
[session-manager §19](../session-manager/__doc.md#19-paseo-0150--compatibility-pass-2026-11-03).
Recommendations for improvement were recorded, not implemented — see
[bunny-search §16.4](./__doc.md#164-recommendations-for-improvement-recorded-not-implemented)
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
[§12.3](../command-center/__doc.md#123-recommendations-for-improvement-recorded-not-implemented)
and implemented the same day as **command-center 0.6.0** (§13: the agent
tool, session-open MCP re-derivation, the reload action, turn-aware
dispatch and deep links; floor `>=0.14.0`). **luck-planner** is now the
only plugin not re-checked since its own pass.

