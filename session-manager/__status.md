# Status — session-manager

Current: plugin **0.9.3**, `requirements.paseo >=0.19.0`, `@getpaseo/plugin ^0.19.0`,
verified against **Paseo 0.19.0 (2026-12-03)** — **compatible after one deprecation
migration**, no deprecated API left in use.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

Compatible after **one deprecation migration**: `openPanel` (deprecated in 0.19.0) is
replaced by the workspace layout API, and the manifest floor moved to `>=0.19.0` with
it. Nothing else in the plugin needed a change.

## Release notes

- **0.9.3** — the Paseo 0.19.0 recommendations, implemented (second digit +1: new
  functionality). Four additions: an **untrusted-workspace ledger**
  (`server/untrusted.ts`) filled from `workspace.create.after` and
  `worktree.create.after`, because 0.19.0 hands the `untrusted` flag out only on
  lifecycle snapshots while the panel needs it at render time (an unknown workspace
  reads as trusted; `workspace.archive.after` drops the id); a **queued count** per
  agent from `agents.ref(id).queue.list()`, bounded to 25 probes with a 1500 ms
  timeout, shown as `· N queued`; **Open agent beside this panel** through
  `workspaceLayout.open({ panelId: "paseo/agent" }, { placement: { type: "beside" } })`
  with `navigation.openAgent` as the fallback; and a **two-step export confirmation**
  for a workspace marked untrusted, plus a `server.notifications.send()` note after a
  store is compacted. `requirements.app` `>=0.19.0`. Tests: 17 files / 130 tests.
- **0.8.3** — the Paseo 0.19.0 compatibility pass (third digit +1): the six
  `openPanel("session-manager")` calls in `index.client.tsx` (the `/sessions` command and
  four Command Center items) now go through one `openSessionsPanel(workspaceLayout)`
  helper that calls `workspaceLayout.open({ panelId })` — the API that replaces the
  deprecated callback, removal after 2027-05-01. `requirements.paseo` `>=0.15.0 →
  >=0.19.0` because the layout handle does not exist in an earlier SDK, and the pin moved
  to `^0.19.0`. No new functionality, no other source change. Evidence:
  [`__compatibility.md`](./__compatibility.md), [`__doc.md`](./__doc.md) §27.
- **0.8.2** — the Paseo 0.18.1 verification release (third digit +1): the SDK pin
  moves to `^0.18.1`, and the 0.17.1 → 0.18.1 diff plus the deprecated-set comparison
  are recorded in [`__compatibility.md`](./__compatibility.md) and
  [`__doc.md`](./__doc.md) §26. No code change, no behaviour change, no deprecated API
  found.
- **0.8.1** — adds **Pi** (`@earendil-works/pi-coding-agent`, `~/.pi/agent`) as the
  seventh provider: NDJSON transcripts under `sessions/<--sanitized-cwd-->/`,
  listed and deleted from disk, exported through `pi --export` (HTML).
- **0.7.1** — adds a per-agent sessions panel, `/sessions` filters and `focusHost` on the
  agent link, on top of the 0.6.1 verification.

## Maintenance notes

- Keep this file for release-by-release status notes, known gaps and anything a reader
  needs beyond the one-word verdict; extended SDK evidence belongs in
  [`__compatibility.md`](./__compatibility.md).
