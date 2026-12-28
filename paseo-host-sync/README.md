# paseo-host-sync

A Paseo plugin that shows, side by side, the hosts the Paseo app knows and the hosts
the Paseo daemon has registered — and lets you close the gap in either direction.

Paseo keeps **two independent host lists**:

| List | Where it lives | Who reads it |
| ---- | -------------- | ------------ |
| App connection list | Paseo Desktop local storage (`@paseo:daemon-registry`) | The app UI; `useHosts()` in plugins |
| Daemon host registry | `$PASEO_HOME/hosts.json` | The daemon and its agent tools (`paseo_list_hosts`, `paseo host ls`) |

Adding a host in Paseo's settings writes only to the first list. The second one is the
registry an agent uses for orchestration, so it stays empty until the same destination
is added with `paseo host add`. This plugin makes that gap visible and fixes it without
leaving the app.

## Features

- **Host sync panel** — a workspace panel ("Paseo host sync") available in the right-hand
  tab strip (`workspace`) and in the Explorer panel (`explorer`), so it is reachable for
  every project and every workspace.
- **One row per host** with the app label, the daemon `serverId`, and a state badge:
  *Registered*, *Not registered* (app only) or *Registry only* (daemon only).
- **Copy id** — copies the host's `serverId` to the clipboard, the identifier an agent
  needs for `paseo_list_hosts` results and MCP calls.
- **Insert server target** — inserts a compact English instruction into the active Paseo
  composer (falling back to the clipboard when no composer is focused or insertion is
  refused). One target line, one rule line, `---`, `Task:`: exact `serverId`, the
  `paseo_list_agents` → `paseo_send_agent_prompt` chain with `serverId` in every call, the
  payload boundary (only the text after `---` reaches the remote agent), a self-host guard
  and a hard stop on a real Paseo error. No SSH, no local fallback, no invented ids.
  Insertion does not send the prompt.
- **Copy agent rules** — a header button (before **Refresh**) that copies, without
  inserting, a 4-line reminder for the orchestrating agent: remote agents are weak and
  need explicit step-by-step prompts, they must be monitored and corrected instead of
  trusted, and an agent whose work drifts from the expected result should be interrupted
  and replaced by a fresh agent for the unfinished part rather than waited on.
- **Available remote agents** — a collapsible dropdown on every registered server with a
  non-null `serverId`, listing remote agent id, title, status, provider/model, remote
  `workspaceId`, and `cwd`, most recently active first. Insert/Copy per agent, and
  **Insert all / Copy all** to fan one instruction out to every agent on the server.
  Agents are read through the app's own connection to the host first (so a host the app is
  using shows its agents even when the daemon-side registry route is offline), falling back
  to the daemon route. Archived agents are omitted; closed agents remain listed because
  Paseo can resume them.
- **New-agent target** — **Insert new-agent target** / **Copy new-agent target** on each
  server row insert a 4-line instruction that makes the receiving agent CREATE a new
  remote agent with Paseo's documented creation contract (destination workspace + explicit
  provider/model from that host's profiles, ordered tool steps, report the new agentId,
  hard stop on unreachable host) — no guessing, no connectivity research.
- **Insert** (per agent) — inserts the same 4-line shape for one existing remote agent:
  exact `serverId` and full `agentId`, the `paseo_get_agent_status` →
  `paseo_send_agent_prompt({serverId, agentId, ...})` chain with that pair in every call,
  never create or swap the agent, no SSH/local fallback, real Paseo error handling. If the
  composer cannot accept the insertion, the block is copied to the clipboard instead.
- **Copy** (per agent) — copies the same compact agent-orchestration block to the
  clipboard, not only a bare agent id.
- **Register** — for a host that exists only in the app. The panel opens a connection
  field prefilled with a guess (`ssh://<host-key>`) and a label field, then writes the
  registration to the daemon registry.
- **Remove** — for a registration that has no host in the app any more. Two-step confirm;
  nothing is removed on the first press.
- **Refresh** — global registry refresh plus a **Refresh** button on every server row.
  Per-server refresh refetches registration/connection/status information and independently
  refetches agents for that `serverId`; servers without `serverId` refresh registration only.
- **Host typography** — text sizes follow Settings → Appearance and a configured interface
  font is applied.

## How it works

The panel reads both lists and pairs them:

1. the app list comes from `useHosts()`, a live hook, so a host added in the settings
   appears without reopening the panel;
2. the daemon registry is read with `paseo.hosts.list()` — the daemon's own API — instead
   of parsing `hosts.json`, because the daemon owns that file and validates its content;
3. `shared/host-sync.ts` pairs the two by `serverId`, then by the registration's source key
   against the identity derived from the app's `serverId` (`srv_build_box` → `build-box`),
   then by label. Leftover app hosts are *not registered*; leftover registrations are
   *registry only*.

Registering calls `paseo.hosts.add({ connection, label })` and removing calls
`paseo.hosts.remove(registrationId)`. Both are followed by a refetch of the registry.

Technical detail, including why the connection string has to be confirmed by hand:
[`__doc.md`](./__doc.md).

## Install

```bash
paseo plugin add https://github.com/SirafimsBrain/Paseo-Plugins.git:paseo-host-sync
```

Every import in this plugin is supplied by Paseo itself, so there is no install-time build
step and no registry access requirement. Updates: `paseo plugin update paseo-host-sync`.

## Requirements

- Paseo `>=0.19.0` (`paseo-plugin.json`). The floor comes from the SDK: the daemon-side
  host registry API (`paseo.hosts.list/add/remove`), connected-host transport, remote
  `paseo.hosts.client(serverId).agents.list()`, `useComposers`, and `PluginComposer.insertText`.
- `requirements.app >=0.19.0` for the panel, host picker, and composer insertion behaviour.
- Verified against Paseo **0.23.0**, SDK `@getpaseo/plugin ^0.23.0`;
  `npm run typecheck` and `npm test` (**43 tests**) pass. Paseo remote `agents.list()`
  was also checked read-only against an online connected host.

## Version 0.6.5 — copy/insert only the daemon-reported serverId (2026-12-16)

Target copying and insertion (`Copy id`, server target, new-agent target, per-agent and
fan-out blocks) now use the registration's daemon-reported `serverId`; previously they used
the app-side id, which `paseo_list_hosts` does not report while the daemon has not reached
the host. Copy/insert buttons are hidden when no enabled, online registration provides that
id, and the row says why. The agent dropdown can still list agents via the app connection.

## Version 0.6.4 — broken daemon registration made visible and fixable (2026-12-16)

Live failure: the registration of `pbx.cloud31` had been created with the guessed target
`ssh://tucfpevzzm9i` (derived from the opaque app server id `srv_tucfpevzZM9i`), so the
daemon route stayed `offline` with `serverId=null` while the panel still showed a green
**Registered** badge and the app connection listed the remote agents. The inserted
orchestration block then failed with `host_unknown` / `host_offline`. Fixes:

- **Register prefill** derives the ssh target from the host label, not the app server id
  (`pbx.cloud31` → `ssh://pbx.cloud31`; dots are kept).
- A matched registration that is disabled or not online is flagged: the badge reads
  `Registered · offline` (or the real status), the row explains the daemon-route state and
  the target it dials, and a warning banner says that the app can list agents while agents
  cannot send tasks to the host.
- **Remove** is now also offered for such a broken matched registration. Removing it turns
  the row back into *Not registered*, so the host can be registered again with the correct
  connection.

## Version 0.6.0 — compact 4-line blocks and remote-agent rules (2026-12-08)

Prompt text was the main complaint of live use: a 5-line block of ~1.4–1.7k characters per
insertion clogged the composer and blurred when several remote agents were orchestrated at
once. Following the one-instruction style of
[paseo.sh/docs/orchestration-workflows](https://paseo.sh/docs/orchestration-workflows),
every block is now a 4-line instruction — target line, one rule line, `---`, `Task:` — at
**584** characters (server), **705** (existing agent) and **822** (new agent), with a
two-agent fan-out at **640** (header + one line per target + rule + `---` + `Task:`). The
long `ORCHESTRATION NOTICE` paragraph is gone: the payload boundary, the self-host guard
and the hard stop survive as single clauses, and the mandatory `paseo_list_hosts` preflight
became a conditional retry inside the stop rule, so a healthy host costs one tool call
instead of two. New **Copy agent rules** button in the panel header, before **Refresh**.

## Version 0.2.0 — one tab per host (2026-12-07)

The panel declares `params: { host }`, an identity (`params.host ?? "all"`) and
`minWidth: 460`. A **Open in its own tab** action on any row opens that host's row as a
tab of its own beside the current one, and the tab is named after the host — so two
machines' registrations can be compared without scrolling one long list. The named host's
row moves to the top with an accent border; the tree is never filtered, because the panel's
question is which hosts differ. The recorded idea of jumping to **Settings → Hosts** is not
implemented: `openScreen` opens a plugin screen, and Paseo's settings are not one.

## Version 0.5.2 — orchestration privacy notice and `---` divider (2026-12-08)

Live use showed that `TASK_PAYLOAD_RULE` alone was not enough: orchestrating agents still
leaked their own instruction block (or a paraphrase of it) into the prompt sent to the
remote agent. Every inserted/copied block now ends with an explicit **ORCHESTRATION NOTICE**
line — "everything above the `---` divider is a private instruction to you, the
orchestrating agent, not task content" — followed by a `---` divider directly above `Task:`.
The payload rule was reworded to reference the divider. Blocks are now 5 lines
(fan-out: header + targets + rule + notice + divider + `Task:`).

## Version 0.5.1 — no-guessing guards (2026-12-08)

Three wording guards derived from live use: **self-host guard** (an agent already running
on the target host does the work itself instead of hunting for another destination),
**one preflight** (`paseo_list_hosts` is the ONLY check — no config/profile exploration),
and **payload scope** (the remote prompt is exactly the text after `Task:` — never the
instruction block, never a paraphrase). Together they remove the detours: "no remote
server available" from an agent that was on it, config-check wandering, and the
wrong-prompt-then-self-correct round-trip.

## Version 0.5.0 — new-agent target insertion (2026-12-08)

New **Insert new-agent target** / **Copy new-agent target** buttons: a 4-line block that
spells out Paseo's remote-creation contract ("destination workspace + explicit
provider/model", per `docs/connected-hosts.md`) as ordered steps — list_hosts →
list_workspaces → list_profiles (with an explicit no-profile fallback) → create_agent →
report the new agentId — plus the same one-line hard stop. Passing only a serverId no
longer leaves the orchestrating agent guessing whether/how to launch a remote agent.

## Version 0.4.0 — one-instruction blocks and multi-agent fan-out (2026-12-08)

Inserted orchestration blocks follow the official workflow style
([paseo.sh/docs/orchestration-workflows](https://paseo.sh/docs/orchestration-workflows)):
exactly 3 lines — target, one rule line (preflight, daemon-reported `serverId`, tool
chain, hard stop against connectivity research/SSH), `Task:` — about 600–740 characters.
New **Insert all / Copy all** fan-out: one instruction addressing every agent on a server,
one compact id-pair line per target.

## Version 0.3.3 — preflight is one check and a hard stop (2026-12-08)

Prompt-text fix: inserted blocks no longer over-claim ("a host entry exists; connected-host
status is NOT guaranteed — preflight decides"), resolve identity by serverId **or label**
and use the **daemon-reported** serverId afterwards, and carry a hard stop rule: on a
failed preflight the agent must output one line and stop — no SSH/port checks, no host
re-registration, no retries, no local fallback. This ends the time-wasting "investigate
how to connect" behavior seen on offline hosts.

## Version 0.3.2 — agent list via the app's own host connection (2026-12-08)

Fixes "Available remote agents (0) / Unknown host … host_unknown" shown for a host the
app was connected to while the daemon's registry route was offline: the agent list now
borrows the app's own host connection (`getPaseoClient`) first and falls back to the
daemon route (`paseo.hosts.client`), and an errored list no longer renders a misleading
"(0)" / "No available remote agents" next to the error.

## Version 0.3.1 — compact orchestration blocks, agent dropdown, insertion fallback (2026-12-08)

Regression fixes for 0.3.0: the inserted/copied orchestration prompts are now compact
(~8–10 lines instead of ~50) while staying unambiguous about standard Paseo remote
orchestration; the remote-agent list is a collapsible dropdown sorted by recent activity;
composer insertion failures (no focused composer, `insertText` throwing) fall back to
copying the block to the clipboard instead of surfacing a raw exception.

## Version 0.3.0 — remote orchestration targets + per-server refresh (2026-12-07)

Adds composer insertion for registered servers and existing remote agents, remote agent
listing, full `serverId + agentId` orchestration prompts, copy/insert actions, and per-server
Refresh for registry data + remote agents. No server-side Paseo changes, no SSH fallback,
and no separate plugin JSON registry. Prompt construction and remote-agent mapping are
runtime-neutral and unit-tested; Paseo `hosts.client(serverId).agents.list()` is used for
remote discovery. Linux is the development target; macOS and Windows are planned.

## Compatibility

Paseo **0.23.0 (2026-12-28)** verified, requirement `>=0.19.0` for the panel itself and `>=0.22.0` for the inserted orchestration prompts (they call `paseo_subscribe_agent` and pass `subscribe:true` to `paseo_create_agent`, introduced in Paseo 0.22.0 after `notifyOnFinish` was removed), SDK `@getpaseo/plugin ^0.23.0` — compatible. **0.6.7 is the 0.23.0 pass** (pin and documentation only; no server entry and no RPC, so the 0.23.0 plugin-RPC permission change cannot reach it; the `@deprecated` set is unchanged and none is used). Earlier, Paseo **0.22.2 (2026-12-21)** verified, requirement `>=0.19.0` for the panel itself and `>=0.22.0` for the inserted orchestration prompts, SDK `@getpaseo/plugin ^0.22.2` — compatible. **0.6.6 is the 0.22.0 breaking-change migration**. Earlier, Paseo **0.21.1 (2026-12-11)** verified, requirement `>=0.19.0`, SDK `@getpaseo/plugin ^0.21.1` — compatible. **0.6.1 is the 0.21.1 pass**: the declarations add only opt-in surface (a sidebar-view controller, chat footer items, `ProjectIcon`, host font sizes, a `waiting` indicator and the server-side additions this plugin cannot reach, since it has no server entry), and nothing it uses moved. Earlier, at 0.20.0 (2026-12-07), `@getpaseo/plugin ^0.20.0` was compatible. 0.20.0 adds no `@deprecated` mark and removes nothing this panel uses (`addWorkspacePanel` with `locations`, `useHosts`, `usePaseo().hosts.list/add/remove`), so **0.1.1 is a pin-and-documentation release**: `npm run typecheck` and the 13 unit tests pass unchanged. What 0.20.0 does offer the panel is opt-in and not adopted yet — `minWidth` for the Explorer location, a `params` schema with `identity` so a specific host can be opened as its own tab, `tab.setTitle` to name it after that host, and `openScreen` in the panel props.
Current plugin version: **0.6.7**.

Status notes: [`__status.md`](./__status.md). Extended evidence:
[`__compatibility.md`](./__compatibility.md).

## Platform support

Linux is the development target. macOS and Windows are planned for the future; the panel
uses only React Native primitives and the host SDK, so no platform-specific code is
involved, but those platforms are not tested yet.
