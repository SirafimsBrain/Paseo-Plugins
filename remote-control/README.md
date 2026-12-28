# remote-control

Local-only remote control console for Paseo: groups and connections for SSH/RDP/VNC whose logins and passwords live in a pass-backed secret storage, with every session launched from the Paseo sidebar.

**Status: 1.3.1.** Released and in live use. The 1.0.0 freeze was lifted by the customer for one feature — the Motty backup import (1.3.1), which also added connection tags and notes; the release policy is in `__doc.md` and the freeze rules in `PLAN.md` §8. Known limitations are listed below and in `__doc.md`.

Terminals are **Paseo workspace terminals**. `remote-control` asks the daemon for one with `paseo.terminals.create()` and the app opens it as a terminal tab of that workspace — the same model Orca uses for its terminal tabs (host-owned PTY, terminal view owned by the tab). The plugin runs no PTY of its own and renders no terminal in a browser page: there is no terminal emulator code in this package.

What it does:

- **The secret storage is the foundation, opened once.** On first run the *Remote Control* sidebar panel asks you to **create the master password**; afterwards it only shows an unlock field when the storage is locked. Groups with their connections appear in the panel **only after** the storage is open, and while it stays open nothing asks for anything (auto-lock is off by default). The panel and the connection form never collect the master password — first run and unlock are the only places it is typed.
- **Connections carry their credentials.** The *New connection* / *Edit connection* dialogs in the console take group, name, protocol, host, port, login **and password** — no master-password field: the storage must already be open, otherwise the save is refused with a message pointing at the panel (before any row is written). The password goes to the storage under `connections/<id>/password`; the database and every API response stay free of values. On edit the login and settings change like any column, and the password can be replaced (empty field = keep) or cleared (`password: ""`).
- **RDP connections carry the full FreeRDP 3 option set.** Choosing *RDP* in the connection dialog shows the domain plus collapsed *Advanced (RDP)* groups — display, performance, redirection, security, RD Gateway (host, port, gateway login/domain, usage method, and a gateway password that lives in the secret storage and reaches FreeRDP on stdin as the second line after the connection password — never in argv), keyboard, network and codecs — ported from `rdp-pilot` with its defaults (new connections pre-fill them). A gateway with its own login refuses to launch until its password is stored, and a gateway without one reuses the connection credentials. The options are validated against the protocol schema before anything is stored, and a launch maps them onto argv group by group; connections created before this keep exactly their previous command line, and no option ever carries a secret.
- **VNC connections are the vnc-pilot port.** Choosing *VNC* shows the VNC field groups: viewer, display number, custom binary, view-only/fullscreen/shared, quality, compression, encoding and colour depth, the TigerVNC/TurboVNC groups and an extra-arguments line. Nine viewers are supported — TigerVNC, TurboVNC, TightVNC, RealVNC, Remmina, KRDC, Vinagre, gvncviewer and a custom binary. The viewer list is discovered on this machine: a shared `vncviewer` is identified by its version output, so TigerVNC/TurboVNC/TightVNC/RealVNC are never launched with another product's flags. Targets follow vnc-pilot (`host:display` when a display number is set, otherwise `host::port`, `vnc://host:port` for GUI clients, IPv6 in brackets), and each viewer gets only the options it really supports. A display number wins over the port; a port embedded in the host wins over the connection row.
- **Secrets cannot be managed manually.** There is no Secrets screen and no `/api/secrets` API: creating, replacing or removing a secret happens only through a connection's create/edit form; setup and unlock happen only in the panel and native surfaces (RPC). Locking is the one exception: *Lock now* in the console's Settings and the *Lock remote-control vault* Command Center item drop the cached passphrase without touching any secret (`POST /api/vault/lock`).
- **`~/.ssh/config` is managed read-modify-write, never regenerated.** The console's *ssh-config* action on an SSH row writes one `Host` block for that connection — `HostName`, `User`, `Port`, optional `IdentityFile` and `ProxyJump`, with the alias from *Advanced (SSH)* or a slug of the connection name — marked by a `# remote-control: <connection id>` comment above the `Host` line. Everything else in the file survives byte for byte: hand-written blocks, wildcard rules, `Match` blocks, unknown directives, comments. `Include`s are followed, and a block that already lives in an included file is updated there. Writes are atomic (same-directory temp file, rename, mode preserved), refuse a symlink, keep the previous file as `<config>.remote-control.bak`, and are revision-checked — a hand edit made while the console was open is reported instead of overwritten. A hand-written block that already uses the alias is **refused**, never taken over; pick another alias. *Sync all SSH connections* in Settings does the same for every SSH row.
- **Copy key to server.** The *copy key* action on an SSH row deploys a public key into the remote `authorized_keys` with ssh-copy-id semantics over the plugin's own ssh path: the connection's explicit *public key* path, else its *Identity file* + `.pub`, else the public half of the identity stored in the vault (derived with `ssh-keygen -y`), else `~/.ssh/id_{ed25519,ecdsa,rsa}.pub`. The remote command creates `~/.ssh` with `700` and `authorized_keys` with `600`, greps for the exact key line and appends only when it is absent, so repeating the action is harmless. The stored password is used through the askpass helper; without one ssh runs in `BatchMode=yes` and fails fast. The response carries the key type and its `SHA256:` fingerprint, never the private key.
- **Launch from the right sidebar panel.** The panel shows the group tree with connections: **ssh** with *Open in tab* becomes a terminal tab of the current workspace, **rdp**/**vnc** with *Open window* open their own desktop window on this machine (the RDP client is discovered per display server — `wlfreerdp3` first on Wayland, `xfreerdp3` otherwise, with `REMOTE_CONTROL_RDP_BIN` or the Settings override taking precedence — and reads the password from stdin; VNC viewers get a `vncpasswd -f` file, a temporary Remmina profile, or — without `vncpasswd` — TigerVNC/TurboVNC's `VNC_PASSWORD`; credentials never appear in `ps`). A connection with a stored password refuses to launch while the storage is locked, and the panel flips to the unlock form.
- **SSH** — the launch builds the `ssh` argv, materialises the identity file and askpass helper from the storage into a per-session run directory, and opens the session as a terminal tab running a small `/bin/sh` wrapper that exports the askpass variables, runs `ssh`, then deletes the run directory. Secrets never enter argv, the process environment of the wrapper's caller, or the console page.
- **Console** — loopback HTTP server on `127.0.0.1` with a per-instance token (`GET /health`, `/api/state`, `/api/events` SSE, `/api/settings`, `/api/sessions`, `/api/vnc/clients`, `/api/terminals`, `/api/connections`, `/api/connections/:id/{test,copy-key}`, `/api/ssh-config`, `/api/ssh-config/sync`, `/api/groups`, `/api/export`, `/api/import`, `/api/import/motty`, `GET /api/vault/status`, `POST /api/vault/lock`); *Open console* opens it as the central tab with all plugin settings, in the Paseo workspace browser or the external browser.
- **The Sessions view covers every kind and stays live.** One table for Paseo terminal tabs (`local`, `ssh`) and the RDP/VNC desktop windows the plugin spawned, with filters for kind, connection and free text, optional grouping by connection, per-row and bulk `kill` (select rows → *Kill selected*), and a *Surface* column. SSH/local rows say they are Paseo tabs and RDP/VNC rows say they are desktop windows; a closed window keeps its row as `exited (code)` — the launcher records the exit code — with a *remove* action instead of *kill* (a window whose death the plugin never observed shows `exited` without a code); the per-row *open* / *focus window* action states where the session lives (Paseo has no API to focus an existing tab, and a window belongs to the window manager — the plugin does not pretend otherwise). External-window changes are pushed over SSE (`event: sessions`), so kills and new windows appear immediately; daemon-owned tabs are polled every 5 s because the daemon exposes no change event for them. SSH and local rows also offer **peek**: a read-only modal with the last 200 lines of the terminal's scrollback, fetched with a single `paseo.terminals.ref(id).capture({ stripAnsi: true })` and a *Refresh* button. Nothing is typed into the terminal and no stream is subscribed — the tab and its PTY stay the daemon's. A console opened without a live Paseo API still shows the external windows with an explicit warning instead of an empty error.
- **Settings in the console** — the *Settings* view edits the console port (`0` = ephemeral; changing it restarts the listener with the debounced endpoint, so the current tab's origin stops and the console is reopened from the panel), vault auto-lock in minutes, the pass store directory (`PASSWORD_STORE_DIR`; changing it relocks the vault and points it at the new directory without a daemon restart), and explicit RDP/VNC client paths (empty = discovery; a connection's own viewer still wins). *Lock now* is there too. Everything is persisted in the plugin store and visible in `GET /api/state` together with the vault status and the resolved console endpoint.
- **Commands** — `/remote console | new | lock` in the composer, a sidebar row (terminal icon, highlights while the console screen is open) and three Command Center items: *Open remote-control console*, *New remote connection* (opens the console directly on the connection form) and *Lock remote-control vault.*
- **Vault** — password-store.org layout under `$PASEO_HOME/pass-store` with an isolated `GNUPGHOME`, unlocked once with the master password and locked on plugin cleanup or by button.
- **Export / import of connections** — the *Export* and *Import* buttons in the console's Connections view move the whole set (group tree, every connection parameter, **including stored logins and passwords**) as one JSON file: export it, carry it to another machine, import it, and the connections work immediately without hunting for credentials. An optional passphrase seals the file with AES-256-GCM (scrypt key derivation); without one the file is plain JSON. Import merges by default (matching connections are updated, nothing is duplicated) or replaces the whole set. The storage must be open to export or import secrets. Each connection also carries **tags** and a **note** (shown in the Tags column and editable in the form), and both travel with the bundle.
- **Motty backup import** — *Import Motty* takes a `.mottybak` written by [Motty](https://github.com/t8y2/motty) (*Backup & sync → Export*) and brings its **ssh, rdp and vnc** hosts across: nested group folders become nested groups, tags and notes are kept, stored passwords are restored into this machine's secret storage, and the options Motty has in common with this plugin are mapped (RDP domain, clipboard, sound, all monitors, colour depth, resolution, standard/TLS security; VNC clipboard, colour depth, encoding). The file is opened with the password it was exported with (Argon2id + AES-256-GCM, read with `node:crypto.argon2`, no native dependency). Merge is the only mode: a connection matching protocol+host+port+login+name is updated, the rest are created, so the same backup can be imported twice safely. Hosts on other protocols (telnet, serial, WSL) and deleted records are counted as skipped; jump hosts (`via_ssh`/proxy tunnels), private keys, OTP secrets, snippets, notes pages, forwards and `known_hosts` are not imported.
- **Service actions in the Connections view** — rows are grouped into sections per group (tree order, nested groups indent, root-level rows under "(no group)", empty groups stay visible), so it is always clear where a connection was created; every row carries its **auth column**: a proven `payload.auth` wins, otherwise RDP and VNC show `password` (the only method they support) and SSH shows `unknown` until a test proves key or password. Two actions: **duplicate** opens a prefilled copy dialog — the name continues the chain `name` → `name_copy` → `name_copy1`… (uniqueness is guaranteed by incrementing, never a name clash), the stored secrets are copied with the connection, and cancelling creates nothing; **test** probes an SSH host, first with the public key only (`BatchMode=yes`, so success means real key auth) and then with the stored password through the askpass helper, recording the outcome in the flag. A failed test never clears a proven flag; changing host/port/protocol/login resets it to `unknown`.
- **Ghostty config import** — discovery → parser → mapper → preview/apply REST for the system Ghostty config (settings are stored; they no longer feed a terminal renderer).

Requires a Paseo daemon with workspace terminals (>= 0.7.3) and Linux for the shipped tooling assumptions (FreeRDP **3** for RDP windows — `xfreerdp3`/`wlfreerdp3`, or an explicit `REMOTE_CONTROL_RDP_BIN`/Settings override; a client that reports FreeRDP 2 is refused with an explicit error rather than half-translated; one of the supported VNC viewers plus `vncpasswd` for password-file launches on VNC).

See `__doc.md` for the technical design and `PLAN.md` for the roadmap.

## Version 1.6.0 — the accepted Paseo 0.21.1 proposals (2026-12-11)

- **Show the default sidebar** on the console screen calls `client.sidebarView.selectDefault()`,
  so a device that switched the sidebar to the Remote Control view returns to the stock tree
  without a detour through Settings → Sidebar (a host older than 0.21.1 has no controller and the
  button does nothing).
- The session-exit notification set drops ids that left the registry, so a long-running daemon no
  longer keeps one string per finished window.

## Version 1.1.0 — the Paseo 0.16.0 recommendations (2026-11-16)
The ten improvements recorded after the compatibility pass, built on the 0.16.0
surface:

- **Live activity** — a `remote-control.activity` subscription pushes one
  snapshot (terminals, RDP/VNC windows, vault state, console URL), so the panel
  and the screen stop polling `state` and a lock or a window launch shows up
  everywhere at once.
- **The console token leaves the URL** — `GET /?token=…` answers `302` with an
  `HttpOnly; SameSite=Strict` session cookie and the token is dropped from the
  address, so it stops living in browser history and access logs.
- **A sidebar view** (`addSidebarView`) — connections and the active
  workspace's live sessions instead of the host's tree, chosen per device.
- **"Connect to host" in the composer** (`addComposerItem`) — inserts
  `ssh -p <port> user@host` for a saved connection at the cursor.
- **Workspace memory** — a launch stamps `remote-control: { connectionId,
  connectionName, protocol, host, at }` onto the workspace; the New-workspace
  item writes the same key while a workspace is being created.
- **`N remote` badge** (`addWorkspaceRowBadgeItem`) on workspace rows with live
  sessions, from `remote-control.workspace.activity`.
- **Binary export** (`remote-control.export`) — writes the backup bundle to the
  daemon host, returns it as `Uint8Array` and reports the file through
  `remote-control.export.status`; the panel has the button.
- **Gallery metadata** — `name`, an icon PNG and a description the built-in
  plugin gallery can show.
- **Concurrent startup** — a pinned console port is retried briefly before the
  ephemeral fallback (0.16.0 starts plugins in parallel).

`requirements.paseo` moved to `>=0.16.0` (the sidebar view, badge, composer item
and subscription are registered on every client load). The Node deprecation
warnings in the plugin log were traced to the host runtime, not this plugin.

**Verification:** typecheck clean (plugin + `console/`), vitest **21 suites /
232 tests**, and a live isolated 0.16.0 daemon where the gallery fields showed
up in `paseo plugin ls`, the cookie trade and cookie-authenticated `/api/state`
worked, and the new RPCs (including the binary export and its status) answered.

## Version 1.2.0 — the Paseo 0.17.1 recommendations (2026-11-22)

The three actionable improvements recorded after the 0.17.1 pass:

- **Live sessions are destinations** — in the sidebar view an ssh session row
  focuses its Paseo terminal tab (`navigation.openTerminal`) and an RDP/VNC row
  moves to the workspace it was launched from (`navigation.openWorkspace`),
  instead of printing the sessions as text. With no active workspace the rows
  stay inert rather than guessing a host.
- **Remote Control beside an agent** (`addAgentPanel`) — the same connections,
  vault form, launch buttons and console in the agent location, scoped to the
  agent's workspace and saying plainly that sessions belong to the workspace,
  not to the agent.
- **The panel's view is remembered** — Connections / Sessions buttons whose
  selection lives in the panel tab (`useTabState`), so a remount, a plugin
  reload or a workspace reopen comes back to the same view; the Sessions view
  lists the workspace's live sessions.

**Verification:** typecheck clean (plugin + `console/`), vitest **21 suites /
232 tests**. The new navigation rows, the agent panel and the remembered view
were **not** clicked through live — no daemon was running.

## Version 1.3.1 — Motty backup import (2026-12-02)

The customer lifted the 1.0.0 freeze for one feature: import connections from a
Motty backup. The plugin gained **connection tags and notes** (model, SQLite
columns, export/import bundle fields, Tags column and form fields), and a new
route and console button for the Motty file.

- **`POST /api/import/motty`** — `{ file, password, mode?: "merge" }`; opens the
  `.mottybak` envelope and imports ssh/rdp/vnc hosts, nested group folders,
  tags, notes and stored passwords. Merge only.
- **`server/import-motty.ts`** — envelope parsing, Argon2id key derivation
  through `node:crypto.argon2` (async, Node 24; no native module), AES-256-GCM
  with the envelope header + salt as additional data, document parsing and the
  Motty → bundle mapping. The bundle then goes through `importBundle()`, so
  group nesting, merge matching and vault writes have one implementation.
- **Motty password sources** — `credential:<id>` (a shared identity), then
  `host:<catalog id>:password` (and `host:<id>:vnc-system-password:<user>` for
  VNC system accounts), then the legacy `password:<account>@<address>:<port>`
  names; OTP secrets and key passphrases are not imported.
- **Known limits** — jump/tunnel hops (`via_ssh`, Motty routes), private keys and
  fingerprints, OTP, snippets, notes pages, forwards, sessions, `known_hosts`,
  colours/icons and RDP console/CredSSP tweaks have no equivalent here and are
  skipped (counted in the report's `skipped`). Hosts on telnet, serial and WSL
  are skipped too.

The UI file picker for a real `.mottybak` is exercised separately (the customer
supplies a sample before the UI debugging pass); the decoder and mapping are
covered by tests that seal a backup exactly the way Motty does.

## Version 1.5.0 — recorded improvements (2026-12-07)

- **Windows windows actually close.** The registry keeps the spawned process handle and, on
  Windows, stops a window with the SDK's `terminateProcess` (`taskkill /T /F`); on POSIX the
  group signal stays, because it reaches the viewer's own helpers and `child.kill()` would
  not. `minWidth: 360` on the panel, `340` on the agent panel.
- **A connection's own tab.** A row's **Focus tab** action opens that connection beside the
  current panel, named `Remote · <name>`; the tree stays whole and the named row is marked.
- **Actions and the console screen.** *Open remote-control console* has `Mod+Shift+M`, *Lock
  remote-control vault* is an action too, and the panel gained a **Console screen** button
  for clients that cannot open a browser tab.

## Compatibility

Paseo **0.23.0 (2026-12-28)** verified, `requirements.paseo >=0.23.0`, SDK `@getpaseo/plugin ^0.23.0` (which also pulls `@getpaseo/client`, `protocol` and `relay` at 0.23.0) — compatible. **1.8.0 adopts the Paseo 0.23.0 APIs**: `server.paseo` for background terminals instead of a stored caller-scoped `context.paseo`, `daemon.read` on read-only RPCs, and `server.dataDir` for the database, Ghostty settings, exports and pass store. **1.7.1 is the 0.23.0 pass** (pin and documentation only; no source change; the `@deprecated` set is unchanged and none is used; plugin RPCs and subscriptions declare no `permissions`, so the new `daemon.manage` default applies and the owner keeps access, while the loopback console keeps its own token). Earlier, Paseo **0.22.4 (2026-12-25)** verified, `requirements.paseo >=0.22.2`, SDK `@getpaseo/plugin ^0.22.4` (which also pulls `@getpaseo/client`, `protocol` and `relay` at 0.22.4) — compatible. **1.7.0 adds a `workspace.archive.before` warning when the workspace still has running Remote Control sessions (RDP/VNC windows or SSH terminals).** `terminateProcessWith` is still declared in `server/process.d.ts` but not exported by `@getpaseo/plugin/server` in 0.22.4, so the POSIX `kill -pid` group signal stays. Earlier, Paseo **0.21.1 (2026-12-11)** verified, `requirements.paseo >=0.16.0`, SDK `@getpaseo/plugin ^0.21.1` (which also pulls `@getpaseo/client`, `protocol` and `relay` at 0.21.1) — compatible. **1.5.1 is the 0.21.1 pass**: the declarations add only opt-in surface, none of it adopted, the notification result may now answer `suppressed` (every send here is fire-and-forget, so nothing changes), and the flaky vault auto-lock test got a window that outlasts one gpg call. Earlier, at 0.20.0 (2026-12-07), `@getpaseo/plugin ^0.20.0` (which also pulls `@getpaseo/client`, `protocol` and `relay` at 0.20.0) was compatible, with **no deprecated API in use**, **no new `@deprecated` mark** in the 0.19.2 → 0.20.0 declarations, and no source change needed; **1.4.5 is the pin-and-documentation release**. Two 0.20.0 behaviour changes are worth recording for this plugin. `openExternalUrl` now enforces Paseo's unified link policy (`javascript:` / `data:` / `file:` are blocked, `http(s)` goes to the system browser): every URL this plugin opens is the console's own loopback `http://127.0.0.1:<port>` address, so nothing it opens is affected — but a future "open the RDP file" action could not use it. And `server/process.d.ts` gained `terminateProcessWith(child, signal, deps)`, the host's own cross-platform process-tree kill with escalation; the plugin still signals the detached process group itself (`process.kill(-pid)` with a pid fallback), which is correct on Linux but does not escalate to `SIGKILL` on a viewer that ignores `SIGTERM` — recorded as a candidate, not applied. Paseo 0.19.0 deprecates `openPanel` in favour of the workspace layout API, which this plugin never called (console entries use `openScreen`, SSH launches go through `paseo.terminals.create`). Its network changes were checked against the URLs it actually builds: the console binds `127.0.0.1`, inside the loopback set 0.19.0 now enforces, and no `*.localhost` URL is emitted. Earlier evidence: the 0.17.1 → 0.18.1 SDK diff is additive only (notifications, `onNotificationOpen`, `terminal.create.before` / `command.run.before`, launch wraps, a read-only `workspaceId` on `agent.create.before`), the `@getpaseo/client` declarations this plugin calls are byte-identical, and every registration, RPC handler, binary payload and `paseo.*` call it makes kept its signature. The floor stays `>=0.16.0` because the APIs it relies on (subscriptions, binary RPC payloads, sidebar views, composer items, New-workspace items, workspace metadata) all arrive in 0.16.0 and nothing newer is adopted; 1.1.1 was the release that adopted the 0.16.0 surface; 1.2.0 implemented the 0.17.1 pass's recommendations (destination rows, an agent-location panel, a remembered panel view). Version **1.3.2** (1.3.0–1.3.1 added the Motty backup import; 1.3.2 is the Paseo 0.19.0 verification patch).

Full detail: [__compatibility.md](./__compatibility.md); technical evidence: [`__doc.md`](./__doc.md) (Compatibility sections).
