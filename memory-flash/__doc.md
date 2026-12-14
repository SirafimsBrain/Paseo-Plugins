# Memory Flash — technical documentation

This file documents the internal design, verified compatibility, and the roadmap of the `memory-flash` plugin. User-facing description: [README.md](./README.md).

## 1. Purpose and scope

Memory Flash adds the missing durable shared-memory layer to Paseo: one tagged, full-text-searchable SQLite database that every coding agent connected to Paseo (Cline, OpenCode, Kilo, Qwen Code, Codex, …) reads and writes through an MCP server, plus a management surface, a skill for the agents, and a remote-host registry inside Paseo.

The design is modeled on the multi-agent memory pattern of [doobidoo/mcp-memory-service](https://github.com/doobidoo/mcp-memory-service) and [Beledarian/mcp-local-memory](https://github.com/Beledarian/mcp-local-memory) (tagged rows, hybrid search, agent attribution), re-implemented from scratch as a Paseo plugin with zero runtime npm dependencies (Node built-ins only).

## 2. Architecture

```
memory-flash/
├── index.server.ts            # plugin server: settings, agent.create MCP injection,
│                              # all RPC handlers, delegation prompt composition
├── index.client.tsx           # surface, sidebar item, ⌘K items, settings screen
├── shared/
│   ├── memories.ts            # zod schemas, RPC contracts (defineRpc), types
│   ├── settings.ts            # host-scoped settings definition (defineSettings)
│   └── host-fonts.ts          # host Appearance settings parsing (client-safe)
├── server/
│   ├── store.ts               # SQLite store: schema/migrations, FTS5, tags,
│   │                          # revision history, stats, purge/reset
│   ├── knowledge-transfer.ts  # export/backup/import: VACUUM INTO snapshot and
│   │                          # raw-file-copy images, .mfkb/.mfb container,
│   │                          # zstd/gzip/brotli streaming, merge/replace/restore
│   ├── mcp-server.ts          # standalone stdio MCP server (JSON-RPC 2.0)
│   ├── mcp-tools.ts           # tool definitions + transport-independent dispatch
│   ├── mcp-launch.ts          # node + dist/mcp-server.js resolution (shared by
│   │                          # agent injection and direct registration)
│   ├── mcp-probe.ts           # live spawn check: MCP initialize handshake probe
│   ├── settings-file.ts       # settings.json reader for the spawned server process
│   ├── skill.ts               # SKILL.md content + multi-target installer
│   ├── agent-mcp-json.ts      # shared mcpServers JSON file handling (Cline, Cursor)
│   ├── cline-mcp.ts           # register/unregister in Cline's own MCP settings
│   ├── cursor-mcp.ts          # register/unregister in Cursor's ~/.cursor/mcp.json
│   ├── codex-mcp.ts           # register/unregister in Codex's ~/.codex/config.toml (TOML)
│   ├── pi-mcp.ts              # register/unregister in Pi's $PI_CODING_AGENT_DIR/mcp.json
│   ├── daemon-gate.ts         # "is Paseo running?" gate + heartbeat for the stdio server
│   ├── mcp-unavailable.ts     # protocol answers of a server whose gate is closed
│   ├── opencode-service.ts    # shared OpenCode v2 service detection (0.15.0 #7435)
│   └── remote-hosts.ts        # hosts.json registry, paseo-ssh probe, stubs
├── client/
│   ├── memory-surface.tsx     # Memories / History & tasks / Remote hosts tabs
│   ├── settings-screen.tsx    # Settings → Plugins screen with skill install buttons
│   ├── use-host-typography.ts # theme.fontSize → the plugin's font scale (copied from command-center)
│   └── mono-text.ts           # data-pmono marker for code text (0.19.2)
├── scripts/
│   ├── bundle-mcp-server.mjs  # esbuild → dist/mcp-server.js (standalone stdio server)
│   ├── e2e-entry-resolution.mjs  # entry-path e2e across a simulated plugin update
│   └── entry-probe.ts         # bundled by the e2e above to read the real launch config
├── skill/                     # (reserved for extra skill assets; SKILL.md is generated)
└── tests/                     # vitest: 27 suites, 308 tests (incl. real-process stdio e2e)
```

### Data flow

1. **Agent → memory.** An agent process spawns `dist/mcp-server.js` as a stdio MCP server (either injected by the plugin into Paseo-created agents, or configured manually in the agent's own MCP settings). Every tool call validates through the same zod schemas and writes to `$PASEO_HOME/plugins/memory-flash/memory.db` (WAL) — SQLite file locking serializes concurrent writers from all agent processes.
2. **UI → memory.** The Paseo surface calls plugin RPCs; the plugin server holds its own `MemoryStore` handle to the same database file.
3. **UI → agent (delegation).** The surface composes a maintenance instruction, the server verifies the agent is open via `paseo.agents.list()` and sends the prompt through `paseo.agents.ref(id).send(...)`; the agent performs the edits through its MCP tools.

### Why the MCP server is a bundled separate process (not in-plugin)

Requirement 1 says the plugin runs with the Paseo server process — the plugin does. But the *MCP server* must be spawnable **by agent processes** (Cline/OpenCode/Kilo launch their own MCP subprocesses; the plugin process cannot host their stdio channels). The plugin therefore:

- registers itself with Paseo (settings, surface, hooks) in the plugin process;
- injects a stdio config pointing at `dist/mcp-server.js` into every agent it sees created;
- the injected server opens the same SQLite file the plugin process holds open.

One bundle, two consumers: the plugin process imports the store directly; agent processes run the bundle. This mirrors how mcp-memory-service is consumed (one server, many agent clients) while keeping the Paseo integration native.

### MCP protocol coverage

The stdio server implements the MCP tool surface of the 2024-11-05 baseline — `initialize` (protocol version, `tools` capability, `serverInfo`), `notifications/initialized`, `ping`, `tools/list`, `tools/call` (text content, `isError` flag), and `-32700/-32601` error responses — and **negotiates the protocol revision** on `initialize`: a client that asks for 2024-11-05, 2025-03-26 or 2025-06-18 gets that revision echoed back, anything else (including a request with no `params`) gets the latest supported one, 2025-06-18. This matters because the HTTP endpoint has always spoken the Streamable HTTP transport, which 2024-11-05 does not define; announcing 2024-11-05 over it told modern clients the older HTTP+SSE transport was in use. Newline-delimited JSON; stdout carries protocol messages only (logs go to stderr). Verified against a real spawn in the e2e test and manually against Paseo's own agent-MCP conventions (`/mcp/agents` route observed on the local daemon).

## 3. Storage design

### Schema (`memory.db`)

| Table | Purpose |
| --- | --- |
| `memories` | current rows: `kind`, `title`, `content`, `project`, `agent_id`, timestamps, `revision` counter |
| `memories_fts` | FTS5 external-content index over `title + content`, `tokenize='porter unicode61'`, kept in sync by AFTER INSERT/UPDATE/DELETE triggers (also correct for direct `UPDATE`s issued by future tooling) |
| `memory_tags` | normalized tags (lowercase, trimmed, deduped), PK `(memory_id, tag)`, indexed by tag |
| `memory_history` | per-revision audit trail: full row snapshot, `changed_by`, `change_kind` (`create`/`update`/`delete` tombstones) |
| `meta` | schema version marker |

- WAL journal mode + `synchronous = NORMAL`: concurrent readers (surface, many agent processes) never block on a writer.
- The schema version lives in `meta.schema_version` (currently `2`). Version 2 (0.3.2) backfills the project name into `memory_tags` for pre-existing rows (`INSERT OR IGNORE … SELECT id, substr(lower(trim(project)),1,64)`), so both access paths — the `project` column filter and the tag index — find the same memories. `create()`/`update()` derive the project tag through `effectiveTags()` from the start.
- Deletes keep a tombstone revision before removing the row; restores of deleted rows re-create the memory.
- Per-memory history is capped (default 50, setting range 10–200) trimming oldest revisions.
- `purge` refuses to run without at least one filter (tag/project/kind); a full wipe goes through the explicit `reset()` path only.

### Concurrency: parallel agent writers (fixed in 0.3.2)

WAL allows many readers but still only one writer at a time, and every agent process shares the file. Before 0.3.2 the database was opened with a zero busy timeout, so ordinary write contention between parallel agent workers surfaced as `database is locked` and the write was lost — measured: 10 concurrent writer processes, 8/10 succeeded (2 failed), and a 4-writer × 200-write soak lost ~32 % of all writes. The store now:

- opens the database with a 5 s busy timeout (both the `DatabaseSync` `timeout` option and `PRAGMA busy_timeout`), which waits out ordinary contention;
- runs every write operation (`create`/`update`/`delete`/`reset`) inside `withWriteRetry()`: a transient `database is locked` error is retried up to 3 attempts with exponential backoff (25 ms → 50 ms) before it surfaces to the caller as a readable MCP error (`isError` response / `{ok:false,error}` RPC).

Re-measured after the fix: 10/10 concurrent writer processes succeed, 10/10 rows land; the soak loses zero writes.

### Search semantics (rewritten in 0.3.2)

`search()` splits the raw query with `parseQuery()` and composes three layers (text AND filters):

1. **`key=value` pairs** — `project=`, `kind=`/`kinds=`, `tag=`/`tags=`, `agent=`/`agentid=`/`agent_id=` become structured filters and are removed from the text; values may be quoted. Unknown pairs (e.g. `severity=high`) contribute *both sides* as search terms instead of gluing into one token (the old code produced `severityhigh`, which could never match).
2. **Free text → `ftsQuery()`** — quoted phrases are kept verbatim; single terms are OR-joined (bm25 ranks the best matches first) after dropping ~120 English stop words and tokens shorter than two characters. Before 0.3.2 every token was AND-ed including function words, so a natural-language query like "the bug where login fails" matched nothing; it now returns the relevant memory. When nothing indexable remains (stop words/punctuation only), the search falls back to a `LIKE` scan of title and content.
3. **No free text** (empty query or pure `key=value` filters) — a plain structured listing ordered by `updated_at DESC`.

Structured filters from the query compose with the explicit `options` filters (deduplicated, `options` winning for `project`/`agentId`).

### Rank fusion over several FTS5 views (0.7.0)

**The problem it addresses.** Measured on a 5000-row corpus of homogeneous
memories (same template, one distinguishing fact per record) with 20 paraphrased
queries: `hit@10` was 14/20, and for every miss the correct record sat at rank
501, 1001, 1501 or 2001 — absent from the candidate pool, not low in it. An
OR-joined query matched 3200 of 5000 records, so bm25 was ordering thousands of
near-identical documents. A cross-encoder reranker was then measured at **exactly
zero** improvement, because reordering a pool cannot conjure a document recall
never retrieved. See [ROADMAP.md](./ROADMAP.md).

**What changed.** For a text query, `search()` now:

1. ranks a pool of `max(limit, CANDIDATE_POOL=50)` rows per view — wider than the
   requested `limit`, so ordering has room to work with;
2. builds the views with `ftsViews()` — full-text OR (primary), title-only,
   content-only, quoted-phrase, short-document (`ORDER BY length(content)`), and
   a strict AND view for multi-term queries;
3. fuses them with Reciprocal Rank Fusion (`server/rrf.ts`, `k = 60`);
4. cuts to `limit`.

Structured filters are applied inside **every** view, so filtering is unchanged.

**Why ranks and not scores.** bm25 values are only comparable within one MATCH
expression; two different expressions over the same table produce scores on
unrelated scales, so a weighted sum of raw scores is meaningless. RRF consumes
ranks only. The `score` field of `SearchResult` still carries the best (lowest)
bm25 seen for the row, keeping its original meaning for callers.

**Why the weights.** With equal weights the narrow views (title-only, short-document)
voted as peers and dragged strong matches below the cut — measured as a real
regression (case 2 in `scripts/measure-search.mjs`: 15/20 → 14/20). The full-text
view therefore carries weight 3, the AND view 2, the rest 1: narrow views are
tie-breakers, not peers. After the fix the same case measures 15/20 = baseline,
with no regression. The acceptance script fails the build if the fused ranking
ever scores below the previous single-query bm25.

**Views are not a fix for a vocabulary gap.** If the query shares no words with
the record, no view can retrieve it. That failure mode is handled by the write
protocol (skill §2 "Write so the next agent can find it") and reported by the
diagnostics below.

### Search diagnostics (0.7.0)

`server/diagnose.ts` runs a control set through the real search and reports, per
query, the 1-based rank of the first expected id (or `null`) plus the aggregate
recall@1/@5/@10/@50. Its purpose is to separate two failures that look identical
to a user:

| Failure | Meaning | Correct fix |
| --- | --- | --- |
| `not-retrieved` | the answer never entered the candidate pool | widen retrieval, or fix how the memory was written |
| `ranked-too-low` | retrieved but below the cutoff | re-rank |

Plus `retrievalFailures`, `rankingFailures`, `poolCeiling` (the deepest rank at
which an answer was still found) and a `misses` work list sorted worst-first.
Read-only — it calls `search()` and writes nothing; a test asserts the row count
is unchanged.

**Probe depth (0.16.1).** Each query is probed to rank 100 (the store's maximum
`limit`), while recall is still reported at 1/5/10/50. Before this, the probe
requested exactly `max(cutoffs)` rows, so a retrieved answer was by definition
inside the largest cutoff: `rankingFailures` was always `0` and `ranked-too-low`
could never occur — the tool could not report the distinction it exists for. A
rank of 51–100 now means "retrieved but ranked too low"; `null` still means
"never retrieved".

**`ragReadiness` (0.16.1).** Every diagnosis also returns the ROADMAP trigger for
dense retrieval evaluated against the report and the database size:
`go`/`not-yet`/`measure-more`, one headline, the failed conditions and the four
checks (≥40 control queries, ≥1000 records, recall@10 < 85%, retrieval-only
misses). `server/rag-gate.ts` is pure; see §24.2. The RPC schema is in
`shared/memories.ts` (`ragReadinessSchema`).

Exposed twice, both read-only:

- MCP tool **`memory_diagnose`** (`queries: [{ query, expectedIds }]`), added to
  `READ_ONLY_TOOLS` in `server/http-server.ts` so a `read`-scoped API key can use
  it;
- RPC **`memory-flash.search-diagnose`**.

**Standing rule:** a change to search ships with a `memory_diagnose` run before
and after. `scripts/measure-search.mjs` does this automatically on a synthetic
corpus (`node scripts/measure-search.mjs`, override size with `ROWS=`) and exits
non-zero on regression.

`decision`, `procedure`, `handoff`, `bugfix`, `pattern`, `pitfall`, `reference`, `note` — the handoff-oriented vocabulary from the requirements, mapped 1:1 to the skill guidance ("one fact — one memory").

## 4. Paseo integration points (SDK 0.10.x)

- **`server.before("agent.create")`** — injects `config.mcpServers["memory-flash"] = { type: "stdio", command, args: [<dist/mcp-server.js>], alwaysLoad: true }` when the `injectIntoAgents` setting is on. The hook is `async` (the SDK awaits before-hooks) — it reads settings first and returns the mutated request, so the injection is guaranteed to be applied before the agent is created; a settings-read failure leaves agent creation untouched. A diagnostic line (`[memory-flash] MCP injected: <command> <args…>`) is printed to `paseo plugin logs memory-flash` on every injection. Both resolutions live in `server/mcp-launch.ts` and are shared with the Cline registration below, so every integration path launches the identical command.
- **Command resolution (`resolveNodeCommand`)** — the MCP server is spawned by the *agent* process, not the plugin host, and the plugin host binary is an Electron binary running with `ELECTRON_RUN_AS_NODE=1`, which agents do not inherit. The plugin therefore resolves a real Node.js binary: `process.execPath` when it already is `node`, then a sibling `node` binary, then a PATH scan (result is an absolute path so the agent's own PATH never matters), with plain `node` as the last resort. Verified on this machine: the injected command resolves to `~/.nvm/versions/node/v24.20.0/bin/node`.
- **Entry resolution (`resolveMcpEntry`) and the published entry (0.7.1)** — two separate problems live here, both of which surface as the same `Connection closed`.

  1. *Where the bundle is.* The plugin host bundles this module somewhere internal, so `__dirname` does not point at the plugin source directory (it can resolve to `$PASEO_HOME/plugins/memory-flash/`, the settings/data directory, which produced a `Connection closed` MCP error until fixed). The authoritative location of a directory plugin is `plugins.<id>.path` in `$PASEO_HOME/config.json`; `__dirname`/`import.meta.url` are fallbacks, first existing `mcp-server.js` wins.
  2. *Which path is handed to the agent (fixed in 0.7.1).* The install directory carries a per-revision uuid — `plugins/<id>/<uuid>/checkout/<plugin>` — and the daemon **deletes** the old one on every `paseo plugin update`. The entry path is baked into an agent's config at `agent.create` and re-spawned on every later turn, so the first update after an agent was created leaves it pointing at a deleted file: node exits with `MODULE_NOT_FOUND` before the handshake and the provider reports `Failed to add OpenCode MCP server 'memory-flash': MCP error -32000: Connection closed` on **every** turn, with nothing wrong in the agent or in the server. Measured on this machine: agent `180074aa…` (created `2026-10-04T13:42:18Z`) held revision `6c0d0b0b…`, which the 21:39 update replaced with `3ede828f…`; `bunny-search` in the same session kept working purely because its revision directory still existed — the same config, the same spawn path, one surviving uuid.
     `resolveMcpEntry()` therefore no longer returns the revision path. It resolves the bundle inside the current install and **publishes** it at `$PASEO_HOME/plugins/memory-flash/mcp-server.js`, a revision-independent path in the plugin's data directory (alongside `memory.db`), and returns that. The data directory is the right home: it survives updates and is removed only when the plugin itself is removed, and the bundle is a single self-contained file that needs no `node_modules` beside it. The swap goes through `symlink` into a temporary name plus `rename`, so a server spawned mid-update reads either the old or the new target and never a missing file; a plain copy is the fallback where symlinks are unavailable. Republishing is idempotent (`realpath` comparison) and happens on every resolution, which includes plugin load — the entry must be current before the first turn of the day, not only when an agent is created.
     **Every integration path benefits at once**: `mcpServerCommand()` is the single source for `agent.create` injection *and* the Cline/Cursor/Codex/Kimi settings-file registrations, so all of them now write the stable path.
  3. *Known limitation.* A path already stored in an existing agent's config is not rewritten by the host — the daemon keeps that config in memory and re-registers it verbatim on each turn. Agents created **before** this fix keep the dead revision path and must be recreated (or their record repaired) once; agents created after any update are immune.
- **`paseo-plugin.json` `build`** — optional build steps run by the daemon before the plugin loads. The schema is strict `string[][]` (each step is an argv array, `command[0]` + arguments), *not* an array of shell strings: `"build": [["npm", "run", "bundle"]]`. A flat `"build": ["npm run bundle"]` fails manifest validation (`expected array, received string` at `build[0]`) and the plugin shows as `failed`. The build step regenerates `dist/mcp-server.js` on every plugin load, so MCP-server source edits reach agents without a manual rebundle. Note: `paseo plugin reload <id>` currently errors with this same validation on the daemon side; `paseo plugin disable <id> && paseo plugin enable <id>` works as a reload.
- **`paseo-plugin.json` `mcp.entry`** — optional relative path (from the plugin root) of the bundled stdio MCP server, used by the daemon to locate the entry for agent injection. Defaults to `dist/mcp-server.js`. When present, the daemon resolves it against the install directory and publishes it at `$PASEO_HOME/plugins/memory-flash/mcp-server.js` (revision-independent) so already-created agents keep working across updates. Without it the plugin falls back to `resolveMcpEntry()` in `server/mcp-launch.ts`, which reads `plugins.<id>.path` from `$PASEO_HOME/config.json` first, then `__dirname`/`import.meta.url`. **Known failure (fixed in 0.7.2):** when the config path points at a revision directory whose `dist/mcp-server.js` is stale or missing, the published symlink is broken and agents report `Connection closed` on every turn. The daemon now rebuilds on load when `build` is set, and the entry is republished from the current install.
- **`server.registerSettings`** — host-scoped settings (`injectIntoAgents`, `mcpServerName`, `defaultAgentId`, `historyPerMemory`), edited in Settings → Plugins → Memory Flash. The spawned MCP server cannot receive settings through the SDK and reads the host-written `settings.json` instead (`server/settings-file.ts` accepts both the host layout `{revision, values}` and a flat object; clamps out-of-range values).
- **`client.addSurface` / `addSidebarItem` / `addCommandCenterItem` / `addSettingsScreen`** — the management UI.
- **`paseo.agents.list()` / `agents.ref(id).send()`** — live agent picker for delegation and safe delivery (refuses archived/closed agents; readable error otherwise).
- **Host typography** — the surface and settings screen scale fonts by the host Appearance settings (`shared/host-fonts.ts`, same module as command-center); theme colors come from `PluginSurfaceProps.theme`, nothing hardcoded. The host applies the interface font itself and the theme carries no font family, so the plugin sets none; code text (a memory body, its snippet, a revealed URL, a key id) is marked with the host's `data-pmono` flag from `client/mono-text.ts` instead.

## 5. Skill (requirement 6)

`SKILL.md` follows the standard skills format (YAML frontmatter `name`/`description`, markdown body) observed on this machine across `~/.agents/skills`, `~/.claude/skills`, `~/.codex/skills`, `~/.config/opencode/skills`, `~/.qwen/skills`, `~/.cline/skills`, `~/.kilo/skills`, `$KIMI_CODE_HOME/skills` (`~/.kimi-code/skills` by default) and `$PI_CODING_AGENT_DIR/skills` (`~/.pi/agent/skills` by default) — the same layout Paseo itself uses for its bundled skills. Nine targets since 0.15.1; the Pi and Kimi locations follow their own environment variables, resolved per call.

The body is written as a **protocol** rather than a description. Memory only pays off when every agent reads before it works and writes while it works; advice phrased as advice gets skipped, so the rules are numbered, mandatory and checkable.

| Section | Rule |
| ------- | ---- |
| Non-negotiable baseline (0.8.4) | The four checkable steps — search before the first edit, save every bugfix the moment it is fixed, save decisions/corrections when they happen, leave a handoff before stopping — declared part of a *finished* task, with the anti-shortcut rules (one empty query is not a search; a failed tool call does not cancel the handoff; a skipped step must be named in the final answer). Reinforced in 0.8.4 in the frontmatter `description` and in the `memory_save`/`memory_search`/`memory_handoff` tool descriptions (§18.4). |
| 1. Read before you work | Never start a non-trivial task with a single search — 2–4 queries with deliberately different vocabulary (user's words, symbol names, literal error text, plain concept) and varied filters. Search before a bugfix, before an unfamiliar area, before touching a file not opened this session, before choosing an approach. |
| 1. Do not trust a snippet | A hit that looks relevant must be opened with `memory_get` first; the caveat is usually in the truncated part. |
| 1. Widen before concluding | An empty result is a statement about the query, not the base: re-search with synonyms, drop the `kind`/`tag` filters (they hide rows silently), `memory_list_by_tag` by project, then `memory_stats` to learn the base's real project names, kinds and top tags. If the area really is undocumented, say so in the handoff. |
| 2. Write while you work | Mandatory: every bugfix (symptom/root cause/fix/verification); positive results as `pattern`; user corrections and stated conventions as `decision`; and `memory_update` for memories describing changed behaviour. |
| 2. Search before you save | One fact — one memory. A related row is updated, never duplicated: two rows that disagree are worse than none. |
| 2. Kinds and tags | The kind table (decision/procedure/handoff/bugfix/pattern/pitfall/reference/note) and the mandatory tagging rule — project name plus at least one lowercase topic tag. |
| 2. Write so the next agent can find it (0.7.0) | The symptom is written the way a human reports it (not only the way the code reads), the literal error string is pasted in, the file/symbol/command is named, and plain-language synonyms go into tags. Not a style rule: the measured dominant failure is a *vocabulary gap*, and no ranking system can bridge a query that shares no words with the record. |
| 2. Measure the base when search looks wrong (0.7.0) | `memory_diagnose` with control queries + expected ids reports recall@k and, per miss, whether the answer was never retrieved or only ranked too low — which decides whether to fix retrieval or ordering. |
| 3. Always leave a handoff | Every session that is not trivially complete, successful ones included, ends with a self-contained `memory_handoff`. |
| Whole memory unavailable (0.15.1) | The exact gate sentence, and what to do when it arrives: do not retry in a loop, tell the user to start Paseo, continue without memory, and name the skipped searches/saves/handoff in the final answer. |
| Symbiont rule (0.15.1) | `memory_*` belongs to *every* harness, not only to Paseo agents: use it in the work, not only when the user mentions memory. |
| Housekeeping | Conservative deletes: prefer updating over deleting, list matches first, confirm scope. |

The **English-language rule** (title, content and tags in English for cross-agent unification) applies to the whole body. Installer: per-target Install/Update (re-install when content drifts, `upToDate` flag)/Remove, plus *Install into all agents*. Targets whose directory does not exist are still installable (created on demand) so the button works before the first launch of e.g. Codex.

The client side carries its own variant of this protocol — see [memory-flash-client/__doc.md](../memory-flash-client/__doc.md) §5 — because the agents there reach the same base over HTTP from another machine.


## 6. Direct MCP registration for Cline, Cursor, Codex CLI, OpenCode, Kilo, Kimi Code CLI and Pi (requirement 9)

These agents read stdio MCP servers from their own global config files. For Cline the
session payload is ignored outright; for OpenCode/Kilo a session-injected server works
but is destroyed by OpenCode's per-directory eviction (see §13), so a config-file entry
is the only registration that stays valid for the lifetime of a long-lived agent. Kimi
Code CLI keeps a user-level registry of its own, so a registration there also covers
Kimi sessions started outside Paseo, and the entry is available the moment the CLI
boots:

| Agent | Config file | Entry shape |
| ----- | ----------- | ----------- |
| Cline | `~/.cline/data/settings/cline_mcp_settings.json` | `{ mcpServers: { <name>: { transport: { type, command, args } } } }` (the file its own UI manages; verified live: the ACP payload is accepted but no stdio server is ever spawned) |
| Cursor | `~/.cursor/mcp.json` | flat `{ mcpServers: { <name>: { command, args } } }` |
| Codex CLI | `~/.codex/config.toml` | TOML table `[mcp_servers.<name>]` with `command`/`args` keys |
| OpenCode | `~/.config/opencode/opencode.json` (or an existing `opencode.jsonc`) | `{ mcp: { <name>: { type: "local", command: [<node>, <entry>], enabled: true, timeout: 15000 } } }` |
| Kilo | `~/.config/kilo/kilo.jsonc` (or `kilo.json` when none exists) | same `mcp` shape as OpenCode |
| Kimi Code CLI | `$KIMI_CODE_HOME/mcp.json` (`~/.kimi-code/mcp.json` by default) | flat `{ mcpServers: { <name>: { command, args } } }` |
| Pi | `$PI_CODING_AGENT_DIR/mcp.json` (`~/.pi/agent/mcp.json` by default) | flat `{ mcpServers: { <name>: { command, args } } }` |

- **JSON agents (Cline, Cursor, Kimi Code CLI)** share `server/agent-mcp-json.ts`: load → merge the `memory-flash` entry → atomic write (temp file + rename, same pattern as `hosts.json`). Only the entry shape differs (Cline nests under `transport`); callers provide `isEntry`/`fromEntry`/`toEntry` adapters. A corrupted (unparseable) file is never overwritten — register/unregister fail with a clear error instead.
- **Codex CLI** (`server/codex-mcp.ts`) edits the TOML as text: only the `[mcp_servers.memory-flash]` table (bare or quoted key) is replaced, everything else — other tables, keys, comments — is preserved byte-for-byte. Register appends the table when absent; unregister removes the table plus one separator blank line. This minimal parser covers flat `command`/`args` lines (single- or multi-line arrays); exotic TOML (inline tables, dotted keys inside the table) is not rewritten, only detected.
- `status()` per agent — `detected` (file or config dir exists), `installed` (entry/table present), `upToDate` (registered command/args match the current `mcpServerCommand()` from `mcp-launch.ts`, so a moved plugin directory shows as "outdated — re-register").
- `register*Mcp()` — merges the entry, preserving every other server (verified against configs that also carry `websearch`).
- `unregister*Mcp()` — removes only the `memory-flash` entry; a no-op (still `ok`) when nothing is registered.
- **Live spawn check** (`server/mcp-probe.ts`) — file status answers "is the entry present", not "does it work". The Cline status RPC additionally spawns the registered command exactly as the agent would, sends an MCP `initialize` request and waits for the JSON-RPC response (`withLiveSpawn`, 4 s budget). The Cline row in the settings screen shows a red warning when the registered command does not answer the handshake. Nothing is written to the database by the probe (the handshake alone calls no tool).
- **OpenCode and Kilo** (`server/opencode-mcp.ts`) share one implementation because the format is the same: a top-level `mcp` object whose entries are `{type: "local", command: [<node>, <entry>], enabled: true}`. The command is a single array (not `command`+`args`), and the entry carries `timeout: 15000` — OpenCode's default tool-fetch timeout is 5 s, which a slow start can exceed, and a timeout there costs the agent all of its memory tools. Both agents accept `opencode.json`/`opencode.jsonc` and `kilo.json`/`kilo.jsonc`; the plugin registers into the first existing file that parses as plain JSON, and creates `opencode.json`/`kilo.jsonc` when neither exists. A file carrying `//` comments is skipped, never rewritten (a JSON writer cannot round-trip comments) and the error lists the exact path — the plugin has no other legitimate way to preserve it.
- **Register for all local agent configs** — one RPC (`memory-flash.agent-mcp-register-all`) and one settings button run all seven registrations and report per-agent results, mirroring *Install into all agents* for the skill.
- **Kimi Code CLI** (`server/kimi-mcp.ts`) reads user-level MCP servers from `$KIMI_CODE_HOME/mcp.json` — `KIMI_CODE_HOME` moves the whole data root and defaults to `~/.kimi-code`. The file's stdio entries use the classic flat `{ command, args }` shape (the same one Cursor uses), so the shared JSON writer covers it; only the directory differs and is resolved per call. The project-local `.kimi-code/mcp.json` is gated by workspace trust and belongs to the repository, so the plugin never writes there.
- **Pi** (`server/pi-mcp.ts`, 0.15.1) is a terminal agent with its own user-level registry: `<agent-dir>/mcp.json`, where the agent directory is `$PI_CODING_AGENT_DIR` or `~/.pi/agent`. The stdio entries use the classic flat `{ command, args }` shape, so the shared JSON writer covers it like Cursor and Kimi; the directory is resolved per call. The project-level `.pi/mcp.json` requires project trust and belongs to the repository, so it is never written.

The settings screen shows one row per agent (path + state + live check) with Register/Re-register/Remove buttons next to the skill installers. The Cline write format was verified end-to-end against a live Cline agent: after registration Cline spawns the server as its own child process and `memory_stats` returns real JSON. Pi 1.6.1 was detected on this machine at `~/.pi/agent` and reads the same `mcpServers` shape; the file format is verified by unit tests, a live Pi handshake is still future work (see `MCP-STDIO-PLAN.md`).

### Availability gate for agents outside Paseo (0.15.1)

A config-file registration is permanent: Pi, Cline, Cursor and the rest keep the
server and spawn it on their own schedule, including while Paseo is closed. A
plugin's MCP server is part of Paseo, so it must not serve memory in that state —
and it must not send the agent hunting for a reason either. Two files implement the
contract; the design rationale and the remaining per-plugin work live in
[`MCP-STDIO-PLAN.md`](./MCP-STDIO-PLAN.md).

- **`server/daemon-gate.ts`** — `checkPaseoDaemon()` reads
  `$PASEO_HOME/plugins/memory-flash/daemon-heartbeat.json` (rewritten every 15 s by
  the plugin server, fresh for 60 s, pid must be alive) and falls back to
  `$PASEO_HOME/paseo.pid` (JSON `{pid}` or a bare pid) with `process.kill(pid, 0)`.
  `startDaemonHeartbeat()` is started by the plugin server and removes the file on
  dispose, so a clean shutdown closes the gate at once. `MEMORY_FLASH_DAEMON_GATE=off`
  is the documented escape hatch for tests and a deliberately headless setup.
- **`server/mcp-unavailable.ts`** — the protocol of a closed gate: `initialize`
  succeeds with the sentence in `instructions`, `tools/list` still returns the real
  catalogue (an empty list makes an agent skip memory silently; a refused call
  carries the reason to the model), every `tools/call` returns an MCP `isError` with
  the sentence, `ping` answers, notifications are ignored. No `MemoryStore` is
  constructed on this path, so a stopped Paseo never leaves locks or creates a fresh
  `memory.db` behind an external agent.
- **The sentence** (`PASEO_DOWN_MESSAGE`) is fixed and covers both languages:
  `Демон Paseo недоступен, MCP недоступен (Paseo daemon unavailable — MCP
  unavailable). … do not retry in a loop …`. The skill's *whole memory unavailable*
  section and the settings-screen hint quote its intent, and both e2e tests assert
  the exact Russian phrase.


## 7. Remote hosts (requirement 8)

`hosts.json` stores connection definitions `{name, transport, host, port, user, enabled, status, lastError, checkedAt}`.

- **`paseo-ssh` (implemented)** — probes the remote through the standard Paseo CLI transport (`paseo --host ssh://[user@]host[:port] status --json`, 20 s timeout) and reports the remote memory database path (`~/.paseo/plugins/memory-flash/memory.db`). Authentication is whatever the user's SSH config provides — the same prerequisite the Paseo app itself has for remote daemons.
- **`tcp` / `relay` (stubs)** — stored and displayed, checks return `unsupported` without marking the host broken. The registry and status model are transport-agnostic so a real implementation only adds a `check*` branch (direct `ws://host:port` probe for TCP; relay pairing for Hub).

Remote hosts today provide reachability and the remote DB path; live cross-host query federation is roadmap (§14).

## 8. Export, import and backup of the knowledge base

**Status: design only.** The mechanics below were verified experimentally on this host against generated databases (20 000 memories for export, 30 000 memories with 60 % deleted for backup); the measured numbers are quoted inline. No code is wired up yet, so the plugin version is unchanged.

Purpose: move the shared memory from one machine to another (daemon reinstall, laptop → workstation, team hand-over), and keep restorable backups of the live file.

Three paths, one archive container:

| Path | Reads | Produces | Restorable as | Use |
| --- | --- | --- | --- | --- |
| **Export** | live DB via `VACUUM INTO` | logical snapshot archive | **merge** (safe) or replace | moving the knowledge base between machines |
| **Import** | archive | rows merged into the live DB | — | consuming an export, or merging a colleague's base |
| **Backup** | live DB via checkpoint + raw file copy | raw-image archive | **replace** only | fast local/off-machine safety copy of the exact file |

The distinction is deliberate: an export is a *logical* artifact (small, portable across plugin versions, mergeable), a backup is a *physical* artifact (byte-identical image of the file, cheap to take, restorable only as a whole and only on the same schema).

### 8.1 Representations

| Representation | What it is | Use |
| --- | --- | --- |
| **Snapshot DB** (transient) | `VACUUM INTO '<tmp>'` → a defragmented, sidecar-free, transactional copy of the live database | payload of an export |
| **Raw image** (transient) | `PRAGMA wal_checkpoint(TRUNCATE)` then `copyFileSync(memory.db, tmp)` → byte-identical image, freelist and all | payload of a backup |
| **Archive** (on disk) | header + manifest + compressed payload, `.mfkb` for export, `.mfb` for backup | what the user copies to another machine or files away |

`VACUUM INTO` is the right primitive for an export (verified): the output is a consistent snapshot taken inside a single transaction, deleted content is purged, no sidecar files exist afterwards. The temporary snapshot is written to the OS temp directory (never next to the live DB) and removed in a `finally` block. Interruption during `VACUUM INTO` can leave an incomplete temp file — harmless, since the live DB is untouched and the temp path is per-run.

For a backup the file itself is the unit, so the image is copied directly. The one non-obvious prerequisite is the checkpoint: **a naive copy of `memory.db` alone silently loses committed rows.** Verified on a database with `wal_autocheckpoint=0`: after committing 2 more rows (8 KiB of WAL), `copyFileSync` of the main file alone produced an image containing only the pre-WAL rows; copying `memory.db-wal` next to it recovered all of them. The backup flow therefore *always* checkpoints first and never copies sidecars — after a successful `TRUNCATE` checkpoint the WAL is empty and the main file is self-contained.

Import never runs an archive through `VACUUM INTO`; it decompresses to a temp file, opens it read-only, and reads from it.

### 8.2 Archive container format

Node has no tar/zip writer in the plugin's dependency budget (the plugin ships **zero runtime npm dependencies**, Node built-ins only), and brotli has no magic bytes at all, so format detection on import cannot rely on sniffing alone. The container is therefore a purpose-built single file:

```
offset  size  field
0       8     magic "MFKB1\0\0"   (export)  |  "MFBK1\0\0" (backup)
8       4     uint32 LE  headerLength
12      H     headerLength bytes of UTF-8 JSON manifest
12+H    …     compressed payload (raw zstd / gzip / brotli frame stream)
```

Two magics, one container: a backup is a raw image, an export is a logical snapshot, and mixing them up is the one mistake that loses data (merging a raw image would import freelist garbage; restoring an export as if it were a backup would silently lose freelist reuse, which is harmless but changes the physical layout). The reader validates the magic against the requested operation.

Manifest (JSON, forward-compatible — unknown keys are ignored by older readers):

```json
{
  "format": "memory-flash/knowledge-base",
  "formatVersion": 1,
  "variant": "snapshot",
  "createdAt": "2026-10-01T15:48:02.399Z",
  "pluginVersion": "0.4.0",
  "schemaVersion": "1",
  "codec": "zstd",
  "compressionLevel": 9,
  "uncompressedBytes": 29853696,
  "payloadSha256": "abf88437…",
  "counts": { "memories": 20000, "tags": 60000, "history": 20000 },
  "sourceHost": "workstation",
  "includes": ["memories", "memory_tags", "memory_history", "meta"]
}
```

For a backup, `variant` is `"raw-image"`, `includes` is omitted, and the manifest carries the extra fields `pageSize`, `sqliteVersion` and `checkpointedAt` (the backup is only self-contained because the checkpoint succeeded, so the timestamp of that checkpoint is recorded).

Design notes:

- **Single file, no tar.** One payload = one archive keeps the reader trivial (read header → stream the rest) and stream-friendly for multi-gigabyte databases. If settings/hosts ever need to travel with it, they become extra entries in `includes` and, if needed, a second payload block with its own length prefix.
- **`payloadSha256` is mandatory** and computed over the *uncompressed* payload while it is streamed, so corruption is detected before a single row is written into the live database. Import refuses a mismatch; restore refuses too.
- **`meta` rows `export_manifest` / `schema_version` are preserved** in exports, so an extracted snapshot is self-describing even when unpacked by hand (`zstd -d` + `sqlite3`). A backup carries no manifest row — it is a raw image and must not be modified.
- **Format sniffing on import**: `.mfkb` / `.mfb` → container; otherwise fall back to detecting gzip (`1f 8b`), zstd (`28 b5 2f fd`) or a raw SQLite header (`SQLite format 3`) so a hand-made archive or a plain `memory.db` still imports.

### 8.3 Three compression levels (user choice)

Both export and backup offer the **same three presets** — the choice is size vs. time and nothing else changes. All three keep the same decoder requirement (Node ≥ 22.15 has `node:zlib` zstd; the plugin already requires Node ≥ 24.20 for `node:sqlite`).

| Preset | Level | Export payload (28.5 MiB snapshot) | Backup payload (13.3 MiB raw image) | When to pick it |
| --- | --- | --- | --- | --- |
| **Fast** | `zstd -3` | **1.25 MiB** (23×), 49 ms | **0.42 MiB** (32×), 43 ms | default; interactive runs, big bases on slow disks |
| **Balanced** | `zstd -9` | **1.15 MiB** (25×), 229 ms | **0.38 MiB** (35×) | recommended default for backups and archives |
| **Maximum** | `zstd -19` | **1.01 MiB** (28×), 18.1 s | **0.36 MiB** (37×) | archival, transferring over a metered link |

Numbers measured on this host (Node 24.20.0, zstd 1.5.7) against a generated 20 000-memory database (28.6 MiB live / 28.5 MiB after `VACUUM INTO`) and a 30 000-memory database reduced to 6 000 rows, whose 13.34 MiB file still carried the deleted pages (4.42 MiB after `VACUUM INTO`). The ratio gains flatten hard above level 9, which is why "Maximum" is an explicit opt-in rather than the default. Brotli (`q11`) reaches 0.82 MiB on the snapshot but takes 18.7 s — better ratio, worse time, and no magic bytes; gzip stays available for interoperability (level 9 → 1.80 MiB, 15.8×, 489 ms) but is 15–20 % larger than zstd and is not offered as a preset.

Compression is **streamed**, never `readFileSync` + `compressSync`: `createReadStream → sha256 tap → createZstdCompress → createWriteStream`, which keeps memory flat regardless of database size (verified: 28.5 MiB round-trips byte-identically through the streaming pipeline in 440 ms; the backup path measures 43 ms end-to-end for copy + hash + `zstd -3`). Decompression mirrors it and enforces `maxOutputLength`, so a hostile or corrupt archive aborts with `ERR_BUFFER_TOO_LARGE` instead of exhausting memory (verified).

A counter-intuitive consequence worth knowing when choosing a preset: a **backup of a churned database compresses better than an export of the same data** (35× vs 26×) even though it is larger, because the raw image contains the long runs of deleted text that `VACUUM INTO` throws away.

### 8.4 Export flow

1. `PRAGMA wal_checkpoint(TRUNCATE)` — fold the WAL back into the main file so the snapshot is as small as possible (non-fatal if another process holds a read lock).
2. `VACUUM INTO` the temp snapshot.
3. Read `stats()` for `counts`, insert the manifest row into the snapshot's `meta` table (parameterized `INSERT OR REPLACE`, never string interpolation — JSON with quotes breaks literal SQL).
4. Stream: snapshot → sha256 → zstd(level) → `<target>.tmp` → `fsync` → `rename` to the final path (atomic; a failed export never leaves a half-written archive under the target name).
5. Report `path`, `bytes`, `uncompressedBytes`, `durationMs`, `memories` to the UI.

Target selection: there is no OS file dialog in the Paseo plugin SDK (verified against `@getpaseo/plugin@0.10.1` — the client API exposes only `openExternalUrl`, RPC, settings and UI primitives), so the settings screen uses a `SettingsInput` path field with a default of `$PASEO_HOME/plugins/memory-flash/exports/memory-<timestamp>.mfkb`, mirroring the existing "Purge by tag" text-input pattern. The directory is created on demand.

### 8.5 Import flow — merge is the safe default

**Mode `merge` (default).** Decompress + verify → open the archive read-only → `ATTACH` it to the live connection → in one `BEGIN IMMEDIATE` transaction copy rows and remap ids:

- `memories` are inserted **without their original ids** (`RETURNING id` per row builds an `old_id → new_id` map in a temp table), so a base that already contains memories with the same ids never collides — the imported rows simply get fresh ids. (Verified: local `#1` plus archived `#1`/`#2` import as `#2`/`#3`, with `memory_tags` and `memory_history` correctly re-pointed.)
- `memory_tags` and `memory_history` are re-inserted through that map (`INSERT OR IGNORE` for tags), so history follows the memories.
- The `AFTER INSERT` trigger on `memories` populates the FTS5 index — no separate rebuild step (verified: imported rows are immediately findable via `memories_fts MATCH`).
- `meta` is left untouched: schema version and settings markers of the live base win.
- A duplicate-suppression mode (`skipExisting`, keyed on `kind|title|content`) is available for merging a second backup into a machine that already has overlapping memories.

Atomicity: everything happens inside the single transaction, so a failure anywhere rolls back and leaves the live database untouched.

**Mode `replace`.** Copy the verified snapshot over `memory.db`. This mode is **unsafe while MCP servers are running** and the UI must say so. Measured behaviour when `memory.db` is overwritten under a second live SQLite connection: the open connection keeps reading its cached pages and its next write flushes the *old* content back over the new file — the imported data is silently lost and `integrity_check` still reports `ok`. Therefore `replace` is only offered when the plugin verifies no other process holds the file (`PRAGMA locking_mode=EXCLUSIVE` probe on a scratch connection, plus a check that no `mcp-server.js` child is alive); otherwise the RPC returns a readable error telling the user to close agents or use merge. If it does run, the plugin checkpoints, closes its own store, replaces the file, removes stale `-wal`/`-shm`, and reopens — agents must be restarted afterwards to pick up the new file.

`replace` also takes a safety copy first (`memory.db.pre-import-<timestamp>`), because it is the only destructive path.

### 8.6 Backup flow — direct file copy

The backup path skips `VACUUM INTO` entirely: it copies `memory.db` as-is, which is the cheapest possible snapshot (measured: 6 ms for 13.3 MiB vs 8 ms for `VACUUM INTO`, and no rewriting of pages) and preserves the exact physical image.

1. Open a short-lived connection and run `PRAGMA wal_checkpoint(TRUNCATE)` — **mandatory**, not an optimisation. A copy of the main file alone does not contain rows still living in the WAL (verified: committed rows were lost). If the checkpoint reports `SQLITE_BUSY` (another process is mid-write), the backup is retried with `busy_timeout` a few times and then aborted with a readable error rather than silently producing an incomplete image.
2. Verify the main file starts with `SQLite format 3` (16 bytes) before copying — a truncated or foreign file is rejected.
3. `copyFileSync(memory.db, tmp)` into the OS temp directory; the `-wal`/`-shm` sidecars are deliberately **not** copied, because after the successful checkpoint they carry no committed data. The temp image is deleted in a `finally` block.
4. Read the counts for the manifest from the **live** store (`stats()`) and record `pageSize`, `sqliteVersion`, `checkpointedAt`, `variant: "raw-image"`.
5. Stream: temp image → sha256 → zstd(preset) → `<target>.tmp` → `fsync` → `rename` to `<target>`. Same atomic-rename discipline as export, so a failed backup never destroys the previous one.
6. Report `path`, `bytes`, `uncompressedBytes`, `durationMs`, `memories` and the measured compression ratio.

Defaults: `$PASEO_HOME/plugins/memory-flash/backups/memory-<timestamp>.mfb`, preset **Balanced**. The UI exposes a *Backup now* button plus an optional retention setting (`keepLastBackups`, default 10 — the plugin prunes the oldest `.mfb` files in its own `backups/` directory after a successful write, never touching archives the user placed elsewhere).

Because the payload is a raw image, `includeHistory: false` and any row filtering are **not offered** for backups: pruning history means editing the image, which would break the "byte-identical" promise that makes a backup trustworthy. If a slim backup is wanted, that is an *export* (which supports `includeHistory: false`).

### 8.7 Backup restore flow

Restore is the inverse and is deliberately narrower than import:

1. Read the header; require magic `MFBK1\0\0` and `variant: "raw-image"` — an export archive (`.mfkb`) is rejected with a message pointing at the import path, and vice versa.
2. Decompress to a temp file (bounded by `maxOutputLength`), verify `payloadSha256`, then open the image and require `PRAGMA integrity_check` = `ok` **and** that the image contains the expected tables (`memories`, `memories_fts`, `memory_tags`, `memory_history`, `meta`) before anything is touched. The FTS index is part of the image, so no rebuild is needed (verified: a restored raw image answers `memories_fts MATCH` immediately, 4 286 hits).
3. Cross-check `schemaVersion` from the manifest against the live `meta.schema_version`; a mismatch is refused with a readable message (restoring a raw image from a different schema version is exactly how bases get corrupted).
4. Gate: `replace` semantics only — probe for other holders with a scratch connection using `PRAGMA locking_mode=EXCLUSIVE` + `BEGIN EXCLUSIVE` (verified: succeeds when nobody holds the file, refused while any other connection — idle or writing — is open), plus a liveness check for `mcp-server.js` children. If holders exist, abort with "close running agents or restore later"; there is no merge path for a raw image.
5. Safety copy: `memory.db.pre-restore-<timestamp>` (raw, uncompressed) next to the live file.
6. Swap: close the plugin's own store → remove stale `-wal`/`-shm` → `fsync` → `rename` the extracted image over `memory.db` → reopen the store. Verified end-to-end: after the swap the reopened database reads the restored rows and accepts new writes, `integrity_check` stays `ok`.
7. Tell the user in the response that running agents must be restarted to pick up the restored file.

### 8.8 RPC surface

| Contract | Input | Output |
| --- | --- | --- |
| `memory-flash.export` | `{ level: "fast"\|"balanced"\|"maximum", codec?: "zstd"\|"gzip"\|"brotli", targetPath?, includeHistory?: boolean }` | `{ ok, path, bytes, uncompressedBytes, memories, durationMs, error }` |
| `memory-flash.import` | `{ sourcePath, mode: "merge"\|"replace", onDuplicate?: "insert"\|"skip", confirm: "IMPORT" }` | `{ ok, imported, skipped, historyImported, mode, durationMs, error }` |
| `memory-flash.backup` | `{ level: "fast"\|"balanced"\|"maximum", codec?, targetPath? }` | `{ ok, path, bytes, uncompressedBytes, ratio, memories, checkpointedAt, durationMs, pruned: string[], error }` |
| `memory-flash.backup-restore` | `{ sourcePath, confirm: "RESTORE" }` | `{ ok, restored, previousFile, memories, requiresAgentRestart: true, durationMs, error }` |
| `memory-flash.archive-info` | `{ sourcePath }` | `{ ok, variant: "snapshot"\|"raw-image", format, codec, compressionLevel, createdAt, pluginVersion, counts, bytes, error }` — reads only the header; lets the UI preview any archive before importing or restoring |

Shared conventions: export and backup are non-destructive and atomic; import and backup-restore require a literal confirmation string (`"IMPORT"` / `"RESTORE"`, same guard style as `memory-flash.purge`); `archive-info` is read-only and works for both magics. Every failure path returns a readable `error` message rather than throwing a raw SQLite message. The three presets are the *same* enum for export and backup, so the settings screen can offer one shared picker.

### 8.9 Failure handling

- Missing/empty file, wrong magic, unknown `formatVersion` → readable error, nothing written.
- Operation/magic mismatch (restore of an `.mfkb`, import of an `.mfb`) → refused with a message naming the correct operation.
- `payloadSha256` mismatch → refuse (the archive is truncated or corrupted).
- Decompressed size above `maxOutputLength` → abort before writing anything.
- `integrity_check` on the extracted payload → must return `ok` before any merge or swap starts.
- **Backup:** `wal_checkpoint` reports `SQLITE_BUSY` after the retries → abort, no image written (a partial image is worse than none).
- **Backup:** the main file does not start with `SQLite format 3` → abort.
- **Restore:** another connection holds the file, or the manifest `schemaVersion` differs from the live one → refuse before the safety copy is even made.
- Disk full during export/backup → the `.tmp` file is removed; the previous archive at the target path stays intact.
- Interrupted import → single transaction rollback; live database unchanged.
- Interrupted restore → the rename is atomic, so `memory.db` is either the old file or the complete restored one; the `pre-restore` safety copy remains in place.

## 9. RPC surface

| Contract | Input | Output |
| --- | --- | --- |
| `memory-flash.list` | search options + `offset` | `{ memories, total }` |
| `memory-flash.search` | search options (query/tags/kinds/project/agent/limit) | `{ results: [{memory, score, snippet}] }` |
| `memory-flash.search-diagnose` | `{ queries: [{ query, expectedIds }] }` | `{ summary, recallAt, hitsAt, total, poolCeiling, retrievalFailures, rankingFailures, misses, skipped, ragReadiness }` |
| `memory-flash.save` | `{ id?, input }` | `{ ok, id, error }` |
| `memory-flash.delete` | `{ id }` | `{ ok, error }` |
| `memory-flash.get` | `{ id }` | `{ memory, history }` |
| `memory-flash.restore` | `{ revisionId }` | `{ ok, id, error }` |
| `memory-flash.stats` | `{}` | totals, byKind/byAgent/byProject, topTags, dbSizeBytes |
| `memory-flash.tags` | `{}` | `{ tags: [{tag, count}] }` |
| `memory-flash.history-clear` | `{ olderThan? }` | `{ removed }` |
| `memory-flash.purge` | `{ tags?, project?, kind?, confirm:"DELETE" }` | `{ removed }` (throws without a filter) |
| `memory-flash.delegate` | `{ agentId, instruction, memoryIds? }` | `{ ok, error }` |
| `memory-flash.skill-targets` | `{}` | `{ targets }` |
| `memory-flash.skill-status` | `{}` | `{ targets: + installed, upToDate }` |
| `memory-flash.skill-install` | `{ targetId }` | `{ ok, path, error }` |
| `memory-flash.skill-uninstall` | `{ targetId }` | `{ ok, error }` |
| `memory-flash.skill-preview` | `{}` | `{ markdown }` |
| `memory-flash.cline-mcp-status` | `{}` | `{ path, detected, installed, upToDate, command, args, live }` (`live` = spawn probe result) |
| `memory-flash.cline-mcp-register` | `{}` | `{ ok, error }` |
| `memory-flash.cline-mcp-unregister` | `{}` | `{ ok, error }` |
| `memory-flash.cursor-mcp-status` / `-register` / `-unregister` | `{}` | same as Cline (no `live`) |
| `memory-flash.codex-mcp-status` / `-register` / `-unregister` | `{}` | same as Cline (no `live`) |
| `memory-flash.agent-mcp-register-all` | `{}` | `{ results: [{ agent, ok, error }] }` |
| `memory-flash.hosts` / `hosts-save` / `hosts-delete` / `hosts-check` | host CRUD | registry + probe results |
| `memory-flash.api-keys` | `{}` | `{ keys: [ApiKey] }` (no secrets, no hashes) |
| `memory-flash.api-key-generate` | `{ label, ttlDays?, scope? }` | `{ ok, id, secret, key, error }` — `secret` returned once |
| `memory-flash.api-key-delete` | `{ id }` | `{ ok, error }` — deletes the row, freeing the label |
| `memory-flash.http-status` | `{}` | `{ enabled, listening, host, port, boundHost, boundPort, wildcard, bindUrl, url, error, keyCount }` |
| `memory-flash.export` / `import` / `backup` / `backup-restore` / `archive-info` | see §8.8 | see §8.8 |

## 10. Compatibility

Current: **verified on 2026-10-29 against Paseo `0.14.0`**, shipped as `0.9.4`
with `@getpaseo/plugin@^0.14.0` and `requirements.paseo` `>=0.14.0` — no
deprecated API left in the plugin; see §18. Before that, **verified on
2026-10-21 against Paseo `0.12.0`** with `@getpaseo/plugin@0.12.0` — the
screen/sidebar migration and the `client/web.ts` fix shipped as 0.8.3; see §16.

Verified on 2026-09-30 against Paseo `0.10.2` with `@getpaseo/plugin@0.10.1`:

- `npm run typecheck` — clean.
- `npm test` — 9 suites, 74 tests, all green, including an end-to-end test that spawns the bundled MCP server and speaks real JSON-RPC over stdio (handshake → tools/list → save → FTS search → file-on-disk assertions), dedicated registration suites for Cline, Cursor, Codex CLI and Kimi Code CLI (isolated `$HOME`: register/unregister/status, preservation of foreign servers and unrelated TOML content, quoted-key tables, corrupted-file refusal, stale-entry refresh) and a live-spawn probe suite (real `node -e` fake MCP server, immediate exit, timeout, missing command).
- Manual probe: `printf … | PASEO_HOME=… node dist/mcp-server.js` — `initialize`, `tools/list`, `tools/call` (save + search with snippet) all correct; tags normalized (`Paseo` → `paseo`).
- Node ≥ 24.20 required on the daemon host for built-in `node:sqlite` with FTS5 (verified FTS5 present in the runtime; porter/unicode61 tokenizer verified via search results).
- The bundle depends on nothing beyond Node built-ins, so agents' own Node runtimes can spawn it without `npm install`.
- Installed into the running daemon (`paseo plugin add` → `running`, `Plugin ready`, `npm run bundle` executed by the daemon build step). End-to-end: a real OpenCode agent created via `paseo run --provider opencode` accepted the injected MCP config (previously failed with `MCP error -32000: Connection closed` when the entry path resolved to the data directory) and the injection diagnostic confirmed the resolved entry. Plugin version 0.4.2 (0.1.x: core plugin; 0.2.0 added Cline MCP registration; 0.3.0 added Cursor + Codex CLI registration, the register-all button and the live spawn check; 0.3.1 strengthened the agent skill: mandatory bugfix recording, positive-result recording, knowledge-base updates on functionality change/bugfix, English-language rule; 0.3.2 fixed the three concurrency/search defects: `busy_timeout` + write retry so parallel agent writers no longer lose writes, natural-language/`key=value` search (stop words, OR-ranking, phrase and filter parsing), and the project name indexed as a tag with a schema-v2 backfill migration; 0.4.2 added the optional `kinds` filter to `memory_list_by_tag`, so a tag listing can be narrowed to selected kinds — handoff+decision — through a single tool).

### 10.1 Installation from a clean checkout (0.5.1)

Paseo's bundler checks every plugin import with the TypeScript resolver and treats only a fixed list of specifiers (`@getpaseo/plugin*`, `zod`, `react`, `react-native`, `@tanstack/react-query`, `@types/node`, Node built-ins) as host-supplied. Two consequences, both fixed in 0.5.1:

- The injected MCP config used to be annotated with `McpStdioServerConfig` imported from `@getpaseo/protocol/agent-types` — a type-only import of a package Paseo does not supply, which failed the host's `Could not resolve type dependency` check on any checkout without `node_modules`. The literal is now `as const` and checked against the host's own type where it is assigned to `request.config.mcpServers`; no package outside the host-supplied list is referenced anymore.
- `paseo plugin add <directory>` runs no build commands, so the `npm run bundle` step could not work on a freshly cloned checkout (`esbuild` was missing). The manifest build step is now `[["npm", "ci"], ["npm", "run", "bundle"]]`: the daemon installs the dependencies into its managed clone and then rebuilds `dist/mcp-server.js`. Both commands need npm-registry access on the host.

Verified on 2026-10-02 against Paseo `0.10.3` with `@getpaseo/plugin@0.10.1`: `npm run typecheck` clean, `npm test` 11 suites / 98 tests green, and a static reproduction of the host's bundler boundary check against a staged copy (build commands executed first) reports no boundary errors in either bundle.

Verified for 0.5.2 (HTTP bind-address lifecycle, §11.8): `npm run typecheck` clean, `npm test` 12 suites / 110 tests green. The lifecycle suite drives real sockets on loopback and on `0.0.0.0`, and additionally proves reachability over this machine's non-internal IPv4 (`GET /healthz` → `200`) after the wildcard bind.

### Provider verification matrix (2026-09-30, live daemon)

Each provider was verified by creating a real agent via `paseo run` and asking it to call `memory_stats`; "connected" means an `mcp-server.js` process with the agent's own process as parent was observed in `/proc`.

| Provider | Injection | MCP connected | Tool call verified | Notes |
| -------- | --------- | ------------- | ------------------ | ----- |
| OpenCode | `agent.create` hook → `opencode-agent.js` registers MCP before the first turn | yes | yes (registration error surfaced loudly pre-fix) | Fails fast with `MCP error -32000` if the entry path is wrong — this is how both entry bugs were found: first `resolveMcpEntry` returning the data directory, then (0.7.1) the per-revision install path being deleted by a plugin update under an already-created agent. |
| Qwen Code | ACP `session/new` → `toAcpMcpServers` | yes (server owned by `qwen-code/cli.js`) | yes — `mcp__memory-flash__memory_stats` returned real JSON | Qwen defers MCP tools behind `tool_search`; the model finds them on demand. Permission prompts appear via Paseo (`paseo permit allow`). |
| Kilo | ACP `session/new` | yes (server owned by `.kilo acp`) | connection only | Kilo's configured model requires sign-in (`You need to sign in to use this model`), so the model round-trip could not be completed; the MCP side is healthy. |
| Cline | ACP `session/new` — payload **accepted** but stdio server **never spawned** | via own config only | yes — after the plugin registered it in `~/.cline/data/settings/cline_mcp_settings.json` | Cline 3.0.66 validates ACP `mcpServers` (requires explicit `type`; `env` as `[{name,value}]` array) but does not connect stdio servers from the ACP session — remote http/sse only. The plugin's skill DOES work in Cline (`skills: memory-flash …`). Since 0.2.0 the plugin registers itself in Cline's own settings file via the **Register in Cline** button (`{transport:{type:"stdio",command,args}}`, other servers preserved, atomic write); Cline then spawns the server and returns real tool JSON. Registration was verified end-to-end against the live config (register → unregister → re-register, file byte-identical afterwards). |

ACP payload details (from `@getpaseo/server` `toAcpMcpServers`): stdio servers are sent as `{name, command, args, env:[{name,value}]}` **without** `type`; Cline's schema requires `type` — harmless today only because Cline ignores session stdio servers anyway.

Also verified: `paseo permit allow <agent> <req_id>` approves the MCP tool-call permission that ACP agents raise on first use.

## 11. Remote access over HTTP and API keys (0.5.0)

### 11.1 Scope and trust model

A machine running Memory Flash can act as a **memory host**: the same MCP tool set is additionally served over Streamable HTTP so that agents on other machines read and write the same `memory.db`. The credential is a per-machine API key.

The key is issued **on the memory host, by a human pressing Generate**, and carried to the client out of band (password manager, SSH, by hand). There is no network enrollment and no OAuth: automatic issuance would put the secret into an agent's context and its logs, which is exactly what this design avoids. Bind defaults to `127.0.0.1`; remote use is expected on a VPN (Tailscale), a LAN, or through an SSH tunnel.

### 11.2 Modules

| File | Responsibility |
| ---- | -------------- |
| `server/mcp-jsonrpc.ts` | Transport-agnostic MCP handling: `handleJsonRpcRequest(request, context, serverInfo, log)`. Both transports delegate here, so MCP semantics cannot drift between stdio and HTTP. Protocol revision is negotiated by `negotiateProtocolVersion()` — supported: `2024-11-05`, `2025-03-26`, `2025-06-18`; latest: `2025-06-18`. Tool failures are returned as MCP `isError` results, not JSON-RPC errors, so agents can read them. |
| `server/http-server.ts` | `McpHttpServer`: Node `http` server, auth middleware, per-IP 401 rate limit, body cap, scope enforcement, identity-header audit log. URL getters: `bindUrl` (verbatim bound interface, may be `0.0.0.0`), `url` (dialable, wildcard replaced), plus `isWildcardHost` / `resolveRoutableHost`. |
| `server/http-lifecycle.ts` | `HttpEndpoint`: owns the socket and applies `httpEnabled`/`httpHost`/`httpPort` changes — debounced (150 ms) and serialised on a promise chain. |
| `server/store.ts` | `api_keys` table plus `generateApiKey` / `authenticateApiKey` / `deleteApiKey` / `listApiKeys` / `activeKeyCount`. |
| `index.server.ts` | Wires the settings to `HttpEndpoint` and exposes the four RPCs. |

### 11.3 Endpoints

| Route | Auth | Behaviour |
| ----- | ---- | --------- |
| `POST /mcp` | required | One JSON-RPC 2.0 message per request (`initialize`, `ping`, `tools/list`, `tools/call`); notifications answer `202` with an empty body. |
| `GET /healthz` | none | `{"ok":true,"server":"memory-flash-mcp"}` — liveness for connection checks; reveals nothing about the store. |
| `GET`/`DELETE` `/mcp` | — | `405` (allowed for Streamable HTTP servers that offer no SSE stream). |
| anything else | — | `404`. |

### 11.4 Key material

| Field | Meaning |
| ----- | ------- |
| `id` | public key id, `mfk_<base64url>` |
| `label` | human name for the machine |
| `key_hash` | SHA-256 hex of the secret — the only stored form |
| `prefix` | first 12 characters of the secret, so a key can be recognized in the UI |
| `created_at`, `expires_at` (`NULL` = never), `revoked_at` (`NULL` = active), `last_used_at` | lifecycle + audit. `revoked_at` is legacy: since 0.5.3 keys are deleted instead of revoked, and the column is kept only so rows written by older versions are still refused. |
| `scopes` | JSON array: `read` or `read_write` |

Secrets are `mf_live_` + 32 CSPRNG bytes in base64url (256-bit entropy). Generation returns the record *and* the secret; the RPC surfaces the secret exactly once, and nothing else ever holds it.

`authenticateApiKey(secret)` hashes the presented value, looks the row up, rejects revoked and expired rows, and refreshes `last_used_at`. Every failure mode collapses to `null`, so a caller cannot distinguish an unknown key from a revoked or expired one.

`deleteApiKey(id)` removes the row outright rather than setting `revoked_at`. Deleting is what frees the label: `api_keys.label` is not unique in the schema, but a leftover row kept the key list growing and made the UI look like the name was already taken. The plugin UI reads the live text of the two key inputs through their `SettingsInputHandle` refs, because `SettingsInput` is uncontrolled — resetting React state alone left the previous text on screen and the next **Generate API key** click failed with a "give the key a name" message that reads like the field hint.

### 11.5 Request handling

1. Parse the `Bearer` token; reject `401` (or `429` after 10 failures from one IP within 60 s) with a short, generic body.
2. Log the audit line — key id, label, source IP and the client's identity headers — never the `Authorization` value.
3. Read the body with a 1 MiB cap; oversized bodies get `413`, malformed JSON a `-32700` parse error.
4. For a `read`-scoped key, reject `tools/call` to anything outside `READ_ONLY_TOOLS` (`memory_search`, `memory_get`, `memory_list_by_tag`, `memory_stats`, `memory_diagnose`) with `-32000`, and filter `tools/list` to the same set. The check happens **before** dispatch, so a read-only key cannot execute a write tool.
5. Dispatch through the shared `dispatchMcpTool`, so HTTP and stdio behaviour stay identical.

### 11.6 Client identity (advisory)

`memory-flash-client` announces itself with two headers: `X-Memory-Flash-Client-Id` (a stable UUID) and `X-Memory-Flash-Host`. They grant nothing — the API key is the sole credential — but the memory host writes them into its log so several clients can be told apart in the audit trail. Values are sanitized (printable ASCII only, length-capped) so a crafted header cannot forge log lines.

### 11.7 Settings and lifecycle

`httpEnabled` (default off), `httpHost` (default `127.0.0.1`), `httpPort` (default `8787`). The endpoint follows the settings: a host/port change restarts it, disabling stops it, and a start failure is reported through `memory-flash.http-status` instead of throwing. Local agents are unaffected: they keep using the stdio server with no key.

`HttpEndpoint` (`server/http-lifecycle.ts`) owns that follow-through, and three properties matter:

- **Serialised.** Settings arrive per keystroke and the subscribe callback is fire-and-forget, so `stop()`/`start()` pairs could interleave: the second change saw no server, started its own listener, and the slower first change then overwrote the reference — the *old* port stayed bound forever while the status reported the new one, and because the recorded config matched the settings no later change ever restarted it. All work now runs on a single promise chain, so a restart always finishes before the next begins.
- **Debounced (150 ms).** Typing `0.0.0.0` emits `0`, `0.`, `0.0`, `0.0.`, … Only the final value is applied, so the endpoint is not bounced through half-typed (and partly unresolvable) addresses. The settings screen shows `restarting — still on <live URL>` while a change is in flight.
- **Status from the socket, not from the settings.** `boundHost`/`boundPort` come from `server.address()`, so the status line reports the interface that is really bound. `bindUrl` is that address verbatim (`http://0.0.0.0:8787/mcp`) and exists only for display — nothing can dial a wildcard. The copy block uses `url`, where a wildcard bind is replaced by the first non-internal IPv4 (LAN/Wi-Fi/Tailscale), then a non-internal IPv6, then loopback; the UI states which address was picked.

`defaultAgentId` and the MCP server name are written into the shared dispatch context on every sync, so changing them applies to live HTTP requests without a restart.

### 11.8 Bind-address changes (0.5.2)

Switching the bind address from `127.0.0.1` to `0.0.0.0` was reported as "still listening on `http://127.0.0.1:8787/mcp`" and could leave the old port bound. Three defects, all fixed:

1. **The status line could not show the new address.** `McpHttpServer.url` rendered `127.0.0.1` for a wildcard bind (so a wildcard would never be copied into an MCP config), and that getter was also what the status line displayed. The verbatim bound interface now comes from `server.address()` and is exposed as `bindUrl` (plus `boundHost`/`boundPort`/`wildcard` in `memory-flash.http-status`), while `url` stays dialable for the copy block.
2. **Overlapping restarts leaked a listener.** The settings subscribe callback fired `syncHttpServer` without awaiting it, so two changes could interleave their `stop()`/`start()` calls and overwrite the server reference. The old socket then stayed bound while the reported config matched the settings, so no later change ever restarted it — permanently serving on a port the user had moved away from. Reproduced with two unawaited syncs before the fix; `tests/http-lifecycle.test.ts` asserts the old port stops accepting connections.
3. **Half-typed addresses bounced the endpoint.** `SettingsInput` patches on every keystroke, so `0.0.0.0` restarted the listener seven times and briefly bound unresolvable values (`0.`, `0.0.`, …), each a start failure. Restarts are now debounced (150 ms) and serialised, and the status line shows `restarting — still on <live URL>` while a change is pending.

### 11.9 Tests

`tests/http-server.test.ts` starts the server on an ephemeral port and drives it with `fetch`: health, handshake, tool call, 401/429, method rules, body cap, scope enforcement, read-only `tools/list` filtering, identity-header sanitizing, plus the wildcard helpers (`isWildcardHost`, `resolveRoutableHost`, `bindUrl` vs `url`). `tests/http-lifecycle.test.ts` covers the bind-address switch end to end: loopback → `0.0.0.0` reports the wildcard and stays dialable, a port change leaves no second listener, a typed address applies once, back-to-back changes serialise, a failing address is reported and recovers, disabling and `dispose()` really close the socket, and `defaultAgentId` changes apply without a restart. `tests/api-keys.test.ts` covers generation, hashing, revocation, expiry and the store's last-used bookkeeping.

`tests/mcp-launch.test.ts` (6 tests, added in 0.7.1) covers entry resolution against a throwaway plugin home: publication happens on the first resolution and is idempotent with no staging leftovers, the returned path is the revision-independent one, **the path an agent already captured still resolves and spawns after its install revision is deleted and replaced**, a dangling link from a removed install is republished instead of trusted, and a missing build returns the expected path rather than a published lie.

`tests/rrf.test.ts` (29 tests, added in 0.7.0) covers the fusion and the diagnostics: RRF arithmetic (consensus beats a single high rank, no invented ranks, per-view de-duplication, determinism, weighting), that every generated `ftsViews()` MATCH expression is actually accepted by SQLite, that the fused search keeps snippets, structured filters, tag filters and the requested `limit`, and that it rescues a distinguishing title term that homogeneous content buries. `diagnose()` is tested for perfect recall, retrieval-vs-ranking classification, worst-first miss ordering, several expected ids per query, unusable entries, writing nothing, and surviving a store reopen. `scripts/measure-search.mjs` is the acceptance gate: it builds 5000 homogeneous records twice — once with a distinct symptom per record and once with vocabulary deliberately diluted — compares the shipped ranking against the pre-0.7.0 single-query bm25, prints per-query ranks, and exits non-zero on any regression.

## 12. Troubleshooting: `MCP error -32000: Connection closed`

The provider-level message (`Failed to add <provider> MCP server 'memory-flash'`) means the stdio server process died **before** answering `initialize`. It says nothing about the memory database or about the agent. The server itself is the thing to test, and it is testable without a provider:

```bash
# 1. Does the entry the agents actually spawn still exist?
ls -l ~/.paseo/plugins/memory-flash/mcp-server.js

# 2. Does it answer the handshake?
node ~/.paseo/plugins/memory-flash/mcp-server.js   # expects JSON-RPC on stdin, logs to stderr

# 3. What did the plugin resolve, and did it publish?
paseo plugin logs memory-flash | grep "MCP entry\|MCP injected"
```

Two distinct causes have produced this exact message on this machine:

| Cause | Signature | Fix |
| ----- | --------- | --- |
| Entry resolved to the data directory instead of the install (pre-0.5.x) | `MCP injected:` line names `~/.paseo/plugins/memory-flash/mcp-server.js` as a *missing* file; the path has no `dist/` in it | fixed by `resolveMcpEntry` reading `plugins.<id>.path` from `config.json` |
| Entry pointed into a per-revision install directory that a plugin update deleted (0.6.0 → 0.7.0) | the agent's stored `mcpServers["memory-flash"].args[0]` contains a `<uuid>` that no longer exists in `~/.paseo/plugins/memory-flash/`; node exits with `Cannot find module …` before the handshake | fixed in 0.7.1 by publishing a revision-independent entry path; agents created *before* the fix must be recreated once |

`scripts/e2e-entry-resolution.mjs` automates exactly this: it installs a revision, resolves the entry through the real `server/mcp-launch.ts`, completes a full JSON-RPC handshake, then deletes the revision, installs another one, and re-runs the handshake **against the path the first resolution produced** — the agent's situation. Run against the pre-0.7.1 resolver it fails with `Cannot find module …/rev-a/.../mcp-server.js`, which is the production error.

## 13. Troubleshooting: `No tool named "memory-flash_memory_save" is currently available` (0.8.0)

Symptom: an agent that used `memory-flash_*` tools earlier in the same session suddenly
reports, for every one of them:

```text
No tool named "memory-flash_memory_save" is currently available. Please use a tool from the available tool list.
```

That sentence is OpenCode's own tool-call validation (it appears verbatim in the
`opencode` binary), and it means the tool was **absent from the tool set of that
request** — not that the MCP server answered badly. The server is healthy in this case:
its `tools/list` still returns all nine tools.

Root cause (measured on this machine, 2026-10-09): Paseo injects MCP servers into an
OpenCode agent's session through OpenCode's runtime API (`PUT /api/experimental/mcp/:server`),
and that registration belongs to OpenCode's in-memory, per-directory *location services*.
OpenCode evicts an idle location, which drops the runtime-registered server and its
tools; Paseo re-registers only while a session is being created, so an agent that is
still open across the eviction never gets them back. Evidence trail:

| Time (UTC) | Evidence |
| ---------- | -------- |
| 10:08:05 | OpenCode log: `location services evicted directory=/DISK1/projects/centurion` |
| 10:30:54 | `location services booted` for the same directory — with an empty runtime MCP set |
| 10:36:39 | Session `ses_ee4e983e7ffe…`: tool `memory-flash_memory_save`, status `error`, the message above |
| 11:50 (measured during the 0.8.0 investigation) | `GET /api/mcp?location[directory]=/DISK1/projects/centurion` answered `{"data": []}` — the registry is empty, not failed, and no `memory-flash` MCP process existed for that directory any more |

The same eviction also explains the mirrored behaviour of the previous day, where the
tools failed and then came back: a *new* session boots the location again and Paseo
re-adds the server on creation.

Fix: register the server in the agent's **config file** (§6). OpenCode re-reads project
and global config every time a location boots, so a config-file entry — and its tools —
come back by themselves after an eviction, and the failure cannot recur. Verified live:
with the exact file the plugin writes (`server/opencode-mcp.ts` output), a freshly booted
location logged `mcp connected server=memory-flash tools=9` and `GET /api/mcp` reported
`{"status":"connected"}` with no runtime registration at all. The plugin deliberately does
not write this file by itself — it changes every OpenCode/Kilo session on the machine —
so it is an explicit per-agent button in the settings screen.

Note that `memory-flash-client`'s HTTP MCP server reaches agents through the same
session-injection path and is exposed to the same eviction.

### 13.1 The session-level entry shadows the live config entry (0.8.2)

After 0.8.0 the config-file entry made a *fresh* session heal itself, yet the same
agent that had been created through Paseo kept failing (measured 2026-10-11). The
reason is the second registration path: at `agent.create` the plugin used to inject a
session-level `memory-flash` entry (`alwaysLoad: true`) into the agent's config, and
that entry lives in the session payload — it is re-registered by Paseo only while a
session is (re-)opened, not when OpenCode boots a location. After an eviction the
config-file server reconnects at location boot, but the session-level entry stays
dead **and still owns the `memory-flash` name**, so the session keeps resolving the
tools through the dead entry and every call fails with the §13 error even though a
healthy connected server exists underneath.

Evidence trail (same long-lived agent, session `ses_ee4e983e7ffe…`):

| Time (UTC) | Evidence |
| ---------- | -------- |
| 08:51:26 | Session re-opened after the daemon restart: `memory-flash` connected **twice** (config + session-level), plus the session-only `bunny-search` |
| ~09:00–10:50 | Location idle past the eviction TTL |
| 10:51:53 | Turn starts; location services boot |
| 10:51:54 | `memory-flash` connected (config file, `tools=9`) — but **only one** connection: `bunny-search` and the session-level `memory-flash` never reconnected |
| 10:52:32, 10:52:41 | `memory-flash_memory_save` → `No tool named … is currently available` — 38 s after the healthy connect |
| 12:22 (diagnostic) | The same agent re-opened via `paseo send` → session-level re-registration on open → `memory_stats` returned real data (76 memories) again |

The healing control: a **fresh session without the session-level entry** (created
via the raw API, config-file registration only) booted a cold location on its first
turn, the server connected ~1 s in, and a tool call later in the *same* turn
succeeded — the location-level config entry is picked up mid-turn, the stale
session-level entry is not.

Fix (0.8.2): the `agent.create` hook now skips the session-level injection for
OpenCode and Kilo whenever their config file carries a **current** registration
(`agentConfigCoversProvider` in `server/opencode-mcp.ts`; stale/missing entries and
every other provider still get the injection as before). The config entry wins on
every dimension — it survives eviction, reconnects at every location boot, and
reaches sessions Paseo never touches — while the injected entry can only shadow it.
Agents created before 0.8.2 still carry the injected entry in their persisted
config; it becomes harmless as soon as the config file is registered (§6) and the
agent is recreated. The skill body also gained a short protocol for the transient
case: the memory base is intact, retry on the next turn, and tell the user which
operations were skipped.

## 14. Limitations and roadmap

Limitations:

- **One memory database per machine.** Remote hosts keep their own file; there is no replication or live federation yet (the registry and probe are the foundation).
- **No embeddings/vector search yet — and the decision is measured, not assumed.** FTS5 (porter + unicode61) covers lexical recall well for code-adjacent memories. Dense retrieval is deferred behind the numerical trigger in [ROADMAP.md](./ROADMAP.md); since 0.16.1 every `memory_diagnose` run reports `ragReadiness` (`measure-more` / `not-yet` / `go`), so "is RAG justified?" is answered from the live database rather than from opinion, and the first run on the real base (2026-12-09, §24.2) returned `not-yet` with 437 records and recall@10 89.4%. `sqlite-vec` remains unusable in `node:sqlite` (extension loading is disabled), so the plan is brute-force cosine over a BLOB column.
- **Attribution is cooperative.** `agent_id`/`changed_by` are set from the MCP caller (or the default setting); MCP does not authenticate callers, so attribution is a convention, not an enforcement boundary.
- **Skill installation is filesystem-level.** It copies `SKILL.md` into well-known directories; agents that keep skills elsewhere need a manual path (visible in the settings screen status list).
- **An agent created before 0.7.1 keeps its old entry path** until it is recreated (see §12). The host does not re-resolve an existing agent's MCP config, so the plugin cannot repair it from inside.
- **Session-injected MCP servers in OpenCode are ephemeral.** A server Paseo adds at runtime disappears when OpenCode evicts the idle directory; since 0.9.4 the session-open hook re-contributes it at every reopen and the *Repair memory tools* action (§18.5) forces that reopen, so the gap is now one click wide instead of lasting until the agent is recreated. Between an eviction and the next reopen the tools can still be absent (§13); the config-file registration (§6) remains the only path that survives eviction with no reopen at all.

Roadmap:

1. **Cross-host memory federation** — the HTTP transport and `memory-flash-client` already give every machine a connection to one memory host; what is still missing is fan-out across several hosts from a single client, merging results with host labels and a write-through target.
2. **Vector recall** — local embeddings fused with FTS5 by RRF, gated by the `ragReadiness` check (0.16.1): it only starts once the live base holds 1000+ records, 40+ control queries show recall@10 below 85%, and every miss is a retrieval failure rather than a ranking failure. Until then the gate says `not-yet`/`measure-more` and names the failing condition.
3. **Timeline surfacing** — post a plugin timeline item when a delegated agent finishes memory maintenance (`agent.turn_ended` hook + timeline renderer).
4. **More transports** — real `tcp` and `relay` implementations behind the existing registry.

### Plans, and the check behind each one (0.16.1)

A plan without a check is an intention. This table is the honest state of every
open item in this file and in [MCP-STDIO-PLAN.md](./MCP-STDIO-PLAN.md):

| Plan | State | Check / evidence |
| --- | --- | --- |
| Export, import, backup (§8) | **designed only**, no code | none — the archive format is a specification; nothing validates it yet |
| Dense retrieval / RAG (§14, ROADMAP) | deferred by a numeric trigger | **`memory_diagnose` → `ragReadiness`** (0.16.1) evaluates the trigger and names the failing condition; `scripts/measure-search.mjs` guards the FTS ranking against regressions |
| Cross-host federation (§14) | not implemented | none |
| Timeline surfacing on `agent.turn_ended` (§14) | not implemented | none |
| `tcp` / `relay` remote transports (§7) | registry stubs | none — only SSH is implemented and probed |
| MCP-STDIO-PLAN phases 2–6 | plan only (memory-flash half shipped in 0.15.1) | the gate, Pi registration and skill targets are covered by `daemon-gate`, `pi-mcp` and `hosts-skill` tests |
| RAG effectiveness itself | baseline measured on the live base 2026-12-09 (ROADMAP: recall@10 89.4% realistic, 46.8% no-shared-vocabulary, verdict `not-yet`) | the gate decides *whether* to build it; once built, the same `memory_diagnose` control set becomes the before/after acceptance run (the ROADMAP rule) |

Nothing in this table is claimed as done elsewhere in the documentation. A future
release that implements one of these rows must move it out of this table and
attach the acceptance numbers.

## 15. Paseo 0.11.0 pass (historical, 2026-10-06)

Compatibility with the 0.11.0 prerelease (`v0.11.0-beta.5`, verified 2026-10-06)
is established: the SDK diff `@getpaseo/plugin@0.10.1 → 0.11.0-beta.5` is purely
additive for every API this plugin uses; `npm run typecheck` and `npm test`
(14 suites, 149 tests) pass against the 0.11.0 SDK; the real host compiler
(`compilePlugin` from 0.11.0-beta.5) bundles the plugin with SDK 0.11.0 and with
the faithful 0.10.1 lockfile; the manifest's `requirements.paseo >=0.10.0`
passes `assertPluginCompatibility` for a 0.11.0-beta.5 daemon and app; a live Git
install on an isolated 0.11.0-beta.5 daemon reached status `running`, the
`agent.create` hook logged `MCP injected`, `paseo plugin update --all` reported
`current`, a reload kept the stable MCP entry path valid (§12), and
`memory-flash.stats` answered over the wire. No code changes are required for
0.11.0.

**Status of the three items below (kept as the historical record):** item 1
(host-managed process execution) is **not adopted** — the probe still uses
`node:child_process`, which works on the Linux target. Item 2 (screen/sidebar
migration) was **done in 0.8.3** (§16.2). Item 3 (`agent.closed`) is **not
implemented**; the handoff remains a skill obligation, not a host event.

The following new 0.11.0 capabilities are relevant to this plugin. **They are
planned for implementation after the stable Paseo 0.11.0 release, on request:**

1. **Host-managed process execution** — `spawnProcess`, `execCommand` and
   `terminateProcess` from `@getpaseo/plugin/server` (new in 0.11.0) replace the
   `node:child_process` usage in `server/mcp-probe.ts` (the live spawn/initialize
   probe behind the Cline status check) and `server/remote-hosts.ts`, moving
   process lifecycle under the host and adding correct launching of Windows
   `.cmd`/`.bat` commands.
2. **Screen/sidebar modernization** — migrate the deprecated `addSurface` /
   `addSidebarItem` / `openSurface` (used in `index.client.tsx`) to `addScreen` /
   `addSidebarHeaderItem` / `openScreen`; ~~the host's compatibility shims are
   scheduled for removal after **2027-03-29**.~~ **Superseded by §16.2: done in
   0.8.3, and the 2027-03-29 date was wrong — no removal marker exists on these
   shims in 0.12.0 (§16.1).** `PluginScreenProps.params` would
   let a deep link open the management surface on an exact memory (from search
   results, the history tab or a Command Center item), `PluginScreenTitle` can
   derive the header from it, and `SidebarRow` / `SidebarSeparator` /
   `addSidebarFooterItem` reorganize the kind/tag chip rows into host-native
   multi-row headers and footers.
3. **`agent.closed` lifecycle event** — new hook payload
   (`"agent.closed": { agent: PluginHookAgent }`). The agent skill mandates
   "always a handoff at the end of a session"; the hook gives the plugin a
   deterministic moment to trigger or record that handoff when an agent closes,
   and it is the natural foundation for roadmap item 3 (timeline surfacing of
   maintenance results).

## 16. Paseo 0.12.0 — spec conformance (2026-10-21)

Audited and migrated against the stable `0.12.0` release (2026-10-19).
Release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.12.0>.
The general spec rules (screen/sidebar API, `requirements.paseo` semantics,
ID charset, the `client/web.ts` DOM-global rule, manifest fields) are spelled
out in bunny-search §13; this section records what is specific to Memory
Flash.

### 16.1 What 0.12.0 changed for this plugin

| Check | Result |
| --- | --- |
| SDK diff `@getpaseo/plugin@0.10.1 → 0.12.0` | **Additive only** for the API surface used here. `0.11.0 → 0.12.0` client declarations (`client/contracts.d.ts`, `client/ui.d.ts`) are byte-identical, so the migrated API is 0.11.0-compatible and `requirements.paseo` is `>=0.11.0`, not `>=0.12.0`. |
| Deprecated client members | `addSurface`, `addSidebarItem` (+ `PluginSidebarContribution`), `openSurface` remain in 0.12.0 with `@deprecated` JSDoc and **no removal version**. The shipped 0.12.0 app bundle still implements them as shims over `addScreen` / the header-item registry / `openScreen`. |
| **Correction: the "2027-03-29" removal date** | §15.2 and the old README stated the shims were "scheduled for removal after **2027-03-29**". **That is wrong for 0.12.0.** Grepping the 0.12.0 server package and the shipped app bundle, `2027-03-29` appears only on `COMPAT(codexFastPreference)` and `COMPAT(pluginProviderLaunch)` — unrelated to plugin screens. The surface/sidebar shims carry no COMPAT marker, no date, and the SDK tags carry no removal version. §15.2 is marked superseded. |
| `#7023` — `Could not resolve type dependency` | Directly relevant to §10.1. The 0.5.1 workaround (dropping the `McpStdioServerConfig` type import from `@getpaseo/protocol/agent-types`, deriving the literal with `as const`) was **necessary on ≤0.11** and **is no longer necessary on 0.12**: the compiler now exempts *type-only* `@getpaseo/protocol/*` imports from the plugin-local install, erasing them at compile time. Runtime imports of a non-host-supplied package are still rejected. The workaround is kept — it costs nothing, keeps `npm ci` unnecessary for types, and still works on 0.11. |
| `#6306` | `paseo plugin reload` no longer fails with a 60-second timeout while a reload is still running. Relevant: this plugin documents `paseo plugin reload` (§12) and its stable MCP-entry path must survive a reload. |
| `#6760` | `providers.waitForReady` no longer throws in plugins on the mobile app. Not used by this plugin. |
| Other 0.12.0 plugin fixes | `#6690`/`#7253` (timeline-plugin prompt rendering in the outline and Find), `#7110` (Escape closes an open plugin preview before stopping the agent), `#7270` (follow-ups to a plugin ACP agent), `#7341` (late-loading composer pills). None apply: this plugin renders no timeline items, no composer pills, no ACP agent. |
| `PluginSurfaceProps` | Not deprecated — still the settings-screen prop type, so `client/settings-screen.tsx` keeps it. Only the management screen moved to `PluginScreenProps`. |
| Manifest | `requirements.paseo` `>=0.10.0` → `>=0.11.0`. `mcp.entry` (`dist/mcp-server.js`) and the `[[\"npm\",\"ci\"],[\"npm\",\"run\",\"bundle\"]]` build step are unchanged and still required — the MCP server is a **runtime** bundle, not a type import, so `#7023` does not apply to it. |
| `node:sqlite` requirement | Unchanged: Node ≥ 24.20 on the daemon host. 0.12.0 does not alter this. |

### 16.2 Migration performed (version 0.8.2 → 0.8.3)

`index.client.tsx`:

| Before | After |
| --- | --- |
| `client.addSurface(SURFACE_ID, MemorySurface)` | `client.addScreen({ id, title: "Memory Flash", Component })` |
| `client.addSidebarItem({ id, title, icon, surface })` | `client.addSidebarHeaderItem({ id, title, Component })` rendering `<SidebarRow icon="Database" active onPress>` |
| `onSelect({ openSurface })` ×2 (global + workspace Command Center items) | `onSelect({ openScreen })` → `openScreen({ screenId })` |

`client/memory-surface.tsx`: `PluginSurfaceProps` → `PluginScreenProps`.

`client/use-host-typography.ts` now calls `readHostTypography()` from the new
`client/web.ts` (gated on `Platform.OS === "web"`, `null` on native) instead
of reading `globalThis.localStorage` itself — see §16.3.

`package.json`: `@getpaseo/plugin` `0.10.1` → `0.12.0`, version `0.8.2` → `0.8.3`.
`paseo-plugin.json`: `requirements.paseo` `>=0.10.0` → `>=0.11.0`.

Deliberately **not** changed: `server/mcp-probe.ts` and `server/remote-hosts.ts`
still use `node:child_process` (§15.1 `spawnProcess` adoption is a server
behavior change needing its own test pass), and no `agent.closed` hook was
added (§15.3 — new functionality).

### 16.3 The 0.12.0 cross-platform audit

The 0.12.0 client audit flags a DOM global (`window`, `document`,
`localStorage`, `navigator`, `location`) in any `client/` module other than
`client/web.ts` as a bug, and forbids HTML elements, `className` and `onClick`.

| Target | Result |
| --- | --- |
| `client/use-host-typography.ts` | **was a violation** (read `globalThis.localStorage` directly) → **fixed** by the new `client/web.ts` |
| Rest of `client/` | clean. Two raw regex hits are prose inside UI strings — `"…every detected agent location."` and `info="…Bearer <key>…"`. A word-boundary check for DOM identifiers used as **code** finds none. |
| HTML elements / `className` / `onClick` in `client/` | none — React Native only |
| `"DOM"` in `lib`, `/// <reference lib="dom" />` | none — `tsconfig.json` uses `"lib": ["ES2023"]` |
| `shared/host-fonts.ts` | takes the storage object as a **parameter**; never reaches for a global — which is what lets `client/web.ts` be the only accessor |

The `client/web.ts` home no longer exists: 0.19.1 deleted the module together with the page-store read,
because Paseo 0.21.1 hands the scaled sizes to the component as `theme.fontSize`
(`typographyFromHostSizes` in `shared/host-fonts.ts`). No `client/` module names a DOM global today.

### 16.4 Verification (2026-10-21, this machine)

| Check | Result |
| --- | --- |
| `npm install` with `@getpaseo/plugin@0.12.0` | exit 0; lockfile updated |
| `npm run typecheck` | **exit 0** |
| `npm test` | **15 suites / 166 tests pass** — includes the real-process stdio MCP e2e, the live HTTP endpoint suite driving the server with `fetch`, the API-key suites, the registration suites for Cline/Cursor/Codex/OpenCode/Kilo and the probe suite |
| `npm run bundle` → `dist/mcp-server.js` | written, exit 0 |
| 0.12.0 client audit (DOM globals outside `client/web.ts`, HTML, `className`, `onClick`) | **clean** |
| `"DOM"` / `reference lib="dom"` | clean |
| Remaining deprecated registrations in `client/` | **none** |
| Contribution ID charset | conforms (`memory-flash`, `memory-flash-settings`, `open-memory-flash`, `open-memory-flash-workspace`) |
| `requirements.paseo` | `>=0.11.0` — matches the APIs actually used |
| Live install on a running 0.12.0 daemon | **PASS** — installed from the working tree into an isolated 0.12.0 daemon (scratch home, production config untouched): status `running`, `Plugin ready` in the log, `memory.db` created on startup, no errors. The real 0.12.0 host compiler (`compilePlugin`) built the client entry; the compiled bundle contains the new API and **zero** legacy registrations. `paseo plugin reload memory-flash` exits 0 and the plugin restarts cleanly (the 0.12.0 #6306 fix). |

### 16.5 Not adopted (from §15; 0.12.0 changes none of them)

1. **Host-managed processes** (`spawnProcess`/`terminateProcess` in
   `server/mcp-probe.ts`, `server/remote-hosts.ts`) — available since 0.11.0,
   still a server-behavior change; `node:child_process` remains legal under
   `server/`.
2. **Deep links through `PluginScreenProps.params`** (open on an exact memory,
   `PluginScreenTitle` deriving the header) plus `SidebarRow`/`SidebarSeparator`
   chip grouping and an `addSidebarFooterItem` quick entry — this is the
   substantive remaining §15.2 item and would be new functionality.
3. **`agent.closed` lifecycle event** — the handoff trigger. Still new
   functionality.

Version `0.8.2` → `0.8.3` (existing-registration migration + a real audit
fix, no new capability → last digit), annotated tag `memory-flash@0.8.3`.

## 18. Paseo 0.14.0 — compatibility pass (2026-10-29)

Audited against the stable `0.14.0` release (2026-10-29).
Release notes: <https://github.com/getpaseo/paseo/releases/tag/v0.14.0>.
The repository-wide inventory of what 0.14.0 adds and deprecates is in the
root [README](../README.md#paseo-0140--new-and-deprecated-sdk-surface-2026-10-29);
this section records what is specific to memory-flash.

**Result: compatible, no code change was required for 0.14.0 and no
deprecated API exists in the plugin.** The version still moved — `0.8.3 →
0.8.4` — because that same commit strengthened the agent skill (§18.4), which
is a change to shipped plugin behaviour and therefore a `PATCH` bump under the
versioning rule, not a 0.14.0 finding.

A second release, **`0.9.4`**, then implemented every recommendation from
§18.2 on the new 0.14.0 surface: the `agent.session_open` injection, the
"repair memory tools" action, the attached read-only `memory_flash_recall`
tool and the MCP `instructions` field. That is new functionality, so the
minor digit moved (`0.8.4 → 0.9.4`). Design, decision matrix and evidence:
§18.5.

### 18.1 What 0.14.0 changed for this plugin

| Check | Result |
| --- | --- |
| Client SDK surface | `@getpaseo/plugin`'s **entire `dist/client/` tree is byte-identical** across that step (`diff -rq` between the two npm tarballs reports changes only under `dist/server/` plus `package.json`). Every registration this plugin makes (`addScreen`, `addSidebarHeaderItem`, `addSettingsScreen`, `addCommandCenterItem` ×2) is therefore unchanged. |
| `@deprecated` list | **Byte-identical across that step** — 0.14.0 adds no new deprecation. The plugin already avoids every one of them (it never used `client/react-native`, `addSurface`, `addSidebarItem`, `openSurface`, `SettingsGroup`, panel `context`/`agentId`). |
| Hooks used | `server.before("agent.create")` only. `PluginLifecycleRegistration.on`/`before` — the API this plugin uses — is unchanged and not deprecated in 0.14.0. |
| New hook `agent.session_open` | **Additive.** `PluginBeforeRequests["agent.session_open"]` now carries `title`/`labels` (read-only), plus **editable** `tools: AgentToolDefinition[]` and `mcpServers` maps, per plugin and per open (`create`/`resume`/`refresh`/`import`, `purpose` `interactive`/`history`). The installed 0.14.0 daemon dispatches it from `runtime.js` exactly this way. **Used since 0.9.4** — both maps are written by the hook (§18.2, §18.5). |
| `server.addHook("agent.open.before")` | **Documented but absent in 0.14.0.** The deployed hooks page says `addHook` "is available from Paseo 0.14", yet neither `@getpaseo/plugin@0.14.0` nor the extracted 0.14.0 host (`grep -r addHook` over the installed `app.asar`'s `@getpaseo/**`) contains it; the host keys hooks through `loaded.hooks.before` with the name `agent.session_open`. Use `before("agent.session_open")` today, `addHook` only once the SDK actually ships it. |
| `agent.turn_ended` `timeline` (always empty) | Not applicable — the plugin registers no turn hooks. |
| `SettingsGroup`, panel `context`/`agentId`, `CreateAgentRequestOptions.git`/`worktreeName` | None used; the plugin creates no agent and contributes no panel. |
| Client audit (DOM globals outside `client/web.ts`) | Still clean — §16.3's fix holds. |
| Manifest | Passes the real 0.14.0 `readPluginManifest` (`mcp` stripped by the host, as always). |
| `requirements.paseo` | Stays `>=0.11.0`: 0.14.0 adds no API this plugin uses, and the floor is the API promise, not the newest host tested (§16). |
| Install-time build | Unchanged: `[["npm", "ci"], ["npm", "run", "bundle"]]`. |
| Host behaviour worth knowing | 0.14.0 **releases an idle agent runtime after one hour and resumes the saved session on the next prompt** — a *session reopen*, i.e. exactly the position where §18.2.1's hook would re-inject the MCP server. It is also the same class of reopen behind the documented tool-loss symptom in §13. |

### 18.2 The 0.14.0 surface — recommendations, all implemented in 0.9.4

What follows is the reasoning recorded during the 0.14.0 compatibility pass,
kept because it explains the shape of the code that now implements it (§18.5).

1. **Move MCP injection to `before("agent.session_open")` — the fix for §13.**
   The original plugin injected `config.mcpServers["memory-flash"]` only in
   `before("agent.create")`, i.e. into the agent's **saved** config. A server
   that leaves that saved config (OpenCode's per-directory eviction, §6/§13)
   never comes back while the agent lives, which is the documented failure
   `No tool named "memory-flash_memory_save" is currently available`.
   `agent.session_open` re-runs on `create` **and** `resume`/`refresh`/
   `import`, and its `mcpServers` map is re-derived on every open — so an
   injection there survives eviction and reaches **already created** agents
   (0.14.0 marks open sessions stale when a plugin starts declaring the hook,
   and reopens them before the next prompt).
   **The one trap:** that map must not contain a name that collides with a
   *saved* server — a collision **fails the session open** — and `purpose:
   "history"` opens ignore these servers.
   **As implemented (0.9.4):** not a migration but a two-layer scheme —
   §4's `agent.create` hook keeps writing the saved config (it is what makes a
   *fresh* location boot with the server), while the session-open hook
   contributes the same server **only when the saved configuration does not
   already carry that name** (`server/session-open.ts`). The saved set is
   read from the daemon's own agent record (`server/agent-record.ts`),
   because neither the hook nor the SDK can see it; every unreadable or
   unknown state resolves to "do not inject", so the hook can never break an
   open. memory-flash-client implements the same scheme identically.
2. **A one-click "repair memory tools" action via `agents.ref(id).reload()`.**
   The new SDK method reopens the provider session with current configuration,
   rerunning session-open hooks, and returns the refreshed snapshot. It turns
   §13's "restart/recreate the agent" advice into a button on the Memory
   Screen next to the existing diagnostics — the cheapest possible answer to
   the most common support case in this plugin's docs.
   **As implemented (0.9.4):** the `memory-flash.agent-reload` RPC plus the
   Command Center item *"Repair memory tools (reopen this agent's session)"*
   (`context: "agent"`), which throws the host-visible error when the reload
   is refused, so a failed repair is never silent.
3. **`defineAgentTool` for targeted, MCP-free memory tools.**
   `defineAgentTool({ name, description, input: zodSchema, execute })` from
   `@getpaseo/plugin/server`, attached in `agent.session_open` via
   `request.tools`, delivers a tool to one selected agent (by `agentId`,
   `provider`, `workspaceId` or `labels`) through Paseo's own tool transport.
   Two concrete uses: a **read-only `memory_recall`** (search + get) for
   harnesses where stdio MCP is unreliable — Cline still never spawns the
   session server (§6) — and a tool backing the existing *delegate memory
   maintenance* action.
   **As implemented (0.9.4):** only the first one, as the attached
   `memory_flash_recall` tool (`server/agent-tools.ts`) — deliberately
   read-only, so an agent can never write through two transports with two
   different authorisation models. The maintenance-delegate tool stays a
   documented idea: it needs a write path with MCP-equivalent attribution,
   which a read-only attachment cannot give.
4. **MCP `instructions` in `initialize`.** Both transports answer
   `initialize` with `protocolVersion`/`capabilities`/`serverInfo` and no
   `instructions`. Two sentences ("search before you start, write while you
   work, always hand off") reach the clients that surface server
   instructions.
   **As implemented (0.9.4):** the stdio JSON-RPC handler and the HTTP
   endpoint now return `instructions` (`server/mcp-jsonrpc.ts`) carrying the
   same mandatory-tone protocol the skill and tool descriptions use. Harness
   support still varies, which is why it is an addition rather than a
   replacement for the skill.

### 18.3 Verification (2026-10-29, this machine)

| Check | Result |
| --- | --- |
| SDK installation | `npm install --no-save --package-lock=false @getpaseo/plugin@0.14.0 @getpaseo/client@0.14.0 @getpaseo/protocol@0.14.0` — **`package.json`/`package-lock.json` untouched**; the pin stays `0.12.0` on purpose (the host supplies the runtime SDK, no code needed a 0.14.0 API, and a pin bump would be a code change with its own version bump). |
| `npm run typecheck` (`tsc --noEmit`) against 0.14.0 | **exit 0** (before and after the §18.4 skill change). |
| `npm test` (with `pretest` rebuilding `dist/mcp-server.js`) | **15 suites / 166 tests pass** against 0.14.0, including the real-process stdio MCP e2e, the handshake-survives-an-update suite and the live HTTP endpoint suite. |
| Real 0.14.0 host compiler (`compileDirectoryPlugin` + `readPluginManifest` taken from the installed `/opt/Paseo/resources/app.asar`) | **Manifest accepted; both entries compile, no boundary errors**; string scan of both bundles finds **zero** deprecated calls. Re-run after the §18.4 edits: same result. |
| Live on a 0.14.0 daemon | **PASS** — this machine's daemon reports `daemonVersion "0.14.0"` and the plugin is `running` from its git source with `[memory-flash] MCP entry: … (exists)` and `[paseo] Plugin ready` in `~/.paseo/daemon.log`, no plugin or contribution errors. |
| Post-check cleanup | SDKs restored to `0.12.0`; `git status` shows only this pass's intended files. |

### 18.4 `0.8.4` — the agent recommendation strengthened

The compatibility finding required no code, but this release ships one
deliberate change: the plugin tells agents **more forcefully** to use it.
Three surfaces were strengthened, all of them text an agent reads:

1. **Skill frontmatter `description`** (the line an agent sees when it decides
   whether the skill applies): now opens with "treat it as **mandatory, not
   optional**: a non-trivial task starts with a search and ends with a
   handoff", keeps the 2-4-query requirement, states that a bugfix is saved
   *the moment it is fixed, never at the end of the session*, and adds
   "if you skipped one of these steps, name it in your final answer to the
   user instead of staying silent".
2. **New `## The non-negotiable baseline` section**, placed before §1: the four
   steps (search before first edit / save the bugfix immediately / save
   decisions and corrections when they happen / leave a handoff before
   stopping) as a numbered checklist declared part of the definition of a
   *finished* task, plus explicit anti-shortcut rules — one empty query is not
   a search, a failed tool call does not cancel the handoff, a skipped step
   must be named in the final answer.
3. **MCP tool descriptions** (`memory_save`, `memory_search`, `memory_handoff`)
   — the text an agent reads in its tool list on every turn — now say
   *mandatory first step*, *call it the moment the fix exists*, and *required
   before you stop, on success as well as on failure*.

The body stays a protocol, as §5 requires: nothing was softened, the additions
only make the previously implicit bar explicit and checkable. Tests assert
presence of tool names and key phrases, not exact wording, so the rewrite was
covered by the existing 166 tests rather than needing new ones.

### 18.5 `0.9.4` — the 0.14.0 features implemented

New functionality on the surface §18.2 described, so the minor digit moved
(`0.8.4 → 0.9.4`). Four additions, all of them re-deriving their contribution
on every session open rather than persisting anything:

**1. `agent.session_open` injection (`index.server.ts`, `server/session-open.ts`,
`server/agent-record.ts`).** The hook contributes two things per open:

- the **stdio MCP server** (`mcpServers[serverName]`, `alwaysLoad: true`) —
  only when *all* of the following hold, so that a contribution can never
  abort the open:
  - `injectIntoAgents` is on and `purpose !== "history"`;
  - `reason !== "create"` — creation belongs to the `agent.create` hook,
    whose write the record has not caught up with yet;
  - the provider does **not** already get the server from its config file
    (`agentConfigCoversProvider`, §13.1 — the config entry wins and a
    session-level one would shadow it);
  - the agent's saved configuration **does not contain that name** — the
    collision rule from §18.2.1, checked against the record the daemon
    persists at `$PASEO_HOME/agents/<workspace>/<agentId>.json`;
  - the provider reports `capabilities.supportsMcpServers === true`, since a
    provider without MCP support aborts the open as well.
  Every failure mode — record missing/unrecorded, snapshot unavailable,
  capabilities unknown — resolves to *skip*, never to *throw*: the worst case
  is the plugin doing nothing, exactly its pre-0.9.4 behaviour.
- the **attached read-only `memory_flash_recall` tool** (`request.tools`) —
  unconditional whenever `injectIntoAgents` is on and `purpose !== "history"`.
  It is re-derived each open, never persisted, and cannot collide with an
  MCP server, so an agent that receives no server still gets memory. That
  asymmetry is deliberate: it is what makes the hook safe for providers
  whose saved config is unreadable.

The decision matrix is a pure function (`decideSessionOpen`) so all of the
above is unit-tested without a daemon; the hook body only gathers facts.

**2. "Repair memory tools" (`memory-flash.agent-reload` + Command Center
item).** `agents.ref(id).reload()` reopens the provider session with its
current configuration, which reruns `agent.session_open` and re-registers
everything above. The Command Center item runs in `context: "agent"`, so the
selected agent id is the host's, not a guess; a refused reload (`null` from
`reload()`, or a throw) surfaces as an error toast instead of silence.

**3. MCP `instructions` in `initialize` (`server/mcp-jsonrpc.ts`).** The
stdio and HTTP transports both answer `initialize` with an `instructions`
string — the same mandatory-tone protocol as the skill ("search before the
first edit, save the bugfix the moment it exists, hand off before you
stop"). Returned to clients that surface it; ignored by the rest.

**4. Not done on purpose:** no write-capable attached tool (two write
transports with different attribution models would be a footgun), and no
change to the config-file registration button of §6 — it is still the only
eviction-proof path.

Verification (2026-10-29, this machine):

| Check | Result |
| --- | --- |
| `npm run typecheck` | **exit 0** |
| `npm test` (pretest rebuilds `dist/mcp-server.js`) | **16 suites / 192 tests pass** — the new `tests/agent-hooks.test.ts` covers the decision matrix, the record reader, the attached tool, the reload RPC and the `initialize` instructions |
| `@getpaseo/plugin` | `0.14.0` (the pin moved from `0.12.0` in this release: `agent.session_open`, `defineAgentTool` and `reload()` are 0.14.0 API, and `requirements.paseo` now states `>=0.14.0` accordingly) |

## 19. Paseo 0.15.0 — shared OpenCode service: graceful degradation (0.11.4)

The 0.15.0 host (#7435, "Reuse running OpenCode v2 services") lets the
`opencode` provider connect to an already running OpenCode v2 service instead
of owning one, and refuses any agent that carries custom MCP servers on such a
service:
`Custom OpenCode MCP servers or process environment require an isolated server
and cannot be used with a shared OpenCode service.`
The rule was read out of the installed host (`@getpaseo/server`,
`agent/providers/opencode/v2/`):

- `requiresDedicatedV2Server(config, launch)` is true as soon as
  `Object.keys(config.mcpServers ?? {}).length > 0` — i.e. for every agent this
  plugin injects into;
- `V2Runtime.acquire()` calls `assertSharedConfiguration()` whenever
  `selectOpenCodeService()` returns a selection other than `owned`, and that is
  where the error is thrown;
- `selectOpenCodeService()` returns `explicit` when `PASEO_OPENCODE_SERVER_URL`
  is set, otherwise it reads `$XDG_STATE_HOME/opencode/service.json` (default
  `~/.local/state/opencode/service.json`, shape `{version,url,pid,password?}`)
  and returns `discovered` for a `2.x` version at least `2.0.10` whose URL
  points at this host.

Consequence for this plugin: on such a host the injection *is* the failure — an
injected server makes agent creation fail (`Failed to create agent: Custom
OpenCode MCP servers …`) and every reopen of an already created agent fail the
same way. The interaction was reproduced and controlled in the bunny-search
0.15.0 pass; this plugin implements the plugin-side mitigation.

### 19.1 Implementation

`server/opencode-service.ts` reproduces the selection rule from local files and
returns `{shared, detail, path}`; `sharedOpenCodeMcpBlock(provider, service)`
turns that into a block reason **only for `opencode`** (no other provider goes
through `V2Runtime`).

The environment is read the way the host reads it: `agents.providers.opencode.env`
from `$PASEO_HOME/config.json` is overlaid on the daemon's `process.env`, so a
`PASEO_OPENCODE_SERVER_URL` or `XDG_STATE_HOME` set in Paseo's provider settings
wins over the shell — the same values `V2Runtime` would use. `readProviderConfigEnv()`
tolerates a missing or malformed config (empty map) and ignores non-string
values; `XDG_STATE_HOME` keeps the host's `??` semantics (a set-but-empty value
counts as set). The hooks call `sharedOpenCodeMcpBlockFor(provider)`, which reads
that map and skips the filesystem entirely for non-`opencode` providers.

There are two call sites:

- **`agent.create`** — after the config-file cover check, the hook returns the
  request untouched when the block applies, so the saved configuration never
  gains an MCP entry that would make creation impossible. Log:
  `agent.create injection skipped for opencode: shared OpenCode service …`.
- **`agent.session_open`** — the block reason is an input of `decideSessionOpen`
  (`openCodeMcpBlock`) and short-circuits into the existing "no MCP" branch,
  which yields `injectMcp: false, attachTool: true`: the read-only
  `memory_flash_recall` tool takes over as the read path, exactly as it does for
  a provider without MCP support. The capability probe is skipped when the block
  applies, because no MCP contribution is possible on that open anyway.

Ordering inside the decision is deliberate: the config-file cover check comes
first, because **config registration is the real fix on such a host**. OpenCode
loads the plugin's server from its own config file, so Paseo sees no custom MCP
server and the dedicated-server rule never fires — full tool set, no
degradation. The log line names that path when it applies.

### 19.2 Trade-offs and limitations

- **The pid check replaces the host's HTTP probe.** The host probes the
  discovered URL before choosing `discovered`; the plugin reads the recorded
  `pid` and checks liveness with `kill(pid, 0)` instead of making a request from
  a lifecycle hook. A `service.json` left behind by a crashed service is
  correctly ignored; a live pid whose service no longer answers still counts as
  shared. The cost is a degraded open (recall tool only), never a failed one.
- **Detection is per open, not cached.** One `readFile` per hook call; the file
  is written by OpenCode itself and can appear or disappear between opens.
- **Agents created earlier keep their saved entries.** They carry `mcpServers`
  in the daemon's agent record, so on a machine that later acquires a shared
  service they cannot open until that entry is gone. A lifecycle hook cannot
  rewrite a saved config; the practical remedies are registering OpenCode's
  config file first (which makes the entry unnecessary) or recreating the agent.
- **Scope.** Only `opencode` is affected, and only this plugin's own
  contributions are withheld; another plugin's MCP server still triggers the
  host rule.
- bunny-search records the same fix as a recommendation (§16.4 there) and does
  not implement it yet.

### 19.3 Verification (2026-11-15, this machine)

| Check | Result |
| --- | --- |
| `npm run typecheck` | exit 0 |
| `npm test` | **18 suites / 223 tests pass** — `tests/opencode-service.test.ts` (host version rule, explicit URL, discovery file with live/dead pid, remote host, corrupt file, `XDG_STATE_HOME` resolution, decision branch; plus `agents.providers.opencode.env` parsing, both provider overrides and their precedence over the daemon env) and five wiring tests in `tests/agent-hooks.test.ts` (create skipped for opencode, other providers unaffected, session open degrades to the recall tool, and both settings overrides honoured through `$PASEO_HOME/config.json`) |
| Host rule source | extracted from the installed `0.15.0` `app.asar` (`v2/service-selection.js`, `v2/runtime.js`): the version predicate, the file path and the local-host check are copied from it |

Version `0.10.4 → 0.11.4` (new capability: the OpenCode guard → second digit),
annotated tag `memory-flash@0.11.4`.
`0.11.5` extends the guard to Paseo's own provider settings: it reads
`agents.providers.opencode.env` from `$PASEO_HOME/config.json` and overlays it on
`process.env` exactly as `V2Runtime` does, so a URL or `XDG_STATE_HOME` set in
the Paseo UI is honoured (patch bump, tag `memory-flash@0.11.5`).

## 20. Paseo 0.16.0 / 0.16.1 — compatibility pass (2026-11-17, 0.12.5)

Verified against the stable **0.16.0** (2026-11-16) and **0.16.1** (2026-11-17)
releases. Source is unchanged; only the SDK pin moved (`^0.14.0` → `^0.16.1`) and
one test fixture had to follow a widened type.

### 20.1 What the two releases change for plugins

- **Breaking:** `agent.turn.after.timeline` is removed (it always returned an
  empty list). The replacement is
  `timeline.refetch({ direction: "tail", limit: 1, wholeTurns: true })` plus
  filtering by `event.turnId`. This plugin has **zero** references to the field —
  it reads agent records and the store, never the turn timeline — so nothing was
  migrated.
- **`agent.open.before` is stricter:** a hook may change only `env`, `tools` and
  `mcpServers`; metadata and the new `background` flag travel in dedicated return
  fields. The plugin does not use that hook: it writes *saved* MCP config in
  `agent.create` and contributes launch-only servers plus the recall tool in
  `agent.session_open`.
- **`PluginHookAgent` grew required `background: boolean` and
  `metadata: Record<string, JsonValue>`.** This was the single compile break in
  the repository: `tests/agent-hooks.test.ts` builds a fake `AgentToolContext`
  agent, and the literal had to gain both fields. No production type or runtime
  path was affected.
- **New surface (unused so far):** plugin subscriptions (live server → panel
  events, binary frames included), composer controls (prompt/attachments/model/
  metadata), background agents with `backgroundWork` in snapshots and the
  `background` hook flag, agent and workspace metadata, concurrent plugin
  startup, and `PASEO_WORKSPACE_ID` in every agent's environment.
- **0.16.1** is a fixes-only release (Claude bypass approvals, touch sizing, a
  Claude token-refresh race, OpenCode question dismissal, plugin installs through
  npm registry mirrors). Nothing in it touches this plugin; it is verified because
  it is what the host runs.

### 20.2 Verification

| Check | Result |
| --- | --- |
| SDK installed at `^0.16.1` in both plugin directories | `npm install` exit 0 |
| `npm run typecheck` | originally `TS2739` in one test fixture; exit 0 after adding the two fields. Plugin sources compiled untouched |
| `npm test` (rebuilds the MCP bundle first) | **18 suites / 223 tests** pass |
| Deprecated SDK surface (`addSurface`, `addSidebarItem`, `openSurface`, panel `context`, `SettingsGroup`, `react-native` entry, `useRevealedText`) | none used |
| `legacy` / removed symbols from the 0.16.0 notes | none used |
| Live host 0.16.1 | updated, `running`; `MCP entry: …`, `session_open …` and injection lines unchanged |

The declared floor stays `requirements.paseo >=0.14.0`: everything the plugin
calls at runtime is 0.14.0 API, and the SDK is a dev-only dependency — its types
are erased from the shipped client/server entries.

### 20.3 Recommended next steps (all implemented in 0.13.6/0.13.7 — kept as the design record)

Ordered by value per unit of work. Each one is a separate change with its own
version bump; none is required for 0.16.0 compatibility.

1. **Subscriptions for a self-refreshing screen (highest value).**
   Today `client/memory-surface.tsx` loads once on mount and after an explicit
   action: a memory written by an agent through MCP, or by another window, leaves
   the visible list stale until the user reopens the screen. A
   `memory-flash.changes` subscription (0.16.0) with a monotonic revision from
   the store — bumped in `create`/`update`/`delete`/`restore` — would let the
   surface refetch on an event, with no polling and no new dependency. Server:
   one `handle()` with a push on store change and cleanup on `signal`; client: a
   hook that bumps `reloadKey`. Cost: small; needs a test for event ordering and
   for the abort path.
2. **Composer item: "Save as memory" and "Insert memory".**
   `addComposerItem` (0.16.0) puts a control inside the composer with access to
   `composer.prompt` and `insertText`. Two actions fit naturally: save the
   current draft as a `note`/`procedure` memory (with the workspace as project),
   and search memory and insert `#id title` as a citation. This is the shortest
   path from "the agent learned something" to "it is remembered" without leaving
   the composer. Cost: medium (one component plus two RPC calls that already
   exist).
3. **Background agents for delegated maintenance.**
   `delegateTask` sends a prompt to an existing visible agent, so a maintenance
   run occupies a tab and is easy to confuse with real work. 0.16.0 can create an
   agent with `background: true`, which keeps it out of tabs, lists and
   notifications; `backgroundWork.count` then gives the screen a truthful "N
   maintenance agents running" line. Cost: medium; needs a fallback for hosts
   without background agents (`capabilities.backgroundAgents`).
4. **Agent metadata as a provenance marker.**
   0.16.0 stores plugin metadata on agents (`agent.open.before` return value or
   create request). Writing `memory-flash.lastHandoffId` / `memoryCount` at
   session open would let the repair action and a future sidebar badge show which
   agent last handed off, without another table. Cost: small, but it must respect
   the 0.16.0 rule that hooks may not return the whole request.
5. **`PASEO_WORKSPACE_ID` as the project default.**
   The MCP server currently derives a project from the agent's cwd path. 0.16.0
   passes the workspace id in the environment, which is stable across worktrees
   and renames; using it as the default (still overridable per call) removes a
   class of duplicate-project memories. Cost: small; needs a migration note
   because existing rows keep the path-derived project.

Not recommended: binary RPC/event payloads (nothing here is binary) and
concurrent plugin startup (host-side behaviour that needs no plugin change).

### 20.4 Update-path defect found during live verification (0.12.6)

Updating the plugin on the live 0.16.1 host exposed a real bug unrelated to the
SDK: the stable MCP path (`$PASEO_HOME/plugins/memory-flash/mcp-server.js`) was a
**symlink** into `plugins/memory-flash/<revision>/checkout/memory-flash/dist/`.
The update starts the new plugin instance — which republishes the link — and then
deletes the old revision directory, so the link ended up pointing at nothing.
Every agent whose saved config holds that path then failed to spawn the server
(`MCP error -32000: Connection closed`) until the plugin restarted again. On this
machine the link was dangling right after `paseo plugin update`.

Since 0.12.6 the published path is a **copy**: staging file + `rename` (an agent
spawning mid-update sees the old or the new bundle, never a partial one), skipped
when the target is already a regular file with the current size and a not-older
mtime, and a legacy symlink or dangling link is replaced on the next start. The
regression test deletes the revision directory and asserts the published file
still exists and still contains the old bundle before any republish.

Evidence: `npm run typecheck` exit 0; `npm test` **18 suites / 223 tests** pass
(`tests/mcp-launch.test.ts` now asserts a regular file, survival of the revision
deletion, content refresh on a new revision, and repair of a legacy dangling
symlink).

## 21. Paseo 0.16.0 surface adopted (2026-11-17, 0.13.6; provenance fix in 0.13.7)

The 0.16.0 compatibility pass (§20) needed no code. This release goes the other
way and *uses* the new plugin surface. Because the client bundle now imports
`useSubscription` and calls `addComposerItem`, `requirements.paseo` moves from
`>=0.14.0` to **`>=0.16.0`** — an older host lacks those exports and the screen
would fail to mount. On the server side the 0.14.0 hooks (`agent.create`,
`agent.session_open`, `agents.ref().reload()`) remain the base.

### 21.1 Live screen updates — a cross-process change feed

The screen used to load on mount and after an explicit action. The case that
mattered is the one an in-memory emitter cannot see: an agent writes a memory
through its **standalone MCP server**, a different process sharing the same
SQLite file. So the signal lives in the database.

- `memory_changes(seq INTEGER PRIMARY KEY AUTOINCREMENT, kind, memory_id, at)`
  gains one row per mutation (`create`/`update`/`delete`/`reset`; bulk purge
  goes through `delete`). Rows are trimmed to the last 500 every 50 writes — the
  table is a signal, not an audit trail (`memory_history` is that).
- `changesSeq()` is a single indexed `MAX(seq)`. `AUTOINCREMENT` keeps it
  monotonic even after trimming, so a subscriber comparing numbers can never see
  it move backwards.
- `server/changes.ts` (`startChangeFeed`) pushes the current sequence at once,
  then polls every second, stops on `signal` abort, and stops itself if a push
  rejects (a gone subscriber must not accumulate rejected promises).
- The RPC contract `memory-flash.changes` carries only `{ seq }`; the client
  refetches through its normal list/search RPCs, so a filter or a tab cannot go
  stale, and the payload is one integer.
- A failed change-log write never fails the memory write: notification is best
  effort by design.

### 21.2 Composer controls

`addComposerItem` gives a component the `PluginComposer` (prompt, attachments,
model, metadata). `client/composer-item.tsx` implements two actions, both
non-destructive:

- **Remember** — saves the trimmed prompt as a `note` (title from its first
  line, capped at 120 chars) through the existing `memory-flash.save` RPC.
- **Cite** — searches with the draft as the query and inserts `#id title` for
  the best hit via `composer.insertText()`. The agent gets a pointer to the
  stored memory rather than a copy of it.

Both are disabled on an empty prompt and report the outcome in a one-line status
(`Saved #42`, `Cited #7`, `No memory found`).

### 21.3 Delegation, provenance, project defaults

**Background maintenance.** `memory-flash.delegate` gained `background`
(default `false` in the RPC, `true` in the surface). When set, the server reads
the target's provider and directory from a refreshed snapshot and creates a
hidden agent (`background: true`, title `Memory maintenance`, prompt in the
create request). A rejected creation is logged and the task falls back to
`send()` on the chosen agent, with the result's `background` field telling the
caller which path ran; the surface toggles this with one chip.

**Provenance metadata.** One key, replaced wholesale: `memory-flash` =
`{ injected, reason?, server, tool?, at }`. The create hook writes it through
the hook payload's `metadata` field (0.16.0: `agent.create.before` carries
metadata and returns it changed; `agent.open.before` may not return the whole
request). Session opens refresh it with `agents.ref(id).setMetadata()`, which is
also what reaches agents created before this release. A host without
`entityMetadata` rejects that call, so it is fire-and-forget.

0.13.7 fixed the case the first live run exposed: the key was written only when
the open contributed something, so exactly the agents that had *no* memory tools
carried no explanation. The reason is now part of the key on every open — live
record from the 0.16.1 host:

```json
"memory-flash": {
  "injected": false,
  "tool": false,
  "reason": "skipped: config-file registration covers the provider (0.8.2)",
  "at": "2026-11-17T11:27:26.055Z"
}
```

**Stable project default.** `server/workspace-map.ts`:

1. `MEMORY_FLASH_PROJECT` — explicit override (tests, unusual setups);
2. `PASEO_WORKSPACE_ID` → workspace name from
   `$PASEO_HOME/plugins/memory-flash/workspaces.json`, which the plugin writes
   from `paseo.workspaces.list()` at most every five minutes (the MCP server has
   the env var but no API); unknown ids use `workspace-<first 8>`;
3. the current directory's name — the previous behaviour, for agents started
   outside a Paseo workspace.

`memory_save` and `memory_handoff` apply it only when the call names no project,
so explicit values always win and the tool description says where the default
comes from.

### 21.4 Verification

- `npm run typecheck` exit 0; `npm test` **19 suites / 230 tests** pass.
  `tests/change-feed.test.ts` covers the first event, a change, silence, abort,
  a failing push, the store's monotonic sequence across trimming, the map file
  and all three project fallbacks.
- Live host 0.16.1: plugin updated and `running`; the MCP entry handshake still
  returns the nine tools.
- **Workspace map live:** reloading a closed agent ran `agent.session_open` and
  wrote `$PASEO_HOME/plugins/memory-flash/workspaces.json` with the real names
  (`main`, `Create SessionManager plugin for deleting old sessions`, …).
- **Project default live:** the shipped MCP bundle, given that map and
  `PASEO_WORKSPACE_ID=wks_034e6bcd9674b7a3`, stored a `memory_save` without a
  project as `project: "main"` (isolated `PASEO_HOME`, so no real row changed).
- **Provenance live:** the agent record carried the `memory-flash` key with
  `injected: false` and the skip reason quoted above.
- Not exercised live: the subscription event itself (it fires while the screen
  is open), the composer control's rendering, and a background child creation
  (it needs a provider that accepts a provider-only config on this host).

## 22. Paseo 0.17.1 — compatibility pass and the deprecated hook migration (2026-11-22, 0.13.8)

Verified against the stable **0.17.1** release (2026-11-21,
<https://github.com/getpaseo/paseo/releases/tag/v0.17.1>). Verdict: **compatible**;
one live deprecation was found and replaced. Shipped as **0.13.8** (bugfix-level:
no behaviour changes, no new functionality). `requirements.paseo` stays
`>=0.16.0`, the SDK pin moves `^0.16.1` → `^0.17.1`.

### 22.1 What 0.17.1 changed in the plugin SDK

The comparison is `diff -rq` / `diff -u` between the unpacked
`@getpaseo/plugin` tarballs of **0.16.0** (still installed under
`obsidian-bridge/`) and **0.17.1** (installed here). The 0.16.1 patch release
changed no declarations, so the two results are the same.

Files that differ: `dist/client/contracts.d.ts`, `dist/server/contracts.d.ts`,
`dist/server/lifecycle.d.ts`, `dist/server/index.d.ts`, `dist/server/acp.d.ts`,
`dist/server/usage.d.ts`, `dist/server/provider.d.ts` (+ `provider.js`),
`dist/server/usage.js`, `dist/server/acp-internal/connection.js`, and the new
`dist/server/worktree.d.ts` / `worktree.js`. **Every change is additive:**

| New surface | What it gives a plugin |
| ----------- | ---------------------- |
| `navigation.focusHost` + `navigation.supportsFocusHost` | Agent/workspace navigation can select only the destination host in the sidebar; `supportsFocusHost` is the host's opt-in flag (#5574) |
| `registerWorktreeManager` + `PluginWorktree*` / `WorktreeManagerRegistration` | A plugin may own worktree creation, removal and restoration (#10278) |
| `appendSystemPrompt?: string[]` on the `agent.open.before` request | Per-open instructions for one agent, never saved on it (#9781) |
| ACP options: `loadReplayQuietPeriodMs`, `deferTurnOnRunningTools`, `autoAcceptMode`; `AcpRequest`, `catalog()`, `apply()`, `config?`, `command?`, `sessionOpen?`, richer `toolCall` | Provider-author surface only — this plugin registers no provider |
| Usage: `durationSeconds`, `observedAt`, `launch` scope, `provider` on a source | Usage-report authors only |

**No deprecation was added.** The `@deprecated` set in 0.17.1 is identical to
0.16.0's — same lines, same files. The deprecation this pass had to act on is the
one 0.15.0 introduced (below), and both plugins of this pair still carried it.

### 22.2 The deprecated `server.before` calls — replaced

Both lifecycle hooks were registered through the **`@deprecated`** `server.before`
(deprecated in 0.15.0, *removed after 2027-04-30*), and `memory-flash` records
that debt in §19/its compatibility file. They now use `server.addHook`:

| Before | After | Where |
| ------ | ----- | ----- |
| `server.before("agent.create", …)` | `server.addHook("agent.create.before", …)` | `index.server.ts`, the MCP injection hook |
| `server.before("agent.session_open", …)` | `server.addHook("agent.open.before", …)` | `index.server.ts`, the re-derivation hook |

Why it mattered more here than the tag suggests: this plugin's memory wiring is
*entirely* in those two hooks. A host that dropped `before` would not fail
loudly — the agent would simply be created and opened without the MCP server and
without the attached `memory_flash_recall` tool, which is the documented
"No tool named `memory-flash_memory_save`" failure (§13) arriving silently on
every agent at once.

Equivalence was checked in the SDK, not assumed:

- `addHook` is the same lifecycle registration (`createLifecycleRegistration`
  maps both spellings into one registry); the handler receives `{ request }` and
  returns the request or `void`, awaited before the request proceeds.
- Both names are `waits: true` in `pluginHookRegistry`, i.e. the host still
  blocks on them, so the injection cannot race agent creation or session open.
- The hook bodies, gates and returned objects are unchanged apart from the name;
  only the two comments describing the registration changed.
- Test doubles follow the new surface: the fake servers in
  `tests/agent-hooks.test.ts` implement `addHook`, and the suites address
  `agent.create.before` / `agent.open.before`. Nothing else in the fixtures
  changed.

The alternative — staying on `before` until the 2027-04-30 removal — was
rejected: the shim is exactly the kind of thing that disappears in a host minor
release, and this reach is server-side only (no client bundle change), so the
migration is not observable to users.

`requirements.paseo` stays **`>=0.16.0`**, not 0.15.0: the plugin still needs
0.16.0's `useSubscription`, `addComposerItem`, background agents and metadata,
which is the stricter floor. A 0.14.x host cannot run the screen either way.

### 22.3 New 0.17.x surface — recommendations (items 1 and 3 implemented in 0.14.0, §23; item 2 withdrawn, §23.3)

1. **`appendSystemPrompt` in `agent.open.before` — the strongest fit.**
   The one case where memory cannot reach an agent is when the MCP server is
   deliberately withheld (a shared OpenCode v2 service, §19) or supplied by the
   agent's own config file: the agent then has the tools but nothing tells it
   *when* to use them, and the skill is a separate install. Returning one or two
   instructions on the open ("this host has a shared memory base; search it
   before the first edit and save a bugfix when it is fixed") reaches every
   agent, is re-derived per open like the rest of the wiring, is never saved on
   the agent, and needs no file writes. Cost: small (one array built from the
   settings already read in the hook); floor must move to `>=0.17.0` because a
   0.16.x daemon rejects the field. A second-digit release.
2. **`useTabState` for the screen's tab.** `client/memory-surface.tsx` keeps
   `tab` in a plain `useState`, so reopening the screen returns to *Memories*
   and loses a filter context. `useTabState(tab, schema, default)` (available
   since 0.16.0; the 0.17.0 fix #10049 made state hooks work in plugin screens
   and settings) persists it per tab. Cost: small; no floor change.
3. **`focusHost` — only when navigation appears.** The screen has no agent or
   workspace links today, so the option has nothing to attach to; it is recorded
   here for the day a memory row links to the agent that wrote it
   (`PluginNavigableHostProps.navigation.openAgent({ agentId, focusHost })`,
   gated on `supportsFocusHost`).
4. **`registerWorktreeManager` — evaluated and rejected.** Memory is
   workspace-agnostic on purpose (it is shared *across* workspaces, §21); owning
   worktree layout would make one plugin silently redefine how every workspace of
   every project is created. Not a fit, no matter the cost.

Host fixes in 0.17.1 that reach this plugin without code changes: **#10153**
plugin agents reopen after their provider closes the session (the reopen is where
`agent.open.before` re-injects), **#10390** resumed Codex sessions use their
current working directory for configuration and MCP servers (this plugin writes
`~/.codex/config.toml` *and* injects the stdio server), **#10049** plugin screens
use plugin state hooks, **#10187** OpenCode turns no longer stay running when a
shared service stops (the shared-service skip in §19 is unchanged by it: 0.17.1
still refuses custom MCP servers on a shared service).

### 22.4 Verification

- `npm run typecheck` exit 0 against `@getpaseo/plugin@0.17.1`.
- `npm test` **19 suites / 230 tests** pass, with the MCP bundle rebuilt by the
  real `scripts/bundle-mcp-server.mjs` (pretest). Both hook suites exercise the
  new hook names end to end through the `addHook` double.
- `grep` over `*.ts`/`*.tsx` finds no remaining deprecated plugin API: no
  `server.before`, no `server.on` (the only `server.on` hits are Node's HTTP
  server events in `server/http-server.ts`), no `addSurface` / `addSidebarItem` /
  `openSurface` / `SettingsGroup` / `client/react-native` import.
- **Not verified live:** no Paseo daemon is running on this machine, so the
  update path (`paseo plugin update`), a real agent creation, and a real session
  open under 0.17.1 were not exercised. The evidence is the SDK diff, typecheck,
  tests and the unchanged hook contract; the next live session is the first
  end-to-end run of the `addHook` spelling.

## 23. Implementing the 0.17.x recommendations (2026-11-22, 0.14.0)

0.14.0 implements the recommendation from §22.3 that a plugin screen can actually
act on, adds the `focusHost` link the same section deferred, and corrects one item
that Paseo 0.17.1 does not expose to a screen. Feature release (second digit): the
plugin now says *when* to use memory, and a memory row can jump to the agent that
wrote it. `requirements.paseo` moves `>=0.16.0` → **`>=0.17.0`**, because
`appendSystemPrompt` does not exist on a 0.16.x daemon and a session-open result
carrying it fails the open — the same failure mode 0.7.6 fixed for the metadata
field.

### 23.1 Agent instructions via `appendSystemPrompt` (implemented)

The one case where memory reaches an agent but nothing tells it to use the base is
the one this release fixes: a shared OpenCode v2 service or a config-file
registration deliberately withholds the plugin's session-level injection, and the
skill is a separate install. `agent.open.before` may now return
`appendSystemPrompt`, which Paseo appends to that session only and never saves on
the agent.

- `shared/agent-instructions.ts` — the default text and the decision, pure and
  shared with the settings screen. No Node APIs, no imports.
- `shared/settings.ts` — `agentInstructions` (max 2000 characters, default text),
  editable (or empty to switch off) in Settings → Plugins → Memory Flash.
- `index.server.ts` — the session-open hook appends
  `[...(request.appendSystemPrompt ?? []), instruction]`, so instructions the host
  already carries are preserved.

The instruction is appended only when this open leaves the agent with the **full
memory server**:

| Open state | Instruction |
| --- | --- |
| This open injects `memory-flash` | appended |
| The saved configuration already carries it (host launches it) | appended |
| `agentConfigCoversProvider` — the agent's own config file carries it (0.8.2) | appended |
| Recall-only: the attached read-only `memory_flash_recall` instead of the server | **none** — the tool cannot write, so "save a bugfix" would name an ability the agent lacks |
| `purpose: "history"` | none — the open never runs a turn |
| `injectIntoAgents` off | none — a gated-off agent gets no advertised tools |

The default text uses a `{server}` placeholder rather than bare tool names:
Paseo exposes an MCP tool as `<server>_<tool>`, so the instruction renders
`<mcpServerName>_memory_search`, `…_memory_save` and `…_memory_handoff` from the
same `mcpServerName` the hook registers the server under (0.14.1). A renamed
server therefore produces instructions that name the tools the agent really has;
a template without the placeholder is left as written. It is appended per open,
never persisted, and costs no file write.

### 23.2 `focusHost` on memory rows (implemented)

`client/memory-surface.tsx` adds an **Open agent** action to every memory that
carries an `agentId`. It calls
`navigation.openAgent({ agentId, focusHost: true })` when the client advertises
`navigation.supportsFocusHost` (#5574) and omits the option otherwise, so an older
client simply opens the agent. The action is hidden when the client has no
`openAgent` at all — the same degradation rule the SDK documents for
`PluginNavigableHostProps.navigation`.

### 23.3 `useTabState` on the screen — not possible in 0.17.1 (correction)

The §22.3 item 2 recommendation (persist the screen's active tab) is withdrawn:
the 0.17.1 client API does not expose tab state to a plugin **screen**.

- `addScreen` receives `PluginScreenProps`, which is `PluginHostProps` (theme,
  host, layout) + `params` + the optional `navigation` object. There is no `tab`.
- `useTabState(tab, schema, defaultState)` takes a `PluginTab` (`state`,
  `setState`, `setModified`), and `PluginTab` appears only on
  `PluginPanelProps` — i.e. `addWorkspacePanel` / `addAgentPanel` / file panels.

So state persistence is available to panels, not screens. Converting Memory Flash
from a global screen into a workspace panel to obtain it would change the plugin's
model (memory is shared across workspaces, §21) for a convenience the 0.17.0
#10049 fix does not extend this far; the tab stays in plain `useState`. Should
Paseo add `tab` to `PluginScreenProps`, `useTabState` is a drop-in change with no
floor move.

### 23.4 `registerWorktreeManager` — still rejected

Unchanged from §22.3 item 4: memory is workspace-agnostic on purpose, so owning
worktree layout would make one plugin silently redefine how every workspace of
every project is created.

### 23.5 Verification

- `npm run typecheck` exit 0 against `@getpaseo/plugin@0.17.1`.
- `npm test` **20 suites / 239 tests** pass (MCP bundle rebuilt by the real
  `scripts/bundle-mcp-server.mjs`). New `tests/agent-instructions.test.ts` covers
  rendering, the empty setting and the six-row decision matrix;
  `tests/agent-hooks.test.ts` asserts the appended array on a real hook run, its
  absence for a recall-only open and for an empty setting, and that a saved server
  still gets the instruction.
- `server/settings-file.ts` carries the new field so the parsed object still
  matches `MemoryFlashSettings`; the spawned MCP server does not read it.
- **Not verified live:** no Paseo daemon is running, so the real
  `appendSystemPrompt` round trip (daemon accepting the field into a session), the
  **Open agent** press and the settings input were not exercised. The floor raise
  is the protective part: a 0.16.x host cannot load the plugin at all.

### 23.6 0.14.1 — tool names carry the server prefix

The 0.14.0 text named `memory_search`, `memory_save` and `memory_handoff` as bare
tools. Paseo exposes an MCP tool as `<server>_<tool>` (the documented failure
message is `No tool named "memory-flash_memory_save" is currently available`), so
those names existed only if the server happened to be called `memory`. The
default now uses `{server}` and `renderAgentInstructions(template, serverName)`
substitutes the configured `mcpServerName` — the same value the hook passes to
`decideSessionOpen` and to the MCP config key, so the instruction cannot drift
from the registered name. A user template without the placeholder is left alone.
Verification: typecheck exit 0, **20 suites / 241 tests**; the new cases render a
renamed server (`team-memory_memory_save`), assert no bare `memory_save` remains,
and the hook test compares the returned array against the rendered default.

## 24. 0.16.1 — diagnostics that can see ranking failures, and the RAG gate

Feature release (0.15.1 → 0.16.1), issued in lock-step with `memory-flash-client`
0.16.1: from this release both plugins carry the same version number. The review
behind it found one measurement bug, one unhandled network input and two pieces of
write amplification; the new capability is the check that answers whether dense
retrieval (RAG) is worth building.

### 24.1 `memory_diagnose` could never report a ranking failure (bug)

The probe requested as many results as the largest cutoff (`limit = 50`), so every
retrieved answer was by definition inside the top 50. `failure` therefore only
ever became `"not-retrieved"` or `"none"`, and `rankingFailures` was always zero —
the exact distinction the tool was built to expose. It now probes to
`DEFAULT_PROBE_DEPTH = 100` (the store's maximum limit) while reporting the same
cutoffs, so an answer found at rank 51–100 is `"ranked-too-low"`, and
`poolCeiling` is the deepest rank at which the answer was still found. The
docstring of `poolCeiling` said the opposite of what the code computed and was
corrected with it.

### 24.2 `ragReadiness` — the RAG decision is a check, not an opinion

`server/rag-gate.ts` evaluates the ROADMAP trigger over the diagnosis and returns
`go`, `not-yet` or `measure-more` plus every failed condition:

| Condition | Threshold | Why |
| --- | --- | --- |
| Control queries | ≥ 40 | recall@k over fewer queries is noise |
| Records | ≥ 1000 | below that the measured relative gain is worth less than the dependency |
| recall@10 | < 85% | above that hybrid FTS5 plus the write protocol is adequate |
| Misses | retrieval failures only | a ranking failure is cheaper to fix by re-ranking than by adding embeddings |

Both surfaces carry it: the `memory_diagnose` MCP tool returns a `ragReadiness`
object and appends one line to `summary`; the `memory-flash.search-diagnose` RPC
returns the same object (schema in `shared/memories.ts`). The gate is pure and
unit-tested (`tests/rag-gate.test.ts`), including the cases that must say *no* and
the unmeasured-recall case, which is `not-yet` rather than a silent zero. The RAG
*implementation* remains deferred; what shipped is the measurement that decides
it. The read-only HTTP scope already allows `memory_diagnose`, so a remote client
can run the same check.

**Live-base run (2026-12-09, 0.19.0, documentation only).** The trigger was
evaluated on the real database for the first time: a snapshot of
`$PASEO_HOME/plugins/memory-flash/memory.db` with **437 records**, diagnosed
read-only by the shipped `diagnose()` path over 47 control queries built from 47
sampled records of six kinds. Set A (realistic wording): recall@1 40.4%, @5 85.1%,
@10 89.4%, @50 95.7%, pool ceiling 58, 1 retrieval and 1 ranking failure. Set B
(same records, no shared vocabulary): recall@10 46.8%, 8 retrieval and 7 ranking
failures. The gate says `not-yet` for three numeric reasons — 437 < 1000 records,
recall@10 above 85% on realistic wording, and misses that are not retrieval-only.
Method, caveats and the fusion-versus-baseline comparison live in
[ROADMAP.md](./ROADMAP.md#measured-on-the-live-base-2026-12-09); no code changed
and dense retrieval stays deferred.

### 24.3 Review fixes

- **The MCP server announced version `0.1.1`** since the early releases. The
  constant now comes from `shared/version.ts` (`PLUGIN_VERSION`), and
  `tests/version.test.ts` fails if it drifts from `package.json`. `clientInfo` in
  the client plugin had the same defect (`0.1.0`) and the same fix.
- **An unparseable request line crashed the HTTP server.** `new URL(req.url, …)`
  throws for an absolute-form request such as `GET http://[ HTTP/1.1`; the
  exception escaped the server callback and terminated the daemon process — an
  unauthenticated denial of service from the network. It now answers `400` and the
  server keeps serving (`tests/http-server.test.ts`).
- **The 413 response raced its own socket teardown.** The body limit destroyed the
  request before the response was written; the response now goes first, then the
  request is destroyed.
- **`last_used_at` was rewritten on every authenticated request.** A remote agent
  searching through an API key therefore took the single WAL writer lock for every
  read. The timestamp now refreshes at most once per minute; the audit value stays,
  the write amplification does not (`tests/api-keys.test.ts`).
- **Read-only documentation was stale.** `memory_diagnose` joined
  `READ_ONLY_TOOLS` in 0.7.0, but this file and the README still listed four tools
  for a `read` key. Both now name all five, and the client's remote skill and its
  tool list include `memory_diagnose` too.

### 24.4 Verification

- `npm run typecheck` exit 0.
- `npm test` **24 suites / 272 tests** pass, with the MCP bundle rebuilt by the
  real `scripts/bundle-mcp-server.mjs` (pretest).
- New: `tests/rag-gate.test.ts` (every decision branch), `tests/version.test.ts`
  (constant vs `package.json`, and the reported `SERVER_VERSION`), the deep-probe
  ranking case in `tests/rrf.test.ts`, the malformed-request-line and 413-order
  cases in `tests/http-server.test.ts`, and the `last_used_at` throttle case in
  `tests/api-keys.test.ts`.
- **Not verified live:** no Paseo daemon was running, so the HTTP endpoint and a
  real remote client were not exercised; the new `ragReadiness` is covered by unit
  tests and by the existing diagnose tests only.

## 25. 0.18.1 — code review: opt-out label, notifications, integrity (2026-12-06)

Everything here came out of the requested top-down review of the plugin against Paseo 0.19.2, and the
new tests immediately found one more defect (§25.8). The release adds surface, so the minor digit moved
(0.17.1 → 0.18.1); `requirements.paseo` stays `>=0.17.0` because the single 0.18 API is feature-detected.

### 25.1 Per-agent opt-out — `memory-flash: off`

`injectIntoAgents` is one switch for the whole host, and some agents must stay without memory while the
rest keep it: an audit agent, a sandboxed experiment, an agent whose MCP configuration another tool owns.
Paseo passes every session open the agent's labels, so `shared/agent-labels.ts` reads the label
`memory-flash` and treats `off`, `false`, `no`, `0`, `disable`, `disabled`, `none` (trimmed,
case-insensitive value) as "leave this agent alone": nothing is contributed, no tool is attached and no
instruction is appended. The key is matched exactly — `Memory-Flash` or `memoryflash` reads as "on" — so a
typo cannot switch memory off for everyone, and an unlabelled agent always behaves exactly as before.

### 25.2 What a label cannot do

The label is read at *open* time, when the plugin can only add launch-only servers and tools; it cannot
edit the agent's saved configuration. An agent created while `injectIntoAgents` was on therefore still
carries the saved `memory-flash` server after it is labelled, and the server still launches. The label is
complete for agents created without a saved entry (before the plugin was installed, or created while
injection was off) and for every launch-only contribution. To remove a saved server, recreate the agent
with the label in place or clear `mcpServers["memory-flash"]` in its config.

### 25.3 Delegated maintenance is announced

`memory-flash.delegate` with `background: true` starts a hidden maintenance agent. Nothing in the UI told
the user it finished or failed, and a maintenance task is exactly the kind of work nobody watches. The
ids of the agents this plugin created are tracked in a set, and `agent.turn.after` reports the outcome
through `server.notifications.send` (Paseo 0.18) — `Memory maintenance finished` or
`Memory maintenance failed` with the error message, both opening the agent. A `canceled` turn is removed
from the set without a notification (the user cancelled it on purpose). The sink is looked up
defensively, so a 0.17 host without the notification API keeps working.

### 25.4 The capability answer comes with the request (0.19.1)

The open hook has to know whether the provider can carry an MCP server. Until 0.19.0 the host answered
that only from an agent snapshot, so the plugin asked on every open and `server/capability-cache.ts`
kept the answer for ten minutes. Paseo 0.21.1 delivers the answer as `request.capabilities.mcpServers`,
so the round trip and the cache module are gone: `index.server.ts` passes the field to
`decideSessionOpen`, and the decision matrix in `server/session-open.ts` is unchanged.

### 25.5 A memory write is one transaction

Creating a memory is four statements: the row, its tags, a history revision and a change-feed event.
Without a transaction a failure between them left a row with no tags or a history entry for a revision
that never appeared. `create`, `update`, `delete` and `reset` now run inside `BEGIN IMMEDIATE … COMMIT`
with `ROLLBACK` on any throw, and `withWriteRetry` retries the whole unit, not half of it. `BEGIN IMMEDIATE`
also takes the write lock up front, so contention with another agent process surfaces on the first
statement. The row is read back after the commit, so the write lock is never held through a read.

### 25.6 MCP 2025-06-18: structured results and the revision header

- Every tool result carries `structuredContent` beside the unchanged text block when the result is a JSON
  object (an array or a scalar stays text-only, since the field is defined for objects). No `outputSchema`
  is declared yet, so nothing is promised about the shape; a client that ignores the field sees the same
  response as before.
- The Streamable HTTP transport requires the client to send `MCP-Protocol-Version` after `initialize` and
  the server to refuse a revision it does not implement. `McpHttpServer` now answers `400` with a JSON-RPC
  error for a revision outside 2024-11-05 / 2025-03-26 / 2025-06-18 and logs the rejection. An absent
  header is still accepted, so an older client keeps working.

### 25.7 Host layout drift is visible

`readSavedMcpServers` reads a host-internal path (`$PASEO_HOME/agents/<workspace>/<agent>.json`) and fails
safe: an unreadable record means "do not inject". If a future daemon moved that storage, every open would
degrade to the recall tool and the only trace would be one `agent record not found on disk` line per open.
`agentsRootLooksUnused()` distinguishes "this agent's record is not written yet" (the root holds other
workspaces) from "this layout is not the one we read" (no root, or no workspace directory at all), and the
first such miss on a non-`create` open logs one explicit warning with the consequence.

### 25.8 A defect the new tests found

The notification test called `memory-flash.delegate` with the raw object, as a host that does not apply
the zod defaults would: `input.memoryIds.length` threw
`Cannot read properties of undefined (reading 'length')` and the handler answered `ok: false` for a valid
request. The handler now defaults `memoryIds` locally instead of trusting the host, so a direct call and
an older host both work.

## 26. Paseo 0.20.0 — compatibility pass and transport hardening (2026-12-07, 0.18.2)

Patch release in lock-step with `memory-flash-client` 0.18.2. The host floor stays `>=0.17.0`; no
RPC name, MCP tool name, settings key or database schema changed.

### 26.1 The 0.20.0 declaration diff

`@getpaseo/plugin` 0.19.2 → 0.20.0 touches twelve declaration files and adds **no new
`@deprecated` mark** — the set stays at the same eighteen members the plugin already avoids. Every
symbol the plugin compiles against kept its shape, so nothing had to migrate. The additions are
plugin actions and keybindings (`addAction` / `addKeybinding` / `useActionScope` /
`useActionHandler` / `<Shortcut>`), composer pill items, `params` zod schemas plus `identity(params)`
tab coalescing and `tab.setTitle` for panels, `minWidth`, `<AgentChat>` / `<HtmlFrame>`, Command
Center action rows and sub-lists, `PluginScreenProps.openScreen`, `terminateProcessWith`,
`isWrapperLaunch` and `usage.report`. None of them is needed by this plugin today: it renders a
screen, a settings section, a composer control and three Command Center items — no panel — and it
opens no external URL. Two *behaviours* changed rather than signatures: `openExternalUrl` now
applies the unified link policy (`javascript:` / `data:` / `file:` are blocked), and agent MCP tools
now enforce caller lineage, cross-provider mode ceilings and a reserved `paseo.*` label namespace.
Neither reaches this plugin: it opens no link, writes no label, and registers no agent MCP tool.

### 26.2 The crash the review found in the shared dispatcher

`handleJsonRpcRequest` is the single entry point of both transports, and it received whatever
`JSON.parse` produced — never a shape check. The default branch ends with

```ts
if (request.method.startsWith("notifications/")) return null;
```

so a payload of `null`, `["{…}"]` (a JSON-RPC batch, which MCP does not use), `42`, or an object
without `method` threw `TypeError: Cannot read properties of null (reading 'method')`. The throw
escaped two different places:

* **HTTP** — the request callback of `http.createServer`. Node treats an exception thrown there as
  uncaught, so an authenticated `POST /mcp` with any of those bodies **killed the daemon** (and the
  plugin, and every agent turn in flight with it).
* **stdio** — the `process.stdin.on("data")` handler of the bundled MCP server, so a harness that
  sent one malformed line **killed the memory server process** for that agent.

`isJsonRpcRequest()` now validates the payload (`typeof value === "object"`, not `null`, not an
array, `method` a non-empty string) and both dispatchers — the serving one and the Paseo-down gate —
answer `invalidRequest()` (`-32600`, id `null`) instead. The HTTP transport validates the parsed body
before `dispatch`, so the answer carries a JSON-RPC shape and the socket is not dropped. The
dispatcher itself is additionally wrapped in `try/catch` in the HTTP transport: an unexpected throw
becomes `-32603 Internal error` with the message logged, never an uncaught exception. Tool failures
are unchanged — they stay `isError` MCP results, which is what an agent has to read.

### 26.3 The unbounded stdio buffer

Both stdio loops (`main` and `serveUnavailable`) appended every chunk to a `buffer` string and only
consumed it at `\n`. Nothing capped the pending line, so a client that wrote a long run of bytes
without ever sending a newline — a truncated request, a binary stream, a broken harness — made the
process grow until it was killed. The framing now lives in `server/stdio-framing.ts`:

* one message per line, blank lines skipped (unchanged);
* past `MAX_LINE_LENGTH` (8 MiB characters, far beyond any real tool call) the rest of that line is
  dropped, `onOverflow` reports the size once, and the client receives `-32600` naming the limit;
* the next newline resumes normal service, so one oversized message cannot wedge the connection.

### 26.4 A bounded auth-failure map

`AuthFailureRateLimiter` keys its window by source address and only deleted an entry when that
address finally authenticated successfully. On a wildcard bind (`httpHost: 0.0.0.0`, the documented
remote-access setup) the map is fed by whatever reaches the port, so a scanner that only fails — or
a hostile network filling the connection table — grew it without bound. Past 1024 tracked addresses
the stale entries are dropped before the new failure is counted; the ordinary path is still one map
lookup.

### 26.5 Verification

`npm run typecheck` exit 0 against SDK 0.20.0, `npm test` 26 files / 296 tests (0.18.1: 25 / 286).
New coverage: `tests/jsonrpc-guard.test.ts` (nine invalid payload shapes against both dispatchers,
recovery of the next valid request, framing including a 1 MiB legitimate tool call and a line that
never ends) and two cases in `tests/http-server.test.ts` (the endpoint answers `-32600` to `null`,
`[]`, a method-less object and `42`, and still answers `ping` afterwards). `dist/mcp-server.js` was
rebuilt. Not verified: a live remote MCP client sending a malformed body to the running endpoint —
the daemon on this host is 0.20.0 and the plugin is `running`, but the pathological payloads were
exercised in-process, not over the network.

## 27. 0.19.0 — version-only lock-step release (2026-12-07)

The two plugins ship one version number, so memory-flash-client's 0.19.0 (the memory screen became a
workspace panel — [client §25](../memory-flash-client/__doc.md)) moves this plugin to 0.19.0 as well.
Nothing on the host side moved: the MCP tools, the HTTP endpoint, the RPCs, the settings, the SQLite
schema and both transports are byte-for-byte the same code as 0.18.2, and `requirements.paseo` stays
`>=0.17.0` — panel `params` schemas, `identity`, `tab.setTitle`, `minWidth` and `workspaceLayout` are
client-entry surfaces, and this plugin has no client entry.

The only artifact that changes is `dist/mcp-server.js`, rebuilt because it embeds `PLUGIN_VERSION`
(now `0.19.0`, which is what the bundled server reports in `initialize`'s `serverInfo` and in
`memory-flash.status`). `tests/version.test.ts` pins the constant to `package.json`.

Verification is the full suite again, not a spot check: `npm run bundle` exit 0, `npm run typecheck`
exit 0 against SDK 0.20.0, `npm test` 26 files / **296 tests** — the same numbers as 0.18.2, which is
the expected result for a release with no behavioural change.

## 28. 0.20.3 — note compaction, and the agent's initiative (2026-12-14)

Compaction is the answer to one measured shape of the base: a topic that grows into
dozens of small notes. The analysis, the cost model and the acceptance gates are in
[COMPACTION-PLAN.md](./COMPACTION-PLAN.md); this section records what was built, why the
agent holds the trigger, and what the top-down review found.

### 28.1 The mechanism

Schema **v4** adds one nullable column, `memories.superseded_by` (`NULL` = live). No new
table, no new index on text, no change to the FTS5 triggers — the row text never changes,
only its visibility. A `v3` database gets the column with `ALTER TABLE` guarded by
`PRAGMA table_info`, so a half-applied migration cannot fail; a fresh database creates it
with the table and records version `4` directly.

`store.compact()` does five things in one `BEGIN IMMEDIATE` transaction: validate the
sources, insert the consolidated note (tagged `compacted` as well as the topic tags), set
`superseded_by` on every live source, write the `create` revision of the note, and append
change-log rows. A source that was already compacted is skipped and reported, not
re-pointed; fewer than two live sources is an error, because a one-row summary costs more
than it saves. `store.uncompact()` clears those pointers and deletes the note, again in one
transaction, and it refuses (returns `deleted: false`) when nothing points at the id, so a
mistaken undo cannot delete an ordinary memory.

Search hides superseded rows (`m.superseded_by IS NULL`), and that line is the feature: a
summary that leaves its forty sources in the ranking makes search *worse*. The filter is
shared by both search paths through `searchFilters()`, which `countMatches()` reuses, so
the page and the hint it reports can never describe different sets. The surface browser
(`store.list()`) deliberately does not filter — it is the maintenance view of the whole
base — and the client shows a "superseded by #N" badge instead of hiding the row.

`memory_get` follows the chain through `resolveSuperseded()` (depth 5, a cycle is a
readable error), so an id quoted in a document or another note still reaches the current
content, and the answer says which id it was asked for and where it went.

### 28.2 Why the agent holds the trigger, not the server

A server-side rule ("compact when a tag reaches N rows") spends tokens on topics nobody
asks about and produces summaries that rot unread. The trigger therefore sits where the
demand is visible: `memory_search` returns `liveMatches` for the **whole** matching set,
not only the page, and at `COMPACTION_RESULT_THRESHOLD` (8) answers
`compactionCandidate: true` with a hint naming `memory_compact`. The agent decides, because
the agent is the only party that knows whether the topic will be needed again.

The skill makes the rule usable and bounded. Compaction is allowed on the agent's own
initiative when a search it ran showed eight or more live notes on one topic; the agent
must read every source before writing the summary, must skip it when the user asked to
work without compaction, must not compact a one-off topic, and must run `memory_uncompact`
rather than leave a summary that contradicts the base. "Eight or more" is deliberately a
signal, not an order: the hint says so, and an agent that ignores it loses nothing.

### 28.3 Critical regression review, top level down

Each level was read against its callers, not against its own intent.

1. **Plugin entry and tool catalogue.** `MCP_TOOLS` grows to eleven. Every new definition
   carries a description of the rule and of the undo path, because that text is the only
   documentation an agent sees. `memory_clusters` joined `READ_ONLY_TOOLS`, so a
   `read`-scoped HTTP key can measure a topic but cannot compact it; the exact-list
   assertion in `tests/http-server.test.ts` was updated with it, which is what kept the
   scope from silently widening.
2. **MCP dispatch.** `memory_compact` and `memory_uncompact` catch store errors and return
   `isError` results, so a failed compaction is a sentence the agent can read rather than a
   dead transport. `memory_search` now makes a second query (`countMatches`) per call; it
   is one indexed count and it runs only when a search runs.
3. **Store: schema.** The `ALTER` is guarded and the index is `IF NOT EXISTS`, so re-entry
   after a partial upgrade is safe. The FTS trigger fires on `UPDATE OF title, content`
   only, so setting `superseded_by` does not rebuild index rows — checked in the migration
   test, which drops the column, rewinds the version and compacts afterwards.
4. **Store: search.** The visibility clause is added through the same `where` array that
   feeds `whereSql`, `filtersSql` and the LIKE fallback, so no path can miss it.
   `includeSuperseded` is optional in the shared schema on purpose: internal callers that
   predate the field keep the safe default (hide). `searchFilters()` was extracted without
   changing a clause, and the existing search tests pass unchanged.
5. **Store: delete.** The review found a real defect: deleting a consolidated note left its
   sources pointing at a missing id, which hid them from search permanently. `delete()` now
   clears those pointers inside the same transaction, so deleting or purging a summary
   restores its sources; `reset()` needs nothing because the pointers leave with the rows.
6. **Store: compact.** Validation runs before the transaction; the transaction covers the
   insert, the tags, the history row and every pointer, so a failure cannot leave a summary
   with live sources. Source revisions are not bumped — the content did not change — and
   the pointer change is announced on the change feed, so an open surface refreshes.
6. **Skill and instructions.** The new §3 is written as a rule with its own exceptions,
   because an unbounded "compact when wide" instruction is how a base fills with confident
   stale summaries. The front-matter description and the housekeeping list name the new
   tools, and `tests/skill.test.ts` (actually `tests/hosts-skill.test.ts`) keeps the body in
   sync with `MCP_TOOLS`.
7. **Version and artifacts.** `0.19.3 → 0.20.3` (minor digit: new functionality).
   `PLUGIN_VERSION` and `package.json` move together, `dist/mcp-server.js` is rebuilt by
   the bundle step, and the tag is `memory-flash@0.20.3`. `memory-flash-client` moves to
   0.20.3 in the same commit and gets its own tag: the release workflow refuses a version
   that differs from the other plugin's.

Known gaps, stated rather than hidden: the hint counts a whole query, so a broad query
("bug") can mark a candidate that is not one topic — the hint says to compact the ids that
belong to one topic, and the agent reads the rows first. `memory_update` can still edit a
superseded row; the edit is kept but stays hidden. And the feature has not been exercised
by a real agent on the live base: the tests use temporary databases, and the daemon was not
reloaded on this host.

### 28.4 Release failure and its cause (2026-12-14)

The first `memory-flash@0.20.3` run failed in 6 seconds, before `npm ci`. `release-memory-flash.yml`
step *Check the tag against package.json and the client version* compares the tag's version with
both `package.json` files and stops with "memory-flash 0.20.3 and memory-flash-client 0.19.3 must
carry the same version". The plan here was to leave the client at 0.19.3 because nothing it renders or
calls moved, but the workflow — not the documentation — owns that decision, so the client is
versioned 0.20.3 as well (version-only: no RPC, settings key, `connections.json` field, hook payload
or screen changed) and gets its own annotated tag. The fixed tag is the same version, re-pointed at
the new commit, because a release tag is what the workflow builds from and no release was published
from the failed run.

### 28.5 Verification

`npm run typecheck` exit 0; `npm test` **27 files / 308 tests** pass, including the new
`tests/compaction.test.ts` (hiding, resolution, undo, skip-and-refuse, counts, clusters,
v3 → v4 migration, MCP hint, tool errors) and the updated read-scope list. Not verified:
a daemon reload and a real agent compacting a real topic.
