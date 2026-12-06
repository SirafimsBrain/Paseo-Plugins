# Status — memory-flash

Current: plugin **0.17.1**, `requirements.paseo >=0.17.0`, `@getpaseo/plugin ^0.19.2`,
verified against **Paseo 0.19.2 (2026-12-06)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible.

## Release notes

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
