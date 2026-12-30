# Status — bunny-search

Current: plugin **0.14.1**, `requirements.paseo >=0.23.0`, `requirements.app >=0.22.2`,
`@getpaseo/plugin ^0.23.0`,
verified against **Paseo 0.23.0 (2026-12-28)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

**Paseo 0.23.0 API adoption (0.13.0):** read-only RPCs and `statusStream` declare `permissions: "daemon.read"`; settings mirror and trust ledger move to `server.dataDir` with MCP fallback to legacy paths; the open hook uses `server.paseo`; accent button text uses `theme.colors.accentForeground`. `requirements.paseo` moves to `>=0.23.0`. Evidence: typecheck exit 0; `npm test` — 15 files passed/1 skipped, 207 tests passed/2 skipped; bundle rebuilt. Not verified live.

Compatible; additive-only SDK diff and no deprecated API in use. The one API 0.19.0
deprecates (`openPanel`) was never called here — the plugin opens its screen with
`openScreen` and registers its agent panel instead of opening it.

## Release notes

- **0.14.1** — per-provider API keys (third digit +1: change to how the existing key setting works). Before, one shared `apiKey` field served every keyed service, so switching providers sent the previous provider's key to the next one (and overwrote it when edited). Now `providerApiKeys` stores a separate key per keyed service (brave, tavily, exa, kagi, perplexity, keenable, custom-json): the settings screen shows and edits only the selected provider's slot, switching preserves all slots, and a cleared slot stays cleared. The legacy `apiKey` remains as a migration fallback only while no slots exist, and is claimed into the outgoing provider's slot on the first service switch; an environment key (`BUNNY_SEARCH_API_KEY` / `KEENABLE_API_KEY`) still overrides in the standalone MCP process. Evidence: typecheck exit 0; settings-file resolution tests (slot wins, cleared slot wins, no-slot-no-key, legacy fallback, env override). See `__doc.md` §33.
- **0.14.0** — Keenable provider (second digit +1: new functionality, on top of the 0.13.0 Paseo 0.23.0 adoption). The plugin can now act as a client of Keenable's remote MCP server (`search_web_pages` over streamable HTTP, `output_format: "json"`): keyless against `/mcp-public`, or with the optional API key (`X-API-Key`, settings field or `KEENABLE_API_KEY`) against `/mcp`; `Keenable MCP URL` overrides the endpoint, and the MCP session id from `initialize` is forwarded when the server issues one. Plain-JSON and SSE-framed JSON-RPC answers are both parsed; a tool error, a 401/403 rejected key and a 429 rate limit surface as actionable messages. The search response cache key includes the Keenable endpoint. Evidence: typecheck exit 0 and a live keyless `web_search` through the bundled stdio server returned real Keenable results (2026-12-30); the keyed `/mcp` endpoint was not exercised (no key here). See `__doc.md` §32.
- **0.12.1** — Paseo **0.23.0** pass (third digit +1: pin, lockfile, rebuilt `dist/mcp-server.js` and documentation only; no source file changed). The 0.22.4 → 0.23.0 SDK diff is additive for every surface this plugin uses, the `@deprecated` set is unchanged and none is used. Plugin RPCs and subscriptions now require `daemon.manage` by default on protected hosts and the handler's `paseo` is caller-scoped; the `bunny-search.*` RPCs and `statusStream` declare no `permissions`, so the default applies and the owner keeps access. New 0.23.0 surface (`addCodeBlockRenderer`, `addMarkdownMatcher`, `theme.appearance`, `server.dataDir`/`server.paseo`, `access.*` hooks) is opt-in and unused. Suggestions recorded: explicit `workspace.read`/`daemon.read` on read-only RPCs, `server.dataDir` for plugin data. Evidence: bundle exit 0, typecheck exit 0, **15 passed + 1 skipped files / 207 passed + 2 skipped tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.
- **0.12.0** — Paseo **0.22.2–0.22.4** feature release (second digit +1: new functionality). The sidebar footer row now also registers `addSidebarFooterIcon` (`bunny-search-footer`), and the plugin registers the `workspace.archive.before` check hook: archiving a workspace that looks untrusted while `skipUntrustedWorkspaces !== false` returns a warning so the host can ask the user first. `terminateProcessWith` is not exported from `@getpaseo/plugin/server` in SDK 0.22.4, so the process helper stays unchanged. Evidence: typecheck exit 0, **15 passed + 1 skipped files / 207 passed + 2 skipped tests** pass against SDK 0.22.4. Not verified live: no 0.22.4 window was opened.
- **0.11.4** — Paseo **0.22.0–0.22.2** pass (third digit +1: pin and documentation only; no source file changed). The `@getpaseo/plugin` `0.21.2 → 0.22.2` diff is additive (opt-in `addSidebarFooterIcon`, `workspace.archive.before`, `PluginUsageSource.locatorEnvKeys`; nullable workspace project fields the plugin does not read; same twenty-three `@deprecated` marks, none used). The 0.22.0 MCP breaking change (`notifyOnFinish` removed from Paseo's `create_agent`/`send_agent_prompt`) does not reach the plugin's own `web_search` surface. Evidence: typecheck exit 0, **15 files passed / 1 skipped, 205 tests passed / 2 skipped**. Not verified live: no 0.22.x window was opened.
- **0.11.3** — Paseo **0.21.2** pass (third digit +1: pin and documentation only). The SDK diff `0.21.1 → 0.21.2` is `package.json` only (declarations byte-identical, same twenty-three `@deprecated` marks, none used); the exact zod peer moves to 4.6.7, so the dev pin follows. The status stream already returns its cleanup from the 0.21.1 pass. Evidence: `npm run bundle` and typecheck exit 0, **15 files / 205 tests** (2 skipped live-search tests). Not verified live: this machine runs daemon 0.20.3.
- **0.11.2** — the three 0.21.1 proposals, implemented (third digit +1: internal fixes, no new capability). Typography now comes from `theme.fontSize`, so `client/web.ts` and the `localStorage` read are gone and a size change reaches an open surface; `agent.open.before` takes `request.capabilities.mcpServers` instead of a per-open `agents.ref(id).refresh()`; the status-stream handler returns its cleanup, which 0.21.1 needs — an async handler that resolves to `undefined` closes the subscription. `requirements.paseo` rises to `>=0.21.1` for `request.capabilities`. UI text now inherits the host's own interface font, and monospace plugin text uses its own `"monospace"` stack. Evidence: typecheck exit 0, **15 files / 205 tests** (2 live-search tests skipped).
- **0.11.1** — Paseo **0.21.1** compatibility pass (third digit +1: no new capability; one security fix, one test fix, pins). The 0.20.0 → 0.21.1 declarations are additive for every symbol this plugin uses and add **no new `@deprecated` mark**: a sidebar-view controller, `addChatFooterItem`, `ProjectIcon`, `PluginTheme.fontSize`, a `waiting` workspace indicator, notifications from agent tools and a `suppressed` notification result are opt-in and unused. Two fields now arrive on objects the plugin already handles — `PluginSessionOpenRequest.capabilities` (echoed back unchanged, which the 0.21.1 host accepts) and the required `AgentToolContext.notifications` (supplied by the test fake). Security: the mirrored `settings.json` that carries the provider API key is written and re-moded `0600`. Evidence: bundle exit 0, typecheck exit 0, **16 files / 205 tests**.
- **0.11.0** — the 0.20.0 recommendations this plugin could use (second digit +1: new functionality; the app floor stays `>=0.20.0`). **An action and its keybinding:** *Search the web for this agent's task* is now `client.addAction` (context `agent`) with `Mod+Shift+B`, rebindable in Settings → Shortcuts and listed on its Command Center row. The Command Center item and the action call one function, so the beside-open with its screen fallback cannot drift apart. **`minWidth: 380`** on the agent panel keeps a result column readable in the Explorer. **The Claude Code requirement is stated as a capability, not a version:** the plugin checks no Claude Code version and depends on no particular release — the host refuses an MCP-carrying Claude agent whose CLI predates its stdin MCP transport, and that gate is Paseo's, so a number in this repository would only go stale. Evidence: `npm run bundle` exit 0 (`SERVER_VERSION = "0.11.0"`), typecheck exit 0, **16 files / 205 tests** pass. Not verified live: the daemon was not reloaded, so the keybinding and the panel width were reviewed against the SDK types and the styles, not pressed on screen.
- **0.10.11** — Paseo **0.20.0** compatibility pass (third digit +1: no new capability; one defect fixed). The 0.19.2 → 0.20.0 declaration diff is additive for every symbol this plugin uses and adds **no new `@deprecated` mark**, so nothing had to migrate; the new 0.20 surface (actions/keybindings, composer pill items, panel `params` schemas with `identity` and `tab.setTitle`, `minWidth`, `<AgentChat>` / `<HtmlFrame>`, Command Center sub-lists) is opt-in and unused. The review found one real defect: the per-agent panel read `q` from the host's params record through `(params as Record<…>).q` while declaring no schema, so the seed was an undocumented pass-through, and a repeat open of the same panel — 0.20 updates `params` in place and bumps `revision` instead of adding a tab — kept the old query. `shared/agent-panel-params.ts` now declares `agentPanelParams` (`agentId` + `q`, both optional, `q` capped at 512), the panel is typed `PluginAgentPanelProps<AgentPanelParams>` and adopts a changed seed while leaving typed text alone on a same-seed reveal, and `addAgentPanel({ params })` hands the schema to the host. `requirements.app` rises `>=0.19.0` → `>=0.20.0` with that API; `requirements.paseo` stays `>=0.17.0`. Recorded, not coded: 0.20.0's breaking change requires **Claude Code ≥ 2.1.326** for any agent that carries an injected MCP server, which is every Claude agent this plugin augments — the host rejects an older CLI, and the plugin has no way to upgrade it. Evidence: `npm run bundle` exit 0 (`dist/mcp-server.js` reports 0.10.11), typecheck exit 0, **16 files / 205 tests** (0.10.10: 15 / 199). Not verified live: the plugin is not reloaded into the running daemon for this pass.
- **0.10.10** — the Paseo 0.19.0 recommendations, implemented (second digit +1: new
  functionality). `skipUntrustedWorkspaces` (default **on**) keeps the `web_search`
  MCP server and the `bunny_web_search` tool out of an agent whose workspace Paseo
  marks `untrusted` — the trust ledger (`server/untrusted.ts`) is filled from
  `workspace.create.after` / `worktree.create.after`, since 0.19.0 publishes the flag
  only on lifecycle snapshots. A `search-for-agent` Command Center item now opens the
  search panel **beside** the agent (`workspaceLayout.open` + `placement: beside`, with
  `openScreen` as the fallback) and seeds it with the query it was given.
  `requirements.app` `>=0.19.0`. Tests: 14 files / 199 tests, 2 skipped.
- **0.9.10** — the Paseo 0.19.0 verification release (third digit +1): the dev pin moves
  to `^0.19.0` and the 0.18.1 → 0.19.0 diff, the deprecated-set comparison and the
  test evidence are recorded in [`__compatibility.md`](./__compatibility.md) and
  [`__doc.md`](./__doc.md) §26. No code change, no behaviour change, no deprecated API
  found. The floor stays `>=0.17.0` because nothing newer is adopted.
- **0.9.9** — the Paseo 0.18.1 verification release (pin only).
- **0.9.8** — provider verification snapshot (documentation only).

## Provider verification (2026-11-24, this machine)

Live checks against the real services, through the plugin's own provider code
(`Test connection` and real searches, no mocks):

| Provider | Result |
| -------- | ------ |
| **DuckDuckGo** (HTML endpoint) | **Working** — real results, redirect links unwrapped |
| **Tavily** (keyed API) | **Working** — authenticated search returns real results |
| **DDGS Python** (user-installed `ddgs`) | **Working with a caveat** — real results, but the availability check intermittently reports the library as missing (see below) |
| DuckDuckJS (default multi-engine) | No results — every bundled engine refuses anonymous requests from this IP (see *Known issues*) |
| SearXNG | Not reachable on this machine (`http://omnirouter/search` times out) |

Caveat on DDGS Python: a search sometimes fails with *"Python with the `ddgs`
library was not found"* even though `ddgs` is installed and earlier searches
worked. Discovery runs on the first search after a restart (or after the cached
interpreter failed to import), walks every candidate with a short `import ddgs`
probe and caches only a successful one; when that walk misses — for example a
`python3` earlier on `PATH` that answers slowly or the venv being probed while
the host is busy — the call reports the library as missing instead of falling
back to the interpreter that worked a moment ago. Repeating the search
succeeds, and pinning `Python path` to the interpreter that has the library
(here `~/venv/bin/python`) removes the symptom. The walk itself is unchanged in
0.9.8; this release records the observation.

## Release notes

- **0.9.9** — the Paseo 0.18.1 verification release (third digit +1): the SDK pin
  moves to `^0.18.1`, the whole 0.17.1 → 0.18.1 declaration diff and the deprecated-set
  comparison are recorded in [`__compatibility.md`](./__compatibility.md) and
  [`__doc.md`](./__doc.md) §25, and one stale comment about the `agent.create.before`
  payload was corrected. No behaviour change, no deprecated API found.
- **0.9.8** — documentation-only patch (third digit +1): records the 2026-11-24
  provider verification (DuckDuckGo HTML, Tavily and DDGS Python work from this
  machine; DDGS Python intermittently reports the library as missing) in this
  file, the plugin `README.md` and `__doc.md` §24. No code, settings, output
  shape or version floor changed.
- **0.9.7** — the DDGS adapter no longer relies on the library's `auto` mode, which
  aborts on the first blocked engine; it falls back to walking the library's text engines
  one by one (up to two passes, since a single engine can also miss transiently) and
  takes the first non-empty answer.
- **0.8.7** — adopts 0.17.x `appendSystemPrompt` and `focusHost`, hence the raised floor
  a 0.16.x daemon would reject.
- **0.7.7** — the 0.17.1 verification release (0.17.1 keeps the shared
  OpenCode-service restriction).

## Known issues

- **2026-11-24 — DuckDuckJS returns no results from this machine.** All five engines
  refuse anonymous scraping: DuckDuckGo answers HTTP 202 with its anti-bot challenge
  page, Google serves an `enablejs` interstitial whose markup matches none of the
  library's selectors, Brave returns 429, Mojeek 403 and Yahoo 500. The
  `@overclockedsenku/duckduckjs` dependency is already at its latest published version
  (26.1.0, 2026-04-01), so no upgrade fixes this. *Test connection* reports it as
  "engines answered but returned no results". Workarounds that were verified working
  on the same day: the **DuckDuckGo** (HTML) provider, **Tavily** with a key, and the
  user-installed **DDGS Python** provider (`pip install ddgs`, then select *DDGS
  Python*). A `Proxy URL` with a clean egress IP or a reachable SearXNG instance
  (the configured `http://omnirouter/search` timed out on 2026-11-24) would also
  restore the multi-engine providers. Not a plugin defect — the provider code is
  unchanged and `tests/providers.test.ts` passes; those tests mock the library, so
  they do not detect upstream blocking. Since 0.9.7 the DDGS adapter's per-engine
  walk also survives a single transient miss (live check at 11:53: 5 results,
  `ok: true`). Later on 2026-11-24 the library's `yahoo` engine also began returning
  nothing, so the DDGS provider depends on whichever engine happens to answer; when
  none does, it reports `no engine returned results (…)` with the per-engine errors.
- **2026-11-24 — DDGS Python availability is intermittently reported as missing.**
  See the caveat under *Provider verification*; retry or pin `Python path`.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
