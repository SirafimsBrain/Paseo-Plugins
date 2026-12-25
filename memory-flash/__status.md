# Status — memory-flash

Current: plugin **0.20.0**, `requirements.paseo >=0.21.1`, `@getpaseo/plugin ^0.22.4`,
verified against **Paseo 0.22.4 (2026-12-25)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible.

## Release notes

- **0.20.0** — lock-step version release with memory-flash-client 0.20.0 (second digit +1: the shared version moves; no MCP tool, RPC, settings key, endpoint or schema change). SDK pin `^0.22.4`; `requirements.paseo` stays `>=0.21.1`. The MCP bundle is rebuilt with the new shared version. Paseo 0.22.3 / 0.22.4 change no plugin API. Evidence: typecheck exit 0, **26 files / 293 tests**. Not verified live: no 0.22.4 window was opened.
- **0.19.2** — **Code text marker and release lock fix**, lock-step with memory-flash-client 0.19.2 (third digit +1). A memory body, its snippet, a revealed URL and a key id are marked with the host's `data-pmono` flag through `client/mono-text.ts` (`dataSet` on web only), so Paseo's interface-font rule stops painting them; the always-empty `monoFontFamily` plumbing is gone from `shared/host-fonts.ts` and `client/use-host-typography.ts`. Paseo 0.21.1 gives plugins no code font, so those spans keep the host's default font. `package-lock.json` is regenerated with npm 10: the lock npm 12 wrote left out nested `@esbuild/*` platform entries, which made the obsidian-bridge release workflow abort at `npm ci` on the runner's npm 10. Evidence: typecheck exit 0, tests **26 files / 293 tests**.
- **0.19.1** — **Paseo 0.21.1 compatibility pass**, lock-step with memory-flash-client 0.19.1 (third digit +1: internal changes, no new capability). Three things moved. (1) `agent.open.before` reads `request.capabilities.mcpServers` instead of calling `agents.ref(id).refresh()`, so one daemon round trip per open is gone; `server/capability-cache.ts` and its three cases in `tests/agent-labels.test.ts` were deleted with it. (2) Typography comes from `theme.fontSize`: `shared/host-fonts.ts` builds it with `typographyFromHostSizes`, `useHostTypography(theme)` memoizes it, and `client/web.ts` is deleted — no `client/` module reads `localStorage` any more, and a size change reaches an open screen. UI text inherits the host's interface font; the theme carries no code font, so monospace spans inherit the interface font too. (3) The test fake gained the required `AgentToolContext.notifications`. `requirements.paseo` rises `>=0.17.0` → `>=0.21.1` and the dev pin moves to `^0.21.1`. Evidence: typecheck exit 0, **26 files / 293 tests**, bundle exit 0. Not verified live: no reload, so the typography was not seen on screen.
- **0.19.0** — Version-only lock-step release with memory-flash-client 0.19.0, which turned its memory screen into a workspace panel. No host-side change: no RPC name, MCP tool name, settings key or database schema moved, and `requirements.paseo` stays `>=0.17.0` (the panel API the client now needs is a client-side surface and does not exist on this side of the plugin at all). `dist/mcp-server.js` is rebuilt only because it embeds `PLUGIN_VERSION`, which is now 0.19.0. Evidence: typecheck exit 0, **26 files / 296 tests**, bundle exit 0.
- **0.18.2** — Paseo **0.20.0** compatibility pass and transport hardening, lock-step with memory-flash-client 0.18.2 (patch: no new functionality, no new API adopted). The 0.19.2 → 0.20.0 SDK declarations add no `@deprecated` mark and keep every symbol this plugin uses, so nothing migrated; `openExternalUrl`'s unified link policy and the `paseo.*` label rules on agent MCP tools do not reach it (it opens no link and writes no label). Four defects the reverse review found are fixed: (1) a JSON-RPC payload that is `null`, an array, a scalar or an object without `method` reached `request.method.startsWith(…)` and threw a `TypeError` out of the transport — an authenticated HTTP request killed the **daemon**, a malformed stdio line killed the **MCP server process**; both dispatchers now answer `-32600` and the HTTP body is validated before dispatch. (2) an unexpected dispatcher failure over HTTP answers `-32603` instead of escaping the request callback. (3) the stdio reader accumulated stdin without bound while waiting for a newline; framing moved to `server/stdio-framing.ts` and is capped at 8 MiB characters per line, with a reported drop and `-32600`. (4) the per-IP auth-failure map grew forever on a wildcard bind; it now drops stale addresses past 1024 entries. Evidence: typecheck exit 0, **26 files / 296 tests**, `dist/mcp-server.js` rebuilt; the daemon on this host is 0.20.0 and the plugin is `running`. No RPC, tool name, settings key or schema changed.
- **0.18.1** — Code-review release, lock-step with memory-flash-client 0.18.1. New functionality, so the minor digit moved (0.17.1 → 0.18.1); `requirements.paseo` stays `>=0.17.0` because the one 0.18-only call is feature-detected. (1) **Per-agent opt-out:** an agent labelled `memory-flash: off` gets no contribution on open, while the host-wide `injectIntoAgents` switch is unchanged; a server *saved* at creation is not removed by a label (dataset: `__doc.md` §25.2). (2) **Background maintenance is announced:** a delegated task runs in a hidden background agent, so `agent.turn.after` now reports `finished` / `failed` through `server.notifications.send` — nothing told the user before. (3) **One snapshot per provider per ten minutes:** the `supportsMcpServers` probe ran on every session open for a value that belongs to the provider; it is now cached (`AgentCapabilityCache`), and an unanswerable host is still asked every time. (4) **Atomic writes:** create / update / delete / reset run inside `BEGIN IMMEDIATE … COMMIT`, so a failure can no longer leave a row without tags or history, and lock contention surfaces on the first statement instead of after three writes. (5) **MCP 2025-06-18 surface:** every tool result now also carries `structuredContent`, and a request whose `MCP-Protocol-Version` header names a revision this server does not speak is refused with `400` (an absent header is still accepted). (6) **Layout drift is visible:** the first `/agents`-shaped miss on a host whose agents root is absent or empty logs one explicit warning instead of silently degrading to the recall tool. (7) A defect the new tests found: `memory-flash.delegate` crashed with `Cannot read properties of undefined (reading 'length')` when the input arrived without the schema defaults (`memoryIds` absent) — it now defaults locally instead of trusting the host. No RPC name, MCP tool name, settings key or database schema changed.
- **0.17.1** — Paseo **0.19.0–0.19.2** compatibility pass, in lock-step with memory-flash-client 0.17.1. The `@getpaseo/plugin` declarations were re-read from 0.19.2: the plugin uses **no deprecated API** (`server.before`/`server.on`, `addSurface`, `addSidebarItem`, `openPanel`, `openSurface`, the 0.12 panel `context` and `SettingsGroup` are all unused; `addHook`, `addScreen`, `addSidebarHeaderItem`, `addComposerItem`, `SettingsSection`, `defineAgentTool`, subscriptions and `appendSystemPrompt` are current), so this release is the defects the review found, not an API migration. (1) **Delegated maintenance no longer interrupts a turn:** 0.19 gives a message from a non-agent source (this plugin process) the `interrupt` default, so `delegateTask` now sends with `activeTurnBehavior: "queue"` — the host dispatches it when the agent is idle. (2) **The HTTP endpoint can be restarted again:** `stop()` called `server.close()` and waited, but a remote client's idle keep-alive socket never closes, so every later bind change hung behind the serialised queue and left the old port listening; it now calls `closeAllConnections()`. (3) **MCP revision negotiation:** `initialize` echoed the hard-coded `2024-11-05` while serving the Streamable HTTP transport (introduced in `2025-03-26`); it now echoes a revision the client asked for (2024-11-05 / 2025-03-26 / 2025-06-18) and answers `2025-06-18` otherwise. (4) **Truthful key count:** `httpStatus.keyCount` counted expired keys as active. Minor cleanups: two unused prepared statements removed, and the change feed declares `stop` before its first push instead of relying on a microtask ordering. No RPC, tool name, settings key or database schema changed.
- **0.17.0** — Version-only lock-step release with memory-flash-client 0.17.0 (corrected session instructions and a startup connection probe). No host-side code or protocol change: the HTTP interface and bundled MCP server are unchanged from 0.16.1.
- **0.16.2** — Version-only lock-step release with memory-flash-client 0.16.2, which restored its agent-skill **Update** button. No host-side code or protocol change: the HTTP interface and bundled MCP server are unchanged from 0.16.1.
- **0.16.1** — **The RAG decision is now measurable, and one search-diagnostic bug
  is fixed.** `memory_diagnose` probes to 100 rows instead of stopping at its
  largest cutoff, so "retrieved but ranked too low" is finally distinguishable
  from "never retrieved" (`rankingFailures` was always zero before). Every
  diagnosis now also returns `ragReadiness`: the ROADMAP trigger (40+ control
  queries, 1000+ records, recall@10 below 85%, retrieval-only misses) evaluated
  as `go`/`not-yet`/`measure-more` with the failing condition named — dense
  retrieval itself stays deferred. Review fixes: an unparseable HTTP request line
  no longer kills the daemon, the 413 path answers before closing, `last_used_at`
  is written at most once a minute instead of on every authenticated read, and the
  MCP server reports the real version (it announced `0.1.1`). Released in
  lock-step with memory-flash-client 0.16.1.
- **0.15.1** — Pi support (stdio MCP registration in `$PI_CODING_AGENT_DIR/mcp.json`
  and a skill target in `<agent-dir>/skills`) and the daemon gate: the bundled stdio
  server serves only while Paseo runs and otherwise answers every tool call with
  `Демон Paseo недоступен, MCP недоступен`. Skill body gained the *whole memory
  unavailable* protocol and the symbiont rule. Plan for the remaining plugins:
  [`MCP-STDIO-PLAN.md`](./MCP-STDIO-PLAN.md).
- **0.14.0** — implements the 0.17.x recommendations: per-open agent instructions via
  `appendSystemPrompt` (only when the agent gets the full memory server) and an
  **Open agent** action on memory rows with `focusHost`. The floor rose to `>=0.17.0`
  because a 0.16.x daemon rejects the field.
- **0.14.1** — resolves the `{server}` placeholder from `mcpServerName` so the
  instruction names `memory-flash_memory_save`-style tools, not bare ones.
- **0.13.8** — replaced the deprecated `server.before` hooks.

## Known gaps

- `useTabState` is panel-only in 0.17.1, so the screen-tab recommendation is withdrawn
  rather than faked.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
