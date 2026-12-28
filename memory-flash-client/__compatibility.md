# Compatibility — memory-flash-client

Current: plugin **0.22.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`,
verified against **Paseo 0.23.0 (2026-12-28)** — compatible, lock-step with `memory-flash` 0.22.0.

## Plugin 0.22.0 — Paseo 0.23.0 API adoption (2026-12-28)

Minor release (0.21.1 → 0.22.0), lock-step with `memory-flash` 0.22.0:

- **RPC permissions:** the read-only RPCs (`listConnections`, `checkConnection`, `checkConnectionDraft`, `clientStatus`, `conflictCheck`, `skillPreview`, `skillStatus`) declare `permissions: "daemon.read"`. Connection writes, client-id regeneration, skill install/uninstall and agent reload keep the default `daemon.manage`.
- **`server.dataDir`:** the server entry calls `configureDataDir(server.dataDir)` and moves `connections.json` into `$PASEO_HOME/plugin-data/memory-flash-client` once. Without `server.dataDir` the legacy folder stays.
- **Floor:** `requirements.paseo` `>=0.22.2` → `>=0.23.0`.
- Verified: `npm run typecheck` exit 0; `npm test` — **12 files / 127 tests** pass against SDK 0.23.0. Not verified live.

## Plugin 0.21.1 — Paseo 0.23.0 pass (2026-12-28)

Patch release (0.21.0 → 0.21.1), lock-step with `memory-flash` 0.21.1: SDK pin, lockfile, `PLUGIN_VERSION` and documentation; no RPC name, settings key, `connections.json` field or screen changed. Release checked: [0.23.0](https://github.com/getpaseo/paseo/releases/tag/v0.23.0).

- **SDK `@getpaseo/plugin` `0.22.4 → 0.23.0` is additive for every surface this plugin uses.** The `@deprecated` set is unchanged and none of it is referenced here.
- **RPC permissions:** 0.23.0 requires `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts and makes the handler's `paseo` caller-scoped. The `memory-flash-client.*` RPCs declare no `permissions`, so the default applies and the owner keeps access; `agentReload` now acts as the calling account. The probes to remote memory hosts are outbound HTTP from the daemon and unchanged.
- **New in 0.23.0, not adopted:** `addCodeBlockRenderer`, `addMarkdownMatcher`, `PluginSurfaceProps` on button/popover/sidebar/chat-footer props, `theme.appearance`, `Markdown.workspace`, agent `lastUsage`/`sessionMetrics`/`pendingPermissions`, `PluginServerContext.host`/`dataDir`/`paseo`, access authenticators and `access.*` hooks, `agent.message.before`, provider `signInCommand`/`steerPendingPrompt`. The breaking host changes (OpenAI speech models, `@xterm/headless` fallback) do not reach this plugin.
- **Suggestions recorded, not implemented:** declare `workspace.read` or `daemon.read` on read-only RPCs (`listConnections`, `clientStatus`) so collaborators can view connections on a protected host; use `theme.appearance` for any future status colors.
- Verified: `npm run typecheck` exit 0; `npm test` — **12 files / 127 tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.

## Plugin 0.21.0 — Paseo 0.22.2–0.22.4 feature release (2026-12-25)

Minor release (0.20.4 → 0.21.0), lock-step with `memory-flash` 0.21.0.

- **`addSidebarFooterIcon`** — new `client/sidebar-item.tsx` registers the `memory-flash-client-footer` footer icon.
- **URL restriction** — `normalizeUrl` / `validateConnectionUrl` accept only `http://` and `https://`; other explicit schemes are refused on save, fail the probe early, and invalid saved records are dropped on load.
- **0.21.0 in `memory-flash`** is a lock-step version move (rebuilt `dist/mcp-server.js`); its Paseo floor stays `>=0.21.1`.
- **Blocked:** `terminateProcessWith` is declared in SDK 0.22.4 but is not exported from `@getpaseo/plugin/server`.
- Verified: `npm run typecheck` exit 0; `npm test` — **12 files / 127 tests** (`memory-flash`: 27 files / 308 tests) against SDK 0.22.4. Not verified live: no 0.22.4 window was opened.

## Plugin 0.20.4 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (0.20.3 → 0.20.4): SDK pin, `PLUGIN_VERSION` in `shared/version.ts` and documentation, lock-step with
`memory-flash` 0.20.4. Releases checked:
[0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **SDK `@getpaseo/plugin` `0.21.2 → 0.22.2`**: additive only; no deprecated API in use, and the
  0.22.0 MCP `notifyOnFinish` removal does not reach this client's remote HTTP MCP injection.
- **0.22.1** fixed the `zod-aot` type errors of plugins built against 0.22.0; the 0.22.2 pin resolves it.
- Verified: `npm run typecheck` exit 0; `npm test` — **12 files / 124 tests** pass. Not verified live:
  no 0.22.x window was opened.

## Plugin 0.20.3 — lock-step with memory-flash 0.20.3 (2026-12-14)

Version-only release: the two plugins ship one number and the release workflow enforces it, so
the client follows the host's feature release. Nothing on this side changed — no RPC, no settings
key, no `connections.json` field, no hook payload, no screen, and `requirements.paseo` stays
`>=0.21.1`. The host's compaction tools travel through the remote MCP server this client already
injects, and their new output fields are additive. No Paseo API version was re-verified for this
release; the 0.21.2 evidence below still applies.

- Verified: `npm run typecheck` exit 0, `npm test` **12 files / 124 tests**. **Not verified live:**
  the plugin is `disabled` on this host (daemon 0.20.3).

## Plugin 0.19.3 — Paseo 0.21.2 pass (2026-12-13)

Patch release (0.19.2 → 0.19.3), lock-step with `memory-flash` 0.19.3: SDK pin and documentation
only. No RPC name, settings key, `connections.json` field or hook payload changed.

- **The SDK diff `0.21.1 → 0.21.2` is `package.json` only**; declarations and the deprecated set
  (twenty-three marks) are identical. The **exact zod peer moves `4.4.3 → 4.6.7`**, so the dev pin
  follows.
- The plugin registers no subscription and no agent tool, so neither the 0.21 subscription contract
  nor `AgentToolContext.notifications` reaches it.
- Verified: typecheck exit 0 and `npm test` **12 files / 124 tests** pass. **Not verified live:** this
  machine runs daemon 0.20.3.

## Plugin 0.19.2 — code text marker and a redirect-refusing probe (2026-12-12)

Patch release (0.19.1 → 0.19.2), in lock-step with `memory-flash` 0.19.2. No RPC name, settings key or
`connections.json` field changed.

| Item | State in this plugin |
| --- | --- |
| `data-pmono` code marker | **adopted** on a client UUID, a host URL and an API key prefix |
| `PluginTheme` font families | none exist in 0.21.1 (the theme is colors + `fontSize`), so the plugin applies none |
| Probe `redirect` mode | `error` on all three requests — a redirecting host is reported, not followed |

- **Code text is marked, not styled.** `client/mono-text.ts` exports `MONO_TEXT_PROPS` (`dataSet: { pmono: "" }`,
  web only). The host's interface-font rule skips `[data-pmono]`, so those spans keep the host's default font;
  the plugin applies no family of its own and the empty `monoFontFamily()` helper is deleted.
- **The probe refuses redirects.** `GET /healthz`, `initialize` and `tools/list` all pass `redirect: "error"`. A
  host behind a moved URL, or a proxy that redirects, now fails the check with `… answered with a redirect. Use
  the URL it points to, not the redirecting one.` instead of the client quietly reaching another origin with the
  saved key. This replaces the 0.18.2 observation that the probe followed redirects (Node stripped
  `Authorization` across origins, but the check still answered for a host the user did not enter).
- **Release lock file.** `package-lock.json` is regenerated with npm 10 so `npm ci` passes on the release runner's
  npm 10 as well as on npm 12.

## Plugin 0.19.1 — Paseo 0.21.0 / 0.21.1 compatibility pass (2026-12-12)

Patch release (0.19.0 → 0.19.1), in lock-step with `memory-flash` 0.19.1. No RPC name, settings key or
`connections.json` field changed.

| 0.21.x surface | State in this plugin |
| --- | --- |
| `PluginSessionOpenRequest.capabilities` | **adopted** in `agent.open.before`: `request.capabilities.mcpServers` replaces the snapshot probe |
| `PluginTheme.fontSize` | **adopted**: `typographyFromHostSizes` + `useHostTypography(theme)`; no page-store read remains |
| `addChatFooterItem`, sidebar-view controller, `ProjectIcon`, `waiting` indicator | not used — opt-in surface this plugin has no place for |
| `@deprecated` marks | none added in 0.21.0 or 0.21.1, and no deprecated API is in use |

- **Capability from the request.** The open hook no longer calls `agents.ref(id).refresh()`. The `capabilities`
  argument of `decideClientSessionOpen` keeps its meaning, so the decision matrix and its tests are unchanged; a host
  that reports `mcpServers: false` still degrades to "no remote memory" instead of failing the open.
- **Typography from the host.** `client/web.ts` is deleted; no `client/` module reads `localStorage` any more. The
  Appearance sizes arrive in `theme.fontSize`. UI text inherits the host's interface-font rule, and the theme carries
  no code font family, so URLs and ids inherit the interface font instead of a configured code font.
- **Version and floor.** `requirements.paseo` `>=0.20.0` → `>=0.21.1`. The dev pin moves to `@getpaseo/plugin ^0.21.1`.
- Evidence: `npm run typecheck` exit 0; `npm test` — 12 files, 123 tests passed.
- Not verified live: the app was not reloaded, so the typography was not observed on screen.
- Linux first: verified on Linux (Node 24.20.0).

## Plugin 0.19.0 — the memory screen as a workspace panel (2026-12-07)

Feature release (0.18.2 → 0.19.0), lock-step with `memory-flash` 0.19.0. `requirements.paseo` rises
`>=0.17.0` → **`>=0.20.0`**, because this is the first release that uses API which does not exist on
an older host: panel `params` schemas, `identity(params)`, `tab.setTitle`, `minWidth` on a workspace
panel, and the `workspaceLayout` handle a command opens a panel through. No RPC name, settings key or
`connections.json` field changed; the agent hooks, the probe and the connection store are untouched.

| Area | Before | Now |
| --- | --- | --- |
| Where the list lives | a screen only (`addScreen`) | `addScreen` **and** `addWorkspacePanel({ id: "hosts", minWidth: 320 })`, sharing one component |
| Panel params | — | `shared/panel.ts`: `z.object({ connection: z.string().min(1).optional() })`, so `{}` is valid (the panel is offered in parameterless launchers) and only a flat non-empty string narrows it |
| Tab coalescing | — | `identity(params) = params.connection ?? "all"`: one tab per saved host, one aggregate tab; re-opening the same host updates `params`, bumps `revision` and keeps `tab.state` |
| Tab title | the static panel title | `tab.setTitle(hostsPanelTitle(label))` — `Memory · <host>`, resolved from the connection list, reset to `Memory Hosts` when the param is absent or the host is gone |
| Reaching it beside an agent | the ⌘K item opened the screen | new agent-context item **"Open memory hosts beside this agent"** → `workspaceLayout.open({ panelId: "hosts" }, { placement: { type: "beside" } })`; a refused open is thrown with a readable message, so the host shows an error |
| Focused view | the surface listed everything | `ConnectionsSurface` accepts `focusedConnectionId`; a panel tab shows that host only and says so, the screen lists everything |

Why the screen stayed: the sidebar header row and the global Command Center item navigate with
`openScreen`, and no plugin sidebar contribution can place a tab into a pane. The panel is therefore
an addition, not a replacement — the two render the same surface, so there is one implementation to
keep correct.

Evidence: `npm run typecheck` exit 0 against SDK 0.20.0; `npm test` — **12 files, 123 tests** (0.18.2:
10 / 108). New coverage: `tests/panel.test.ts` (schema accepting `{}`, rejecting a number / `null` /
an object / an empty id / a non-object; identity keys; title fallback) and
`tests/client-contribution.test.ts`, which loads the real `index.client.tsx` with a fake
`PluginClientContext` and a React Native stub and asserts the registration itself — panel id, icon,
`minWidth`, schema, identity, the screen/sidebar/settings registrations that must survive, and that
the agent action opens `{ panelId: "hosts" }` with `placement: { type: "beside" }` and surfaces a
refused open. Not verified live: the plugin is `disabled` on this machine, so no real Paseo window
opened the panel; the placement, the tab title and the focused view were exercised through the test
double and the declarations, not on screen.

## Plugin 0.18.2 — Paseo 0.20.0 compatibility pass (2026-12-07)

Patch release (0.18.1 → 0.18.2), lock-step with `memory-flash` 0.18.2. The host floor stays
`>=0.17.0`; no RPC name, settings key or `connections.json` field changed, and this release carries
**no client code change** — the verification found nothing to migrate.

### What 0.20.0 changes for plugins

| Area | Change in `@getpaseo/plugin` 0.20.0 | Reach here |
| --- | --- | --- |
| Deprecations | the set is **unchanged** — the same eighteen marks (`server.before` / `server.on`, `addSurface`, `addSidebarItem`, `openSurface`, `openPanel`, the panel `context` / `agentId` fields, `SettingsGroup`, the `client/react-native` entry, `useRevealedText`, the provider report fields) | none used |
| Actions and keybindings | `client.addAction`, `client.addKeybinding`, `useActionScope`, `useActionHandler`, `<Shortcut>`, `PluginCommandCenterActionItem` | not adopted; recorded as a recommendation (a keybinding for "check all connections") |
| Composer pills | `client.addComposerPillItem`, `PluginComposerPillItemProps`, `<ComposerPill>` | not adopted; the client registers no composer control |
| Panels | `params` zod schemas, `identity(params)`, `tab.setTitle`, `minWidth` | not adopted: the plugin registers a screen and a settings section, no panel |
| Embedded UI | `<AgentChat>`, `<HtmlFrame>` | not adopted |
| Screens | `PluginScreenProps.openScreen` added | additive; the screen keeps `navigation` |
| Server helpers | `terminateProcessWith`, `isWrapperLaunch`, `usage.report`, ACP session retirement | unused |
| Link opening | `openExternalUrl` applies the unified link policy (`javascript:` / `data:` / `file:` blocked) | the plugin opens no external link, so nothing changes |
| Agent MCP tools | caller lineage, cross-provider mode ceilings, reserved `paseo.*` label names | not reached: the plugin reads labels and never writes one, and registers no agent MCP tool |

The declaration diff is additive for every symbol the client compiles against (`addHook`,
`registerSettings`, `server.handle`, `addScreen`, `addSidebarHeaderItem`, `addSettingsScreen`,
`SettingsSection`, `usePaseo` / `useRpc` / `useSettings`, `paseo.agents.ref()` — `refresh` /
`reload`). 0.20.0's plugin-keyboard-shortcut work is opt-in (`addKeybinding`), so nothing the client
already registers changes meaning.

### Reverse review of the client

The "bottom-up" pass over the client found no defect worth a code change: the connection probe
already returns a structured result for every failure (an unparsable body, a non-object answer, a
404/401 from the host), `connections.json` is validated record by record and written atomically with
mode 0600, the sweep cannot overlap itself, and every hook path resolves an unreadable state to "do
not inject". Two observations are recorded rather than changed: an MCP URL with a scheme other than
`http(s)` is stored as typed and fails the probe with a network error instead of being rejected at
save time, and the probe follows a redirect (Node's `fetch` strips `Authorization` across origins,
so a key is not forwarded to a third-party host).

Evidence: `npm run typecheck` exit 0 against SDK 0.20.0; `npm test` — 10 files, **108 tests** pass
(unchanged from 0.18.1: the review produced no behavioural change to cover). Still not verified live:
the plugin is `disabled` on this machine, so the probe remains exercised against the stub host in
`tests/probe.test.ts`, not a real remote memory host.

## Plugin 0.18.1 — code review: opt-out label and periodic checks (2026-12-06)

Feature release (0.17.1 → 0.18.1), lock-step with `memory-flash` 0.18.1. `requirements.paseo` stays
`>=0.17.0`: both additions use API the client already needed (`labels` on the session-open request,
timers), and no RPC, settings key or `connections.json` field changed.

| Area | Before | Now |
| --- | --- | --- |
| Per-agent opt-out | the only switch was host-wide `injectIntoAgents` | `shared/agent-labels.ts`: `memory-flash-client: off` (also `false`/`no`/`0`/`disabled`/`none`, exact key) contributes no server and no instruction; an unlabelled agent is untouched |
| Connection status | one probe on load; a verdict could be days old | `startConnectionSweep()` — immediate pass, then every 15 minutes for enabled connections whose verdict is older than 6 hours; overlapping passes are skipped, the timer is `unref`'d, a throwing `connections.json` read is swallowed, and the sweep stops with the plugin |

Evidence: `npm run typecheck` exit 0 against SDK 0.19.2; `npm test` — 10 files, **108 tests** pass
(was 103: +sweep scheduling/staleness/overlap, +label gating). Still not verified live: the plugin is
`disabled` on this machine, so the probe was exercised against the stub host in `tests/probe.test.ts`,
not a real remote memory host — see the test instruction handed to the orchestration agents.

## Plugin 0.17.1 — Paseo 0.19.0–0.19.2 compatibility pass (2026-12-06)

Patch release (0.17.0 → 0.17.1), lock-step with `memory-flash` 0.17.1. The host
floor stays `>=0.17.0`; no RPC, settings key or `connections.json` field changed.

- **Deprecations:** every `@deprecated` declaration in `@getpaseo/plugin` 0.19.2 was
  checked — `server.before` / `server.on`, `addSurface`, `addSidebarItem`, `openPanel`,
  `openSurface` and `SettingsGroup` are not used, and the current replacements are
  (`addHook`, `addScreen`, `addSidebarHeaderItem`, `SettingsSection`,
  `appendSystemPrompt`). Nothing to migrate.
- **Paseo 0.19 changes that could affect a plugin, and why none does:** chat history and
  the message queue moved onto the host (0.19.0) and message delivery defaults changed to
  steer→queue (0.19.1) — this plugin never sends agent messages and only contributes
  launch-time HTTP MCP servers and per-open instructions, which are re-derived on every
  open. The plugin approval prompt (0.19.0) is app-side and needs no plugin change.
- **Interface change:** the probe's `initialize` now requests MCP **2025-06-18**, matching
  the revision a 0.17.1+ memory host answers. The probe only reads `serverInfo`, so a host
  still on an older plugin (answering `2024-11-05`) keeps passing.

Evidence: `npm run typecheck` exit 0 against SDK 0.19.2; `npm test` — 10 files,
**103 tests** pass. Not verified live: the plugin is `disabled` on this machine, so the
probe was exercised against the stub host in `tests/probe.test.ts`, not a real remote
memory host.

## Plugin 0.16.1 — lock-step version and interface fixes (2026-12-01)

Feature/bugfix release (0.8.1 → 0.16.1). The client now carries the **same version
as memory-flash**, so the supported host/client pair is stated by one number. No
Paseo API changed; the floor stays `>=0.17.0`; the plugin still has no install-time
build step.

Interface review against memory-flash 0.16.1 found no protocol mismatch
(`/healthz`, `initialize` at `2024-11-05`, `tools/list`, Bearer auth, identity
headers, `/mcp` path). Fixes:

- `clientInfo.version` was a hard-coded `0.1.0`; it now reports
  `shared/version.ts` (`PLUGIN_VERSION`), pinned to `package.json` by a test.
- The 8 s probe budget is now shared by all three steps (it used to be 8 s each,
  up to 24 s for an unresponsive host), and the POSTs send
  `Accept: application/json, text/event-stream`.
- `connections.json` entries are validated with `connectionSchema`; a record
  without a secret or with an invalid URL is dropped instead of being injected as
  `Bearer undefined` or failing an agent open.
- `clientStatus.injectIntoAgents` reports `false` when settings are unreadable,
  matching what the hooks actually do.
- The remote skill lists `memory_diagnose` and the correct five-tool read scope.

Evidence: `npm run typecheck` exit 0; `npm test` — 9 files, 97 tests passed. Not
verified live: the plugin is `disabled` on this machine, so a real host handshake
was not exercised; the stub probe tests cover the request/response path.

## Plugin 0.8.1 — Pi skill target (2026-11-26)

Feature release; no Paseo API changed and the floor stays `>=0.17.0`.

- The `memory-flash-remote` skill installs into
  `$PI_CODING_AGENT_DIR/skills` (`~/.pi/agent/skills` by default); the directory is
  resolved per call, like Pi's own agent directory.
- The body gained the symbiont sentence: `memory_*` belongs to every harness, not
  only to Paseo agents.
- Not shipped: a machine-level MCP registration into Pi's `mcp.json`. The remote
  servers are HTTP entries owned by a remote memory host, and writing an API key
  into another agent's config is a credential decision — planned in
  [`../memory-flash/MCP-STDIO-PLAN.md`](../memory-flash/MCP-STDIO-PLAN.md) phase 4.

| Check | Result |
| --- | --- |
| `typecheck` / `vitest` | exit 0 / **8 suites, 95 tests** pass |
| Pi | default path, `PI_CODING_AGENT_DIR` override, install/uninstall round-trip |

## Plugin 0.7.1 — instruction tool names carry the MCP server prefix (2026-11-22)

Patch release: Paseo exposes an MCP tool as `<server>_<tool>`, so the 0.7.0
default text's bare `memory_search` / `memory_save` / `memory_handoff` named tools
that do not exist under that form. The default now uses `{server}` and `{servers}`,
and `renderAgentInstructions(template, serverNames)` expands them with the names
this open actually registered — `memory-flash` for one connection, each
`memory-flash-<connectionId>` for several (`{server}` is the first, used in the
tool examples). No new API, no floor change; the text still never contains a key.

| Check | Result |
| --- | --- |
| `typecheck` / `vitest` | exit 0 / **8 suites, 94 tests** pass |
| Substitution | unit tests cover one name, several names, the empty-name fallback and a custom template; the hook test asserts the rendered array |

## Plugin 0.7.0 — 0.17.x recommendation implemented (2026-11-22)

Feature release. `requirements.paseo` rises `>=0.15.0` → **`>=0.17.0`**.

| Feature | Surface | Behaviour |
| --- | --- | --- |
| Agent instructions | `appendSystemPrompt` in the `agent.open.before` result (0.17.0) | One instruction per open telling the agent what the remote `memory_*` tools are for. Appended only when the agent is left with at least one remote server (contributed or already saved); `history` opens and gated-off agents get nothing. Setting `agentInstructions`, empty switches it off, never contains a key |
| Screen draft state | `useTabState` (panel-only in 0.17.1) | **Not implementable for a screen**: `PluginScreenProps` has no `tab`, and `useTabState` requires a `PluginTab` from `PluginPanelProps`. The recommendation is withdrawn; the draft stays in `useState` |
| `focusHost` | `navigation.supportsFocusHost` + `focusHost` (0.17.0) | Nothing to attach to — the screen opens no agent or workspace |
| Worktree manager | `registerWorktreeManager` (0.17.0) | Still rejected |

**Floor raised because of `appendSystemPrompt`:** a 0.16.x daemon rejects the field
in a session-open result and fails the open.

| Check | Result |
| --- | --- |
| `typecheck` / `vitest` | exit 0 / **8 suites, 92 tests** pass |
| Instruction decision | unit-tested, plus hook tests for append, empty setting, `history` and gated-off |
| Live host 0.17.1 | not exercised — plugin `disabled`, no daemon running |

Full reasoning: [__doc.md](./__doc.md) §21.

## Plugin 0.6.4 — Paseo 0.17.1 pass: the deprecated lifecycle hooks replaced (2026-11-22)

Verified against the stable **0.17.1** (2026-11-21). Verdict: **compatible**; the
SDK diff is additive only and adds no deprecation — but the pass found one
deprecation still live in the plugin and replaced it:

| Deprecated in use (since 0.15.0, removed after 2027-04-30) | Replaced with |
| --- | --- |
| `server.before("agent.create", …)` | `server.addHook("agent.create.before", …)` |
| `server.before("agent.session_open", …)` | `server.addHook("agent.open.before", …)` |

Same registry, same `{ request }` payload, same awaited `waits: true` policy, so
behaviour is unchanged; without the hooks an agent would be created and opened
with no remote HTTP server, i.e. without its shared memory tools. The hook
bodies and the `decideClientSessionOpen` matrix are untouched; the test double
implements `addHook` and the suites use the new names. Because `addHook` is
0.15.0 API, `requirements.paseo` moves `>=0.14.0` → `>=0.15.0`; the pin moves to
`^0.17.1`.

| Check | Result |
| --- | --- |
| 0.17.1 SDK diff (`0.16.0 → 0.17.1`) | additive only; no provider/usage/worktree registration here, so none of it applies |
| New `@deprecated` entries | none |
| `typecheck` / `vitest` | exit 0 / **7 suites, 84 tests** pass |
| Live host 0.17.1 | not exercised — the plugin is `disabled` here and no daemon is running |

Recommendations recorded, not implemented: `appendSystemPrompt` announcing the
remote base, `useTabState` for the connection draft (never the key), `focusHost`
for a future agent link, and `registerWorktreeManager` rejected. The §19.3 list
composer citation / provenance metadata / workspace-aware names stays open. Full
reasoning: [__doc.md](./__doc.md) §20.

## Plugin 0.6.3 — Paseo 0.16.0/0.16.1 verification (2026-11-17)

Verified against **0.16.0** (2026-11-16) and **0.16.1** (2026-11-17). Verdict:
**compatible, no code change**. `requirements.paseo` stays `>=0.14.0`; the SDK pin
moves to `^0.16.1`.

| Check | Result |
| --- | --- |
| 0.16.0 breaking removal — `agent.turn.after.timeline` | not used |
| `agent.open.before` mutation restriction | not used (`agent.create` writes saved config, `agent.session_open` contributes launch-only servers) |
| `PluginHookAgent` new required fields | not constructed by this plugin; no fixture needed the fields |
| Deprecated client API | none used |
| `typecheck` / `vitest` | exit 0 / **7 suites, 84 tests** pass |
| Live host 0.16.1 | plugin remains installed and `disabled` on this machine, so the update path was not exercised live; the host compiles its client entry at install time only |

Improvement candidates are in [__doc.md](./__doc.md) §19.3: composer items that
insert a remote-memory citation, agent metadata recording which host an agent was
connected to, and per-workspace server naming driven by `PASEO_WORKSPACE_ID`.

## Earlier history

This file holds the extended compatibility information that no longer lives in the root `README.md` (which keeps only the main verdict) or in this plugin's `README.md`. Technical evidence stays in [`__doc.md`](./__doc.md).

## Summary (former root README row)

| [memory-flash-client](./README.md) | **0.14.0 (2026-10-29)** ¹ | `@getpaseo/plugin@0.14.0` (pin `^0.14.0`, `requirements.paseo >=0.14.0`) | **0.14.0: compatible, and its new surface is used — no deprecated API exists in the plugin.** Shipped as **0.3.2**: the compatibility pass (0.2.2) strengthened the agent recommendation (frontmatter `description` + a new `## The non-negotiable baseline` checklist), and **0.3.2 implements the pass's recommendations** — the remote HTTP servers are now also contributed in `before("agent.session_open")` (re-derived on every open, skipping any name the agent's saved config already carries, with the saved set read from the daemon's agent record and every unreadable state failing safe to *skip*), plus a "repair remote memory tools" Command Center action on the new `agents.ref(id).reload()`; `defineAgentTool` stays deliberately unused — the tools belong to the remote host. Evidence: typecheck + vitest **6 suites, 61 tests**, both entries built by the real 0.14.0 host compiler with zero deprecated calls, manifest accepted; **limited live evidence** (installed but `disabled` on this machine). Still installs with **no build step**. Requires Memory Flash 0.5.0+ with the HTTP endpoint on the remote host. Still installs with **no build step** — every import is host-supplied, so no npm-registry access is needed. Requires Memory Flash 0.5.0+ with the HTTP endpoint on the remote host. Details: [Compatibility](./__doc.md#12-compatibility), [§17](./__doc.md#17-paseo-0140--compatibility-pass-2026-10-29). |

## Kimi Code CLI skill target — 0.4.2

The `memory-flash-remote` skill can now be installed into Kimi Code CLI's
user-level skills directory `$KIMI_CODE_HOME/skills` (`~/.kimi-code/skills` by
default), which the CLI scans for Agent Skills; `KIMI_CODE_HOME` is honoured so a
moved data root gets its own copy. The remote HTTP MCP servers themselves need no
Kimi-specific code: they are contributed through the provider-agnostic
`agent.create` / `agent.session_open` hooks, and Kimi accepts HTTP MCP servers
over ACP.

Evidence: `npm run typecheck` clean, `vitest run` **6 suites / 62 tests** pass
(`tests/skill.test.ts` asserts the Kimi target's default path, the
`KIMI_CODE_HOME` path, and install/uninstall).

## Details moved from this plugin's README.md

## Paseo 0.14.0 compatibility

Verified against the **stable Paseo 0.14.0** release (2026-10-29).
Full evidence: [__doc.md](./__doc.md) §17. **No deprecated API exists in this
plugin**, and the release's new surface is used, not just tolerated:
**`0.3.2` implements the recommendations from §17.2**.
`requirements.paseo` is therefore `>=0.14.0`, the SDK pin is `^0.14.0`, and
the plugin still installs with **no build step**.

**Nothing deprecated reaches it.** The `@deprecated` list in
`@getpaseo/plugin@0.14.0` is byte-identical to the release before it, and the
whole `dist/client/` tree of the SDK did not change across that step, so
`addScreen`, `addSidebarHeaderItem`, `addSettingsScreen` and
`addCommandCenterItem` are exactly what they were.

**New in 0.3.2 — the 0.14.0 features, implemented** (details in
[__doc.md](./__doc.md) §17.2 and §17.5):

1. **Remote HTTP servers are also contributed in
   `before("agent.session_open")`** — re-runs on create *and* resume/
   refresh/import, re-derives `mcpServers` on every open, survives OpenCode's
   directory eviction and reaches already created agents. Collision-safe by
   construction: a name already present in the agent's **saved** config is
   skipped (a collision fails the session open), the saved set is read from
   the daemon's agent record, and every unreadable/unknown state resolves to
   *skip*. The `agent.create` hook still writes the saved config.
2. **A "repair remote memory tools" Command Center action** on the new
   `agents.ref(id).reload()`: it reopens the session, reruns the hook above
   and re-contributes the remote servers; a refused reload is surfaced as an
   error, never swallowed.
3. **`defineAgentTool` stays deliberately unused here** — the tools belong to
   the remote host, and local ones would blur which base an agent is writing
   to. No attached tool is contributed on session open.

**Verification:** typecheck clean against SDK 0.14.0, vitest **6 suites / 61
tests** pass (the session-open decision matrix and the reload RPC are new),
both entries build with the **real 0.14.0 host compiler** with no boundary
errors and zero deprecated calls, and the manifest passes the real 0.14.0
parser. Live evidence is limited: the plugin is installed on this machine but
**disabled** (`paseo plugin ls`), so the §15 and §17 evidence rests on the
SDK diff, typecheck, tests, the real host compiler and the real manifest
parser. The SDK is a normal dev dependency pinned `^0.14.0`.

**The agent recommendation was strengthened in 0.2.2** on two surfaces an
agent reads: the skill frontmatter `description` ("mandatory, not optional";
a non-trivial task starts with a search and ends with a handoff; a skipped
step must be named in the final answer) and a new `## The non-negotiable
baseline` checklist section. Details: [__doc.md](./__doc.md) §17.4.

## Paseo 0.12.0 spec conformance

Verified against the **stable Paseo 0.12.0** release (2026-10-21).
Full evidence: [__doc.md](./__doc.md) §15.

**What the new version changed for this plugin:**

- The SDK diff `@getpaseo/plugin@0.10.1 → 0.12.0` is **additive only** for
every API this plugin uses; `0.11.0 → 0.12.0` client declarations are
byte-identical, so `requirements.paseo` is `>=0.11.0` (the API floor), not
`>=0.12.0`.
- The 0.10-era registrations were `@deprecated` (`addSurface`,
`addSidebarItem`, `openSurface`) but still shipped as working shims in the
0.12.0 host — a migration for correctness, not a breakage fix.
- **A previously documented date was wrong:** earlier notes said the shims
were "scheduled for removal after **2027-03-29**". That date belongs to
unrelated `COMPAT(...)` markers in 0.12.0; the surface/sidebar shims carry no
removal marker and the SDK tags state no version. See
[__doc.md](./__doc.md) §15.1.
- 0.12.0's `#7023` is worth noting for this plugin specifically: it lets a
plugin import Paseo *protocol types* (type-only) with no local install, which
is exactly the failure this plugin hit in 0.1.1 and worked around by dropping
the `McpHttpServerConfig` import. The workaround is kept — it costs nothing
and still works — but on 0.12.0 it is no longer load-bearing. `#6306` also
fixes the 60-second `paseo plugin reload` timeout.
- Still **no install-time build step**: this plugin references no package
outside Paseo's host-supplied list, so it installs without npm-registry
access. `#7023` relaxes *type* imports only; this plugin was already clean.

**Migrated in 0.2.1:**

| Before | After |
| ------ | ----- |
| `client.addSurface(id, Component)` | `client.addScreen({ id, title, Component })` |
| `client.addSidebarItem({ id, title, icon, surface })` | `client.addSidebarHeaderItem({ id, title, Component })` rendering `<SidebarRow icon="Database" />` |
| `onSelect({ openSurface })` | `onSelect({ openScreen })` → `openScreen({ screenId })` |
| screen component took `PluginSurfaceProps` | takes `PluginScreenProps` (adds `params`) |
| `requirements.paseo: ">=0.10.0"` | `">=0.11.0"` |
| `@getpaseo/plugin@0.10.1` | `@getpaseo/plugin@0.12.0` |

The screen title moved to `"Memory Hosts"` (the name the sidebar row and
Command Center item already used) instead of the raw contribution id.

**Spec violation found and fixed:** 0.12.0's client audit treats a
cross-platform module touching a DOM global outside `client/web.ts` as a
bug. `client/use-host-typography.ts` read `globalThis.localStorage`
directly; it now calls `readHostTypography()` from the new `client/web.ts`,
gated on `Platform.OS === "web"` with `null` on native so callers fall back
to defaults.

**Verification:** typecheck clean against SDK 0.12.0, vitest **6 suites /
53 tests** pass, no deprecated registrations remain, and every contribution
ID conforms to the lowercase/hyphen rule. Live-verified on a real
0.12.0 daemon in an isolated home: installs as `running`, logs
`Plugin ready`, reloads cleanly (`paseo plugin reload`, the fixed #6306
flow), and the real 0.12.0 host compiler builds the client entry with
zero legacy API calls in the compiled bundle.

Still open, both optional and neither a conformance blocker:

1. **Multi-row sidebar** — lay the host list out with
   `SidebarRow`/`SidebarSeparator`, add an `addSidebarFooterItem` entry, and
   deep-link to a specific connection via `PluginScreenProps.params` with
   `PluginScreenTitle` deriving the header. New capability → second-digit bump.
2. **`agent.closed` lifecycle event** — release per-agent state of the
   injected HTTP MCP connections and record last-used stats when an agent
   closes.

See [__doc.md](./__doc.md) for the technical details: contracts, the probe sequence, the injection shape and the coexistence check.


## Former root README footnotes

¹ The 2026-10-29 pass against the stable **0.14.0** release (2026-10-29) — release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.14.0>. Scope: **memory-flash and memory-flash-client only**, the two plugins this task named; the other four were not re-checked *in that pass* — bunny-search and session-manager were picked up the next day (footnote ²), while command-center and luck-planner still kept their earlier verdicts (command-center was migrated on 2026-11-01, footnote ³). Method: the three SDK tarballs (`@getpaseo/plugin`, `@getpaseo/client`, `@getpaseo/protocol`) unpacked from npm and diffed against the previous release, then installed into each plugin with `npm install --no-save --package-lock=false` — at pass time **`package.json` / `package-lock.json` still pinned `0.12.0`**, since no code needed a 0.14.0 API yet. Evidence: typecheck + vitest green against `@getpaseo/plugin@0.14.0` — **21 suites / 219 tests** in total; both entries of both plugins built by the **real 0.14.0 host compiler** (`compileDirectoryPlugin`, `readPluginManifest` extracted from the installed `app.asar`) with no bundler-boundary errors and **zero deprecated calls** in the bundles; memory-flash `running` on this machine's live 0.14.0 daemon with `[paseo] Plugin ready`. The pass's own code change was the strengthened agent skill (0.8.4 / 0.2.2); the follow-up release **0.9.4 / 0.3.2** then implemented the recommendations below for real — at which point the pin became `^0.14.0`, `requirements.paseo` `>=0.14.0`, and the totals became **22 suites / 253 tests**.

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
**Implemented for this plugin in 0.5.2, provider settings in 0.5.3:**
`server/opencode-service.ts` reproduces the host's selection rule from local
state only, including the `agents.providers.opencode.env` overlay from
`$PASEO_HOME/config.json` that `V2Runtime` applies on top of `process.env`, and
on a shared service the `opencode` provider gets no remote HTTP server and no
capability probe — the agent opens normally instead of failing, and the log line names the
reason. Design, trade-offs and evidence:
[§18](./__doc.md#18-paseo-0150--shared-opencode-service-graceful-degradation-052).
bunny-search still records the fix as a recommendation.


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

