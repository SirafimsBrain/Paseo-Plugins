# Status — memory-flash-client

Current: plugin **0.18.1**, `requirements.paseo >=0.17.0`, `@getpaseo/plugin ^0.19.2`,
verified against **Paseo 0.19.2 (2026-12-06)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible.

## Release notes

- **0.18.1** — Code-review release, lock-step with memory-flash 0.18.1 (new functionality, so the minor digit moved: 0.17.1 → 0.18.1). (1) **Per-agent opt-out:** an agent labelled `memory-flash-client: off` gets no remote server and no instruction on open, while `injectIntoAgents` stays host-wide; a server *saved* at creation is not removed by a label. (2) **Periodic connection sweep:** the 0.17.0 one-shot probe left a verdict that could be days old, so a host that went down, rotated its key or came back later still showed `ok`/`error` from the last check. `server/startup-probe.ts` now runs `startConnectionSweep()`: one pass immediately (never-checked connections are probed at once), then every 15 minutes for enabled connections whose verdict is older than six hours. Passes never overlap, the timer is `unref`'d, an unreadable `connections.json` cannot throw into the host's timer, and the sweep is stopped on plugin cleanup. No RPC, settings key or `connections.json` field changed.
- **0.17.1** — Paseo **0.19.0–0.19.2** compatibility pass, in lock-step with memory-flash 0.17.1. The `@getpaseo/plugin` 0.19.2 declarations were re-read and the client uses **no deprecated API** (`server.before`/`server.on`, `addSurface`, `addSidebarItem`, `openPanel`, `openSurface` and `SettingsGroup` are unused; `addHook`, `addScreen`, `addSidebarHeaderItem`, `SettingsSection` and `appendSystemPrompt` are current), so the release carries one interface change: the probe's `initialize` now asks for MCP **2025-06-18** — the revision a 0.17.1+ memory host answers — instead of `2024-11-05`. The probe accepts whatever revision the host answers and only reads `serverInfo`, so an older host still passes. Nothing else changed: no RPC, settings key or `connections.json` shape. Paseo 0.19's move of queues and chat history onto the host does not touch this plugin (it injects launch-time HTTP servers only) and 0.19.1's message-delivery defaults do not either (it never sends agent messages).
- **0.17.0** — Two fixes from the live prod check. (1) **Never guess an MCP tool prefix:** the default session instruction now names bare `memory_search` / `memory_save` / `memory_handoff` and tells the agent to use the exact names its harness exposes — OpenCode uses `memory-flash_memory_search`, Kimi/ACP uses `mcp__memory-flash__memory_search`, and the old hardcoded prefix taught Kimi agents to call nonexistent tools. The instruction is also withheld when the provider reports `supportsMcpServers: false` or a shared OpenCode service blocks MCP, even if the saved config carries the server. (2) **Startup connection probe:** enabled connections with `checkedAt === null` are probed once on plugin load, so `status` is no longer stuck at `unknown` until a user presses Check. Added `server/startup-probe.ts` with hermetic tests; 10 suites / 103 tests and typecheck green. Released in lock-step with memory-flash 0.17.0 (version only on the host side).
- **0.16.2** — Restored the documented **Update** action for agent skill registrations: an installed but outdated target now shows **Update** instead of only **Remove**, plus an *Update N outdated* bulk action. `installSkill()` already overwrote `SKILL.md` in place, so no server change was needed; a regression test pins the stale-file → updated-in-place path. Released in lock-step with memory-flash 0.16.2 (version only on the host side).
- **0.16.1** — **Released in lock-step with memory-flash 0.16.1; the client's own
  0.x line ends here.** The version jump is the policy, not a feature count. The
  interface review against memory-flash 0.16.1 found no protocol mismatch, and
  fixed what it did find: the probe announced `0.1.0` as its version (now
  `PLUGIN_VERSION`, pinned to `package.json`), its 8 s budget was per step rather
  than per probe (now shared, so a dead host cannot hold the screen for 24 s),
  `connections.json` was trusted verbatim (an entry without a secret became
  `Bearer undefined`; invalid records are now dropped), and `clientStatus`
  reported injection as on while the hooks treated unreadable settings as off.
  The remote skill now knows the fifth read-only tool, `memory_diagnose`.
- **0.8.1** — Pi support: the `memory-flash-remote` skill installs into
  `$PI_CODING_AGENT_DIR/skills` (`~/.pi/agent/skills` by default), and the body now
  states that `memory_*` is a symbiont of every harness. Remote MCP registration into
  Pi's own `mcp.json` is planned, not shipped (see
  [`../memory-flash/MCP-STDIO-PLAN.md`](../memory-flash/MCP-STDIO-PLAN.md) phase 4).
- **0.7.0** — appends one agent instruction per open via `appendSystemPrompt` (never
  saved, never contains a key), hence the raised floor: a 0.16.x daemon rejects the
  field.
- **0.7.1** — renders `{server}`/`{servers}` with the actual configured server names so
  the instruction uses the prefixed tool names Paseo exposes.
- **0.6.4** — replaced the deprecated `server.before` hooks.

## Known gaps

- The screen-draft `useTabState` recommendation is withdrawn because 0.17.1 exposes
  `PluginTab` only to panels.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
