# Status — command-center

Current: plugin **0.15.7**, `requirements.paseo >=0.17.0`, `@getpaseo/plugin ^0.20.0` +
`@getpaseo/client ^0.19.0`, verified against **Paseo 0.19.0 (2026-12-03)** — **compatible**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible; additive-only SDK diff and no deprecated API in use. The API 0.19.0
 deprecates (`openPanel`) was never called here — the five Command Center items use
`openScreen`.

## Release notes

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
