# Status — command-center

Current: plugin **0.18.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0` +
`@getpaseo/client ^0.23.0`, verified against **Paseo 0.23.0 (2026-12-28)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

**Paseo 0.23.0 API adoption (0.18.0):** explicit `daemon.read`/`automation.manage` permissions on read-only and schedule RPCs; `server.dataDir` storage with one-time migration; hooks use `server.paseo` so background metadata writes outlive caller-scoped handlers; accent button text uses `theme.colors.accentForeground`. `requirements.paseo` moves to `>=0.23.0`. Evidence: typecheck exit 0; `npm test` — 24 files / 222 tests pass. Not verified live.

Compatible; additive-only SDK diff and no deprecated API in use. The API 0.19.0
 deprecates (`openPanel`) was never called here — the five Command Center items use
`openScreen`.

## Release notes

- **0.17.3** — Paseo **0.23.0** pass (third digit +1: pins, lockfile and documentation only; no source file changed). The 0.22.2 → 0.23.0 SDK diff is additive for every surface this plugin uses, the `@deprecated` set is unchanged and none is used. Plugin RPCs and subscriptions now require `daemon.manage` by default on protected hosts and the handler's `paseo` is caller-scoped; the `command-center.*` RPCs and `eventsStream` declare no `permissions`, so the default applies and the owner keeps access. New 0.23.0 surface (`addCodeBlockRenderer`, `addMarkdownMatcher`, `theme.appearance`, `server.dataDir`/`server.paseo`, `access.*` hooks) is opt-in and unused. Suggestions recorded: `automation.manage` on scheduler RPCs, `daemon.read` on read-only RPCs, `server.dataDir` for plugin data. Evidence: typecheck exit 0, **24 files / 222 tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.
- **0.17.2** — Paseo **0.22.0–0.22.2** pass (third digit +1: pin, documentation and one bugfix). **The bugfix:** `server/daemon-connection.ts` dialled `ws://0.0.0.0:<port>/ws` when `daemon.listen` used a wildcard address; it now maps `0.0.0.0`/`*` to `127.0.0.1` and `[::]` to `[::1]`, so the scheduler bridge connects on macOS and Windows too (on Linux the wildcard happened to work). SDK diff `0.21.2 → 0.22.2`: additive (`inspectWorkspaceArchive`, `unarchiveAgent`, `archiveProviderSubagents`, `removeProject` options, `ProjectRemoveBlockedError`, `legacyLocalCredential` replacing `localCredential` on `DaemonClient` options — the bridge passes neither), no deprecated API in use; the 0.22.0 MCP `notifyOnFinish` removal does not reach this plugin. Evidence: typecheck exit 0 (both packages at 0.22.2), **24 files / 222 tests** pass (new `tests/daemon-connection.test.ts` covers wildcard, explicit and default listen addresses). Not verified live: no 0.22.x window was opened.
- **0.17.1** — Paseo **0.21.2** pass (third digit +1: one defect fixed, pin and documentation). **The defect:** the `eventsStream` handler was still `async` and awaited its first push; since 0.21 an `async` subscription handler that resolves to `undefined` closes the subscription, so the live feed — History and Schedules tabs, dashboard, workspace badge, agent panel and chat footer — would have stopped refreshing after the first snapshot. It is now synchronous, pushes the first snapshot without awaiting, keeps the abort listener and returns its stop function. The 0.21.2 SDK diff is `package.json` only (declarations byte-identical, same twenty-three `@deprecated` marks), and the exact zod peer moves to 4.6.7, so the dev pin follows. Evidence: typecheck exit 0 (both packages at 0.21.2), **23 files / 219 tests** pass. Not verified live: this machine runs daemon 0.20.3.
- **0.17.0** — the 0.21.1 proposals, implemented (second digit +1: the chat footer is new functionality). **A chat footer item** (`addChatFooterItem`): one row under an agent's transcript shows the latest run that targeted that agent — command name, ok/failed, time — and opens the History tab; nothing renders for an agent Command Center never touched, and the row follows the live event feed. Typography now comes from `theme.fontSize`, so `client/web.ts` and the `localStorage` read are gone; `agent.open.before` takes `request.capabilities.mcpServers` instead of a per-open `agents.ref(id).refresh()`. `requirements.paseo` rises to `>=0.21.1`. `tests/host-fonts.test.ts` now pins `typographyFromHostSizes`. Evidence: typecheck exit 0, **23 files / 219 tests**. Not verified live: no reload, and the footer was not rendered in a running chat.
- **0.16.1** — Paseo **0.21.1** compatibility pass (third digit +1: no new capability; pins, one test fix). The 0.20.0 → 0.21.1 declarations add **no new `@deprecated` mark** and leave every symbol this plugin uses unchanged; the new surface (sidebar-view controller, chat footer items, `ProjectIcon`, `PluginTheme.fontSize`, a `waiting` indicator, notifications from agent tools, `suppressed` notification results) is opt-in and unused. Two fields now arrive on objects the plugin already handles: the read-only `capabilities` on the session-open request (echoed unchanged, accepted by the 0.21.1 host) and the required `notifications` on `AgentToolContext` (supplied by the agent-tool test fake). Both dev pins moved together to `^0.21.1`; the SDK names `@getpaseo/client@0.21.1` as an exact peer. Evidence: typecheck exit 0, **23 files / 221 tests**.
- **0.16.0** — the 0.20.0 recommendations the review recorded (second digit +1: new functionality, one release). **Actions and keybindings:** *Open the Command Center library* and *Open the Command Center history* are `client.addAction` contributions in the `workspace` context, and the library has `Mod+Shift+K` through `client.addKeybinding` — rebindable in Settings → Shortcuts, where the host lists the plugin's actions. **The library as a workspace panel:** `addWorkspacePanel` registers `command-center-library` with `params: { view, q }`, `identity = view` and `minWidth: 480`, rendering the same `CommandCenterSurface` the screen renders. The workspace-scoped entrances (the *Open Command Center (this workspace)* row, `open-library`, `open-history`, `Mod+Shift+K`) open it **beside** the agent through `workspaceLayout.open`, with `openScreen` kept as the fallback; `view` picks the tab and `q` seeds the search box (`initialQuery`), so a new search retargets the tab instead of adding one. The screen is not replaced: a global context and `/cc` have no workspace to place a panel in. `minWidth: 380` on the agent panel. The Claude Code requirement is stated as a capability, not a version — nothing here reads or pins a Claude Code release. Evidence: typecheck exit 0, **23 files / 221 tests** pass (22 / 215 before; `tests/library-panel.test.ts` pins the schema, identity, title and param mapping). Not verified live: neither the keybinding nor the panel was seen in a running 0.20.0 app.
- **0.15.7** — Paseo **0.20.0** compatibility pass (third digit +1: pins and documentation; no behaviour changed). The 0.19.2 → 0.20.0 declaration diff is additive for every symbol this plugin compiles against (`addHook`, `registerSettings`, `server.handle`, `defineSubscription`/`defineAgentTool`, `addScreen`, `addSidebarHeaderItem`, `addAgentPanel`, `addWorkspaceRowBadgeItem`, `addComposerItem`, `addSlashCommand`, `addAttachmentSource`, `addSettingsScreen`, `workspaceLayout.open`, `usePaseo`/`useRpc`/`useSettings`) and adds **no new `@deprecated` mark**; nothing migrated and nothing was deprecated in use (the five Command Center items use `openScreen`, the panels are registrations, the agent panel and workspace badge are contributions). The 0.20 surface it does not use — actions/keybindings, composer pill items, panel `params` schemas with `identity` and `tab.setTitle`, `minWidth`, `<AgentChat>` / `<HtmlFrame>`, Command Center sub-lists — is opt-in. **One install-level finding:** `@getpaseo/plugin@0.20.0` declares `@getpaseo/client@0.20.0` as a **peer**, so bumping only the plugin fails `npm install` with `ERESOLVE`; both pins moved together. Recorded, not coded: 0.20.0's breaking change needs **Claude Code ≥ 2.1.326** for any Claude agent with MCP servers, including agents a prompt command creates from its stored provider config. Evidence: typecheck exit 0 (both `@getpaseo/plugin` and `@getpaseo/client` at 0.20.0), **22 files / 215 tests** pass, unchanged.
- **0.15.6** — the Paseo 0.19.0 recommendations, implemented (second digit +1: new
  functionality). `skipUntrustedWorkspaces` (default **on**) withholds
  `command_center_run` and the launch-only MCP servers from an agent in a workspace
  Paseo marks `untrusted`; the flag is recorded by a ledger (`server/untrusted.ts`)
  from the lifecycle snapshots, because 0.19.0 does not put it on the agent hooks.
  Run history now reports `queued` per agent (`agents.ref(id).queue.list()`, at most 15
  entries from the last hour, 1.5 s each) and shows `· N queued`; the model picker uses
  Paseo's `ProviderIcon` in the selector and in the provider groups; and following a
  run from the history opens the agent **beside** the Command Center instead of
  replacing it. `requirements.app` `>=0.19.0`. Tests: 22 files / 215 tests.
- **0.14.6** — the Paseo 0.19.0 verification release (third digit +1): both SDK pins move
   to `^0.19.0`; the 0.18.1 → 0.19.0 diff, the deprecated-set comparison and the test
   evidence are recorded in [`__compatibility.md`](./__compatibility.md) and
   [`__doc.md`](./__doc.md) §26. No code change, no behaviour change, no deprecated API
   found. The floor stays `>=0.17.0` because nothing newer is adopted.
- **0.14.5** — the Paseo 0.18.1 verification release (third digit +1): both SDK pins
  move to `^0.18.1`; the 0.17.1 → 0.18.1 diff, the byte-identical nine `schedule*`
  methods and the deprecated-set comparison are recorded in
  [`__compatibility.md`](./__compatibility.md) and [`__doc.md`](./__doc.md) §25. No code
  change, no behaviour change, no deprecated API found.
- **0.14.4** — adopts 0.17's `appendSystemPrompt` (provenance instructions) and
  `focusHost` (history target links), hence the raised floor, and adds an agent panel and
  a workspace row badge.
- **0.13.4** — the 0.17.1 verification release.
- **0.13.3** — fixed a session-open result that failed every prompt.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
