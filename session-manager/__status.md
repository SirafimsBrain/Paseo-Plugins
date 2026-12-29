# Status — session-manager

Current: plugin **0.14.0**, `requirements.paseo >=0.23.0`, `@getpaseo/plugin ^0.23.0`,
verified against **Paseo 0.23.0 (2026-12-28)** — **compatible**, no deprecated API in use and
nothing new deprecated by 0.23.0.

This file carries the status notes that used to fill the *Status* column of the root
`README.md` (the table there now keeps only this short verdict). Compatibility evidence
stays in [`__compatibility.md`](./__compatibility.md), technical detail in
[`__doc.md`](./__doc.md).

## Verdict

**Paseo 0.23.0 API adoption (0.12.0):** `listSessions` and `exportSession` declare `permissions: "daemon.read"`; the server adopts `server.dataDir` and moves legacy trust data and exports into `$PASEO_HOME/plugin-data/session-manager`. `requirements.paseo` moves to `>=0.23.0`. Evidence: typecheck exit 0; `npm test` — 18 files / 136 tests pass. Not verified live.

Compatible. `openPanel` was already replaced by the workspace layout API in 0.9.3, and
0.20.0 deprecates nothing new. One 0.20.0 UI change did break a surface and is fixed in
0.9.4: plugin popovers are now a raw bounded canvas, so the sidebar summary popover owns
its own scrolling.

## Release notes

- **0.14.0** — follow-ups from the 0.13.0 review (second digit +1: new functionality). OpenCode rows report `running` from `session_v2.time_busy`/`time_idle` (read-only query, `enrichList` in the CLI factory). The Kilo adapter retries `session list` without `--all` when an older build rejects the flag. New setting `binaryPaths`: the settings screen offers an absolute executable path per agent (Cline, OpenCode, Kilo, Kimi, Pi); `server/binary-overrides.ts` feeds it to the CLI factory (probe still applies) and to Kimi/Pi export. Evidence: typecheck exit 0; `npm test` — **19 files / 143 tests** pass. Settings screen not opened live.

- **0.13.0** — OpenCode v2 recovery and per-agent enable switches (second digit +1: new functionality). Fixed the OpenCode listing after OpenCode 2.6: `session list` is now scoped to the current project directory, so the adapter reads the project directories from `opencode.db` (read-only, `session_v2` or legacy `session`) and lists each of them, merging by id; the CLI is validated with `--version` so a shadowing `opencode` binary (opencode-rune in `/usr/bin`) is skipped; export uses `session export` with a fallback to top-level `export`. Kilo passes `--all` for the same project-scoping change. New setting `disabledProviders`: the settings screen lists every registered agent with an on/off switch; a disabled agent is hidden from listings and refused by delete, export and compact. Evidence: typecheck exit 0; `npm test` — **19 files / 141 tests** pass; live check against OpenCode 2.6.7 listed 21 sessions across all 4 project directories. UI not opened live.

- **0.11.1** — Paseo **0.23.0** pass (third digit +1: pin, lockfile and documentation only; no source file changed). The 0.22.4 → 0.23.0 SDK diff is additive for every surface this plugin uses, the `@deprecated` set is unchanged and none is used. Plugin RPCs now require `daemon.manage` by default on protected hosts and the handler's `paseo` is caller-scoped; the six RPCs declare no `permissions`, so the default applies and the owner keeps access. New 0.23.0 surface (`addCodeBlockRenderer`, `addMarkdownMatcher`, `theme.appearance`, `Markdown.workspace`, `server.dataDir`/`server.paseo`, `access.*` hooks) is opt-in and unused. Suggestions recorded: explicit `permissions` on read-only RPCs, exports under `server.dataDir`. Evidence: typecheck exit 0, **18 files / 136 tests** pass against SDK 0.23.0. Not verified live: no 0.23.0 window was opened.
- **0.11.0** — Paseo **0.22.2–0.22.4** feature release (second digit +1: new functionality). The sidebar footer row now also registers `addSidebarFooterIcon` (`session-manager-footer`), and the plugin registers the `workspace.archive.before` check hook: archiving a workspace marked untrusted returns a warning so the host can ask the user first. `terminateProcessWith` is declared in the 0.22.4 SDK but is not exported from `@getpaseo/plugin/server`, so the suggestion to replace raw group signals is blocked and the code stays on the POSIX group signal plus `terminateProcess`. Evidence: typecheck exit 0, **18 files / 136 tests** pass against SDK 0.22.4. Not verified live: no 0.22.4 window was opened.
- **0.10.4** — Paseo **0.22.0–0.22.2** pass (third digit +1: pin and documentation only; no source file changed). The `@getpaseo/plugin` `0.21.2 → 0.22.2` diff adds opt-in surface (`addSidebarFooterIcon`/`SidebarFooterIcon`, the `workspace.archive.before` check hook, `PluginUsageSource.locatorEnvKeys`) and makes the workspace project fields (`PluginWorkspaceSnapshot.project`, `projectId`, `projectDisplayName`, `projectRootPath`, `projectKind`) and `PluginHookWorkspace.projectId` nullable; this plugin reads none of them, so no code changed. The `@deprecated` set stays at twenty-three marks, none used. The 0.22.0 MCP breaking change (`notifyOnFinish` removed from `create_agent`/`send_agent_prompt`) does not reach this plugin: it registers no agent tool and emits no `paseo_*` tool instructions. 0.22.1 only fixed the 0.22.0 zod-aot type errors, which the 0.22.2 pin resolves. Evidence: typecheck exit 0, **18 files / 135 tests** pass. Not verified live: no 0.22.x window was opened.
- **0.10.3** — Paseo **0.21.2** pass (third digit +1: pin and documentation only; no source file changed). The `@getpaseo/plugin` `0.21.1 → 0.21.2` diff is `package.json` only: every `dist/*.d.ts` file is byte-identical and the deprecated set stays at twenty-three marks, none used here. The one change that reaches an install is the exact **zod peer `4.4.3 → 4.6.7`**, so the dev pin moves with it; the old pin made `npm install @getpaseo/plugin@^0.21.2` fail with `ERESOLVE`. Evidence: typecheck exit 0, **18 files / 135 tests** pass. Not verified live: this machine runs daemon 0.20.3.
- **0.10.2** — typography from `theme.fontSize` (third digit +1: internal change). `shared/host-fonts.ts` builds the scale from the sizes Paseo already scaled instead of reading `@paseo:app-settings` out of web `localStorage`; both panels pass the `theme` they already receive, and the hook passes it through. `client/web.ts` is deleted, so no `client/` module touches a DOM global. UI text inherits the host's own interface font; monospace text uses its own `"monospace"` stack; a host older than 0.21.1 gets the default sizes, so the floor stays `>=0.19.0`. Evidence: typecheck exit 0, **18 files / 135 tests**. Not verified live: the panels were not opened in a 0.21.1 window.

- **0.10.1** — Paseo **0.21.1** compatibility pass (third digit +1: no new capability; one security fix and the pin). The 0.20.0 → 0.21.1 declarations add **no new `@deprecated` mark** and leave every symbol this plugin uses unchanged; the new surface (sidebar-view controller, chat footer items, `ProjectIcon`, `PluginTheme.fontSize`, a `waiting` indicator, notifications from agent tools, `suppressed` notification results) is opt-in and unused, and this plugin registers neither an agent tool nor an `agent.open.before` hook, so the two new request fields never arrive. Security: "export before delete" now creates its directory `0700` and re-modes every written transcript `0600` — they were world-readable on a default umask. Evidence: typecheck exit 0, **18 files / 135 tests**.
- **0.10.0** — the 0.20.0 recommendations, implemented (second digit +1: new functionality). **Per-provider tabs:** the workspace panel declares `params: { provider }`, `identity(params) = provider ?? "all"` and `minWidth: 480`; every row of the *Stores* list carries **Open in its own tab**, which opens the panel filtered to that provider beside the current tab, and `tab.setTitle` names the tab after it. The recorded idea put this schema on the **agent** panel; nothing can supply a provider there — the host opens an agent panel with `agentId`, which is why it landed on the workspace panel, where a caller exists. The param seeds the persisted filter instead of replacing it: the chips still work. **Actions and keybindings:** `open-sessions` (`Mod+Shift+S`) and `cleanup-old-sessions`, both `workspace`, with `run` defined because the plugin mounts no action handler; they reuse the same `openSessionsPanel` and intent store as `/sessions` and the Command Center rows. `minWidth: 380` on the agent panel. Evidence: typecheck exit 0, **18 files / 135 tests** pass (17 / 130 before; the new suite pins the schema, identity and title). Not verified live: no 0.20.0 app was opened for this pass.
- **0.9.4** — Paseo **0.20.0** compatibility pass (third digit +1: one defect fixed, pin and documentation). The 0.19.2 → 0.20.0 declarations are additive for everything the plugin compiles against and add **no new `@deprecated` mark**; `openPanel` was already gone since 0.9.3, and the release deprecates nothing here. **The defect:** 0.20.0 draws plugin popovers on a raw bounded canvas and leaves scrolling, padding and pinned footers to the plugin (`#12088`). `SessionSummaryPopover` rendered a provider list that grows with every detected CLI store and relied on the host's scroll container; on 0.20.0 that content is clipped. It now wraps the body in a `ScrollView` (`flexShrink: 1`, `gap: 8`) with the title row and the Rescan/Close actions outside it, so the actions stay pinned and a long list scrolls. The panel is untouched. Recorded, not coded: a `params`/`identity` pair with `tab.setTitle` so the agent-scoped panel can be opened for a specific provider, `minWidth` for the `explorer` location, and actions + keybindings for `/sessions` and the two cleanup items. 0.20.0's other changes (Claude Code ≥ 2.1.326 for MCP, `openExternalUrl` policy, Command Center sub-lists, `<AgentChat>` / `<HtmlFrame>`) do not reach this plugin: it injects no MCP server, opens no external URL, registers no Command Center menu and embeds no page. Evidence: typecheck exit 0 against SDK 0.20.0, **17 files / 130 tests** pass. Not verified live: no 0.20.0 window was opened, so the popover's scrolling was reviewed against the release note and the styles, not observed on screen.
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
