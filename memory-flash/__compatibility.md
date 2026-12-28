# Compatibility — memory-flash

Current: plugin **0.22.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`,
verified against **Paseo 0.23.0 (2026-12-28)** — compatible, lock-step with
`memory-flash-client` 0.22.0.

## Plugin 0.22.0 — Paseo 0.23.0 API adoption (2026-12-28)

Minor release (0.21.1 → 0.22.0), lock-step with `memory-flash-client` 0.22.0:

- **RPC permissions:** read-only RPCs and `memoryChanges` declare `permissions: "daemon.read"` (list, search, get, stats, tags, search diagnostics, skill preview/status/targets, all agent MCP status RPCs, remote-host list/check, HTTP status). Writes, purge, API keys, install/uninstall, delegation and agent reload keep the default `daemon.manage`.
- **`server.dataDir`:** the server entry calls `configureDataDir(server.dataDir)` and moves `memory.db` (+ `-wal`/`-shm`), `workspaces.json`, `hosts.json` and `daemon-heartbeat.json` into `$PASEO_HOME/plugin-data/memory-flash` once. The MCP server prefers the new location when it exists, else the legacy one; the stable `mcp-server.js` launch copy stays in the legacy folder so saved agent configurations keep working.
- **Background `server.paseo`:** the `agent.open.before` hook uses the plugin service-account client (fallback to hook context for tests) for its fire-and-forget workspace map refresh and metadata write.
- **Theme:** the modal backdrop depth follows `theme.appearance` (`light` uses a lighter scrim).
- **Floor:** `requirements.paseo` `>=0.21.1` → `>=0.23.0`.
- Verified: `npm run typecheck` exit 0; `npm test` — **27 files / 308 tests** pass against SDK 0.23.0; `dist/mcp-server.js` rebuilt at 0.22.0. Not verified live.

## Plugin 0.21.1 — Paseo 0.23.0 pass (2026-12-28)

Patch release (0.21.0 → 0.21.1), lock-step with `memory-flash-client` 0.21.1: SDK pin, lockfile, `PLUGIN_VERSION`, rebuilt `dist/mcp-server.js` and documentation; no RPC name, MCP tool, settings key or schema changed. Release checked: [0.23.0](https://github.com/getpaseo/paseo/releases/tag/v0.23.0).

- **SDK `@getpaseo/plugin` `0.22.4 → 0.23.0` is additive for every surface this plugin uses.** The `@deprecated` set is unchanged and none of it is referenced here.
- **RPC permissions:** 0.23.0 requires `daemon.manage` by default for plugin RPCs and subscriptions on protected hosts and makes the handler's `paseo` caller-scoped. The `memory-flash.*` RPCs and `memoryChanges` subscription declare no `permissions`, so the default applies and the owner keeps access; `delegateTask` now creates its hidden background agent with the calling account's permissions. The plugin's own HTTP MCP server keeps its independent API-key authentication and is not a plugin RPC.
- **New in 0.23.0, not adopted:** `addCodeBlockRenderer`, `addMarkdownMatcher`, `PluginSurfaceProps` on button/popover/sidebar/chat-footer props, `theme.appearance`, `Markdown.workspace`, agent `lastUsage`/`sessionMetrics`/`pendingPermissions`, `PluginServerContext.host`/`dataDir`/`paseo`, access authenticators and `access.*` hooks, `agent.message.before`, provider `signInCommand`/`steerPendingPrompt`. The breaking host changes (OpenAI speech models, `@xterm/headless` fallback) do not reach this plugin.
- **Suggestions recorded, not implemented:** declare `workspace.read` (or `daemon.read`) on read-only RPCs (`listMemories`, `searchMemories`, `memoryStats`, `listTags`) so collaborators can search memory on a protected host; consider exposing the memory database directory through `server.dataDir`; use `theme.appearance` for any future light/dark-specific rendering.
- Verified: `npm run typecheck` exit 0; `npm test` — **27 files / 308 tests** pass against SDK 0.23.0; `dist/mcp-server.js` rebuilt at 0.21.1. Not verified live: no 0.23.0 window was opened.

## Plugin 0.21.0 — lock-step with memory-flash-client 0.21.0 (2026-12-25)

Minor release (0.20.4 → 0.21.0): version-only move on the host side, `dist/mcp-server.js` rebuilt for `PLUGIN_VERSION`, SDK pin `^0.22.4`. Paseo floor unchanged at `>=0.21.1`. Verified: `npm run typecheck` exit 0; `npm test` — **27 files / 308 tests**. Not verified live.

## Plugin 0.20.4 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (0.20.3 → 0.20.4): SDK pin, `PLUGIN_VERSION` in `shared/version.ts` and documentation, lock-step with
`memory-flash-client` 0.20.4. Releases checked:
[0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **SDK `@getpaseo/plugin` `0.21.2 → 0.22.2`**: opt-in additions only (`addSidebarFooterIcon`,
  `workspace.archive.before`, `PluginUsageSource.locatorEnvKeys`, ACP options); nullable workspace
  project fields were checked and this plugin does not read them; the `@deprecated` set stays at
  twenty-three marks, none used.
- **0.22.0 breaking change** (`notifyOnFinish` removed from Paseo's MCP `create_agent`/
  `send_agent_prompt`) is Paseo's agent-tool surface, not the plugin's own `memory_*` MCP tools,
  so nothing here changed.
- **0.22.1** fixed `zod-aot` type errors of plugins built against 0.22.0; the 0.22.2 pin resolves it.
- Verified: `npm run typecheck` exit 0; `npm test` — **27 files / 308 tests** pass (bundle rebuilt).
  Not verified live: no 0.22.x window was opened.

## Plugin 0.20.3 — note compaction (2026-12-14)

Feature release (0.19.3 → 0.20.3). No Paseo API is involved: the change is a SQLite schema
migration, three MCP tools, one search field and one skill section, so `requirements.paseo` stays
`>=0.21.1` and the SDK pin is unchanged.

- **Schema v4** — `ALTER TABLE memories ADD COLUMN superseded_by INTEGER` plus an index. A fresh
  database creates the column with the table; a v3 database is altered only when `PRAGMA
  table_info(memories)` does not already list it, so a re-run cannot fail.
- **Compatibility of the MCP surface is additive.** `memory_search` gains `liveMatches`,
  `supersededMatches`, `compactionCandidate` and `hint`; `memory_get` gains `requestedId`,
  `supersededChain` and `note` **only** when it resolved a compacted id. Existing clients that read
  `matches`/`results` and the memory fields keep working unchanged.
- **Lock-step with `memory-flash-client` 0.20.3.** The release workflow fails a tag whose version
  differs from the other plugin's, so the client moves with the host even though no RPC name, output
  shape, settings key or screen changed; the first run of this release failed precisely on that
  check, before any build step.
- Verified: `npm run typecheck` exit 0, `npm test` **27 files / 308 tests**. **Not verified live:** no
  daemon reload on this host (daemon 0.20.3), so the tools have not been exercised by a real agent.

## Plugin 0.19.3 — Paseo 0.21.2 pass (2026-12-13)

Patch release (0.19.2 → 0.19.3), lock-step with `memory-flash-client` 0.19.3: SDK pin and
documentation only. No MCP tool, RPC name, settings key, HTTP endpoint or database schema changed.

- **The `@getpaseo/plugin` `0.21.1 → 0.21.2` diff is `package.json` only**: declarations are
  byte-identical and the `@deprecated` set is unchanged (twenty-three marks, none referenced).
- **Exact zod peer `4.4.3 → 4.6.7`**, so the dev pin follows.
- The `memoryChanges` handler is synchronous and returns nothing, which keeps the subscription open
  under the 0.21 contract. The 0.21.2 plugin notes do not reach the plugin: no sidebar view, no modal
  over a host sheet.
- Verified: typecheck exit 0 and `npm test` **26 files / 293 tests** pass. **Not verified live:** this
  machine runs daemon 0.20.3.

## Plugin 0.19.2 — code text marker (2026-12-12)

Patch release (0.19.1 → 0.19.2), in lock-step with `memory-flash-client` 0.19.2. No MCP tool, RPC name,
settings key, HTTP endpoint or database schema changed.

| Item | State in this plugin |
| --- | --- |
| `data-pmono` code marker | **adopted** on a memory body, its snippet, a revealed URL and a key id |
| `PluginTheme` font families | none exist in 0.21.1 (the theme is colors + `fontSize`), so the plugin applies none |

- **Code text is marked, not styled.** The host paints the configured interface font on every element under the
  app root with `:is(#root, #overlay-root) *:not([data-pmono])…`. `client/mono-text.ts` exports
  `MONO_TEXT_PROPS` (`dataSet: { pmono: "" }`, web only — React Native Web writes the attribute, a native client
  has no DOM). Paseo 0.21.1 styles the marker no further and hands plugins no code font, so those spans keep the
  host's default font instead of the interface font. The empty `monoFontFamily()` helper is deleted.
- **Release lock file.** `package-lock.json` is regenerated with npm 10, because a lock written by npm 12 left out
  nested `@esbuild/*` platform entries and `npm ci` refuses such a lock on the runner's npm 10 (the failure the
  `obsidian-bridge@0.32.2` release hit). Both npm 10 and npm 12 accept the regenerated lock.

## Plugin 0.19.1 — Paseo 0.21.0 / 0.21.1 compatibility pass (2026-12-12)

Patch release (0.19.0 → 0.19.1), in lock-step with `memory-flash-client` 0.19.1. No MCP tool, RPC name,
settings key, HTTP endpoint or database schema changed.

| 0.21.x surface | State in this plugin |
| --- | --- |
| `PluginSessionOpenRequest.capabilities` | **adopted** in `agent.open.before`: `request.capabilities.mcpServers` replaces the snapshot probe |
| `PluginTheme.fontSize` | **adopted**: `typographyFromHostSizes` + `useHostTypography(theme)`; no page-store read remains |
| `AgentToolContext.notifications` (required) | supplied by the host; the test fake now provides it |
| `addChatFooterItem`, sidebar-view controller, `ProjectIcon`, `waiting` indicator | not used — opt-in surface this plugin has no place for |
| `@deprecated` marks | none added in 0.21.0 or 0.21.1, and no deprecated API is in use |

- **Capability from the request.** The open hook no longer asks the daemon for the provider's MCP support. That
  removes `server/capability-cache.ts` and its cases from `tests/agent-labels.test.ts`: the ten-minute cache existed
  only to avoid the round trip, and 0.21.1 delivers the answer with the request.
- **Typography from the host.** `client/web.ts` is deleted; no `client/` module reads `localStorage` any more. The
  Appearance sizes arrive in `theme.fontSize`, so a size change reaches an open screen on its next render. UI text
  inherits the host's interface-font rule; the theme carries no font families, so the plugin no longer applies a
  configured code font, and its monospace spans inherit the interface font.
- **Version and floor.** `requirements.paseo` `>=0.17.0` → `>=0.21.1`, because `request.capabilities` is a required
  field of the 0.21.1 request. The dev pin moves to `@getpaseo/plugin ^0.21.1`.
- Evidence: `npm run typecheck` exit 0; `npm test` — 26 files, 293 tests passed (three cache cases removed with the
  module).
- Not verified live: the app was not reloaded, so the typography was not observed on screen.
- Linux first: verified on Linux (Node 24.20.0).

## Plugin 0.19.0 — lock-step version with the client's workspace panel (2026-12-07)

The two plugins carry one version number, so the client's 0.19.0 panel release moves this one too.
**There is no host-side change**: the panel, its `params` schema, `identity`, `tab.setTitle`,
`minWidth` and `workspaceLayout` handle all live in the client entry, which this plugin does not have.
No RPC name, MCP tool name, settings key, HTTP endpoint, database schema or bundled transport changed,
and `requirements.paseo` stays `>=0.17.0` (the API floor of what the daemon side actually calls).
`dist/mcp-server.js` was rebuilt because it embeds `PLUGIN_VERSION`.

Evidence: `npm run bundle` exit 0, `npm run typecheck` exit 0 against SDK 0.20.0, `npm test` —
26 files / **296 tests** (unchanged: nothing behavioural moved).

## Plugin 0.18.2 — Paseo 0.20.0 compatibility pass and transport hardening (2026-12-07)

Patch release (0.18.1 → 0.18.2), lock-step with `memory-flash-client` 0.18.2. `requirements.paseo`
stays `>=0.17.0`, and no RPC name, MCP tool name, settings key or database schema changed.

### What 0.20.0 changes for plugins

| Area | Change in `@getpaseo/plugin` 0.20.0 | Reach here |
| --- | --- | --- |
| Deprecations | the set is **unchanged** — the same eighteen marks (`server.before` / `server.on`, `addSurface`, `addSidebarItem`, `openSurface`, `openPanel`, the panel `context` / `agentId` fields, `SettingsGroup`, the `client/react-native` entry, `useRevealedText`, the provider report fields) | none used |
| Actions and keybindings | `client.addAction`, `client.addKeybinding`, `useActionScope`, `useActionHandler`, `<Shortcut>`, `PluginCommandCenterActionItem` | not adopted (new surface); recorded as a recommendation |
| Composer pills | `client.addComposerPillItem`, `PluginComposerPillItemProps`, `<ComposerPill>` | not adopted; the existing `addComposerItem` registration is current |
| Panels | `params` zod schemas, `identity(params)` tab coalescing, `tab.setTitle`, `minWidth` on workspace / agent / file panels | not adopted: this plugin opens a screen and registers Command Center items, no panel |
| Embedded UI | `<AgentChat>`, `<HtmlFrame>` with a CSP allow-list | not adopted |
| Screens | `PluginScreenProps.openScreen` added | additive; the screen keeps its `navigation` handle |
| Command Center | `addCommandCenterItem` also accepts an action item; sub-lists for models / profiles / files / themes | additive; the existing items are unchanged |
| Server helpers | `terminateProcessWith`, `isWrapperLaunch`, `usage.report` on a discovery result, ACP session retirement | unused |
| Link opening | `openExternalUrl` now applies Paseo's unified policy (`http(s)` → system browser, custom schemes with consent, `paseo://` in-app, `javascript:` / `data:` / `file:` blocked) | the plugin opens no external link |
| Agent MCP tools | caller lineage, cross-provider mode ceilings and reserved `paseo.*` label names are enforced | not reached: the plugin reads labels and never writes one, and its `memory_flash_recall` is a `defineAgentTool` attachment, not an MCP server |

The declaration diff `0.19.2 → 0.20.0` is additive for every symbol this plugin compiles against
(`addHook`, `registerSettings`, `server.handle`, `defineSubscription`, `defineAgentTool`,
`server.notifications`, `addScreen`, `addSidebarHeaderItem`, `addComposerItem`, `SettingsSection`,
`usePaseo` / `useRpc` / `useSettings` / `useSubscription` / `useComposer`, `paseo.agents.ref()` —
`refresh` / `reload` / `setMetadata` / `send`).

### Defects found by the reverse review and fixed

| Area | Defect | Fix |
| --- | --- | --- |
| JSON-RPC dispatch | `JSON.parse` output went straight into the `switch`. `null`, `["…"]` (a batch, which MCP does not use), `42`, or an object without `method` reached `request.method.startsWith(…)` in the default branch and threw a `TypeError` out of the transport: over HTTP it escaped the request callback and took the **daemon** down, over stdio it killed the **MCP server process** — reachable from the network with a valid key, and from an agent's own harness | `isJsonRpcRequest()` validates the payload inside `handleJsonRpcRequest` (and in the Paseo-down gate) and answers `-32600 Invalid Request` with a null id; the HTTP transport also rejects the body before dispatching, so the caller gets a JSON-RPC error rather than a 500 |
| HTTP dispatch | any unexpected throw inside the dispatcher was an uncaught exception in the request callback | a last-resort `try/catch` answers `-32603 Internal error` and logs the message; tool failures keep their existing `isError` result |
| stdio framing | both stdio loops accumulated stdin into an unbounded string while waiting for `\n`; a client that never sent one grew the process without limit | `server/stdio-framing.ts` bounds a pending line at 8 MiB characters, drops the rest of that line, reports it once and answers `-32600`; the framing semantics (one message per line, blank lines skipped) are unchanged |
| Auth rate limiter | the per-IP failure map only ever grew; a wildcard bind is fed by whatever reaches the port, and only a successful key cleared an entry | past 1024 tracked addresses the stale entries are dropped before counting the new failure |

Evidence: `npm run typecheck` exit 0 against SDK 0.20.0; `npm test` — **26 files, 296 tests** pass
(0.18.1: 25 files, 286 tests; +10 for the payload and framing guards). The bundled stdio entry
(`dist/mcp-server.js`) was rebuilt and is committed. Live: the daemon on this machine is **0.20.0**
and loads the plugin (`[memory-flash] Plugin ready`, session opens answering from the agent-record
and capability paths), but the invalid-payload cases were exercised in tests, not by hand against
the live endpoint.

## Plugin 0.18.1 — code review: opt-out label, notifications, integrity (2026-12-06)

Feature release (0.17.1 → 0.18.1), lock-step with `memory-flash-client` 0.18.1: the changes add
surface, so the minor digit moves. `requirements.paseo` stays `>=0.17.0` — the only 0.18 API
(`server.notifications.send`) is feature-detected, so a 0.17 host simply never notifies.

| Area | Before | Now |
| --- | --- | --- |
| Per-agent opt-out | `injectIntoAgents` was host-wide; one agent could not be excluded | `shared/agent-labels.ts` reads the session-open `labels`: `memory-flash: off` (also `false`/`no`/`0`/`disabled`/`none`, trimmed, case-insensitive value, exact key) contributes nothing. A server saved at creation is not removed by a label — documented in `__doc.md` §25.2 |
| Delegated maintenance | a background maintenance agent finished in silence | `agent.turn.after` + `server.notifications.send` for the agents this plugin created (`finished` / `failed`, `open: {type: "agent"}`); canceled turns are dropped without a notification |
| Capability probe | one `agents.ref().refresh()` round trip on **every** session open | `server/capability-cache.ts`, 10-minute TTL per provider; `null` is never cached |
| Memory writes | four statements without a transaction | `BEGIN IMMEDIATE … COMMIT` with `ROLLBACK` in `create` / `update` / `delete` / `reset`; `withWriteRetry` retries the whole unit |
| MCP results | text block only | `structuredContent` (the same JSON, for object results) beside the text; no `outputSchema` is declared yet |
| MCP requests | the `MCP-Protocol-Version` header was ignored | a header naming a revision outside 2024-11-05 / 2025-03-26 / 2025-06-18 is answered `400`; an absent header is accepted |
| Agent-record read | a changed host layout degraded silently to the recall tool | the first `/agents`-shaped miss on a host whose agents root is absent or empty logs one explicit warning |
| `memory-flash.delegate` | `input.memoryIds.length` assumed the host applied zod defaults | the handler defaults locally; a call without `memoryIds` no longer throws |

Evidence: `npm run typecheck` exit 0 against SDK 0.19.2; `npm test` — 25 files, **286 tests** pass
(was 275: +label matrix, +capability cache, +protocol header, +structured content, +notification
wiring). Live verification is unchanged from 0.17.1: the daemon runs 0.19.2 and the plugin runs from
this repository's `main`, but a real remote MCP client against the HTTP endpoint was not exercised.

## Plugin 0.17.1 — Paseo 0.19.0–0.19.2 compatibility pass (2026-12-06)

Patch release (0.17.0 → 0.17.1), lock-step with `memory-flash-client` 0.17.1. No Paseo
API was removed or renamed for plugins in 0.19.0–0.19.2, so the host floor stays
`>=0.17.0` and no RPC, MCP tool, settings key or database schema changed.

### Deprecations

Every `@deprecated` declaration in `@getpaseo/plugin` 0.19.2 was checked against the
source: `server.before` / `server.on`, `addSurface`, `addSidebarItem`, `openPanel`,
`openSurface`, the 0.12 panel `context`, `SettingsGroup`, `listFeatures` and
`PaseoAgentHandle.features` are **not used**. The plugin already calls the current
replacements (`addHook`, `addScreen`, `addSidebarHeaderItem`, `addComposerItem`,
`addSettingsScreen`, `SettingsSection`, `defineAgentTool`, subscriptions,
`appendSystemPrompt`, `agents.ref().reload()`). No migration was needed.

### Defects found by the review and fixed

| Area | Defect | Fix |
| --- | --- | --- |
| Delegation | 0.19 resolves a message from a **non-agent source** (this plugin process) to `interrupt`, so "delegate maintenance" could kill the turn the user was waiting on | `send(prompt, { activeTurnBehavior: "queue" })`: the host dispatches it when the agent is idle. 0.19.0 moved that queue onto the host and made it survive restarts, so queueing is the correct 0.19 semantic |
| HTTP endpoint | `McpHttpServer.stop()` awaited `server.close()`, which only fires once every accepted socket has ended; a remote agent's idle **keep-alive** connection never ends, so disabling the endpoint or changing the port hung the serialised restart queue and left the old port bound while the status showed the new one | `closeAllConnections()` after `close()`; covered by a new test that opens a keep-alive connection and requires `stop()` to resolve in under 2 s |
| MCP protocol | `initialize` answered `2024-11-05` although the endpoint serves the **Streamable HTTP** transport added in `2025-03-26` — modern clients were told an older transport was in use | `negotiateProtocolVersion()`: echoes 2024-11-05 / 2025-03-26 / 2025-06-18 when the client asks for one, answers `2025-06-18` otherwise |
| Diagnostics | `httpStatus.keyCount` counted expired keys as active | the count filters `expires_at > now` as well |
| Store | two prepared statements (`stmtUpdateTags`, `stmtHistoryForDelete`) were compiled and never used | removed |
| Change feed | `send()` could call `stop()` before its `const` declaration (safe only because the rejection lands in a later microtask) | `stop` and the timer are declared first |

### Evidence

- `npm run typecheck` — exit 0 against `@getpaseo/plugin` 0.19.2.
- `npm test` — 24 files, **275 tests** pass (was 272; +negotiation, +keep-alive stop, +version).
- Live daemon: Paseo **0.19.2** (`paseo status --json` → `daemonVersion: 0.19.2`), plugin
  `running`, and the daemon log shows `agent.open.before` still firing under 0.19.2
  (`session_open … (resume/interactive)` and `instructions appended (resume)`).
- Not verified live: a real remote MCP client against the HTTP endpoint (the plugin is
  installed from git, so this workspace build was not deployed to the running daemon),
  and macOS/Windows behaviour — Linux is the supported target.

## Plugin 0.16.1 — measurable RAG decision and review fixes (2026-12-01)

Feature release (0.15.1 → 0.16.1), released in lock-step with `memory-flash-client`
0.16.1. No Paseo API changed; the floor stays `>=0.17.0`. No settings key, MCP tool
name or RPC name was removed.

- **`memory_diagnose` probes past its largest cutoff.** It used to request exactly
  `max(cutoffs)` results, so every retrieved answer sat inside the top cutoff and
  `rankingFailures` could never be non-zero. It now probes to 100 rows (the
  store's cap) and classifies ranks 51–100 as `ranked-too-low`. `poolCeiling`'s
  docstring was corrected to match the computed value.
- **`ragReadiness`** evaluates the ROADMAP trigger (≥40 control queries, ≥1000
  records, recall@10 < 85%, retrieval-only misses) and returns
  `go`/`not-yet`/`measure-more` with the failing condition. Exposed on the
  `memory_diagnose` MCP result and the `memory-flash.search-diagnose` RPC. It is a
  measurement, not an embedding implementation: dense retrieval stays deferred.
- **Unparseable HTTP request lines answer 400** instead of throwing out of the
  request callback and killing the daemon (unauthenticated DoS). The 413 body-limit
  path now writes the response before destroying the request.
- **`last_used_at` refreshes at most once a minute**, so an authenticated read no
  longer takes the single WAL writer lock on every request.
- **Version reporting fixed.** The MCP server announced `0.1.1`; it now reports
  `PLUGIN_VERSION` from `shared/version.ts`, and a test fails when that constant
  and `package.json` disagree.
- **Docs corrected:** a `read` API key reaches five read-only tools (the list
  omitted `memory_diagnose`), and the stale 0.11.0 plans are marked historical.

Evidence: `npm run typecheck` exit 0; `npm test` — 24 files, 272 tests passed,
including the new RAG-gate, version, deep-probe, malformed-request and throttle
cases. Not verified live: no daemon was running, so the HTTP endpoint and a real
remote client were not exercised.

## Plugin 0.15.1 — Pi support and the Paseo daemon gate (2026-11-26)

Feature release; no Paseo API changed and the floor stays `>=0.17.0`.

- **Pi** (`server/pi-mcp.ts`): user-level stdio MCP registration in
  `$PI_CODING_AGENT_DIR/mcp.json` (`~/.pi/agent/mcp.json` by default), flat
  `{command, args}` entries, shared atomic JSON writer; the agent directory is
  resolved per call. Skill target added at `<agent-dir>/skills`. Pi 1.6.1 detected on
  this machine (`~/.pi/agent`).
- **Daemon gate** (`server/daemon-gate.ts`, `server/mcp-unavailable.ts`): the bundled
  stdio server serves only while Paseo runs. Heartbeat
  `$PASEO_HOME/plugins/memory-flash/daemon-heartbeat.json` (15 s refresh, 60 s
  freshness, pid must be alive) with `$PASEO_HOME/paseo.pid` as fallback;
  `MEMORY_FLASH_DAEMON_GATE=off` disables it. With the gate closed no `MemoryStore`
  is constructed and every `tools/call` returns an MCP `isError` carrying the fixed
  sentence.
- **Skill**: nine targets (Pi added), a *whole memory unavailable* protocol section
  and the symbiont rule for `memory_*`.
- **Settings screen**: Pi row in *Agent MCP registration*, gate note in the section
  description, *Register for all* now runs seven registrations.

| Check | Result |
| --- | --- |
| `typecheck` / `vitest` | exit 0 / **22 suites, 260 tests** pass |
| Gate | unit matrix (fresh/stale heartbeat, dead/live pid, disabled) + real-process e2e where `initialize` carries the sentence, `tools/call` is `isError` and no `memory.db` is created |
| Pi | default dir, `PI_CODING_AGENT_DIR`, foreign servers preserved, corrupted file refused, register/unregister round-trip |
| Not covered | a live Pi handshake and a real desktop-stopped spawn on macOS/Windows — Linux target only |

## Plugin 0.14.1 — instruction tool names carry the MCP server prefix (2026-11-22)

Patch release: the 0.14.0 instruction named `memory_search` / `memory_save` /
`memory_handoff` as bare tools, while Paseo exposes an MCP tool as
`<server>_<tool>` (e.g. `memory-flash_memory_save`). The default text now uses a
`{server}` placeholder, and `renderAgentInstructions(template, serverName)`
substitutes the configured `mcpServerName` — the same name the hook registers the
server under. A renamed server therefore gets instructions matching its real tool
names; a template without the placeholder is unchanged, and an empty setting still
disables the instruction. No new API, no floor change.

| Check | Result |
| --- | --- |
| `typecheck` / `vitest` | exit 0 / **20 suites, 241 tests** pass |
| Substitution | unit tests cover the default prefix, a renamed server, every placeholder occurrence and a custom template; the hook test asserts the rendered array |

## Plugin 0.14.0 — 0.17.x recommendations implemented (2026-11-22)

Feature release. Implements the 0.17.x recommendation that a plugin screen can act
on and adds the deferred `focusHost` link; corrects one item 0.17.1 does not expose
to screens. `requirements.paseo` rises `>=0.16.0` → **`>=0.17.0`**.

| Feature | Surface | Behaviour |
| --- | --- | --- |
| Agent instructions | `appendSystemPrompt` in the `agent.open.before` result (0.17.0) | One instruction per open, that session only, never saved on the agent. Appended only when the agent is left with the full memory server (contributed, saved, or config-file covered); recall-only opens, `history` opens and gated-off agents get nothing. Text is a setting (`agentInstructions`), empty switches it off |
| `focusHost` link | `navigation.supportsFocusHost` + `focusHost` (0.17.0) | Every memory carrying an `agentId` gets an **Open agent** action; the option is passed only when the client supports it, and the action is hidden without `openAgent` |
| Screen tab state | `useTabState` (panel-only in 0.17.1) | **Not implementable for a screen**: `PluginScreenProps` has no `tab`, and `useTabState` requires a `PluginTab`, which only `PluginPanelProps` carries. The earlier recommendation is withdrawn; the tab stays in `useState` |
| Worktree manager | `registerWorktreeManager` (0.17.0) | Still rejected — memory is workspace-agnostic by design |

**Floor raised because of `appendSystemPrompt`:** a 0.16.x daemon rejects an
`agent.open.before` result that carries the field and fails the open, so the plugin
must not load there.

| Check | Result |
| --- | --- |
| `typecheck` / `vitest` | exit 0 / **20 suites, 239 tests** pass |
| Instruction decision | six-state matrix unit-tested; hook tests assert append, recall-only silence, empty-setting silence and the saved-server case |
| Live host 0.17.1 | not exercised — no daemon is running; the field was verified against the SDK types only |

Full reasoning: [__doc.md](./__doc.md) §23.

## Plugin 0.13.8 — Paseo 0.17.1 pass: the deprecated lifecycle hooks replaced (2026-11-22)

Verified against the stable **0.17.1** (2026-11-21). Verdict: **compatible**; the
SDK diff is additive only and **adds no deprecation** — but the pass found one
deprecation still live in the plugin and replaced it:

| Deprecated in use (since 0.15.0, removed after 2027-04-30) | Replaced with |
| --- | --- |
| `server.before("agent.create", …)` | `server.addHook("agent.create.before", …)` |
| `server.before("agent.session_open", …)` | `server.addHook("agent.open.before", …)` |

Those two hooks are the plugin's entire memory wiring (MCP injection at creation,
launch-only server + `memory_flash_recall` re-derived on every open), so a host
that dropped the shim would leave every agent without memory tools, silently. The
hook bodies and every gate are unchanged; only the registration call, two comments
and the test doubles moved, and both hook names are `waits: true`, so the host
still blocks on them exactly as before. `requirements.paseo` stays `>=0.16.0`
(0.16.0 features are the stricter floor), the pin moves to `^0.17.1`.

| Check | Result |
| --- | --- |
| 0.17.1 SDK diff (`0.16.0 → 0.17.1`) | additive only — `focusHost`, `registerWorktreeManager`, `appendSystemPrompt`, ACP/usage author fields; `dist/client` changes are the two navigation fields |
| New `@deprecated` entries | none (the set is identical to 0.16.0's) |
| `typecheck` / `vitest` | exit 0 / **19 suites, 230 tests** pass |
| Live host 0.17.1 | not exercised — no daemon is running, so update + agent create/open were compiler- and test-level only |

Recommendations recorded, not implemented (no version change): `appendSystemPrompt`
per open so memory instructions reach agents whose server is withheld,
`useTabState` for the screen tab, `focusHost` once a memory row links to its
agent, and `registerWorktreeManager` explicitly rejected. Full reasoning:
[__doc.md](./__doc.md) §22.

## Plugin 0.13.6/0.13.7 — the 0.16.0 surface adopted (2026-11-17)

Feature release: the compatibility pass of 0.12.5 found no breakage, and this one
uses the release instead of merely tolerating it. `requirements.paseo` moves from
`>=0.14.0` to **`>=0.16.0`**, because the plugin now depends on 0.16.0 exports
(`useSubscription`, `addComposerItem`, agent metadata, background agents).

| Feature | Implementation |
| --- | --- |
| Live screen updates | `memory-flash.changes` subscription (server: `server/changes.ts`, store change log) + `useSubscription` in the memory surface |
| Composer controls | `addComposerItem` → `client/composer-item.tsx`: *Remember* the draft, *Cite* the best memory match |
| Background maintenance | `memory-flash.delegate` gained `background`; the server creates a hidden child agent and reports the path, falling back to `send()` when refused |
| Agent provenance | one `memory-flash` metadata key written in `agent.create` (hook payload) and refreshed with `ref().setMetadata()` on session open; 0.13.7 records the skip reason too |
| Stable project default | `PASEO_WORKSPACE_ID` → workspace name from a map the plugin writes (`server/workspace-map.ts`); cwd name only as a fallback |

Verification: `npm run typecheck` exit 0; `npm test` **19 suites / 230 tests** pass
(new `tests/change-feed.test.ts` covers the feed's first/next/abort events, a
failing push, the store's monotonic sequence and the project fallbacks). On the
live 0.16.1 host the plugin runs, the workspace map was written on a real session
open, a provider-only `memory_save` landed under the workspace name, and the
agent record carried the provenance key with its skip reason. Evidence:
[__doc.md](./__doc.md) §21.4.

## Earlier history

## Plugin 0.12.5 — Paseo 0.16.0/0.16.1 verification (2026-11-17)

Verified against the stable **0.16.0** (2026-11-16) and **0.16.1** (2026-11-17)
releases. Verdict: **compatible, source unchanged**. `requirements.paseo` stays
`>=0.14.0` (the API this plugin relies on is unchanged), the SDK pin moves from
`^0.14.0` to `^0.16.1`.

| Check | Result |
| --- | --- |
| 0.16.0 breaking removal — `agent.turn.after.timeline` | not used (zero references); nothing to migrate |
| `agent.open.before` mutation restriction (env/tools/mcpServers only) | not used; the plugin writes MCP servers in `agent.create` and contributes tools/servers in `agent.session_open` |
| `PluginHookAgent` gained required `background` and `metadata` | one compile error, in the test fixture `tests/agent-hooks.test.ts`; fixture updated, plugin source untouched |
| Deprecated client API (`addSurface`, `addSidebarItem`, `openSurface`, panel `context`, `SettingsGroup`, `react-native` entry) | none used |
| `typecheck` | exit 0 (after the fixture fix) |
| `vitest` | **18 suites / 223 tests** pass; MCP bundle rebuilt by the real scripts |
| Live host 0.16.1 | plugin updated, `running`; `MCP entry`/`session_open` log lines unchanged |

**Update-path defect found live (fixed in 0.12.6).** The stable MCP path was a
symlink into the revision directory, and the update deletes that directory after
the new instance republishes — leaving a dangling entry that every agent holding
it cannot spawn (`MCP error -32000: Connection closed`). The path is now a copy
with an atomic swap, and a legacy dangling link is repaired on start. See
[__doc.md](./__doc.md) §20.4.

No 0.16.0 feature is adopted yet. The candidates, with cost and value, are in
[__doc.md](./__doc.md) §20.3: subscriptions for a self-refreshing screen,
composer items, background agents for delegated maintenance, agent metadata as a
provenance marker, and `PASEO_WORKSPACE_ID` as the project default.

## Earlier history

This file holds the extended compatibility information that no longer lives in the root `README.md` (which keeps only the main verdict) or in this plugin's `README.md`. Technical evidence stays in [`__doc.md`](./__doc.md).

## Summary (former root README row)

| [memory-flash](./README.md) | **0.14.0 (2026-10-29)** ¹ | `@getpaseo/plugin@0.14.0` (pin `^0.14.0`, `requirements.paseo >=0.14.0`) | **0.14.0: compatible, and its new surface is used — no deprecated API exists in the plugin.** Shipped as **0.9.4**: the compatibility pass (0.8.4) also strengthened the agent recommendation (frontmatter `description` that opens with *mandatory, not optional*, a new `## The non-negotiable baseline` checklist with anti-shortcut rules, and `memory_save`/`memory_search`/`memory_handoff` tool descriptions), and **0.9.4 implements all four recommendations from the pass**: MCP injection in `before("agent.session_open")` (re-derived on every open, so it reaches already created agents and survives eviction — contributing the server only when the agent's saved config does not carry that name, since a collision fails the open; the saved set is read from the daemon's agent record and every unreadable state skips), a read-only `memory_flash_recall` tool attached via `defineAgentTool`, a "repair memory tools" Command Center action on the new `agents.ref(id).reload()`, and MCP `instructions` in `initialize`. Evidence: typecheck + vitest **16 suites, 192 tests**, both entries built by the real 0.14.0 host compiler with zero deprecated calls, `running` on the live 0.14.0 daemon. Earlier: 0.5.0 remote-access HTTP transport with API keys; 0.6.0 outright key deletion and a rewritten agent skill; 0.7.0 Reciprocal Rank Fusion over several FTS5 views plus `memory_diagnose`; 0.7.1 a revision-independent MCP entry path. Details: [Compatibility](./__doc.md#10-compatibility), [§18](./__doc.md#18-paseo-0140--compatibility-pass-2026-10-29). |

## Kimi Code CLI support — 0.10.4

Kimi Code CLI (`@moonshot-ai/kimi-code`, provider id `kimi` in Paseo, launched
as `kimi acp`) is now a first-class agent target:

- **Direct MCP registration** in `$KIMI_CODE_HOME/mcp.json` (`~/.kimi-code/mcp.json`
  by default), flat `mcpServers: { memory-flash: { command, args } }` — the same
  shared JSON writer as Cursor, so foreign servers are preserved, a broken file is
  never rewritten, and the write stays atomic. `KIMI_CODE_HOME` is honoured, since
  it moves the CLI's whole data root; the project-local `.kimi-code/mcp.json` is
  never touched (workspace trust belongs to the repository).
- **Skill target** `$KIMI_CODE_HOME/skills` (`~/.kimi-code/skills`), the directory
  Kimi Code CLI scans for user-level Agent Skills, alongside the existing
  `~/.agents/skills` target it also reads.
- RPCs `memory-flash.kimi-mcp-status` / `-register` / `-unregister`, a row in the
  settings screen, and Kimi included in *Register for all local agent configs*.

Evidence: `npm run typecheck` clean, `vitest run` **17 suites / 200 tests** pass
(the new `tests/kimi-mcp.test.ts` covers the default and moved data root, entry
shape, foreign-server preservation, corrupted-file refusal and unregistration;
the skill suite now expects eight targets).

## Details moved from this plugin's README.md

## Paseo 0.14.0 compatibility

Verified against the **stable Paseo 0.14.0** release (2026-10-29).
Full evidence: [__doc.md](./__doc.md) §18. **No deprecated API exists in this
plugin**, and the release's new surface is not just compatible with it — it is
*used*: **`0.9.4` implements all four recommendations from §18.2**.
`requirements.paseo` is therefore `>=0.14.0` and the SDK pin is `^0.14.0`
(`agent.session_open`, `defineAgentTool` and `reload()` are 0.14.0 API).

**Nothing deprecated reaches it.** The `@deprecated` list in
`@getpaseo/plugin@0.14.0` is byte-identical to the release before it, and the
plugin's whole client surface — `dist/client/` — did not change at all across
that step, so `addScreen`, `addSidebarHeaderItem`, `addSettingsScreen` and
`addCommandCenterItem` are exactly what they were.

**New in 0.9.4 — the 0.14.0 features, implemented** (design and decision
matrix in [__doc.md](./__doc.md) §18.5):

1. **MCP injection in `before("agent.session_open")`** alongside the existing
   `agent.create` write — the hook re-runs on create *and* resume/
   refresh/import, re-derives its `mcpServers` map on every open, survives
   OpenCode's per-directory eviction and reaches **already created** agents:
   the direct fix for the documented
   `No tool named "memory-flash_memory_save"` case (§13). It contributes the
   server **only when the agent's saved configuration does not already carry
   that name** (a collision fails the session open), only when the provider
   supports MCP, and never on `purpose: "history"`; the saved set is read from
   the daemon's agent record, and every unreadable/unknown state resolves to
   *skip*, so the hook can never break an open.
2. **A read-only `memory_flash_recall` tool** attached on every open via the
   new `defineAgentTool` — MCP-free, re-derived per open, never persisted, so
   an agent that receives no MCP server still gets search. Read-only on
   purpose: writes stay on the MCP transport with its attribution model.
3. **A "repair memory tools" Command Center action** built on the new
   `agents.ref(id).reload()`: it reopens the session, reruns the hook above
   and re-registers the server — one click instead of recreating the agent.
4. **MCP `instructions` in `initialize`** — the mandatory-tone protocol
   (search before the first edit, save the bugfix immediately, hand off
   before stopping) returned to clients that surface server instructions.

Worth knowing from the 0.14.0 notes: idle agent runtimes are released after
an hour and resumed on the next prompt — a session reopen, i.e. exactly the
position where the new hook re-injects the server.

**Verification:** typecheck clean against SDK 0.14.0, vitest **16 suites /
192 tests** pass (including the new session-open decision matrix, record
reader, attached tool, reload RPC and `initialize` instructions suites), both
entries build with the **real 0.14.0 host compiler** (`compileDirectoryPlugin`
from the installed `app.asar`) with no boundary errors and zero deprecated
calls, the manifest passes the real 0.14.0 parser, and the plugin is `running`
on this machine's 0.14.0 daemon with `[paseo] Plugin ready`.

**The agent recommendation was strengthened in 0.8.4** on three surfaces an
agent reads: the skill frontmatter `description` ("mandatory, not optional";
a non-trivial task starts with a search and ends with a handoff; a skipped
step must be named in the final answer), a new `## The non-negotiable
baseline` checklist section, and the `memory_save`/`memory_search`/
`memory_handoff` tool descriptions. Details: [__doc.md](./__doc.md) §18.4.

## Paseo 0.12.0 spec conformance

Verified against the **stable Paseo 0.12.0** release (2026-10-21).
Full evidence: [__doc.md](./__doc.md) §16.

**What the new version changed for this plugin:**

- The SDK diff `@getpaseo/plugin@0.10.1 → 0.12.0` is **additive only** for
every API this plugin uses; the `0.11.0 → 0.12.0` client declarations are
byte-identical, so `requirements.paseo` is `>=0.11.0` (the API floor), not
`>=0.12.0`.
- The 0.10-era registrations were `@deprecated` in the SDK (`addSurface`,
`addSidebarItem`, `openSurface`) but still shipped as working shims in the
0.12.0 host — this was a migration for correctness, not a breakage fix.
- **A previously documented date was wrong:** earlier notes said the host's
compatibility shims were "scheduled for removal after **2027-03-29**". That
date belongs to unrelated `COMPAT(...)` markers in 0.12.0
(`codexFastPreference`, `pluginProviderLaunch`); the surface/sidebar shims
carry no removal marker and the SDK's `@deprecated` tags state no version.
See [__doc.md](./__doc.md) §16.1.
- 0.12.0's `#7023` lets a plugin import Paseo *protocol types* with no
plugin-local install (type-only imports are erased at compile time). This
plugin does not import `@getpaseo/protocol`, so it is unaffected. `#6306`
fixes the 60-second `paseo plugin reload` timeout.

**Migrated in 0.8.3:**

| Before | After |
| ------ | ----- |
| `client.addSurface(id, Component)` | `client.addScreen({ id, title, Component })` |
| `client.addSidebarItem({ id, title, icon, surface })` | `client.addSidebarHeaderItem({ id, title, Component })` rendering `<SidebarRow icon="Database" />` |
| `onSelect({ openSurface })` (both Command Center items) | `onSelect({ openScreen })` → `openScreen({ screenId })` |
| screen component took `PluginSurfaceProps` | takes `PluginScreenProps` (adds `params`) |
| `requirements.paseo: ">=0.10.0"` | `">=0.11.0"` |
| `@getpaseo/plugin@0.10.1` | `@getpaseo/plugin@0.12.0` |

**Spec violation found and fixed:** 0.12.0's client audit treats a
cross-platform module touching a DOM global outside `client/web.ts` as a
bug. `client/use-host-typography.ts` read `globalThis.localStorage`
directly; it now calls `readHostTypography()` from the new `client/web.ts`,
gated on `Platform.OS === "web"` with `null` on native so callers fall back
to defaults.

**Verification:** typecheck clean against SDK 0.12.0, vitest **15 suites /
166 tests** pass (including the live HTTP endpoint suite and the stdio MCP
e2e), the MCP bundle rebuilds, and no deprecated registrations remain.
Live-verified on a real 0.12.0 daemon in an isolated home: installs as
`running`, logs `Plugin ready`, creates `memory.db` on startup, reloads
cleanly (`paseo plugin reload`, the fixed #6306 flow), and the real
0.12.0 host compiler builds the client entry with zero legacy API calls
in the compiled bundle.

Still open, all optional and none conformance blockers:

1. **Host-managed processes** — `spawnProcess` / `terminateProcess` in
   `server/mcp-probe.ts` and `server/remote-hosts.ts`, for Windows
   `.cmd`/`.bat` launching and host-owned process lifecycle.
2. **Deep links through screen params** — open the management screen on an
   exact memory via `PluginScreenProps.params`, with `PluginScreenTitle`
   deriving the header, plus `SidebarRow`/`SidebarSeparator` chip grouping
   and an `addSidebarFooterItem` quick entry. New capability → second-digit bump.
3. **`agent.closed` lifecycle event** — the foundation for the "always a
   handoff at the end of a session" rule and for timeline surfacing.

Technical details, design decisions, alternatives considered, limitations and the roadmap: see [__doc.md](./__doc.md).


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
**Implemented for this plugin in 0.11.4, provider settings in 0.11.5:**
`server/opencode-service.ts` reproduces the host's selection rule from local
state only, including the `agents.providers.opencode.env` overlay from
`$PASEO_HOME/config.json` that `V2Runtime` applies on top of `process.env`, and
on a shared service the `opencode` provider gets no MCP contribution and no
capability probe — the agent opens normally and the read-only `memory_flash_recall` tool
keeps memory available. Design, trade-offs and evidence:
[§19](./__doc.md#19-paseo-0150--shared-opencode-service-graceful-degradation-0114).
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

