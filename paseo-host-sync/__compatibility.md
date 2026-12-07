# Compatibility — paseo-host-sync

## Verified

| Paseo | Date | SDK | Result |
| ----- | ---- | --- | ------ |
| 0.19.0 | 2026-12-03 | `@getpaseo/plugin ^0.19.0` | Compatible — typecheck and unit tests pass |
| 0.20.0 | 2026-12-07 | `@getpaseo/plugin ^0.20.0` | Compatible — typecheck and 13 tests pass; pin-only release (0.1.1) |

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
