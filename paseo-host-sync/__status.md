# Status — paseo-host-sync

Current: plugin **0.3.1**, `requirements.paseo >=0.19.0`, `requirements.app >=0.19.0`,
`@getpaseo/plugin ^0.20.0`, verified against **Paseo 0.20.0 (2026-12-07)**.

This file carries the status notes that the *Status* column of the root `README.md` only
summarises. Compatibility evidence lives in [`__compatibility.md`](./__compatibility.md),
technical detail in [`__doc.md`](./__doc.md).

## Verdict

Compatible with Paseo 0.20.0. `npm run typecheck` and `npm test` (**28 tests**) pass.

## Release notes

- **0.3.1** — regression revision of 0.3.0 (third digit +1: fixes and reshaping of existing functionality, no new capability). Inserted/copied orchestration prompts are compact (~8–10 lines, JSON payload sections dropped) while still forcing standard Paseo connected-host remote orchestration, exact `serverId`/`agentId`, preflight-before-claims (explicitly pre-empting "server not registered in MCP" / "agent not found"), no SSH/local fallback and a `Task:` ending; remote-controlled display values are sanitized to one quoted line instead of JSON-escaped. "Available remote agents" became a collapsible per-server dropdown (count in header, collapsed by default, sorted most-recently-active first) with compact agent rows and **Insert** / **Copy** buttons. Composer insertion failures (no focused composer, synchronous `insertText` throw) fall back to clipboard copy with an explanatory toast rather than a raw exception; rejected `focus()` after a successful insert is a soft notice. Prompt blocks are built in handlers, not on render. Evidence: typecheck + **3 files / 28 tests**. Live per-server click/insertion in a running panel not re-verified in this pass. See `__doc.md` §14.
- **0.3.0** — remote orchestration target insertion + per-server refresh (second digit +1: new functionality). **Insert server target** appears on every registered server with `serverId`; it inserts an English Paseo connected-host remote-orchestration block containing exact `serverId`, known `registrationId`/`serverLabel`, required `paseo_list_hosts`, per-call `serverId`, `paseo_list_agents`, `paseo_get_agent_status`, `paseo_send_agent_prompt`, `paseo_get_agent_activity`, remote workspace/provider checks, no SSH/local fallback, no invented ids, no false registration claims, real-error stop conditions; insertion does not send. Remote agents per server are listed when available (`id`, `title`, `status`, `provider`, `model`, `workspaceId`, `cwd`; `archivedAt` checked to hide archived rows, `closed` retained); **Insert agent target** and **Copy agent target** insert/copy a full English block for an existing remote agent containing exact `serverId + agentId`, known title/provider/model/workspace context, preflight, `paseo_send_agent_prompt(serverId, agentId, ...)`, monitoring, no-create/no-substitution; plain **Copy id** remains. **Refresh** on every server row refetches directory + that server's remote agents; `serverId=null` refreshes directory; global refresh remains. Uses `useComposers({focused:true}).insertText + focus`; `paseo.hosts.client(serverId).agents.list()`; no server hook/RPC, SSH, local Paseo inspection, remote mutation, new registration persistence, or separate JSON; no secrets in inserted target. Evidence: typecheck + **3 files / 26 tests**; read-only live `agents.list` check on online `srv_a4UoQBAnuIqZ`; rendered live panel + actual composer insertion not tested. See `__doc.md` §13.
- **0.2.0** — the 0.20.0 panel recommendations, implemented (second digit +1: new functionality). The panel now declares `params` (`{ host }`, a `serverId`), an `identity` (`params.host ?? "all"`) and `minWidth: 460`, so a single host can hold a tab of its own — named after the host with `tab.setTitle` — while the unfiltered table keeps its tab. A row's **Open in its own tab** action is the caller that supplies the param (`useWorkspaceLayout(...).open` beside the current tab); the named host's row moves to the top with an accent border, and the rest of the tree stays visible, because the panel's question is which hosts differ. The fourth recorded idea — `openScreen` for a jump to **Settings → Hosts** — is dropped rather than faked: `openScreen` opens a *plugin* screen, and the host's settings are not one. Evidence: typecheck exit 0, **2 files / 17 tests** pass (13 before; `tests/panel.test.ts` pins the schema, identity and title). Not verified live: no 0.20.0 window, so the per-host tab was reviewed against the SDK types and styles.
- **0.1.1** — Paseo **0.20.0** compatibility pass (third digit +1: pin and documentation; no behaviour changed). The 0.19.2 → 0.20.0 declarations are additive for everything the panel registers and add **no new `@deprecated` mark**: `addWorkspacePanel` (with `locations`), `useHosts`, `usePaseo().hosts.list/add/remove` and the panel props it reads (`theme`, `host`, `layout`) are unchanged, so nothing migrated. The new 0.20 panel surface — `params` schemas with `identity`, `tab.setTitle`, `minWidth`, `PluginWorkspacePanelProps.openScreen` — is opt-in and unused; the panel is a single instance per workspace by design. Recorded, not coded: `minWidth` for the Explorer location, a `params`/`identity` pair so a single host can be opened as its own tab named after it with `tab.setTitle`, and `openScreen` for jumping from a host row to the host settings. Evidence: typecheck exit 0 against SDK 0.20.0, **1 file / 13 tests** pass (unchanged). Not verified live: the panel was not opened against a running 0.20.0 app in this pass.
- **0.1.0** — first version. A workspace panel (registered for the `workspace` and
  `explorer` locations, so it is available for every project and workspace) that shows the
  app's host list next to the daemon's host registry, with a state badge per host, a
  **Copy id** action for the `serverId` an agent needs, **Register** for a host that exists
  only in the app (prefilled connection field, `paseo.hosts.add`), and a two-step
  **Remove** for a registration with no app host (`paseo.hosts.remove`).

## Known gaps

- The registration target cannot be derived from the app list (the app does not expose the
  connection it stores), so the panel asks for confirmation of a prefilled connection
  string.
- The app list has no plugin-facing write API, so **Remove** cannot delete the host from
  Paseo's own settings — only from the daemon registry.
- Only the registry of the currently selected daemon is read (one hop).
- Linux is the development target; macOS and Windows are planned for the future.
- The panel has not been exercised in a running Paseo window yet; see
  [`__doc.md`](./__doc.md) §9.
