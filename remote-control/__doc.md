# remote-control — technical notes

See `PLAN.md` for the full atomic plan, decisions (ADR-1..ADR-14) and risks. This file accumulates technical details as stages land.

## Architecture invariants (checked and confirmed 2026-10-27)

Three properties the customer asked to verify and keep as a standing
contract; later stages must not change them.

1. **One plugin instance for every workspace.** The server entry
   (`index.server.ts`) runs once per plugin load and owns the only
   `VaultService`, `Store` (single DB path
   `$PASEO_HOME/plugins/remote-control/remote-control.db`, no workspace
   component in it), `TerminalService` and console endpoint. Workspace panels
   mount per workspace but all instances talk to that one server over the
   same RPCs; groups, connections and the storage state are shared. Only
   cosmetic fields (`projectRootPath`) are workspace-specific.
2. **An SSH session tab opens in the workspace active at click time, never
   in another one, and lives until the user closes it or the console kills
   it.** Every launch path derives `workspaceId` from the UI element that was
   clicked, and that element belongs to the active workspace: an Explorer
   panel is interactive only when its own workspace is focused
   (`pane-context.tsx`: interactivity = workspace-focused ∧ pane-focused),
   and a console tab lives in the browser tab of the workspace that opened
   it (`?workspaceId=` opener). The plugin never re-targets or closes an
   existing terminal; tabs are inserted by Paseo's `addMissingEntityTabs`
   with `focus: false` and stay there. Destruction paths: the user closes
   the tab (Paseo confirms and stops the process — discussion #6389), or the
   console's Terminals view kills it; plugin reload (`dispose()`) removes run
   directories but never kills terminals. An externally opened console has
   no `workspaceId`: with several workspaces a launch refuses explicitly
   instead of picking a workspace, so a session can never "jump".
3. **No limit on concurrent sessions.** Every "Open in tab" press is its own
   `remote-control.connections.launch` RPC → a fresh `paseo.terminals.create`
   with a new per-terminal run directory; there is no pool, reuse or cap in
   the plugin (the only guard is the per-row `busyId` disabling the button
   while its own request is in flight). N presses → N independent terminal
   tabs, each killed independently.

Evidence gaps to keep in mind: the exact Paseo close-X → `killTerminal`
call site and the full `addMissingEntityTabs()` body were not read directly in the host sources available then (verified via the terminal-close discussion and the
`reconcileWorkspaceTabs` input path); the multi-session claim was verified
code-wise, not by spawning live sessions.

## Release and maintenance policy (1.0.0, 2026-11-08)

`remote-control` is at **1.0.0** and in **bugfix-only** mode: the functional
scope is frozen, new features are paused, and only fixes ship while the plugin
is in live use. The roadmap stops at stages E1–E3; the plan announces no new
stage.

### What counts as a bugfix

- a deviation from behaviour this README or `__doc.md` already promises — a
  launch that fails, a secret that reaches argv, `ps`, environment or logs, a
  wrong option, a crash, a wrong status;
- a defect observed in live use, including the acceptance gaps listed below;
- finishing a promised acceptance that needs no new surface (verifying a real
  RDP window and fixing what the verification exposes, for example).

Not a bugfix: a new screen, field, protocol, command, RPC or HTTP route, or a
change to an existing contract. Such a request requires the customer to lift the
freeze explicitly; then the plan gets a new stage and the version moves to
`1.1.0` (second digit), never silently inside `1.0.x`.

### Versioning and tags

- Patches are `1.0.0 → 1.0.1` (third digit), each on its own commit with an
  annotated `remote-control@1.0.1` tag pushed to origin.
- The first digit is not reset by an ordinary release any more; `2.0.0` would
  mean a new compatibility contract.
- Every fix records symptom → cause → fix → verification in `PLAN.md`, and the
  affected `__doc.md` / `README.md` sections move in the same commit.

### Known limitations carried into the release

These are candidates for `1.0.x` once a host with the matching service exists,
not promises of new functionality:

- no live RDP/xrdp connection and therefore no native FreeRDP window has ever
  been opened here, so risk R7 (`DISPLAY`/`WAYLAND_DISPLAY` inherited from the
  daemon) is still unverified;
- no live RD Gateway — the argv and the two-line stdin contract are proven from
  the FreeRDP 3.15.0 sources and fake clients only;
- no VNC viewer is installed on the development machine, so VNC launches have
  unit coverage and no live run;
- public-key deployment never reached a real sshd (`Connection refused` on this
  machine), and `ssh <alias>` after an import of `~/.ssh/config` was not run;
- the ghostty import was never exercised against a real system config, and the
  *peek* modal against a real terminal;
- the first master password was confirmed in the app on 2026-10-27 (baseline
  acceptance), not re-run since.

### Evidence required for a patch

`npm run typecheck` (both projects) and the vitest suite green; a live check
when the defect is environment-dependent, recorded in the plan status as the
earlier stages did; documentation updated in the same commit; the annotated tag
pushed to origin.

## RD Gateway (stage 0.29.11, stage E3, 2026-11-08)

Stage E3 was deferred in 0.22.10 because rdp-pilot supplies the gateway
password as `/gateway:...p:<password>`, which this plugin's contract forbids,
and the stdin path was not proven. It is proven now, from the FreeRDP 3.15.0
sources, and implemented without a password in argv.

### The proof (`client/common/cmdline.c`, FreeRDP 3.15.0)

After parsing, `freerdp_client_settings_parse_command_line_arguments()` runs a
`promptForPassword` block (set by `/from-stdin:force`) that does exactly this:

1. if `FreeRDP_Password` is unset — `freerdp_passphrase_read(..., "Password: ",
   buffer, ..., 1)`, i.e. read one line from stdin;
2. if `FreeRDP_GatewayEnabled` **and not** `FreeRDP_GatewayUseSameCredentials`
   and `FreeRDP_GatewayPassword` is unset — read another line as the gateway
   password.

The flag itself is decided by the gateway parser: `/gateway:g:<host>` sets
`GatewayUseSameCredentials = TRUE`, while `u:`, `d:` or `p:` clear it. So a
gateway that logs in with its own user/domain needs **two** stdin lines in
this order — target password, then gateway password — and a gateway that reuses
the connection credentials needs one. The same file's gateway authentication
callback (`client_cli_authenticate_raw`, `GW_AUTH_*`) prompts
"GatewayUsername/GatewayDomain/GatewayPassword" through the same stdin
mechanism, which is the second confirmation that the value was never meant to
require argv.

### argv (`rdpGatewayOption`)

`/gateway:g:<host>[:<port>][,u:<user>][,d:<domain>][,usage-method:<direct|detect>]`
is emitted after the security group, in rdp-pilot's order. FreeRDP parses the
value as CSV sub-options, so values go through `rdpCsvValue()` (same quoting as
`/kbd:`), and IPv6 gateway hosts are bracketed. **`p:` is never emitted.**

### Password path

- The secret lives in the pass store as `connections/<id>/gateway-password`
  and the database only keeps `secretRefs.gatewayPasswordSecret`.
- `launchExternalWindow` resolves it only when the gateway has a separate
  login (`gatewayNeedsSeparateCredentials`: a gateway host plus `gatewayUser`
  or `gatewayDomain`), builds the stdin payload with `rdpStdinPayload()`
  (target password first, gateway second) and passes `withPassword` only when
  that payload exists.
- Two refusals happen **before** anything is spawned, because half a credential
  pair would either hang on a prompt or fail silently inside the window:
  a separate gateway login with no stored gateway password, and a separate
  gateway login with no stored connection password (the second line cannot be
  read without the first). Both messages name the fix.
- A gateway that reuses the connection login reads no gateway line at all; a
  stored gateway password is then ignored, exactly as FreeRDP's
  `GatewayUseSameCredentials` post-processing does.

### HTTP, transfer and form

`POST /api/connections` and `PATCH /api/connections/:id` accept
`gatewayPassword` for RDP rows with the same semantics as `password`
(non-empty stores, empty clears, absent keeps). `payload.gatewayPassword` is
deleted before any write — a client that puts the secret in the payload does
not get it into the database. Export/import maps `secrets.gatewayPassword`
(`SECRET_REF_FIELD`), so the bundle carries it like the connection password,
and duplicate copies it under the new id. The console's *Advanced (RDP)* now
has an **RD Gateway** group (host, port, user, domain, usage method) plus a
separate password field that feeds `body.gatewayPassword`, never the payload.

### Verification

`tsc --noEmit` (both projects) and **20 suites / 223 tests**. New:
`tests/rdp-gateway.test.ts` (14) — exact `/gateway:` argv including CSV quoting
and IPv6, schema accept/reject, stdin ordering, both refusals, a fake client
capturing two stdin lines and asserting no secret in argv, plus a gpg-backed
REST test (vault entry created, payload scrubbed, empty PATCH clears, absent
PATCH keeps). `tests/transfer.test.ts` gained a gateway-password round-trip
into a fresh store. Not verified live: no RD Gateway and no RDP host on this
machine, so the real handshake and the native window (risk R7) remain open.

## External windows keep their exit code (stage 0.28.11, stage E2, 2026-11-08)

Stage E2's remaining acceptance criterion was "the process is visible in the
console with an exit code after the window closes". The in-memory registry
used to delete a row as soon as its pid was gone, which lost exactly that
information.

### Registry (`server/sessions.ts`)

`ExternalSessionInfo` now carries `state` (`running` | `exited`), `exitCode`,
`signal` and `exitedAt`. `markExited(id, { code, signal })` records the end of
a process, removes its run directory and keeps the row. `list()` turns a
running row whose pid vanished without an observed `exit` into `exited` with
`exitCode: null` instead of dropping it, so a window killed from outside the
plugin is still visible as "exited" (the old behaviour hid it). Finished rows
are capped at `maxExited` (default 20, oldest exited dropped first) so a long
session does not grow the registry without bound. `kill()` signals only a
running row; on a finished row it just dismisses it from the list, which the
console exposes as *remove*.

### Wiring (`server/protocols/external.ts`)

`spawnWindow` takes an `onExit` callback (Node's `exit` event with code and
signal). `spawnTracked` registers the session after the spawn and, when the
process exits **before** `register` returned (a client that fails instantly),
queues the exit and applies it right after the registration, so a fast failure
still ends up as `exited (code)` rather than a row that never learns its fate.
Both the RDP and the VNC branch use it.

### HTTP and console

`/api/sessions` maps external rows through one helper that includes `state`,
`exitCode`, `signal` and `exitedAt` (both on the normal path and on the
`terminalError` fallback). The console's Sessions table gained a **State**
column (`running`, `exited (0)`, `exited (SIGTERM)`, `exited` when unknown);
finished rows hide *open*/*peek*/*focus window* (there is nothing left to
focus) and show *remove* instead of *kill*.

### Verification

`tsc --noEmit` (both projects) and **19 suites / 208 tests**. New cases: the
registry keeps the exit code and its timestamp, a dead pid becomes `exited`
with an unknown code, finished rows are bounded by `maxExited`, `kill` on a
finished row sends no signal, the change feed still fires when a row turns
`exited`, `/api/sessions` returns the new fields and a `remove` works, and a
real fake client exiting with code 7 appears as `exited (7)` through
`launchExternalWindow`. Not verified live: a real RDP window on an xrdp host
(no server on this machine), so risk R7 (`DISPLAY`/`WAYLAND_DISPLAY`
inheritance) stays open.

## RDP discovery and the argv module (stage 0.27.11, stage E1, 2026-11-08)

The RDP side of `protocols/external.ts` moved into **`server/protocols/freerdp.ts`**
and grew the discovery and the FreeRDP 3 gate the plan's E1 asked for. The
launcher's public surface did not move for callers: `external.ts` still exports
`buildRdpArgs`, `rdpTarget`, `rdpCsvValue`, `RDP_BINARIES` (and now
`RDP_BINARY_ENV`), so the panel, the tests written for 0.22.10/0.25.11 and the
grep test keep working.

### Discovery (`discoverRdpClient`)

Order, highest first:

1. the explicit client from the plugin settings (`rdpBinary`, G2);
2. `REMOTE_CONTROL_RDP_BIN` (rdp-pilot's variable);
3. PATH candidates.

Candidate order depends on the display server, exactly as rdp-pilot does it:
with `WAYLAND_DISPLAY` set — `wlfreerdp3`, `xfreerdp3`, `xfreerdp`; otherwise
`xfreerdp3`, `wlfreerdp3`, `xfreerdp`. `xfreerdp` is kept last because several
distributions symlink it to `xfreerdp3`; the name alone never decides.

**FreeRDP 3 gate.** Every candidate is fingerprinted with `<binary> --version`
(`timeout` 5 s, result cached per path for 30 s, injectable `probe`/`now` for
tests). A client that reports `FreeRDP version 2.x` is **refused** with an
error naming the binary, the reported version, `REMOTE_CONTROL_RDP_BIN` and the
Settings override — the v2 option conversions (`-cert-ignore`, `-kbd:`, `/g:`,
`flatpak-spawn`) are deliberately absent, so a v2 client cannot be silently
mis-configured. A client whose version cannot be read (custom wrapper) is
accepted when its name ends with `3`; PATH scanning skips a v2 candidate and
reports it only when no genuine FreeRDP 3 client exists. "Nothing installed"
names every tried candidate.

### argv (`buildRdpArgs`)

The constructor itself is unchanged from stage 0.22.10 — target/title/domain,
then display, performance, redirection, security, keyboard, network and codec
groups in rdp-pilot's order, `extraArgs` last, `/from-stdin:force` only when a
password will be piped (no `/p:` anywhere). Gateway is still not emitted: that
is stage E3.

### Verification

`tsc --noEmit` (both projects) and **19 suites / 204 tests**: the new
`tests/freerdp-discovery.test.ts` covers the Wayland ordering, the settings/env
precedence, the v2 refusal, the skip-a-v2-candidate path, the unprobeable
name-suffix case, the "nothing installed" message and the probe cache; the
existing launcher fixtures now answer `--version` so the probe cannot be
mistaken for a launch. Not verified live: no RDP host/window was opened on this
machine (that remains E2's live acceptance), so `DISPLAY`/`WAYLAND_DISPLAY`
inheritance (risk R7) is still open.

## SSH config, key deployment, console settings and the live Sessions feed (stage 0.25.11, 2026-11-07)

This stage implements the announced **H3** (`~/.ssh/config` management plus
public-key deployment) and the remains of block G: G1 (one Sessions view with
filters/grouping/bulk actions and live updates), G2 (the console Settings
screen), G3 (commands and the ghostty Apply defect) and G4 (live acceptance).
It is a **new-capability** stage, so the version moved to `0.25.11` (second
digit, per the project rule); tag `remote-control@0.25.11`.

### `~/.ssh/config`: parse-and-preserve (`server/ssh-config.ts`)

The sshpilot model is kept literally: the user's config is the source of
truth, the plugin never regenerates it, and it edits exactly one block.

- **Path.** `REMOTE_CONTROL_SSH_CONFIG` when set (tests and the isolated live
  check), otherwise `~/.ssh/config`.
- **Parsing.** `parseStatement` accepts both `Key value` and `Key=value`;
  `scanBlocks` splits a file into `Host` blocks and treats `Match` as the start
  of a rule region (no Host block), so directives under `Match` are preserved
  and never become connectable hosts. A block whose patterns contain only
  wildcards/negations is marked `wildcard`/not `connectable`.
- **Ownership marker.** A managed block is the `Host` line preceded directly
  by `# remote-control: <connection id>`. Only such a block is rewritten;
  every other line is left byte for byte (a test asserts that appending a
  block keeps the previous text as an exact prefix).
- **Includes.** `Include` patterns are expanded (`*`/`?` per path segment,
  `~`, absolute, or relative to the directory of the root config — what
  ssh_config(5) calls the ssh directory), recursion is depth-limited (8) and
  cycle-guarded. A managed block that lives in an included file is updated in
  **that** file; the root config is then untouched.
- **Mapping.** Alias = `payload.sshAlias` when set, else a slug of the
  connection name, else `rc-<host slug>`; the alias must match
  `^[A-Za-z0-9][A-Za-z0-9._-]*$`, so it can never turn into a wildcard rule.
  The block writes `HostName`, `User` (when non-empty), `Port` (only when it
  is not 22), `IdentityFile` and `ProxyJump` from `payload.identityFile` /
  `payload.proxyJump`.
- **Update semantics.** The five managed directives are regenerated in a
  fixed order; unknown directives, comments and blank lines inside the block
  are kept after them. A connection whose port returns to 22 loses its `Port`
  line instead of leaving a stale one.
- **Collision policy.** A hand-written block that already uses the alias is an
  error listing the file and line — the plugin never takes over an entry the
  user typed. The HTTP layer returns it as a 400 with the actionable message
  ("set another alias on the connection").
- **Atomic write.** `writeSshConfigFile` refuses a symlink and a non-regular
  file, keeps the mode, copies the previous content to
  `<config>.remote-control.bak`, writes a same-directory temp file, `fsync`s
  it, renames it over the target and restores the mode. A stale
  `expectedRevision` (sha256 of the text that was read) aborts with "changed on
  disk" so a concurrent hand edit is never lost.
- **Tests.** `tests/ssh-config.test.ts` (14): hand-written blocks/wildcard/Match
  separation, marker detection, Include globs, append-preserves-bytes, rewrite
  with unknown directive kept, alias collision, mode+backup+revision,
  stale-revision and symlink refusal, slug rules, create→update idempotency,
  update in the owning include, and the hand-written-alias error.

### Copy key to server (`server/key-copy.ts`)

- **Key resolution** in priority order: `payload.publicKeyPath`, a file, its
  `payload.identityFile` + `.pub`, the public half of the identity stored in
  the vault (`ssh-keygen -y` on a materialised private key), then
  `~/.ssh/id_ed25519.pub`, `id_ecdsa.pub`, `id_rsa.pub`. Nothing found is an
  error that names all four options; agent keys are never touched.
- **Transport.** `buildSshArgv` (the same builder the terminal launch and the
  connection test use) plus `ConnectTimeout`, `StrictHostKeyChecking=accept-new`
  unless the connection pins it, and either the askpass helper with the stored
  password (`NumberOfPasswordPrompts=1`) or `BatchMode=yes`. The remote command
  is a single `sh` script argument: `umask 077`, `mkdir -p ~/.ssh` (700),
  `touch`/`chmod 600 authorized_keys`, read the key from stdin, `grep -qxF` it,
  append only when missing and print `REMOTE_CONTROL_ADDED` or
  `REMOTE_CONTROL_PRESENT`. Because ssh joins the arguments after the target
  with spaces, a multi-line script as one argument is executed by the remote
  shell as written.
- **Result.** `{ ok, added, message, keyType, fingerprint, source }`; the
  fingerprint is the standard `SHA256:<base64 without padding>` over the key
  blob. No secret or private material is echoed, and the response is the same
  200 shape for success and failure (the console prints `message`), with 400
  only for a malformed request.
- **Tests.** `tests/key-copy.test.ts` (10): explicit key over ssh with the
  exact script shape, idempotent PRESENT path, default-key fallback, derivation
  from a stored identity, the no-key message, askpass + `NumberOfPasswordPrompts`
  with the password absent from argv/stdin, locked vault → `BatchMode`, stderr
  tail on failure, non-ssh rejection and fingerprint stability.

### Console settings (`server/settings.ts`, G2)

- **Storage and schema.** The existing `settings` table holds `consolePort`
  (0–65535, 0 = ephemeral), `autoLockMinutes` (0–1440, 0 = off), `storeDir`
  (absolute; `~` expanded), `rdpBinary` and `vncBinary` (empty = discovery).
  `loadSettings` falls back to defaults for a corrupted value; a patch refuses
  unknown keys, non-integers, out-of-range values and relative paths, so a typo
  cannot silently do nothing.
- **Apply (in `index.server.ts`).** A port change re-syncs the
  `ConsoleEndpoint` (which already debounces and restarts, falling back to an
  ephemeral port if the requested one is taken); the auto-lock value goes to
  `vault.setAutoLockMs`; a store-path change calls `vault.reconfigureStore`,
  which **locks first** (a cached passphrase belongs to the old store), moves
  `PASSWORD_STORE_DIR`, re-reads `.gpg-id` and leaves the plugin's `GNUPGHOME`
  in place; the client overrides are read at launch time. The response says
  `restart: true` when the console origin is about to move, and the Settings
  view tells the user to reopen the console from the panel.
- **Launch overrides.** `launchExternalWindow` takes `rdpBinary` / `vncBinary`:
  a configured RDP client must be executable or the launch fails with that
  message before anything is spawned; the VNC override is passed to
  `resolveVncClient` as `binaryOverride` and acts as a machine-wide custom
  binary **only when the connection pins neither a client nor a custom path**,
  so a per-connection choice keeps winning.
- **`POST /api/vault/lock` — a deliberate revision of the 0.19.10 rule.** That
  stage removed the vault setup/unlock/lock routes so secrets could not be
  managed from the console. G2 requires a *Lock now* button, and locking is the
  opposite of managing secrets: it drops the cached passphrase and nothing
  else. Only `lock` came back (setup, unlock and `/api/secrets*` stay 404 with
  the panel guidance); the test that asserted all three were 404 now asserts
  lock is 200 and the status turns `unlocked: false`.
- **`GET /api/state`** is the one status document: `version`, the console
  endpoint status (port, bound port, url, fallback, SSE subscribers), a shallow
  vault summary (initialized/unlocked/storeDir/autoLockMs — no secret list),
  the settings and the resolved ssh config path. The port, store and overrides
  are therefore visible exactly where the acceptance criteria look for them.
- **Tests.** `tests/settings.test.ts` (6) plus the `/api/settings`, `/api/state`
  and lock cases in `tests/h3-http.test.ts`, and the two override tests in
  `tests/vnc.test.ts` / `tests/external-launch.test.ts`.

### Sessions view and the live feed (G1)

- **One list, filtered.** Kind (`all`/`local`/`ssh`/`rdp`/`vnc`), connection,
  and free text over name/target/id/connection name. The filter applies to one
  flat list; grouping by connection is a presentation choice on top, so the
  counter (`N of M sessions`) always describes the same rows.
- **Bulk actions.** A checkbox per row, *Select all visible* / *Deselect all*
  and *Kill selected (n)*, which walks the selection sequentially and reports
  how many were stopped. Selection is pruned on every refresh so a vanished
  window cannot be killed twice.
- **Surfaces.** SSH/local rows are Paseo tabs, RDP/VNC rows are desktop
  windows. The per-row action is *open* or *focus window* and states the facts
  the plugin actually has (workspace id for a tab; pid and viewer binary for a
  window), because neither API exists: `@getpaseo/client` exposes
  `terminals.{create,list,ref}` with `write/sendKeys/capture/kill` and no
  "focus", and a desktop window belongs to the window manager. The button
  therefore reports where to look instead of pretending to move focus.
- **Live updates.** `ExternalSessionRegistry` gained an `onChange` listener
  (fired on register, kill and prune, guarded against re-entrancy and against
  a throwing listener); `index.server.ts` forwards it to
  `endpoint.broadcast("sessions", …)`, and the console refreshes on the SSE
  event. Paseo terminals are still polled every 5 s (down from 3 s) because the
  daemon has no change event for them.
- **Degraded console.** `/api/sessions` used to answer 400 when the Paseo API
  had not been captured yet (a console opened directly, without a panel RPC),
  which hid the RDP/VNC rows too. It now answers 200 with the external rows and
  a `terminalError`, and the view shows a muted warning above the table.

### Commands and the ghostty defect (G3)

- `/remote console|new|lock` (workspace slash command), *New remote connection*
  and *Lock remote-control vault* Command Center items, next to the existing
  *Open remote-control console*.
- Deep link: the screen reads `params.action`; `openConsoleUrl` gained a params
  argument and puts `action=new` on the console URL. The console then lands on
  the Connections view with the *New connection* dialog open — the same landing
  for the slash command and the Command Center item.
- **Defect (from 0.18.10, open since):** the Settings view's ghostty *Apply*
  button posted to `/api/ghostty/import/apply`, which the server never served,
  so every Apply was a 404 while *Preview* worked. Fixed in the client (it now
  posts to the served `POST /api/ghostty/import`), with a regression test that
  scans `console/src/main.ts` for the dead path and asserts the removed route
  stays 404 — the server surface did not grow a second alias.

### Live acceptance on the daemon (G4)

Isolated, production home untouched: scratch home `.tmp/live-02511` with
`pluginsEnabled: true` and `daemon.listen 127.0.0.1:6798`, the plugin installed
from the working tree (`paseo plugin add <dir> --home …`), the scratch daemon
started with `REMOTE_CONTROL_SSH_CONFIG` pointing at a **fixture** config (so
no real `~/.ssh/config` was read or written).

| Check | Result |
| --- | --- |
| Install + reload | **PASS** — `running`, `[paseo] Plugin ready`, `[remote-control] plugin ready (version 0.25.11)`, no plugin error in the daemon log; a clean `paseo plugin reload` restarts it the same way |
| Console served by the real host build | **PASS** — `/health` reports `0.25.11`; `/` returns the console HTML, `/main.js` the fresh bundle |
| Token required | **PASS** — `/api/state` 401 without a token, 200 with it |
| `/api/state` | **PASS** — console endpoint, vault summary, settings and the fixture ssh path in one document |
| Settings PATCH | **PASS** — auto-lock 5 min → `vault.autoLockMs` 300000; RDP override persisted and visible in `/api/state` |
| Port change restarts the listener | **PASS** — `consolePort: 36888` → `restart: true`, old origin closed (`000`), new origin `/health` 200 |
| `~/.ssh/config` sync | **PASS** — created `# remote-control: conn_… / Host live-box` after the hand-written block, backup written; a second sync is `updated` with still one marker; a connection whose alias collides with the hand-written block is refused with file+line |
| Copy key | **PARTIAL** — key resolution and fingerprint verified live, remote deployment answered `ssh: connect to host 127.0.0.1 port 22: Connection refused` (no sshd on this machine) |
| Ghostty Apply | **PASS** — `POST /api/ghostty/import` 200, the old `/apply` path 404 (regression test) |
| Lock now | **PASS** — `POST /api/vault/lock` 200; setup/unlock stay 404 |
| Console views | **PASS (manual)** — Sessions renders with the SSE badge and the degraded-API warning, Connections shows the new `ssh-config` / `copy key` actions and their notices, Settings shows the status document, the five fields, *Lock now*, ghostty and the ssh-config summary; `?action=new` opens the connection dialog with *Advanced (SSH)* |

Not verified live, and why: **real key deployment** (no sshd on the target
host), **RDP/VNC windows** (no viewer/FreeRDP client and no display round trip
is part of this stage), **ghostty import with a real Ghostty config** (the
route was exercised with empty settings; the parser/mapper itself is covered by
its own suite), and the **first-run master password in the real app** (the
0.19.10 baseline route, unchanged by this stage).

## VNC, external sessions and the Sessions view (stage 0.23.10, 2026-10-31)

Three customer requests landed together, because they share one lifecycle: the
VNC launcher ported from vnc-pilot, the tracking of the desktop windows the
plugin spawns, and the console view that shows those windows next to Paseo
terminals.

### VNC fields (`shared/vnc-fields.ts`, `shared/protocols.ts`)

- `shared/vnc-fields.ts` is dependency-free (no zod) so the console bundle and
  the schema import the same tables: client ids/labels in vnc-pilot's discovery
  order, the quality/compress/encoding/color-depth choices, and
  `VNC_PAYLOAD_DEFAULTS` (`shared: true`, `colorDepth: "24"`,
  `acceptClipboard: true`, `sendClipboard: true`, `turbovncLocal: true`).
- `vncPayloadSchema` is a loose zod object: `vncClient` (enum, **no "auto"
  value** — an absent value means "first installed client", which is what old
  rows get), `customBinary`, `display`, the shared/view flags, the four
  quality selects, the TigerVNC/TurboVNC groups, and `extraArgs`
  (`string[] | string`: the array is the RDP/legacy form, the string is
  vnc-pilot's shell-like form). Unknown keys (`payload.auth`, import extras)
  pass through.
- The console modal builds both payload sections (`rdpForm` and `vncForm`) and
  shows only the selected protocol's section; submit sends `payload` for RDP
  and VNC, nothing for SSH. VNC keys at their Auto/empty value are dropped, as
  in the RDP form.
- The client select is filled from `GET /api/vnc/clients`: a stored client that
  is no longer installed stays visible as `"<id> (not installed)"` so editing
  never silently switches the viewer.

### Discovery (`server/protocols/discovery.ts`, `server/protocols/vnc.ts`)

- `findExecutable(names, pathEnv)` walks PATH in order and returns the first
  executable match; `isExecutable` is shared with the custom-binary path.
- `discoverVncClients` tries the nine viewers in preference order (TigerVNC,
  TurboVNC, TightVNC, RealVNC, Remmina, KRDC, Vinagre, gvncviewer, Custom).
- `vncviewer` is shared by four products, so a **bare shared binary must be
  fingerprinted** by its `--version`/`-version`/`-help`/`-v` output; an
  un-fingerprinted `vncviewer` is refused rather than launched with another
  product's flags. Dedicated names (`remmina`, `krdc`, …) are accepted even
  when the probe prints nothing.
- Results are cached process-wide for 30 s keyed by PATH
  (`resetVncDiscoveryCache()` for tests and a fresh-install refresh).
- `resolveVncClient` precedence: `customBinary` > explicit `vncClient` > first
  discovered. A missing viewer produces an actionable error listing the
  supported clients and the custom-binary escape hatch.

### Target formatting

`splitHostPort` is IPv6-aware; `formatVncHost` brackets IPv6 literals.

| Source | Target |
|---|---|
| `display: 1` (any port source ignored) | `host:1` (port 5901) |
| `host: "h:5905"` | `h::5905` (embedded port wins over the row's port) |
| `port: 5901` | `host::5901` |
| nothing | `host::5900` |
| GUI clients | `vnc://host:port` |

The embedded port is stripped from the bare host before formatting: vnc-pilot
emits `host:5901::5901` for a host that already carries the port, which is a
reference bug we do not copy.

### Per-viewer argv (`buildVncClientArgs`)

- **TigerVNC/TurboVNC:** `-ViewOnly`, `-FullScreen`, `-Shared`/`-Shared=0`,
  `-PreferredEncoding` (Tiger) / `-Encoding` (Turbo), `-QualityLevel`
  (Tiger) / `-Quality q*10+5` (Turbo's 1–100), `-CompressLevel`, colour
  mapping (`-LowColorLevel 2` / `-FullColor` for Tiger, `-Colors` for Turbo),
  `-geometry`/`-DesktopSize`, `-via`, clipboard flags, Turbo `-JPEG=1` and
  `-LocalCursor`, extra args, then `-passwd <file>`.
- **TightVNC:** `-viewonly`, `-fullscreen`, `-shared`/`-noshared`,
  `-encodings`, `-quality`, `-compresslevel`, `-bgr233`/`-truecolour`,
  extra args, `-passwd`.
- **RealVNC:** `-ViewOnly`, `-FullScreen`, `-Shared`, `-PreferredEncoding`
  (Tight is not a RealVNC encoding and is skipped), `-via`, extra args,
  `-passwd`.
- **Remmina:** `--connect <temporary .remmina profile>`; without a password a
  profile is still not needed and `-c vnc://host:port` is used.
- **KRDC / Vinagre:** `vnc://` URI, `-f` / `--fullscreen`, extra args.
- **gvncviewer / Custom:** `host::port`, extra args, `-passwd` for Custom.
- Options a viewer does not support are omitted, never guessed.

### Password material

- VNC challenge/response only uses the first 8 characters:
  `truncateVncPassword` mirrors `vncpasswd`'s own truncation.
- TigerVNC/TurboVNC/TightVNC/RealVNC/Custom: `vncpasswd -f` receives the
  password on stdin and its output is written as `vnc.passwd` mode 0600 in a
  per-launch `$PASEO_HOME/run/ext_<uuid>/` directory; the run directory is
  removed when the window exits and on plugin dispose.
- Remmina: the password goes into the temporary `.remmina` profile (0600,
  same run directory), because Remmina reads it from there.
- Only TigerVNC/TurboVNC fall back to `VNC_PASSWORD` (plus `VNC_USERNAME`)
  when `vncpasswd` is missing; the other viewers prompt for themselves. A
  failed `vncpasswd` logs a warning and falls back the same way. The secret
  never enters argv.

### External session registry (`server/sessions.ts`)

- RDP and VNC windows are detached desktop processes, so the plugin keeps an
  in-memory registry: `register` after a successful spawn, `list` (prunes dead
  pids and removes their run directories), `get`, `kill` (SIGTERM to the
  detached process group, then removes the run directory) and `dispose`
  (removes run directories on plugin reload but leaves windows running, just
  as it leaves Paseo terminals alone).
- Liveness probe, signal delivery and cleanup are injectable for tests.
- `launchExternalWindow` returns `sessionId` in addition to pid/binary and the
  RPC launch result carries it (`shared/rpc.ts`).

### Console API and view

- `GET /api/sessions[?workspaceId=]` merges the external windows (kind `rdp` /
  `vnc`, target `host:port`) with Paseo terminals (kind `ssh`/`local`, target
  their cwd) into one list.
- `POST /api/sessions/:id/kill` dispatches by registry first, then to the
  terminal service. The legacy `/api/terminals` and
  `/api/terminals/:id/kill` routes stay for compatibility.
- The console's left menu is **Sessions / Connections / Settings**; the
  Sessions table shows ID, Name, Kind, Target, Started and a `kill` action for
  every row, and polls every 3 s.
- The Connections Auth column now reflects the protocol's actual method:
  a proven `payload.auth` wins, otherwise RDP and VNC show `password` (the only
  method they support) and SSH shows `unknown` until a test proves key or
  password.

### Tests

`tests/vnc.test.ts` (targets, validation, extra-arg splitting, discovery and
fingerprinting, per-viewer argv, passwd file permissions/truncation),
`tests/sessions.test.ts` (registry lifecycle) and
`tests/sessions-http.test.ts` (merged list, kill dispatch, legacy routes).
`tests/external-launch.test.ts` now uses a fake `vncviewer` that answers the
version fingerprint before recording the real launch argv.

### Not done in this stage

- No live VNC launch: no viewer is installed on the development machine, so
  coverage comes from fake binaries. The "focus window" hint, filters and bulk
  actions of the original G1 idea remain out of scope.
- Reconnect for external windows is not implemented; a killed window is
  relaunched from the panel.

## RDP connection creation (stage 0.22.10, 2026-10-30)

Creating an RDP connection is now a first-class form: the protocol select in
the connection modal shows the full FreeRDP 3 option set (ported from
rdp-pilot), the server validates every payload against its protocol schema
before anything is written, and a launch turns that payload into argv.

### Payload schema (`shared/protocols.ts` + `shared/rdp-fields.ts`)

- `rdpPayloadSchema` is a **loose** zod object: it type-checks the fields
  the plugin owns and preserves unknown keys — `payload.auth` (written by
  the connection test) and keys from imported backups must survive a save.
  The `ssh`/`vnc` schemas are loose for the same reason.
- Choice tables (`RDP_BPP`, `RDP_SEC`, … plus the human labels in
  `RDP_CHOICES`) live in the dependency-free `shared/rdp-fields.ts`: the
  console bundle imports it directly (zod stays out of the browser bundle)
  and the schema derives its enums from the same arrays, so form and
  validation cannot drift apart.
- An empty choice ("Automatic"/"Default") is **not** a value — the key is
  dropped and FreeRDP decides.
- `validatePayload(protocol, payload)` is the single entry point used by
  `POST /api/connections` and `PATCH /api/connections/:id`: a rejected
  payload is a 400 naming the offending field, and on POST it throws
  **before** any vault write, so a rejected create stores nothing.

### Form (`console/src/main.ts`)

Domain stays visible; everything else collapses behind "Advanced (RDP)"
with rdp-pilot's group titles (Display, Performance, Redirection, Security,
Keyboard, Network, Codecs) so the modal stays laconic. New connections
pre-fill `RDP_PAYLOAD_DEFAULTS` (rdp-pilot's FieldSpec defaults, resolution
1280×720); edit/duplicate pre-fill the stored payload. Controls register
their payload key at build time: `read()` starts from the stored payload
(so keys the form does not manage pass through) and overwrites or deletes
by control state. Switching the protocol away hides the section and the
submit handler then sends no `payload` at all.

### argv (`server/protocols/external.ts`)

`buildRdpArgs()` is the FreeRDP 3 port of rdp-pilot's `build_spawn()`:
target → title → domain → display → performance → redirection → security →
keyboard → network → codecs → `extraArgs` last.

- `/t:` carries the connection name (identifiable windows), `/v:` brackets
  IPv6 literals.
- **Absent key → absent option.** A legacy row with an empty payload builds
  exactly the argv it built before this stage; defaults materialize only
  once the form has saved them.
- Secrets still never enter argv: the user password travels via
  `/from-stdin:force`.
- `/cert:ignore` remains the detached default (nobody can answer FreeRDP's
  prompt); `payload.cert` overrides it, `certIgnore: false` opts out
  explicitly, `certName` adds `/cert:name:` after it.
- `/kbd:layout:…,type:…` is one compound option; its values pass through
  `rdpCsvValue()` — quoting only for FreeRDP's comma-separated sub-option
  parser, never for plain scalar options.

### Deliberately not in this stage

- **RD Gateway** (`/gateway:g:,u:,d:,p:`) was deferred here because rdp-pilot
  puts the gateway password into argv and the stdin path was unproven. Both
  halves landed in **0.29.11 (E3)**: the group is emitted without `p:`, and
  the password travels on stdin as the second line (see the section above).
- Binary discovery (`wlfreerdp3`, `REMOTE_CONTROL_RDP_BIN` override) moved to
  stage E1 and shipped in **0.27.11** (`protocols/freerdp.ts`).
- The console still shows no Launch button for RDP rows (unchanged): RDP
  launches come from the sidebar panel (stage 0.18.10). Gateway rows launch
  the same way since 0.29.11.

### Tests

`tests/rdp-create.test.ts`: schema acceptance and rejection (field named),
unknown-key preservation, the full argv etalon in rdp-pilot's group order,
legacy-row argv stability, IPv6 bracketing, CSV quoting, `/audio-mode:2`, a
grep test proving no FreeRDP 2 conversion branch exists, and REST POST/PATCH
rejection that stores nothing.

## Service layer: grouped duplicates and the connection test (stage 0.21.10, 2026-10-28)

Three service functions the customer ordered before the key-copy stage: the
Connections view split by groups, a duplicate action, and a connection test
that learns **how** a host actually accepts logins.

### Grouped view

Sections per group in tree order (nested groups indent), root-level
connections under "(no group)", empty groups remain on screen. Every row
carries an **Auth** column with the flag described below.

### Duplicate

- **UI:** the `duplicate` button opens the create dialog prefilled with the
  source's fields and the next free copy name; **Cancel creates nothing** —
  the copy only comes into existence on Save, which POSTs with
  `duplicateOf`. The modal shows the name the server would compute anyway.
- **Names** (`shared/naming.ts`, `nextCopyName`, used by console and
  server): strip a trailing `_copy(\d*)`, then
  `name` → `name_copy` → `name_copy1` → `name_copy2` … — uniqueness comes
  from incrementing, so the user never meets a "name already exists" error.
- **Server:** `POST /api/connections { duplicateOf }` — fields omitted from
  the body fall back to the source (group, protocol, host, port, login,
  payload including the auth flag); **every stored secret of the source is
  re-encrypted under `connections/<newId>/…`**, which requires an open
  storage (otherwise 400 with panel guidance, as with password writes); a
  password present in the body replaces the copied one. Unknown source → 404.

### Connection test and the auth flag

- `POST /api/connections/:id/test` (ssh only, else 400). Attempt 1: **public
  key only** — `BatchMode=yes`, no askpass variables in the env, so exit 0
  can only mean key auth. Attempt 2 (only when a password is stored): the
  stored password through the askpass helper, `NumberOfPasswordPrompts=1`.
  Both attempts use `ConnectTimeout=6` with a hard kill after ~12s.
- `StrictHostKeyChecking=accept-new` is added unless the payload pins its own
  value: a first contact must not fail the probe outright (same
  trust-on-first-use a human would accept interactively).
- **Flag:** `payload.auth` = `key` | `password`; the default is *unknown*
  (absent). Priority is encoded in the value — `key` is the preferred method,
  `password` the fallback. A **failed** probe never clears a known flag: a
  network blip must not erase a proven method. The future key-copy stage
  flips the flag to `key` on success.
- Editing host/port/protocol/login resets the flag to `unknown` (different
  target, old fact no longer applies); renames keep it; a duplicate copies it.
- The probe is injectable (`sshProbe` option on `ConsoleHttpServer`), so the
  route contract is tested without a live host; the real probe gets a
  closed-port run in the test suite.

Acceptance: `npm run typecheck` + 94/94 vitest (13 new in
`tests/connections-service.test.ts`).

## Export / import of connections with secrets (stage 0.20.10, 2026-10-28)

One JSON file carries the complete set — group tree, every connection
parameter (protocol, host, port, login, payload) **and the stored
passwords/keys** — so it can be moved to another machine and imported there
with working connections, without re-entering credentials (the customer's
reference is sshpilot's backup archive). Implementation:
`server/transfer.ts`, routes `POST /api/export` and `POST /api/import`,
console *Export* / *Import* buttons in the Connections view.

### Bundle format

```jsonc
{
  "format": "remote-control-export",
  "version": 1,
  "exportedAt": "2026-10-28T…",
  "pluginVersion": "0.20.10",
  "groups": [{ "id", "parentId", "name", "sortOrder" }],
  "connections": [{
    "id", "groupId", "name", "protocol", "host", "port", "username",
    "payload": { /* protocol fields, secret-ref keys stripped */ },
    "sortOrder",
    "secrets": { "password": "…", "identity": "…" }  // plaintext values
  }]
}
```

- **Secrets in the file are values, not vault paths.** Export resolves
  `secretRefs.passwordSecret` / `identitySecret` (and legacy `password` /
  `identity`) through the vault and writes semantic keys; vault-internal
  names like `connections/<id>/password` are never written to the file, and
  secret-ref keys are stripped from the exported payload — they are local
  paths, meaningless elsewhere. A dangling reference (entry deleted by hand)
  is skipped rather than failing the export.
- **Encryption is optional but symmetric.** With a passphrase the plaintext
  bundle is sealed: AES-256-GCM, key = `scrypt(passphrase, salt, N=16384,
  r=8, p=1)`, fresh 16-byte salt + 12-byte IV per export, auth tag kept.
  The envelope (`{ encrypted: true, encryption, data, tag }`) opens only
  with the same passphrase (`wrong passphrase for this export file`), and
  `openBundle` auto-detects envelope vs plain JSON. Without a passphrase the
  file is plain JSON — the download itself never round-trips a page field.
- **A closed storage gates export only when there is something to resolve.**
  Connections with secrets → the same panel-pointing errors as saving a
  connection ("not initialized…" / "vault is locked… to export passwords");
  a store without secrets exports fine while locked.
- **Format version is checked before anything else** — a future `version: 2`
  file fails with "this export file uses format version 2; this plugin
  understands 1", not a schema dump.

### Import semantics- **`mode: "merge"` (default):** groups are resolved parents-first and a
  group with the same name under the same resolved parent is reused; a
  connection matches on protocol+host+port+username+name — a match is updated
  in place (id kept), anything else is created with a fresh `conn_*` id.
  Re-importing the same file is therefore idempotent, not duplicating.
- **`mode: "replace"`:** every stored secret under `connections/` is
  deleted, then `store.purge()` wipes all groups and connections, then the
  bundle is applied as a pure create (result equals the file).
- **Secrets are re-written under the target ids:** each value goes to
  `connections/<new id>/<semantic>` in the *target* machine's vault and the
  row gets the matching `secretRefs` — the import needs the target storage
  open (`requireOpenVault`), never its master password. A previous secret at
  the same ref field is deleted to avoid orphans.
- **Safety rails:** a cyclic group hierarchy in a hand-edited file throws
  ("cyclic group hierarchy") instead of recursing; non-JSON, foreign format
  and malformed envelopes are rejected with readable errors; import runs
  group-by-group, and connection payloads are plain data (secret-ref keys
  stripped again on import).

### Contract

```text
POST /api/export          { passphrase? } → 200, Content-Disposition:
                           attachment; filename="remote-control-export-<date>.json",
                           body = bundle file (plain or sealed JSON)
POST /api/import          { file, mode?: "merge"|"replace", passphrase? }
                           → 200 { ok, mode,
                             groups: {created, reused},
                             connections: {created, updated}, passwords }
```

Both routes require the console token; both are refused (400) with the
panel-pointing message when secrets are involved and the storage is closed.

### Next stage preview: `~/.ssh/config` management and public-key copy

The customer announced the following stage: manage `~/.ssh/config` and copy
an SSH public key to a remote host, both modeled on sshpilot. Research facts
(pinned to sshpilot `c947f207`):

- **ssh config is the source of truth** in sshpilot: the daemon parses the
  root config following `Include`s and watches for external changes;
  `src/sshpilot/core/connections/ssh_config_loader.py` maps `host`,
  `hostname`, `port`, `user`, `identityfile`, `proxycommand`, `proxyjump`,
  forwarding rules; wildcard/negated `Host` tokens and `Match` blocks are
  rules, not connectable entries. Writes go through
  `ssh_config_store.py::SshConfigStore.replace_text()` — atomic replacement
  (same-dir temp file, backup, mode preservation, symlink refusal, revision
  check). Unknown directives are preserved in `extra_ssh_config`, so
  hand-written entries survive edits.
- **"Copy Key to Server"** deploys an existing or freshly generated key
  into the remote `authorized_keys` (wiki: Key Management); it may prompt
  for the server password during deployment. The exact transport (binary
  `ssh-copy-id` vs piping over `ssh`) was **not verified** in the sources —
  decide at stage time, `ssh-copy-id` semantics over the plugin's own ssh
  launch path is the natural fit here.

Design consequence for the stage: parse-and-preserve (never regenerate) the
user's config, atomic writes with backup, and key deployment reusing the
existing vault credentials — details go into the PLAN stage when it starts.

## The storage is the foundation; first run lives in the panel (stage 0.19.10, 2026-10-27)

Product rule (restated by the customer after 0.18.10): the secret storage —
login + password per connection — is the basis of the plugin. Typing a master
password into a connection form was the wrong place for it, and manual secret
management must not exist at all.

### Live acceptance: baseline confirmed (2026-10-27)

The customer ran the whole route in the app on 0.19.10 and confirmed it as
the baseline for further development: first-run master password created in
the sidebar panel → groups with connections shown → connection created with
its password → clicking it opened the SSH session in a terminal tab with no
login/password prompts. Later stages build on this route and must not change
its contract (panel gates the storage; secrets only via connections; SSH in
a tab; RDP/VNC as external windows).

### First run and unlock — only in the sidebar panel

`client/console-panel.tsx` gates everything behind the storage:

- **Not initialized (first run):** the panel shows *First run — create the
  master password* (one field) and calls the existing `vault.setup` +
  `vault.unlock` RPCs.
- **Locked:** a single unlock field (`vault.unlock` RPC).
- **Unlocked:** the group tree with connections (`connections.list`, which
  now returns `groups` too — tree order with nesting depth, computed
  client-side; connections hang under their group, root connections first,
  empty groups still visible).

While the storage is open nothing asks for anything (auto-lock is off by
default). A launch that fails on a meanwhile-locked storage flips the panel
back to the unlock form immediately (the 3 s poll keeps the status honest).

### Connection passwords: no master-password parameter anymore

- The console's *New connection* / *Edit connection* dialogs keep only the
  `password` field; the *Master password* field is gone.
- `POST /api/connections` and `PATCH /api/connections` accept `{ password }`
  only. Before anything is written, `requireOpenVault()` checks the storage:
  - not initialized → 400 `secret storage is not initialized: open the
    Remote Control panel and create the master password first` (no row is
    created);
  - locked → 400 `vault is locked: unlock it with the master password in the
    Remote Control panel`;
  - open → the value goes to `connections/<id>/password`, the row keeps only
    the secret name. `password: ""` clears, an absent field keeps — as in
    0.18.10.

### Manual secret management removed

- The console's **Secrets view is deleted** (nav entry, renderer, list/create/
  view/delete); nav is Terminals / Connections / Settings.
- The HTTP routes `POST|PATCH|DELETE /api/secrets*` and
  `POST /api/vault/{setup,unlock,lock}` are **gone**: they answer 404 with
  `removed: set up and unlock the storage in the Remote Control panel;
  secrets are managed only through connections`. `GET /api/vault/status`
  stays for the Settings screen.
- Setup/unlock/lock exist only as RPCs (`vault.setup/unlock/lock`), used by
  the panel and the native screen/settings panel.

Covered by the rewritten `tests/connections-password.test.ts` (7 tests):
store/update/keep/clear while open, first-run and locked rejections with
panel guidance (and no half-created row), a connection without a password
saving while locked, and the removed routes answering 404 while status
answers 200.

## Connection passwords and sidebar launches (stage 0.18.10, 2026-10-27)

Product rules this stage implements: the vault exists to store the login
**and password** of every connection; "open a terminal" means opening an SSH
session in a tab; sessions launch from the right sidebar panel — ssh in a
tab, rdp/vnc as external windows; the password is entered when the
connection is created and changed when it is edited.

### Credentials

- The console's *New connection* / *Edit connection* dialogs carry a
  `password` field (plus `masterPassword`) and are the only place a
  connection password is ever typed.
- `POST /api/connections`: a non-empty `password` makes the server run
  `ensureVaultReady(masterPassword)` — setup + unlock of the vault on the
  spot when needed — write the value to `connections/<id>/password` and put
  only that **name** into `secretRefs.passwordSecret`. The SQLite row and
  the API response never contain the value. A missing or wrong master
  password is a 400 *before* the row is created, so a failed save leaves
  nothing behind.
- `PATCH /api/connections`: `password` non-empty → store/replace (the
  master password is needed only while the vault is locked);
  `password: ""` → delete the secret and drop the ref; field absent →
  untouched — that is what the edit dialog sends when the field is left
  empty ("empty = keep"). A legacy `password` key inside `secretRefs` is
  migrated to `passwordSecret` on the next write.
- Logins (`username`) edit like any other column; the stored password is
  never echoed back — the edit dialog shows an empty password field.

### Launch from the right sidebar panel

`client/console-panel.tsx` lists every connection (RPC
`remote-control.connections.list`) and launches it (RPC
`remote-control.connections.launch`, handled in `index.server.ts`):

- **ssh** → `TerminalService.open({ connectionId, workspaceId })` → a Paseo
  terminal tab (see the 0.17.9 section). If the connection has a stored
  password and the vault is locked, the launch refuses with an explicit
  message instead of silently falling back to an interactive prompt.
- **rdp / vnc** → `launchExternalWindow()` (`server/protocols/external.ts`)
  spawns the desktop client detached; its window appears on the user's
  display like any other application window. Credentials stay out of argv:
  - FreeRDP (`xfreerdp3`, then `xfreerdp`): `/from-stdin:force` with the
    password written to stdin; `/v:host:port`, `/u:`, `/cert:ignore` — a
    detached launch has nobody to answer the interactive certificate
    prompt; payload `cert`/`extraArgs` override. FreeRDP ≥ 3 expected:
    stdin credential reading regressed in some versions
    (FreeRDP#11922, #12048).
  - TigerVNC (`vncviewer`, `xtigervncviewer`): `-passwd <file>` with a 0600
    file written by `vncpasswd -f`; when `vncpasswd` is missing the password
    goes to the child as `VNC_PASSWORD`/`VNC_USERNAME` (current TigerVNC),
    and with nothing available the viewer shows its own auth dialog. The
    run directory is removed when the window exits.
  - The client's stderr is captured (8 KiB cap) and a non-zero exit logs
    the tail through `paseo plugin logs`; a missing binary is an explicit
    error naming the candidates.
- The bare-terminal entry points are gone: no *New terminal* in the
  console's Terminals view (list + kill stay), no *Open terminal* buttons
  in the sidebar/settings panels, no ⌘K *Open terminal* item.

Covered by `tests/connections-password.test.ts` (6, gpg-gated),
`tests/external-launch.test.ts` (13: arg building, PATH resolution, a fake
`xfreerdp3` asserting the password arrives on stdin and not in argv, a fake
`vncpasswd`/`vncviewer` pair for the passwd file and its cleanup) and the
locked-vault case in `tests/terminals.test.ts`.

## Terminals are Paseo workspace tabs (stage 0.17.9, 2026-10-27)

**Decision: remote-control runs no PTY and renders no terminal.** The browser
terminal (ghostty-web + node-pty + the `/term` WebSocket bridge) was removed
from the plugin; every terminal is now a **Paseo workspace terminal**, which
the app opens as a terminal tab — the same model Orca uses for its terminal
tabs (host-owned PTY, terminal view owned by the tab).

Mechanism, verified against the Paseo 0.13.x sources:

- `paseo.terminals.create({ workspaceId, cwd?, name?, command?, args? })`
  (`@getpaseo/client` → daemon `create_terminal_request`, which carries
  `command`/`args` and **no** `env`) creates a daemon-side PTY.
- The app reconciles workspace tabs from the terminal list:
  `addMissingEntityTabs()` in `packages/app/src/stores/workspace-layout-actions.ts`
  opens a tab for every *standalone* terminal that has none. A terminal a
  plugin creates therefore appears as a terminal tab of that workspace with
  no app-side wiring, which makes `workspaceId` the only thing the plugin has
  to get right. Tabs are inserted with `focus: false`, and Paseo exposes no
  plugin API to focus a terminal tab, so the tab appears and the user switches
  to it.
- Plugin code reaches the SDK only through the RPC handler context
  (`context.paseo`), so every handler in `index.server.ts` captures it. The
  console is always opened right after a `console-url` RPC, and until the API
  is captured `/api/terminals` answers 503 with an explicit message instead
  of a broken launch. Because that capture alone leaves a console opened right
  after a plugin reload without an API (verified live in 0.17.9), the client
  entry pings the `remote-control.state` RPC immediately and every 10 s, so
  the server holds a fresh API whatever the UI is doing (0.17.10).
- The console carries the opener's workspace as `?workspaceId=` (added by
  `client/open-console.ts`); without it the service resolves the workspace
  only when exactly one exists, otherwise it refuses.

SSH (`server/terminals.ts` + `server/protocols/ssh.ts`): the launch runs as
`sh -c '<wrapper>'` because the create-terminal request has no `env` field.
The wrapper exports `SSH_ASKPASS`/`SSH_ASKPASS_REQUIRE`/`DISPLAY` (only the
values the launch changed), runs the shell-quoted argv, removes the run
directory (identity file + askpass helper) and exits with ssh's status.
`buildSshCommand()` and the service are covered by `tests/terminals.test.ts`.
Terminal list/kill in the console polls every 3 s: the daemon owns terminals
now, so the plugin has no state of its own to broadcast over SSE.

Removed with the browser terminal: `server/pty.ts`, `server/sessions.ts`,
`server/transport.ts`, `server/prebuilds/`, `console/src/terminal.ts`,
`console/src/transport.ts`, `shared/terminal-options.ts`, the A3 spike scripts,
`tests/transport.test.ts`, `tests/terminal-options.test.ts`, and the
`ghostty-web`, `ws`, `node-pty`, `@types/ws` and `node-gyp` dependencies.
Ghostty settings import (B1) stays: it reads and stores the system config but
no longer feeds a renderer.

## Transport (stage A3, 2026-10-25) — historical, the WebSocket bridge is gone

> Superseded by 0.17.9: the terminal transport was removed together with the
> browser terminal. Kept as the record of the A3 spike; nothing in the plugin
> uses it anymore.

**Decision: WebSocket is the terminal transport.** The SSE+POST variant
stays an explicitly unimplemented stub (`SsePostTransport` in
`server/transport.ts`, `SsePostTransportStub` in `console/src/transport.ts`).

Evidence, recorded from the live run described below:

- WebSocket works from the Paseo workspace browser tab (Electron 44 / Chrome 152 UA) against the plugin's loopback server: connect,
  byte-exact binary echo, JSON control frames — all pass. So the full §5.3
  frame contract is viable, no downgrade to SSE needed.
- SSE (`/api/events`) also streams fine in the same tab, so as a fallback
  path remains available (ADR-12 uses it for live updates of views other
  than the terminal).

Conditions of the decision:

- The browser side is a webview with a real Chromium network stack — the
  workspace browser does not constrain WebSockets. If a future Paseo build
  regresses this, the swap touches only the two `*transport*.ts` files and
  `server/transport.ts` keeps the same frame contract over SSE+POST.
- Security model required by ADR-2 and verified here: upgrade handled for
  `GET /term` only; access token required (query `?token=` for browsers,
  `Authorization: Bearer` also accepted; timing-safe comparison); `Origin`
  header required and its host must equal the request `Host` header,
  so a foreign page or non-browser tool cannot attach (403), and a missing
  or bad token gets 401.
- Node does not track upgraded sockets in `server.closeAllConnections()`:
  `ConsoleHttpServer.stop()` therefore disposes the transport bridge
  **before** closing the HTTP server, otherwise a live terminal connection
  keeps `server.close()` hanging.

### A3 live acceptance run (2026-10-25)

- Server: `node scripts/spike-transport.mjs --port 8891`
  (`scripts/spike-server.ts` bundled on the fly — no daemon needed, both
  `server/http-server.ts` and `server/transport.ts` are plain Node modules).
- Page: the probe page copied to `dist/console` (`console/index.html` +
  `console/src/main.ts` → `main.js`), opened in the real Paseo workspace
  browser. All checks run in-page and report through the DOM
  (`#run-state[data-state]`, `li[data-test][data-state][data-detail]`,
  `window.__rcProbeDone`) — no screenshots (Paseo memory #7).
- Results: `t1-connect` pass, `t2-binary-echo` pass (256-byte pattern
  byte-exact), `t3-ping-pong` pass, `t4-events` (SSE) pass; negative probes
  done in-page: WS without a token and with a wrong token are refused,
  correct-token echo roundtrip OK. Unit coverage in `tests/transport.test.ts`
  (status codes 401/403/404, byte-exact echo, control echo mode, parallel
  sessions, live-connection tracking, SSE subscriber tracking, stop semantics).
- `tests/http-server.test.ts`: adapted to `@types/node` 22.20.5 typing
  (`res.json()` now yields `unknown`) — no behavior change.

## Web admin panel

The loopback console is now a single-page admin panel (left nav: Sessions,
Connections, Secrets, Terminal, Settings) with modal dialogs for create/edit.
Vanilla TS (no React in the console bundle) — esbuild carries everything into
`dist/console/main.js`. SSE keeps Sessions and Connections fresh.

Paseo runs `npm ci` with optional dependencies omitted, so `@lydell/node-pty`
could not load its platform binary. The plugin ships a prebuilt
`server/prebuilds/linux-x64/pty.node` and `server/pty.ts` copies it into
`node_modules/node-pty/prebuilds/linux-x64/` on first load, so no native
build step is needed. Linux-x64 only.

- `shared/connections.ts`: zod schemas for groups/connections (hierarchy, validation).
- `shared/protocols.ts`: protocol registry (ssh/rdp/vnc) with default ports, payload schemas, secret fields, launchable flags.
- `server/store.ts`: SQLite (WAL, busy_timeout, foreign_keys, schema_version 1) with groups/connections/settings/meta; CRUD + archive/delete; migrations.
- `server/protocols/registry.ts`: launcher registry with buildLaunchFor.
- `server/protocols/ssh.ts`: buildSshArgv, materializeIdentity (0600), createAskpassHelper (SSH_ASKPASS, secret never in argv/env), cleanupRunDir, prepareSshLaunch (vault-backed).
- `server/sessions.ts`: createSsh (spawns ssh via PTY with run dir, cleanup on exit), reconnect.
- REST: /api/groups, /api/connections[/:id], /api/sessions (connectionId → ssh).
- Console: Connections section (new group/connection, launch for ssh).
- Tests: tests/store.test.ts (15 tests).

- `server/vault.ts`: `VaultService` over an isolated `GNUPGHOME` + `PASSWORD_STORE_DIR`
  (defaults `$PASEO_HOME/pass-gnupg` and `$PASEO_HOME/pass-store`), supporting
  `setup` (generates a RSA key with the master password as its passphrase,
  writes `.gpg-id`, creates an encrypted probe), `unlock` (trial decryption,
  caches the passphrase in a Buffer), `lock` (zeroes the buffer, kills
  gpg-agent), `status`, `listEntries`, `get`, `set`, `delete`. Auto-lock by
  inactivity supported (default off). `gpg-agent.conf` sets cache ttl 0 so
  unlock actually verifies the password.
- `shared/vault.ts` + RPCs `vault.setup/unlock/lock`; `state` now reports
  `vault: { initialized, unlocked, entries }`.
- REST: `/api/vault/{status,setup,unlock,lock}`, `/api/secrets[/:name]`
  (GET/POST/PATCH/DELETE), token-gated; only names are listed, values fetched
  on demand.
- `client/console-screen.tsx`: vault status, Setup/Unlock (prompt) and Lock
  buttons. Console: secrets section (status, lock, new secret, list with
  view/delete).
- Cleanup: `vault.lock()` on plugin dispose. C3: wrong password not cached,
  buffer zeroed on lock, auto-lock timer, foreign store dir via `storeDir`
  option, scenario tests skip gracefully when gpg is absent.
- Tests: `tests/vault.test.ts` (12 tests, gpg-gated).

- `server/pty.ts`: `Pty` wraps `@lydell/node-pty` (linux-x64 prebuild, no
  native compile needed), ring buffer (`RingBuffer`, default 64 KiB) with
  `snapshot()` for attach replay, `write`/`resize`/`kill`, `onData`/`onExit`.
- `server/sessions.ts`: `SessionRegistry` with unified `Session` shape
  (local/ssh/rdp/vnc kinds, starting/running/exited/failed states), createLocal,
  kill, reconnect (new PID, seeds the new pty's buffer from the old snapshot),
  attach (replay + live data + exit notification), resize. Emits
  `session-updated` events.
- `server/transport.ts`: default connection handler is now `sessionBridge`
  (attach by `sessionId`, binary↔PTY, resize, ping→pong, detach on close);
  `echoConnection` remains exported for tests/spikes. `PtyHandle` interface
  keeps transport decoupled from sessions.
- `server/http-server.ts`: `/api/sessions` (GET list, POST create local),
  `/api/sessions/:id/kill`, `/api/sessions/:id/reconnect`; SSE broadcasts
  `session-updated`. `broadcastSse` added.
- `console/src/main.ts`: Sessions section — New local session, list with
  kill, selection attaches the terminal over WS (attach frame, input routing,
  exit notification), SSE-driven refresh.
- `index.server.ts`: wires `SessionRegistry` into the endpoint (resolveSession
  + sessions + onServerStarted broadcast). Cleanup disposes the registry.
- Tests: 42 total green (transport tests switched to `echoConnection` for
  echo-mode assertions).

- `console/src/terminal.ts`: wraps `ghostty-web` (`init`, `Terminal`, `FitAddon`):
  `mountTerminal(container, options)` inits the WASM runtime once, opens the
  terminal into the container, fits + observes resize via `FitAddon`. Renders
  an optional banner. Disposes both addon and terminal.
- `shared/terminal-options.ts`: pure `ghosttySettingsToTerminalOptions` mapping
  imported Ghostty settings (font, size, scrollback, cursor style/blink/colour,
  theme + 16-colour palette entries `N=color`) onto terminal runtime options.
  Unit-tested in `tests/terminal-options.test.ts`.
- `console/index.html` gained a `#terminal` container; `console/src/main.ts`
  mounts the terminal with a banner on load.
- `ghostty-web`'s WASM ships as an embedded base64 data URL, so esbuild
  carries it inside `dist/console/main.js` — no separate asset required
  (verified: bundle contains `ghostty-web`).
- The PTY bridge (stage B3) will feed bytes via `terminal.write` and read
  input via `terminal.onData`; this stage only proves the renderer.

- `server/ghostty-config.ts`: `discoverGhosttyConfigPaths` / `findGhosttyConfigPath`
  (XDG_CONFIG_HOME → `~/.config/ghostty/config` → macOS Application Support →
  `~/.ghostty/config`), `parseGhosttyConfig` (comments, `key = value` and
  `key=value`, `config-file` includes with cycle + depth guards), and
  `mapGhosttySettings` (supported keys → typed `GhosttySettings`, everything
  else — including the keys orca dropped in review: `window-padding-color`,
  `window-padding-balance`, `selection-word-chars` — collected, de-duplicated,
  into `ignored`).
- Comment stripping treats `#` as a comment marker only when it is not
  immediately followed by a hex colour (3/6/8 hex digits), so values such as
  `background = #1e1e2e` survive.
- `shared/ghostty-settings.ts`: zod schemas for the imported settings and the
  import preview.
- Persistence (interim, until the SQLite store lands in D1): JSON file at
  `$PASEO_HOME/plugins/remote-control/ghostty-settings.json`, via
  `loadGhosttySettings` / `applyGhosttySettings`.
- REST: `GET /api/ghostty/import` (preview) and `POST /api/ghostty/import/apply`
  (body `{ settings }` or a bare settings object), both token-gated.
- Console: minimal Settings card with Preview / Apply buttons (in
  `console/src/main.ts`), rendering the preview JSON.
- Tests: `tests/ghostty-config.test.ts` (38 total tests green).

- Token: empty plugin setting → random hex per session; a pinned value is
  used as is. `GET /health` needs no token, everything else (including
  `/api/events`) does; the SPA itself is served without a token, like in
  `luck-planner`.
- `server/paths.ts` resolves the install directory ESM → `__dirname` →
  `$PASEO_HOME/config.json plugins["remote-control"].path` (follows the
  install-trap memory: plugin files are not next to the running module).
- The native panel is a thin wrapper (status + "Open console"), polling the
  RPC; `state` now also reports `transport` and live `transportConnections`.

## Implementing the recorded recommendations (stage 0.26.11, 2026-11-07)

The four recommendations of the 0.15.0 pass, taken in order. Three shipped; the
second is closed as not implementable from a plugin. Because *peek* and the
sidebar row are new surfaces, the version moves `0.25.11` → `0.26.11` (second
digit) and the result is tagged `remote-control@0.26.11`.

| # | Recommendation | Outcome |
| --- | --- | --- |
| 1 | Read-only terminal mirror in Sessions | **Shipped** — *peek* modal, `TerminalService.capture()`, `GET /api/terminals/:id/capture` |
| 2 | “Restart host and keep terminals” | **Closed** — a plugin cannot reach `DaemonClient.shutdownServer` (evidence below) |
| 3 | Drop the two `as any` casts | **Shipped** — registrations are typed against `PluginWorkspacePanelContribution` again |
| 4 | Wire up `client/console-sidebar-item.tsx` | **Shipped** — `addSidebarHeaderItem` row that opens the console screen |

### The peek

`TerminalService.capture(id, {lines})` calls
`paseo.terminals.ref(id).capture({ stripAnsi: true })` exactly once per request
— no `start`/`end` paging, because the daemon already answers with the whole
retained buffer and its `totalLines`, so the tail is sliced locally. `lines` is
clamped to `1..2000` and defaults to 200 in both the service and the route, so a
hand-written query string cannot ask for an unbounded response. The route is
`GET /api/terminals/:id/capture` (405 for anything else, 400 carrying the
daemon's message so the modal can print it), and the failure path is the same
`sendJson` shape as `kill`.

In the console, *peek* appears only on `local`/`ssh` rows: RDP/VNC rows are
desktop windows with no Paseo terminal behind them, and the button would have
nothing to read. The modal is read-only by construction — it renders a `<pre>`
from the JSON answer and has *Refresh*/*Close*, no input, no key handling, no
SSE. That keeps ADR-5 intact and avoids `TerminalStreamEvent`, whose
`snapshot`/`restore` → `replay` rename is exactly the kind of churn a peek does
not need.

### Why "restart host and keep terminals" is not in the console

`ShutdownServerOptions.keepTerminals` and `requireTerminalKeepCapability` exist
on `DaemonClient` (`@getpaseo/client@0.15.0`), and that is where the original
recommendation stopped. A plugin is handed `PluginHandlerContext`, whose only
field is `paseo: PaseoApi` — in `@getpaseo/plugin@0.13.0` **and**
`@getpaseo/plugin@0.15.0` (`dist/server/contracts.d.ts`). `PaseoApi` is
`hosts`, `terminals`, `workspaces`, `projects`, `agents`, `providers`, `config`,
`observeEvents`, `dispose`; `shutdownServer` is not part of it, in either client
version, and `PaseoHostActions` only lists/adds/updates/removes host
registrations and opens sub-clients. The installed 0.13.0 client also drops
unknown shutdown options on the floor (`SessionInboundMessageSchema.parse({ type:
"shutdown_server_request", requestId })`), so a cast would produce a restart that
silently kills terminals — the worst outcome of the three. Reloading plugin code
without touching terminals is what `paseo plugin reload <name>` already does, so
the need the recommendation was written for is covered; the button is not.

### Verification

- `tsc --noEmit` on both projects; the full suite is **18 files / 193 tests**
  (was 18/185): new `capture` cases in `tests/terminals.test.ts` (whole buffer,
  tail slicing with `totalLines`, clamping at both ends, failure propagation)
  and `tests/sessions-http.test.ts` (200 shape, 405, 400, 401).
- Live on an isolated 0.15.3 daemon (scratch home, port 6767, plugin installed
  from the working tree): `/health` reports `0.26.11`, the route answers
  **401** without the token and **405** on `POST`, and an unknown terminal is a
  **400**. The plugin still refuses terminal work before its first RPC, so with
  a console never opened from the app the capture answers `400 Paseo API is not
  ready yet` (the documented lifecycle, not a regression) and the scratch
  console's Sessions table is empty. The scrollback path itself is covered by
  the service tests, which drive a fake `PaseoApi`.
- `index.client.tsx` registers the sidebar row
  (`addSidebarHeaderItem` with `remote-control-console-row`) and both workspace
  panels without the removed casts; there is no separate client bundle to
  inspect — the host compiles the TypeScript — so `tsc --noEmit` against the
  real contribution types is the check. The console bundle (`dist/console`) is
  rebuilt and contains the peek route.
- Not verified live: the peek modal against a real terminal (needs the app's
  first RPC), the RDP/VNC side of the Sessions table (no viewers on this host),
  and a keep-terminals restart, which does not exist for plugins (see above).

## Paseo 0.15.0 — compatibility pass (2026-11-03)

Audited against the stable `0.15.0` release (2026-11-03).
Release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.15.0>.
The repository-wide inventory of what 0.15.0 adds and deprecates is in the
root [README](../README.md#paseo-0150--new-and-deprecated-sdk-surface-2026-11-03).

**Result: compatible as-is — no deprecated API is used anywhere in this
plugin, so nothing had to be migrated.** The pass changed documentation only:
the plugin stays **0.24.11** (no bump, no tag), `requirements.paseo` stays
`>=0.11.0` and the dev pin stays where it is — the host supplies the SDK at bundle and run time and no 0.15.0 API is needed. This is the same
outcome and the same rationale as bunny-search's 0.14.0 pass.

### What 0.15.0 changed in the SDK

| Check | Result |
| --- | --- |
| SDK diff from the pinned `@getpaseo/plugin` to 0.15.0 | **`dist/client/` is byte-identical** (`diff -rq` → no differences at all), so every client registration here — `addWorkspacePanel` ×2, `addScreen`, `addCommandCenterItem`, `SidebarRow`, the panel props — is untouched by construction. Server-side changes: `lifecycle.*` (the deprecations below), `provider.*` (additive `session.can_stop_runtime`), `agent-tools.*` (new), `index.*`, `acp-internal/connection.js`. |
| `@getpaseo/client`, same range | `terminals/index.d.ts` is **byte-identical** — `terminals.create/list/ref`, `ref(id).kill()`, `capture()` are exactly what the plugin already calls. Additions only where this plugin does not reach: `PaseoAgentHandle.reload()`, `FetchAgentTimelineOptions.wholeTurns`, `ShutdownServerOptions.keepTerminals`, `PluginClientBundleStore`. |
| **Deprecated in 0.15.0: `server.on(...)` and `server.before(...)`** | `@deprecated Use addHook with the renamed hook. Removed after 2027-04-30.` **Not used by this plugin** — `index.server.ts` registers seven `server.handle(...)` RPCs and no lifecycle hooks at all, so there is nothing to replace. |
| Other `@deprecated` members at 0.15.0 | `addSurface` / `addSidebarItem` / `openSurface`, `SettingsGroup`, the `client/react-native` entry (`useRevealedText`), the `addWorkspacePanel` `context` field, `plugin-panel` `agentId`, `CreateAgentRequestOptions.git` / `worktreeName` — **none of them is referenced** by this plugin: registrations are the modern screen/panel family, UI comes from `@getpaseo/plugin/client/ui`, panels only *receive* `PluginWorkspacePanelProps` (they never pass `context`), and no agent or workspace is ever created. |
| Breaking type change worth knowing | `TerminalStreamEvent` lost `snapshot` (`state: TerminalState`) and `restore` and gained `replay` (`TerminalReplayEvent` = `begin`/`data`/`end`) in `@getpaseo/client@0.15.0`. **This plugin consumes no terminal stream** — it creates terminals and kills them, it never subscribes to their output — so it is unaffected. See recommendation 1, which would rely on the new shape if it is ever built. |
| `DaemonClient.sendHostFrame` | returns `Promise<void>` instead of `void` since 0.15.0. Not used here (no host routes). |

### 0.15.0 behaviour that lands in this plugin's favour

| Release item | Effect on remote-control |
| --- | --- |
| **Terminal programs survive daemon restarts, crashes and supported updates** (#7644, #8155) | The SSH sessions this plugin opens are `paseo.terminals.create` terminals, so they now outlive a daemon restart instead of dying with it. The console's Sessions view therefore no longer sees a whole row of dead sessions after an update. Note from the release: the *first* upgrade from 0.14.0 still closes terminals — preservation starts once the new daemon is installed. |
| **Scrollback restored on reconnect, up to 10 000 retained lines** (#8282) | An SSH tab reconnected after a network drop or an app reload comes back with its history instead of an empty screen. Nothing to change in the plugin; it never owned that buffer. |
| Smaller plugin client bundles with a cache reused across reconnects and app launches (#8040, #8076) | The native panel bundle is re-fetched less often. The **console** is a separate web app served by the plugin's own loopback HTTP server, so it is unaffected either way. |
| Plugin screens keep their local state during temporary host disconnections (#8105) | The Settings tab and Explorer panel no longer reset on a reconnect. |
| `ShutdownServerOptions.keepTerminals` + `requireTerminalKeepCapability` in `@getpaseo/client@0.15.0` | A plugin can now stop/restart the daemon **without** killing terminals, gated by `features.terminalsSurviveRestart` (`COMPAT(terminalsSurviveRestart): added in v0.12.0`) and `TerminalKeepUnsupportedError` (`TERMINALS_KEEP_UNSUPPORTED`). Unused; see recommendation 2. |
| bunny-search finding: OpenCode shared service rejects custom MCP (#7435) | **Not applicable** — this plugin injects no MCP servers and registers no create hook. |

### Verification (2026-11-03, this machine)

| Check | Result |
| --- | --- |
| SDK installation | `npm install --no-save --package-lock=false @getpaseo/plugin@0.15.0` → `node_modules` holds `@getpaseo/plugin\|client\|protocol` **0.15.0**; `package.json` / `package-lock.json` deliberately keep their previous pin (no API needed). |
| `npm run typecheck` (`tsc --noEmit` + the console project) against 0.15.0 | **exit 0** |
| `npm test` | **14 suites / 137 tests pass** (the `pretest` step rebuilt `dist/console`) |
| Both entries bundled with the host's externals (`@getpaseo/*`, `zod`, react/react-native) | client 28 283 chars, server 137 094 chars, no bundler-boundary errors |
| Deprecated-marker scan of the compiled bundles | client: `client/react-native`, `addSurface(`, `addSidebarItem(`, `openSurface(`, `SettingsGroup`, `useRevealedText`, `StreamedText` → **all 0**; server: `addSurface(` … `renderArtifact(` → **all 0**. Negative control: a temp entry importing `@getpaseo/plugin/client/react-native` *does* contain the specifier, so the scan is meaningful. |
| Live daemon | **PASS** — installed from the working tree into an **isolated 0.15.0 daemon** (scratch home under `.tmp/`, own loopback port 6798, `pluginsEnabled: true`, production home untouched): status `running`, `[remote-control] plugin ready (version 0.24.11)`, all **7 RPC methods** registered (`connections.launch`, `connections.list`, `console-url`, `state`, `vault.lock`, `vault.setup`, `vault.unlock`), no plugin errors in the daemon log. |
| Console end-to-end on 0.15.0 | **PASS** — `[remote-control] console listening on http://127.0.0.1:34135/?token=…`; `GET /` → 200 `text/html` (3 390 bytes), `GET /health` → `{"ok":true,"server":"remote-control","version":"0.24.11"}`, `/api/state` and `/api/connections` → 200 with the token (query **and** `Authorization: Bearer`), **401 without a token**, `/api/state?token=bad` → 401. |
| Manifest | `requirements.paseo >=0.11.0` accepted by the real 0.15.0 gate (`assertPluginCompatibility` runs inside `compileDirectoryPlugin` before load) — the plugin reached `running`. |

### Recommendations for improvement — outcome (stage 0.26.11, 2026-11-07)

1, 3 and 4 shipped in **0.26.11**; 2 turned out to be impossible from inside a
plugin, so the finding is recorded instead of a button that cannot work.

1. **Read-only terminal mirror — shipped in 0.26.11.** *peek* on an SSH/local
   row opens a read-only modal with the last 200 lines from a single
   `paseo.terminals.ref(id).capture({ stripAnsi: true })` (`GET
   /api/terminals/:id/capture?lines=N`, clamped to 1..2000, `totalLines` in the
   answer so the title can say "last 200 of N"). `TerminalService.capture()` is
   the whole implementation; no stream is subscribed, because
   `TerminalStreamEvent`'s shape moves between SDK generations and a peek does
   not need it. ADR-5 holds: the PTY and the tab stay Paseo's, the console only
   reads.
2. **"Restart host and keep terminals" — closed, not possible from a plugin.**
   The recorded idea assumed the console could reach
   `DaemonClient.shutdownServer(options)` with
   `ShutdownServerOptions.keepTerminals` (`@getpaseo/client@0.15.0`). A plugin
   never gets a `DaemonClient`: both `@getpaseo/plugin@0.13.0` and
   `@getpaseo/plugin@0.15.0` hand handlers a `PluginHandlerContext` whose only
   member is `paseo: PaseoApi`, and `PaseoApi` — identical in
   `@getpaseo/client@0.13.0` and `@0.15.0` — exposes `hosts`, `terminals`,
   `workspaces`, `projects`, `agents`, `providers`, `config`, `observeEvents`
   and `dispose`, not `shutdownServer`. The 0.13.0 client's `shutdownServer`
   also builds its message from `requestId` alone, so passing `keepTerminals`
   through a cast would be silently dropped on the installed pin. There is no
   honest plugin-side implementation short of shelling out to the `paseo` CLI
   to restart the daemon the plugin runs in, which is the kind of host-side
   hack this repository records rather than ships. The need behind the
   recommendation — reload plugin code without losing terminals — is already
   served by `paseo plugin reload <name>`, which restarts the plugin and
   leaves the daemon and its terminals alone. A host that wants a
   console-served keep-terminals restart must expose it to plugins first (for
   example as an RPC on `PluginServerContext`).
3. **The two `as any` casts are gone (0.26.11).** `tsc --noEmit` is green
   without them, on the same 0.13.0 typings as before, so they were hiding
   nothing but future mistakes.
4. **`client/console-sidebar-item.tsx` is registered (0.26.11).**
   `addSidebarHeaderItem({ id: "remote-control-console-row", title: "Remote
   Control", Component: RemoteControlSidebarItem })` puts the terminal row in
   the sidebar; it highlights while the console screen is open and opens it on
   press. This is the new surface that made the version bump a second-digit
   one.
5. **`server.addHook` for the new 0.15.0 worktree hooks** is *not* recommended
   for this plugin: `worktree.create.before` / `worktree.create.after` would let
   it pre-seed an SSH config or a tunnel per worktree, but nothing in the
   current product asks for that, and both hooks run on the critical path of
   worktree creation (the `after` one is awaited before workspace setup and
   agents start) — an always-on hook there would tax every worktree for a
   feature nobody uses.

## Paseo 0.16.0 — compatibility pass (2026-11-16)

### What 0.16.0 changed for plugins
- **Plugin subscriptions** (`defineSubscription` + client `useSubscription`), and
  **binary payloads** (`Uint8Array`) for plugin RPCs and events.
- **Plugin composer controls** (`addComposerItem`), draft editing, agent
  settings, "New workspace" items, and plugin-owned `metadata` on agents and
  workspaces.
- **Plugin sidebar views** (`addSidebarView`): a plugin can replace the sidebar
  layout across hosts, chosen per device in Settings → Sidebar.
- **Built-in plugin gallery**; Settings → Plugins opens a plugin's settings from
  a cog with a tab per settings screen; composer pills that open a menu show an
  upward chevron.
- **Background agents**: a `background` flag in agent snapshots and hooks plus
  `backgroundWork.count`; daemon startup launches configured plugins
  **concurrently**.
- **Fixed** plugin RPCs whose input/output schema uses a transform.
- **Breaking**: the deprecated `agent.turn.after.timeline` SDK field is removed.

### Why this plugin is unaffected
remote-control touches none of the removed or changed surfaces. It registers
`addWorkspacePanel` (two panels), `addSidebarHeaderItem`, `addScreen`,
three `addCommandCenterItem`s and `addSlashCommand("remote")`; all of those are
unchanged in 0.16.0. It reads no `agent.turn.after` event at all (the removed
`timeline` field is irrelevant), imports only `PluginServerContext`,
`PaseoApi`, `PluginClientContext`, `PluginWorkspacePanelProps`,
`PluginScreenProps`, `PluginSidebarItemProps`, `usePaseo`, `useRpc`,
`useWorkspace`, `openExternalUrl`, `SidebarRow` and `defineRpc`, and has no
deprecated `client/react-native` import. Its eight RPCs are plain `server.handle`
handlers — including four that return synchronously (`console-url`, `state`,
`connections.list`, `vault.lock`) — and all of them resolve on 0.16.0 (see the
live run below), so the handler-resolution change that bit command-center does
not apply here.

### Dependency pin and version
The dev pin `@getpaseo/plugin 0.13.0` was the last release the plugin had been
typechecked against. It now pins **0.16.0**, the release verified below; the
floor stays `>=0.11.0` because no 0.16.0-only API is used (the floor follows the
API actually used, not the newest host tested). A dependency-only change without
behaviour changes moves the last digit ⇒ **1.0.0 → 1.0.1**.

### Verification (2026-11-16, this machine)
- `npm run typecheck` — clean for the plugin **and** `console/` against SDK
  `0.16.0` (362 packages, `@getpaseo/plugin` 0.16.0 resolved in
  `node_modules`); a scratch copy pinned to 0.16.0 typechecked clean as well
  before the repository pin was moved.
- `npm test` — **20 suites / 223 tests** (the `pretest` bundle step rebuilt
  `dist/`).
- Live, isolated daemon: scratch home `/tmp/rc-home`, `listen
  127.0.0.1:6798`, `paseo daemon run` from **0.16.0** (CLI `paseo --version`
  = 0.16.0); `paseo plugin add <absolute directory>` installed and built it,
  status `running`; logs `[remote-control] plugin ready (version 1.0.1)` and
  `console listening on http://127.0.0.1:<port>/?token=…` with no plugin errors
  (only Node `DEP0093`/`DEP0176` warnings raised inside a dependency).
- RPCs over `DaemonClient.invokePluginRpc` (`ws://127.0.0.1:6798/ws`): `state`,
  `console-url`, `connections.list` and `vault.lock` all answered in 1–18 ms,
  and the console URL answered **HTTP 200**. `paseo plugin reload` restarted the
  process on the new build, rotated the console port and token, and every RPC
  answered again.
- Not exercised live: an actual SSH/RDP/VNC launch (it needs a configured
  connection and the `pass` vault to be initialised), and the UI panels inside
  the app — the client bundle was only typechecked, not rendered.

### Recommendations for improvement (implemented as 1.1.1 — see the next section)
Ordered by value to a user of the plugin.

1. **Move the console's live updates onto 0.16.0 plugin subscriptions.** The
   console runs its own HTTP+SSE endpoint (`sessions.onChange` → `broadcast`)
   guarded by a token in the URL. A `remote-control.sessions` subscription
   (`defineSubscription`) plus `useSubscription` in the Explorer panel would
   show live sessions and vault state without the token-in-URL bridge, keep the
   standalone console as an option, and delete the SSE plumbing from
   `server/http-server.ts`.
2. **Stop putting the token in the query string.** `?token=…` leaks through
   browser history, proxies and any log of the URL. A one-time ticket exchanged
   for a short-lived cookie (or an `Authorization` header on the console's own
   fetch calls) would keep the same security model without the leak — and item 1
   makes the token optional for in-app use.
3. **A real sidebar view (`addSidebarView`).** 0.16.0 lets a plugin replace the
   sidebar with its own layout across hosts, chosen per device. Remote-control's
   tree (groups → connections → sessions) is exactly that shape; today it is one
   row in the sidebar header plus an Explorer panel.
4. **A composer item: "Connect to host".** `addComposerItem` could insert a
   prepared `ssh user@host` / `scp` line into the prompt, or open the console at
   a connection, turning "I need to run this on the box" into one click.
5. **Stamp sessions with plugin metadata.** 0.16.0 lets plugins write
   `metadata` on agents and workspaces. A `remote-control: { connectionId,
   protocol, sessionId }` stamp on the terminal's agent (and on the workspace for
   a "new workspace for this host" flow) would let the panel offer "reconnect
   the last terminal for this connection" instead of keeping that link only in
   the console store.
6. **Badges and "New workspace" items.** 0.16.0 adds plugin badges on sidebar
   workspace rows and plugin-contributed New Workspace items: a badge for
   workspaces that have a live session, and a "New workspace on <host>" entry
   that prefills the remote directory, both reuse the data this plugin already
   holds.
7. **Binary RPC payloads.** `Uint8Array` payloads (new in 0.16.0) would let the
   export/import flow and the public-key copy hand over real bytes instead of
   strings, and would make a "download session log" action cheap.
8. **Gallery metadata.** With the built-in plugin gallery in 0.16.0, richer
   `paseo-plugin.json` metadata (category, longer description, screenshot
   reference) is what a user sees while browsing; today the file carries only
   `id`, `description`, `requirements` and `build`.
9. **Concurrent plugin startup.** The daemon now launches plugins in parallel;
   the console binds a loopback port with retry already, but the first-run
   ordering (store open, vault state, endpoint start) is worth a deliberate
   once-over under parallel start and a slow `pass` daemon.
10. **A small maintenance item.** The plugin log shows Node 24 deprecation
    warnings (`crypto.fips`, `fs.F_OK`) raised inside a bundled dependency, not
    in this plugin's code; updating that dependency would keep the startup log
    clean.

## Stage 1.1.0 — the 0.16.0 recommendations implemented (2026-11-16)

All ten items, in the order they were recorded. They are new functionality, so
the second digit moves: **1.0.1 → 1.1.1** (shipped as **1.1.1**, the tag carries
the full number). The floor moves with the API actually used,
`>=0.11.0 → >=0.16.0`: the sidebar view, the workspace badge, the composer item,
the New-workspace item and the activity subscription are registered on every
client load, so a 0.15 host would throw on the missing `client` methods instead
of degrading.

### 1.1.1 Activity subscriptions instead of polling (`remote-control.activity`)
`shared/activity.ts` defines the contract (`defineSubscription`, input `{}`,
event = one snapshot: `{ at, reason, listening, consoleUrl, vault, terminals,
sessions }`); `server/activity.ts` is the in-process hub
(`setActivityProvider`, `activitySnapshot`, `publishActivity`,
`subscribeActivity`, `clearActivity`). The plugin entry point owns the snapshot
builder and wires every producer that already knows when state moved: the
terminal service (`onChange` on open/kill/exit-detected/dispose), the external
session registry, the vault (setup, unlock, lock including the auto-lock timer)
and the console endpoint. `remote-control.activity` pushes the snapshot on
subscribe and on every change; `client/use-activity.ts` wraps
`useSubscription`, and the panel and the screen read `listening`, the console
URL and the vault state from it. The panel's `state` poll is gone; the
connection list (edited in the console) is still re-read on mount, on
`remote-control.activity`-driven mounts and every 10 s.

### 1.1.2 The console token leaves the URL
`GET /` with a valid `?token=` now answers `302` to the same path and query
*without* the token, with `Set-Cookie: rc_session=<token>; HttpOnly;
SameSite=Strict; Path=/` and `Referrer-Policy: no-referrer`. `authorized()`
accepts the cookie as a third credential (query and `Authorization: Bearer`
still work, which keeps scripts and older browsers alive), and
`console/src/main.ts` only appends the token to a request when the page still
has one — on a normal visit it has none, so `/api/*` calls and the `/api/events`
SSE stream ride the cookie. The token stops appearing in browser history, the
`Referer` header and any access log that records query strings.

### 1.1.3 A sidebar view (`addSidebarView`)
`client/sidebar-view.tsx` registers as `remote-control-sidebar-view` and is
chosen per device in Settings → Sidebar. It lists the live sessions of the
active workspace, the connection tree (groups nested by depth) with a launch
button per row, "Open console" and "Reload connections". Launching needs a
workspace — the view says so instead of guessing when none is active.

### 1.1.4 A composer item (`addComposerItem`)
`client/composer-item.tsx` offers one `Action` per ssh connection (up to three):
it inserts `ssh -p <port> user@host` at the cursor, so an agent prompt can say
where to run something. RDP/VNC have no shell line and are not offered. The
shared helpers in `client/connection-tree.ts` (`connectionTarget`,
`connectionShellLine`, `orderedGroups`) keep the panel, the view and the item
rendering the same shapes.

### 1.1.5 Workspace metadata stamp
`remote-control.connections.launch` writes
`remote-control: { connectionId, connectionName, protocol, host, at }` onto the
workspace through `workspaces.ref(id).setMetadata()`, for both the ssh terminal
path and the RDP/VNC window path. The stamp is best effort (a host that refuses
it does not fail the launch) and it is what the badge, the New-workspace item
and any other plugin read.

### 1.1.6 Workspace badge and New-workspace item
`client/workspace-badge.tsx` (`addWorkspaceRowBadgeItem`) renders
`N remote` with `WorkspaceRowBadge` while a workspace has live sessions, from
`remote-control.workspace.activity` (ssh terminals of that workspace plus
running windows launched from it). The RDP/VNC registry gained a `workspaceId`
so that count can be per workspace; the activity schema carries it too.
`client/new-workspace-item.tsx` (`addNewWorkspaceItem`) lets the user pick the
connection a workspace being created belongs to and writes the same metadata
key through `newWorkspace.setMetadata()`; nothing is created there — the host's
own Create button still does that.

### 1.1.7 Binary export
`remote-control.export({ passphrase? })` builds the same bundle `/api/export`
serves (via `buildExportBundle`), writes it to
`$PASEO_HOME/plugins/remote-control/exports/<filename>` with mode `0600` and
returns the bundle as a `Uint8Array` — the 0.16.0 binary RPC payload, so a
backup with embedded secrets never has to travel as a base64 string. The
protocol allows a byte payload only as the *whole* value of an RPC (a live run
rejected the first shape, which wrapped the bytes in an object), so the file it
wrote is reported by a second call, `remote-control.export.status`
(`{ path, bytes, at } | null`). The workspace panel exposes the pair as
"Export bundle to host" and shows where the file landed and its size.

### 1.1.8 Gallery metadata
`paseo-plugin.json` gained `name`, an `icon` (`assets/icon.png`, a 128×128 PNG
generated for this plugin — the schema accepts a relative PNG or an https URL)
and a description that names what 0.16.0 added, which is what the built-in
plugin gallery shows while browsing. `assets/` was added to the package `files`
list so the icon ships with the plugin. `media` (screenshots) was not added:
there is no screenshot of this plugin in the repository to point at.

### 1.1.9 A deliberate look at concurrent plugin startup
Paseo 0.16.0 launches configured plugins in parallel. The endpoint now retries a
pinned-port bind up to three times, 200 ms apart, before falling back to an
ephemeral port (`server/http-lifecycle.ts`), which absorbs the window where a
reloading plugin is still closing its old listener. The first-run ordering was
re-checked and is already safe: the store opens and the vault loads before the
endpoint starts, and the activity provider is installed right after `sync()`,
so a push can never run before the snapshot builder exists.

### 1.1.10 The startup deprecation warnings are not this plugin's
`DEP0093` (`crypto.fips`) and `DEP0176` (`fs.F_OK`) appear in the plugin's log
at load, but nothing in this plugin or its dependencies references either: the
plugin imports no `open`, `crypto.fips` has no match in `node_modules`, and the
only `fs.F_OK` hit is the dev-only `open@7.4.2` that react-native's dev
middleware pulls in (`npm ls open`, not reachable from the plugin's entries).
The warnings come from the host runtime that loads the plugin, so there is
nothing to change here; the recorded recommendation is closed as
not-this-codebase.

### 1.1.11 Tests and verification
`tests/activity.test.ts` (hub without a provider, fan-out with the reason,
unsubscribe, a throwing provider and a throwing subscriber, clearing, contract)
and four new cases in `tests/http-server.test.ts` (cookie trade and redirect,
cookie accepted beside another cookie, wrong cookie rejected, wrong query token
does not redirect). `npm run typecheck` is clean for the plugin and `console/`;
`npm test` reports **21 suites / 230 tests**.

Live check on an isolated 0.16.0 daemon (scratch home, `127.0.0.1:6798`):
`paseo plugin ls` reports the new manifest fields (`name: "Remote Control"`,
`icon: "assets/icon.png"`, the longer description) and the plugin reloaded to
`plugin ready (version 1.1.1)`; `GET /?token=…&workspaceId=w1` answered `302`
with `Location: /?workspaceId=w1` and the `rc_session` `HttpOnly;
SameSite=Strict` cookie, the cookie authenticated `/api/state` (200) while the
same request without it was 401, and `remote-control.state`,
`remote-control.connections.list` and `remote-control.workspace.activity`
answered over `invokePluginRpc`. `remote-control.export` returned the bundle as
a binary payload (164 bytes) with the file written `0600`, and
`remote-control.export.status` reported its path. `remote-control.activity` is
registered as a subscription, not an RPC (invoking it over `invokePluginRpc`
answers "does not contribute RPC remote-control.activity"); its snapshot
fan-out is covered by `tests/activity.test.ts`. Not exercised live: a
subscription as a real plugin client receives it, an actual SSH/RDP/VNC launch
(needs a configured connection and an initialised `pass` vault), and the in-app
rendering of the sidebar view, the badge, the composer item and the
New-workspace item — those were typechecked, not rendered.


## Paseo 0.17.1 — compatibility pass (2026-11-22, plugin 1.1.2)

Verified against the **stable Paseo 0.17.1** release
(<https://github.com/getpaseo/paseo/releases/tag/v0.17.1>) on this machine
(`paseo --version` → 0.17.1). Patch bump 1.1.1 → 1.1.2: dev pin and documentation
only — **no source file changed, no deprecated API found**.

### Surface this plugin uses, re-checked against 0.17.1

| Usage | 0.17.1 contract | Verdict |
| --- | --- | --- |
| `client.addWorkspacePanel` × 2 (`explorer`, `workspace`) | unchanged; `context` optional and deprecated | no `context` passed — already correct |
| `client.addSidebarHeaderItem`, `addSidebarView`, `addWorkspaceRowBadgeItem` | unchanged | unchanged |
| `client.addComposerItem`, `addNewWorkspaceItem` | unchanged | unchanged |
| `client.addScreen`, `addSlashCommand`, `addCommandCenterItem` × 3 (`context: "global"`) | unchanged | unchanged |
| `server.handle` × 11, `context.push` + `context.signal` subscriptions | unchanged | unchanged |
| Binary RPC payload (`exportBundle` returns a byte buffer) | unchanged | unchanged |
| `paseo.terminals.create/list/ref().kill()`, `paseo.workspaces.list/ref().setMetadata` | unchanged | unchanged |
| `openExternalUrl`, `useRpc`, `usePaseo`, `useWorkspace` | unchanged, not deprecated | unchanged |

**Deprecated-API scan: no hits.** The only `server.on(` calls are the plugin's own
`node:http` listener (`clientError`, `error`), not Paseo lifecycle hooks — this plugin
registers no hooks at all and never used `server.before`, `addSurface`,
`addSidebarItem`, `openSurface`, `SettingsGroup`, `client/react-native` or
`agent.turn.after.timeline`.

The SDK diff `@getpaseo/plugin@0.16.0 → 0.17.1` is additive only (worktree manager and
`worktree.*` hooks, `appendSystemPrompt`, provider `installation` metadata, usage
`durationSeconds`/`observedAt`/`launch`, `ProviderSlashCommand.kind`,
`navigation.supportsFocusHost`/`focusHost`, new ACP harness options), which is why both
tsc projects and the whole suite pass without a source change. 0.17.1's
#10049 (“plugin screens and settings failing to use plugin state hooks”) does not apply:
this plugin uses no `useTabState`.

**Floor stays `requirements.paseo >=0.16.0`** — subscriptions, binary payloads, sidebar
views, composer items, New-workspace items and workspace metadata all arrive in 0.16.0 and
none of the 0.17-only surface is adopted. The dev pin moves from the exact `0.16.0` to
`^0.17.1` so the build type-checks against the current SDK; the manifest still builds from
source (`npm ci` + `bundle`).

### Verification (2026-11-22)

| Check | Result |
| --- | --- |
| `npm run typecheck` (both `tsconfig.json` and `console/tsconfig.json`) against SDK 0.17.1 | **exit 0** |
| `npm test` (bundles first via `pretest`) | **21 suites / 232 tests pass** |
| Live daemon | **not run** — no daemon was up, so the console endpoint, the sidebar view, the badge and the activity subscription were not exercised on a 0.17.1 host by hand |

### Recommendations for improvement

Not implemented; each is a decision for the user.

1. **Let the sidebar view jump to a live session's terminal tab — and to its workspace.**
   The view lists this workspace's ssh terminals and RDP/VNC windows as text, but
   `PluginSidebarViewProps.navigation` already carries `openTerminal({ terminalId })`,
   `openWorkspace` and `openAgent`, and the snapshot has the terminal id and
   `workspaceId` for every entry. One press would put the cursor in the right terminal
   instead of hunting the tab strip; for a window in another workspace,
   `openWorkspace({ workspaceId, serverId })` moves there first. No new RPC — the data is
   already in `remote-control.activity`. *Small; the highest-value of the list.*
2. **A per-agent panel (`addAgentPanel`) for the agent's workspace.** The agent panel
   receives `workspaceId` as well as `params.agentId`, so it could show that workspace's
   connections and live sessions with the launch and vault actions — the remote surface
   where a user actually is while working, without opening the Explorer panel. It has to
   avoid pretending per-agent scope: sessions belong to the workspace, not the agent, and
   the panel should say so. *Medium.*
3. **Persist the console panel's section with `useTabState`.** The Explorer panel keeps
   its selected view in component state, so closing and reopening it resets the view; the
   tab-state API exists since 0.15.0 and this plugin has no `tab` usage yet. *Small, low
   risk; worth doing together with #1.*
4. **Do not adopt `appendSystemPrompt`, the worktree manager or provider `installation`
   here.** This plugin creates terminals and external windows, never agents (so no
   provenance instruction fits), does not manage worktrees, and its RDP/VNC/ssh binary
   discovery is its own concern (`server/probe.ts`), not a Paseo provider installation.
   Recorded as considered-and-rejected.

## Stage 1.2.0 — the 0.17.1 recommendations implemented (2026-11-22)

All three actionable recommendations from the pass above are in; the fourth was a
considered-and-rejected list and stays unimplemented by design. Minor bump
1.1.2 → 1.2.0 (new functionality).

### 1. Live sessions are destinations (`client/session-list.tsx`, `client/entity-ref.ts`)

The sidebar view used to print its sessions as text. It now renders `SessionList`, whose
rows are buttons:

- an ssh terminal row calls `navigation.openTerminal(terminalRef(hostId, id))` — the
  Paseo tab of that session gets focus, instead of the user hunting the tab strip;
- an RDP/VNC window row calls `navigation.openWorkspace(workspaceRef(hostId, workspaceId))`
  — the window belongs to the workspace it was launched from;
- with no active workspace there is no host id, so the rows render unpressable rather
  than calling into navigation with a fabricated host.

`PluginSidebarViewProps.navigation` addresses entities by `WorkspaceRef` / `TerminalRef`
(`{ kind, key, hostId, id }`) and the host only hands out refs for what it displays, so
`client/entity-ref.ts` builds them with the SDK's own identity: `key` is
`JSON.stringify([hostId, id])` exactly as `dist/client/refs.js` does, and the object is
frozen. `createEntityRefs` itself is exported only through `@getpaseo/plugin/client/host`
(the host implementer's entry point), so it is not imported by the plugin.

A panel's navigation is narrower (0.17.1 `PluginNavigableHostProps`: `openBrowser`,
`openAgent`, `openWorkspace` — no `openTerminal`), so in the panel rows the window and
terminal entries open their workspace and nothing pretends to focus a tab there.

### 2. Remote Control next to an agent (`client/agent-panel.tsx`)

`client.addAgentPanel({ id: "remote-control-agent", title: "Remote Control", icon: "Terminal" })`
registers the same remote surface in the agent location: connections, vault form, launch
buttons, console. `RemoteControlPanel` was narrowed to the props it actually reads
(`theme`, `workspaceId`, `navigation`, `tab`) plus a `scope` flag, so the workspace and
agent locations share one implementation instead of a fork. With `scope: "agent"` the
panel says in one line that remote sessions belong to the workspace, not to the agent —
they are launched from a workspace and stay there. Neither deprecated prop is touched:
`params.agentId` is simply not needed, since nothing in the panel is per-agent.

### 3. The panel's view is remembered (`useTabState`)

The Explorer panel now has two view buttons — **Connections** and **Sessions (n)** — and
the selection lives in the panel tab via `useTabState(tab, panelViewSchema,
DEFAULT_PANEL_VIEW)`: it survives a panel remount, a plugin reload and a workspace reopen.
The zod schema falls back to Connections for a missing or foreign value. The Sessions view
lists this workspace's live sessions through the same `SessionList`, which is where the
session rows first become useful in the panel.

### Verification (2026-11-22)

| Check | Result |
| --- | --- |
| `npm run typecheck` (both projects) | **exit 0** |
| `npm test` (bundles both entry points first, then runs vitest) | **21 suites / 232 tests pass** |
| Live daemon | **not run** — no daemon was up, so the new rows, the agent panel and the remembered view were not clicked through on a 0.17.1 host; every navigation call and the tab state are compile- and bundle-checked only |

### Considered and not used (unchanged from 1.1.2)

Worktree manager, `appendSystemPrompt` and provider `installation` metadata: this plugin
opens terminals and external windows, never agents, does not manage worktrees, and finds
its own RDP/VNC/ssh binaries in `server/probe.ts`.

## Paseo 0.18.1 — compatibility pass (2026-11-28, plugin 1.2.1)

Maintenance patch (1.2.0 → 1.2.1, third digit +1): verification, the development pin and
documentation. No source file changed, no behaviour changed and no deprecated API was
found. Releases checked: [0.18.0](https://github.com/getpaseo/paseo/releases/tag/v0.18.0)
and [0.18.1](https://github.com/getpaseo/paseo/releases/tag/v0.18.1).

### Method

The `@getpaseo/plugin` tarballs `0.17.1` and `0.18.1` were packed from npm, unpacked and
compared (`diff -rq` over `dist/`, then `diff -u` per changed declaration file); the
`@deprecated` JSDoc sets of both versions were extracted and diffed; the plugin's own
sources were grepped for every deprecated spelling; and both projects were type-checked
and the suite run against the 0.18.1 declarations. The `@getpaseo/client` declarations
were checked as well, because this plugin calls the daemon client directly
(`paseo.terminals.*`, `navigation.openTerminal` / `openWorkspace`).

### SDK diff 0.17.1 → 0.18.1

| Surface | Kind | Content |
| ------- | ---- | ------- |
| `dist/server/contracts.d.ts` | additive | `PluginServerContext.notifications: PluginNotifications` (`send()` with `title` / `body` / `key` / `open` / `data`) |
| `dist/server/lifecycle.d.ts` | additive | waiting hooks `terminal.create.before` and `command.run.before`; `PluginLaunchWrap` and `wrap` on the `agent.open.before` request; `readonly workspaceId` on the `agent.create.before` request |
| `dist/server/process.d.ts` | additive | `SpawnProcessOptions` (with `wrap`), `resolveSpawnInvocation`; `execCommand`'s `shell` docs clarified |
| `dist/client/contracts.d.ts` | additive | `onNotificationOpen` on `PluginClientContext`, and the exported `PluginHostNavigationActions` type (the `navigation` object the client surfaces already receive) |
| `dist/client/notifications.*` | new | `PluginNotificationOpenHandler`, `PluginNotificationOpenEvent`, `PluginNotificationOpenContext` |
| `dist/server/usage.d.ts`, `dist/contracts.d.ts` | additive | usage `provider` / `providers` hints; `PluginWorkspaceSnapshot.parentWorkspace` |
| `dist/server/acp*`, `dist/server/provider.*` | additive | ACP tool-call detail and provider option plumbing — provider authors only |
| `@getpaseo/client` `dist/index.d.ts` | **byte-identical** | every `paseo.*` declaration this plugin calls kept its signature |
| `@getpaseo/client` `daemon-client.d.ts` | additive | `sendAgentMessage` / `sendMessage` resolve `AgentMessageReceipt`; `registerPushToken(token, preferences?)`; `livenessHeartbeat`; `createNetworkTunnelTicket`; `setTailscaleEnabled`; `DaemonStatusOptions.includeProviders` |
| `@getpaseo/protocol` | additive | `AgentActiveTurnBehaviorSchema` (`interrupt`, `steer`, `queue`) next to the kept `ActiveTurnBehaviorSchema`; notification-preferences module |

Nothing was removed. This plugin takes `@getpaseo/client`, `@getpaseo/protocol` and
`@getpaseo/relay` **transitively** from `@getpaseo/plugin`, whose dependency on them is an
exact version — which is why the single pin bump moves all four packages to 0.18.1 in
`package-lock.json`.

### What it means for this plugin

| 0.18 change | Impact here |
| ----------- | ----------- |
| No lifecycle hook is registered by this plugin | The new waiting hooks, `wrap` and the `agent.create.before` `workspaceId` cannot reach it. The server entry registers eleven `server.handle(...)` RPCs and nothing else. |
| The `server.on(` occurrences in the tree | They are the plugin's own `node:http` listeners in `server/http-server.ts` (`error`, `clientError`), not the deprecated SDK registration — unchanged and unrelated to plugins. |
| Client contributions | All non-deprecated in 0.18.1 and unchanged: `addWorkspacePanel` ×2 (without `context`), `addAgentPanel`, `addSidebarHeaderItem`, `addSidebarView`, `addWorkspaceRowBadgeItem`, `addComposerItem`, `addNewWorkspaceItem`, `addScreen`, three `addCommandCenterItem` registrations, `addSlashCommand`. |
| Terminal calls | `paseo.terminals.create`, `terminals.ref(id).capture({ stripAnsi: true })` and `.kill()` are declared identically. **New in 0.18:** another plugin may register `terminal.create.before` and wrap or refuse a terminal, so these SSH tabs take part in that hook like any other terminal. Nothing in remote-control registers it. |
| `server.notifications`, `onNotificationOpen` | Not adopted. The plugin's feedback is its panels, the sidebar row, the Sessions view and the console UI. |
| `AgentMessageReceipt`, push-token preferences, network tunnel, Tailscale | App-level concerns; the plugin calls none of them. |

### Deprecated API audit

The `@deprecated` set of `@getpaseo/plugin@0.18.1` is identical to 0.17.1 — 18 marks,
differing only in line numbers — so 0.18 introduces no deprecation. The marks are the
`@getpaseo/plugin/client/react-native` entry (and `useRevealedText`), `addSurface` /
`addSidebarItem` / `openSurface` / `PluginSidebarContribution`, the panel `context` and
`agentId` fields, `SettingsGroup`, `server.on` / `server.before` (removal after
2027-04-30) and the provider report fields. Grep over `index.client.tsx`,
`index.server.ts`, `client/`, `server/`, `shared/` and `console/` finds none of them.
**Nothing to replace in this release.**

### Verification

| Check | Result |
| ----- | ------ |
| `npm run typecheck` (plugin project and `console/tsconfig.json`) against SDK 0.18.1 | **exit 0** |
| `npm test` (`pretest` rebuilds both bundles through `scripts/bundle.mjs`) | **21 suites / 232 tests pass** |
| Deprecated-API scan over the plugin sources | **no hits** |
| Live daemon | **0.18.1** on this machine; the installed HEAD build (version 1.2.0) is `running` — `[remote-control] plugin ready (version 1.2.0)`, `[paseo] Plugin ready`, console listening on its loopback port — with no hook or contribution error. The 1.2.1 build itself was not reinstalled there |
| Not verified | a fresh install of the 1.2.1 build in an isolated 0.18.1 daemon, an end-to-end SSH/RDP/VNC launch after the bump, and the console and panel UI |

### Version, pin and floor

Patch bump because nothing is new: the development pin is now `^0.18.1`,
`requirements.paseo` stays `>=0.16.0` (nothing 0.17-only or 0.18-only is adopted), and
the change is tagged `remote-control@1.2.1`.

## Stage 1.3.0 — Motty backup import (2026-12-02, plugin 1.3.1)

The customer lifted the 1.0.0 freeze for one feature (response to the analysis of
`t8y2/motty`): import ssh/rdp/vnc connections from a Motty backup file. The
requested shape, in their words: all options that exist in the backup, defaults
for the rest; passwords and nested groups; merge first, create when nothing
matches (protocol+host+port+user+name, unchanged); tags yes, motty notes kept,
jump hosts documented but not implemented; a separate `POST /api/import/motty`
route so the existing import code is not overloaded. Second digit bumped by the
customer's decision even though import already existed: 1.2.1 → 1.3.1.

### What the file is (read from the Motty sources, `internal/backup`)

```jsonc
{
  "format": "motty-backup",
  "version": 2,                       // > 2 → "made by a newer version"
  "kdf": { "name": "argon2id", "time": 3, "memory_kib": 65536,
           "threads": 4, "salt": "<base64, 16 bytes>" },
  "nonce": "<base64, 12 bytes>",
  "data": "<base64>"                  // AES-256-GCM ciphertext || 16-byte tag
}
```

- Key = `argon2id(password, salt, time, memory_kib, threads, 32)`; the GCM
  additional data is the readable header itself:
  `"<format>/<version>/<kdf.name>/<time>/<memory_kib>/<threads>/"` + salt bytes.
  So editing the costs or the salt fails to open instead of opening something
  else.
- Bounds Motty enforces and this importer re-checks before the KDF: file ≤ 64
  MiB, `time` 1..16, `memory_kib` 8..1 MiB, `threads` 1..16, salt ≥ 8 bytes.
- Node has no synchronous Argon2; `node:crypto.argon2` is callback-only (it
  returns nothing when called without one, so the plugin promisifies it). Node
  24, present in the Paseo runtime and verified against Motty's own
  Argon2id vector: password `password`, salt `somesalt`, m=65536, t=2, p=1 →
  `09316115…93cf7`). It is reached through a narrow cast because the pinned
  `@types/node` predates it; a missing function is a readable error, not a
  crash.

### The plaintext document

`{ created, device, format, writer, records[], known_hosts, secrets[],
shortcut_preferences }`. Each record is
`{ kind, id, stamp, deleted?, payload: { o?, d } }` and `d` is the saved object:

| kind | id | fields used here |
| --- | --- | --- |
| `host` | `host_<hex>` (catalog id) | `label, group, tags, notes, address, user, port, protocol, credential`, the RDP/VNC transport flags |
| `group` | the folder path (`Work/Prod`) | `name` (same path) |
| `credential` | `cred_<hex>` | `name, user` |

`protocol` is empty for SSH; `telnet`, `serial`, `vnc`, `rdp`, `wsl` otherwise.
`secrets[]` are `{ name, value, stamp, deleted }` with the value in the clear.

### Mapping

| Motty | plugin |
| --- | --- |
| `label` | `name` (falls back to `address`) |
| `address`, `port` | `host`, `port` (`0` → `null`, the row's default port, so a merge can match) |
| `user` | `username`; an RDP `CORP\alice` is split into `username: "alice"` + `payload.domain: "CORP"`; an empty user falls back to the credential's user |
| `group` path | nested groups: every prefix of `a/b/c` is a group, `parentId` from the prefix above |
| `tags`, `notes` | `tags`, `note` (new columns, see below) |
| `protocol` | `ssh` / `rdp` / `vnc`; anything else skipped and counted |
| RDP `clipboard, microphone, all_monitors, no_audio` | `clipboard, microphone, multimon, sound: "2"` (`sound: "0"` when audio is on) |
| RDP `color_depth`, `desktop_width/height` | `bpp`, `width`, `height` (only values the FreeRDP field enum accepts) |
| RDP `standard_security` / `tls_only` | `sec: "rdp"` / `sec: "tls"` |
| VNC `clipboard`, `color_depth`, `desktop_encoding` | `acceptClipboard`+`sendClipboard`, `colorDepth`, `encoding` (matched against the viewer enum) |
| password | see below |

Passwords are looked up most-specific first:
`credential:<id>` → `host:<catalog id>:password` →
`host:<catalog id>:vnc-system-password:<user>` →
`password:<account>@<address>:<port>` (accounts `user`, `rdp:user`, `vnc:user`,
`vnc`; ports the row's and the protocol default). The first non-empty value
becomes the bundle's `secrets.password` and `importBundle()` writes it into this
machine's vault under the new connection id.

### Not imported (documented, by the customer's decision for jump hosts)

Jump/tunnel hops (`via_ssh`, Motty's routes/proxies), private keys and
fingerprints, OTP secrets and key passphrases, snippets, notes pages, forwards,
sessions, `known_hosts`, `shortcut_preferences`, colours/icons/system hints,
`login_command`, idle keepalive, X11/agent forwarding, Motty's `console`/CredSSP
tweaks and `effects`. Tombstones (`deleted: true`) are dropped; hosts whose
protocol is telnet/serial/WSL or that have no address are skipped. The report's
`skipped` counts tombstones + unsupported/invalid hosts.

### Schema and bundle changes

- `Connection` gained `tags: string[]` and `note: string` (`shared/connections.ts`),
  stored as `connections.tags` (JSON array) and `connections.note` (text) with
  the same `ALTER TABLE … ADD COLUMN` migration style as `groups.color`. The
  export bundle carries both as optional fields; `importBundle()` keeps the
  row's existing values when an older file omits them.
- `POST /api/connections` and `PATCH /api/connections/:id` accept `tags` /
  `note`; a duplicate inherits them from its source.
- Console: a Tags column (plain text, not `innerHTML`) plus Tags/Note form
  fields, the note as the row tooltip.

### Contract

```text
POST /api/import/motty  { file, password?, passphrase?, mode?: "merge"|"replace" }
  → 200 { ok, mode, groups: {created, reused}, connections: {created, updated},
          passwords, skipped, source: {hosts, groups} }
```

400 with a readable message for: not JSON, not a Motty backup, a newer format
version, a missing/wrong password, a tampered file. `importBundle()` still
refuses secrets while the storage is closed, so the route answers the same
panel-pointing 400 as `/api/import`. Merge is the only mode the console offers.

### Verification

`server/import-motty.ts` is covered by `tests/import-motty.test.ts`, which seals
a backup exactly as Motty does (real Argon2id through `node:crypto.argon2`,
AES-256-GCM with the header as AAD, ciphertext||tag) and checks: round-trip
decryption, wrong password / foreign file / newer version / empty password, the
ssh/RDP/VNC mapping, nested groups, tags and notes de-duplication, the three
password sources, skipped telnet + tombstone records, default ports, merge
idempotency and store contents. The real `.mottybak` sample and the console
button are exercised in the separate UI debugging pass the customer announced.

## Paseo 0.19.0 — compatibility pass (2026-12-03, plugin 1.3.2)

Maintenance patch (1.3.1 → 1.3.2, third digit +1): the development pin and documentation.
Release checked: [0.19.0](https://github.com/getpaseo/paseo/releases/tag/v0.19.0).
**No source file changed.**

### Method

The bottom-up half was the usual one: `@getpaseo/plugin` `0.18.1` and `0.19.0` unpacked
from npm, `diff -rq` over `dist/`, `diff -u` per changed declaration, both `@deprecated`
sets extracted and compared, the plugin's sources grepped for every deprecated spelling,
then both TypeScript projects and the whole suite run against the 0.19.0 declarations.

The top-down half walked the feature set back to the code and then to the *host
behaviour* the release changed, because 0.19.0 changes three things that a symbol diff
cannot see: loopback origin matching (#11686), service URLs (#11490) and client access to
the daemon's state directory (#11452). Each of them is checked against the URL or path
this plugin actually produces, not against an assumption.

| Surface | Registration / entry | 0.19.0 status |
| ------- | -------------------- | ------------- |
| Explorer panel (connection list, launch actions) | `addWorkspacePanel` (`locations: ["explorer"]`) | unchanged |
| Workspace tab (settings) | `addWorkspacePanel` (`locations: ["workspace"]`) | unchanged |
| Agent panel | `addAgentPanel` | unchanged |
| Console sidebar row | `addSidebarHeaderItem` | unchanged |
| Sidebar view | `addSidebarView` | unchanged |
| Workspace row badge | `addWorkspaceRowBadgeItem` | unchanged |
| Composer "connect to host" | `addComposerItem` | unchanged |
| New-workspace host field | `addNewWorkspaceItem` | unchanged |
| Console screen + three Command Center items | `addScreen`, `addCommandCenterItem` ×3 | unchanged |
| `/remote console \| new \| lock` | `addSlashCommand` | unchanged |
| SSH launch | `paseo.terminals.create` (+ `capture`, `kill`) | unchanged; another plugin's `terminal.create.before` may still wrap it |
| Console HTTP API | loopback server, `HttpOnly` session cookie | **re-checked**, see below |
| Eleven RPCs, activity subscription | `server.handle` ×11, `defineSubscription` | unchanged |

### The three 0.19.0 behaviour changes, checked

| Change | What the plugin does | Verdict |
| ------ | -------------------- | ------- |
| **Loopback origin matching restricted to `localhost`, `127.0.0.1` and `::1`** (#11686) | `DEFAULT_CONSOLE_HOST = "127.0.0.1"`; every URL it builds is `http://127.0.0.1:<port>`; `ssh-config` / `probe` / `vault` read local files, not daemon origins | compatible |
| **Services open at `localhost:<port>`; `*.localhost` service URLs removed** (#11490) | no `*.localhost` anywhere; console URLs are explicit `host:port`, and ssh/rdp/vnc targets are user hosts | compatible |
| **Client file access to the daemon's state under `$PASEO_HOME` blocked; a changed daemon key is warned about** (#11452) | the plugin reads `$PASEO_HOME/config.json`, `$PASEO_HOME/agents/**` and its own `$PASEO_HOME/plugins/remote-control` store **server-side**, inside the daemon subprocess — not from a client | compatible; the restriction is aimed at client code, and nothing here runs in the client |

### SDK diff `@getpaseo/plugin` `0.18.1 → 0.19.0`

| Addition | What it gives a plugin | Relevant here |
| ------- | ---------------------- | ------------- |
| `PluginWorkspaceLayout`, `useWorkspaceLayout`, `client.workspaceLayout`, `workspaceLayout` in command contexts | Arrange panes and tabs; place a tab beside, in a split or in the Explorer | yes — see recommendation 3 |
| `ProviderIcon` (`client/ui`) | Provider icons | no — the plugin lists connections, not agent providers |
| `registerTunnelProvider` (`server`) + `TunnelProviderRegistration`, status and event types | Share a workspace service at a public URL through a tunnel | yes — see recommendation 1 |
| `readonly untrusted` on `PluginHookWorkspace` / `PluginHookWorktree` | Distinguish a fork-PR workspace | no — the plugin registers no lifecycle hook and its launches are user-initiated |
| usage `retryAt`, `refresh` | Usage-source authors only | n/a |
| ACP additions (`interruptGraceMs`, `includeToolCall`, `turnEnd`, `AcpFormElicitation`, `parseProviderInput` / `parseProviderEvent`) | Provider authors only | n/a |

Nothing was removed, and no declaration this plugin compiles against changed shape — the
eleven RPCs, both panels, the agent panel, the sidebar view, the badge, the composer item,
the New-workspace item, `addScreen`, the three Command Center items, `/remote`, the
`HttpOnly` cookie exchange and the binary export payload all kept their signatures.

### Deprecated set

0.19.0 adds exactly **three** `@deprecated` marks to 0.18.1's eighteen — `openPanel` on
`PluginClientContext`, `PluginWorkspaceCommandContext` and `PluginAgentCommandContext`,
removal announced for after **2027-05-01** — and removes none.

This plugin references none of the twenty-one: no `openPanel` (console entries open a
*screen*), no `openSurface` / `addSurface` / `addSidebarItem`, no `SettingsGroup`, no
`useRevealedText`, no `client/react-native`, no `server.on` / `server.before` (the plugin
registers no lifecycle hook at all), no deprecated panel `context` / `agentId`, no
provider report fields. The two `server.on(` matches in `server/http-server.ts` are the
plugin's own `node:http` listeners (`error`, `clientError`).

### Verification

| Check | Result |
| ----- | ------ |
| SDKs in `node_modules` | `@getpaseo/plugin 0.19.0`, with `@getpaseo/client` / `protocol` / `relay` 0.19.0 transitively |
| `npm run typecheck` (plugin project + `console/tsconfig.json`) | **exit 0** |
| `npm test` (`pretest` rebuilds both bundles) | **22 suites / 237 tests pass** |
| Deprecated-API scan | **no hits** |
| Live daemon | **not run** — no daemon was started, so no SSH/RDP/VNC launch, console route or panel render was exercised against 0.19.0. The console's HTTP surface, cookie trade and command builders remain covered by the 22 suites |

### Recommendations for improvement (recorded, not implemented)

1. **Register a tunnel provider for the console.** 0.19.0 adds
   `server.registerTunnelProvider(...)` and, with it, "Share services through tunnels" in
   the Scripts menu. The plugin already runs a real HTTP application on loopback — the one
   thing that endpoint lacks is reachability from another device. A
   `TunnelProviderRegistration` (`status()`, `open(target, context)` reporting
   `connecting` / `ready(url)` / `reconnecting` / `error` / `closed`) would let a user open
   the console from a phone without exposing a port by hand, and would keep the `HttpOnly`
   cookie flow intact because the tunnel only proxies. This is the largest of the
   opportunities the release opens up.
2. **Notify on a finished session.** `server.notifications.send()` (0.18.0) is unadopted.
   An SSH tab whose command exits, or a vault that auto-locks after the inactivity window,
   are exactly the events a user away from the app wants one notification for.
3. **Place an SSH tab beside the connection list.** The launch RPC creates a terminal and
   leaves placement to the host. With the layout handle, `paseo/terminal` can be opened
   deliberately — `workspaceLayout.open({ panelId: "paseo/terminal", params: { terminalId } }, { placement: { type: "beside" } })`
   — so the connection list stays visible while working in the session, and
   `move` / `focus` can bring an already open session forward instead of creating another.
4. **Say which session is which in the tab title.** Related to 3: several SSH tabs to the
   same host are indistinguishable today. The layout state exposes `title` and `modified`
   per tab, which is enough to detect a duplicate before opening a third one.

## Plugin 1.4.2 — tunnel, notifications, terminal placement (2026-12-03)

The recommendations recorded in the 1.3.2 pass, implemented. Version **1.4.2** (second
digit +1: new functionality); `requirements.paseo` and `requirements.app` are
`>=0.19.0`.

### The tunnel provider

Paseo 0.19.0 lets a plugin register a tunnel provider, which is what the app calls when
the user shares a workspace service. The console is this plugin's only real HTTP
application on loopback, so `server/tunnel.ts` registers `cloudflared`: a quick tunnel
(`cloudflared tunnel --no-autoupdate --url http://127.0.0.1:<port>`) needs no account,
no token and no configuration, and prints its public URL on stderr, which
`findTunnelUrl()` scans for. `status()` probes `cloudflared --version` (5 s), and when
the binary is missing it answers `unavailable` with an install URL and a hint at
`REMOTE_CONTROL_TUNNEL_BIN` — the share action then explains itself instead of failing.
Aborting the share sends `SIGTERM`; an exit without a URL is reported as a recoverable
error so the UI can offer a retry.

**The tunnel does not add authentication.** It proxies the console, so the public URL is
exactly as protected as the console's own `HttpOnly` session cookie makes it — which is
why the provider description says so.

### Notifications

Two events are announced through `server.notifications.send()`, both opening the
plugin's screen: the vault becoming locked (fired on the unlocked → locked edge, so
setup and manual lock do not double up) and an RDP/VNC session ending, with its exit
code or signal. The session notification is keyed per session and skipped for exits
older than five minutes (a session that ended while the plugin was down).

### The SSH terminal beside the console

A launch opens the terminal the host created in the focused pane, which replaces the
console the user clicked from. `client/console-panel.tsx` now asks for
`placement: { type: "beside" }` on `paseo/terminal`. The default `reveal` intent also
covers the duplicate case: re-launching a connection focuses the tab that is already
open instead of adding a second one. A host without the layout API, or a terminal the
client does not know, keeps the host's own behaviour — placement is the only thing lost.

## Plugin 1.4.3 — tolerant tunnel registration (2026-12-03)

A patch over 1.4.2, found by installing it: `paseo plugin update` loads the plugin
twice in one host process, and the tunnel-provider id is host-wide, so
`registerTunnelProvider("cloudflared", …)` threw `Tunnel provider "cloudflared" is
already registered` out of `contribute` and the update rolled back to the previous
revision. The call is now wrapped in a try/catch that logs the rejection and leaves the
disposer `null`; the cleanup function calls it optionally. A provider that cannot
register is an optional surface missing, never a plugin that will not start.

> **Corrected in 1.4.4.** The double-load theory above was wrong as the cause: the
try/catch does not help, because the rejection does not come from the plugin process.
See the 1.4.4 section below.

## Plugin 1.4.4 — the tunnel provider id is plugin-scoped (2026-12-05)

Patch (third digit +1: bugfix). `paseo plugin update` still failed with
`Tunnel provider "cloudflared" is already registered`, and the installed revision stayed
at the previous one; 1.4.3's try/catch did not help, so the diagnosis in 1.4.3 was
incomplete.

**Cause.** Tunnel provider ids are host-wide, and Paseo 0.19.1 ships a built-in plugin,
`cloudflared-tunnel` (`/opt/Paseo/resources/builtin-plugins/cloudflared-tunnel`), whose
provider is `id: "cloudflared"` — the same quick-tunnel mechanism this plugin
registered. The built-in provider is published when the daemon starts, before any
external plugin, and the daemon publishes a plugin's providers *outside* the plugin
process (`PluginService.publishTunnelProviders` → `TunnelManager.registerProvider`),
which throws on a duplicate id and, in `startPlugin`, stops the plugin and rethrows.
A `try/catch` inside `contribute` therefore cannot see it: the plugin starts, the daemon
rejects the publication, and the update rolls back. Reproduced with
`paseo plugin update remote-control --yes` on daemon 0.19.1 (JSON result:
`"error": "Tunnel provider \"cloudflared\" is already registered"`).

**Fix.** The provider id is now `remote-control-cloudflared` (`TUNNEL_PROVIDER_ID` in
`server/tunnel.ts`). The label, the description, the `cloudflared` binary and the
`REMOTE_CONTROL_TUNNEL_BIN` override are unchanged; only the registry key moved. A host
that has the built-in provider now lists both: the built-in *Cloudflare Tunnel* and this
plugin's *Cloudflare Quick Tunnel* for the console.

**Not verified:** a successful end-to-end update on this machine (the fix exists in the
working tree only until it is pushed), and opening a real tunnel through either
provider.

## Plugin 1.4.5 — Paseo 0.20.0 pass (2026-12-07)

Patch release: pin `@getpaseo/plugin ^0.20.0` and this note. The 0.19.2 → 0.20.0 declarations are
additive for every symbol the plugin compiles against and add no `@deprecated` mark, so nothing
migrated and no source file changed.

### Two 0.20.0 behaviour changes, checked against the code

1. **`openExternalUrl` now applies the unified link policy.** `javascript:`, `data:` and `file:` are
   blocked, `http(s)` goes to the system browser, and an unusable URL is ignored rather than handed to
   the OS. The four call sites (`client/sidebar-view.tsx`, `console-panel.tsx`, `console-screen.tsx`,
   `console-settings-panel.tsx`) all open `result.url` from the console RPC, which is the plugin's own
   `http://127.0.0.1:<port>` listener — allowed. Nothing is lost; a future "open the generated `.rdp`"
   action could not use this helper, and would need a platform opener in the daemon instead.
2. **`terminateProcessWith` in `server/process.d.ts`.** The host now exports a process-tree
   termination helper with a bounded wait and `SIGKILL` escalation (and Windows handling).
   `ExternalSessionRegistry.signalProcess` signals `-pid` (the detached group) and falls back to the
   pid, which is the right shape on Linux but **sends `SIGTERM` only** — a viewer that ignores it keeps
   its window and the row stays `running`. Recorded as a candidate: adopting the helper would change
   the kill path, which a patch release should not.

### Recorded for a later release

* `minWidth` on the `explorer` panel (the connection list is the narrowest surface here).
* A `params` schema (`connection`) with `identity` and `tab.setTitle` so "open this connection's
  sessions beside the agent" is a keyed tab named after the host instead of the whole console.
* `PluginWorkspacePanelProps.openScreen` for a row action that jumps to the console screen.
* Actions + keybindings for "Open console" and "Lock vault" — the two entries that are used most.

**Verification:** `npm run typecheck` exit 0 (plugin sources and `console/tsconfig.json`), `npm test`
23 files / 242 tests pass — unchanged, as a pin-only release should be. **Not verified live:** no
0.20.0 window and no real RDP/VNC viewer, so the external-window path keeps the evidence recorded
above and in the earlier passes.

## Plugin 1.5.0 — the recorded improvements (2026-12-07)

Minor release on top of the 0.20.0 pass (1.4.5 → 1.5.0, second digit +1: new functionality). The
console's HTTP/SSE protocol, RPC names and the vault are unchanged.

### 1. The Windows kill path, and why not `terminateProcessWith`

The recorded candidate was `terminateProcessWith` from `server/process.d.ts`. It is **declared but
not exported**: `@getpaseo/plugin/server` exports `terminateProcess`, and the `With` variant the
0.20.0 declarations document is internal to the package. Importing `dist/server/process.js` would
bind the plugin to a path the package does not publish, so the exported helper is used instead and
only where it adds something:

| Platform | Path | Why |
| --- | --- | --- |
| POSIX | `process.kill(-pid, SIGTERM)`, falling back to `pid` | the viewer is a detached group leader; the negative pid also reaches the helpers it spawned |
| Windows | `terminateProcess(child, SIGTERM)` → `taskkill /PID <pid> /T /F` | the viewer starts behind a command-script launcher there, and the old negative-pid signal hit only the launcher: the window stayed open and the row stayed `running` |

`terminateProcess` on POSIX is just `child.kill(signal)`, which would *lose* the group kill, so it
is deliberately not used there. The registry now keeps the spawned `ChildProcess` handle
(`RegisterExternalSessionInput.child`), clears it when the window exits, and never serializes it —
the `list()` projection drops both `runDir` and `child`. The `kill()` answer stays synchronous; the
Windows call is fire-and-forget, as it shells out.

### 2. A connection's own tab

The panel declares `params: { connection }`, `identity(params) = connection ?? "all"` and
`minWidth: 360`. A row's **Focus tab** action opens that connection's panel beside the current one
(`useWorkspaceLayout`), the named row gets an accent left border, and `tab.setTitle` names the tab
`Remote · <name>`. The tree is not filtered: the panel is a launcher, and hiding the other machines
would remove the thing it is for.

### 3. Actions, the console screen, and the agent panel

`open-console` (`global`, `Mod+Shift+M`) and `lock-vault` (`global`) mirror the two Command Center
rows, with `run` defined. The panel gained a **Console screen** button that uses
`PluginWorkspacePanelProps.openScreen({ screenId })` — the in-app console for a client that cannot
open a browser tab. `minWidth: 340` on the agent panel. The agent-located panel passes `openScreen`
through its wrapper; it still reads nothing per agent.

**Verification:** `npm run typecheck` exit 0 (plugin and `console/tsconfig.json`), `npm test`
24 files / 247 tests pass (23 / 242 before; the new suite pins the params, identity and title).
**Not verified live:** no 0.20.0 window, no Windows host and no real RDP/VNC viewer, so the tree
kill is covered by the typecheck and the platform branch only — it was not observed ending a window
on Windows, and the per-connection tab was not seen on screen.

## 30. Plugin 1.5.1 — Paseo 0.21.1 pass (2026-12-11)

Patch release: the pin, one test fix and this documentation. No RPC, HTTP route, SSE event, setting
key, vault format or source file changed.

### 30.1 The SDK step 0.20.0 → 0.21.1

Additive only, and no `@deprecated` mark was added. `client.sidebarView`
(`PluginSidebarViewController`: `isActive`, `select`, `selectDefault`, `toggle`, `subscribe`) is the
one addition this plugin is close to, because it owns a sidebar view — recorded as proposal 1.
`addChatFooterItem`, `ProjectIcon`, `PluginTheme.fontSize`, `waiting` on `WorkspaceIndicator`,
`notifications` on `AgentToolContext` and `capabilities` on the session-open request are unused:
this plugin registers no agent tool and no lifecycle hook.

### 30.2 Notifications keep working

The result type gained `{ status: "suppressed", reason: "focused" }`, and keys are now compared per
agent when `open` targets an agent and across the plugin otherwise. `notify()` is fire-and-forget
(`Promise.resolve(...).catch(() => undefined)`), so a `suppressed` answer changes nothing here, and
both keys this plugin uses (`remote-control.vault-locked`, `remote-control.session-exit.<id>`) open
the plugin screen, which keeps them in the plugin-wide scope as before.

### 30.3 The flaky test

`tests/vault.test.ts` proved the auto-lock with `autoLockMs: 50` and then ran `setup`, `unlock` and
`set` inside that window. Each of those shells out to gpg, which measures about 4 s per call on this
machine in the same suite, so the timer fires mid-test and `set` throws `VaultLockedError`. The
first full-suite run of this pass failed exactly there and passed when the file ran alone.
The window is now 2000 ms — comfortably above one gpg call and far below the 30 s suite timeout —
and the test asserts `unlocked` right after the last operation and `locked` after the window, so it
still proves the idle timer rather than weakening the assertion.

### 30.4 Verification and open items

`npm run typecheck` exit 0 for the plugin and `console/` against SDK 0.21.1; `npm test` 24 files /
247 tests. Not verified live: no 0.21.1 window, no real RDP/VNC viewer, no SSH host.

Proposals (1) and (3) were accepted and implemented in 1.6.0 — §31. Proposal (2) does not apply
to this plugin: it has no host-fonts module and renders fixed sizes.

## 31. Plugin 1.6.0 — the accepted 0.21.1 proposals (2026-12-11)

Minor release (1.5.1 → 1.6.0): one new console action; the other item is an internal fix.

### 31.1 Return to the default sidebar (`client.sidebarView`)

The console screen now carries a **Show the default sidebar** button. `index.client.tsx` binds it
to `client.sidebarView.selectDefault()`, so a device that switched the sidebar to the Remote
Control view can go back to the stock tree from the console itself instead of walking to
Settings → Sidebar. The binding is guarded: a host older than 0.21.1 has no controller and the
button does nothing. `requirements.paseo` rises to `>=0.21.1` for the API.

### 31.2 `notifiedExits` is bounded

The exit-notification set kept one id per finished RDP/VNC window for the life of the daemon. Each
`onChange` now drops the ids that left the registry before it looks for new exits — the registry
is the only source of live windows, so a dropped id can never come back.

### 31.3 Verification

`npm run typecheck` exit 0 (plugin and `console/`); `npm test` — **24 files / 247 tests**. Not
verified live: no 0.21.1 window, no real RDP/VNC viewer, so the button was reviewed against the
controller type, not pressed in a running sidebar.

## 32. Plugin 1.6.1 — activity stream and console escaping (2026-12-13)

**The activity stream.** Paseo 0.21 closes a subscription whose `async` handler resolves to
`undefined`, and a returned `PluginCleanup` function runs on abort. `activityStream` awaited its
first `context.push`, so on 0.21 the panel, screen and workspace badge would stop receiving live
updates after the first snapshot. The handler is synchronous now: the first snapshot is pushed
without awaiting (with a `.catch` that logs), the abort listener stays for older hosts, and the
stop function is returned for 0.21 and later.

**The console.** `sessionRow` and `connectionRow` in `console/src/main.ts` built table rows with
`innerHTML` templates and interpolated `name`, `host`, `username`, `target`, `protocol`, `id` and
the state labels without escaping. Connection records can arrive through an imported JSON file, so
a crafted name would run markup in the console origin — stored XSS in the page that holds the
`rc_session` cookie and therefore the console API. A local `escapeHtml` helper now escapes every
interpolated field in both rows; the static table headers stay literal markup.

The SDK `0.21.1 → 0.21.2` diff is `package.json` only; its exact zod peer moved to 4.6.7, so the dev
pin follows.

## 33. Plugin 1.6.2 — console security headers (2026-12-13)

Every console response now carries `CONSOLE_SECURITY_HEADERS` from `server/http-server.ts`,
set once at the top of `handleRequest` so pages, redirects, static files and API replies all
inherit them:

| Header | Value |
| ------ | ----- |
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'` |
| `X-Content-Type-Options` | `nosniff` |
| `Referrer-Policy` | `no-referrer` |

`style-src` needs `'unsafe-inline'` because `console/index.html` keeps its styles in one
inline `<style>` block; the script is a separate `./main.js` module, so `script-src 'self'`
is enough. The policy is the second layer under the 1.6.1 `escapeHtml` fix: even a missed
interpolation cannot execute inline script.

`GET /health` keeps its public place (a launcher waits for the port) but drops the `version`
field, so an unauthenticated caller learns nothing about the build.
