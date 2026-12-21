## 11. Paseo 0.20.0 pass (2026-12-07, plugin 0.1.1)

Patch release: the pin moved to `@getpaseo/plugin ^0.20.0` and this note was written. Nothing in the
panel changed, and `requirements` stay at `paseo >=0.19.0` / `app >=0.19.0` because no 0.20.0 API is
used.

The declaration diff `0.19.2 → 0.20.0` is additive for every symbol this plugin compiles against
(`addWorkspacePanel` with `locations`, `PluginWorkspacePanelProps`' `theme` / `host` / `layout`,
`useHosts`, `usePaseo().hosts.list/add/remove`) and adds **no new `@deprecated` mark**. The new panel
surface is opt-in:

| 0.20.0 panel surface | Planned use here |
| --- | --- |
| `params` schema + `identity(params)` | a `host` param would let one host open as its own tab; today one panel per workspace is the intended shape |
| `tab.setTitle` | would name that tab after the host |
| `minWidth` | the `explorer` location is the one place the four-column host table gets squeezed |
| `openScreen` in panel props | a row action that lands in **Settings → Hosts** instead of the registry panel |

Verification: `npm run typecheck` exit 0 against SDK 0.20.0, `npm test` 1 file / 13 tests pass. Not
verified live: no 0.20.0 window was opened for this pass, so the rendered table, the **Copy id**
action and the register/remove flows still rest on the 0.19.0 verification recorded in §9.

## 12. Plugin 0.2.0 — one tab per host (2026-12-07)

Second minor of the 0.20.0 work: the panel recommendations of §11, implemented. Still no server
entry, no RPC and no write outside `paseo.hosts.*`.

### 12.1 The declared contract

`shared/panel.ts` holds the panel's id, its params schema and its identity:

```ts
hostSyncPanelParams = z.object({ host: z.string().min(1).max(256).optional() });
hostSyncPanelIdentity = (params) => params.host ?? "all";
```

`addWorkspacePanel({ params, identity, minWidth: 460 })` hands that to the host: an open with a
`host` reuses that host's tab and updates its params in place, an open without one lands on the
unfiltered table, and a second open for the same host no longer adds a copy. The width matters
because the table is four columns (label, state, id + actions) and the Explorer squeezes it to
one-word rows.

### 12.2 What the param does in the panel

The named host's row moves to the top and gets an accent border; the tree itself is never filtered,
because the question the panel answers is "which hosts differ", and hiding the others would answer
it wrongly. A press on **Open in its own tab** on any other row opens that host's tab beside the
current one through `useWorkspaceLayout(workspaceId)`, so the param always has a caller.
`tab.setTitle(hostSyncPanelTitle(label, serverId))` names the tab after the host once the registry
answers and restores the static title when the tab has no host; `setTitle` never changes the tab's
identity, so the effect is safe on the handle's own writes.

### 12.3 `openScreen` was recorded and could not be used

§11's fourth row proposed `PluginWorkspacePanelProps.openScreen` for a jump to **Settings → Hosts**.
That is not what the prop does: `openScreen` opens a *plugin* screen (`{ screenId, params }`), and
Paseo's own settings are host UI, not a plugin screen. This plugin registers no screen, so the idea
would have produced a call to an id that does not exist. It is dropped rather than faked.

Verification: `npm run typecheck` exit 0; `npm test` 2 files / 17 tests pass (§11: 1 / 13 — the new
`tests/panel.test.ts` pins the schema, the identity keys and the title). Not verified live: no
0.20.0 window, so the per-host tab and the accent row were reviewed against the SDK types and the
styles, not seen on screen.
# paseo-host-sync — technical documentation

## 1. Problem statement

Paseo stores host information in two independent subsystems, and only one of them is
meant for orchestration.

| Subsystem | Storage | Owner | Reader |
| --------- | ------- | ----- | ------ |
| App connection list | `@paseo:daemon-registry` in the Paseo app's local storage | Paseo app (Desktop / web / mobile) | App UI, `useHosts()`, `getPaseoClient(serverId)` |
| Daemon host registry | `$PASEO_HOME/hosts.json` (default `~/.paseo/hosts.json`) | The daemon process | Daemon routing, the Paseo SDK `client.hosts`, agent tools (`paseo_list_hosts`, `paseo host ls --json`) |

Adding a host in the UI writes only to the app list. The UI has no code path that writes
the daemon registry, so `paseo host ls --json` keeps returning an empty list and an agent
never receives a `serverId` for the new host.

The daemon registry is the authoritative list for agent orchestration:

```bash
paseo --host localhost:6767 host add 'ssh://centurion' --label centurion-prod
```

This plugin exposes both lists, matches them, and performs the same registration (and the
reverse removal) from the app.

## 2. Interfaces used

Everything is client-side; the plugin ships **no server entry** and therefore starts no
daemon subprocess.

| Interface | Import | Purpose |
| --------- | ------ | ------- |
| `useHosts()` | `@getpaseo/plugin/client` | Live app-known hosts: `{ serverId, label, status }` |
| `usePaseo().hosts.list()` | `@getpaseo/plugin/client` | Daemon host registry (`HostDirectory`) |
| `usePaseo().hosts.add(input)` | same | `{ connection, label?, metadata?, sourceKey? }` → `HostSummary` |
| `usePaseo().hosts.remove(registrationId)` | same | Deletes one registration |
| `addWorkspacePanel` | `PluginClientContext` | Registers the panel in `workspace` + `explorer` locations |
| `copyText` | `@getpaseo/plugin/client/ui` | Clipboard write for the host id |
| `useToast` | `@getpaseo/plugin/client/ui` | Success and failure feedback |

`usePaseo()` is the selected host's API, so the panel always reads the registry of the
daemon the app is currently pointing at; the host picker switches it.

### Why not edit `hosts.json` directly

The daemon owns the file: it rewrites it on connection changes, validates the connection
strings, mints `registrationId`s and keeps `serverId`s in step with live sessions. Writing
the file behind the daemon's back would race the daemon's own writes and can be undone by
the next connection event. `paseo.hosts.*` performs exactly the same operation the CLI
does, so the panel and `paseo host add/rm` stay consistent.

## 3. Data model (`shared/host-sync.ts`)

Runtime-neutral (no React, no Node, no I/O) so it is unit-testable.

```ts
UiHost      { serverId, label, status }                  // from useHosts()
DaemonHost  { registrationId, serverId|null, label|null,
              sourceId, sourceKey, status, enabled,
              targetDescription, error }                 // flattened HostSummary
SyncRow     { key, state, serverId, label, uiHost, daemonHost, matchedBy }
SyncState   "synced" | "missing" | "orphan"
```

`DaemonHost` flattens the protocol's nested `source: { id, key }` and
`error: { code, message }` so the module has no dependency on the protocol package.
The panel maps `HostSummary` (arriving through the SDK's return type) onto it.

## 4. Matching algorithm

`buildSyncRows(uiHosts, daemonHosts)` walks the app hosts and consumes at most one
registration each, in decreasing order of confidence:

1. **`serverId`** — `registration.serverId === uiHost.serverId`. Exact identity; available
   once the daemon has reached the destination at least once.
2. **Source key** — the registration's `source.key` equals `identityKey(uiHost.serverId)`,
   the raw `serverId` or the slugified label. `identityKey` strips the `srv` prefix the
   daemon mints and normalizes punctuation, so `srv_build_box` matches `build-box`. This is
   what pairs a registration that has never connected (its `serverId` is still `null`).
3. **Label** — slugified label equality, the last resort for hand-made registrations.

Constraints:

- a registration is used **once**; a second registration pointing at the same destination
  therefore surfaces as a `registry only` row, which is what the user must clean up;
- every unmatched registration becomes `orphan` (removable);
- every unmatched app host becomes `missing` (registrable);
- rows are sorted problems-first (`missing`, `orphan`, `synced`), then by label.

`canRegister(row)` is true only for `missing` rows with an app host; `canRemove(row)` only
for `orphan` rows with a registration. The panel renders actions from these predicates, so
a mismatched state can never offer the wrong action.

## 5. Registration flow and the connection field

The app's connection list does **not** expose the stored target: `useHosts()` returns only
`serverId`, `label` and `status`, and the registry itself lives in app-local storage that
plugin code cannot read. The daemon's `hosts.add` call requires a connection string
(`ssh://user@host[:port]`, `tcp://…`, `relay:…`).

Therefore the panel does not register a guessed target silently:

1. pressing **Register** opens an inline form for that row;
2. the connection field is prefilled with `suggestConnection(host)` =
   `ssh://<identityKey(serverId) || slug(label)>` — a hint, not a truth;
3. the label field is prefilled with the app label;
4. **Confirm** submits `paseo.hosts.add({ connection, label })`; an empty connection is
   rejected in the panel with a toast;
5. success invalidates the registry query, so the row flips to *Registered* (matched by
   `serverId` if the daemon connected instantly, otherwise by `source.key`).

`sourceKey` is deliberately not sent: the daemon derives it from the connection string, and
a stale hand-written key could later pair the registration with the wrong app host.

## 6. Removal flow

A `registry only` row shows **Remove**. The first press arms the row (*Confirm removal*)
and offers *Cancel*; the second press calls `paseo.hosts.remove(registrationId)`. Removal
is not offered for registered hosts, because the app would reconnect to the destination
anyway and the registration would simply come back.

## 7. Panel behaviour

- Registered with `addWorkspacePanel({ id: "host-sync", locations: ["workspace", "explorer"] })`.
  `workspace` puts it in the right-hand tab strip of every workspace; `explorer` makes it
  reachable from the Explorer panel. Registration is global, so it appears for every project
  and workspace on the selected host.
- Reads: React Query key `["paseo-host-sync", host.id]`; the app list arrives live from the
  hook, so no polling is used. **Refresh** refetches the registry.
- States: loading (`ActivityIndicator`), read failure (banner with the daemon's message —
  e.g. a daemon without the connected-hosts capability), empty (both lists empty), and the
  row list.
- Failure feedback: registration/removal errors go through `toast.error`; the mutation stays
  retryable.
- Copy: `copyText(serverId)`; a rejected promise (clipboard denied/unavailable) reports a
  toast instead of failing silently.
- Typography: `shared/host-fonts.ts` reads the host Appearance settings from page storage
  (`client/web.ts`, the only module allowed to touch a DOM global), and every font size is
  scaled with `scaledFont`. All colors come from `theme.colors`.
- Cross-platform: React Native primitives only (`View`, `Text`, `Pressable`, `ScrollView`,
  `TextInput`), no HTML, no `className`, no `onClick`.

## 8. File layout

```
paseo-host-sync/
  paseo-plugin.json          # id + requirements (paseo/app >=0.19.0)
  package.json               # version, typecheck/test scripts, dev dependencies
  index.client.tsx           # panel registration
  client/
    host-sync-panel.tsx      # the panel
    use-host-typography.ts   # resolves the host Appearance settings
    web.ts                   # the only DOM-global module (localStorage read)
  shared/
    host-sync.ts             # matching, summary, action predicates (pure)
    host-fonts.ts            # typography helpers
  tests/
    host-sync.test.ts        # 13 unit tests over the matching logic
```

## 9. Verification

- `npm run typecheck` — passes.
- `npm test` — 13 tests over `shared/host-sync.ts` (pairing by serverId / source key /
  label, missing and orphan detection, duplicate registrations, ordering, summary counts).
- The panel is not covered by automated UI tests; it was not exercised in a running Paseo
  window during development of 0.1.0.

## 10. Known limits

- The app's stored connection target is unreadable from plugin code, so registration always
  needs a confirmed (prefilled) connection string.
- Removing a registration only affects the daemon registry; the host stays in the app list,
  because the app list is app-owned and has no plugin-facing write API.
- One hop only: the registry read is the registry of the daemon selected in the host picker.
- Linux is the development target; macOS and Windows are planned for the future.

## 13. Plugin 0.3.0 — remote orchestration targets + per-server refresh (2026-12-07)

### 13.1 User-facing contract

Every rendered server row now has a **Refresh** button, including rows whose `serverId`
is still `null`. Refresh always refetches the daemon registry; when `serverId` exists it
also refetches that server's independently keyed remote-agent query. It does not touch
app-owned host registration, create/delete agents, send prompts, SSH anywhere, or scan
local Paseo/SSH files. Other servers are not intentionally modified. The registry refetch
returns current connection/status fields; remote-agent refetch returns current agent rows.
The existing global **Refresh** remains.

Rows with a non-null `serverId` have **Insert server target**. It inserts a self-contained
English block into the first currently focused Paseo composer using `useComposers({ focused:
true })`, `PluginComposer.insertText`, then `focus()`. It inserts `\n\n...\n`, preserves
existing prompt content, replaces only the current selection according to Paseo composer
semantics, and does **not** send. No focused composer produces a clear error. Insertion
requires no `agentId`; it explicitly tells the receiving agent how to discover one.

Rows with remote agents have per-agent **Insert agent target** and **Copy agent target**.
The full inserted/copied value is not a bare id. `Copy id` remains the server-id-only
shortcut. Per-agent insertion requires exact `serverId` + full `agentId`; it includes
server/agent display data when Paseo provides it. It does not create or choose an agent.

### 13.2 Inserted prompt contract

Runtime-neutral formatters in `shared/orchestration-prompt.ts` generate English.

**Server target** (`formatPaseoRemoteServerPrompt`) includes:

- `mode: "paseo_remote_orchestration"`, exact `serverId`, `serverLabel`,
  `registrationId` when known;
- `PASEO_REMOTE_TARGET_JSON`;
- instruction to use Paseo standard connected-host remote orchestration, not SSH, local
  shell/agents, ad-hoc remote commands, local-only tools, invented ids, or false
  registration claims;
- `paseo_list_hosts` exact `serverId`, `enabled`, `status="online"`, and currently selected
  daemon preflight;
- `serverId` on every remote call; no replacement with label/registrationId/workspaceId/
  cwd/SSH/provider/agentId/local ids; no omission routing to local `self`;
- existing-agent route `paseo_list_agents`, `paseo_get_agent_status`,
  `paseo_send_agent_prompt`, `paseo_get_agent_activity`, keeping `{serverId, agentId}`;
- create-agent route only when explicitly requested, with remote `workspaceId`, provider,
  model, session, cwd/path checks and `paseo_list_workspaces`, `paseo_create_workspace`,
  `paseo_create_agent`; no assumption every Paseo tool accepts `serverId`;
- actual error handling for `Unknown host`, `host_unknown`, `host_offline`,
  `Agent not found`, `closed`, `archivedAt`, and `Agent not found` local-vs-remote
  distinctions; no SSH/local registration research unless explicitly requested.

**Existing remote agent target** (`formatPaseoRemoteAgentPrompt`) includes:

- `mode`, `target="existing_remote_agent"`, `serverId`, `agentId`, `serverLabel`,
  `registrationId`, `agentTitle`, `provider`, `model`, `workspaceId`, `cwd`,
  `statusAtInsertion` when known, using `null` for unknown optional fields;
- `PASEO_REMOTE_AGENT_TARGET_JSON`;
- explicit no-create/no-substitute/no-SSH/no-local-fallback/no-omitted-serverId contract;
- `paseo_list_hosts`, `paseo_get_agent_status`, `paseo_list_agents` preflight;
- `paseo_send_agent_prompt` payload `{serverId, agentId, prompt}` followed by
  `paseo_subscribe_agent({serverId, agentId})` for lifecycle notifications
  (`notifyOnFinish` was removed in Paseo 0.22.0);
- monitoring `paseo_get_agent_status`, `paseo_get_agent_activity` on the same target;
- `activeTurnBehavior` guidance when relevant; verification before relying on inserted
  provider/model/workspace/status; permission routing only through Paseo tools whose
  schemas support the remote target;
- actual-error stop conditions and no false registration claims.

Remote-controlled display values are emitted inside JSON, not interpolated into standalone
instructions. Unit tests check exact ids, full prompt contents, JSON escaping, optional
fields, prompt-injection data handling, `Task:` termination, `Task:` insertion, and
`id`/`title`/`provider`/`model`/`workspaceId`/`cwd`/`status` mapping.

### 13.3 Remote agent source

`shared/remote-agents.ts` maps Paseo `FetchAgentsEntry.agent` snapshots to
`RemoteAgentSummary`. Source fields: `id`, `title`, `provider`, `model`, `workspaceId`,
`cwd`, `status`, `createdAt`, `updatedAt`, `lastUserMessageAt`, `archivedAt`, `background`.
Unknown optional values remain `null`; no provider/model/cwd/workspace ids are invented.
`activeRemoteAgents` removes empty ids and `archivedAt !== null`; it deliberately keeps
`closed`, `idle`, `running`, `error`, `initializing`, and other non-archived statuses.
This includes agents Paseo can resume; it does not promise every returned agent accepts a
new prompt in every current `activeTurnBehavior`.

Discovery uses `paseo.hosts.client(serverId).agents.list({ includeBackground: true })`. On successful list return,
entries are mapped before disposal. The remote API `remote.dispose()` is called in `finally`
when acquired, both after success and failure; disposal errors are ignored because they
must not hide list errors. No RPC, server hook, MCP server registration, SSH transport,
or host JSON write was added.

Query key per server:

```ts
["paseo-host-sync", host.id, "remote-agents", serverId]
```

`serverIds` is a `Set` of unique non-empty `serverId`s from `buildSyncRows`. React Query
`useQueries` creates one query per server. `staleTime=0`, `retry=1`. Automatic fetch and
manual per-server refetch target only the selected `serverId`. Registration add/remove
invalidation on `["paseo-host-sync", host.id]` covers nested remote-agent keys by React
Query prefix matching. Query errors are rendered per server. `closed` agents are not
filtered. No polling was added.

### 13.4 Composer insertion implementation

Imports add `useComposers`; `focusedComposers` is `useComposers({ focused: true })`.
`insertPromptBlock` trims the generated block, inserts it at the cursor, and focuses the
composer. It does not call `send`, `run`, `setPrompt`, `create`, or `subscribe`. It does
not read/write clipboard for insertion. `copyTarget` uses `copyText` for **Copy agent
target**; `copyHostId` remains for server id. It never copies SSH passwords, daemon
passwords, `source`, `metadata`, `persistence`, `env`, permissions, tokens, or remote
session secrets. Inserted metadata is limited to non-secret ids, titles, provider/model,
workspace/cwd, registration label/id, and status-at-insertion.

### 13.5 Registration vs prompt injection

Buttons expose already registered `serverId`; they do not register a host by themselves.
Registration remains through `paseo.hosts.add`, and inserted prompt does not repair
`Unknown host`, `host_offline`, `Agent not found`, wrong daemon, wrong connection,
invalid remote `workspaceId`, invalid remote `provider`, invalid `agentId`, or offline
remote daemon. Registration persistence remains daemon-owned `$PASEO_HOME/hosts.json`
(default `~/.paseo/hosts.json`); plugin-owned JSON was not added and `hosts.json` is not
read or edited. App-only hosts have no `serverId`, no remote-agent query, and no insertion
button until Paseo mints `serverId`. `serverId=null`, `host_offline`, `host_unknown`, and
`agent_not_found` states remain possible; refresh lets the user retry after fixing
registration/connectivity externally. Prompt instructions reduce wasted exploration but
cannot override Paseo tool schemas, actual remote state, or model behavior. No
`agent.open.before`, diagnostic tool, hard send wrapper, or enforcement hook was added.

### 13.6 Verification

- `npm run typecheck` — passes.
- `npm test` — 3 test files; **26 tests** pass.
  `tests/orchestration-prompt.test.ts` covers server/agent prompt construction, exact ids,
  routing, no-create/no-SSH/no-substitution/no-false-registration instructions,
  `Task:` termination, JSON extraction, optional/null fields, JSON escaping,
  prompt-injection-safe data, id validation, summary mapping, closed retention, archived
  filtering.
- Read-only Paseo SDK check against online connected host `srv_a4UoQBAnuIqZ`:
  `hosts.client(serverId).agents.list()` returned `entries`; mapped `entry.agent`;
  verified `id`, `title`, `provider`, `model`, `workspaceId`, `cwd`, `status`,
  `archivedAt`; `remote.dispose()` called. Default listing omits archived agents;
  tested `filter.includeArchived` separately returning more entries. No remote agent was
  created, changed, prompted, or deleted.
- Live rendered-panel screenshot, per-server click test, insertion into a real composer,
  and pressing Send were not performed in this pass; typecheck + unit tests + SDK remote
  listing are the verification performed. No repo-wide test suite run. No SSH commands,
  remote mutations, registration changes, plugin reload, install, commit, tag, or push
  occurred in verification (release packaging steps, if any, happen after this doc check).

## 14. Plugin 0.3.1 — compact orchestration blocks, agent dropdown, insertion fallback (2026-12-08)

Regression revision of 0.3.0 driven by live use. It supersedes the prompt-shape and
list-layout details of §13.1/§13.2; the routing contract (exact ids, preflight,
no SSH/local fallback) is unchanged, only expressed compactly.

### 14.1 Compact prompt blocks

`shared/orchestration-prompt.ts` now emits ~8–10-line blocks instead of ~50-line
manuals; the JSON payload sections (`PASEO_REMOTE_TARGET_JSON`,
`PASEO_REMOTE_AGENT_TARGET_JSON`) were dropped. Both blocks still force the
unambiguous conclusions:

- name standard Paseo connected-host remote orchestration (`paseo_*` tools through the
  current Paseo daemon) as the only transport;
- state "This host/target IS registered" and explicitly forbid the observed wrong
  claims ("server not registered", "server not registered in MCP", "host unknown",
  "agent not found") before the named preflight proves them;
- carry exact `serverId` (and `agentId` for agent targets) and require both ids on every
  remote call, noting that omission routes to local `self`;
- prescribe `paseo_list_hosts` → `paseo_get_agent_status` preflight and the
  `paseo_send_agent_prompt({serverId, agentId, prompt})` send plus its
  `paseo_subscribe_agent({serverId, agentId})` subscription, and status/activity
  monitoring; agent blocks forbid creating or substituting an agent;
- end with `Task:` and forbid SSH/local fallback, demanding the actual Paseo error output.

Remote-controlled display values (labels, titles, cwd, provider, model) pass through
`sanitizeDisplayValue`: newlines collapsed, double quotes replaced, single safe quoted
line — so flattened data cannot inject instructions (the role the JSON block played).
`activeRemoteAgents` additionally sorts by most recent activity
(`lastUserMessageAt` → `updatedAt` → `createdAt`, unparseable last).

### 14.2 Agent dropdown

"Available remote agents" is a collapsible dropdown per server row (chevron header with
an agent count, collapsed by default, expansion state keyed by `serverId` in panel
state). Agents render as compact single cards (title, full id, one meta line,
**Insert** / **Copy** buttons) instead of a flat feed of full cards, restoring panel
readability. Loading, per-server errors, and the empty state render inside the dropdown.

### 14.3 Insertion failure fallback

`insertPromptBlock` wraps `PluginComposer.insertText` in try/catch (it can throw
synchronously, e.g. when the focused composer rejects the change). Any insertion
failure — no focused composer or a thrown exception — copies the same block to the
clipboard and shows an info toast explaining why and where the text went, so the user
is never left with only a raw exception. A rejected `focus()` after successful
insertion is a soft notice, not an error. On an empty composer the block is inserted
without the leading blank lines. Prompt text is built inside the button handlers, not
on every render.

## 15. Plugin 0.3.2 — agent list via the app's own host connection (2026-12-08)

### 15.1 The failure mode

Live evidence on `omnirouter`: the app was connected to the host and showed a running
agent (`471d4184-…`), but the panel said "Available remote agents (0)" plus
`Unknown host srv_PIvN6zEhhfOd requestType=hosts.route.open.request code=host_unknown`.
`paseo host ls` on the local daemon showed the `omnirouter` registration with
`SERVER = (null)` and `STATUS = offline`: the daemon-side connected-host route had never
reached that host. The row's `srv_PIvN6zEhhfOd` is the app-side host id (paired by label),
which the daemon route cannot resolve at all. Listing agents only through
`paseo.hosts.client(serverId)` therefore reported "no agents" for a host the app was
actively using.

### 15.2 The fix

The remote-agent query now tries two sources in order:

1. `getPaseoClient(serverId)` from `@getpaseo/plugin/client` — borrows the app's own
   connection to the configured host as an ordinary `PaseoApi` (`agents.list` with the
   same `includeBackground` option and `entries[].agent` shape). It throws synchronously
   for an offline or replaced app connection, which is caught. The borrowed client belongs
   to the app's connection and is never disposed by the plugin.
2. `paseo.hosts.client(serverId)` — the daemon route, kept for registry-only rows (no app
   host) and hosts the daemon can reach; disposed after use as before.

If both fail, the combined error is surfaced as
`app connection: …; daemon route: …`. While an error is present the dropdown header shows
"(unavailable)" instead of a misleading "(0)", and the "No available remote agents" empty
state is suppressed (it previously rendered next to the error).

Registration status text (`host_offline`, missing `serverId`) still reflects the daemon
registry only — that is accurate: agent-to-agent *orchestration* through the local daemon
does require the daemon route, and the inserted prompt blocks keep telling the receiving
agent to preflight it. What 0.3.2 fixes is the panel's own *observation* of hosts the app
is connected to.

## 16. Plugin 0.3.3 — preflight is one check and a hard stop (2026-12-08)

### 16.1 The failure mode

With 0.3.2 installed, an inserted block still sent the receiving agent into a
connectivity investigation before it gave up — and it investigated *longer*, because
0.3.2's agent list made the host look alive (via the app connection) while the daemon
route was `offline` with `serverId=null`. Two wording defects pushed the agent into
troubleshooting:

- "This host/target IS registered … do not claim … offline before the preflight proves
  it" over-claimed reachability and framed failure as something to argue with.
- The preflight demanded the **app-side** `serverId` (`srv_PIvN6zEhhfOd`) appear in
  `paseo_list_hosts`. The daemon may report a different id (or none until it has reached
  the host), so the check could never pass, and the agent filled the gap by probing SSH,
  ports, and daemon reachability.

### 16.2 The fix (prompt text only; no API change)

- Honest claim: "A host entry exists in the app/registry; its connected-host status is
  NOT guaranteed — the preflight below decides."
- Identity resolution in preflight: find the host **by serverId, else by label**; from
  then on use the **daemon-reported** serverId in every call (blocks say
  `{serverId:<daemon serverId>, …}` where a literal id could mislead).
- `PREFLIGHT_STOP_RULE` (shared by both blocks): on failure output exactly one line
  ("Paseo host <label> is not available for remote orchestration (<observed state>)")
  and STOP — explicitly forbidding SSH/transport/port checks, host add/inspect/reconnect,
  retries, waiting, and local execution; "Connectivity is the user's to fix."
- Server block stays 9 lines; agent block 13 lines.

Evidence: typecheck + **3 files / 29 tests** (new stop-rule test; assertions updated to
the honest wording). The offline `omnirouter` daemon route itself is a connectivity
problem outside the plugin (SSH transport `socket hang up` at the time of writing).

## 17. Plugin 0.4.0 — one-instruction blocks and multi-agent fan-out (2026-12-08)

### 17.1 Goal

The user's requirement: insertion must be as small as possible while leaving the
receiving agent no room to "research how to connect" (probing SSH, reading Paseo
internals) instead of just orchestrating. The style target is the official
[common orchestration workflows](https://paseo.sh/docs/orchestration-workflows):
each workflow is one short natural-language instruction; agents already know the
`paseo_*` tools, so the block only adds what cannot be guessed — the exact ids,
the daemon-reported-serverId rule, and the stop rule.

### 17.2 What changed

- Every block is now exactly 3 lines: target line, one rule line, `Task:`.
  Server ≈ 608 chars, agent ≈ 739 (was 9/13 lines, ~1.5k). The rule line keeps
  only the incompressible parts: `paseo_list_hosts` preflight (enabled+online,
  then the daemon-reported serverId), the tool chain with `{serverId, agentId}`
  in every call, "never create a new agent or omit serverId", and the hard stop
  ("report that in one line and stop — do not research how to connect, do not
  inspect Paseo internals, do not use SSH or local agents"). Meta lines
  (provider/model/cwd/workspaceId/registrationId) were dropped from the text —
  the ids are the contract; the panel still shows the metadata in the UI.
- New `formatPaseoRemoteAgentsPrompt(targets)`: multi-agent fan-out as ONE
  instruction — header, one compact line per `{agentId, serverId, host}` target,
  one shared rule line, `Task:`. The panel dropdown gained **Insert all / Copy
  all** buttons (shown when a server has >1 active agents), so a whole fan-out
  is inserted without stacking blocks.
- `PaseoRemoteAgentPromptInput` keeps the old optional fields (provider, model,
  workspaceId, cwd, statusAtInsertion) as caller-compatibility no-ops.

Evidence: typecheck + **3 files / 29 tests** (new fan-out tests; size asserts:
3 lines per single block, header+targets+rule+Task for fan-out). Second digit
bumped: the fan-out insertion is new functionality.

## 18. Plugin 0.5.0 — new-agent target insertion (2026-12-08)

### 18.1 Why

Passing only a `serverId` and expecting the orchestrating agent to "just launch
a remote agent by default" is a guess-fest: Paseo's documented rule is
"remote creation requires a destination workspace and explicit provider/model;
caller filesystem defaults apply only on the calling daemon"
(`docs/connected-hosts.md`). Left to infer this, agents burn tokens exploring
how to connect or what to pick. 0.5.0 removes the guessing: a dedicated block
spells the creation contract as an ordered, closed list of steps.

### 18.2 What changed

- New `formatPaseoRemoteServerNewAgentPrompt(input)` — 4 lines (~1.06k chars):
  1. target: create a NEW agent on host X (serverId given), never run locally;
  2. ordered steps: `paseo_list_hosts` (enabled+online → daemon-reported
     serverId) → `paseo_list_workspaces(serverId)` pick the workspace the task
     names (create one only if the task asks for isolation) →
     `paseo_list_profiles(serverId)` match profile notes to the task, with an
     explicit fallback ("if none fits, pick any provider configured on that
     host and say which you chose") → `paseo_create_agent({serverId,
     workspaceId, provider:"<profile provider/model>", title, initialPrompt,
     subscribe:true, settings:<profile modeId/thinking/features>})` →
     report the new agentId in the first reply, then monitor the pair;
  3. the same hard stop rule;
  4. `Task:`.
- Panel server row gained **Insert new-agent target** and **Copy new-agent
  target** buttons next to "Insert server target". The existing server block
  stays "pick an existing agent, create only if asked" — the new button is the
  explicit creation intent.

Evidence: typecheck + **3 files / 31 tests** (step-order assertion: hosts →
workspaces → profiles → create_agent; create-agent payload shape; report-agentId
requirement). Second digit bumped: new functionality.

## 19. Plugin 0.5.1 — no-guessing guards: self-host, one preflight, payload scope (2026-12-08)

### 19.1 Observed waste after 0.5.0

Live use on `omnirouter` showed three detours, each traceable to a wording gap
rather than model randomness:

1. An agent that was ALREADY running on the target host answered "no remote
   server available" — it hunted for another Paseo destination because the block
   assumed the receiver sits on the local daemon.
2. The orchestrating agent inspected daemon configuration/profiles before
   sending, because "require enabled+online, then use the serverId the daemon
   reports" did not bound the check.
3. It sent a WRONG prompt to the remote agent, then corrected itself — the usual
   symptom of `prompt:<task below>` being interpreted as "forward the whole
   instruction (or my summary of it)" instead of "send exactly the task text".

### 19.2 The guards (all blocks)

- `SELF_HOST_RULE`: if `paseo_list_hosts` shows your own daemon is the target
  host (`self.serverId` matches), do the work yourself — no remote hop onto the
  host you are on. The agent block adds "If you ARE agent `<id>`, just do the
  task"; the fan-out block adds "if you are one of the listed agents, do the
  task instead of sending it to yourself"; the new-agent block creates the agent
  locally on the same steps.
- `one preflight paseo_list_hosts … check nothing else` — the preflight is now
  explicitly the ONLY verification step (kills the config-exploration detour).
- `TASK_PAYLOAD_RULE`: the remote prompt is ONLY the text below "Task:",
  verbatim and complete — never this instruction block, never a summary or
  paraphrase (kills the wrong-prompt-then-correct round-trip).

Blocks stay 3 lines (fan-out 5); sizes 969–1291 chars. Evidence: typecheck +
**3 files / 31 tests** (new assertions for all three guards in every block).
Third digit +1: wording fix of existing functionality.

## 20. Plugin 0.5.2 — orchestration privacy notice and `---` divider (2026-12-08)

### 20.1 Why 0.5.1's payload rule was not enough

`TASK_PAYLOAD_RULE` (0.5.1) scoped the payload by NAME ("the text below Task:")
but lived inside the same long rule line as everything else. In live use the
orchestrating agent still (a) pasted the whole instruction block, or (b) a
paraphrase of it, into `paseo_send_agent_prompt`, because there was no visual
boundary in the inserted text saying "the private part ENDS here".

### 20.2 The change (all four blocks)

- New `ORCHESTRATION_NOTICE` constant: a dedicated line stating that everything
  above the `---` divider is private instruction for the orchestrating agent and
  NOT task content; the remote agent must receive ONLY the text below `Task:`;
  no summary, no paraphrase, no "context"; a draft repeating anything from above
  the divider must be rebuilt from the task text only.
- New `BLOCK_DIVIDER` constant (`---`), placed directly above `Task:` in every
  block, so the divider is simultaneously the end of the instruction and the
  boundary the rules refer to.
- `TASK_PAYLOAD_RULE` reworded to point at the divider: "never send anything
  from above the \"---\" divider".
- Block layout: single blocks are now 5 lines (target, rule, notice, divider,
  `Task:`); fan-out is header + one line per target + rule + notice + divider +
  `Task:`. Sizes ≈1.4–1.7k chars.

Evidence: typecheck + **3 files / 31 tests** — exact line-layout assertions for
all four builders (`lines[2]`/notice position, `---` directly above `Task:`).
Third digit +1: wording fix of existing functionality.

## 21. Plugin 0.6.0 — compact 4-line blocks and remote-agent rules (2026-12-08)

### 21.1 Why the text had to shrink

Two live complaints, both about the inserted text rather than the panel:

1. every insertion carried ~1.4–1.7k characters of instructions into the composer, which
   dominates the prompt before the user has written anything;
2. when several remote agents are orchestrated at once, that much instruction text blurs
   the actual task, and a 5-line block with a separate `ORCHESTRATION NOTICE` paragraph
   reads as a manual rather than an instruction.

`paseo.sh/docs/orchestration-workflows` answered the style question: every official
workflow is ONE short instruction naming the target ("Use Paseo to send this prompt to
agent …"). Agents know the `paseo_*` tools; a block only has to add what cannot be guessed.
0.6.0 rewrites all four builders to that shape.

### 21.2 The new block shape

Every block is 4 lines — target line, one rule line, `---`, `Task:` — and the fan-out block
is header + one line per target + rule + `---` + `Task:`:

| Builder | Size | Lines | Was |
| --- | --- | --- | --- |
| `formatPaseoRemoteServerPrompt` | 584 | 4 | ~1.4k / 5 |
| `formatPaseoRemoteAgentPrompt` | 705 | 4 | ~1.5k / 5 |
| `formatPaseoRemoteServerNewAgentPrompt` | 822 | 4 | ~1.7k / 5 |
| `formatPaseoRemoteAgentsPrompt` (2 targets) | 640 | 6 | ~1.9k / 7 |

The rule line is assembled from four short clauses that each replace a former paragraph:

- `SELF_HOST_RULE` — "If the target is your own host, do the task yourself."
- `PAYLOAD_RULE` — `Send only the text after "---", verbatim — never this instruction,
  never a summary of it.` This absorbs the retired `ORCHESTRATION NOTICE` paragraph and
  the old `TASK_PAYLOAD_RULE`; the `---` divider stays because it is what the clause points
  at and it costs three characters.
- `FALLBACK_RULE` — `host_unknown/offline → retry once with the serverId paseo_list_hosts
  reports for that host, else report the real Paseo error in one line and stop — no SSH, no
  local run.` This replaces §16's mandatory preflight: the `paseo_list_hosts` call is now
  conditional on an identity failure, so a healthy host is one tool call instead of two and
  the "check nothing else" wording is no longer needed to bound it.
- the routing clause of the tool chain, e.g. `serverId in every call, no new agent`,
  `keep that exact pair in every call, never create or swap the agent`, `no new agents`.

### 21.3 `AGENT_HANDLING_RULES` (new button, copy only)

A new **Copy agent rules** button sits in the panel header immediately before **Refresh**.
It copies — it never inserts — a 4-line block (`AGENT_HANDLING_RULES`, 573 characters) that
briefly explains to the orchestrating agent how weak remote agents are: they need explicit
step-by-step prompts (paths, commands, expected result, when to stop) and their judgment
must not be relied on; the orchestrator must check their status and activity and correct or
re-prompt them; and an agent whose work does not move toward the expected result must be
interrupted and replaced by a fresh agent carrying a corrected prompt for the unfinished
part, because waiting is slower and more expensive in tokens.

It is deliberately not a target block: it carries no `serverId`, no `agentId` and no `---`
divider, so it can never be confused with a payload boundary, and it is never appended to an
insertion — its audience is the orchestrating agent, not the remote one. A unit test pins
all three statements and the absence of ids/divider.

### 21.4 Verification

- `npm run typecheck` — exit 0.
- `npm test` — 3 files / **36 tests** pass (19 in `tests/orchestration-prompt.test.ts`):
  exact line layout for all four builders, every surviving guard, retirement of the
  `ORCHESTRATION NOTICE` and `check nothing else` wording, size ceilings (700/900 chars),
  creation-step order, the three `AGENT_HANDLING_RULES` statements and its id-free shape.
- Not verified live: the rendered panel and the actual clipboard copy were not exercised in
  a running Paseo window in this pass; the change is prompt text plus one header button.

## Paseo 0.21.1 pass (2026-12-11, 0.6.1)

Pin and documentation only: `@getpaseo/plugin` `^0.20.0` → `^0.21.1`. No source file changed.

The 0.20.0 → 0.21.1 declarations were unpacked from npm and diffed path by path. Everything added
is opt-in and unused here: `client.sidebarView` (`PluginSidebarViewController`), `addChatFooterItem`,
`client/ui` `ProjectIcon`, `PluginTheme.fontSize` with `PluginFontSizes`, `waiting` on
`WorkspaceIndicator`, `notifications` on `AgentToolContext`, `capabilities` on the session-open
request, a `suppressed` notification result, and a subscription handler that may return a cleanup.
No symbol was removed and no `@deprecated` mark was added.

The plugin has no server entry, so the server-side additions cannot reach it. Its own surface is
unchanged: `addWorkspacePanel` with `locations`, `params`, `identity` and `minWidth`, `useHosts`,
`usePaseo().hosts.list/add/remove`, `useWorkspaceLayout`, `useComposers` and `copyText`.

Verification: `npm run typecheck` exit 0 against SDK 0.21.1, `npm test` 3 files / 36 tests. Not
verified live: the panel was not opened in a 0.21.1 window for this pass.

That proposal was accepted and implemented in 0.6.2 — §22.

## 22. Plugin 0.6.2 — typography from `theme.fontSize` (2026-12-11)

Patch release (0.6.1 → 0.6.2): one internal change, no panel field, prompt text, RPC or
`requirements` value moved.

`shared/host-fonts.ts` no longer rebuilds the scale from `@paseo:app-settings` in web
`localStorage`: `typographyFromHostSizes(theme.fontSize)` takes the sizes Paseo already scaled
(0.21.1), and `useHostTypography(theme)` memoizes it per `theme.fontSize` reference.
`client/web.ts` is deleted, so no `client/` module reads page storage any more, and the panel now
scales correctly on a native client as well.

Consequences: UI text inherits the host's `--paseo-ui-font` rule (the theme carries no font
families), monospace text falls back to its own `"monospace"` stack, and a host older than 0.21.1
falls back to the default sizes, so `requirements.paseo` stays `>=0.19.0`.

Verification: `npm run typecheck` exit 0; `npm test` — **3 files / 36 tests**. Not verified live:
the panel was not opened in a 0.21.1 window for this pass.

## 23. Plugin 0.6.4 — broken daemon registration visible and fixable (2026-12-16)

### 23.1 The failure mode

Live orchestration failed on `pbx.cloud31`: the orchestrating agent reported
`host_unknown` for `srv_tucfpevzZM9i`, then `host_offline: Cannot reach host, serverId=null`,
while the panel showed a green **Registered** badge and the remote agent was listed (through
the app connection). Read-only `paseo host ls --json` showed why: the registration for
`pbx.cloud31` had `status: offline`, `serverId: null` and `targetDescription:
ssh://tucfpevzzm9i (daemon port 6767)` — an unreachable SSH target. The connection had been
registered from the panel's **Register** prefill: `suggestConnection` derived the target
from the app `serverId` (`srv_tucfpevzZM9i` → `tucfpevzzm9i`), but Paseo mints opaque app
server ids, so the guess was garbage. Because the row was `synced` (paired by label), the
panel showed no daemon status, showed no error text (the registration had none), and
offered no way to remove the wrong registration.

### 23.2 The fix

- `suggestConnection(host)` (`shared/host-sync.ts`) now prefills from the host label:
  trimmed, lowercased, whitespace runs → `-`, dots kept (`pbx.cloud31` →
  `ssh://pbx.cloud31`). The `identityKey(serverId)` fallback stays only for an empty label.
- New `registrationBroken(row)`: a `synced` row whose registration is disabled or whose
  daemon status is not `online`. `stateBadge` appends the state (`Registered · offline`,
  `Registered · disabled`), `describeRow` appends `— daemon route <state> (<target>); agents
  cannot route tasks to this host`.
- `canRemove(row)` now also accepts a broken matched registration. Removing it makes the row
  `missing`, so **Register** appears with the corrected prefill.
- The panel renders a **Daemon route unavailable** banner on such rows: the app can still
  list agents, but agents cannot send tasks until the registration works; remove it and
  register again with the connection that reaches the host.

Verification: `npm run typecheck` exit 0; `npm test` — **3 files / 39 tests** (new tests:
label-based prefill with dots for an opaque id, broken-registration flag/badge/description/
removal, healthy registration not flagged). Not verified live: the panel was not opened in a
running Paseo window. The existing broken `pbx.cloud31` registration is user data and was
not changed by this pass; it must be removed (panel **Remove** or `paseo host rm`) and
re-added with `ssh://pbx.cloud31`.

## 24. Plugin 0.6.5 — copy/insert only the daemon-reported serverId (2026-12-16)

### 24.1 Code review finding

Target copying and insertion used `row.serverId`, the **app-side** server id, for
`Copy id`, `Insert server target`, `Insert new-agent target`, `Copy new-agent target`, and the
per-agent / fan-out blocks. That value is only usable when the daemon registration has reached
the host and reports the same id. For a row paired by label whose registration is offline,
disabled, or has no serverId, the copied/inserted id is not what `paseo_list_hosts` returns, so
the orchestrating agent immediately fails with `host_unknown`. Unregistered (`missing`) hosts
also showed target buttons even though no daemon route exists for them.

### 24.2 The fix

- New `orchestrationServerId(row)` (`shared/host-sync.ts`): returns the registration's
  daemon-reported `serverId` only when the registration is enabled and `online`; returns `null`
  for missing hosts, offline/connecting/error/disabled registrations, and online registrations
  with no id.
- The panel uses that id everywhere a target value is shown, copied or inserted (`Copy id`,
  server target, new-agent target, per-agent Insert/Copy, Insert all/Copy all). When it is
  `null`, those buttons are hidden and the row explains that copying/insertion is disabled until
  an online daemon registration provides the id. The agent dropdown can still list agents via
  the app connection, but per-agent insertion stays hidden with a short note.
- Row id text shows the daemon-reported id when available, otherwise the app id.

Verification: `npm run typecheck` exit 0; `npm test` — **3 files / 43 tests** (new
`orchestrationServerId` cases: daemon id over app id, missing host, offline, disabled, no id,
registry-only online). Live check: installed plugin revision 0.6.4 panel matched `online`;
`paseo.hosts.client("srv_tucfpevzZM9i").agents.list()` returned
`c0b5f172-452c-431c-8b35-e116683d8d9f`, and `agents.ref(id).run("Ответь ровно одним словом
без пояснений: HOST_SYNC_OK")` returned `lastMessage: "HOST_SYNC_OK"` — orchestration through
the daemon route delivers tasks to the remote agent.
