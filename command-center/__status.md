# Status — command-center

Current: plugin **0.14.6**, `requirements.paseo >=0.17.0`, `@getpaseo/plugin ^0.19.0` +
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
