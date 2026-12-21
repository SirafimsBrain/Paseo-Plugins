# Status — memory-flash-client

Current: plugin **0.20.4**, `requirements.paseo >=0.21.1`, `@getpaseo/plugin ^0.22.2`,
verified against **Paseo 0.22.2 (2026-12-21)** — **compatible**, lock-step with
`memory-flash` 0.20.4.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible.

## Release notes

- **0.20.4** — Paseo **0.22.0–0.22.2** pass (third digit +1: pin, `PLUGIN_VERSION` in `shared/version.ts` and documentation), lock-step with `memory-flash` 0.20.4. The `@getpaseo/plugin` `0.21.2 → 0.22.2` diff is additive for this client (same twenty-three `@deprecated` marks, none used; nullable workspace project fields it does not read). The 0.22.0 MCP breaking change (`notifyOnFinish` removed from Paseo's `create_agent`/`send_agent_prompt`) does not reach it. Evidence: typecheck exit 0, **12 files / 124 tests** pass. Not verified live: no 0.22.x window was opened.
- **0.20.3** — Version-only lock-step release with `memory-flash` 0.20.3 (note compaction). The release workflow refuses a tag whose version differs from the host's, so the client moves even though nothing on this side changed: no RPC name, settings key, `connections.json` field, hook payload or screen moved, and `requirements.paseo` stays `>=0.21.1`. The new host tools (`memory_clusters`, `memory_compact`, `memory_uncompact`) are reached through the remote MCP server the client already injects, and the extra fields `memory_search`/`memory_get` return are additive, so an agent on this client can compact a topic on the host without a client change. Evidence: typecheck exit 0, **12 files / 124 tests** pass. Not verified live: this machine runs daemon 0.20.3 and the plugin stays `disabled` here.
- **0.19.3** — Paseo **0.21.2** pass (third digit +1: pin and documentation), lock-step with `memory-flash` 0.19.3. The SDK diff `0.21.1 → 0.21.2` is `package.json` only; the exact zod peer moves to 4.6.7, so the dev pin follows. Evidence: typecheck exit 0, **12 files / 124 tests** pass. Not verified live: this machine runs daemon 0.20.3.
- **0.19.2** — **Code text marker and a redirect-refusing probe**, lock-step with memory-flash 0.19.2 (third digit +1). (1) A client UUID, a host URL and an API key prefix are marked with the host's `data-pmono` flag through `client/mono-text.ts` (`dataSet` on web only), so Paseo's interface-font rule stops painting them; the always-empty `monoFontFamily` plumbing is gone. Paseo 0.21.1 gives plugins no code font, so those spans keep the host's default font. (2) All three probe requests send `redirect: "error"`: a host that answers with a redirect is reported as an error (`… answered with a redirect. Use the URL it points to…`) instead of being followed, so a saved key never travels to an origin the user did not enter — the 0.18.2 note that the probe followed redirects no longer applies, and `tests/probe.test.ts` covers it. (3) `package-lock.json` is regenerated with npm 10 for the same reason as memory-flash: an npm-12 lock left out nested `@esbuild/*` entries and the release runner's npm 10 refused it. Evidence: typecheck exit 0, tests **12 files / 124 tests**.
- **0.19.1** — **Paseo 0.21.1 compatibility pass**, lock-step with memory-flash 0.19.1 (third digit +1: internal changes, no new capability). `agent.open.before` reads `request.capabilities.mcpServers` instead of calling `agents.ref(id).refresh()`; the `capabilities` input of `decideClientSessionOpen` keeps its meaning, so the decision matrix is unchanged, and a host that reports `mcpServers: false` still degrades to "no remote memory" instead of failing the open. Typography comes from `theme.fontSize` (`typographyFromHostSizes` + `useHostTypography(theme)`), and `client/web.ts` is deleted — no `client/` module reads `localStorage` any more. `requirements.paseo` rises `>=0.20.0` → `>=0.21.1`, the dev pin moves to `^0.21.1`. Evidence: typecheck exit 0, **12 files / 123 tests**. Not verified live: no reload, so the typography was not seen on screen.
- **0.19.0** — The memory hosts became a **workspace panel** (new functionality, so the minor digit moved: 0.18.2 → 0.19.0), lock-step with memory-flash 0.19.0. `addWorkspacePanel` registers `hosts` with a `params` zod schema (`connection`, optional, flat and non-empty), an `identity(params)` key (`connection ?? "all"`) so each saved host keeps its own tab while re-opening one retargets it in place, `minWidth: 320`, and `tab.setTitle` naming the tab after the host it shows ("Memory · office", the static title when the param is gone or the host was removed). A new agent-context Command Center item, **"Open memory hosts beside this agent"**, opens the panel through `workspaceLayout.open(…, { placement: { type: "beside" } })` — a refused open is re-thrown with a readable message rather than swallowed. The connections surface now takes an optional `focusedConnectionId`: the panel shows that host only, the screen keeps listing all of them, so the sidebar row, the global Command Center item and the settings screen are unchanged. **`requirements.paseo` rises `>=0.17.0` → `>=0.20.0`**: `params` schemas, `identity`, `tab.setTitle`, `minWidth` and the `workspaceLayout` handle are 0.20.0 API. No RPC name, settings key or `connections.json` field changed. Evidence: typecheck exit 0, **12 files / 123 tests** (was 10 / 108).
- **0.18.2** — Paseo **0.20.0** compatibility pass, lock-step with memory-flash 0.18.2 (patch; no new functionality). The 0.19.2 → 0.20.0 SDK declarations add no `@deprecated` mark and keep every symbol the client compiles against (`addHook`, `registerSettings`, `server.handle`, `addScreen`, `addSidebarHeaderItem`, `addSettingsScreen`, `SettingsSection`, `usePaseo` / `useRpc` / `useSettings`, `paseo.agents.ref()`), so **no client code changed**: the new 0.20 surface (actions/keybindings, composer pill items, panel `params` schemas with `identity`, `tab.setTitle`, `<AgentChat>` / `<HtmlFrame>`, Command Center sub-lists) is opt-in and unused, the unified `openExternalUrl` policy does not apply (no external link is opened), and the reserved `paseo.*` label rules do not reach a plugin that only reads labels. The reverse review re-checked the probe, `connections.json` handling and every session-open branch and found no defect worth a change; two observations are recorded in `__doc.md` §24.2. Evidence: typecheck exit 0, **10 files / 108 tests**; the plugin stays `disabled` on this host, so nothing was verified live.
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
