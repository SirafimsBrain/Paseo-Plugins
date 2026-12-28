# Compatibility — paseo-host-sync

## Verified

| Paseo | Date | SDK | Result |
| ----- | ---- | --- | ------ |
| 0.23.0 | 2026-12-28 | `@getpaseo/plugin ^0.23.0` | Compatible — pin-only pass (0.6.7): no server entry and no RPC, so the 0.23.0 RPC-permission change cannot reach it; SDK diff additive, no deprecated API in use; typecheck and 43 tests pass |
| 0.22.2 | 2026-12-21 | `@getpaseo/plugin ^0.22.2` | Compatible — 0.22.0 breaking-change migration (0.6.6): orchestration prompts use `paseo_subscribe_agent` and `subscribe:true` instead of the removed `notifyOnFinish`; `requirements.paseo >=0.22.0`; typecheck and 43 tests pass |
| 0.21.2 | 2026-12-13 | `@getpaseo/plugin ^0.21.2` | Compatible — pin-only release (0.6.3): typecheck and 36 tests pass; SDK diff is `package.json` only (zod peer 4.6.7) |
| 0.19.0 | 2026-12-03 | `@getpaseo/plugin ^0.19.0` | Compatible — typecheck and unit tests pass |
| 0.20.0 | 2026-12-07 | `@getpaseo/plugin ^0.20.0` | Compatible — typecheck and 13 tests pass; pin-only release (0.1.1) |
| 0.20.0 | 2026-12-07 | `@getpaseo/plugin ^0.20.0` | Compatible — per-host tabs (0.2.0): typecheck and 17 tests pass |
| 0.20.0 | 2026-12-07 | `@getpaseo/plugin ^0.20.0` | Compatible — remote orchestration + per-server refresh (0.3.0): typecheck and 26 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — compact orchestration blocks, agent dropdown, insertion fallback (0.3.1): typecheck and 28 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — agent list via app host connection (0.3.2): typecheck and 28 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — preflight one check + hard stop in prompt blocks (0.3.3): typecheck and 29 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — one-instruction blocks + multi-agent fan-out (0.4.0): typecheck and 29 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — new-agent target insertion (0.5.0): typecheck and 31 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — self-host/one-preflight/payload-scope guards (0.5.1): typecheck and 31 tests pass |
| 0.20.0 | 2026-12-08 | `@getpaseo/plugin ^0.20.0` | Compatible — compact 4-line blocks + agent rules button (0.6.0): typecheck and 36 tests pass |
| 0.21.1 | 2026-12-11 | `@getpaseo/plugin ^0.21.1` | Compatible — pin-only release (0.6.1): typecheck and 36 tests pass |
| 0.21.1 | 2026-12-11 | `@getpaseo/plugin ^0.21.1` | Compatible — typography from `theme.fontSize` (0.6.2): typecheck and 36 tests pass |

## Plugin 0.6.6 — Paseo 0.22.0–0.22.2 pass (2026-12-21)

Patch release (0.6.5 → 0.6.6): prompt-text compatibility fix, SDK pin and `requirements.paseo`.
Releases checked: [0.22.0](https://github.com/getpaseo/paseo/releases/tag/v0.22.0),
[0.22.1](https://github.com/getpaseo/paseo/releases/tag/v0.22.1),
[0.22.2](https://github.com/getpaseo/paseo/releases/tag/v0.22.2).

- **The breaking change that reached this plugin.** 0.22.0 replaced `notifyOnFinish` on Paseo's MCP
  tools `create_agent` and `send_agent_prompt` with durable agent subscriptions — `subscribe_agent`,
  `unsubscribe_agent`, `list_agent_subscriptions` — and explicit `detached` and `subscribe`
  options on `create_agent`. Because this plugin inserts agent instructions that name those tools,
  every inserted/copied block would have told the orchestrating agent to pass a removed option.
  All four builders in `shared/orchestration-prompt.ts` now emit the 0.22.0 surface:
  `paseo_send_agent_prompt({serverId, agentId, prompt:<text after --->}) →
  paseo_subscribe_agent({serverId, agentId})` for the server, existing-agent and fan-out blocks, and
  `paseo_create_agent({..., initialPrompt:<text after --->, subscribe:true})` for the new-agent block.
  `requirements.paseo` rises from `>=0.19.0` to `>=0.22.0`; `requirements.app` stays `>=0.19.0`.
- **SDK `@getpaseo/plugin` `0.21.2 → 0.22.2`**: opt-in additions only (`addSidebarFooterIcon`,
  the `workspace.archive.before` check hook, `PluginUsageSource.locatorEnvKeys`, ACP options) and
  nullable workspace project fields the plugin does not read; same twenty-three `@deprecated`
  marks, none used. 0.22.1 fixed `zod-aot` type errors of plugins built against 0.22.0.
- **Block sizes stay within the existing limits** (server < 700, new-agent < 900, fan-out rule
  line one line). Tests assert the new payload shapes and that no block contains `notifyOnFinish`.
- Evidence: `npm run typecheck` exit 0; `npm test` — **3 files / 43 tests** pass. Not verified live:
  no 0.22.x window was opened, so the inserted blocks were reviewed as text and tests, not run
  against a live remote host.

## Plugin 0.6.2 — typography from `theme.fontSize` (2026-12-11)

Patch release (0.6.1 → 0.6.2): one internal change. No panel field, prompt text, RPC or
`requirements` value moved.

`shared/host-fonts.ts` no longer rebuilds the scale from `@paseo:app-settings` in web
`localStorage`: `typographyFromHostSizes(theme.fontSize)` takes the sizes Paseo already scaled
(0.21.1), and `useHostTypography(theme)` memoizes it per `theme.fontSize` reference. `client/web.ts`
is deleted, so no `client/` module reads page storage any more, and the panel scales correctly on a
native client as well.

Consequences: UI text inherits the host's `--paseo-ui-font` rule (the theme carries no font
families), monospace text falls back to its own `"monospace"` stack, and a host older than 0.21.1
falls back to the default sizes, so `requirements.paseo` stays `>=0.19.0`.

Evidence: `npm run typecheck` exit 0 against SDK 0.21.1; `npm test` — **3 files / 36 tests**. Not
verified live: the panel was not opened in a 0.21.1 window for this pass.

## Plugin 0.6.1 — Paseo 0.21.1 pass (2026-12-11)

Patch release (0.6.0 → 0.6.1): the dev pin and documentation only. No source file changed, no
panel field, prompt text, RPC or `requirements` value moved.

The 0.20.0 → 0.21.1 declarations add, for this plugin, only opt-in surface it does not use: a
sidebar-view controller (`client.sidebarView`), `addChatFooterItem`, `client/ui` `ProjectIcon`,
`PluginTheme.fontSize` with host-scaled sizes, a `waiting` value on `WorkspaceIndicator`, the
required `notifications` field on `AgentToolContext`, a read-only `capabilities` object on the
session-open request, a `suppressed` notification result, and a subscription handler that may
return a cleanup function. `addWorkspacePanel` (with `locations`, `params`, `identity`,
`minWidth`), `useHosts`, `usePaseo().hosts.list/add/remove`, `useWorkspaceLayout`, `useComposers`
and `copyText` are unchanged, and no `@deprecated` mark was added. This plugin has no server entry,
so the server-side additions cannot reach it.

Evidence: `npm run typecheck` exit 0 against SDK 0.21.1; `npm test` — **3 files / 36 tests**. Not
verified live: the panel was not opened in a 0.21.1 window for this pass.

## Plugin 0.6.0 — compact 4-line blocks and agent rules (2026-12-08)

Minor release (0.5.2 → 0.6.0: the header **Copy agent rules** button is new functionality;
no API, dependency or `requirements` change). Prompt text only, plus that button:

| Builder | 0.5.2 | 0.6.0 |
| --- | --- | --- |
| server target | ~1.4k chars / 5 lines | 584 chars / 4 lines |
| existing agent | ~1.5k chars / 5 lines | 705 chars / 4 lines |
| new agent | ~1.7k chars / 5 lines | 822 chars / 4 lines |
| fan-out (2 targets) | ~1.9k chars / 7 lines | 640 chars / 6 lines |

The style now matches the official one-instruction workflows
(`paseo.sh/docs/orchestration-workflows`). Guards kept, each as one clause: exact ids and
`serverId` in every call, payload boundary after `---` ("never this instruction, never a
summary of it"), self-host guard, and a hard stop that also carries the conditional
`paseo_list_hosts` identity retry. `AGENT_HANDLING_RULES` (573 chars) is copied, never
inserted, and carries no ids and no divider. Evidence: typecheck + 36 tests. Not verified
live (panel render, clipboard). Detail in `__doc.md` §21.

## Plugin 0.5.1 — no-guessing guards (2026-12-08)

Patch release (0.5.0 → 0.5.1, third digit +1: prompt-text fix; no API or `requirements`
change). All blocks add three guards from live observation: self-host (receiver already on
the target host works locally instead of hunting a destination), one-preflight-only
(`paseo_list_hosts` is the sole check — no config exploration), and payload scope (remote
prompt = exactly the text after `Task:`, never the block or a paraphrase). Evidence:
typecheck + 31 tests. Detail in `__doc.md` §19.

## Plugin 0.5.0 — new-agent target insertion (2026-12-08)

Minor release (0.4.0 → 0.5.0: new functionality; no `requirements` change, no new SDK
APIs). **Insert new-agent target / Copy new-agent target** buttons on each server row emit
a 4-line block encoding Paseo's remote-creation contract (workspace + explicit
provider/model from the destination host's profiles, ordered `paseo_list_hosts →
paseo_list_workspaces → paseo_list_profiles → paseo_create_agent`, report the new agentId,
shared hard stop). Evidence: typecheck + 31 tests. Detail in `__doc.md` §18.

## Plugin 0.4.0 — one-instruction blocks and multi-agent fan-out (2026-12-08)

Minor release (0.3.3 → 0.4.0: new fan-out functionality; no `requirements` change, no new
SDK APIs). Inserted blocks follow the official one-instruction workflow style: 3 lines
(target / rule / `Task:`), ~600–740 chars; the rule line carries preflight, the
daemon-reported serverId, the exact tool chain and the hard stop against connectivity
research and SSH fallback. `formatPaseoRemoteAgentsPrompt` + "Insert all / Copy all"
buttons send one instruction to every agent on a server. Evidence: typecheck + 29 tests.
Detail in `__doc.md` §17.

## Plugin 0.3.3 — preflight is one check and a hard stop (2026-12-08)

Patch release (0.3.2 → 0.3.3, third digit +1: prompt-text fix; no API or `requirements`
change). Inserted orchestration blocks stop over-claiming registration, resolve the host
by serverId or label via `paseo_list_hosts` and use the daemon-reported serverId
afterwards, and carry a shared stop rule: failed preflight = one-line report and STOP,
explicitly forbidding the SSH/port/host-repair/retry investigation observed in practice.
Evidence: typecheck + 29 tests. Detail in `__doc.md` §16.

## Plugin 0.3.2 — agent list via the app's own host connection (2026-12-08)

Patch release (0.3.1 → 0.3.2, third digit +1: fix; no `requirements` change). Adds one
adopted API: `getPaseoClient(serverId)` from `@getpaseo/plugin/client` — the app's own
borrowed host connection, tried before the daemon route `paseo.hosts.client(serverId)`
for `agents.list`. Fixes the observed `host_unknown`/"(0)" report on a host the app was
connected to while its daemon registration was offline (`SERVER=(null)` in `paseo host
ls`). Error UX: "(unavailable)" header, no empty-state text beside an error, combined
`app connection: …; daemon route: …` message. Evidence: typecheck + 28 tests; daemon
state verified read-only via CLI; live panel click not re-verified. Detail in `__doc.md` §15.

## Plugin 0.3.1 — compact orchestration blocks, agent dropdown, insertion fallback (2026-12-08)

Patch release (0.3.0 → 0.3.1, third digit +1: regression fixes and reshaping of the 0.3.0
functionality; no new capability, no `requirements` change). Prompt formatters in
`shared/orchestration-prompt.ts` emit compact unambiguous blocks (JSON payload sections
removed; display values sanitized to one quoted line). `activeRemoteAgents` sorts by most
recent activity. The agent list is a collapsible per-server dropdown in the panel. Any
composer-insertion failure falls back to a clipboard copy with an explanatory toast; the
used Paseo APIs are unchanged from 0.3.0 (`useComposers`, `PluginComposer.insertText`/
`focus`, `paseo.hosts.client(serverId).agents.list`, `dispose`). Evidence: typecheck +
**3 files / 28 tests**; live rendered-panel clicks and a real insertion not re-verified in
this pass. Detail in `__doc.md` §14.

## Plugin 0.3.0 — remote orchestration + per-server refresh (2026-12-07)

Minor release (0.2.0 → 0.3.0, second digit +1: new functionality). `requirements` stay
`{ "paseo": ">=0.19.0", "app": ">=0.19.0" }`. The development pin remains `@getpaseo/plugin ^0.20.0`.
Adopted Paseo APIs verified against installed 0.20.0 SDK + online connected host:

| API | Use |
| --- | --- |
| `useComposers({ focused: true })` | find active composer without creating/sending |
| `PluginComposer.insertText` | insert full English orchestration target at cursor; preserve existing prompt; replace current selection per Paseo semantics |
| `PluginComposer.focus` | focus inserted composer; rejection reported |
| `paseo.hosts.client(serverId)` | remote Paseo API; no direct hosts.json access |
| `PaseoApi.agents.list()` | list remote agents; `FetchAgentsEntry.agent` snapshots |
| `PaseoApi.dispose()` | release remote API/channel acquired per refresh |

Remote query key `["paseo-host-sync", host.id, "remote-agents", serverId]`; one query per
unique server; per-server refetch; `staleTime=0`, `retry=1`. No remote mutation and no SSH.
Rendered panel clicks and actual composer insertion are not verified in this pass; read-only
remote `agents.list()` was verified. Live checks in `__doc.md` §13.6.

## Plugin 0.2.0 — panel params, one tab per host (2026-12-07)

Minor release (0.1.1 → 0.2.0, second digit +1: new functionality). Three 0.20.0 panel surfaces are
now used; `requirements` stay `{ "paseo": ">=0.19.0", "app": ">=0.19.0" }` because the panel API
these use is 0.20.0's client side only and the plugin's own floor is still the workspace panel.

| Adopted | Where |
| --- | --- |
| `params` schema + `identity` | `shared/panel.ts`; one tab per `serverId`, one for the whole registry |
| `tab.setTitle` | a host tab is named after its host once the registry answers |
| `minWidth: 460` | the four-column table in the Explorer |
| `useWorkspaceLayout(workspaceId)` | *Open in its own tab* on a row, which is the caller that supplies `params.host` |

`PluginWorkspacePanelProps.openScreen` (the fourth recorded item) is **not** adopted: it opens a
plugin screen, and **Settings → Hosts** is host UI rather than a plugin screen. This plugin
registers no screen, so there is nothing for an id to point at.

## Plugin 0.1.1 — Paseo 0.20.0 pass (2026-12-07)

Patch release: the development pin moved to `^0.20.0` and the compatibility note was rewritten.
`requirements` stay `{ "paseo": ">=0.19.0", "app": ">=0.19.0" }`, because nothing 0.20.0-only is
adopted. The declaration diff is additive and adds no `@deprecated` mark; every symbol the panel
compiles against (`addWorkspacePanel` with `locations`, panel props `theme` / `host` / `layout`,
`useHosts`, `usePaseo().hosts.list/add/remove`, React Native primitives and `client/ui`'s
`ScrollView` / `TextInput` / `copyText` / `useToast`) kept its shape.

| 0.20.0 addition | Status here |
| --- | --- |
| panel `params` schemas, `identity(params)` | unused: one panel per workspace is the intended shape |
| `tab.setTitle` | unused (recorded: a per-host tab would name itself after the host) |
| `minWidth` | unused (recorded: the Explorer location would benefit) |
| `PluginWorkspacePanelProps.openScreen` | unused (recorded: jump from a row to Settings → Hosts) |
| actions / keybindings, composer pills, `<AgentChat>` / `<HtmlFrame>` | not applicable to a read/reconcile panel |
| `openExternalUrl` unified policy | the panel opens no external URL; **Copy id** uses `copyText` |

Evidence: `npm run typecheck` exit 0 against 0.20.0; `npm test` — 1 file / 13 tests pass. Not verified
live: no daemon reload and no 0.20.0 window in this pass, so the panel's rendering (including the
copy/register flows) rests on the earlier 0.19.0 verification.

## Requirement

```json
{ "requirements": { "paseo": ">=0.19.0", "app": ">=0.19.0" } }
```

The floor is an API promise, not a record of the newest host tested. The plugin needs:

- `paseo.hosts.list/add/remove` on the SDK exposed to `usePaseo()` (connected hosts), so the
  daemon registry can be read and written without touching `hosts.json`;
- `useHosts()` for the app's connection list;
- `addWorkspacePanel({ locations: ["workspace", "explorer"] })`;
- `copyText` and `useToast` from `@getpaseo/plugin/client/ui`.

Paseo enforces the manifest floor before a plugin loads, so an older host refuses the
plugin instead of failing inside the panel.

## SDK surface used

| API | Kind | Notes |
| --- | ---- | ----- |
| `useHosts()` | client hook | Live app-known hosts (`serverId`, `label`, `status`) |
| `usePaseo().hosts.list()` | SDK call | Daemon registry; returns `{ self, hosts }` |
| `usePaseo().hosts.add()` | SDK call | `{ connection, label? }` |
| `usePaseo().hosts.remove()` | SDK call | `registrationId` |
| `addWorkspacePanel` | client contribution | `workspace` + `explorer` locations |
| `copyText`, `useToast`, `ScrollView`, `TextInput` | `client/ui` | Panel UI |
| `@tanstack/react-query` | host-supplied | Registry query and mutations |

No deprecated API is used: the panel takes no `context` prop and opens no other plugin
surface, so the 0.19.0 `openPanel` deprecation does not apply.

## Host API notes

- `hosts.list()` returns registrations with a nullable `serverId` (unknown until the daemon
  reaches the destination) and a nullable `label`; `HostSummary.source` carries
  `{ id, key }`, where `key` is the connection target's own key.
- Registrations are addressed by `registrationId`, not by `serverId` — removal therefore
  works for a registration that never connected.
- Invalid connection syntax fails without saving; a valid but unreachable target is saved
  and retried by the daemon, which is why a registration can be created before the host is
  online.

## Not covered

- No verification against a Paseo version below 0.19.0 is possible: the connected-host API
  does not exist there.
- UI behaviour (panel rendering, clipboard, toasts) was not exercised in a running app for
  0.1.0; only the typecheck and the pure-logic tests were run.
