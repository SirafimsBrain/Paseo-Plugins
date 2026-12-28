# Compatibility — remote-control

Current: plugin **1.8.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`
(which also pulls `@getpaseo/client`, `@getpaseo/protocol` and `@getpaseo/relay` at 0.23.0).
Verified against **Paseo 0.23.0 (2026-12-28)** — **compatible**, no deprecated API in use.

## Plugin 1.8.0 — Paseo 0.23.0 API adoption (2026-12-28)

Minor release (1.7.1 → 1.8.0):

- **Caller-scoped `context.paseo` fix:** the server no longer stores `context.paseo` in a module variable for later console/terminal work. `TerminalService` and background terminals use `server.paseo` (the plugin service-account client); RPC handlers use `context.paseo` only while they run (`connectionLaunch` uses it for the workspace stamp).
- **RPC permissions:** `consoleUrl`, `state`, `connectionsList`, `workspaceActivity`, `exportStatus` and the `activityStream` subscription declare `permissions: "daemon.read"`. Vault setup/unlock/lock, connection launch and the secret export bundle keep the default `daemon.manage`.
- **`server.dataDir`:** the server entry calls `configureDataDir(server.dataDir)` and moves `remote-control.db` (+ WAL/SHM), `ghostty-settings.json`, `exports/` and the legacy `$PASEO_HOME/pass-store` into `$PASEO_HOME/plugin-data/remote-control` once. The default pass store and export folder now live under the plugin data directory; without `server.dataDir` the legacy locations remain.
- **Theme:** selected-chip text uses `theme.colors.accentForeground` instead of `#ffffff`.
- **Floor:** `requirements.paseo` `>=0.22.2` → `>=0.23.0`.
- Verified: `npm run typecheck` exit 0; `npm test` — **24 files / 253 tests** pass against SDK 0.23.0; `dist/console` rebuilt. Not verified live.

## Plugin 1.7.1 — Paseo 0.23.0 pass (2026-12-28)

Patch release (1.7.0 → 1.7.1): SDK pin, lockfile and documentation; no source file changed. Release checked: [0.23.0](https://github.com/getpaseo/paseo/releases/tag/v0.23.0).

- **SDK `@getpaseo/plugin` `0.22.4 → 0.23.0` is additive for every surface this plugin uses.** The `@deprecated` set is unchanged and none of it is referenced here.
- **RPC permissions:** 0.23.0 requires `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts and makes the handler's `paseo` caller-scoped. The Remote Control RPCs and `activityStream` subscription declare no `permissions`, so the default applies and the owner keeps access. The loopback console is a separate HTTP server with its own token and is unaffected.
- **New in 0.23.0, not adopted:** `addCodeBlockRenderer`, `addMarkdownMatcher`, `PluginSurfaceProps` on button/popover/sidebar/chat-footer props, `theme.appearance`, `Markdown.workspace`, agent `lastUsage`/`sessionMetrics`/`pendingPermissions`, `PluginServerContext.host`/`dataDir`/`paseo`, access authenticators and `access.*` hooks, `agent.message.before`, provider `signInCommand`/`steerPendingPrompt`. The breaking host changes (OpenAI speech models, `@xterm/headless` fallback) do not reach this plugin.
- **Suggestions recorded, not implemented:** declare `daemon.read` on read-only RPCs (`state`, `connectionsList`, `exportStatus`) so a protected host can serve them to an account that may read but not manage the daemon; use `server.dataDir` for plugin state instead of a path under `$PASEO_HOME`; `theme.appearance` can replace remaining colour-mode assumptions in the panels.
- Verified: `npm run typecheck` exit 0; `npm test` — **24 files / 253 tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.

## Plugin 1.7.0 — Paseo 0.22.2–0.22.4 feature release (2026-12-25)

Minor release (1.6.3 → 1.7.0): adopts `workspace.archive.before` and raises the Paseo floor.

- **`workspace.archive.before`** — `archiveWarningsForWorkspace` (`server/sessions.ts`) returns a warning for running RDP/VNC sessions and live SSH terminals.
- **Blocked:** `terminateProcessWith` is declared in SDK 0.22.4 (`dist/server/process.d.ts`) but not exported from `@getpaseo/plugin/server`; the console keeps the POSIX group signal plus `terminateProcess`.
- **0.22.3 and 0.22.4** add no plugin API change; all new surface comes from 0.22.2.
- Verified: `npm run typecheck` exit 0; `npm test` — **24 files / 253 tests** against SDK 0.22.4. Not verified live: no 0.22.4 window was opened.

## Plugin 1.6.3 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (1.6.2 → 1.6.3): SDK pin, documentation and three hardening fixes in the console HTTP
server. No RPC, route, setting, store or vault shape changed. Releases checked:
[0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **Malformed request line crash.** `handleRequest` called `new URL(req.url, "http://localhost")`
  without a guard; an absolute-form request line that `new URL` rejects
  (for example `GET http://[ HTTP/1.1`) threw out of the server callback and could stop the
  daemon. It now answers `400 bad request`.
- **Malformed percent-encoding crash.** Seven `/api/...` routes called `decodeURIComponent` on a
  path capture without a guard (`/api/sessions/%E0%A4%A/kill` and the matching group, connection,
  terminal and key routes). A `try`-guarded `decodePathSegment` now answers `400 malformed path`.
- **Unbounded JSON body.** `readJsonBody` accumulated chunks with no limit; it now caps the body
  at **4 MiB** and answers `413 request body too large` through `sendRouteError`.
- **SDK `@getpaseo/plugin` `0.21.2 → 0.22.2`**: opt-in additions only
  (`addSidebarFooterIcon`/`SidebarFooterIcon`, the `workspace.archive.before` check hook,
  `PluginUsageSource.locatorEnvKeys`, ACP session-tree options); the workspace project fields
  became nullable and this plugin already renders them with `?? "(none)"`; the `@deprecated`
  set stays at twenty-three marks, none used. The 0.22.0 MCP `notifyOnFinish` removal does not
  reach this plugin.
- Evidence: `npm run typecheck` exit 0 (plugin and console projects); `npm test` — **24 files /
  252 tests** pass. Not verified live: no 0.22.x window was opened.

## Plugin 1.6.2 — console security headers (2026-12-13)

Patch release (1.6.1 → 1.6.2): two hardening changes in the console HTTP server. No RPC, route,
setting, store or vault change; no SDK change.

- **Content-Security-Policy on every response.** The console loads one external module script and
  keeps its styles in one inline block, so the policy allows `script-src 'self'` and
  `style-src 'self' 'unsafe-inline'`, with `connect-src 'self'`, `object-src 'none'`,
  `base-uri 'none'`, `form-action 'self'` and `frame-ancestors 'none'`. `X-Content-Type-Options:
  nosniff` and `Referrer-Policy: no-referrer` go with it. This is the second layer under the
  `escapeHtml` fix: a missed interpolation can no longer run an inline script.
- **`GET /health` no longer names the version.** The route stays public so a launcher can wait for
  the port, but an unauthenticated caller no longer learns the build.
- Verified: typecheck exit 0 (plugin and `console/`), `npm test` **24 files / 249 tests** pass (the
  two new tests pin the absent version and the headers on a page and an API reply). **Not verified
  live:** this machine runs daemon 0.20.3 and no browser opened the console for this pass.

## Plugin 1.6.1 — Paseo 0.21.2 pass (2026-12-13)

Patch release (1.6.0 → 1.6.1): one subscription handler fixed, one console XSS fixed, the SDK pin
and documentation. No RPC name, console route, SSE event, setting key or vault format changed.
Release checked: [0.21.2](https://github.com/getpaseo/paseo/releases/tag/v0.21.2).

### Defect 1: the activity stream would close on subscribe

Since 0.21 an `async` subscription handler that resolves to `undefined` closes the subscription,
and a returned `PluginCleanup` function runs on abort. The 0.21.1 pass fixed that shape in
`bunny-search` and `obsidian-bridge` but missed this plugin: `activityStream` awaited its first
`context.push`, so the panel, screen and workspace badge would stop receiving live updates after
the first snapshot. It is now synchronous, pushes the first snapshot without awaiting, keeps the
abort listener for older hosts, and returns its stop function. The floor stays `>=0.21.1`.

### Defect 2: stored XSS in the console

`sessionRow` and `connectionRow` built table rows with `innerHTML` templates that interpolated
`name`, `host`, `username`, `target`, `protocol`, `id` and state labels without escaping. A
connection can arrive through an imported JSON file, so a crafted name could inject markup into the
console page — stored XSS in the origin that holds the `rc_session` cookie and therefore the console
API. A local `escapeHtml` helper now escapes every interpolated field.

### The 0.21.2 SDK diff

`dist/*.d.ts` is byte-identical to 0.21.1 and the `@deprecated` set stays at twenty-three marks,
none referenced here. The exact zod peer moves `4.4.3 → 4.6.7`, so the dev pin follows. The release's
other plugin notes do not apply.

Verified: typecheck exit 0 (`tsc --noEmit` plus the console config) and `npm test` passes against
SDK 0.21.2. **Not verified live:** this machine runs daemon 0.20.3, and the console XSS fix was not
exercised in a browser.

## Plugin 1.6.0 — the accepted 0.21.1 proposals (2026-12-11)

Minor release (1.5.1 → 1.6.0): one new console action and one internal fix. No RPC name, HTTP
route, SSE event, setting key or vault format changed.

| Item | What changed |
| --- | --- |
| `client.sidebarView` (`PluginSidebarViewController`) | **adopted**: the console screen's **Show the default sidebar** button calls `client.sidebarView.selectDefault()`, so a device showing the Remote Control view returns to the stock tree without a walk to Settings → Sidebar. The binding is guarded for a host without the controller |
| `requirements.paseo` | `>=0.19.0` → `>=0.21.1` for `client.sidebarView` |
| Notification bookkeeping | `notifiedExits` drops the ids that left the registry on every `onChange`, so a long-running daemon no longer keeps one string per finished window |
| `PluginTheme.fontSize` | not adopted — this plugin has no host-fonts module and renders fixed sizes |

Evidence: `npm run typecheck` exit 0 (plugin and `console/` project) against SDK 0.21.1;
`npm test` — **24 files / 247 tests**. Not verified live: no 0.21.1 window, no real RDP/VNC viewer,
so the button was reviewed against the controller type, not pressed in a running sidebar.

## Plugin 1.5.1 — Paseo 0.21.1 pass and a flaky vault test (2026-12-11)

Patch release (1.5.0 → 1.5.1): pin, documentation and one test fix. No RPC name, HTTP route,
SSE event, setting key, vault format or source file changed.

| `@getpaseo/plugin` 0.20.0 → 0.21.1 | Reach here |
| --- | --- |
| `client.sidebarView` (`PluginSidebarViewController`) | adopted in 1.6.0: the console's **Show the default sidebar** button calls `selectDefault()` |
| `client.addChatFooterItem`, `client/ui` `ProjectIcon`, `PluginTheme.fontSize` | not adopted |
| `WorkspaceIndicator` gains `waiting` | not reached: the workspace badge counts this plugin's own sessions |
| `PluginNotificationSendResult` gains `{ status: "suppressed", reason: "focused" }` | harmless: `notify()` is fire-and-forget and ignores the result. A send while the user already watches that agent now reports `suppressed` and keeps the deduplication key free |
| `server.notifications` key comparison (per agent when `open` targets one, otherwise per plugin) | unchanged for this plugin: both keys (`remote-control.vault-locked`, `remote-control.session-exit.<id>`) open the plugin screen, so they share the plugin-wide scope |
| `AgentToolContext.notifications`, `PluginSessionOpenRequest.capabilities` | not reached: the plugin registers no agent tool and no lifecycle hook |
| Deprecations | same set as 0.20.0; none in use |

**The test fix.** `tests/vault.test.ts` proved the auto-lock with a 50 ms window, then ran three
gpg-backed operations inside it. On a busy machine one gpg call exceeds 50 ms, so the vault
locked in the middle of the test and it failed at random — observed once in the full-suite run of
this pass, then green when run alone. The window is now 2000 ms (still far below the 30 s suite
timeout), the test asserts `unlocked` right after the last operation and `locked` after the window,
so it measures the idle timer instead of gpg latency.

Evidence: `npm run typecheck` exit 0 (plugin and `console/` project) against SDK 0.21.1;
`npm test` — **24 files / 247 tests**. Not verified live: no 0.21.1 window, no real RDP/VNC viewer
and no SSH host were used in this pass.

## Plugin 1.5.0 — the recorded improvements (2026-12-07)

Minor release (1.4.5 → 1.5.0, second digit +1: new functionality). No RPC name, console route,
store shape or tunnel provider id changed.

| Adopted | Where |
| --- | --- |
| `terminateProcess` (`@getpaseo/plugin/server`) | the Windows kill path in `server/sessions.ts`; POSIX keeps the process-group signal |
| `params` + `identity` + `tab.setTitle` | the connection panel, keyed by `connection` |
| `minWidth` | `360` on the panel, `340` on the agent panel |
| `PluginWorkspacePanelProps.openScreen` | the **Console screen** button |
| `addAction` ×2 + `addKeybinding` | `open-console` (`Mod+Shift+M`) and `lock-vault` |

**`terminateProcessWith` is not usable from a plugin.** The 0.20.0 declarations describe it in
`server/process.d.ts`, but `@getpaseo/plugin/server` exports only `terminateProcess`; the widening
variant is package-internal. The exported helper is what the Windows branch uses.

## Plugin 1.4.5 — Paseo 0.20.0 pass (2026-12-07)

Patch release: pin to `^0.20.0` and this note. `requirements.paseo` stays `>=0.16.0`, the console's
HTTP/SSE protocol, RPC names, `hosts.json`-adjacent stores and the tunnel provider id are unchanged.

| 0.20.0 change | Reach here |
| --- | --- |
| `@deprecated` set | **unchanged** from 0.19.2; the plugin's registrations (`addWorkspacePanel` ×2, `addAgentPanel`, `addSidebarHeaderItem`, `addSidebarView`, `addWorkspaceRowBadgeItem`, `addComposerItem`, `addNewWorkspaceItem`, `addScreen`, `addCommandCenterItem` ×3, `addSlashCommand`, `server.handle`, `addHook`) are all current API |
| panel `params` / `identity` / `tab.setTitle` / `minWidth` | unused; recorded as the way to open one connection's sessions in its own named tab, and to size the Explorer panel |
| actions / keybindings | unused; the console entries are Command Center items today |
| composer pill items | unused; `addComposerItem` ("Connect to host") is current API |
| `<AgentChat>` / `<HtmlFrame>` | not adopted — the console is a separate window with its own HTTP server, not an embedded page |
| Command Center sub-lists | host-side navigation; the plugin's global items are unchanged |
| `openExternalUrl` unified policy | the only URL the plugin opens is the console's loopback `http://127.0.0.1:<port>` (sidebar view, panel, screen, settings); `http(s)` is allowed, so nothing is blocked — a future `file:`-based "open the .rdp" action could not use this helper |
| `terminateProcessWith` (new in `server/process.d.ts`) | **recorded, not adopted.** `ExternalSessionRegistry.signal` sends the signal to the detached process group and falls back to the pid — right on Linux, but it is `SIGTERM` only and never escalates. The host helper adds bounded wait and `SIGKILL` escalation, and handles Windows. Adopting it would change the kill path a patch release is not meant to touch |
| Claude Code ≥ 2.1.326 for MCP servers | not reached: this plugin injects no MCP servers |

Reverse review: the paths 0.20.0 could disturb were re-read — `openExternalUrl` call sites (all
loopback console URLs), the panel/screen `workspaceLayout.open` calls (`paseo/terminal` with
`placement: beside`, inside `try/catch` with the host's own behaviour as fallback), and the process
lifecycle (`spawn` detached + `unref`, exit handler recording the code, run-dir cleanup). No defect
was found that this release changes; the `SIGTERM`-only kill and the other panel suggestions are
recorded above.

Evidence: `npm run typecheck` exit 0 (plugin sources **and** the console's own `tsconfig`), `npm test`
— 23 files / **242 tests** pass (unchanged: no source moved). Not verified live: no 0.20.0 window and
no real RDP/VNC viewer were exercised, so the external-window path keeps its earlier evidence.

This file holds the extended compatibility information that no longer lives in the root `README.md` (which keeps only the main verdict) or in this plugin's `README.md`. Technical evidence stays in [`__doc.md`](./__doc.md).

## Plugin 1.4.4 — plugin-scoped tunnel provider id (2026-12-05)

Patch (third digit +1). Paseo 0.19.1 ships the built-in plugin `cloudflared-tunnel`,
which registers the host-wide tunnel provider id `cloudflared`. This plugin registered
the same id, so `PluginService.publishTunnelProviders` threw
`Tunnel provider "cloudflared" is already registered`, stopped the plugin and rolled the
install back — the daemon registers providers outside the plugin process, so 1.4.3's
try/catch could not catch it. The id is now `remote-control-cloudflared`; nothing else
about the provider changed. Reproduced and diagnosed on daemon 0.19.1 with
`paseo plugin update remote-control --yes`. Floors and pins are unchanged.

## Plugin 1.4.3 — tolerant tunnel registration (2026-12-03)

Superseded by 1.4.4: this release misdiagnosed the duplicate as a double load of the
plugin in one process. The try/catch stays as a cheap guard, but the id is what fixed it.

Patch (third digit +1). On a host that loads the plugin twice in one process — which
`paseo plugin update` does while it builds and starts the new revision — the second
`registerTunnelProvider` for the same id throws; 1.4.2 let that throw out of
`contribute`, so every install of 1.4.2 failed and rolled back. Registration is now
wrapped: the failure is logged, the returned disposer is optional, and the plugin runs
without the tunnel provider instead of not at all.

## Plugin 1.4.2 — the 0.19.0 recommendations, implemented (2026-12-03)

Minor (second digit +1: new functionality). No API breaks, but the floor moves:
`registerTunnelProvider` does not exist before 0.19.0, so
`requirements.paseo` `>=0.16.0` → `>=0.19.0`.

| 0.19.0 surface | Used for | Where |
| -------------- | -------- | ----- |
| `server.registerTunnelProvider()` | the `cloudflared` quick-tunnel provider | `server/tunnel.ts`, `index.server.ts` |
| `server.notifications.send()` | vault locked, RDP/VNC session ended | `index.server.ts` |
| `workspaceLayout.open()` with `placement: { type: "beside" }` | the SSH terminal next to the console | `client/console-panel.tsx` |

The tunnel is opt-in at the host level: without `cloudflared` the provider answers
`unavailable` (with an install link) and the console keeps working locally.

## Plugin 1.3.2 — Paseo 0.19.0 pass (2026-12-03)

Maintenance patch (1.3.1 → 1.3.2, third digit +1): the development pin and documentation
only — **no source file changed, no behaviour change and no deprecated API found**.
Release checked: [0.19.0](https://github.com/getpaseo/paseo/releases/tag/v0.19.0); full
evidence in [`__doc.md`](./__doc.md) §Paseo 0.19.0.

- **The three new deprecations do not reach this plugin.** 0.19.0 adds exactly three
  `@deprecated` marks to 0.18.1's eighteen — `openPanel` on `PluginClientContext` and on
  the two command contexts — and removes none. remote-control never calls `openPanel`:
  its console entries use `openScreen`, SSH launches go through
  `paseo.terminals.create`, and its panels are registrations. The eighteen older marks
  stay unused too; the two `server.on(` hits in the tree are the plugin's own `node:http`
  listeners.
- **`@getpaseo/plugin` (and the transitively pinned `client` / `protocol` / `relay`)
  `0.18.1 → 0.19.0`: additive only.** New workspace layout API, `ProviderIcon`,
  `registerTunnelProvider`, `readonly untrusted` on the lifecycle snapshots, usage
  `retryAt` / `refresh`, ACP-only additions. Every declaration this plugin compiles
  against kept its signature: the eleven `server.handle` RPCs, `defineSubscription`,
  `registerSettings`, `paseo.terminals.create` / `capture` / `kill`, the client
  registrations (`addWorkspacePanel` ×2, `addAgentPanel`, `addSidebarHeaderItem`,
  `addSidebarView`, `addWorkspaceRowBadgeItem`, `addComposerItem`,
  `addNewWorkspaceItem`, `addScreen`, three `addCommandCenterItem`,
  `addSlashCommand`) and the `HttpOnly` console session.
- **The 0.19.0 network changes were checked against this plugin's own URLs, not assumed:**
  - *Loopback origin matching restricted to `localhost`, `127.0.0.1` and `::1` (#11686).*
    The console binds `DEFAULT_CONSOLE_HOST = "127.0.0.1"` and every URL it builds is
    `http://127.0.0.1:<port>`, so it stays inside the allowed set.
  - *Services open at `localhost:<port>`; `*.localhost` service URLs are removed
    (#11490).* The plugin never emits a `*.localhost` URL — its console URL and its
    SSH/RDP/VNC targets are host:port targets, not Paseo service URLs.
  - *Blocked client file access to the daemon's state in the Paseo home directory
    (#11452).* The plugin reads `$PASEO_HOME/config.json` and `$PASEO_HOME/agents/**`
    **server-side**, from the daemon subprocess, which the restriction does not cover.
- **Floor unchanged (`requirements.paseo >=0.16.0`).** No 0.19.0 API is adopted. The dev
  pin moved to `^0.19.0`.
- **Verified:** `npm run typecheck` (plugin project and `console/tsconfig.json`) exit 0
  and `npm test` **22 suites / 237 tests** pass against SDK 0.19.0. **Not verified:** no
  daemon was started, so no SSH/RDP/VNC launch, console route or panel render was
  exercised against 0.19.0.
- **Open improvement proposals:** recorded in [`__doc.md`](./__doc.md) — a
  `registerTunnelProvider` registration for the console, `server.notifications.send()` on
  a finished session, and the layout API to place an SSH tab beside the connection list.

## Summary (former root README row)

| [remote-control](./README.md) | **0.15.0 (2026-11-03)** ⁵ | `@getpaseo/plugin` (dev pin, deliberately older than the runtime; `requirements.paseo >=0.11.0`) | **0.15.0: compatible as-is — no deprecated API is used anywhere in this plugin, so nothing was migrated and the version stays 0.24.11** (documentation-only pass: no bump, no tag; floor and pin stay where they are, because the host supplies the SDK and no 0.15.0 API is needed). It was checked against the **SDK version the plugin pins for development**, which trails the runtime, so the diff spans two minor versions: `@getpaseo/plugin`'s `dist/client/` is **byte-identical** across them, and `@getpaseo/client`'s `terminals/` declarations did not move either — the seven RPCs, both `addWorkspacePanel` registrations, `addScreen`, the Command Center item and the console's HTTP surface are untouched by construction. The deprecations the other plugins had to migrate do not reach it: it registers **no lifecycle hooks** (only `server.handle(...)` ×7, so `server.before` / `server.on` are simply absent) and uses no deprecated client registration or option. The one **breaking type change** in the range — `TerminalStreamEvent`'s `snapshot`/`restore` replaced by `replay` — does not reach it either, because the plugin creates and kills terminals but never subscribes to their output. Evidence: typecheck (both projects) + vitest **14 suites / 137 tests** against SDK 0.15.0, zero deprecated markers in both compiled bundles (negative control included), and `running` in an **isolated 0.15.0 daemon** with `[remote-control] plugin ready (version 0.24.11)`, all seven RPC methods and an end-to-end console check (`/` 200 HTML, `/health` reporting 0.24.11, `/api/*` 200 with the token and **401 without it**). **0.15.0 also works in its favour:** its SSH tabs are `paseo.terminals.create` terminals, so they now survive daemon restarts and restore up to 10 000 scrollback lines on reconnect. Recommendations recorded, not implemented: a read-only terminal mirror through `terminals.ref(id).capture()`, a "restart host and keep terminals" action on the new `keepTerminals` option, dropping two now-unnecessary `as any` casts, and registering or deleting the orphaned sidebar item — [evidence](./__doc.md#paseo-0150--compatibility-pass-2026-11-03). The plugin has since shipped **1.0.0** (the release that froze the scope: fixes only from here on) (H3 `~/.ssh/config` + public-key deployment, the G1–G3 console tails, the ghostty Apply fix, a read-only terminal *peek* and the sidebar row from the recorded recommendations, then stages E1–E3: FreeRDP 3 discovery with the `REMOTE_CONTROL_RDP_BIN` override and `wlfreerdp3`, exit codes for closed RDP/VNC windows, and RD Gateway with its password piped on stdin) — new functionality, not compatibility changes, so the 0.15.0 verdict stands. |

## Details moved from this plugin's README.md

## Plugin 1.2.1 — Paseo 0.18.1 pass (2026-11-28)

Patch release (1.2.0 → 1.2.1, third digit +1): verification, the dev pin and
documentation only — **no source file changed, no new functionality and no deprecated
API found**. Releases checked: [0.18.0](https://github.com/getpaseo/paseo/releases/tag/v0.18.0)
and [0.18.1](https://github.com/getpaseo/paseo/releases/tag/v0.18.1); full evidence in
[`__doc.md`](./__doc.md) “Paseo 0.18.1 — compatibility pass”.

- **`@getpaseo/plugin` `0.17.1 → 0.18.1`: additive only.** New `server.notifications`,
  the client `onNotificationOpen` handler with its three types,
  `PluginHostNavigationActions`, the waiting hooks `terminal.create.before` /
  `command.run.before`, launch wraps (`PluginLaunchWrap` and `wrap` on
  `agent.open.before`), `SpawnProcessOptions` / `resolveSpawnInvocation`, usage
  `provider` / `providers` hints, `PluginWorkspaceSnapshot.parentWorkspace`, and a
  read-only `workspaceId` on the `agent.create.before` request. Nothing was removed.
- **`@getpaseo/client`, `@getpaseo/protocol`, `@getpaseo/relay` follow the plugin SDK**
  — this plugin takes them transitively from `@getpaseo/plugin`, whose dependency is an
  exact version, so the pin bump moves all four to 0.18.1 in the lockfile. The high-level
  `@getpaseo/client` declarations are **byte-identical**, so the calls this plugin makes
  kept their signatures: `paseo.terminals.create`, `terminals.ref(id).capture({ stripAnsi: true })`
  and `.kill()`, plus `navigation.openTerminal` / `navigation.openWorkspace` on the
  destination rows. `daemon-client.d.ts` changed additively (`AgentMessageReceipt`,
  `registerPushToken` preferences, `livenessHeartbeat`, network tunnel, Tailscale) and
  none of it is used here.
- **No lifecycle hook is registered, so none of the hook changes reach the plugin.** Its
  server entry registers eleven `server.handle(...)` RPCs and nothing else; the only
  `server.on(` occurrences in the tree are its own `node:http` listeners in
  `server/http-server.ts` (`error`, `clientError`), not the deprecated SDK registration.
- **The client surface it registers is unchanged in 0.18:** `addWorkspacePanel` ×2
  (without the deprecated `context`), `addAgentPanel`, `addSidebarHeaderItem`,
  `addSidebarView`, `addWorkspaceRowBadgeItem`, `addComposerItem`,
  `addNewWorkspaceItem`, `addScreen`, three `addCommandCenterItem` registrations and
  `addSlashCommand`. All of them are non-deprecated in 0.18.1.
- **One new host capability worth knowing:** 0.18 lets *other* plugins register
  `terminal.create.before`, which may wrap or refuse a terminal. The SSH tabs this plugin
  opens go through `paseo.terminals.create` and therefore take part in that hook like any
  other terminal; remote-control itself registers no such hook and needs no change.
- **Deprecated APIs on 0.18.1: none used, and no new mark.** The `@deprecated` set is
  identical to 0.17.1 (18 marks; line numbers only): the `client/react-native` entry,
  `useRevealedText`, `addSurface` / `addSidebarItem` / `openSurface` /
  `PluginSidebarContribution`, the panel `context` / `agentId` fields, `SettingsGroup`,
  `server.on` / `server.before` and the provider report fields. A grep over
  `index.client.tsx`, `index.server.ts`, `client/`, `server/`, `shared/` and `console/`
  finds none of them.
- **Floor unchanged (`requirements.paseo >=0.16.0`)** — no 0.18 API is adopted; the
  APIs this plugin relies on (subscriptions, binary RPC payloads, sidebar views,
  composer items, New-workspace items, workspace metadata, `addAgentPanel`) all arrive
  in 0.16.0 or earlier. The dev pin moved to `^0.18.1` so both projects type-check
  against current declarations.
- **Verified:** `npm run typecheck` (plugin and `console/` projects) exit 0 and
  `npm test` **21 suites / 232 tests** pass against SDK 0.18.1. **Live:** this machine
  runs daemon **0.18.1** and the installed HEAD build (1.2.0) is `running` on it —
  `[remote-control] plugin ready (version 1.2.0)`, console listening, no hook or
  contribution error. **Not verified:** a fresh install of the 1.2.1 build in an isolated
  0.18.1 daemon, an end-to-end SSH/RDP/VNC launch after the bump, and the console and
  panel UI.

## Plugin 1.2.0 — the 0.17.1 recommendations implemented (2026-11-22)

Minor release: new functionality, no compatibility change. `__doc.md` “Stage 1.2.0 —
the 0.17.1 recommendations implemented” has the evidence.

- **Destination rows** (`client/session-list.tsx`, `client/entity-ref.ts`): sidebar-view
  session rows call `navigation.openTerminal` / `navigation.openWorkspace`. The refs are
  built with the SDK's own identity (`key = JSON.stringify([hostId, id])`, frozen), since
  the host only hands out refs for what it displays and `createEntityRefs` is a
  host-implementer export (`@getpaseo/plugin/client/host`).
- **Agent-location panel** (`client/agent-panel.tsx`, `addAgentPanel`): shares
  `RemoteControlPanel` through a narrowed prop type plus a `scope` flag; it reads neither
  deprecated prop (`context`, `agentId`).
- **Remembered panel view** (`useTabState`): Connections / Sessions, zod-validated with a
  Connections fallback.
- **Verified:** `npm run typecheck` (both projects) exit 0, `npm test` **21 suites / 232
  tests**. **Not verified:** no daemon was running, so the rows, the agent panel and the
  remembered view were not exercised on a 0.17.1 host.

## Plugin 1.1.2 — Paseo 0.17.1 pass (2026-11-22)

Patch release: verification, dev pin and documentation only — **no source change and no
deprecated API found**. Evidence in [`__doc.md`](./__doc.md) “Paseo 0.17.1 —
compatibility pass”.

- SDK diff `0.16.0 → 0.17.1` is additive only; every registration, handler, subscription,
  binary payload and `paseo.*` call this plugin makes kept its signature.
- Deprecated scan: none. The only `server.on(` calls are its own `node:http` listener.
  `addWorkspacePanel` passes no `context`, and the only `context` literals are the
  required `"global"` discriminants of `addCommandCenterItem` / slash commands.
- `#10049` (plugin state hooks) does not apply — no `useTabState` here.
- Floor stays `>=0.16.0`: subscriptions, binary payloads, sidebar views, composer items,
  New-workspace items and workspace metadata all arrive in 0.16.0; no 0.17-only API is
  adopted. The dev pin moves from the exact `0.16.0` to `^0.17.1`.
- **Verified:** `npm run typecheck` (both projects) exit 0, `npm test` **21 suites / 232
  tests**. **Not verified:** no daemon was running, so the console endpoint, sidebar view,
  badge and activity subscription were not exercised on 0.17.1.

## Paseo 0.15.0 compatibility

Verified against the **stable Paseo 0.15.0** release (2026-11-03).
Full evidence: [`__doc.md`](./__doc.md#paseo-0150--compatibility-pass-2026-11-03).
**Compatible as-is — no deprecated API is used anywhere in this plugin, so
nothing was migrated, no code changed and the version stays `0.24.11`** (no
bump, no tag). `requirements.paseo` stays `>=0.11.0` and the dev pin stays where it is: the host
supplies the SDK at bundle and run time and no 0.15.0 API is needed.

**Deprecated in 0.15.0 and *not* used here:** `server.before(...)` /
`server.on(...)` (removal after 2027-04-30 — the plugin registers no lifecycle
hooks at all, only seven RPC handlers), `addSurface` / `addSidebarItem` /
`openSurface` (the plugin already registers `addWorkspacePanel` / `addScreen` /
`addCommandCenterItem`), `SettingsGroup`, the `client/react-native` UI entry,
the `addWorkspacePanel` `context` field (panels only *receive*
`PluginWorkspacePanelProps`; the registrations never pass `context`) and
`CreateAgentRequestOptions.git` / `worktreeName`. The SDK diff from the pinned version to 0.15.0 leaves **`dist/client/` byte-identical**, so the panel, screen, sidebar row and
Command Center item cannot have moved.

**0.15.0 works in this plugin's favour:** SSH sessions are
`paseo.terminals.create` terminals, and terminal programs now survive daemon
restarts, crashes and supported updates (the first upgrade from 0.14.0 still
closes them once), while reconnecting restores up to 10 000 lines of retained
scrollback — so an SSH tab no longer comes back empty after an app reload.
Plugin screens also keep their local state across temporary host
disconnections.

**Recommendations from that pass — outcome**
([`__doc.md`](./__doc.md#recommendations-for-improvement--outcome-stage-02611-2026-11-07)):

1. **Read-only terminal mirror** — shipped in **0.26.11** as *peek* on
   SSH/local rows (last 200 scrollback lines through a single
   `paseo.terminals.ref(id).capture({ stripAnsi: true })`; the PTY and the tab
   stay Paseo's, ADR-5).
2. **"Restart host and keep terminals"** — closed as impossible from a plugin:
   `PluginHandlerContext` only exposes `PaseoApi`, which has no
   `shutdownServer`; `paseo plugin reload` covers the need (restart the plugin,
   not the daemon). The finding is recorded instead of a button that cannot
   work.
3. **The two `as any` casts** are gone and the sidebar row is registered
   (`addSidebarHeaderItem`, `remote-control-console-row`) — both in **0.26.11**.

**Verification (0.15.0 pass):** `npm run typecheck` (both projects) exit 0 and
**14 suites / 137 tests** passed against `@getpaseo/plugin@0.15.0`; the compiled
client and server bundles contain **zero** deprecated markers (with a negative
control proving the scan works); and the plugin was installed **from the
working tree into an isolated 0.15.0 daemon** (scratch home, own loopback
port) where it reported `running`, `[remote-control] plugin ready`, all seven
RPC methods, and a working console — `GET /` 200 HTML, `/health`
`{"ok":true,…}`, `/api/state` and `/api/connections` 200 with the token (query
or `Authorization: Bearer`) and **401 without it**. The plugin has since
shipped **1.0.0** (H3, the G1–G3 console tails, the ghostty Apply fix, the
read-only *peek* and sidebar row, then stages E1–E3: FreeRDP 3 discovery, exit
codes for closed windows, RD Gateway) and is now in bugfix-only mode; the
current check is **20 suites / 223 tests**.


## Former root README footnotes

⁵ The 2026-11-03 pass against the stable **0.15.0** release (2026-11-03) — release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.15.0>. Scope: **bunny-search and session-manager**, the two plugins the first task named, then **remote-control**, and then **luck-planner** (its own pass, the fourth request of the day, which also re-diffed the SDK and re-ran the live daemon checks for itself). Method: the `@getpaseo/plugin@0.14.0` and `@getpaseo/plugin@0.15.0` tarballs unpacked from npm and diffed — four changed paths only (`dist/server/index.d.ts`, `dist/server/lifecycle.d.ts`, `dist/server/lifecycle.js`, `package.json`), **`dist/client/` byte-identical** — then a real pin bump to `^0.15.0`, because the migration needs `addHook`, which 0.14.0's typings do not have. Evidence: typecheck + vitest green against `@getpaseo/plugin@0.15.0` — bunny-search **10 suites / 133 tests** (2 live-search tests skipped by default), session-manager **9 suites / 74 tests**; no `server.before(` / `server.on(` call left in either plugin; both installed **from the working tree into an isolated 0.15.0 daemon** — a scratch home under `.tmp/` on its own loopback port with `pluginsEnabled: true`, production home untouched — where each is `running` with `[paseo] Plugin ready`, **zero** `Unknown lifecycle hook` errors in the daemon log, and the migrated hooks proven to *fire*: `agent.create.before` logged `[bunny-search] MCP injected: …` on a real agent creation, `agent.open.before` logged the session-open decision on a real `paseo send`, and `agent.close.after` logged `[session-manager] agent closed (<id>): listing cache invalidated` on a real agent stop and delete. The same daemon was also used for the OpenCode finding below (plugin on / plugin off / discovery removed). One host-side problem was found and is recorded rather than fixed, because fixing it changes plugin behaviour: **#7435 makes the OpenCode provider reuse a running v2 service, and an agent carrying custom MCP servers is then rejected outright** (`Custom OpenCode MCP servers or process environment require an isolated server …`) whenever a local OpenCode service is registered — which is every agent bunny-search injects into, for the `opencode` provider only; details and the proposed plugin-side fix in [bunny-search §16.3](../bunny-search/__doc.md#163-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150). **remote-control** joined the pass later the same day (this repository's third request), checked against the **SDK version the plugin pins for development**, which trails the runtime, so its diff spans two minor versions: `@getpaseo/plugin`'s `dist/client/` is byte-identical across them and `@getpaseo/client`'s `terminals/` declarations did not move, and it uses **no deprecated API at all** — no lifecycle hooks (`server.before` / `server.on` are simply absent; only `server.handle(...)` ×7), no deprecated client registration or option, and the one breaking type change in its range (`TerminalStreamEvent`'s `snapshot`/`restore` → `replay`) does not reach it because it never subscribes to terminal output. Evidence: typecheck (both projects) + vitest **14 suites / 137 tests** against `@getpaseo/plugin@0.15.0` installed with `--no-save --package-lock=false` (pin and floor stay put — no 0.15.0 API is needed), zero deprecated markers in both compiled bundles with a negative control, and `running` in the same isolated 0.15.0 daemon with all seven RPC methods and an end-to-end console check (`/` 200 HTML, `/health` reporting 0.24.11, `/api/*` 200 with the token and 401 without it). It therefore stays **0.24.11**, no bump and no tag — that pass is documentation only. **luck-planner** was the fourth plugin of the day: the same two tarballs diffed again (same four changed paths, `dist/client/` byte-identical), a real pin bump to `^0.15.0` because its two hooks need `addHook`, and the same isolated 0.15.0 daemon **installed from the working tree** — `running`, `[paseo] Plugin ready`, 15 plugin RPCs + 3 settings methods, **zero** `Unknown lifecycle hook` errors, and both migrated hooks proven to fire on a real agent creation (`[luck-planner] MCP injected: …` from `agent.create.before`, `[luck-planner] session_open … agent.create.before …` from `agent.open.before`); the published MCP entry answered `initialize` (0.39.8) / `tools/list` (**14 tools**) and the dashboard answered `/health` and `/api/tree` (`200` with the token, **`401`** without). Evidence: typecheck (both configurations) + vitest **41 suites / 687 tests**, no `server.before(` / `server.on(` left in the plugin ⇒ **0.39.8**, tag `luck-planner@0.39.8`. That daemon also reproduced the OpenCode shared-service finding for this plugin (injection on: creation fails; `XDG_STATE_HOME` pointed at an empty directory: creation succeeds **with** the injection applied) — analysis and the D4 config-file workaround in [luck-planner §10.10.4](../_archive/luck-planner/__doc.md#10104-compatibility-finding-injected-mcp-vs-opencodes-shared-service-0150). Its five recommendations shipped the same day as **0.40.8**, and implementing them produced two facts the pass could not have known: the host rejects a shared-service agent for a custom **environment** as well as for custom MCP servers (measured three ways on the same daemon: plugin disabled → created; guard on but env stamped → refused; guard on and no env → created), and with the create hook gated the `reason=create` open must attach the native tool or a fresh agent has no way to write. Evidence: vitest **43 suites / 722 tests**; the guard, both seeding hooks (`workspace.create.after`, `worktree.create.after`) and the rebuilt MCP entry (0.40.8, 14 tools) observed live on the same isolated daemon — [luck-planner §10.11](../_archive/luck-planner/__doc.md#1011-version-0408--implementing-10105-2026-11-03). **Recommendations recorded, not implemented:** [bunny-search §16.4](../bunny-search/__doc.md#164-recommendations-for-improvement-recorded-not-implemented), [session-manager §19.3](../session-manager/__doc.md#193-recommendations-for-improvement) and [luck-planner §10.10.5](../_archive/luck-planner/__doc.md#10105-recommendations-for-improvement-recorded-not-implemented).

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
[§12.3](../command-center/__doc.md#123-recommendations-for-improvement-recorded-not-implemented)
and implemented the same day as **command-center 0.6.0** (§13: the agent
tool, session-open MCP re-derivation, the reload action, turn-aware
dispatch and deep links; floor `>=0.14.0`). **luck-planner** is now the
only plugin not re-checked since its own pass.

- **Paseo 0.16.0 re-check (2026-11-16).** remote-control was the last plugin
  verified only against 0.15.0. It uses no surface that 0.16.0 removed
  (`agent.turn.after.timeline` is unused) and none of the changed handler
  semantics bite its RPCs: all eight `server.handle` methods — four of them
  synchronous — answer on 0.16.0. The dev pin moved `@getpaseo/plugin 0.13.0 →
  0.16.0` (the release it is now typechecked and run against), the floor stayed
  `>=0.11.0` because no 0.16.0-only API is in use, and a dependency-only change
  moves the last digit ⇒ **remote-control 1.0.1**. Evidence: typecheck clean for
  the plugin and the console against SDK 0.16.0, **20 suites / 223 tests**, and a
  live isolated 0.16.0 daemon (scratch home, `127.0.0.1:6798`) where the plugin
  installed, logged `[remote-control] plugin ready (version 1.0.1)`, served its
  console with HTTP 200, answered `state` / `console-url` / `connections.list` /
  `vault.lock` in 1–18 ms, and kept answering after `paseo plugin reload`
  (port and token rotated). Not exercised: a real SSH/RDP/VNC launch and the
  in-app panels rendering. Improvement recommendations from 0.16.0 (plugin
  subscriptions instead of the console's SSE bridge, a token out of the query
  string, `addSidebarView`, a composer item, plugin metadata stamps, badges,
  binary payloads, gallery metadata) are recorded in
  [`__doc.md`](./__doc.md#recommendations-for-improvement-recorded-not-implemented).

- **The 0.16.0 recommendations shipped (2026-11-16).** remote-control went from
  "verified compatible" to using the release: `defineSubscription` +
  `useSubscription` for a live activity snapshot (terminals, RDP/VNC windows,
  vault, console URL) replacing the panel's `state` poll; `addSidebarView`,
  `addWorkspaceRowBadgeItem`, `addComposerItem` and `addNewWorkspaceItem` for the
  new client surfaces; plugin `metadata` on workspaces (a launch stamp, and the
  same key from the New-workspace item); `Uint8Array` RPC output for the export
  bundle; `name`/`icon`/`description` in `paseo-plugin.json` for the built-in
  gallery. The console token moved out of the URL into an `HttpOnly`
  `SameSite=Strict` session cookie (query and `Bearer` still accepted). A pinned
  console port is retried three times, 200 ms apart, before the ephemeral
  fallback, which covers 0.16.0 launching plugins concurrently. Because those
  contributions register on every client load, `requirements.paseo` moved
  `>=0.11.0 → >=0.16.0`, and new functionality moves the second digit ⇒
  **remote-control 1.1.1**. The startup `DEP0093`/`DEP0176` warnings were traced
  to the host runtime, not this plugin (evidence in [`__doc.md`](./__doc.md)
  §1.1.10). Typecheck clean, **21 suites / 232 tests**, plus a live isolated
  0.16.0 daemon: manifest with gallery fields accepted, `plugin ready (version
  1.1.1)`, cookie trade and cookie-authenticated `/api/state`,
  `state` / `connections.list` / `workspace.activity` answered, the export
  returned a binary payload with its file written `0600`, and the activity
  method registered as a subscription (its fan-out is unit-tested; no real
  plugin client received it in the pilot).

