# Status — remote-control

Current: plugin **1.8.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`
(development pin; it also pulls `@getpaseo/client`, `@getpaseo/protocol` and
`@getpaseo/relay` at the same version), verified against **Paseo 0.23.0 (2026-12-28)**
— **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

**Paseo 0.23.0 API adoption (1.8.0):** background terminal work uses `server.paseo` instead of a stored caller-scoped `context.paseo`; read-only RPCs and `activityStream` declare `permissions: "daemon.read"`; database, Ghostty settings, exports and the pass store move to `server.dataDir` (legacy locations remain when it is absent). `requirements.paseo` moves to `>=0.23.0`. Evidence: typecheck exit 0; `npm test` — 24 files / 253 tests pass. Not verified live.

Compatible as-is on 0.20.0; no deprecated or removed API used, no lifecycle hook registered,
every RPC and the console's HTTP/SSE endpoint answer unchanged. The API 0.19.0 deprecates
(`openPanel`) was never called here, and 0.20.0 deprecates nothing new.

## Release notes

- **1.7.1** — Paseo **0.23.0** pass (third digit +1: pin, lockfile and documentation only; no source file changed). The 0.22.4 → 0.23.0 SDK diff is additive for every surface this plugin uses, the `@deprecated` set is unchanged and none is used. Plugin RPCs and subscriptions now require `daemon.manage` by default on protected hosts and the handler's `paseo` is caller-scoped; the Remote Control RPCs and `activityStream` declare no `permissions`, so the default applies and the owner keeps access, while the loopback console keeps its own token. New 0.23.0 surface (`addCodeBlockRenderer`, `addMarkdownMatcher`, `theme.appearance`, `server.dataDir`/`server.paseo`, `access.*` hooks) is opt-in and unused. Suggestions recorded: explicit `daemon.read` on read-only RPCs, `server.dataDir` for plugin state, `theme.appearance` in panels. Evidence: typecheck exit 0, **24 files / 253 tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.
- **1.7.0** — Paseo **0.22.2–0.22.4** feature release (second digit +1: new functionality). The plugin registers `workspace.archive.before` and returns a warning when the workspace has running RDP/VNC sessions or live SSH terminals, so the host can confirm before archiving. `terminateProcessWith` is declared in SDK 0.22.4 but is not exported from `@getpaseo/plugin/server`, so the suggestion to replace `kill -pid` is blocked; the code keeps the POSIX group signal plus `terminateProcess`. The app floor stays `>=0.19.0`; the Paseo floor is `>=0.22.2`. Evidence: typecheck exit 0, **24 files / 253 tests** pass against SDK 0.22.4. Not verified live: no 0.22.4 window was opened.
- **1.6.3** — Paseo **0.22.0–0.22.2** pass (third digit +1: pin, documentation and three HTTP server fixes). (1) A malformed absolute-form request line made `new URL(req.url)` throw inside the request callback and could stop the daemon; it now answers `400 bad request`. (2) Malformed percent-encoding in `/api/...` path segments (for example `/api/sessions/%E0%A4%A/kill`) made `decodeURIComponent` throw; a shared decoder now answers `400 malformed path`. (3) `readJsonBody` had no size limit; bodies over **4 MiB** now answer `413 request body too large`. The SDK `0.21.2 → 0.22.2` diff adds opt-in surface only (`addSidebarFooterIcon`, `workspace.archive.before`, `PluginUsageSource.locatorEnvKeys`, nullable workspace project fields which this plugin already null-guards); same twenty-three `@deprecated` marks, none used. Evidence: typecheck exit 0 (plugin and console), **24 files / 252 tests** pass. Not verified live: no 0.22.x window was opened.
- **1.6.2** — console hardening (third digit +1). (1) Every console response carries a **Content-Security-Policy** (`script-src 'self'`, `style-src 'self' 'unsafe-inline'`, `connect-src 'self'`, `frame-ancestors 'none'`, …), plus `X-Content-Type-Options: nosniff` and `Referrer-Policy: no-referrer` — a second layer under the `escapeHtml` fix, so a missed interpolation cannot run an inline script. (2) `GET /health` stays public but **no longer names the version**. Evidence: typecheck exit 0 (plugin and `console/`), **24 files / 249 tests** pass (two new tests). Not verified live: no browser opened the console for this pass.
- **1.6.1** — Paseo **0.21.2** pass (third digit +1: two defects fixed, pin and documentation). **Defect 1:** `activityStream` was still `async` and awaited its first push; since 0.21 an `async` subscription handler that resolves to `undefined` closes the subscription, so the panel, screen and workspace badge would have stopped updating after the first snapshot. It is now synchronous, pushes the first snapshot without awaiting, keeps the abort listener and returns its stop function. **Defect 2:** the console built session and connection rows with `innerHTML` and unescaped user data (`name`, `host`, `username`, `target`, `protocol`, `id`, state labels), so a connection imported from a JSON file could inject markup — stored XSS in the origin that holds the session cookie. A local `escapeHtml` helper now wraps every interpolated field. The SDK diff is `package.json` only, and the exact zod peer moves to 4.6.7. Evidence: typecheck exit 0 (plugin and `console/`), **24 files / 247 tests** pass. Not verified live: this machine runs daemon 0.20.3, and the console fix was not exercised in a browser.
- **1.6.0** — the 0.21.1 proposals, implemented (second digit +1: the console action is new functionality). **Show the default sidebar** on the console screen calls `client.sidebarView.selectDefault()`, so a device that switched the sidebar to the Remote Control view returns to the stock tree without a walk to Settings → Sidebar (guarded for a host without the controller). `notifiedExits` now drops the ids that left the registry on every change, so a long-running daemon stops accumulating one string per finished window. `requirements.paseo` rises to `>=0.21.1`. Evidence: typecheck exit 0 (plugin and `console/`), **24 files / 247 tests**. Not verified live: no 0.21.1 window and no viewer, so the button was reviewed against the controller type.
- **1.5.1** — Paseo **0.21.1** compatibility pass (third digit +1: no new capability; pin, one test fix). The 0.20.0 → 0.21.1 declarations add **no new `@deprecated` mark** and leave every registration this plugin uses unchanged; the new surface (sidebar-view controller, chat footer items, `ProjectIcon`, `PluginTheme.fontSize`, a `waiting` indicator, notifications from agent tools) is opt-in and unused, and this plugin registers neither an agent tool nor a lifecycle hook, so the two new request fields never arrive. The one changed behaviour, `server.notifications.send` answering `suppressed` when the user already watches that agent, is invisible here: every send is fire-and-forget. Test fix: the vault auto-lock test used a 50 ms window around three gpg calls and failed under load; it now uses a 2000 ms window and asserts the state on both sides of it. Evidence: typecheck exit 0 (plugin and console project), **24 files / 247 tests**.
- **1.5.0** — the 1.4.5 recommendations, implemented (second digit +1: new functionality). **Windows tree kill:** the registry now keeps the spawned `ChildProcess` and, on Windows only, stops a window with the SDK's `terminateProcess` (`taskkill /T /F`); on POSIX the hand-written group signal stays, because it reaches the viewer's helpers and `child.kill` would not. `terminateProcessWith` from `server/process.d.ts` is declared but **not exported** by `@getpaseo/plugin/server`, so it could not be adopted without importing an unpublished path. **Per-connection tab:** `params: { connection }` + `identity` + `tab.setTitle` (`Remote · <name>`), `minWidth: 360`, with **Focus tab** on each row as the caller. **Actions:** `open-console` (`Mod+Shift+M`) and `lock-vault` (`global`), plus a **Console screen** button that uses the panel's `openScreen`. **`minWidth: 340`** on the agent panel. Evidence: typecheck exit 0 (plugin and console project), **24 files / 247 tests** pass. Not verified live: no 0.20.0 window, no Windows host and no real viewer — the taskkill branch is typechecked, not observed.
- **1.4.5** — Paseo **0.20.0** compatibility pass (third digit +1: pin and documentation; no source change). The 0.19.2 → 0.20.0 declarations are additive for everything the plugin compiles against and add **no new `@deprecated` mark**; the new panel surface (`params` schemas, `identity`, `tab.setTitle`, `minWidth`) and the new actions/keybindings, composer pill items, `<AgentChat>` / `<HtmlFrame>` and Command Center sub-lists are opt-in and unused. Two 0.20.0 *behaviour* changes were checked against the code: `openExternalUrl`'s unified policy blocks `javascript:` / `data:` / `file:` — the plugin opens only the console's loopback `http://127.0.0.1:<port>` URL, so nothing is lost — and `server/process.d.ts` gained `terminateProcessWith`, the host's own escalating process-tree kill. The plugin's `signalProcess(-pid)` is correct on Linux but sends **only `SIGTERM`**, so a viewer that ignores it keeps its window; adopting the helper is recorded as a candidate rather than applied, since it would change the kill path this release promises not to touch. Recorded as well: `minWidth` on the `explorer` panel, a `params` schema with `tab.setTitle` for "open this connection's sessions beside the agent", and `openScreen` in the panel props for the console links. Evidence: typecheck exit 0 against SDK 0.20.0, **23 files / 242 tests** pass (unchanged). Not verified live: no 0.20.0 window and no real RDP/VNC client in this pass.
- **1.4.4** — the real fix for the failed `paseo plugin update` (third digit +1: bugfix).
  Paseo 0.19.1 ships the built-in plugin `cloudflared-tunnel`, which already owns the
  host-wide tunnel provider id `cloudflared`; the daemon publishes plugin providers
  outside the plugin process and rejected this plugin's registration with
  `Tunnel provider "cloudflared" is already registered`, stopping the plugin and rolling
  the install back (1.4.3's try/catch never saw it). The provider id is now
  `remote-control-cloudflared`. Everything else — label, binary, `REMOTE_CONTROL_TUNNEL_BIN`
  — is unchanged.
- **1.4.3** — a fix for 1.4.2's first-minute failure (third digit +1: bugfix). The
  tunnel provider id is host-wide, and the 0.19.0 update path loads a plugin twice in
  one process, so the second `registerTunnelProvider("cloudflared", …)` threw
  `Tunnel provider "cloudflared" is already registered` and `paseo plugin update`
  rolled the install back. Registration is now tolerant: a rejected registration is
  logged and the plugin keeps running without the provider (the console, the panel and
  the terminal placement are unaffected). Tests: 23 files / 241 tests.
- **1.4.2** — the Paseo 0.19.0 recommendations, implemented (second digit +1: new
  functionality). A **tunnel provider** (`server/tunnel.ts`) publishes the loopback
  console through `cloudflared`'s quick tunnel and reports itself `unavailable` with an
  install link when the binary is missing, instead of failing the share action;
  **notifications** announce a locked vault and an ended RDP/VNC session
  (`server.notifications.send()`, one per session, opening the plugin's screen); an SSH
  launch now opens `paseo/terminal` **beside** the console rather than in the focused
  pane, and the default `reveal` intent means re-launching a connection focuses its tab
  instead of adding a duplicate. `requirements.paseo` and `requirements.app` are both
  `>=0.19.0` (the tunnel API does not exist earlier). Tests: 23 files / 241 tests.
- **1.3.2** — the Paseo 0.19.0 verification release (third digit +1): the dev pin moves to
  `^0.19.0` (which also moves the transitively installed `@getpaseo/client` / `protocol` /
  `relay`), and the 0.18.1 → 0.19.0 diff, the deprecated-set comparison and the test
  evidence are recorded in [`__compatibility.md`](./__compatibility.md) and
  [`__doc.md`](./__doc.md). No code change, no behaviour change, no deprecated API found.
  The 0.19.0 loopback-origin restriction, the removal of `*.localhost` service URLs and
  the block on client file access to the daemon's state were checked against the URLs and
  paths this plugin actually uses — all compatible. This entry also corrects the version
  line above, which still read 1.2.1 after 1.3.1 shipped.
- **1.3.1 / 1.3.0** — Motty backup import (customer-requested, 2026-12-02); 1.3.1 is the
  released build.
- **1.2.1** — the Paseo 0.18.1 verification release (third digit +1): the dev pin and the
  lockfile move to `^0.18.1` (which also moves the transitively installed
  `@getpaseo/client` / `protocol` / `relay`), and the 0.17.1 → 0.18.1 diff, the
  deprecated-set comparison and the test/live evidence are recorded in
  [`__compatibility.md`](./__compatibility.md) and [`__doc.md`](./__doc.md). No code
  change, no behaviour change, no deprecated API found.
- **1.2.0** — the three 0.17.1 recommendations: destination rows in the sidebar view,
  an agent-location panel (`addAgentPanel`) and a remembered panel view (`useTabState`).
- **1.1.2** — the Paseo 0.17.1 verification release (pin only).
- **1.1.0 / 1.1.1** — adopted the 0.16.0 surface (sidebar view, workspace row badge,
  composer item, New-workspace item, workspace metadata), which is where the
  `requirements.paseo >=0.16.0` floor comes from.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
