# Status — remote-control

Current: plugin **1.2.1**, `requirements.paseo >=0.16.0`, `@getpaseo/plugin ^0.18.1`
(development pin; it also pulls `@getpaseo/client`, `@getpaseo/protocol` and
`@getpaseo/relay` at the same version), verified against **Paseo 0.18.1 (2026-11-28)**
— **compatible as-is**.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible as-is; no deprecated or removed API used, no lifecycle hook registered, every
RPC answers on 0.18.1.

## Release notes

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
