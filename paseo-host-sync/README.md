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
- **Register** — for a host that exists only in the app. The panel opens a connection
  field prefilled with a guess (`ssh://<host-key>`) and a label field, then writes the
  registration to the daemon registry.
- **Remove** — for a registration that has no host in the app any more. Two-step confirm;
  nothing is removed on the first press.
- **Refresh** and a summary line with the counts of registered, app-only and
  registry-only hosts.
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
  host registry API (`paseo.hosts.list/add/remove`) and the connected-host transport it
  relies on.
- `requirements.app >=0.19.0` for the panel and host picker behaviour.
- Verified against Paseo 0.19.0 (2026-12-03), SDK `@getpaseo/plugin ^0.19.0`;
  `npm run typecheck` and `npm test` (13 tests) pass.

## Version 0.2.0 — one tab per host (2026-12-07)

The panel now declares `params: { host }`, an identity (`params.host ?? "all"`) and
`minWidth: 460`. A **Open in its own tab** action on any row opens that host's row as a
tab of its own beside the current one, and the tab is named after the host — so two
machines' registrations can be compared without scrolling one long list. The named host's
row moves to the top with an accent border; the tree is never filtered, because the panel's
question is which hosts differ. The recorded idea of jumping to **Settings → Hosts** is not
implemented: `openScreen` opens a plugin screen, and Paseo's settings are not one.

## Compatibility

Paseo **0.20.0 (2026-12-07)** verified, requirement `>=0.19.0`, SDK `@getpaseo/plugin ^0.20.0` — compatible. 0.20.0 adds no `@deprecated` mark and removes nothing this panel uses (`addWorkspacePanel` with `locations`, `useHosts`, `usePaseo().hosts.list/add/remove`), so **0.1.1 is a pin-and-documentation release**: `npm run typecheck` and the 13 unit tests pass unchanged. What 0.20.0 does offer the panel is opt-in and not adopted yet — `minWidth` for the Explorer location, a `params` schema with `identity` so a specific host can be opened as its own tab, `tab.setTitle` to name it after that host, and `openScreen` in the panel props.
Current plugin version: **0.1.0**.

Status notes: [`__status.md`](./__status.md). Extended evidence:
[`__compatibility.md`](./__compatibility.md).

## Platform support

Linux is the development target. macOS and Windows are planned for the future; the panel
uses only React Native primitives and the host SDK, so no platform-specific code is
involved, but those platforms are not tested yet.
