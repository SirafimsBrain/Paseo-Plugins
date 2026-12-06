# Status — remote-control

Current: plugin **1.4.4**, `requirements.paseo >=0.16.0`, `@getpaseo/plugin ^0.19.0`
(development pin; it also pulls `@getpaseo/client`, `@getpaseo/protocol` and
`@getpaseo/relay` at the same version), verified against **Paseo 0.19.1 (2026-12-05)**
— **compatible as-is**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible as-is; no deprecated or removed API used, no lifecycle hook registered, every
RPC answers on 0.19.0. The API 0.19.0 deprecates (`openPanel`) was never called here.

## Release notes

- **1.4.4** — the real fix for the failed `paseo plugin update` (third digit +1: bugfix).
  Paseo 0.19.1 ships the built-in plugin `cloudflared-tunnel`, which already owns the
  host-wide tunnel provider id `cloudflared`; the daemon publishes plugin providers
  outside the plugin process and rejected this plugin's registration with
  `Tunnel provider "cloudflared" is already registered`, stopping the plugin and rolling
  the install back (1.4.3's try/catch never saw it). The provider id is now
  `remote-control-cloudflared`. Everything else — label, binary, `REMOTE_CONTROL_TUNNEL_BIN`
  — is unchanged.
- **1.4.3** — a fix for 1.4.2's first-minute failure (third digit +1: bugfix). The
  tunnel provider id is host-wide, and the 0.19.0 update path loads a plugin twice in
  one process, so the second `registerTunnelProvider("cloudflared", …)` threw
  `Tunnel provider "cloudflared" is already registered` and `paseo plugin update`
  rolled the install back. Registration is now tolerant: a rejected registration is
  logged and the plugin keeps running without the provider (the console, the panel and
  the terminal placement are unaffected). Tests: 23 files / 241 tests.
- **1.4.2** — the Paseo 0.19.0 recommendations, implemented (second digit +1: new
  functionality). A **tunnel provider** (`server/tunnel.ts`) publishes the loopback
  console through `cloudflared`'s quick tunnel and reports itself `unavailable` with an
  install link when the binary is missing, instead of failing the share action;
  **notifications** announce a locked vault and an ended RDP/VNC session
  (`server.notifications.send()`, one per session, opening the plugin's screen); an SSH
  launch now opens `paseo/terminal` **beside** the console rather than in the focused
  pane, and the default `reveal` intent means re-launching a connection focuses its tab
  instead of adding a duplicate. `requirements.paseo` and `requirements.app` are both
  `>=0.19.0` (the tunnel API does not exist earlier). Tests: 23 files / 241 tests.
- **1.3.2** — the Paseo 0.19.0 verification release (third digit +1): the dev pin moves to
  `^0.19.0` (which also moves the transitively installed `@getpaseo/client` / `protocol` /
  `relay`), and the 0.18.1 → 0.19.0 diff, the deprecated-set comparison and the test
  evidence are recorded in [`__compatibility.md`](./__compatibility.md) and
  [`__doc.md`](./__doc.md). No code change, no behaviour change, no deprecated API found.
  The 0.19.0 loopback-origin restriction, the removal of `*.localhost` service URLs and
  the block on client file access to the daemon's state were checked against the URLs and
  paths this plugin actually uses — all compatible. This entry also corrects the version
  line above, which still read 1.2.1 after 1.3.1 shipped.
- **1.3.1 / 1.3.0** — Motty backup import (customer-requested, 2026-12-02); 1.3.1 is the
  released build.
- **1.2.1** — the Paseo 0.18.1 verification release (third digit +1): the dev pin and the
  lockfile move to `^0.18.1` (which also moves the transitively installed
  `@getpaseo/client` / `protocol` / `relay`), and the 0.17.1 → 0.18.1 diff, the
  deprecated-set comparison and the test/live evidence are recorded in
  [`__compatibility.md`](./__compatibility.md) and [`__doc.md`](./__doc.md). No code
  change, no behaviour change, no deprecated API found.
- **1.2.0** — the three 0.17.1 recommendations: destination rows in the sidebar view,
  an agent-location panel (`addAgentPanel`) and a remembered panel view (`useTabState`).
- **1.1.2** — the Paseo 0.17.1 verification release (pin only).
- **1.1.0 / 1.1.1** — adopted the 0.16.0 surface (sidebar view, workspace row badge,
  composer item, New-workspace item, workspace metadata), which is where the
  `requirements.paseo >=0.16.0` floor comes from.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
