# Obsidian Bridge — technical documentation

Internal design, verified behaviour and the roadmap of the `obsidian-bridge` plugin. User-facing description:
[README.md](./README.md). Research and decisions: [__research.md](./__research.md).

Version covered: **0.22.18**.

## 1. Purpose and scope

Give Paseo agents read access to a human-authored Obsidian knowledge base — documents, plans, recommendations, research —
with note paths and headings as citations, without turning the vault into agent memory and without making an agent consult
it on its own.

The operating contract (`__research.md` §2) is the specification this implementation is judged against:

1. availability is not initiative — the tools are injected so an agent *can* answer a request;
2. every vault access is request-scoped — a turn that does not ask touches nothing;
3. the bridge is a reference for every agent and every workspace, with no per-agent identity or state;
4. writes need an explicitly named target and stay inside one of the configured roles;
5. `memory-flash` keeps its current behaviour and data, and project planning lives in this plugin's `plan_*` tools;
6. no skill is installed automatically; the contract lives in tool descriptions;
7. injection is cheap and inert — no probe, no scan, no env, no cwd change in the open path;
8. read-only is the default posture.

## 2. Architecture

```
obsidian-bridge/
├── index.server.ts          # settings, indexer lifecycle, inert agent.open.before hook, RPC handlers
├── index.client.tsx         # screen, sidebar item, settings screen, ⌘K items
├── shared/
│   ├── settings.ts          # defineSettings schema + runtime subset
│   ├── contracts.ts         # zod value types + plugin RPC contracts (defineRpc)
│   ├── attachments.ts       # composer attachment source + search RPC (0.4.0)
│   ├── citations.ts         # `[[note#heading|title]]` text for the composer control (0.9.11)
│   └── host-fonts.ts        # host Appearance settings parsing (client-safe, copied from memory-flash)
├── server/
│   ├── paths.ts             # $PASEO_HOME, plugin data dir, per-vault index path
│   ├── dirs.ts              # role map (workspace/inbox/out/raw), append-only writer
│   ├── memory.ts            # RSS policy: silent < 2 GB, warning 2–4 GB, never a limit
│   ├── embed/
│   │   ├── local.ts         # @huggingface/transformers provider (e5-small, q8, batch 1)
│   │   ├── query.ts         # lazy query model + idle unload, injectable for tests
│   │   └── job.ts           # spawns/tracks the short-lived embedding process
│   ├── embed-worker.ts      # child entry: writes vectors, exits, returns its memory
│   ├── parse.ts             # frontmatter, headings, chunking, tags, wikilinks, aliases
│   ├── vault.ts             # path safety, walking, include/exclude globs, note reading
│   ├── store.ts             # SQLite schema, FTS5, tags/links/aliases, link resolution, search SQL
│   ├── scan.ts              # one reconciliation pass (shared by indexer and the obsidian_index tool)
│   ├── search.ts            # RRF fusion and token-budgeted packing
│   ├── indexer.ts           # watch + reconcile timer + enrichment lifecycle + status
│   ├── obsidian-api.ts      # optional Local REST API client: probe, fuzzy search, note JSON, open, SSE
│   ├── obsidian-cli.ts      # optional append through the Obsidian CLI when the app is running (0.34.0)
│   ├── vault-settings.ts    # read-only link/new-note settings from .obsidian/ (0.34.0)
│   ├── enrichment.ts        # enrichment lifecycle + fuzzy signal with failure cache
│   ├── plan/
│   │   ├── paths.ts         # planning root + plan-relative path barrier (0.11.11)
│   │   ├── scope.ts         # `plan_scope`: availability, projects, limits (0.11.11)
│   │   ├── tools.ts         # `plan_*` catalogue and dispatch (0.11.11)
│   │   ├── model.ts         # kinds, statuses, transitions, key order (0.11.12)
│   │   ├── frontmatter.ts   # YAML read/write with key order preserved (0.11.12)
│   │   ├── sections.ts      # generated body sections, kept `## Заметки` (0.11.12)
│   │   ├── snapshot.ts      # `<slug>.v<v>.r<r>.md` names and snapshot frontmatter (0.11.12)
│   │   ├── read.ts          # `plan_read`: tree in memory, overview, node context, beeCycle (0.12.11)
│   │   ├── search.ts        # `plan_search`: index narrowed to planRoot + frontmatter filters (0.12.11)
│   │   ├── write.ts         # create/update/status/history, snapshots, journal (0.13.11)
│   │   ├── journal.ts       # append-only `_journal.md` lines (0.13.11)
│   │   ├── links.ts         # `plan_link`: leaf-to-leaf influences (0.14.11)
│   │   ├── incident.ts      # `plan_incident`: blocks/blocks_by in sync both ways (0.14.11)
│   │   ├── goal.ts          # `plan_goal`: create/update/propose (0.14.11)
│   │   ├── growth.ts        # `plan_growth`: progress record on a node or goal (0.14.11)
│   │   ├── ops.ts           # move/archive/approve: op markers, link rewriting (0.15.11)
│   │   ├── restore.ts       # `plan_restore`: snapshot becomes a new revision (0.15.11)
│   │   ├── validate.ts      # `plan_validate`: links, bodies, roots, cycles, operations (0.16.11)
│   │   └── import.ts        # `plan_import`: luck_tree_export → folders, links, YAML (0.16.11)
│   ├── mcp-tools.ts         # tool definitions, directory guide, dispatch
│   ├── mcp-server.ts        # standalone stdio MCP server (bundled to dist/mcp-server.js)
│   ├── mcp-launch.ts        # node + dist/mcp-server.js resolution
│   ├── mcp-stable.ts        # stable bundle copy + healing older saved entries (0.9.11)
│   ├── injection.ts         # per-agent injection marker in agent metadata (0.9.11)
│   ├── write-gate.ts        # shared readOnly/maxWriteChars refusal (0.13.11)
│   ├── settings-file.ts     # settings reader for the spawned server (file + env, no zod)
│   ├── settings-mirror.ts   # atomic write of the mirror file
│   ├── agent-record.ts      # best-effort read of an agent's saved mcpServers
│   ├── session-open.ts      # pure injection decision
│   └── agent-tools.ts       # attached fallback tools (defineAgentTool)
├── client/
│   ├── surface.tsx          # knowledge-base screen
│   ├── workspace-panel.tsx  # compact tab: status, search, preview, open in Obsidian
│   ├── composer-item.tsx    # "insert note links for this prompt" control (0.9.11)
│   ├── settings-screen.tsx  # every setting, validated in place
│   ├── use-host-typography.ts  # theme.fontSize → the plugin's font scale
│   └── mono-text.ts         # data-pmono marker for code text (0.32.3)
└── scripts/bundle-mcp-server.mjs
```

### Data flow

1. **Vault → index (plugin process).** `VaultIndexer` scans the vault at startup (only when `vaultPath` is set), watches it
   with a debounced `fs.watch`, and reconciles every `reconcileMinutes` for events a watcher can miss. Since 0.21.15 a
   directory event, a delete or a path inside `_archive`/`__history` also triggers a debounced reconciliation, because a
   per-file flush cannot know which rows a folder rename removed.
2. **Index → agent (agent process).** An agent spawns `dist/mcp-server.js`; each tool call opens the vault's SQLite file,
   answers, and closes it. Note bodies are re-read from disk, so a note is never quoted from a stale index.
3. **Index → UI (plugin process).** The screen, workspace tab, attachment picker and settings screen call plugin RPCs;
   only the plugin process touches the indexer.
4. **Optional Obsidian enrichment.** The plugin process probes the Local REST API once per configuration, follows vault
   events when it answers, and the MCP process adds Obsidian's fuzzy search to retrieval when it is reachable. No note text
   leaves the machine: the API is a loopback service in the same vault.
5. **Settings → MCP bundle.** The host owns the settings store; the plugin mirrors it to
   `$PASEO_HOME/plugins/obsidian-bridge/settings.json` on startup and on every change (atomic temp file + rename), because
   the spawned server cannot use the plugin API.

### Why the index lives outside the vault

`$PASEO_HOME/plugins/obsidian-bridge/vaults/<vaultId>/index.db`, keyed by a 12-hex SHA-1 of the vault path. It never
pollutes the note tree, never syncs, survives plugin updates, and deleting it only costs a rescan.

## 3. Index

Schema (SQLite, WAL, `busy_timeout = 5000` so the plugin and agent processes can share the file):

| Table | Contents |
| --- | --- |
| `notes` | path, title, folder, mtime, size, hash, frontmatter JSON, word count, indexed_at |
| `chunks` | note path, ordinal, heading path, text, callout type (`SCHEMA_VERSION` 3, 0.10.11) |
| `chunks_fts` | FTS5 over chunk text + heading, `rowid` = `chunks.id` |
| `notes_fts` | FTS5 over title + aliases, `rowid` = `notes.rowid` |
| `tags` | (path, tag, source) |
| `aliases` | (path, alias) from `aliases:`/`alias:` |
| `links` | source, raw target, resolved target, alias, anchor, kind (`link`/`embed`) |
| `embeddings` | chunk id, note path, model id, dimension, text hash, vector BLOB (0.3.0) |
| `meta` | schema version, tokenizer, last scan timestamp |

Deliberately no triggers: `upsertNote`/`deleteNote` maintain the FTS rows explicitly, which keeps the "delete everything for
this path, then reinsert" step atomic inside one transaction and avoids stale FTS entries after a rename.

Tokenizer: `unicode61 remove_diacritics 2`, or `porter unicode61 remove_diacritics 2` when `ftsStemming` is on. The choice
is recorded in `meta`; a change wipes the derived tables so the next scan rebuilds them (the tokenizer is baked into the
FTS schema).

### Incremental indexing and vectors

`notes.hash` is a SHA-1 of the whole file; `scanVault` re-parses only notes whose hash differs, even when `force` is set
(`force` only skips the mtime/size shortcut). Vectors are keyed by chunk id and every note write recreates its chunks, so
`upsertNote` snapshots the note's vectors by `text_hash` before deleting them and re-attaches each one to a new chunk with
byte-identical text. Editing one section therefore re-embeds only that section, plus anything the edit split or merged;
`chunksToEmbed` is exactly the set of chunks with no vector for the active model. A model change deletes the other
model's vectors in the worker before it embeds, and a note removed from the walk loses its chunks and vectors.

### Parsing (`server/parse.ts`)

- Frontmatter: a small YAML subset — scalars, `[a, b]` inline lists, `- item` block lists, quoted strings. That covers
  `title`, `tags`, `aliases`, `project`, `status`; anything more elaborate stays a raw string and is still served.
- Code fences are stripped before tag/link extraction, so `#notATag` inside a snippet never becomes a tag.
- Tags: frontmatter `tags`/`tag` plus inline `#tag`, normalized, purely numeric tags rejected (Obsidian does the same).
- Wikilinks: `[[target]]`, `[[target|alias]]`, `[[target#heading]]`, `[[target^block]]`, `![[embed]]`.
- Chunking: one chunk per heading section, with the heading path (`Top › Child`); sections over 1200 characters are split
  on blank lines, and a single oversized paragraph is hard-split. Citations therefore carry a heading, not just a file.

### Link resolution

`resolveLinks()` runs after every scan and after every watch batch. It builds three maps — exact path (with and without
`.md`), basename, alias — and resolves every `[[target]]` in one pass. Ambiguous basenames stay **unresolved** instead of
guessing, and `obsidian_links` reports them; a deleted note nulls the links that pointed at it.

## 4. Retrieval

`server/search.ts`, RRF with `k = 60`:

| Signal | Weight | Source |
| --- | --- | --- |
| Heading chunks | 1.0 | `chunks_fts` BM25 |
| Titles / aliases | 0.7 | `notes_fts` BM25 |
| Wikilink proximity | 0.45 | one-hop neighbours of the top 5 lexical hits |
| Recency | 0.25 | `notes` by mtime (empty-query browse path) |
| Semantic | 0.9 | cosine over the stored chunk vectors (0.3.0, optional) |

Each signal contributes `weight / (k + rank)`: ranks only, never raw BM25 or cosine values, so BM25's unbounded scale and
cosine's [-1, 1] are never calibrated against each other. A note can accumulate rank contributions from several of its
chunks. This is the same fusion `memory-flash` uses.

The semantic signal embeds the query in the same process that serves the tool (lazy, ~10 ms once the model is warm),
ranks every stored chunk of the active model by cosine similarity and contributes the top 40 to the same RRF map. It is
additive: with no vectors, semantic search off, or a model that fails to load, the list is exactly the lexical + graph
result and `structuredContent.semantic.error` says why.

Filters (`folder`, `tags`) are applied to the candidate set before truncation. The final list is packed into
`searchBudgetChars` (default 8000), each hit rendered as `[n] path § Heading (backlinks: k)` plus a snippet trimmed to
`snippetChars`. Hits whose text does not fit stop the packing, so an agent never receives a half-sentence. Since 0.18.12
`packHitsDetailed()` also reports how many hits were omitted; the tool turns that into a ready-made `continuation`
(§5.1) instead of silently dropping the tail.

`toFtsQuery` lowercases the query, keeps `\p{L}\p{N}_-` tokens and quotes each. Since 0.26.24 the operator is a
parameter: retrieval asks for `AND` first (`chunks`/`titles` signals) and falls back to `OR` only when the strict pass
found fewer than three notes, for notes it did not already return (`chunks-or`/`titles-or`, `weakMatch: true`). The
earlier `OR`-only query ranked by BM25 over any shared word, so one token in a long journal outranked the note that
contained all three. An empty query lists recent notes — the "show me what I was working on" path.

## 5. Tools

Definitions in `server/mcp-tools.ts`, shared by the stdio server, the attached agent tools and the tests:

`obsidian_directories`, `obsidian_search`, `obsidian_read`, `obsidian_outline`, `obsidian_list`, `obsidian_links`,
`obsidian_edit`, `obsidian_write_document`, `obsidian_write_scratch`, `obsidian_append_inbox`, `obsidian_index`,
`obsidian_diagnose`, `obsidian_status`, `obsidian_continue`, plus the seventeen `plan_*` tools from `plan/tools.ts`
(§17).

Since 0.21.16 every description answers the same four questions in the same order: what the tool is for and when to reach
for it, what to pass (path form, prerequisites), what comes back (the field the next call needs) and what to do next.
The shared boundary follows, because a client may show one description without the others. The `initialize` block adds
the planning workflow in order, so an agent does not have to probe the catalogue to learn the sequence.

### 5.1 Truncation protocol (0.18.12)

`shared/continuation.ts` defines the wire contract; `server/continuation.ts` builds and normalizes it. A tool that
cannot return everything sets `truncated: true` and a `continuation` object with four fields: `call` (exact tool name
and normalized arguments), `reason` (`char_budget`, `max_results`, `note_window`, `list_window`, `issue_window`),
`omitted` (count) and `hint`. `withTruncation()` adds a machine-readable `[TRUNCATED]` line to the **text** channel as
well, because several MCP clients render only `text`; `normalizeTruncation()` reapplies that line at both transport
boundaries (`mcp-server.ts` and `agent-tools.ts`).

`obsidian_continue` takes the object verbatim, validates it against `continuationSchema`, refuses any target outside
`CONTINUATION_TARGETS` (`obsidian_search`, `obsidian_read`, `obsidian_list`, `plan_validate`) — recursion included — and
dispatches it through the same `dispatchTool()` the original call used. It is stateless: the next page is encoded in the
arguments (`offset`, `char_offset`), so it needs no server-side cursor and cannot outlive the settings it was created
with. Target tools re-apply their own path and role checks.

Current producers: `obsidian_search` (`offset` plus `packHitsDetailed`), `obsidian_read` (`char_offset`/`max_chars`
windows), `obsidian_list` (`offset`), `plan_validate` (`offset`; its former numeric `truncated` field is now
`truncated_count`, since `truncated` is a boolean in this contract). The four shipped skills repeat the same rule: a
`[TRUNCATED]` result is continued with the plugin primitive, never with `shell`, `read`, `glob`, `grep` or a guessed
path. Validation of permission boundaries and cross-tool escapes is deliberately out of scope for this release.

`obsidian_diagnose` measures recall@k over cases the caller supplies (`{query, expected_paths}`), for lexical and for
hybrid retrieval, so "semantic helps here" is a measurement rather than a claim. Without cases it reports vector
coverage and how to measure.

The MCP `initialize` instructions embed the resolved role map (`mcpInstructions(dirs)`), so an agent asked to write a
document is told which directory that document belongs to before it calls anything; they also carry the full tool index
(name + title, generated from `MCP_TOOLS`), because a client may render only a truncated catalogue (§11, 0.8.10).

### Directory roles (`server/dirs.ts`)

`vaultPath` is the single directory the plugin may touch; it is either a vault root or a project directory inside one.
Three roles are vault-relative paths under it: `inboxDir` (incoming material), `outDir` (authored documents) and
`rawDir` (scratch). Normalization rejects absolute paths, `..` segments and `.obsidian`, so a role can never point above
the configured directory. `roleOfPath` matches the most specific role (raw → out → inbox → workspace), and every hit,
listing entry and status snapshot carries its role.

Read tool safety: every path goes through `resolveInsideVault`, which resolves paths lexically, refuses anything outside
the vault root, and refuses `.obsidian/` (plugin code and settings are not the agents' business). The `folder` argument of
`obsidian_list` and `obsidian_search` goes through the same `normalizeRoleDir` used for the role directories, so `..`, an
absolute path or `.obsidian` is refused instead of being used as a `LIKE` prefix. A path like `../../etc/passwd` returns an
explicit error, covered by tests.

Since 0.20.13 that containment is also checked **physically**: after the lexical test, the `realpath` of the target — or
of its nearest existing ancestor, for a file that does not exist yet — must still be inside the `realpath` of the root.
A lexical check alone was defeated by a symlink (`notes/link.md -> ~/.ssh/id_rsa` is inside the vault as a string), and
because `resolveInsideVault` is the single resolver, the fix covers reads, appends and everything the planning tools
resolve through it, including the case where a *role directory* is itself a symlink to a folder outside.

The read and edit tools additionally accept only the extensions in `allowedExtensions` (`.md` by default) and refuse any
path with a dot-entry segment, so `.env`, `.git/config`, `.obsidian/…` and extensionless files such as `LICENSE` never
become notes, whatever the allowlist says (`isAllowedDocumentPath`, `extensionRefusal`). Boundary errors are reported
before format errors: a path above the directory is an escape, not a file of the wrong type. Indexing is unaffected — it
remains Markdown-only, and the setting governs what the tools hand out, not what the index stores.

### Editing an existing note (`server/edit.ts`, 0.6.7)

`obsidian_edit` is the deliberate exception to role-scoped writing: a note the user filed outside `inbox`/`out`/`raw`
(project folders, a moved document, the workspace itself) could be read but never changed, which made the bridge useless
for "append a line to this report". It takes `path`, `old_text`, `new_text` and:

- resolves the path with `resolveInsideVault` (no absolute paths, no `..`, no `.obsidian`, and a `realpath` comparison
  on both sides since 0.20.13, so a symlink pointing outside the directory is refused);
- accepts only a file with an allowed extension (`.md` by default) and no dot-entry segment, so a project checkout's
  `.env` or `.git/config` is not editable;
- says so when the boundary is hit: the refusal states that the configured directory is the whole of what the plugin may
  touch, that everything above it is out of bounds and does not need to be written, and that retrying with `..`, a
  symlink or a file tool is not the way forward;
- requires an existing regular file — it never creates a note (`create` stays the write tools' job);
- requires `old_text` to occur **exactly once**. Zero occurrences report "not found", several report the count and ask for
  more context: the tool never picks a place to edit. A CRLF note is retried with the fragment's line breaks converted,
  reported as `normalizedLineEndings: true`, so LF input from an agent still matches a Windows-written vault;
- rewrites only the matched span: everything else (frontmatter, other sections, untouched whitespace) is written back as
  read. Empty `new_text` deletes the fragment;
- is bounded by `readOnly`, `maxWriteChars` for both fragments and `MAX_NOTE_BYTES` (4 MiB) for the result;
- writes through a temp file and `renameSync`, after re-checking size and mtime against the initial read: if Obsidian saved
  the note meanwhile the edit is refused with "changed on disk while it was being edited" rather than overwriting the new
  content.

Since 0.10.11 a refusal is actionable: `suggestions` lists the closest text with line
numbers (or the occurrences of an ambiguous fragment), and `ignoreWhitespace` compares
after collapsing whitespace runs while keeping the exactly-once rule
(`server/fragment-match.ts`, §11).

Search reflects an edit once the plugin's indexer sees the file (the same path every other write takes); the MCP process
never writes the index itself.

### Write tools

`obsidian_write_document` (out), `obsidian_write_scratch` (raw) and `obsidian_append_inbox` (inbox) share one
implementation, `appendToNote`:

- `normalizeDocumentName` accepts a nested name (`guides/queues`), adds `.md`, and refuses absolute names, `..`
  segments, control characters, names over 200 characters and empty names **before** any path is built;
- an existing note is appended to (`## <date> — <title>` section); nothing is rewritten, moved or deleted;
- a missing note is created only with `create: true`, with `title`/`kind`/`created`/`source` frontmatter, using
  `flag: "wx"` (`O_EXCL`) so a note created concurrently by the user is appended to instead of overwritten;
- an identical body already present is reported as a duplicate and skipped;
- `readOnly` and `maxWriteChars` are enforced in the dispatcher, before any filesystem work;
- the append itself is one `O_APPEND` write, so concurrent appends cannot clobber each other's offset; the section is
  then read back from the file's tail, and if Obsidian replaced the file with a stale buffer in between, the append is
  repeated once. When it still cannot be confirmed, the tool returns an error instead of claiming success.

`obsidian_index` runs the same `scanVault` the indexer runs, so tool and background indexes cannot diverge.

### Attached agent tools

`obsidian_bridge_directories`, `obsidian_bridge_search`, `obsidian_bridge_read`,
`obsidian_bridge_write_document`, `obsidian_bridge_write_scratch`, `obsidian_bridge_append_inbox`,
`obsidian_bridge_diagnose`, `obsidian_bridge_status` — `defineAgentTool` definitions attached through `request.tools`
when the MCP server cannot be contributed. The prefix cannot collide with Paseo built-ins, another plugin, or this server's own MCP tool names.

## 6. Injection (two hooks + provider config files)

A third, non-hook path covers providers Paseo cannot inject into: `server/opencode-mcp.ts` writes
`mcp.obsidian-bridge = {type: "local", command: [node, dist/mcp-server.js], enabled: true, timeout: 20000}` into
`~/.config/opencode/opencode.json` (and the Kilo equivalent), preserving every other key and refusing to rewrite a file
that is not plain JSON. `server/cline-mcp.ts` writes Cline's `transport` shape into
`~/.cline/data/settings/cline_mcp_settings.json`, and `server/pi-mcp.ts` writes the standard flat `mcpServers` entry into
`<agent-dir>/mcp.json` — `~/.pi/agent/mcp.json` unless `PI_CODING_AGENT_DIR` moves the agent directory. Only a config
directory that already exists is written, and only when the user presses that agent's *Register* button (0.29.25). A
missing config directory is a refusal in all four writers (0.29.26): OpenCode and Kilo used to create
`~/.config/opencode` / `~/.config/kilo` for a CLI that was not installed, and the row's button is now dimmed and inert
while `detected` is false.
`server/agent-mcp.ts` maps a row id (`opencode`, `kilo`, `cline`, `pi`) to its status reader and writer; the
`obsidian-bridge.configure-agent-mcp` RPC performs one register or remove and answers the new state. No entry is removed
on plugin shutdown, because an update would otherwise take the namespace away from a live session.
`agentConfigCoversProvider` then makes both hooks stand down for that provider (`opencode`, `kilo`, `cline`, `pi`): a
launch-only or saved duplicate is refused by Paseo's shared-service check.

- `server.addHook("agent.create.before")` — writes the stdio server into the new agent's **saved** `config.mcpServers`
  (`alwaysLoad: true`), gated by `injectIntoAgents`. This is the only hook whose change Paseo persists with the agent, and
  the only one that works for a provider whose session has not started yet.
- `server.addHook("agent.open.before")` — re-contributes the server on every later open (resume after the idle-runtime
  release, refresh, import) and falls back to attached tools where MCP is unavailable.

No turn, permission, workspace or worktree hooks are registered.

Decision table for `agent.open.before` (`server/session-open.ts`, unit-tested):

| Condition | Result |
| --- | --- |
| `injectIntoAgents` off | nothing |
| `purpose: "history"` | nothing |
| `reason: "create"` | nothing — `agent.create.before` already saved the server |
| Saved config already has `obsidian-bridge` | nothing (and no duplicate tool) |
| Provider has no MCP support | attached tools |
| Agent record missing/unreadable | attached tools |
| Provider capabilities unknown | attached tools |
| Otherwise | MCP server injection |

Since 0.32.2 the provider's answer travels with the request: `request.capabilities.mcpServers` is read instead of a
per-open `agents.ref(id).refresh()` round trip (Paseo 0.21.1). `needsCapabilityProbe` stays exported for the matrix its
tests pin, but the hook no longer imports it. Every branch is decided without any daemon call. A saved-name collision would abort the
session open, which is why `server/agent-record.ts` reads the record the daemon persists.

Nothing in this hook touches the vault: no `fs` call, no Obsidian probe, no environment change. A test asserts the indexer
stays idle without a path; the hook itself only reads settings and the agent record.

## 7. Settings

`shared/settings.ts` (`defineSettings`, host scope, version 5):

| Key | Default | Meaning |
| --- | --- | --- |
| `vaultPath` | `""` | The one directory available to Paseo (a vault root or a project directory inside one). Absolute paths, `~` and paths relative to the home directory are accepted; `resolveVaultRoot` turns them into one absolute path for the plugin host and for the MCP server, whose working directories differ. Empty = not configured: no scan, tools explain how to configure. |
| `inboxDir` | `Inbox` | Vault-relative incoming-material role. Empty = role disabled. |
| `outDir` | `Documentation` | Vault-relative authored-documents role. |
| `rawDir` | `raw` | Vault-relative scratch role. |
| `planRoot` | `Projects` | Vault-relative directory the `plan_*` tools are confined to (0.11.11, default changed in 0.20.13). Resolved through `vaultPath`, so absolute paths, `..` and symlinks out of the vault are refused. Empty = planning not configured. |
| `allowedExtensions` | `.md` | Comma-separated extensions the read and edit tools accept (0.20.13). A user keeping `.txt`/`.rst` notes in the same directory adds them; dot files and extensionless files are refused regardless. Indexing remains Markdown-only. |
| `indexingEnabled` | `true` | Pause indexing without clearing the path. |
| `includeFolders` | `""` | Comma-separated vault-relative folders. |
| `excludeGlobs` | `.obsidian/**, .trash/**, .git/**, .smart-env/**` | Comma-separated globs, `*`/`**` supported. A `**` segment followed by `/` means "at any depth, the root included" (gitignore's rule), so `**/secrets.md` also matches a `secrets.md` at the vault root (0.31.28). |
| `ftsStemming` | `false` | `porter` tokenizer (English-only); changing it triggers a rebuild. |
| `reconcileMinutes` | `10` | Background reconcile interval. |
| `indexRefreshSeconds` | `15` | Minimum interval between automatic standalone scans (1–3600). |
| `maxResults` | `10` | Default hit limit. |
| `searchBudgetChars` | `8000` | Packed answer budget. |
| `snippetChars` | `600` | Snippet length per hit. |
| `readOnly` | `false` | Refuse every write tool; reads unaffected. |
| `maxWriteChars` | `200000` | Cap for one written body. |
| `semanticSearch` | `true` | Local embedding signal in search. |
| `embeddingModel` | `Xenova/multilingual-e5-small` | Hugging Face repo with ONNX weights. |
| `embeddingDtype` | `q8` | ONNX dtype: `q8` ≈ 118 MB, `fp32` ≈ 470 MB. |
| `embeddingIdleMinutes` | `10` | Unload the query model after this idle time; `0` keeps it. |
| `obsidianApiEnabled` | `false` | Optional Local REST API enrichment (fuzzy signal, authoritative backlinks, live events, open in app). |
| `obsidianApiUrl` | `https://127.0.0.1:27124` | Local REST API base URL. Self-signed TLS is accepted for loopback hosts only. |
| `obsidianApiKey` | `""` | Bearer token for that API. Mirrored in a `0600` settings file; never logged. |
| `useObsidianCli` | `true` | Append to an existing note through the running Obsidian's CLI (plain text, no backslash, ≤ 4000 chars) (0.34.0). |
| `injectIntoAgents` | `true` | Contribute MCP server or attached tools. |

Agent registration and skill installation are **not** settings (0.29.25). They were declarative switches until then —
a stored value decided what each agent's config file and skills directory contained, and a sync loop kept it true on
load, on every settings change and every five minutes. That made removal impossible to keep: the next pass wrote the
entry back. Both are now explicit actions, and the schema no longer carries a key for either:

| Card | Row | Actions | RPC |
| --- | --- | --- | --- |
| Agent MCP registration | one per agent (`opencode`, `kilo`, `cline`, `pi`) | Register / Re-register, Remove | `obsidian-bridge.configure-agent-mcp` |
| Agent skills | one per skills root that exists | Install / Update, Remove | `obsidian-bridge.configure-agent-skill` |

Each answer carries the complete `obsidian-bridge.agent-integration` snapshot, so a pressed row refreshes without a
second request. `Install` writes missing or stale copies and leaves current ones alone; `Update` is the same call on a
root whose copy has drifted; `Remove` deletes the plugin's copies from that root only, using the name/marker test of
`removeAgentSkill`. A root that does not exist is refused rather than created, and no code path installs anything the
user did not press. An agent whose config directory is missing gets the same answer from its MCP row (0.29.26):
`registerConfig` refuses with `<Agent> is not installed (<dir> is missing)` and writes nothing, and the screen disables
the *Register* button on every row whose status is `not detected` so the refusal is visible before the press.

**How skill currency is decided (0.29.26 review).** `skillStatuses()` / `skillRootStatuses()` compare each installed
`<root>/<name>/SKILL.md` byte for byte with `resolveSkillSource(name)` — the `skills/<name>/SKILL.md` of the checkout
this process runs from, resolved through `$PASEO_HOME/config.json` → `plugins.obsidian-bridge.path`, then the directory
of the bundled module, then `$PASEO_HOME/plugins/obsidian-bridge/skills`. The GitHub repository is never consulted, so
there is no network call and no rate limit in a settings refresh. Consequences, both intended:

- A skill changed on `main` but not yet delivered by `paseo plugin update` / `git pull` leaves the installed copy
  **current**: it still matches the code the agents are actually talking to, and calling it outdated would push the user
  to install text for a version the plugin is not running.
- The update itself replaces the checkout's `SKILL.md`, which flips every installed copy to `outdated` on the next
  status read; **Update** then rewrites exactly the files whose bytes differ (`verifyAgentSkill`), never the current
  ones.
- A source that cannot be found yields `upToDate: null`, and a root is only `upToDate` when every shipped skill reports
  `true`, so a checkout without its skills can never certify a copy.
- The *Agent skills* card prints `skillSource`, the exact file being compared against, so the reference is visible
  instead of implied.

`README.md`'s "First run" is the only configuration entry point: a Paseo settings screen, no side-channel HTTP server.
That choice is deliberate (20 keys, all simple), and it matches `bunny-search`/`memory-flash`. The settings schema
version is 5: role directories and `maxWriteChars` came in 0.2.0 (`readOnly` defaults to `false` since the write tools
exist), 0.3.0 added the four semantic keys, 0.4.0 added the three enrichment keys, and 0.11.11 added `planRoot`. The
version stayed 4 for those, because they only added keys with defaults. 0.29.25 bumped it because it *removed* the
declarative integration keys: the migration hook keeps the stored values and the schema drops the unknown keys. If the
setting count grows past what a form can hold (per-vault registries, credentials, index diagnostics), a loopback panel
like `remote-control`'s console becomes the better home — the RPC layer already isolates that decision.

The vault path is validated by the `obsidian-bridge.verify-vault` RPC before it is saved: exists, is a directory, carries
`.obsidian`, and a bounded walk (5000 files) reports how many Markdown files were found plus a sample. A path with zero
notes is reported as an error in the UI; the plugin still saves what the user typed, but indexing produces an empty index
and the panel says so.

The planning folder gets the same treatment (0.21.13) through the `obsidian-bridge.plan-directory` RPC and two actions
next to the "Planning directory" field. **Check folder** reports whether `<vaultPath>/<planRoot>` exists (read-only), and
**Create folder** creates it with missing parents. Both take the folder currently typed in the field, run it through
`normalizeRoleDir` and `resolveInsideVault` (`server/plan/folder.ts`), so the buttons can never reach above the
configured directory or through a symlink out of it. Only the planning *base* folder is addressed here: the per-project
subfolder is still created by `plan_*`, because only the calling agent knows its project.

## 8. Not shipped yet (roadmap)

| Version | Work |
| --- | --- |
| 0.2.0 (shipped) | Directory roles (workspace/inbox/out/raw) with the root as a hard boundary, append-only write tools to `out`/`raw`/`inbox`, role tags on hits and listings, `maxWriteChars`, `readOnly`. |
| 0.3.0 (shipped) | Optional local embeddings (`@huggingface/transformers`, multilingual e5-small q8), vectors in SQLite, semantic signal in fusion, `obsidian_diagnose` recall@k, memory policy in status. |
| 0.3.1, 0.3.2 (shipped) | Forced-scan fix and per-chunk vector reuse (an edit re-embeds only changed sections); secrets and encryption-at-rest documented in §12. |
| 0.4.0, 0.4.1 (shipped) | Optional Local REST API enrichment (fuzzy signal, authoritative link metadata, SSE vault events, "Open in Obsidian"), composer attachment source, workspace panel. |
| 0.4.3 (shipped) | Created agents receive the MCP server through `agent.create.before`, so a new OpenCode/Cline agent has the Obsidian tools on its first turn. |
| 0.4.4 (shipped) | `obsidian_status` reports the plugin's real vault-event subscription state instead of `events: false`. |
| 0.5.4, 0.5.5 (shipped) | OpenCode/Kilo config-file registration, so those agents get the tools where Paseo cannot inject a server. |
| 0.5.6 (shipped) | Read body in `structuredContent` (OpenCode showed none), and per-note fusion so a long export cannot outrank an exact match. |
| 0.5.7 (shipped) | Keep the config entry across plugin restarts, so an update no longer empties a live agent's tool namespace. |
| 0.6.7 (shipped) | `obsidian_edit`: exact-fragment edit of any existing note by vault path, outside the role writers. |
| 0.7.7 (shipped) | Agent skill shipped with the plugin and installed into existing agent skills directories. |
| 0.8.7 (shipped) | Cline MCP registration, enforced skill currency with repair, and a visible installation status in settings. |
| 0.8.8 (shipped) | Registrations are checked for an existing target and refreshed on the timer, so an update cannot leave a dead path. |
| 0.8.9 (shipped) | `migrate` hook on the settings definition, so a document from an older install opens instead of failing with "Settings version 2 requires a migration". |
| 0.8.10 (shipped) | The `initialize` instructions carry the full tool index, so a truncated tool catalogue cannot make an agent guess names. |
| 0.8.11 (shipped) | Paseo 0.16.0 compatibility pass: SDK pin `^0.16.0`, typecheck and 123 tests on SDK 0.16.0, live check on a 0.16.1 host, `agent.open.before` return contract confirmed; no code change. |
| 0.9.11 (shipped) | The four 0.16.0 recommendations: stable MCP bundle path with healing of older saved entries, live `status-stream` subscription in the panels, a composer control that inserts note citations, and a per-agent injection marker in agent metadata. |
| 0.10.11 (shipped) | Actionable `obsidian_edit` refusals (closest text with line numbers) and `ignore_whitespace`; callout types and Dataview inline fields; scan metrics in status; a quiet period before embedding; the Windows lock/`node.exe` half of the port audit. |
| 0.27.25 (shipped) | Obsidian Canvas: ten `canvas_*` tools and the `obsidian-canvas` skill. |
| 0.34.0 (shipped) | Index Obsidian Bases (`.base`) and Canvas boards (`.canvas`) for search; Bases readable with `obsidian_read`; vault link/new-note settings surfaced by `obsidian_directories`; optional Obsidian CLI append when the app is running. |
| next stage | **Templates for new notes.** Apply the vault's default template, daily-note and unique-note settings when a write tool creates a note, including the template body, its variables and frontmatter merging. Recorded as a requirement, not scheduled (the read-only `vaultSettings` of 0.34.0 only report where the settings point). |
| 0.5.0 | Fallback hardening with Obsidian closed (conflict recovery, degraded status), per `__research.md` §7. |
| after 1.0 | Stronger local models (fp32 / larger multilingual encoders) and external RAG providers behind explicit settings; only when the Paseo/Node base genuinely cannot meet a requirement (`__research.md` §12.4). |

Embeddings and vectors were deliberately left out of 0.2.x: the design is documented in `__research.md` §4.3 and §12, and
the lexical + graph path proves its recall with `obsidian_diagnose`.

The 0.3.0 spike is done (`__research.md` §12). Measured on this vault (1 684 chunks): q8 e5-small loads in ~1.4 s,
embeds the whole vault in ~151 s (batch 1 is 3–4× faster than batching), query embedding is ~10 ms, a full cosine scan
is ~2.5 ms, and peak RSS is ~1.1 GB that `dispose()` does not return — so a full scan belongs in a short-lived child
process, not in the daemon, and the model cache must be moved out of the plugin checkout.

## 9. Verification

`npm test` (119 tests, 14 suites, ~0.9 s) plus `npm run typecheck` (`tsc -b`, three project references):

- `tests/parse.test.ts` — frontmatter subset, tag/link extraction, heading chunking, oversized sections.
- `tests/store.test.ts` — FTS over English and Russian text, title ranking, backlinks, path/basename/alias resolution,
  unresolved links, deletion cleanup, graph neighbours.
- `tests/mcp-tools.test.ts` — the tool catalogue carries the explicit-use contract; search/filters/read/outline/list/
  status/index against a temporary vault; `obsidian_edit` on a role-less path, with `readOnly` and an escaping path refused;
  missing-vault message.
- `tests/edit.test.ts` — exact-fragment editing: role-less folder, multi-line and deletion, ambiguous/missing fragment,
  missing file, path and symlink escape, CRLF notes, no-op and size limits.
- `tests/indexer.test.ts` — idle without a path, scan, changed/added/removed notes, bad path error, include folders.
- `tests/session-open.test.ts` — the injection decision matrix and probe conditions.
- `tests/directories.test.ts` — role normalization (absolute paths, `..`, `.obsidian`), most-specific role matching,
  document-name validation, append-only creation/appending, duplicate detection, `readOnly`/`maxWriteChars` refusal, role
  tags and `scope` filters, refused writes above the root, refused `folder` arguments that would leave the root, whole-
  segment folder matching, a required inbox `name`, and `resolveVaultRoot` for `~`/home-relative paths.
- `tests/semantic.test.ts` — vector storage round-trip and invalidation, reuse of unchanged chunks' vectors when a note
  is edited, semantic fusion finding a note with no lexical overlap, the injected provider path through `obsidian_search`/`obsidian_status`, graceful fallback when the model cannot
  load, per-call opt-out, `obsidian_diagnose` recall, and the 2 GB / 4 GB memory levels.
- `tests/enrichment.test.ts` — the Local REST API client against a fake loopback server: probe and version, rejected key,
  fuzzy search ranking, note JSON links/backlinks, open, SSE events, unreachable host; fuzzy fusion that surfaces a note
  with no lexical overlap, ignores paths outside the index, and degrades to lexical search when Obsidian is down.
- `tests/mcp-server-e2e.test.ts` — spawns the built `dist/mcp-server.js`, speaks JSON-RPC over stdio, indexes, searches,
  reads a heading, writes a document into `out`, and checks a path escape is refused.

Tests build their own temporary vault and `PASEO_HOME`; nothing touches a real vault, index or daemon home.

## 10. Operational notes

- Plugin logs: `paseo plugin logs obsidian-bridge`. The indexer logs scan/batch messages to stdout, the MCP server logs to
  stderr.
- A slow first scan is expected on a large vault (one read + parse per note, ~5 000 notes/second on a warm cache in local
  tests). Reindexing is safe at any time.
- `index.db` is disposable: delete it and run `obsidian_index` (or restart the plugin) to rebuild.
- Appends are confined to the `inbox`/`out`/`raw` roles. The one exception is `obsidian_edit`: an exact one-occurrence
  fragment replacement by vault path (0.6.7). No tool moves, renames or deletes a note, and `readOnly` switches every write
  off.
- Embedding model cache: `$PASEO_HOME/plugins/obsidian-bridge/models` (not inside the checkout, which `paseo plugin update`
  replaces). First semantic run needs network; afterwards it is offline.
- A full re-embedding runs in its own process (`dist/embed-worker.js`) and peaks around 1.1 GB for 1 684 chunks, which
  leaves with the process. The query model stays in the MCP process only while used and unloads after
  `embeddingIdleMinutes`.
- Memory policy: silence below 2 GB, a warning in the panel and in `obsidian_status` between 2 and 4 GB, and never a hard
  limit. A full reindex of a very large vault may be isolated in a transient `systemd --user` unit instead of the daemon.
- Planning writes are serialized per tree by a lock directory under `$PASEO_HOME/plugins/obsidian-bridge/locks` (0.21.17):
  a second agent waits 10 seconds and then repeats, and a lock left by a crashed process is recovered by pid or age. The
  lock never lives in the vault and reads never take it (§18).

## 11. Review passes (0.2.1, 0.3.1, 0.3.2, 0.4.1, 0.4.3, 0.4.4, 0.5.4, 0.5.5, 0.5.6, 0.5.7, 0.6.7, 0.7.7, 0.8.7, 0.8.8, 0.8.9, 0.8.10, 0.8.11, 0.9.11, 0.10.11, 0.11.11, 0.11.12, 0.12.11, 0.13.11, 0.14.11, 0.15.11, 0.16.11, 0.17.11, 0.17.12, 0.18.12, 0.19.12, 0.19.13, 0.20.13, 0.21.13, 0.21.14, 0.21.15, 0.21.16, 0.21.17, 0.21.18, 0.22.18, 0.23.18, 0.23.19, 0.23.20, 0.23.21, 0.24.21, 0.24.22, 0.25.22, 0.26.22, 0.26.23, 0.26.25, 0.27.25, 0.28.25, 0.29.25, 0.29.26, 0.29.27, 0.30.27, 0.31.27, 0.32.0, 0.32.1, 0.32.2, 0.32.3, 0.33.1, 0.34.0)

### 0.34.0 — Bases and canvases in search, vault settings, Obsidian CLI appends

Feature release (0.33.1 → 0.34.0). No MCP tool is added or removed; every item comes from the Obsidian
1.16.2 pass.

| Item | Where | Contract |
| --- | --- | --- |
| Bases in the index | `parse.ts` (`parseBaseNote`), `vault.ts`, `scan.ts`, `indexer.ts` | a `.base` file becomes chunks per top-level section and per view (`views › <name>`); a broken YAML stays searchable as one raw chunk; `obsidian_read` returns the YAML; `obsidian_edit` refuses it (read-only format) |
| Canvases in the index | `parse.ts` (`parseCanvasNote`), `indexer.ts`, `search.ts`, `shared/contracts.ts` | card text, group labels, file/link targets and edge labels become chunks; a hit carries `kind: "canvas"` and the packed text says "open with canvas_read"; `obsidian_read` on a `.canvas` path points at `canvas_read` |
| Vault settings | `vault-settings.ts`, `obsidian_directories` | reads only `useMarkdownLinks`, `newLinkFormat`, `newFileLocation`, `newFileFolderPath`, `attachmentFolderPath` from `.obsidian/app.json`, `folder` from `templates.json` and `daily-notes.json`; a symlinked config file outside `.obsidian/` is ignored; `vaultSettings` and a one-line `vaultSettingsNote` are returned |
| Obsidian CLI append | `obsidian-cli.ts`, `dirs.ts`, setting `useObsidianCli` | for an append to an existing note, when the app is running (`/proc` scan on Linux; other platforms skip), the CLI exists and the text is plain and ≤ 4000 chars, the section goes through `obsidian append path=… content=… inline`; the result reports `via: "obsidian-cli"` or `"file"` |

- **Why Bases and canvases are indexed now.** The 0.33.1 pass named `.base` files and indexed canvases as
the two formats the bridge could not see. Both are plain files on disk and fit the existing chunk/note
model: a Base is YAML, so its sections and views are chunks; a board is JSON, so its cards are chunks.
The search schema gained one optional field (`kind`), so old clients keep validating.
- **Why `.obsidian/` is read for link format only.** The skill told agents to use wikilinks, but the
vault may be set to Markdown links. The read is a whitelist of six keys from three files, never the
file text; the boundary for every tool path is unchanged, and the skill now says to follow
`vaultSettings.linkFormat`.
- **CLI limits are deliberate.** `content=` converts every `\n`, `\t` and `\x` it sees (so LaTeX and
Windows paths would break), the CLI documents ~4 KB as the safe size, and it launches Obsidian when the
app is closed. A tool call must never launch an app, so the process check comes first and every doubt
falls back to the disk append; only a CLI success whose text cannot be found in the note is an error,
because a second write could duplicate the section. No heading-targeted CLI command is used: the
append-tools' contract is a section at the end of the note.
- **Evidence:** `npm run typecheck` exit 0; `npm test` — 64 files / 539 tests pass; `bash -n
obsidian-bridge-install.sh` exit 0.
- **Not verified live:** no running Obsidian 1.16.2 was driven through the CLI; that path is covered by
an injected runner and by a fake `obsidian` executable in `tests/obsidian-cli.test.ts`.

### 0.33.1 — Obsidian 1.16.2 pass, refreshed skills

- **Compatibility check against Obsidian 1.16.2 (2026-12-22, the current `obsidian-releases`
  release).** No source code changed. The bridge lives outside Obsidian: it reads the vault from disk
  and, when enrichment is on, talks to the Local REST API plugin over HTTP. The 1.16 changes that
  concern Obsidian plugins — `file-menu`/`property-menu` events, `Plugin.registerPropertyType`,
  `FileManager.createNewNote`, Files/Search/Tags as `ItemView`s, CSS variables, `EditorView.visibleRanges`,
  `instanceof`/`Node.instanceOf` deprecations, syntax-tree closing token names, Mermaid drawn by Pele
  and lazy `PIXI` — do not reach this plugin. `prepareFuzzySearch`/`prepareSimpleSearch` now ignore
  accents, which only improves the Local REST API fuzzy signal. `getFrontMatterInfo()` accepting
  spaces/tabs after the closing `---` was already matched by `splitFrontmatter` (`/\n---[ \t]*/`).
  Tag Rename/Move to… rewrites notes on disk and the watcher reindexes them. `#invert` embeds and the
  date/time property formats change nothing in the parser. The default template for new notes is not
  applied by the write tools: they write their own frontmatter and `.obsidian/` is outside the boundary.
- **Skills refreshed from upstream `obsidian-skills` 1.2.4 (2026-12-14).** `obsidian-bridge/SKILL.md`
  now carries block ids, PDF/audio/width×height embeds, foldable callouts with the alias list, colored
  highlights `==🔴…==` (1.14.1+), the link-resolves-by-name-not-alias rule, YAML quoting of wikilinks,
  the blank line above a table, footnotes, and the statement that the bridge never reads `.obsidian/` so
  the vault link format comes from the user. `obsidian-canvas/SKILL.md` adds group `background` and
  `background_style`, spacing/sizing ranges, CJK 1.5× widths, z-order and JSON-string rules. Upstream
  stays unvendored; the References sections list the current seven upstream skills.
- Evidence: `npm run typecheck` exit 0; `npm test` — 61 files / 520 tests pass; `bash -n
  obsidian-bridge-install.sh` exit 0. Not verified live: no Obsidian 1.16.2 window was opened.

### 0.32.3 — code text marker, a coalesced stream, and the npm 10 lock

- **Code text is marked, not styled.** `client/mono-text.ts` exports `MONO_TEXT_PROPS`, which sets
  `dataSet: { pmono: "" }` on web only — React Native Web writes it as the `data-pmono` attribute the host's
  interface-font rule excludes, and a native client has no DOM. `PluginTheme` carries no font family in 0.21.1 and
  the marker is not styled further, so those spans keep the host's default font. The empty `monoFontFamily()`
  helper is deleted from `shared/host-fonts.ts` and `client/use-host-typography.ts`.
- **Coalesced status stream.** `STATUS_PUSH_INTERVAL_MS` (400 ms) is the smallest gap between two pushes: a scan
  emits a burst (start, a flush per changed note, finish) and the client only needs the latest snapshot. `stop`
  clears a pending push. See **Live status stream** above.
- **Release lock.** The `obsidian-bridge@0.32.2` workflow failed in **Install**: npm 10 on the runner refused the
  lock npm 12 wrote (`Missing: @esbuild/win32-x64@0.28.2 from lock file`). `package-lock.json` is regenerated with
  npm 10 and `npm ci --ignore-scripts` passes under npm 10 and npm 12.

### 0.32.2 — Paseo 0.21.1 pass

`request.capabilities.mcpServers` replaces the per-open probe, typography comes from `theme.fontSize`,
`client/web.ts` is deleted, and the `status-stream` handler returns its cleanup. The full table:
[`__compatibility.md`](./__compatibility.md).

### 0.32.1 — the lock file matches the release toolchain

Patch release: `package-lock.json` was regenerated with npm 10.9.9, the npm that ships with the Node 22 the release
workflow pins. The previous lock, written by npm 12, had no `esbuild@0.28.2` and no `@esbuild/*` platform entries for it,
although `vite` (under `vitest`) asks for `^0.27.0 || ^0.28.0`; `npm ci` rejects such a pair with `EUSAGE`, so the
workflow stopped in *Install*. npm 12 tolerated the same pair, which is why local runs passed.

Rule for later releases: after any dependency edit, check with the runner's toolchain, not the local one —
`npm ci --ignore-scripts` in an empty directory on Node 22 / npm 10. No code, settings, RPC or MCP-catalogue change.

### 0.32.0 — actions, panel params, filter preview, watch errors, temp hygiene

Feature release (0.31.28 → 0.32.0): the five proposals made after the 0.20.0 pass. Settings schema, MCP catalogue and tool
inputs are unchanged; `requirements.paseo` stays `>=0.17.0`.

| Capability | Where | Contract |
| --- | --- | --- |
| `params { query? }`, `identity`, `tab.setTitle`, `minWidth: 480` | `index.client.tsx`, `client/workspace-panel.tsx` | one tab per workspace; an open with `query` writes the box and runs the search once per delivery (`revision` is part of the guard); the title reads `Obsidian: <query>` |
| `addAction` + `addKeybinding` | `index.client.tsx` | `open` (`Mod+Shift+O`) opens the screen; `reindex` (`Mod+Shift+R`) calls `obsidian-bridge.reindex` and adds a Command Center row that shows its keys |
| `previewIndexFilters` (`obsidian-bridge.preview-filters`) | `shared/contracts.ts`, `index.server.ts`, `server/vault.ts`, `client/settings-screen.tsx` | counts kept/dropped notes with the scanner's bounded walk; the settings screen shows the counts and a sample of hidden paths before a glob is saved |
| `describeWatchFailure` | `server/indexer.ts` | `ENOSPC` becomes a watch-limit message with the `sysctl` and a note that reconcile still runs; the text lands in `status.error` |
| `cleanupStaleTempFiles` | `server/edit.ts` | temp names carry a random suffix; an edit removes temps of the same note older than `STALE_TEMP_MS` (1 h) and never a fresh one |

Limits: the panel params and keybindings were not exercised in a running app; the filter preview is bounded at 5000 files,
so a larger vault reports a floor (`capped`). Stale temp cleanup only runs when that note is edited again; a vault that is
never edited again keeps its debris.

Evidence: `npm run typecheck` exit 0; `npm test` — **61 suites / 520 tests** pass (new: `tests/filter-preview.test.ts`,
3 cases; `tests/indexer-watch.test.ts`, 3 cases; one temp-sweep case in `tests/edit.test.ts`).

### 0.22.18 — instructions per open, tab state, file panel, badge, slash command

Feature release (0.21.18 → 0.22.18): the five 0.17.x capabilities this plugin can actually use. The host floor rises to
`>=0.17.0` because `agent.open.before` now returns `appendSystemPrompt`; a 0.16 daemon rejects that field. Settings schema
stays version 4 (the new key has a default), and the MCP catalogue and tool inputs are unchanged.

| Capability | Where | Contract |
| --- | --- | --- |
| `appendSystemPrompt` on `agent.open.before` | `index.server.ts`, `shared/agent-instructions.ts` | one instruction per open, only when the agent ends up with a working surface (MCP, attached tools, config file, saved server or `create`) and `purpose !== "history"`; never saved, never contains a secret |
| `{server}` placeholder | `shared/agent-instructions.ts` | rendered with `obsidian-bridge` for the MCP server or `obsidian_bridge` for the attached tools, matching the names Paseo exposes |
| setting `agentInstructions` | `shared/settings.ts`, `client/settings-screen.tsx` | default text, max 2000, empty switches the instruction off; host-only, not mirrored to the MCP process |
| `useTabState(tab, …)` | `client/workspace-panel.tsx` | persists `{ query, previewPath }`; the preview text is re-read from the index. Screens and settings still have no `tab` in 0.17.3 |
| `addFilePanel` | `client/file-panel.tsx`, `index.client.tsx` | read-only Markdown view for `.md`/`.markdown`, with path and line range; `useFileText` follows disk changes |
| `addWorkspaceRowBadgeItem` | `client/workspace-badge.tsx` | `Indexing` while a scan runs, `Obsidian error` on a failed index, nothing when healthy and idle |
| `addSlashCommand` | `index.client.tsx`, `client/surface.tsx` | `/obsidian <query>` opens the screen with `params.query` and runs that search once |

One behavioural fix rides along: the open hook now honours `injectIntoAgents` from the host store instead of treating
"settings readable" as "enabled", so the switch stands down both hooks consistently.

Limits: the file panel matches every Markdown file Paseo opens, not only notes under `vaultPath`; the badge subscribes to
`status-stream` per workspace row; the slash command is workspace-scoped; the instruction can miss the first turn of an
agent created from saved configuration when its record is not yet on disk.

Evidence: `npm run typecheck` exit 0; `npm test` **48 suites / 423 tests** pass (new: `tests/agent-instructions.test.ts`,
9 cases). Not live-checked: no Paseo daemon is running, so the instruction round-trip and the three new UI surfaces were not
seen in an app. Linux is the primary target; macOS and Windows remain future work.

### 0.21.18 — Paseo 0.17.1 compatibility pass

Patch release (0.21.17 → 0.21.18). The 0.17.1 release notes were reviewed, the plugin was typechecked and tested against the
current SDK, and every Paseo API call was checked against the SDK's `@deprecated` markers. **No deprecated API is used**, so
no call was replaced; the only change is the dev pin `@getpaseo/plugin ^0.16.0` → `^0.17.1` (resolved to **0.17.3**). The
host floor stays `>=0.15.0` because no 0.17-only API is used. Tool catalogue, settings schema and MCP server are unchanged.

| Deprecated surface (SDK 0.17.3) | Plugin state |
| --- | --- |
| `server.before` / `server.on` and legacy event names | not used; both hooks use `addHook` |
| `client.addSurface` / `addSidebarItem` / `openSurface` | not used; `addScreen` / `addSidebarHeaderItem` / `openScreen` |
| `PluginWorkspacePanelContribution.context` | not used; the panel is registered and written without `context` |
| `SettingsGroup` / `client/react-native` entry | not used; `SettingsSection` and `client/ui` |
| provider `options` / `settings` deprecations | not applicable; the plugin registers no provider |

0.17.1 itself adds plugin agent instructions (`appendSystemPrompt`), `focusHost` and worktree control, and fixes plugin state
hooks on screens and settings. None of that changes this plugin: it opens screens rather than agents, has no worktree role,
and uses no state hook. `PluginScreenProps` still has no `tab` in 0.17.3, so `useTabState` would apply only to the workspace
panel. The 0.16.0 `agent.open.before` contract (only `env`, `tools`, `mcpServers` may change) still holds.

Evidence: `npm run typecheck` exit 0; `npm test` **47 suites / 414 tests** pass. Not live-checked: the Paseo daemon on this
machine is not running, so the plugin was not reloaded on a 0.17.1+ host. Linux remains the primary target; macOS and
Windows remain future work.

### 0.21.17 — one writer at a time, and four answers a live run misread

Patch release (0.21.16 → 0.21.17). The live planning run behind 0.21.16 left nine findings; this release fixes the four
that could cost a wrong write, and adds the concurrency model the orchestration needs once two agents work on the same
plan. No tool name, setting or host requirement changes; `plan_restore`, `plan_growth` and `plan_link` answer
differently, and a mutating call can now be refused because another agent holds the tree.

| Finding | Fix |
| --- | --- |
| U1 `plan_restore` resurrected an old `status` | `status` is no longer a restored field. A restore writes content, notes and counters; the live `status` stays, the result reports it as `status` and the snapshot's as `snapshot_status`, and a snapshot that differs only in status is refused with `plan_set_status` as the next call. A status change had no journal line reading as one, which is how a finished node came back to `in_progress` unnoticed |
| U2 `plan_growth` returned `node.revision: 6` beside `revision: 7` | the pre-write counters travel as `previous: { version, revision }`; `node` is gone from the result, so an agent cannot take the old number for `expected_revision` |
| U3 an identical `plan_link` repeat read as a failure | the edge already saying what was asked is a no-op success: `ok: true`, `action: "unchanged"`, `written: false`, `revision` unchanged, and a note saying not to repeat it. Same shape as removing an edge that is not there |
| U7 the stable MCP bundle kept the old version after `paseo plugin update` | `refreshStableEntry()` runs at MCP startup: it compares the version this process runs with the checkout's `package.json` and rewrites the stable copy when they differ. The next agent launch gets the installed version without `paseo plugin reload`; the current process keeps the code it loaded and says so on stderr |
| two agents in one project | every mutating `plan_*` call takes a per-tree write lock with a 10-second wait, then answers `reason: "locked"` and asks for a re-read and repeat. See §18 |

Bootstrapping caveat: the check that repairs the stable copy lives inside the copy being installed, so installing
0.21.17 itself still needs one `paseo plugin reload`; from 0.21.17 onward an update heals on the next agent launch.

Not fixed here, recorded rather than silently dropped: U4 (`documents` count under a `project` filter), U5 (a snippet of
`—` for a heading-only hit), U6 (`from` without `.md` beside `to`/`path` with it), U8 (no `plan_*` in the attached
fallback surface), U9 (`plan_import` was not exercised in the live run).

Evidence: `npm run typecheck` exit 0; `npm test` **47 suites / 414 tests** pass, including new cases for the lock
(exclusivity with the 10-second instruction, a waited acquisition, dead-pid and expired-holder recovery, and the
dispatch wiring), the restore status rule (kept, and status-only refused) and the link no-op. `pretest` rebuilt
`dist/mcp-server.js`. Not exercised against a live Paseo daemon or Obsidian app in this pass.

### 0.21.16 — every tool states how to use it and why

Patch release (0.21.15 → 0.21.16). After two real plans were written through the tools, every description an agent
receives was re-read against the question it has to answer before its first call: *what is this for, what do I pass, what
comes back, what do I do next, and how is it different from the tool beside it*. No tool, input, setting, SDK or host
requirement changes; writes, reads and the file model are untouched.

| Change | Detail |
| --- | --- |
| description order | the shared contract sentence moved from the front to the end of all seventeen `plan_*` descriptions. Seventeen identical ninety-word prefixes made the tool list indistinguishable at a glance; the tool-specific purpose now leads, and the boundary still travels with every tool |
| lifecycle table in the description | `plan_set_status` prints the exact transition graph for nodes, incidents and goals, generated from `model.ts` rather than retyped; `plan_growth` prints the growth graph. An agent no longer discovers the graph by triggering a refusal |
| result and next step per tool | every plan tool names the fields the next call needs (`revision` → `expected_revision`, `parent_revision`, `op_id`, `links_rewritten`, `path` values from a search hit) and the tool that follows it |
| disambiguation | `plan_update_node` says it is content, not structure or lifecycle; `plan_read` says snapshots are `plan_history`; `plan_link` says only the source holds the edge; `plan_goal` says there is no `status` argument; `plan_growth` says it does not move the node's status |
| canonical root path | `plan_create_node` states that a root is `<project>` alone and the parent must already exist, with the kind ladder, instead of leaving it to a refusal |
| project slug | `plan_scope` states that `project.name` is the first segment of every other path — previously the only way to learn it was to infer it from a path in the tree |
| journal | `plan_history` names `<project>/_journal.md` as the project-wide change log, read with `obsidian_read`; no plan tool documents it before |
| no un-archive | `plan_archive_node` says so explicitly: the tools cannot address `_archive`, so putting work back is a user operation |
| instructions | the `initialize` block carries the planning workflow in order (`plan_scope` → read → one write tool per change → `plan_validate`) and says every description is self-contained, so an agent reads one rather than probing the catalogue |
| skills | `planning-create` and `planning-review` no longer claim `plan_read` returns a snapshot list, and the goal example no longer passes a `status` argument `plan_goal` does not accept |

Known gap, recorded rather than fixed: the attached fallback tools (`obsidian_bridge_*`, used when a provider cannot take
an MCP server) still cover only the document surface — an agent on such a provider gets no `plan_*` tool at all. Shipping
the planning toolset through `defineAgentTool` is new functionality, not a description change.

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 401 tests** pass, including a new case asserting that
no plan tool description opens with the shared contract and that the lifecycle table is present. Not exercised against a
live Paseo daemon or Obsidian app in this pass.

### 0.21.15 — fixes from the second live plan test

Patch release (0.21.14 → 0.21.15). A second plan (71 live nodes, 152 snapshots, 136 journal lines) was written through
the installed `plan_*` tools on a real vault. No tool, setting, SDK or host requirement was added; `plan_read` gains the
`notes` field and `plan_validate` gains the `growth_incomplete` rule.

| Finding | Fix |
| --- | --- |
| `plan_move_node` answered `resumed` for a source that never existed | a missing source is refused before `op:start` unless the same `op_id` is already in the journal. A half-done move is the only case where the destination may stand in for the source. A leaf whose `to` names another node's folder is told to pass the new file path |
| `plan_update_node` refused a notes-only change | `notes` is validated and counted as a change, and the "Nothing to update" hint lists it |
| a snapshot kept no `## Заметки` | `takeSnapshot` serializes the notes section into the snapshot body; `plan_restore` already reads it back through `extractNotes` |
| `plan_history` used a different path resolver | it resolves the node through `findPlanNode`, like `plan_read`/`plan_restore`: a folder path works, an unknown node is an error with suggestions |
| the journal was reported as `not_a_plan` and issues were attributed to `Projects` | `loadPlanTree` ignores `_journal.md`; `plan_validate` derives `project` from the path relative to `planRoot`, so the project filter keeps real issues |
| growth could be `done` with unfinished steps | `plan_validate` reports `growth_incomplete` with the step titles |
| overview ignored `project`, omitted notes and hid approved goals | `overview(tree, projectFilter)` filters and rejects an unknown project; goals include `proposed` and `approved`; a node result carries `notes: extractNotes(node.body)` |
| archive kept internal links on live paths | the archive builds a `<live> → <_archive>` mapping for the moved subtree and rewrites `parent`/`children`/`influences`/`blocked_by`/`blocks` through `rewriteLinks`, marking the root `archived` in the same commit; the result reports `links_rewritten` |
| influence edges cached target counters | `influenceRow` no longer writes `version`/`revision`, an update deletes legacy fields, and `plan_read` reports the target's current counters |
| the index kept notes that were renamed, deleted or archived | a watcher event that is not one note (directory, plan-system path) schedules a debounced `reconcile()`; `flushPending` deletes a path that moved into `_archive`/`__history` |
| a nested root path was accepted | `plan_create_node` requires a root path to be one project folder, so `<project>/<project>` is refused with the canonical form |

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 397 tests** pass. The watcher branch is not covered by an
automated test; the reconciliation path it calls is the same `reconcile()` the timer uses. macOS and Windows remain
future work.

### 0.21.14 — fixes from the live plan test

Patch release (0.21.13 → 0.21.14). A full plan (57 documents) was written through `plan_*` on a real vault; the findings
below are the ones that changed data, lost readability or returned noise. No tool, input, setting, SDK or host
requirement changes.

| Finding | Fix |
| --- | --- |
| approval placed leaves directly under a trunk | `plan_approve_goal` now writes root → trunk → branch (`steps`) → leaves; `materialized` points at the trunk, and the approval finishes with a structurally valid subtree |
| archiving a node whose kind and folder disagreed moved the parent folder | the archived subtree is derived from the node's own folder and slug (`_archive/<slug>/<slug>.md`); a disagreement between kind and path is refused before the rename, so siblings and their `__history` stay put; a leaf gets its own archive folder instead of colliding with its parent folder's name |
| a kind change left the file and the tags at the old layout | a change between a leaf and a branching node moves the file, its snapshots (rewriting `snapshot_of`) and every link that addresses it (`parent`, `children`, `influences`, `blocked_by`, `blocks`, `materialized`, `goal`); `tags` always follow `plan/<kind>`; `plan_validate` reports `layout_mismatch` and `kind_tag_mismatch` |
| `obsidian_read` lost nested frontmatter | frontmatter is parsed as YAML (nested mappings and lists of mappings survive); a document the parser rejects falls back to the flat reader. `plan_read` returns `formal_text`, `plan`, `brief`, `payload` and `tags`, and a goal's summary uses `formal_text` as its description |
| `obsidian_outline` showed `links: []` for a fresh plan note | outgoing links fall back to the note's own parsed body while the index has not flushed the file; a 404 from Obsidian's metadata cache for a just-created note is still reported as `enrichmentError`, but it no longer erases the links |
| `obsidian_index` failed with `UNIQUE constraint failed: embeddings.chunk_id` | carried vectors are deduplicated per model and inserted with an upsert, so repeated chunk text in one note cannot insert two rows for one new chunk id |
| `plan_search` returned graph/recency neighbours with no lexical match | a hit that contains none of the query words is dropped and counted as `unmatched`; filters (`kind`, `status`, `project`) are unchanged |
| documentation disagreed with behaviour | a snapshot is refused only when its `kind` differs from the live node's (a snapshot taken before a kind change restores once the kinds match again); `planning_available` means the directory resolves, so an empty tree is `empty: true, reason: null` |

An archive still leaves incoming links dangling by design (they resolve to nothing and `plan_validate` reports
`unresolved_link`); that is a fact about the live tree, not a write to invent.

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 386 tests** pass, including new cases for nested
frontmatter, the approval layout, kind-change migration, the archive layout refusal, the two new validation rules,
goal fields in `plan_read`, and the duplicate-chunk reindex. Not exercised against a live Paseo daemon or Obsidian app in
this pass; macOS and Windows remain future work.

### 0.21.13 — check or create the planning folder from the settings screen

Feature release (0.20.13 → 0.21.13) requested by the user: typing "Planning directory" was a guess until the first
`plan_*` call explained a typo, so the field gets two actions. No tool, MCP catalogue or settings key changes; the SDK
and host floor stay as they are.

| Area | Change |
| --- | --- |
| `server/plan/folder.ts` | `planDirectoryState()`: resolves the configured (or typed) folder, reports `exists` / `isDirectory`, and creates it with `recursive: true` only when asked; a status query stays read-only |
| `shared/contracts.ts` | `obsidian-bridge.plan-directory` RPC (`path?`, `create?`) returning `folder`, `absolute`, `exists`, `isDirectory`, `created`, `error` |
| `index.server.ts` | the handler reads the current runtime settings and passes the typed value as an override, so a click does not depend on a save having landed |
| `client/settings-screen.tsx` | "Check folder" and "Create folder" next to "Planning directory", with the result in the section; the message is cleared when the field changes |
| boundary | the same ladder as `plan_*`: `normalizeRoleDir`, then `resolveInsideVault`; a symlinked parent that leads out of the directory is refused before `mkdir`, and the folder is re-resolved afterwards |

Evidence: `npm run typecheck` exit 0; `npm test` **46 suites / 379 tests** pass, including the new
`tests/plan-folder.test.ts`. Not exercised against a live Paseo daemon in this pass; the new screen actions were not
clicked in a running app.

### 0.20.13 — the plugin enforces its own boundary, and planning is project-scoped

Feature release (0.19.13 → 0.20.13) after a permission audit of the plugin's tool surface. The user's framing decided the
scope: an agent started **outside** Paseo runs on permissions the plugin cannot influence, so that fact is documented and
not fought; what the plugin must guarantee is that its own tools cannot leave the configured directory, and that an agent
understands what it is doing with them.

| Area | Change |
| --- | --- |
| `server/vault.ts` | `resolveInsideVault` compares the `realpath` of the target (or nearest existing ancestor) with the root's, so a symlinked note or role directory cannot escape (R1, R2) |
| `server/vault.ts` | `isAllowedDocumentPath` / `extensionRefusal`: only configured extensions, never dot entries or extensionless files (R3) |
| setting `allowedExtensions` | new, default `.md`; `.txt`/`.rst` can be added, `.env`/`.git/config` cannot |
| setting `planRoot` | default `Workspaces` → `Projects` |
| `server/edit.ts` | allowed extensions, and refusals that state the boundary instead of naming a path (R4) |
| `server/plan/project.ts` | project folder from the Git root (`gitRootOf`), no workspace-id fallback; an unknown project is refused (R8) |
| `server/settings-file.ts`, `server/settings-mirror.ts` | the mirror is plugin data: marker `writtenBy`, regular user-owned `0600` file, otherwise ignored as a whole (R5) |
| docs | §16 records the audit registry, the two recorded-but-unimplemented items (R6/R7), the deferred one (R9) and the open ones |

Evidence: `npm run typecheck` exit 0; `npm test` **45 suites / 371 tests** pass, including the new
`tests/boundary.test.ts` (symlinked read, symlinked role directory, symlinked edit, `.env`/`.git/config`/`LICENSE`
refusals, allowlist extension, edit above the directory, mirror provenance) and the new project-scoping tests in
`tests/plan-workspace.test.ts`. Not exercised against a live Paseo daemon or Obsidian application in this pass.

### 0.19.13 — project-scoped planning tree, workspace id in YAML

Patch release (0.19.12 → 0.19.13) correcting the boundary introduced by 0.19.12. The user clarified that the folder
belongs to the **Paseo project**, not to a single workspace: all workspaces of one project are orchestrated by Paseo
and must share the tree, while a different project stays out of reach for `plan_*`.

| Area | Change |
| --- | --- |
| `server/plan/project.ts` | replaces `workspace.ts`; reads `PASEO_AGENT_CWD` for the project name (`OBSIDIAN_PROJECT_NAME` override) and keeps `PASEO_WORKSPACE_ID` as the id to record |
| `server/plan/paths.ts` | root is `<planRoot>/<project>`; `PlanRoot` carries `project` and `workspaceId` instead of a workspace folder |
| plan YAML | `plan_create_node`, `commitNodeChange` and `plan_import` write `workspace_id` from the calling Paseo workspace; `PLAN_KEY_ORDER` places it after `project_key` |
| `plan_scope` | reports `project` and `workspaceId` instead of `workspace`; an empty project tree is still usable |
| instructions | contract sentence, `initialize`, settings hint and the three planning skills describe the project tree and the YAML field |

Evidence: `npm run typecheck` exit 0; `npm test` **44 suites / 358 tests** pass. `tests/plan-workspace.test.ts` now
checks that a second workspace of the same project reads the same tree, that `workspace_id` is written to the file, and
that another project remains out of reach for `plan_*` while readable through `obsidian_*`. Not exercised against a
live Paseo host.

### 0.19.12 — plugin-owned planning root and Paseo workspace scope

Feature release (0.18.12 → 0.19.12). No new tool, setting, SDK requirement or host floor; the change is where existing
`plan_*` paths resolve and who is allowed to create the directory.

| Area | Change |
| --- | --- |
| `server/plan/workspace.ts` | reads `PASEO_WORKSPACE_ID` and `PASEO_AGENT_CWD` inherited by the spawned MCP process; `OBSIDIAN_WORKSPACE_NAME` overrides the name; the name is slugified, with the id as fallback |
| `server/plan/paths.ts` | `resolvePlanRoot()` returns `planRoot/<workspace-name>` and creates missing directories with `recursive: true`; an empty `planRoot` now means the default `Workspaces`, not "not configured"; `{ create: false }` keeps `obsidian_status` free of side effects |
| `server/plan/scope.ts` | `plan_scope` reports `workspace`, `empty` and a usable `planning_available: true` on a newly created empty tree |
| boundary | every `plan_*` path is relative to the workspace folder; `..`, absolute paths and sibling workspace names are refused by the existing `normalizePlanPath`/`resolvePlanPath` ladder |
| document tools | `obsidian_*` still reads any note under `vaultPath`, including another workspace's plans, but only on an explicit user task |
| instructions | `PLAN_CONTRACT_SENTENCE`, `initialize`, the settings hint and all three planning skills state the workspace-scoped root |

Evidence: `npm run typecheck` exit 0; `npm test` **44 suites / 358 tests** pass. New `tests/plan-workspace.test.ts`
covers auto-creation, the default name, a custom root plus override, workspace confinement and cross-workspace reads by
`obsidian_*`. Not exercised against a live Paseo host in this pass.

### 0.18.12 — a continuation primitive for truncated results

Feature release (0.17.12 → 0.18.12). The new tool grows the MCP catalogue from 30 to 31 and the attached Paseo tool
set from 8 to 9. No setting, host floor, SDK requirement or existing tool input was removed; the only behavioural
change to an existing result is `plan_validate.truncated`, which was a count and is now a boolean with the count moved
to `truncated_count`.

| Area | Change |
| --- | --- |
| `shared/continuation.ts`, `server/continuation.ts` | shared zod contract, `[TRUNCATED]` text marker, transport normalization, monotonic text windows, explicit continuation targets |
| tool `obsidian_continue` | re-runs one named tool with the exact arguments from a continuation; refuses malformed objects, unknown targets and recursion |
| `obsidian_search` | `offset` input, `packHitsDetailed()` counters, continuation for omitted hits and further pages |
| `obsidian_read` | `char_offset`/`max_chars` windows with continuation; a whole note still needs no extra call |
| `obsidian_list`, `plan_validate` | `offset` input and continuations for the next page of notes or issues |
| transports | text marker appended in `mcp-server.ts` and `agent-tools.ts`, so clients that render only `text` see the exact next call |
| skills and instructions | `CONTRACT_SENTENCE`, `initialize` and all four `SKILL.md` files teach `[TRUNCATED]` → `obsidian_continue`, never a file tool |

Evidence: `npm run typecheck` exit 0; `npm test` **43 suites / 354 tests** pass (new `tests/continuation.test.ts` covers
the instructions, the text marker, search/read/list continuations and refusals). Not exercised against a live Paseo
host in this pass. Permission-boundary validation and tool escape detection are intentionally deferred to a separate
task.

### 0.17.12 — descriptions point to the `plan_*` tools

Patch release (0.17.11 → 0.17.12). No tool, schema, host floor or runtime behaviour changes: the edit is confined to agent-
and user-facing descriptions. `CONTRACT_SENTENCE` already named `plan_*` as the planning destination; the `initialize`
block, the `mcp-tools.ts` contract comment, the README introduction and the `obsidian-bridge` / `obsidian-planning-create` skills
now agree with it. A legacy archive remains importable through `plan_import`; the `luck-planner-export` format identifier
is a compatibility literal, not a live dependency.

Evidence: `npm run typecheck` exit 0; `npm test` **42 suites / 348 tests** pass. `agent-skill.test.ts` now overrides
`PASEO_HOME` in its fixture: `resolveSkillSource()` prefers the daemon-configured plugin path, which may be an older
installed checkout, and that made a repair assertion compare current text against stale source. Isolating it alongside
`HOME` keeps the test about this checkout. Linux is the primary target; macOS and Windows remain future work.

### 0.17.11 — the three planning skills, and a skill list instead of one skill

Feature release (0.16.11 → 0.17.11), stage 8 of the migration. No new MCP tool: the change is what an agent is told, and
how many skill directories the plugin keeps current.

| Part | Behaviour |
| --- | --- |
| `skills/obsidian-planning-create/SKILL.md` | the shape of a tree (root → one trunk level → branches → sub-branches → leaves), create in order, goals before work, `plan_import` instead of retyping, and the rule that only `plan_*` writes a plan file |
| `skills/obsidian-planning-execute/SKILL.md` | the working loop: `plan_scope` → `plan_read` → `plan_set_status`/`plan_update_node`/`plan_growth`, `plan_link` and `plan_incident`, `plan_move_node`/`plan_archive_node` with `op_id`, `expected_revision` and `accept_external`, and a second agent's view of the same node |
| `skills/obsidian-planning-review/SKILL.md` | plan against fact: `plan_history` and snapshot diffs, what a review must answer, growth as the fact and status as the summary, incidents and cycles, `plan_restore` as a content restore rather than a rollback |
| `server/agent-skill.ts` | `SKILL_DEFINITIONS` list (name + purpose), `resolveSkillSources()`, `skillStatuses()` one row per root per skill, install/verify/remove over the whole list, `SKILL_NAME` still pointing at `obsidian-bridge` |
| `CONTRACT_SENTENCE` and `mcpInstructions` | the `planRoot` boundary and the ban on `obsidian_edit`/`obsidian_write_*`/`shell`/`write`/`patch` against plan files now arrive with every tool description and with the `initialize` block, together with the names of the four skills |

Evidence: `npm run typecheck` exit 0; `npm test` **42 suites / 348 tests** pass. `agent-skill.test.ts` now checks that
every skill has Agent Skills frontmatter, names its tools and carries no machine-specific absolute path; that installing
a root writes four directories, that removing a root removes all four and spares another plugin's skill, that a drifted
`obsidian-planning-execute` is the only thing repaired, and that the settings list has one row per skill per root.
`mcp-tools.test.ts` checks the `planRoot` boundary and the skill names in the `initialize` instructions. Linux stays the
primary target; macOS and Windows remain future work, as `__compatibility.md` records.

### 0.16.11 — integrity report and import from luck_tree_export

Feature release (0.15.11 → 0.16.11), stage 7 of the migration. The catalogue grows to 30 tools. Both new tools are about
the same fact: the plan is a directory of files, so the invariants a database would enforce have to be *checked*, and the
way in from the source plugin has to prove the graph before it writes anything.

| Tool / module | Behaviour |
| --- | --- |
| `plan_validate` | one report of every issue the file model can have: `unresolved_link` (every link field), `body_divergence`, `orphan`, `missing_root`/`multiple_roots`, `invalid_parent_kind`, `invalid_status`, `missing_counters`, `missing_id`/`duplicate_id`, `leaf_with_children`, `bee_cycle`, `unfinished_operation`, `not_a_plan` |
| `plan_import` | reads a `.json.zip` written by `luck_tree_export` (or the extracted `.json`), verifies it whole, rebuilds the hierarchy as folders and links, keeps every original id as `legacy_id`; `dry_run` defaults to true, `include_archived` defaults to true, a repeat answers `unchanged` |
| `server/plan/validate.ts` | tree walk, link resolution, body comparison, journal scan for `op:start` without `op:done`, cycle de-duplication, `project`/`limit` scoping |
| `server/plan/import.ts` | zip reader (central directory, stored + deflate), export validation, path assignment (`<project>/<slug>/<slug>.md`, leaves `<parent>/<slug>.md`), incident/goal/growth mapping, op markers |
| `resolvePlanRoot(settings, { allowMissing })` | the one boundary change: `plan_import` plans against a missing root and creates it only when it writes |

Evidence: `npm run typecheck` exit 0; `npm test` **42 suites / 344 tests** pass. `plan-validate.test.ts` breaks one
invariant per case on the real fixture (dangling link, orphan, non-plan file, hand-edited body, unfinished operation,
duplicate id, cycle reported once, `limit`/`truncated`, and a read that changes no bytes); `plan-import.test.ts` drives a
document built from the source plugin's own `exportDocumentSchema`, including a hand-built `.json.zip`, and checks the
rebuilt links, the incident's `blocks`/the leaf's `blocked_by`, the goal's `plan`/`materialized`, growth on its subject,
`legacy_id` idempotency and the read-only gate. Not done yet, by design: the SKILL files (stage 8).

### 0.15.11 — multi-file operations: move, archive, approve, restore

Feature release (0.14.11 → 0.15.11), stage 6 of the migration. The catalogue grows to 28 tools. An operation is a
resumable sequence rather than a transaction: `op:start <uuid>` in the project journal, the filesystem steps, the link
and structural rewrites through `commitNodeChange`, then `op:done <uuid>`.

| Tool / module | Behaviour |
| --- | --- |
| `plan_move_node` | renames the node's folder (or the leaf's file), rewrites `parent`/`children` inside the subtree and `influences`/`blocked_by`/`blocks`/`materialized` everywhere, carries the leaf's `__history` along and snapshots every changed file; the old parent loses the child, the new parent gains it |
| `plan_archive_node` | renames the folder into `<project>/_archive/<slug>`, sets `archived`, drops it from the parent's `children`; nothing is deleted and the history moves with it |
| `plan_approve_goal` | `proposed` → trunk named after the goal plus one leaf per `plan:` step linked back through `goal:`, with `materialized` set on the goal; refused when the approving agent created the goal, for a non-proposed goal and for a goal without steps |
| `plan_restore` | reads `__history/<slug>.v<v>.r<r>.md` and writes its content as `revision + 1` with `restored_from`, keeping the live relations and the line's version |
| `server/plan/ops.ts` | journal markers, `op_id` resumption, link rewriting, subtree rename, goal materialisation |
| `server/plan/restore.ts` | snapshot read, content-only restore, kind-change refusal |

Evidence: `npm run typecheck` exit 0; `npm test` **40 suites / 327 tests** pass, including a subtree move whose links
follow it, a resume after a rename that writes exactly one `op:done`, an archive that leaves search silent, the approval
gate (creator ≠ approver, user approval, second approval), and a restore that keeps relations while refusing a kind
change. Not done yet, by design: `plan_validate` and `plan_import` (stage 7) and the SKILL files (stage 8).

### 0.14.11 — links, incidents, goals and growth

Feature release (0.13.11 → 0.14.11), stage 5 of the migration. The catalogue grows to 24 tools; the four new ones write
relations rather than tree files, and all of them reuse the stage-4 write path.

| Tool / module | Behaviour |
| --- | --- |
| `plan_link` | creates, updates or removes one bee on the source's `influences:`; both ends must be leaves of the same project, a self-loop is refused, an illegal bee transition lists what is allowed, and `remove: true` drops the edge (a second removal is a no-op) |
| `plan_incident` | creates `<project>/_incidents/<slug>.md` or updates it, and keeps `blocks:`/`blocked_by:` in sync on both sides; only `open`/`investigating` block, so resolving an incident unblocks its leaves without rewriting them; a status change is refused with a pointer to `plan_set_status` |
| `plan_goal` | `create` (draft, steps with stable `s1…` ids), `update` (formal text, steps, notes, project) and `propose` (draft → proposed); approval stays with `plan_approve_goal` |
| `plan_growth` | upserts `growth:` on a node or goal: status, summary, progress 0–100 and steps; steps merge by title, `replace: true` starts over; an incident is refused as a subject |
| `server/plan/write.ts` | exports `loadWritableNode` (read + `expected_revision` + `accept_external`) and `commitNodeChange` (snapshot, counters, body, temp + rename), so every new write takes the same path |

Evidence: `npm run typecheck` exit 0; `npm test` **36 suites / 311 tests** pass, covering the edge read from both sides,
self-loop and cross-project refusals, incident create/attach/detach, `blocking: false` after `resolved`, the goal
draft → proposed flow with its snapshot, growth merge/replace, and the refusals that write nothing. Not done yet, by
design: multi-file operations (`plan_move_node`, `plan_archive_node`, `plan_approve_goal`, `plan_restore`), validation,
import and the SKILL files.

### 0.13.11 — writing a plan: create, update, status, history

Feature release (0.12.11 → 0.13.11), stage 4 of the migration. The catalogue grows to 20 tools; four of them write and
one reads history, and the document tools now use the same write gate.

| Tool / module | Behaviour |
| --- | --- |
| `plan_create_node` | one node file (`auth/auth.md`, a leaf in its parent's folder), `version: 1`/`revision: 1`, parent's `children` updated (its own revision bump and snapshot), journal line; refuses an existing file, an orphan and a child kind the parent forbids |
| `plan_update_node` | description, name, brief, payload, `## Заметки`, kind; snapshot first; revision +1, or version +1 and revision 1 on a kind change; a leaf↔branching change also moves the file and its snapshots and rewrites the links to it; `expected_revision` and `accept_external` gates |
| `plan_set_status` | one transition per call for nodes, incidents and goals; illegal and no-op moves refuse and list the allowed targets; a user-set status needs `reason`; snapshot `status_change` |
| `plan_history` | lists snapshots (version, revision, reason, time, actor) or reads one by `version`/`revision`; the only reader of `__history` |
| `server/write-gate.ts` | the `readOnly`/`maxWriteChars` refusal extracted from `mcp-tools.ts` and shared with the planning writes; `readOnly` is checked before the file is even read |
| `server/plan/journal.ts` | append-only `_journal.md`: `at · tool · [[node]] · v1 r4 → r5 · actor · status · reason` |

Evidence: `npm run typecheck` exit 0; `npm test` **33 suites / 289 tests** pass, covering v1 r1 creation with the parent
link and snapshot, the v1 r1 → snapshot v1 r1 → r2 update, the kind change to v2 r1, stale revision, external edit,
illegal/no-op transitions, the user-override reason rule, `readOnly` on every write, and history listing/reading. Not
done yet, by design: links, incidents, goals, growth, multi-file operations (`plan_move_node`, `plan_archive_node`,
`plan_restore`), validation and import.

### 0.12.11 — reading a plan: overview, node context, search

Feature release (0.11.12 → 0.12.11), stage 3 of the migration: the plan becomes readable. Two tools are added and the
catalogue grows to 16; no write exists yet.

| Tool / module | Behaviour |
| --- | --- |
| `plan_read` (no path) | project overview: every first-level project with its root node, its trunks, `counts.byKind`, open incidents (`open`/`investigating`) and proposed goals; non-plan files under the root are listed in `skipped` |
| `plan_read` (path) | node context: `node`, `parent`, `ancestors` (root → parent), `children` (frontmatter plus reverse `parent` edges), `siblings`, `influences`, `influencedBy` (the reverse edge Obsidian shows as a backlink), `blockedBy` with a `blocking` flag, `blocks`, `goal`, `growth`, `unresolved`, and `beeCycle` |
| path forms | `centurion`, `centurion/backend/auth`, `centurion/backend/auth/auth.md` all reach the node; an unknown path returns up to five `suggestions` |
| refusals | a path outside the root, `__history`/`_archive` (pointing at `plan_history`), or an unconfigured/missing root |
| `plan_search` | `searchIndex` over the vault index with `folder = planRoot`, then a hard prefix check, `__history`/`_archive` refusal, `kind`/`status`/`project` filters from frontmatter, one row per note, `limit` 1–50, and counts of `skipped` non-plan hits |

A cycle is reported, not forbidden: only `active`/`watching` influences count, so the answer is the list of plan paths
from the node back to itself. A resolved influence is a historical fact and cannot order work.

Evidence: `npm run typecheck` exit 0; `npm test` **30 suites / 262 tests** pass, including the A→B→C→A cycle, the
pair loop in the fixture, negative search cases (a note outside the root, a snapshot, an archived node, a non-plan file
inside the root) and the refusals. Not done yet, by design: writing nodes and snapshots (stage 4), links, goals,
incidents, growth, operations, validation and import.

### 0.11.12 — the plan file format and snapshots

Internal stage 2 of the migration, released as a patch because no tool changed behaviour: the modules it adds are the
ones `plan_read`, `plan_update_node` and `plan_history` will call.

| Module | Contents |
| --- | --- |
| `model.ts` | `PLAN_KINDS`, `NODE_KINDS`, `ALLOWED_CHILD_KINDS`, `LEAF_STATUSES` + `LEAF_TRANSITIONS`, bee/incident/goal/growth dictionaries, `BLOCKING_INCIDENT_STATUSES`, `SNAPSHOT_REASONS`, `PLAN_KEY_ORDER`, `linkLabel` — ported from `luck-planner shared/tree.ts` without adding a status |
| `frontmatter.ts` | `parsePlanDocument` / `serializePlanDocument` on the `yaml` package (new dependency); key order preserved, duplicate keys refused, a file that does not parse never rewritten |
| `sections.ts` | `renderPlanBody` writes `# <name>`, the description and `## Влияния`, `## Блокировки`, `## Дети`, `## Журнал` from frontmatter, keeps `## Заметки`, writes `—` for an empty section; `bodyMatchesFrontmatter` is the divergence check `plan_validate` uses, from the first generated section on |
| `snapshot.ts` | `snapshotFileName`/`parseSnapshotFileName`/`snapshotPathFor` (`<dir>/__history/<slug>.v<v>.r<r>.md`), `buildSnapshot` (state **before** the write, relation fields dropped), `isSnapshotFrontmatter` |

Evidence: `npm run typecheck` exit 0; `npm test` **28 suites / 241 tests** pass, including round-trip over every fixture
document (same keys, same order, same body), status-change round-trip and the snapshot-naming matrix. Nothing is wired
to a tool yet: `plan_scope` is still the only `plan_*` tool.

### 0.11.11 — the planning root and its boundary

Feature release (0.10.11 → 0.11.11), the first stage of the `luck-planner` migration (§15). It adds one setting,
one tool and one boundary, and changes nothing the document tools already answered.

| Change | Behaviour |
| --- | --- |
| `planRoot` setting | vault-relative, default `Workspaces`; mirrored to the MCP settings file and read from `OBSIDIAN_PLAN_ROOT` when set; shown in the settings screen and as `plan` in `obsidian_status` |
| `server/plan/paths.ts` | `resolvePlanRoot` (vault root → `normalizeRoleDir` → `resolveInsideVault` → `realpath` containment) and `resolvePlanPath` (same ladder for a plan-relative path, with the nearest existing ancestor resolved so a symlink out of the root is caught before a write) |
| `plan_scope` | `planning_available`, `reason` (`not_configured`/`invalid`/`missing`/`empty`), resolved root and path, project list, document count, `writesEnabled`, limits, and the hidden system directories; answered before the index is opened and never creates a directory |
| `__history` / `_archive` | skipped by `walkMarkdown` and by the watcher, so they never reach FTS, search, listings or counts; `obsidian_read`, `obsidian_outline` and `obsidian_edit` refuse a path inside them |

The refusals are the point: a snapshot is history, not a note. If it were indexed, every revision would compete with
the live node in search, and an agent could “fix” the past. The boundary is enforced in code, not in a skill.

Evidence: `npm run typecheck` exit 0; `npm test` **24 suites / 195 tests** pass, including `plan-paths`,
`plan-scope` and the new history/archive case in `indexer`. Not done at this stage, by design: reading a plan node,
writing one, snapshots, links, goals, incidents, growth, `plan_validate`, `plan_import`, the three planning skills and
the dashboard (§15).

### 0.10.11 — edit recovery, Obsidian formats, scan truth, port audit

Feature release (0.9.11 → 0.10.11). The scope was agreed after a review of proposed
improvements; the two items that were **not** built are recorded at the end.

#### Actionable `obsidian_edit` refusals (`server/fragment-match.ts`)

`fragment-match.ts` owns the matching rules and `edit.ts` only writes:

- exact match first; then the same fragment with the note's CRLF endings; then, with
  `ignore_whitespace: true`, a comparison where every whitespace run collapses to one
  space. Each step still requires **exactly one** occurrence, and the whitespace step
  maps normalized offsets back through an offset table, so it cannot drift into a
  neighbouring line;
- a miss returns `suggestions`: the closest windows of the note (token Sørensen–Dice,
  windows of the fragment's line count ±1, equal overlap prefers the tighter window),
  each with a 1-based line number. An ambiguous fragment returns the lines where it
  occurs. The MCP result carries the same data in `structuredContent` (0.5.6's lesson:
  some clients render only that);
- nothing is ever applied from a suggestion. A refusal is information.

#### Callout types and Dataview inline fields (`parse.ts`, `store.ts`)

- `extractCallout()` records the first `> [!type]` in a chunk; `chunks.callout` stores
  it (`SCHEMA_VERSION` 3) and `obsidian_search` renders ` [!warning]` in the packed
  answer with a `callout` field per hit. Existing indexes gain the column through
  `ALTER TABLE`; their rows stay NULL until each note is read again — no wipe and no
  forced reindex for a display-only field.
- `extractInlineFields()` collects `key:: value` and `[key with spaces]:: value` outside
  code fences; `obsidian_outline` returns them as `inlineFields`. They were already
  searchable as body text; this makes them readable as fields.
- Retrieval weights are unchanged: no callout boost was added, because it cannot be
  justified without a measurement (`obsidian_diagnose` is the tool for that).

#### Scan truth in status (`scan.ts`, `indexer.ts`)

`ScanOutcome` now reports `skipped` (over 4 MiB / not a regular file), `unreadable`
(permissions, I/O, a vanished file) and `full`. The indexer keeps the last outcome and
the last full-sync timestamp (also persisted as `last_full_scan_ms`), and `VaultStatus`
exposes both as `scan` and `lastFullScanAt`; the screen prints them. Before this, those
counts existed only in a log line.

#### One embedding job per burst (`indexer.ts`, `embed/job.ts`)

Watched-note flushes no longer call `ensureEmbeddings()` directly: they schedule it
`EMBEDDING_QUIET_MS` (12 s) after the last change, so a Git pull or a Syncthing burst
is embedded once. `EmbedJob` gained a change listener, and the indexer throttles it to a
status push every 750 ms — progress and completion now reach a subscribed panel.

#### Windows half of the port audit (`edit.ts`, `mcp-launch.ts`)

- `replaceFile()` retries `EPERM`/`EBUSY`/`EACCES` five times with a short sync pause
  (the edit path is synchronous by design) and then reports a lock-specific message
  naming Obsidian, a sync client and antivirus, instead of a raw errno.
- `nodeBinaryNames()` probes `node.exe` as well as `node` on Windows, and the PATH scan
  uses the same list.

Linux remains the primary platform; macOS and Windows are still "future work" — this is
the audit, not a support claim.

#### Not built (agreed)

- **Obsidian Canvas** is the declared next stage; requirements are being collected.
- **Link-graph visualization** is deferred: the screen is React Native with no
  SVG/DOM renderer (a bundled dependency and layout cost), and the useful half —
  isolated notes, hubs, unresolved links — is data the index already holds and can be
  surfaced as a cheap panel card first. Recorded in §14.

**Verification.** `npm run typecheck` exit 0; `npm test` **22 suites / 164 tests** pass,
including `fragment-match` (8), edit refusals and `ignore_whitespace` (4), callouts and
inline fields (8), scan metrics (2) and the Node binary names (2).

### 0.9.11 — the four 0.16.0 recommendations, implemented

Feature release (0.8.11 → 0.9.11, second digit +1, third preserved). Every item
uses a capability the 0.16.0 SDK already ships; nothing existing changed shape.

#### A stable MCP path, and healing of older saved entries (`server/mcp-stable.ts`)

The failure it closes: `agent.create.before` writes an absolute path into the
agent's *saved* configuration, and `paseo plugin update` replaces the versioned
checkout (`$PASEO_HOME/plugins/obsidian-bridge/<install-uuid>/checkout/…`), so an
agent created before the update keeps launching a file that no longer exists.
The open hook cannot repair it — the saved name collides, so it stands down.

- On every start `ensureStableEntry()` copies the installed
  `dist/mcp-server.js` to `$PASEO_HOME/plugins/obsidian-bridge/mcp-server.js`
  (the directory that already holds the settings mirror and the model cache), and
  `resolveMcpEntry()` prefers *that* path. Only a copy made by the current run is
  preferred, so a stale copy from an older version is never used.
- `healStaleSavedEntries()` walks `$PASEO_HOME/agents/*/*.json`, inspects only
  the `obsidian-bridge` entry, and restores the bundle at a missing path **only**
  when it lives under this plugin's directory; anything else is logged and left
  alone. Config-file registrations (OpenCode, Kilo, Cline) pick the stable path up
  by the existing refresh on load and on the five-minute timer.

Sketch of the single remaining gap: an agent whose saved entry names a checkout
path outside `$PASEO_HOME/plugins/obsidian-bridge/` is reported, not rewritten.

#### Live status stream (`obsidian-bridge.status-stream`)

- `defineSubscription` in `shared/contracts.ts`; the event is `{ at, status }`
  carrying the complete `VaultStatus`, so a missed event cannot leave a panel stale.
- `VaultIndexer.subscribeStatus()` publishes on `scanNow`, on a watched-note flush
  that changed something, on a reconcile, and on every `reconfigure` (which is
  what a settings change and the start-up scan call).
- The handler pushes once on subscribe and unsubscribes on `context.signal.abort`; `stop` also
  clears a pending push.
- Since 0.32.3 the pushes are coalesced: `STATUS_PUSH_INTERVAL_MS` (400 ms) is the smallest gap
  between two events, so the burst a scan emits (start, a flush per changed note, finish) reaches the
  client as the latest snapshot instead of one event per note. Every event carries the whole status,
  so a coalesced burst loses nothing.
- The screen and the workspace tab use `useSubscription`; the one-shot `vaultStatus`
  read stays for the first paint and for a host older than 0.16.0.

#### Composer control: insert note links for the prompt

`client/composer-item.tsx` registers a host `Action` through
`client.addComposerItem`. It searches `useComposer().prompt` (capped at 512
characters) through the same `obsidian-bridge.search` RPC the panels use, and
inserts one `- [[path#heading|title]]` line per hit at the cursor through
`composer.insertText`. The exact link form lives in `shared/citations.ts` so it
is unit-tested without a React host. No hit is an error (the host shows it as a
toast); nothing is written to the vault.

#### Per-agent injection marker (`server/injection.ts`)

The marker `{ mode, reason, at }` is stored under the plugin's own metadata key,
`obsidian-bridge`:

| Hook | Where the marker goes | Modes it can write |
| --- | --- | --- |
| `agent.create.before` | the hook's returned `metadata`, persisted with the agent | `mcp`, `config`, `skipped` |
| `agent.open.before` | `paseo.agents.ref(id).setMetadata(…)`, fire-and-forget, only when the mode changed and never for `purpose: "history"` | `mcp`, `tool`, `config`, `skipped` |

The open hook must not return `metadata` — 0.16.0 allows only `env`, `tools` and
`mcpServers` there and fails the open otherwise (the `bunny-search` 0.7.5 bug). A
recorded `mcp` marker also suppresses the capability probe: the provider already
accepted a server for that agent, so the answer cannot have changed. Read-back is
fail-safe — a missing, foreign or malformed value claims nothing.

**Verification.** `npm run typecheck` (`tsc -b`, three projects) exit 0;
`npm test` **17 suites / 138 tests** pass, including new suites for the stable
copy and healing (5), the marker and citation text (8) and two new session-open
cases (marker `mcp` skips the probe; `tool`/`config` still probe). The live host
behaviour — a real `addSubscription` push and a rendered composer control — is
host-side and is exercised at runtime, not by this build.

### 0.8.11 — Paseo 0.16.0 compatibility pass

Documentation and pin only; no runtime code changed, so the patch version moved
0.8.10 → 0.8.11 (the SDK dev pin moved `^0.15.0` → `^0.16.0`, the floor stayed
`>=0.15.0`). Evidence and the change-by-change table live in
[`__compatibility.md`](./__compatibility.md); the short version:

- 0.16.0's one breaking change, the removal of `agent.turn.after.timeline`, is
  unused: the plugin registers `agent.create.before` and `agent.open.before` only.
- The 0.16.0 daemon allows `agent.open.before` to change only `env`, `tools` and
  `mcpServers`, and fails the open on anything else (that is what broke
  `bunny-search` 0.7.5 and `command-center` 0.13.2 in this repository). The hook
  here already returns `request` unchanged or `{ ...request, tools, mcpServers }`
  and never returns a changed `metadata`, so it complies without a change.
- 0.16.0's fix for plugin RPCs whose input/output schema uses a transform works in
  the plugin's favour: every RPC input uses `z.string().trim()`.
- The OpenCode shared-service restriction is unchanged, so the config-file
  registration path stays the primary one for OpenCode and Kilo.

The pass's open recommendations (not implemented):

1. **A stable MCP bundle path.** `agent.create.before` saves an absolute path into
   the agent's configuration, and a plugin update replaces the checkout, so an
   agent created before the update keeps launching a missing file while the open
   hook stands down because the saved name exists. `bunny-search` 0.7.6 solved
   the same failure with a copy under `$PASEO_HOME/plugins/<id>/`; the resolution
   here already lists that path last, nothing writes it.
2. **Subscriptions.** `addSubscription` (0.16.0) would replace the panels' polling
   with pushed status/scan-progress events, the same pattern `bunny-search` 0.7.5
   uses.
3. **A composer control.** The attachment source attaches a whole note; a composer
   action that inserts `[[note]]` or a citation at the cursor is the smaller,
   more precise gesture.
4. **A per-agent injection marker.** `agent.create.before` may return `metadata`;
   the open hook would have to write it through `setMetadata` instead of the
   result, which turns "which agents actually got the tools" into daemon data.

### 0.8.10

- **An agent spent a whole turn discovering tool names instead of asking the vault.** Measured on Paseo 0.15.4 with an
  OpenCode agent asked whether a named document existed: its catalogue showed `obsidian-bridge (13 tools, 2 shown)`, the
  skill was visible only as its description, and the agent tried `search`, then `obsidian_find_notes`, then listed MCP
  resources before it reached `obsidian_search` — the document was found in the end, but the cost defeats the plugin.
  The `initialize` instructions now carry the complete index (`Tools in this server (13):` plus one line per name with its
  title, generated from `MCP_TOOLS`), and state the shortcut explicitly: call `obsidian_search` with words from the
  title, then `obsidian_read` (or `obsidian_outline` first for a long note), and do not probe for names or fall back to
  `glob`/`grep`/`read`. The skill description in `SKILL.md` frontmatter now names the tools too, so a runtime that shows
  only the description still answers "what can I call?". Tests: `tests/mcp-tools.test.ts` (every `MCP_TOOLS` name and
  the count appear in the instructions).

### 0.8.9

- **The settings screen refused to open after the update: "Settings are invalid: Settings version 2 requires a migration".**
  Measured on a 0.4.1 → 0.8.8 update: the host store still held `{version: 2, values: …}` (written by the 0.3.x/0.2.x
  schema), the definition declares version 4, and `defineSettings` had no `migrate` hook — the host only falls back to the
  schema when the stored version matches, so it reported the document as invalid and no setting could be edited. The
  semantic (0.3.0) and enrichment (0.4.0) bumps were additive, which is why the version was never lowered again and the
  gap stayed invisible until an old install upgraded. `shared/settings.ts` now passes `migrate`, which keeps the stored
  values (the schema fills every key the older document never had) and lets the host persist the document at the current
  version — the repair therefore survives a restart. Tests: `tests/settings-migration.test.ts` (version 2 document keeps
  its values and gains the newer defaults, unknown keys are dropped, a non-object document falls back to defaults).

### 0.8.8

- **A registration written during `paseo plugin update` pointed at a replaced checkout.** Measured: Cline's entry named
  `…/obsidian-bridge/efa423e0…/checkout/…/dist/mcp-server.js`, a directory the update had already removed, so Cline failed
  to spawn the server and a real Cline agent reported `OBSIDIAN_TOOLS=no` while the same agent saw `memory-flash` tools.
  Two fixes: `upToDate` now also requires the registered script path to exist (a moved install shows as outdated instead of
  current), and the five-minute check re-runs `syncConfigRegistration()`, so a stale entry heals without the user opening
  settings. Registration is skipped when the entry is already current, so the periodic check does not rewrite config files.

### 0.8.7

- **A Cline agent had no Obsidian tools.** Measured with a real Cline agent on Paseo 0.15.4: it loaded the skill and
  answered `OBSIDIAN_TOOLS=no` — Cline accepts `mcpServers` in the session payload but only connects remote servers from
  it and spawns no stdio server. `server/cline-mcp.ts` writes the entry into Cline's own
  `~/.cline/data/settings/cline_mcp_settings.json` (`{ mcpServers: { "obsidian-bridge": { transport: { type: "stdio",
  command, args } } } }`), preserving other servers, refusing an unparseable file, and skipping a machine without
  `~/.cline`. `agentConfigCoversProvider("cline")` now reports the same coverage as OpenCode/Kilo, so no duplicate
  injection is attempted. New switch `registerClineMcp` (default on).
- **Skill currency is now enforced, not hoped for.** `verifyAgentSkill()` compares every installed copy with the checkout
  and rewrites what drifted; it runs on load, after a settings change and on a five-minute timer (`skillCheckTimer`,
  cleared on shutdown). The skill roots grew to the directories the installed agents actually read: `~/.agents/skills`
  (checked first), `~/.config/opencode/skills`, `~/.opencode/skills`, `~/.cline/skills`, `~/.kilo/skills`,
  `$KIMI_CODE_HOME/skills`, `~/.qwen/skills`, `~/.codex/skills`, `~/.claude/skills` — still only those that exist.
- **"Installed correctly" is visible.** New RPC `obsidian-bridge.agent-integration` and an *Installation* card in the
  settings screen list every agent config (detected / registered / outdated / error, with the path) and every skill copy
  (installed / current / stale / missing), with a *Check again* action.
- Tests: `tests/cline-mcp.test.ts` (6 cases: entry shape, foreign servers preserved, outdated entry reported, selective
  removal, Cline absent, unparseable file untouched) and three new `tests/agent-skill.test.ts` cases (repair of a
  hand-edited skill, root list incl. shared/Cline/Kilo with `~/.agents` first, per-root status rows).

### 0.7.7

- **Agents had tool schemas but no instructions on how to use a vault well.** Added the plugin's own Agent Skill,
  `skills/obsidian-bridge/SKILL.md` (frontmatter `name`/`description`, per the Agent Skills specification): the read →
  cite workflow, heading-scoped reads for long reports, where a write is allowed, the exactly-once `old_text` rule of
  `obsidian_edit`, the difference between appending a section and editing a note, and the Obsidian Flavored Markdown
  vocabulary (wikilinks, embeds, callouts, properties, tags, highlights, math, Mermaid, footnotes). Paseo 0.15.x has no
  skill API, so `server/agent-skill.ts` installs the file where the agent runtimes already look for one
  (`~/.config/opencode/skills`, `~/.opencode/skills`, `~/.agents/skills`, `~/.claude/skills`), touching only roots that
  exist, rewriting only when the content differs, and removing `obsidian-bridge/` when `installAgentSkill` is off. The MCP
  `initialize` instructions also point at the skill by name.
- **The official skills stay upstream.** `obsidianmd/obsidian-skills` is the reference for Obsidian Flavored Markdown,
  Bases, JSON Canvas, the Obsidian CLI, Headless Sync, Defuddle and Knap (seven skills in 1.2.4, 2026-12-14); it is
  linked from the README, `__compatibility.md` and from the skill's own References section, but it is not vendored: the
  plugin's skill is the controllable one, versioned and reviewed in this repository, and it only restates the Markdown
  vocabulary an agent needs for the notes the bridge writes (refreshed in 0.33.1).
- Tests: `tests/agent-skill.test.ts` (7 cases: frontmatter of the shipped skill, source resolution, install only into
  existing roots, idempotent reinstall, stale replacement, removal that spares other skills, no-root case).

### 0.6.7

- **Notes outside the three roles could be read but never edited**, so a document the user moved into a project folder was
  untouchable: every write tool is role-scoped and append-only. Added `obsidian_edit` (`server/edit.ts`): exact-fragment
  replacement by vault path, exactly-one-occurrence rule, realpath symlink boundary, atomic replace guarded by size+mtime,
  CRLF-aware matching, `readOnly`/`maxWriteChars`/4 MiB limits. Tests: `tests/edit.test.ts` (10 cases: role-less folder,
  multi-line and deletion, ambiguity, missing fragment, missing file, path escape, symlink escape, CRLF, no-op/empty, size
  limit) plus the tool-level cases in `tests/mcp-tools.test.ts` (workspace role, `readOnly`, path above the vault).

### 0.5.7

- **A plugin update took the tools away from a running agent.** `paseo plugin update` stops the old plugin, whose cleanup
  removed the config entry; the live OpenCode session reloaded its config in that window and dropped the whole
  `obsidian-bridge` namespace mid-turn (`the obsidian-bridge namespace is no longer available`), with the new plugin
  re-registering a moment later. The entry now stays on shutdown and is removed only through the settings switch; a stale
  entry after an uninstall is the cheaper failure.

### 0.5.6

- **An OpenCode agent read a note and got no text.** `obsidian_read` put the body in the MCP text block only; OpenCode
  renders `structuredContent`, so the agent saw path, title, headings and `truncated: false` with nothing to read. The body
  is now also `content` in the structured result.
- **A long headingless file outranked the note that matched every word.** Chunk rows were fused one by one, so a converted
  export with dozens of matching chunks under a single empty heading summed dozens of RRF contributions into one entry
  (`0.196` against `0.05` for the real match). Chunks and semantic neighbours are now deduplicated per note before fusion,
  which also keeps one hit per note instead of several chunks of it. Measured on the vault: the moved test note went from
  rank 5 / miss to rank 1 for its own key phrases ("vncpasswd Remmina KRDC gvncviewer", "KRDC Vinagre gvncviewer").
  Tests: body-in-structuredContent case and the ranking case in `tests/mcp-tools.test.ts`.

### 0.5.5

- **0.5.4's settings version bump invalidated every stored document.** Raising `version` to 5 made the host report the
  existing document (version 4, without `registerOpencodeMcp`) as invalid, the plugin fell back to the mirrored file for
  runtime settings, and the registration gate read "off" — so the new entry was immediately removed again. The version
  stays at 4: a stored document without the new key validates to its schema default. The gate now also defaults to on
  when the store is unreadable, matching the schema, so a broken document cannot silently take the tools away.

### 0.5.4

- **An OpenCode agent never saw the Obsidian tools in Paseo 0.15.4.** Two host behaviours conspired: a saved MCP server on
  an OpenCode agent is refused when the shared OpenCode service is registered (`Custom OpenCode MCP servers … require an
  isolated server`), so the daemon reports `supportsMcpServers: false` and the launch-only contribution is skipped; and
  OpenCode does not surface Paseo's attached tools. The plugin now registers its server in the agents' own config files
  (`~/.config/opencode/opencode.json` → `mcp.obsidian-bridge`, same format for Kilo), the way `memory-flash` reaches the
  same agents. `agentConfigCoversProvider` makes the decision skip a launch-only contribution for a covered provider, and
  `agent.create.before` no longer saves a server for one either. Files: `server/opencode-mcp.ts` (new), `index.server.ts`,
  `server/session-open.ts`, `shared/settings.ts` (version 5), settings screen; tests: `tests/opencode-mcp.test.ts`
  (7 cases: create, foreign keys preserved, stale entry refreshed, selective removal, commented file untouched, absent
  file, foreign providers) and the `configCovered` cases in `tests/session-open.test.ts`.

### 0.4.4

- **`obsidian_status` reported `events: false` while four vault streams were open.** The event subscriptions belong to the
  plugin process; every agent spawns its own short-lived stdio MCP server, which has none, so the status builder filled
  those two fields with literals. `EnrichmentService` now publishes `{events, lastEventAt}` to
  `$PASEO_HOME/plugins/obsidian-bridge/enrichment-state.json` on every transition (probe, subscription, each vault event,
  stop), and the MCP status reads that record — still only when the probe answers, so a closed Obsidian never reports
  live events. Files: `server/enrichment-state.ts` (new), `server/enrichment.ts`, `server/indexer.ts`, `server/mcp-tools.ts`;
  tests: `tests/enrichment-state.test.ts` (round-trip, data-directory location, absent record, corrupt record).

### 0.4.3

- **Agents created in Paseo never received the Obsidian tools.** `agent.open.before` fires for a new agent before Paseo
  writes its record, so the saved-configuration lookup returned `missing` and the decision took the attached-tools
  branch; once 0.4.2 let that branch through, the capability probe on a not-yet-started agent answered `null`, which fell
  back to attached tools again. OpenCode and Cline surface only MCP servers, so a freshly created agent saw no
  `obsidian_*` tools at all, while resumed agents kept working. Creation now goes through `agent.create.before` and is
  saved in the agent's own `config.mcpServers`; `agent.open.before` skips `reason: "create"` instead of racing the saved
  entry, and keeps handling every later open, where it still cannot inject when the record is unreadable or the provider
  has no MCP support (attached tools are the fallback there). Same pattern as `memory-flash`, `bunny-search` and
  `luck-planner` in this repository. Tests: `leaves creation to the create hook instead of failing on the absent record`,
  `asks the daemon only when an MCP contribution is possible`.
- **Verified live** on a real installation (Paseo 0.15.4, vault `/home/sirafim/.obsidian/Main/Paseo`, 80 notes,
  1 684 chunks): Local REST API 5.5.2 probe, `POST /search/simple/`, note metadata and four SSE event streams all answer;
  semantic coverage 1 684/1 684; `obsidian_diagnose` recall@5 1.0 lexical and hybrid.

### 0.4.1

- **Event subscriptions now send an always-true JsonLogic filter.** An empty rule is not guaranteed to match, which could
  have produced a healthy subscription that filtered every vault event out.
- **No reconnect loop for permanent failures.** A rejected key or an API without event routes (401/403/404/405) is
  reported once instead of retried every five seconds; the filesystem watcher keeps working.
- **Enrichment self-heals.** A probe that fails because Obsidian is closed is retried every 60 s, so starting Obsidian
  after the plugin no longer requires re-saving the settings.

### 0.3.2

- **A one-line edit re-embedded the whole note.** Vectors were keyed by chunk id and every note write recreates its chunks,
  so all vectors of the edited note were dropped. `upsertNote` now snapshots them by `text_hash` and re-attaches the ones
  whose text is byte-identical; only the changed section (and any re-split neighbour) goes back into the queue. Test:
  editing one of two sections leaves one pending chunk and keeps the other's vector.
- **Fusion audited against the linear-mixing failure.** `search.ts` already fuses ranks with RRF (`k = 60`) and never adds
  BM25 to cosine; the documentation now states that explicitly, together with why the weights exist.
- **Secrets are documented, not heuristically detected.** The indexer works on bytes on disk, so vault-side encryption
  (Inline Secret Block) already keeps plaintext out of the index; §12 records that contract and the owner's boundaries.

### 0.3.1

- **A forced scan wiped every vector.** `scanVault({force:true})` re-upserted every note, and `upsertNote` recreates the
  chunks, so the embeddings of unchanged notes were deleted — every plugin restart would re-embed the whole vault. The
  scan now compares the content hash and skips unchanged notes even when forced; `force` only bypasses the mtime/size
  shortcut. Regression test: a forced scan leaves the vector count and the embedding queue untouched.
- **`dist/` now carries `{"type":"module"}`.** Both bundles are ESM; without it Node auto-detected the module type and
  printed a warning into the plugin log on every embedding run.

### 0.2.1

A fresh read of the 0.2.0 code found one setup bug and one boundary gap, both fixed here; no new functionality, so the
patch version moved 0.2.0 → 0.2.1.

- **A relative `vaultPath` silently disabled indexing.** `path.resolve(".obsidian/Main/Paseo")` depended on the working
  directory of whichever process read it (plugin host or agent-spawned MCP server), so a perfectly reasonable value never
  reached the scan. All reads of the path now go through `resolveVaultRoot` (absolute, `~`, home-relative).
- **`folder` was not validated.** `obsidian_list` passed it straight into a `LIKE` prefix and `obsidian_search` even did a
  bare `startsWith(folder)`, so `Inbox` matched `Inbox-old/…` and `..` was accepted as a folder. Both now use
  `normalizeRoleDir` and whole-segment matching; escaping values are refused with an error.
- **Write path simplification.** Removed the duplicated size cap in `appendToNote` (one owner: the dispatcher), the
  `isWritableRole` helper that was always true, the unused `options` parameter of `openRuntime`, the dead `writeRoles`
  status field and the dead `directoryGuide` call in the status agent tool. `obsidian_directories` no longer opens (and
  therefore creates) the index database just to report configuration.
- **Race hardening.** Creation uses `O_EXCL` and falls back to appending when the note appeared concurrently; the append
  is one `O_APPEND` write followed by a read-back of the file tail, retried once and then reported instead of the previous
  size comparison that could not distinguish a stale-buffer overwrite.
- **`obsidian_append_inbox` requires `name`.** The inbox is the user's; there is no default `Inbox.md` to silently collect
  agent text.

## 12. Secrets and privacy

The bridge indexes the vault **as it is on disk**. It has no key material, decrypts nothing, and sends no note text
anywhere: parsing, BM25, the ONNX model and the vectors are local, and `index.db` is a local file.

Hiding secrets is the vault owner's job. The recommended pattern is encryption in place, for example
[Inline Secret Block](https://github.com/vnrtmnv/obsidian-inline-secret-block): a ```` ```secret ```` fence is rewritten
on disk as ```` ```secret-lock ```` with an AES-256-GCM ciphertext body, and an inline `` `secret …` `` span becomes
`` `secret-lock <base64>` ``. Obsidian writes only the ciphertext into the `.md` file, so the bridge chunks, FTS-indexes
and embeds the ciphertext. The plaintext never enters the index, a snippet, an agent's context or a vector. To the parser
a `secret-lock` block is an ordinary fenced code block (fences are stripped only for tag/link extraction; chunk text keeps
them), which is why its base64 body appears as opaque text in a snippet.

Deliberately **not** implemented: secret detection, `private:`/`secret:` frontmatter redaction, and snippet masking. A
heuristic that misses one note is worse than a clear rule, and the owner already controls what is written to disk. A note
containing plaintext secrets is indexed like any other note.

Boundaries for notes that must not be indexed at all:

- keep them outside the directory available to Paseo (`vaultPath`),
- or outside `includeFolders`,
- or behind an `excludeGlobs` pattern (`Private/**, **/*.secret.md`).

The next scan deletes the rows of notes that no longer match, including their chunks and vectors.

Residual exposure belongs to the encryption plugin's threat model, not to the bridge: undo history, Obsidian File
Recovery, sync version history and filesystem backups can retain plaintext written before it was encrypted. A credential
that was ever synced in plaintext should be rotated.

## 13. Obsidian enrichment (0.4.0)

Optional, off by default, and never required for correctness. It uses the
[Local REST API with MCP](https://github.com/coddingtonbear/obsidian-local-rest-api) community plugin in a running
Obsidian. When the app is closed or the key is wrong, every path falls back to the filesystem index and the status says
why.

| Feature | Endpoint | Used by |
| --- | --- | --- |
| Probe + version | `GET /` | indexer status, `obsidian_status`, settings "Test" |
| Fuzzy search signal | `POST /search/simple/?query=…&maxResults=…` | `obsidian_search`, panel search |
| Authoritative links | `GET /vault/{path}` with `Accept: application/vnd.olrapi.note+json` | `obsidian_outline`, panel preview |
| Open in app | `POST /open/{path}` | panel button (RPC) |
| Live vault events | `POST /events/vault/{create,modify,delete,rename}/` + SSE | indexer pending queue |

The event stream URL is chosen by whatever answers `/events/vault/…`, and following it sends the `Authorization`
header there. It is therefore followed only when its protocol, host and port match the configured endpoint (0.31.28);
a foreign URL is reported and not retried, rather than handing the Local REST API key to a host the user never named.

**Retrieval.** Obsidian returns note paths in its own ranking order. Each path that exists in the index contributes
`0.6 / (60 + rank)` to the same RRF map, i.e. a note-level signal below chunk BM25 (1.0) and semantic (0.9). Paths missing
from the index are dropped, so an excluded folder cannot leak back in. When the API fails, the fusion is exactly the
lexical + graph + semantic result and `structuredContent.enrichment` carries the reason.

**Failure policy.** Every call has a 1.5 s timeout. A search failure is cached per endpoint for 30 s, so a closed Obsidian
costs one timeout rather than one per agent query. The probe and event subscription run once per settings change, never in
`agent.open.before`.

**Events.** Each vault event is treated exactly like an `fs.watch` notification: the path (and `oldPath` on a rename) goes
into the same debounced pending queue, so targeted reindexing and vector reuse are unchanged. Streams reconnect with a 5 s
backoff; the filesystem watcher stays the primary mechanism.

**Credentials.** The URL and bearer token are host settings. The token is mirrored to the MCP settings file (mode `0600`),
never logged, and sent only to the configured URL. TLS verification is relaxed only for loopback hosts, because the plugin
generates its own CA; a non-loopback URL is validated normally.

**Paseo surface.** A workspace panel (`addWorkspacePanel`) offers status, search, preview and "Open in Obsidian"; an
attachment source (`defineAttachmentSource`) attaches one note to a prompt as a text snapshot (capped at 40 000 characters,
with an explicit truncation marker). Writes still go through the append-only filesystem tools; the REST API is never used
to modify notes.

## 14. Future work: Canvas next, link graph deferred

Both items came out of the improvement review recorded in §11; neither is scheduled
yet, and the difference between them is deliberate.

### 14.1 Obsidian Canvas — the next stage

`.canvas` is JSON: nodes (`text`, `file`, `link`, `group`) and the edges between them.
Today the vault walk only accepts `.md` (`isMarkdownPath`), so a canvas is invisible to
the index, to `obsidian_list` and to the watcher.

Planned shape, in dependency order:

1. **Parse.** A `server/canvas.ts` that turns a canvas into the same `ParsedNote` the
   Markdown parser produces — one chunk per text node (heading = node id or its first
   line), `file` nodes contributing links, group names as context. Malformed JSON must
   degrade to "not indexed, reported", never to a crash.
2. **Index.** `walkMarkdown` (renamed) accepts `.md` and `.canvas`; `notes` gains a kind
   column or infers it from the extension; link resolution treats a `file` node like a
   wikilink, so the graph works across both formats.
3. **Read.** `obsidian_read` on a `.canvas` returns a textual rendering (node list plus
   edges) and `obsidian_outline` lists nodes; `parseNote` must not be asked to parse
   JSON as Markdown.
4. **Watch and exclude.** The watcher filter, `includeFolders`/`excludeGlobs` and the
   attachment source all need the new extension; a canvas that stops matching leaves
   the index like any other note.
5. **Write (later).** Creating or editing a canvas is a separate design: JSON positions,
   node ids and Obsidian's own layout rules. That is where "an agent can draw" belongs,
   and it will not be part of the read-only index release.

### 14.2 Link-graph visualization — deferred

A visual graph of the vault's wikilinks would show how the agent sees the vault and
expose isolated notes. It is documented, not scheduled, for concrete reasons:

- the screen is a React Native surface (`View`/`ScrollView` in `client/surface.tsx`), so
  D3 in a DOM does not apply; a renderer (`react-native-svg` or similar) would have to
  be bundled and declared as a non-host dependency, and the layout itself has to be
  computed for every render;
- the useful question — "which notes will an agent never find?" — is already answered by
  data in the index (`links`, `unresolvedLinks`, `backlinks`). A small panel card
  (orphans, top hubs, unresolved count) delivers the insight at a fraction of the cost
  and without a dependency.

If visualization is picked up later, the cheap card comes first, and the graph only
after a concrete use case that the card does not serve.

## 15. Planning foundation (0.11.11)

The plugin is also becoming the home of project planning, taking over the core of the frozen `luck-planner` plugin.
Planning is a **directory inside the vault**, not a second plugin, a second MCP server or a second database:
`planRoot` (default `Projects`) is resolved against `vaultPath`, and the `plan_*` tools share this server, this
settings file, this index and this limit gate. Stage 1 delivers the boundary only; the plan model follows in later
stages (`plan_read`/`plan_search`, then writes and snapshots, links and goals, multi-file operations, validation and
import, the three skills, and only after that a dashboard).

### 15.1 The boundary

```
vaultPath/                      # the one directory available to Paseo
└── planRoot/                   # default: Projects; created by the plugin
    └── <paseo-project>/        # created by the plugin; the plan_* boundary
        ├── _index.md           # project registry (not a tree node)
        ├── _schema.md          # field and status schema
        └── <project>/
            ├── <project>.md    # root node: its folder is its children
            ├── _journal.md     # append-only operations log
            ├── _goals/, _incidents/
            ├── _archive/       # archived subtrees — never indexed
            └── <trunk>/<trunk>.md, <trunk>/<branch>/<branch>.md, …
                └── __history/  # revision snapshots — never indexed
```

Since 0.19.13 a `plan_*` argument is a path **relative to the project folder**, shared by every workspace of that
Paseo project; the calling workspace is recorded in each plan file as `workspace_id`. No tool accepts a vault path, an
absolute path or a sibling project. Both boundaries are applied in order (`server/plan/paths.ts`): `normalizeRoleDir`
refuses absolute paths, `..`, control characters and `.obsidian`; `resolveInsideVault` refuses anything above the vault;
a `realpath` comparison against the project-scoped planning root refuses a symlink that leads out of it. For a file
that does not exist yet, the nearest existing ancestor is resolved, so a symlinked folder is caught before the write,
not after. The plugin, never the agent, creates the planning directory and the project folder.

Since 0.20.13 the scope is derived from the **project**, not from the workspace's last path segment: the folder name is
`OBSIDIAN_PROJECT_NAME`, else the root of the Git checkout containing `PASEO_AGENT_CWD` (so `repo/backend` and a linked
worktree of `repo` both resolve to `repo`), else the last segment of the working directory. A workspace whose project
cannot be named is refused before anything is created — a fallback to the workspace id would give each workspace a
private tree and could put one project's plans inside another project's folder. All workspaces of one project keep full
use of that project's tree; reaching another project stays the job of `obsidian_*` reads, never of `plan_*`.

### 15.2 `plan_scope`

The first call of every planning workflow answers a question that has no safe guess:

| Field | Meaning |
| --- | --- |
| `planning_available` | `true` when the planning directory resolves and is usable; an existing empty tree is `empty: true`, `reason: null`, `documents: 0` |
| `reason` | `not_configured` (no `vaultPath` or empty `planRoot`), `invalid` (bad path/symlink), `missing`, `empty` |
| `root`, `path` | configured vault-relative folder and its resolved absolute path |
| `projects` | first-level folders that contain notes (`projectCount` is its size) |
| `documents` | Markdown files under the root, excluding `__history` and `_archive` |
| `registry`, `schema` | vault paths of `_index.md`/`_schema.md` when they exist |
| `writesEnabled` | `false` when no directory resolves or `readOnly` is on |
| `limits`, `systemDirs` | `maxWriteChars`, `maxNoteBytes`; the two hidden directories |

It never creates anything: a missing `Projects` is reported, not materialised, and the tool is answered before the
index is opened — so a scope check on a fresh install leaves no database behind.

### 15.3 Hidden history and archive

`__history` and `_archive` are skipped in `walkMarkdown` (which feeds the scan, the index, search, listings and the
counts) and in the file watcher, and `obsidian_read`, `obsidian_outline` and `obsidian_edit` refuse a path inside them.
A snapshot is a record of what a node was, not a note competing with it: indexing every revision would make search
return the same plan many times and would let an agent edit the past. They become reachable through `plan_history`
only, and `readOnly` still blocks every planning write (stage 4).

### 15.4 File format and snapshots (0.11.12)

Four modules turn the boundary into a file model, and nothing calls them from a tool yet.

- **`model.ts`** is the vocabulary, ported from `luck-planner shared/tree.ts` without inventing a status: node kinds,
  `ALLOWED_CHILD_KINDS`, the nine leaf statuses with their transition table (a no-op is not a transition), the incident,
  goal, bee and growth dictionaries, `BLOCKING_INCIDENT_STATUSES`, the seven snapshot reasons, the canonical key order
  and `linkLabel`.
- **`frontmatter.ts`** owns YAML. `parsePlanDocument` returns the mapping in document order or an actionable error (no
  frontmatter, broken YAML, a sequence instead of a mapping, duplicate keys); `serializePlanDocument` writes the same
  order back with `lineWidth: 0`, so a long description stays readable instead of collapsing into one escaped line.
  A file that does not parse is never rewritten: the writer must surface the error. `withKey` changes or deletes one key
  and keeps the rest untouched.
- **`sections.ts`** renders the body as a view of the frontmatter. It opens with `# <name>` and the `description`
  paragraph (0.26.23), then `## Влияния` (target — status — impact — `(vN rM)`), `## Блокировки` (`blocked_by` plus, on an
  incident, `blocks`), `## Дети`, `## Заметки` (carried through verbatim) and `## Журнал` (the `journal:` array). An empty
  section is `—`, so a missing heading is a divergence rather than an empty section, and `bodyMatchesFrontmatter` is the
  comparison `plan_validate` will report — it compares from the first generated section, so a file written before the
  opening existed is not reported. Rendering is idempotent: rendering a rendered body changes nothing.
- **`snapshot.ts`** names and describes a snapshot: `<dir>/__history/<slug>.v<v>.r<r>.md`, counters of the state being
  **replaced**, `is_snapshot`/`snapshot_of`/`snapshot_reason`/`snapshot_op`, and the content fields (`name`,
  `description`, `brief`, `payload`, `plan`, `growth`, …). Relations (`parent`, `children`, `influences`, `blocked_by`,
  `blocks`, `goal`, `materialized`) and the per-file `journal` are dropped: a snapshot is a record of a document, not a
  stale copy of the graph.

The only new dependency is `yaml` (^2.9.1). It parses with the core schema, so timestamps stay the strings their author
wrote, and it refuses duplicate keys instead of silently keeping the last one — both are properties a hand-written parser
tends to get wrong.

### 15.5 Reading a plan (0.12.11)

`read.ts` builds the whole tree for one call: `walkMarkdown` under `planRoot` (which already skips `__history` and
`_archive`), `parsePlanDocument` per file, and a map keyed by vault path. A file without frontmatter, without a known
`kind`, or marked `is_snapshot` is counted in `skipped`, never treated as a node. Nothing is cached between calls: the
server is a short-lived child process, and a cache would only hide a hand edit made in Obsidian.

Without a `path` the answer is a project overview: each first-level project with its root node (the `kind: root`
document, else the parentless node), its trunks, `counts.byKind`, the incidents that block (`open`/`investigating`) and
the goals still `proposed`. With a `path` the answer is one node in context:

- `ancestors` walks `parent` links up to the root; `children` merges the frontmatter list with reverse `parent` edges,
  so a file added by hand still shows up under its parent;
- `influences` resolves `influences[].target`, and `influencedBy` is the same scan in reverse — the computed equivalent
  of the backlink Obsidian draws;
- `blockedBy` resolves `blocked_by` to incident documents and marks `blocking` only for `open`/`investigating`;
- `beeCycle` follows `active`/`watching` influences and returns the path from the node back to itself, or `null`. A loop
  is reported rather than rejected: a cycle has no honest execution order, and the plan owner decides what to cut;
- a path may name the folder (`centurion/backend/auth`), the file, or the project; a miss lists up to five real nodes;
- the kind-specific payload is returned as written: `formal_text`, `plan`, `brief`, `payload`, `tags` and the
  free-text `notes` of `## Заметки` (0.21.15), so a goal's steps and a leaf's brief are readable without opening the
  file. A goal's summary uses `formal_text` as its `description` instead of `null`. With no `path`, the overview honours
  the `project` argument and lists `proposed` and `approved` goals.

`search.ts` is a thin wrapper on purpose. It opens the same `BridgeStore` index, calls `searchIndex` with
`folder = planRoot`, then re-checks every hit: prefix, no `_archive`/`__history`, parseable plan frontmatter. Filters run
on parsed YAML, not on text — asking for `status: done` must not return a node whose description says "done". A node hit
through several headings collapses to one row, `limit` is 1–50, and the answer reports how many hits were `filtered` by
frontmatter and how many were `skipped` because they are not plans. Since 0.21.14 a hit must also contain at least one
word of the query: the graph and recency signals add neighbours that are useful for browsing but are not evidence that a
plan node answers the question. Those hits are counted as `unmatched` instead of being returned with a score near zero.

### 15.6 Writing a plan (0.13.11)

`write.ts` owns the four write-shaped tools and one read-only one. The order inside every mutation is fixed, because the
file on disk is the only copy:

1. `readOnly` is checked before the file is even read (`server/write-gate.ts`, shared with the document tools);
2. the target is resolved by path — `planRoot` boundary, no `..`, no absolute path, no symlink out;
3. the file is read and the frontmatter parsed; a stale `expected_revision` refuses, and a file whose mtime is newer than
   its `updated` timestamp (a manual Obsidian edit) needs `accept_external: true`;
4. the previous state is snapshotted into `__history/` (`<slug>.v<v>.r<r>.md`); an existing snapshot for the same
   counters is left alone, never rewritten;
5. the new text goes through a temp file and `rename`, with size and mtime re-checked right before the rename;
6. one line is appended to the project journal — after the write, so the journal never claims a change that failed.

`plan_create_node` writes `v1 r1`, chooses the layout path (`auth/auth.md` for a node, `auth/session-store.md` for a
leaf), refuses a missing parent, an existing file and a child kind the parent does not allow, then appends its link to
the parent's `children` and bumps the parent's revision — with a snapshot of the parent taken first. Creating a node is
a two-file operation; if the second file fails, the answer says so and marks `partial: true` instead of pretending
atomicity (stage 6 adds the `op:start`/`op:done` journal markers for the operations that move files).

`plan_update_node` changes description, name, brief, payload, `## Заметки` or kind. Content changes raise `revision` by
one; a kind change raises `version` and resets `revision` to 1, and is refused when the parent would not accept the new
kind or when a child would no longer fit under it. A change between a leaf and a branching node also changes the layout
(`<parent>/<name>.md` ↔ `<parent>/<name>/<name>.md`): the file, its `__history` snapshots (with `snapshot_of`) and every
link that addresses it move with it, and `tags` are rewritten to `plan/<kind>` (0.21.14). `plan_set_status` performs exactly one transition from the tables in
`model.ts` (nodes, incidents, goals); the same-status move is not a transition, an illegal move lists what is allowed,
and a status last set by `user` can be overridden by an agent only with `reason`, which is stored as `status_reason` and
appears in the journal. `plan_history` is the read side: it lists `v/r/reason/time/actor` from the snapshot frontmatter,
or returns one snapshot's frontmatter and body. It never writes, so `readOnly` does not block it.

Journal lines look like
`2026-11-18T10:40:00Z · plan_set_status · [[Workspaces/centurion/backend/auth/session-store|session-store]] · v2 r4 → r5 · actor: codex · status: in_progress → blocked · reason: …`.
`_journal.md` is created with a `# Journal` heading on the first write and is only ever appended to.

### 15.7 Relations: links, incidents, goals and growth (0.14.11)

Relations are stored where the relation lives, not in a second table: an influence is an entry in the source's
`influences:`, a block is `blocks:` on the incident plus `blocked_by:` on the leaf, a goal is a file in `_goals/` with its
steps in `plan:`, and growth is a `growth:` object inside its subject.

`links.ts` writes the source only. The reverse direction is Obsidian's backlink, so the two halves cannot disagree, and a
cycle cannot be forbidden by the schema — it is computed by `plan_read` (`beeCycle`) instead. Both ends must be leaves of
the same project: an influence orders two pieces of work inside one plan, and a cross-project edge would claim a
dependency the tree cannot express. Updating an existing edge checks `canTransitionBee`, records the target's current
`v/r` in the entry, and bumps the source's revision with a `link_update` snapshot; removing an edge that does not exist
returns `removed: false` without writing, so a retry is safe.

`incident.ts` is the only writer of the two-sided block. Creating the incident writes the file first and then each leaf's
`blocked_by:`; attaching and detaching leaves on update does the same in reverse, and every touched file gets its own
snapshot. Only `open` and `investigating` are blocking (`BLOCKING_INCIDENT_STATUSES`), so `plan_set_status` to `resolved`
unblocks the leaves without touching them — the status is the single source of truth and the links stay as history. A
leaf from another project is refused before anything is written.

`goal.ts` covers authoring, not approval. `create` writes `status: draft` with steps normalised to `{id, title,
description?}` (ids `s1…sn` unless given, duplicates refused), `update` edits the formal text or the steps of a live goal,
and `propose` performs the one `draft → proposed` transition. A goal that is `cancelled` or `superseded` is not edited:
create a new one and keep the old history. `plan_approve_goal` (stage 6) is the only path from `proposed` to leaves, so
an agent cannot author and approve the same plan in one tool.

`growth.ts` upserts a single record: `status`, `summary`, `progress` 0–100, `steps`. Steps are keyed by title, so
recording the same step again updates its state instead of appending a duplicate, and `replace: true` is the explicit way
to start a new list. An incident is refused: a defect is resolved through its lifecycle, not described as progress.

### 15.8 Multi-file operations (0.15.11)

The filesystem has no transaction, so an operation is a **resumable sequence**, not an emulation of one:

1. `op:start <uuid>` in the project journal, with the tool name and the target;
2. every file that will be overwritten is snapshotted first (relation rewrites go through `commitNodeChange`, which takes
   its own snapshot);
3. the filesystem steps happen between the markers (rename a folder, create a branch and its leaves);
4. `op:done <uuid>` — written only once every step landed.

The id is caller-controlled (`op_id`), so a failed run can be repeated instead of guessed at. A move is resumable from two
states: the source is still in place (a normal retry), or it was already renamed and the destination is the only address
left (the mapping is rebuilt from it). `plan_archive_node` and `plan_approve_goal` accept an already moved folder or an
already created branch the same way; a completed id answers `already_done` without touching anything. A half-finished
operation is visible in the journal as an `op:start` without its `op:done`, which is exactly what `plan_validate`
(stage 7) will report.

A move rewrites what the tools themselves write: `parent`, `children`, `influences[].target`, `blocked_by`, `blocks` and
`materialized`, inside the moved subtree and everywhere else in the plan. Links are matched by their written target, so a
short `[[session-store]]` stays as it is (Obsidian still resolves it); links from `Documentation`/`Inbox` are untouched
and become `plan_validate`'s business. Archiving is deliberately narrower: the subtree leaves the tree, so its parent stops
listing it and incoming links stay as they were — a dangling link is a fact for the report, not something an archive
should invent. Inside the archived subtree the opposite is true: `children`, `parent`, `influences`, `blocked_by` and
`blocks` are rewritten to the archived addresses, so an unarchived copy does not depend on live paths that may later
move (0.21.15). The archived path is derived from the node itself (`<project>/_archive/<slug>/<slug>.md`), never from the
folder it happens to sit in; a node whose kind and path disagree is refused, because renaming that folder would archive
its siblings too (0.21.14). A move cannot change a root, an incident or a goal, and it cannot place a node inside itself.
A missing source is refused before the journal is touched unless its `op_id` already carries `op:start` (0.21.15).

Approval is the one place where a goal becomes work. The result is the layout the schema allows: a `trunk` under the
project root (the only child kind a root allows), one `branch` (`steps`) under that trunk, and one leaf per step under the
branch, named after its title (`move-the-session-table`, falling back to the step id for a non-latin title). Each leaf
carries `goal:` back to the file and `materialized` points at the trunk. Before 0.21.14 the leaves sat directly under the
trunk, which made `plan_validate` invalid immediately after a normal approval. The gate is the source plugin's rule: an agent may
propose a goal but not approve the one it created — `actor` is compared with `created_by` — and the user approves either
in the panel or by passing `actor: "user"`.

A restore is not a rollback: the current state is snapshotted, the counters move forward, and only content travels back
(`name`, `description`, `brief`, `payload`, `plan`, `growth`, `severity`, `formal_text`, `status`, plus `## Заметки`).
Relations stay live on purpose. A snapshot is refused only when its `kind` differs from the live node's (`A kind change is
not a revision`), so a snapshot taken before a kind change restores normally once the node has the same kind again
(0.21.14 corrected a wording that claimed every such snapshot was refused).

### 15.9 Integrity checks and import (0.16.11)

`plan_validate` exists because the plan has no schema engine at rest. It re-reads the tree and reports:

- `not_a_plan` — a Markdown file under the root whose frontmatter does not parse, that carries no plan `kind`, is a
  stored snapshot or is oversized;
- `unresolved_link` — a value in `parent`, `children`, `influences[].target`, `blocked_by`, `blocks`, `materialized`,
  `goal` or `project` that no document in the plan resolves to (a link into `_archive` is expected to land here);
- `body_divergence` — the body is not what the frontmatter renders, i.e. someone edited a generated section by hand;
- `orphan` — a tree node without a parent (or with a parent that does not exist), and an incident or goal without a
  `project`;
- `missing_root` / `multiple_roots` — per project, exactly one `kind: root` document;
- `invalid_parent_kind` / `invalid_status` / `leaf_with_children` — the schema rules, checked against the actual parent;
- `layout_mismatch` — a branching node not in `<parent>/<name>/<name>.md`, or a leaf stored as its own folder; an archive
  refuses such a node because its folder also holds its former siblings (0.21.14);
- `kind_tag_mismatch` — `tags` carry a `plan/<kind>` tag that is not the node's actual kind;
- `missing_counters` / `missing_id` / `duplicate_id` — identity and the snapshot naming contract;
- `bee_cycle` — the influence graph closes a loop, reported once per loop with the loop itself;
- `growth_incomplete` — a growth record is `done` while its own steps are still `pending` or `in_progress` (0.21.15);
- `unfinished_operation` — the journal holds an `op:start <id>` with no `op:done <id>`.

The plugin's own `<project>/_journal.md` is not a skipped document: it is bookkeeping, not a broken plan (0.21.15).
Issue attribution uses the path relative to `planRoot`, so `project` is the plan's project folder and a filtered report
cannot hide a real issue.

Duplicates are reported because an id, not a file name, is what a link means. The answer carries `valid`, `issue_count`,
`counts.byKind`, `truncated` and a `project`/`limit` window; the call writes nothing.

`plan_import` is the way in from `luck-planner`. The archive is read without a dependency: the central directory is
parsed, the `.json` entry is inflated, and the envelope is checked by hand (`format`, `schemaVersion: 1`, one root,
existing parents, allowed parent→child kinds). A refused file names the failing field and leaves the disk untouched.

The path mapping is the plan's own layout, with the plan root supplied by the caller (`project`, defaulting to the export's
project key):

| Export row | Plan file |
| --- | --- |
| root | `<project>/<project>.md` |
| trunk / branch / subbranch | `<parent folder>/<slug>/<slug>.md` |
| leaf | `<parent folder>/<slug>.md` |
| bug + attachment | `<project>/_incidents/<slug>.md`, linked from each leaf's `blocked_by` and back through `blocks` |
| goal | `<project>/_goals/<slug>.md`, `plan:` steps kept, `materialized` linked to the approved branch |
| bee | `influences` on the source leaf, with the impact as `note` |
| growth record | `growth:` on its subject (node or goal) |

Every original row id is stored as `legacy_id`, which is what makes a second import of the same file answer `unchanged`
instead of duplicating the tree; a target project that holds a *different* tree is refused, never merged. Archived nodes
travel with their `archived` stamp unless `include_archived: false`, and a node that cannot be reached from the root or an
attachment whose end is missing becomes a warning rather than a silent drop. The write is bracketed by `op:start`/
`op:done` like the stage-6 operations, so a failed import is visible in the journal and can be repeated with `op_id`.

### 15.10 Skills and instructions (0.17.11)

The plugin teaches four workflows, each a real Agent Skills file reviewed with the code:

| Skill | Answers |
| --- | --- |
| `obsidian-bridge` | how to find a note, read one heading, write in the right role and edit an exact fragment |
| `obsidian-planning-create` | how to grow a tree: one root, trunks, branches, leaves with briefs, goals, import |
| `obsidian-planning-execute` | how to carry the plan through the work and keep its state honest |
| `obsidian-planning-review` | how to compare plan with fact using snapshots, growth and `plan_validate` |

`server/agent-skill.ts` holds `SKILL_DEFINITIONS` (directory name plus a one-line purpose for the settings screen) and
works over that list everywhere: `resolveSkillSources()` finds each `skills/<name>/SKILL.md` in the checkout (configured
plugin path, then next to `__dirname`, then `$PASEO_HOME/plugins/obsidian-bridge`), `skillStatuses()` reports one row per
root per skill, `verifyAgentSkill()` repairs only the copies that differ, `installAgentSkill()` refuses when a source file
is missing, and `removeAgentSkill()` removes the four directories while leaving another plugin's skill alone. Only skills
roots that already exist are touched, and `SKILL_NAME` keeps pointing at `obsidian-bridge` for callers that predate the
list.

The `initialize` block carries the same boundary the tools enforce: `plan_*` paths are relative to `planRoot`, a plan file
is never created, edited, renamed or deleted with `obsidian_edit`, `obsidian_write_*`, `shell`, `write` or `patch`, and a
snapshot is read only through `plan_history`. That paragraph exists because a skill is an instruction and the boundary is
code — the skill explains the boundary, it cannot replace it.

No skill contains an absolute path: `planRoot` is configuration, so every example is relative (`centurion/backend/auth`)
and every root is resolved at runtime. Linux is the primary target; the skills contain no shell-specific step, so a
macOS/Windows agent follows the same instructions once the plugin is ported.

## 16. Permission boundaries inside the plugin (0.20.13)

This section records the permission audit performed before 0.20.13, what was fixed, and what was deliberately left open.
It exists so a later pass does not have to re-derive it.

### 16.1 What is in scope, and what is not

An agent started **outside Paseo** (a terminal, an editor, its own config file) runs on permissions the plugin cannot see
or influence: Paseo plugins are trusted, unsandboxed code, and `paseo-plugin.json` has no permission model to grant or
revoke. That fact is accepted and documented rather than fought: the plugin cannot make a foreign agent less privileged,
so every claim below is about the plugin's own tools, not about the operating system.

Inside that scope the rule is one sentence: **the configured directory (`vaultPath`) is the whole of what any tool may
read or write** — nothing above it, nothing beside it, no symlink around it — and every refusal says so in words an agent
cannot read as "try another route".

### 16.2 Registry

States: **fixed** in 0.20.13, **recorded** (documented, not implemented), **open** (known, not scheduled), **ok** (checked
and already correct).

| Id | Finding | State | Where |
| --- | --- | --- | --- |
| R1 | A note symlinked out of the directory was readable: `notes/link.md -> ../outside/secret.md` returned the file. The containment test was lexical only. | fixed | `resolveInsideVault` compares `realpath` of target (or nearest existing ancestor) with the root's |
| R2 | A role directory that is a symlink was writable outside: with `raw -> ../outside-writes`, `obsidian_write_scratch` created a file there. | fixed | same resolver, used by `appendToNote` before `mkdir`/write |
| R3 | Read and edit accepted any file: `.env` (with a live API key) and `.git/config` (with a token in the URL) were returned, and `obsidian_edit` rewrote `.env`. | fixed | setting `allowedExtensions` (default `.md`) plus `isAllowedDocumentPath`, which also refuses dot entries and extensionless names |
| R4 | Documentation and runtime disagreed: `dirs.ts` described the workspace role as "never writable" while `obsidian_edit` writes anywhere in the vault. | fixed | `dirs.ts` documentation, `describeRoleDirs`, tool descriptions and refusals now state the real boundary |
| R5 | A rewritten `$PASEO_HOME/plugins/obsidian-bridge/settings.json` re-bound `vaultPath` and cleared `readOnly` in a new MCP process. | fixed (bar raised) | `readSettingsMirror` accepts only a regular, user-owned, non-group-writable file carrying `writtenBy: "obsidian-bridge"`; anything else is ignored as a whole (§16.4) |
| R6 | The create/open hooks inject the tools into every agent on the host; there is no filter by labels or workspace. | recorded | a user-level choice, not a boundary defect; see §16.3 |
| R7 | The same for the config-file registrations (OpenCode/Kilo/Cline): the entry is host-wide. | recorded | §16.3 |
| R8 | Planning scope came from `basename(PASEO_AGENT_CWD)` and fell back to the workspace id; a standalone process got the whole planning root, and two workspaces could diverge into private folders. | fixed | `gitRootOf` + project-only scoping; a workspace whose project is unknown is refused before anything is created |
| R9 | The skill installer rewrites `SKILL.md` every five minutes and `rmSync`s skill directories; a directory another tool owns could be replaced. | recorded | §16.3 |
| R10 | The stable MCP copy under the plugin data directory is trusted by path, not by hash. | open | a content hash checked at start would catch a tampered copy |
| R11 | `$PASEO_HOME/plugins/obsidian-bridge/vaults/<id>/index.db` was created `0644`, so note text was readable by other local users. | open | create the database (and its directory) `0600`/`0700` |
| R12 | `resolveNodeCommand` falls back to bare `node` from `PATH`. | open | require a verified executable, as `mcp-stable` already does for its own copy |
| — | Plan zip import bounds the archive at 64 MiB but not the inflate result, and the import does not apply `maxWriteChars` per document. | open | an inflate budget and the shared write gate inside the importer |
| — | `obsidian_continue` accepts only `obsidian_search`, `obsidian_read`, `obsidian_list` and `plan_validate`; `readOnly`, `maxWriteChars`, `__history`, `_archive` and plan `realpath` checks were already correct. | ok | — |

### 16.3 Recorded, not implemented

These are documented so the decision is not lost; none of them is a hole in the directory boundary.

- **R6/R7 — host-wide injection.** Paseo hands `agent.create.before` and `agent.open.before` the `agentId`,
  `workspaceId` and `labels`, so the plugin *could* inject the tools only into agents with an opt-in label. It does not,
  because the plugin's contract is "available to every agent, used only when the user asks"; a filter would be a second
  configuration surface for the same guarantee. If that changes, the filter belongs in `decideSessionOpen`, and the
  settings screen would need a label field.
- **R9 — skill ownership.** The installer repairs its own copies and removes them when the switch is off. A marker file
  per installed skill (name, version, source path) would let it refuse to overwrite a directory it did not create, instead
  of comparing content. Recorded; the current behaviour is repair-only and it leaves skills of other plugins alone.

### 16.4 R5 — the mirror as data, not an order

The mirror exists because the spawned MCP server cannot use the plugin API. That also means any process running as the
same user can write the file, so its content alone must not decide where the boundary is.

Implementation: `writeSettingsMirror` publishes `{ writtenBy: "obsidian-bridge", values, writtenAt }` with mode `0600`;
`readSettingsMirror` accepts the document only when it is a regular file (`lstat`, so a symlink is refused), owned by the
current user, not writable by group or others, and carries the marker next to a `values` object. A document that fails any
check is ignored **as a whole** — never partially applied — and the process falls back to the environment and the compiled
defaults, where an empty `vaultPath` makes every tool refuse with instructions.

This raises the bar; it does not make the channel unforgeable, and the documentation says so. An attacker with the same
user id can re-create a plausible mirror. The only unforgeable channel would be the spawn environment, because Paseo — not
a file in the home directory — hands it to the agent: the hooks may change `env`, so the boundary values (`vaultPath`,
`readOnly`) could be injected as `OBSIDIAN_VAULT_PATH`/`OBSIDIAN_READ_ONLY` at open time and the mirror would keep only the
non-security values. That option stays documented and unimplemented, because it freezes the directory into every saved
agent configuration and makes a settings edit require a new session.

### 16.5 What the documentation promises an agent

The instructions block, the four skills and the tool descriptions now say the same thing, so an agent does not have to
guess and does not develop an appetite for tools it does not need:

1. One directory, its whole subtree, nothing above it, nothing beside it, no symlink around it.
2. Reads and edits: configured extensions only; dot files and configuration are never notes.
3. New notes: `inbox`, `out`, `raw` only. `obsidian_edit`: an existing note anywhere below the directory.
4. Planning: the project folder only, shared by every workspace of that project; `plan_*` is the only writer of a plan
   file, `plan_history` the only reader of a snapshot.
5. A refusal is the answer. It is not an invitation to try `shell`, `write`, `patch`, `..` or an absolute path.

## 17. The agent-facing tool surface (0.21.16)

### 17.1 The test every description has to pass

An agent reaches a plan with thirty-one tools in one catalogue and four skills it may or may not load. Every turn it
spends working out what a tool wants is a turn it does not spend on the plan, so each description has to answer four
questions, in this order, before the agent's first call:

1. **Purpose and trigger** — what state the tool changes and when to reach for it instead of a neighbour.
2. **Call form** — the path shape that kind expects, what must already exist, which argument is a change on its own.
3. **Result** — the returned field the *next* call consumes (`revision` → `expected_revision`, `parent_revision`,
   `op_id`, a search hit's `path`), not a dump of the whole schema.
4. **Next step** — the tool that follows, or the state that ends the work.

Two further rules: the description must be distinguishable from its neighbours, and it must not promise behaviour the
code does not have. A description that fails either one produces a wrong turn that looks like the agent's fault.

Why this was worth a release: the two live plans (bunny-search, 71 nodes in the session-manager follow-up) were written
by an agent that had the catalogue and the skills in front of it. The wasted turns were not bad writes. They were an
agent finding out what a tool wanted — a folder path silently returning zero snapshots, `notes` alone refused, a nested
root accepted, the status graph discovered one refusal at a time. The 0.21.14/0.21.15 passes fixed the behaviour; this
one makes the behaviour legible without a test write, so the skills can stay about workflow rather than restating facts
about arguments.

### 17.2 Per-tool result

| Tool | Question left unanswered before | State in 0.21.16 |
| --- | --- | --- |
| `plan_scope` | what the result holds, and that `project.name` is the first segment every other path begins with; whether `empty: true` is an error | states both; `empty` is named as a normal start |
| `plan_read` | that it is the read before a write; which field feeds `expected_revision`; that it carries no snapshot list; which path forms resolve | all stated; snapshots delegated to `plan_history` |
| `plan_search` | that a hit is a pointer to a node, not the node | stated, with `plan_read` as the next step |
| `plan_create_node` | the canonical root path, that the parent must already exist, the kind ladder, what the result adds to the parent | all stated; `<project>/<project>` named as wrong |
| `plan_update_node` | that it is content only; that `notes` alone is a change; what the new counters are for | stated, with the structure/lifecycle tools named instead |
| `plan_set_status` | the allowed transitions (one refusal per attempt otherwise) | the full graph for nodes, incidents and goals, generated from `model.ts` |
| `plan_history` | that a branching node's folder path works; that the list is the node's change log; how to see the project's operations | stated; `<project>/_journal.md` named as the project-wide log |
| `plan_link` | that only the source stores the edge, and that a repeat updates instead of duplicating | stated |
| `plan_incident` | which statuses block, and that status moves through another tool | stated |
| `plan_goal` | that there is no `status` argument and `propose` is the transition | stated |
| `plan_growth` | that it does not move the node's status; the growth graph; the `growth_incomplete` rule | stated |
| `plan_move_node` | that a leaf's destination includes its file name, that the source must exist, how `op_id` resumes | stated |
| `plan_archive_node` | that links inside are rewritten, incoming links dangle by design, and there is no un-archive | stated |
| `plan_approve_goal` | that a draft is refused, that an agent cannot approve its own goal, and that the subtree must not be built by hand | stated |
| `plan_restore` | content only, relations kept, kind must match, notes restored as snapshotted | stated |
| `plan_validate` | what it checks, what is excluded by design, and that truncation continues with `obsidian_continue` | stated |
| `plan_import` | dry run default, empty target, idempotent `unchanged` | already adequate, kept |
| `obsidian_read`, `obsidian_outline`, `obsidian_search` | the shared contract told an agent to touch the vault only on an explicit request, which read as a ban on opening the plan note or `_journal.md` a `plan_*` result had just pointed at | the contract names that case as part of the planning task |
| `obsidian_bridge_*` (attached fallback) | no planning tools at all — an agent on a provider without MCP cannot plan | **recorded gap**, not changed: shipping the toolset through `defineAgentTool` is new functionality |

### 17.3 Deliberate choices

- **The contract goes last, and shorter.** It used to open all seventeen descriptions, so the catalogue read as
  seventeen identical paragraphs. The boundary is still on every tool — a client may show one description alone — but it
  now follows the tool's own purpose, and it states only what no single description says (shared tree, `workspace_id`,
  the two tools this is not, the three unreachable paths). The `tools/list` payload went from 32 506 to ~29 300
  characters of description text, with more of it specific.
- **The graphs are generated, not retyped.** `plan_set_status` and `plan_growth` build their tables from `model.ts`, so a
  future lifecycle edit cannot leave the description lying.
- **Results are named selectively.** Only the fields the next call needs are promised; the rest of a result is
  discovered from one read (`plan_read` on a node shows the whole shape) instead of from a schema dump.
- **The fallback surface stays document-only in this release.** Half a planning toolset attached through a second
  transport would be worse than a clear gap: the skills would describe tools that do not exist for that agent.

## 18. Concurrency: one writer at a time (0.21.17)

**The model is SQLite's, chosen on purpose.** A plan is a folder of Markdown files on one machine, and an orchestration
can put two agents on the same project. The access model that fits is SQLite's single writer with `busy_timeout`, not a
database server's transactions: one write lock per plan tree, a bounded wait, a clear refusal that tells the agent to
wait ten seconds, and recovery of a lock left by a crash. A full transactional model — write-ahead log, two-phase
commit, multi-version snapshots, deadlock detection — would add a recovery engine, a new on-disk format and a large test
surface to protect a handful of `rename`s.

**The unit is the tree, not the node.** `expected_revision` already stops two agents editing the same node. What it
cannot see is a move or an archive rewriting *other* files (`parent`, `children`, influences, the journal): each agent
can pass its own revision check and still lose the other's link rewrite. So the lock covers `planRoot/<project>` — the
same scope the tools already treat as one plan.

| Aspect | Decision |
| --- | --- |
| Holder of the lock | every mutating tool: create, update, status, link, incident, goal, growth, move, archive, approve, restore, import. Reads (`plan_scope`, `plan_read`, `plan_search`, `plan_history`, `plan_validate`) never take it |
| Mechanism | `mkdir` of `plan-<hash>.lock` under `$PASEO_HOME/plugins/obsidian-bridge/locks/`. `mkdir` is the one atomic create on every supported platform, and the directory stays out of Obsidian's note tree |
| Diagnosis | `owner.json` inside the lock: pid, host, tool, actor, start time. The refusal names the tool, actor and pid, so the waiting agent knows a peer is writing and not that its call was wrong |
| Wait | up to 10 seconds (`busy_timeout`), polling every 100–180 ms with jitter. Then `isError` with `reason: "locked"`, `retry_after_seconds: 10` and the holder; the text says to wait 10 seconds, re-read the node and repeat. `$OBSIDIAN_BRIDGE_LOCK_WAIT_MS` exists for tests and for a slower filesystem |
| Crash recovery | a dead pid on this host is taken over immediately; any lock older than 5 minutes is taken over even across hosts. This is SQLite's hot-journal case, not a heartbeat protocol |
| Release | the tool releases its own lock in `finally`, and only when the owner file still names its pid — a recovered lock is never deleted by the process that lost it |
| Readers | lock-free, like a WAL reader. Every file is replaced by `rename`, so a read sees an old or a new revision of a file, never a half-written one |
| Multi-file view | a move or archive is several atomic writes; a reader can observe the tree between them. That window is what `plan_validate` reports and a re-read repairs. It is the deliberate price of not writing a transaction log |
| `op_id` is not a lock | it repairs an *interrupted* operation by one agent; the lock prevents a *concurrent* one. They answer different failures and both stay |

**What is deliberately outside the model**, and stated in the code: two machines sharing a vault over a network
filesystem (the pid check and the clock are local), a legitimate write longer than five minutes (it would be taken
over), and Obsidian saving a note by hand (that is the external-edit check, not the lock). A refusal is a normal answer
with a next step, never a thrown error: the tool wrote nothing, so repeating it after the other write finishes is safe.

Tests: `tests/plan-lock.test.ts` covers exclusivity and the refusal text, a waiter that gets the lock when the first
writer finishes, dead-pid recovery, expired cross-host recovery, and the dispatch path (a tool call refused by a held
lock, then succeeding and leaving no lock directory behind).

## 19. Standalone MCP installation (0.23.18)

**The question.** The bundle at `dist/mcp-server.js` has no runtime dependency on Paseo: it speaks JSON-RPC over stdio,
opens a SQLite index and answers from it. Can it be installed for an agent runtime that has no Paseo daemon at all —
`curl … | bash` and `git clone … && ./install.sh` — into `~/.agents/obsidian-bridge-mcp`, with the Markdown documents, a
configuration file and an interface document an agent can read and configure itself from?

**Answer: yes, with five small changes and one installer.** Everything below is a design record, not a proposal: the
measurements come from this checkout on Node 24.20.0 (Linux), and the code named here is what 0.23.18 ships.

### 19.1 What the measurements said

| Fact | Number | Consequence |
| --- | --- | --- |
| Bundle size (`dist/mcp-server.js` + `embed-worker.js`) | 1.7 MB | Small enough to ship as a release asset; no container, no daemon |
| Working without `node_modules` | yes | Lexical search, planning and every non-semantic tool run on Node built-ins (`node:sqlite`, `node:fs`) |
| Build tools needed (`esbuild`, `zod`, `yaml`) | 20 MB install | A build step is affordable; `npm ci` is not |
| `npm ci --omit=dev` for the plugin | 379 MB | Pulls `@huggingface/transformers` + `onnxruntime-node` (208 MB) that a lexical install never uses |
| `npm ci` for the plugin | 655 MB | Dev dependencies (Paseo SDK, React Native, vitest, TypeScript) — never needed to produce the bundle |
| Identical output from the minimal manifest | `cmp` equal | The build from a 3-package manifest produces a byte-identical `dist/mcp-server.js` |
| `node:sqlite` without a flag | Node ≥ 22.13 / 23.4 | The README claimed 22.5; the floor is the flagless availability, and it is now documented as 22.13 |

The bundle was also run outside Paseo before this release: `initialize`, 31 tools, `obsidian_index`, search and
`plan_scope` worked, and the process created `~/.paseo/plugins/obsidian-bridge/{mcp-server.js, vaults/<hash>/index.db}`
on a machine that was not running Paseo. That single observation decided the shape of the work: the server *worked*
standalone, it just behaved like a plugin.

### 19.2 One code base, one installer, two entry points

`curl` and `git clone` are not two implementations. Both end in `obsidian-bridge-install.sh`, which builds the bundle
from the same `server/`, `shared/` and `scripts/bundle-mcp-server.mjs` the Paseo plugin builds, then lays out an
installation directory. A second copy of the server (an npm package, a fork, a vendored `dist/` in the repository) was
rejected on the repository's own rule: one code base. `dist/` stays out of git for the same reason.

The script detects its own situation, in this order:

1. `--source <path>` — an explicit checkout.
2. The directory the script itself sits in, when it contains `package.json` and `server/mcp-server.ts` — so
   `git clone … && ./obsidian-bridge/obsidian-bridge-install.sh` installs what is in the working tree, including an
   uncommitted fix.
3. `git clone --depth 1 --branch <ref>` (default: the tag this script belongs to — see 19.2.1; `--version` maps to the
   tag `obsidian-bridge@<version>`, `--ref` takes anything).
4. `curl https://codeload.github.com/<repo>/tar.gz/<ref>` when git is missing.

#### 19.2.1 A tag URL installs that tag (0.24.21)

The first version of the installer defaulted to `main`, which made the documented tag URL misleading: the script came
from `…/obsidian-bridge@0.23.21/obsidian-bridge/obsidian-bridge-install.sh`, but the build followed `main` at run time and
`install.json` recorded `"ref":"main"`. `version` happened to be right only because `main` was the release. An install
from an older tag would have silently produced newer code, and one from a tag with a different `package.json` would have
produced a version that contradicts the installer the user read.

A `curl | bash` process cannot see the URL it came from, so the tag is recorded in the file itself:
`SCRIPT_VERSION="<version>"`, kept equal to `package.json` by the release workflow, which refuses a tag whose installer
names another version (`Check the installer names the released version`). The default source is then
`obsidian-bridge@$SCRIPT_VERSION`:

| Invocation | Source | `install.json` `ref` |
| --- | --- | --- |
| `curl …/obsidian-bridge@X/…/obsidian-bridge-install.sh \| bash` | tag `obsidian-bridge@X`, because the fetched file carries `SCRIPT_VERSION=X` | `obsidian-bridge@X` |
| `curl …/main/…obsidian-bridge-install.sh \| bash` | the release `main` currently describes, not `main` before the next release | `obsidian-bridge@<that release>` |
| `--version X`, `--ref <branch>` | exactly what was asked | the same string |
| `--source <path>`, or the script inside a checkout | that working tree | `local` |

Two guards keep the result honest. A tag whose `package.json` disagrees with `SCRIPT_VERSION` is refused with the
version it actually found (`use --ref … explicitly`), so a mistyped or moved tag cannot install something else quietly;
and a `curl | bash` from `main` before the version is tagged fails at the download, naming the missing tag and suggesting
`--ref main` instead of falling back to it — the fallback is what made the original defect invisible. When no local
checkout is involved, both the header and the summary print `Release: <ref>`, so the caller sees which tag is being built
before and after the build.

Consequence for updates: the `main` URL always installs the latest **released** version, and a pinned tag URL reinstalls
that tag. `--version` remains the explicit way to move between releases.

The build happens in a scratch directory with a **minimal manifest** (`{name, private, version}` plus the version the
bundler injects): `npm install --no-save esbuild zod yaml`, then `node scripts/bundle-mcp-server.mjs`. Copying the real
manifest would have made `npm install` resolve the plugin's dependency tree; the scratch manifest keeps the build at
20 MB and produces the same bytes. The working tree never gains a `node_modules` or a `dist`.

### 19.3 Installation layout

`~/.agents/obsidian-bridge-mcp` by default (`--dir`, or `OBSIDIAN_BRIDGE_HOME`):

| Path | Purpose | Written by |
| --- | --- | --- |
| `dist/mcp-server.js`, `dist/embed-worker.js` | the server and the embedding worker | installer |
| `settings.json` | `vaultPath`, roles, search settings | installer, then the user |
| `install.json` | version, ref, install time, semantic flag | installer |
| `AGENT-SETUP.md`, `README.md` | the interface document and the user-facing one | installer |
| `skills/<name>/SKILL.md` | the four Agent Skills, also copied to `~/.agents/skills` | installer |
| `data/vaults/<hash>/index.db` | one SQLite index per configured directory | server |
| `data/models/` | model cache | server (semantic only) |
| `data/locks/` | plan write locks | server |

The choice of `~/.agents` is the existing convention this project already uses for skills (`agent-skill.ts` checks
`~/.agents/skills` first), so the installation sits where agents already look for shared material.

### 19.4 Data root: `bridgeHome()`

`server/paths.ts` had one place where every location was derived from `paseoHome()`. It now exposes:

- `bridgeHome()` — `OBSIDIAN_BRIDGE_HOME` when set, else the directory inferred from the running bundle
  (`dist/../install.json`), else `pluginDataDir()` exactly as before;
- `isStandaloneBridge()` — the same two conditions, without a filesystem default;
- `bridgeDataDir()` — `<bridgeHome>/data` standalone, `<bridgeHome>` under Paseo (whose plugin data directory is already
  private to the plugin).

`settingsMirrorPath()`, `modelsDir()`, `vaultIndexDir()`, the plan lock directory (`plan/lock.ts`) and the enrichment
state file (`enrichment-state.ts`) all follow it. `pluginDataDir()` itself is unchanged, so nothing about the Paseo
plugin's own data moved.

Two properties matter more than the mechanism:

- **Nothing is inferred from the *absence* of Paseo.** A Paseo installation has no `install.json` next to its stable
  copy, so it keeps its paths even when `OBSIDIAN_BRIDGE_HOME` is unset.
- **The client block needs no environment variable.** The installer copies `install.json`, and a launched
  `dist/mcp-server.js` recognises its own parent. A forgotten `env` in a client configuration is then not a silent
  switch to `~/.paseo` — the failure mode that made the variable-only design unattractive.

### 19.5 Freshness without a watcher

Under Paseo the plugin process owns the index: `fs.watch`, a reconcile timer and `scanNow` keep it current. A standalone
server has no such process, and the pre-release probe found the consequence: a note created after `obsidian_index` was
invisible, and the answer was *"No notes matched. Try fewer words, or drop the folder/tag filters."* — a wrong statement
about a vault that contains the note.

Decision: `obsidian_search` refreshes the index itself before answering.

| Rule | Reason |
| --- | --- |
| Incremental `scanVault` (no `force`) | only changed files are re-read; a large vault is not re-parsed per query |
| At most once per 15 s | a burst of searches costs one walk, so latency does not scale with the agent's curiosity |
| Skipped when `indexingEnabled` is false | the switch means "do not index", not "index only on search" |
| A failed scan is reported to stderr and does not fail the search | the existing index is still a useful answer |
| The result says what happened | `index: {lastScanAt, scannedNow, notes, hint}`; `hint` distinguishes "empty index" from "your note is probably excluded" and is appended to the text of an empty answer |

`obsidian_index` stays as the forced full rebuild, and `obsidian_status` keeps reporting scan times.

### 19.6 Semantic search: opt-in, and never a useless model load

> 0.25.22 removed `--with-semantic` and the embedding stack from the standalone installer: a standalone installation
> has no vector builder, so the flag only installed runtime that search could not use. The history below describes the
> 0.23.18 release.

Without the plugin process, nothing builds vectors: `scanVault` does not embed, `EmbedJob` runs in the plugin host.
A standalone install therefore has an index with zero vectors, and the server used to load a ~118 MB model on the first
`obsidian_search` to compute a query embedding it could not compare with anything.

Two changes:

1. `obsidian_search` embeds the query only when `embeddingStats(model).embedded > 0`. When the setting asks for semantic
   search and there are no vectors, the answer carries `semantic.note` saying that only lexical signals ran.
2. The embedding stack is not installed by default. `--with-semantic` installs `@huggingface/transformers` (and with it
   `onnxruntime-node`, ~380 MB) into the installation; the model is downloaded into `data/models/` on the first search
   and runs offline afterwards.

`obsidian_diagnose` already guarded on `embedded > 0`; the search path now agrees with it. The changed test is the one
that asserted a provider failure was reported: it now seeds vectors first, because without them the provider is
deliberately never called.

### 19.7 Protocol and texts

- **Version negotiation.** The server answered `2024-11-05` to every client. It now echoes the client's revision when it
  is `2024-11-05`, `2025-03-26` or `2025-06-18` — the transport and the tool surface are identical in all three — and
  keeps `2024-11-05` as the answer for anything else. This is what strict clients expect to see.
- **Instructions.** A standalone `initialize` appends one paragraph naming `settings.json`, `AGENT-SETUP.md` and
  `OBSIDIAN_*` variables; the Paseo instructions are unchanged.
- **Refusals.** An unconfigured vault names `settings.json`/`--vault` standalone and the Paseo settings screen under
  Paseo. A refusal is the whole answer for an agent, so it has to name the surface that actually exists.
- **Stable-entry refresh.** The call that copies the bundle into `$PASEO_HOME/plugins/obsidian-bridge/mcp-server.js` is
  skipped when standalone: there is no checkout to follow and no saved Paseo agent to heal, and writing it created a
  `~/.paseo` tree on a machine that has none.

### 19.8 The interface document

`AGENT-SETUP.md` is copied into the installation and is the document the user's request asked for: the file map, the
exact `mcpServers` block, how a vault is configured (three ways, in precedence order), the settings table, the tool
groups, the freshness contract with its JSON shape, the semantic-search expectations, a troubleshooting table
(`node:sqlite` missing, vault not configured, stale results, read-only, plan lock, index growth), update/uninstall
commands, and the relationship to the Paseo plugin.

It states the two things an agent typically gets wrong here: that 31 tools is the complete catalogue (not a probe
result), and that "not configured" means a settings file, not a Paseo screen.

### 19.9 Release workflow

A version tag is the release decision in this repository, so the tag is the trigger. `.github/workflows/release-obsidian-bridge.yml`
runs on `obsidian-bridge@*` and:

1. fails when the tag is not `obsidian-bridge@x.y.z` or does not match `package.json` — the one mistake a release
   workflow can catch that a human cannot see;
2. runs `npm ci`, `npm run typecheck` and `npm test` (whose `pretest` rebuilds the bundle, so the tested artifact and the
   released one are the same build);
3. checks `bash -n` on the installer and that the version string is present in `dist/mcp-server.js`;
4. packages `dist/`, `skills/`, `package.json`, `AGENT-SETUP.md`, `README.md`, the installer and a generated
   `install.json` — the marker that makes an extracted archive a valid installation — into
   `obsidian-bridge-mcp-<version>.tar.gz`, with `SHA256SUMS`;
5. publishes a GitHub Release with the archive, the installer and the checksums, and a body that shows both install
   forms.

The archive is a convenience for a machine without a build: it is the same tree the installer produces, including
`install.json`, so extracting it into a directory yields a working installation.

### 19.10 Rejected alternatives

| Alternative | Why not |
| --- | --- |
| A separate npm package `obsidian-bridge-mcp` | a second distribution of the same code, published by hand, with its own version to drift; the repository rule is one code base |
| Committing `dist/` and installing with `curl <raw dist>` | the bundle would have to be committed and kept in sync with every source change; `dist/` is gitignored on purpose |
| `npm ci` inside the installation | 655 MB of dev dependencies to produce a 1.7 MB bundle; 379 MB even without them |
| A container or a systemd service | the server is spawned per agent session over stdio; a daemon adds an HTTP layer, a port, authentication and a lifecycle nobody asked for |
| Copying `$PASEO_HOME/plugins/obsidian-bridge` on first run | creates a Paseo tree on a machine that has none, and makes two writers for one settings file |
| Auto-building embeddings in the standalone server | a 118 MB download and minutes of embedding triggered by a search; the Paseo plugin already has the job, and a lexical answer is honest in the meantime |
| A `--prebuilt` installer mode | a second install path to test, for a tarball that the same script can build; the release archive covers "no build tools on this machine" |

### 19.11 Limits, stated rather than hidden

- **stdio only.** No HTTP/SSE transport is shipped; a client that cannot spawn a process needs a third-party bridge.
- **One vault per installation.** `settings.json` holds one `vaultPath`; two knowledge bases mean two installations
  (or `OBSIDIAN_VAULT_PATH` per client entry).
- **No shared index with the plugin.** The Paseo plugin and the standalone installation index into different roots, so
  the same vault gets two SQLite files if both are used. Sharing a root would put one settings file under two writers.
- **No semantic index without Paseo.** A standalone installation can embed queries once vectors exist, but nothing
  produces vectors there; the design leaves embedding to the plugin.
- **Skills are copies.** The four `SKILL.md` files are copied into the skills root like the plugin does, so an update
  has to be rerun to refresh them.
- **Linux first.** The script is POSIX-ish Bash and the paths are platform-neutral, but macOS and Windows were not
  exercised; Windows needs WSL for this installer.
- **The workflow needed three runs to go green**, all three failures caused by the environment rather than by the
  server: a stale lockfile rejected by npm 10, an `onnxruntime-node` postinstall that downloads a missing CUDA asset, and
  an OpenCode config test that read the developer's own `~/.paseo`. 0.23.19–0.23.21 fix them in order; the tag
  `obsidian-bridge@0.23.21` run passed every step and published the release. Details in §19.13.

### 19.12 Verification recorded for this release

Linux, Node 24.20.0, this checkout:

- `npm run typecheck` exit 0; `npm test` 49 suites / 425 tests pass, including the new `tests/standalone-paths.test.ts`.
- Installer run into `/tmp/ob-test-home` with `--vault` and a temporary skills root: 20 MB of build tools, 1.8 MB
  installed, `settings.json` written `0600` with the `writtenBy` marker, `install.json` written, four skills copied.
- A stdio session with **no `OBSIDIAN_BRIDGE_HOME`**: `initialize` echoed `2025-06-18`, `serverInfo.version` 0.23.18,
  the standalone paragraph present in `instructions`; `tools/list` returned 31 tools; `obsidian_directories` read the
  vault path from the installation's `settings.json`; the first `obsidian_search` answered with `index.scannedNow: true`,
  `notes: 1`, and the hit; a second query found nothing and appended the index hint to "No notes matched"; the index was
  created under `/tmp/ob-test-home/data/vaults/<hash>/index.db`; `~/.paseo` was not written.
- Not checked: a real model download (`--with-semantic` installs the stack; no search ran with it).

### 19.13 The first workflow run, and what it caught (0.23.19)

The tag `obsidian-bridge@0.23.18` did start the workflow (run #1, `.github/workflows/release-obsidian-bridge.yml`), and
every step before `npm ci` passed: checkout, `setup-node` with the npm cache keyed on `obsidian-bridge/package-lock.json`,
and the tag-versus-`package.json` check. `Install` then failed in two seconds:

```
npm error code EUSAGE
npm error `npm ci` can only install packages when your package.json and package-lock.json … are in sync
npm error Missing: esbuild@0.28.2 from lock file
npm error Missing: @esbuild/linux-x64@0.28.2 from lock file
…
```

**Diagnosis.** The failure is not about the version bump: it reproduces locally under the same npm major
(`npx npm@10 ci --dry-run` → exit 1, identical message) and does not reproduce under npm 12, which is what this
workstation runs. The lockfile listed `vitest@4.1.12`, which brings `node_modules/vitest/node_modules/vite@8.3.8`; that
`vite` declares a peer range `esbuild: ^0.27.0 || ^0.28.0`, but the lock held only the root `esbuild@0.25.12` (the plugin's
own dev dependency) and no `0.28` entry for `vite`. npm 12 tolerates the incomplete tree and installs it, so local
`npm ci --dry-run` said “up to date”; npm 10 — the version Node 22 ships, and therefore the one in CI — validates the
lock against the manifest and refuses. `dist/` builds were unaffected because nothing that runs used `vite`.

**Fix.** Regenerate the lock with the npm that gates the release (`npx npm@10 install --package-lock-only`, exit 0), which
adds `esbuild@0.28.2` and its platform binaries as a nested dependency of `vite@8.3.8` and leaves the root
`esbuild@0.25.12` for the bundler; `npx npm@10 ci --dry-run` then exits 0. No source, dependency range or installer
changed. Version 0.23.19 exists so the tag matches `package.json` again — retagging 0.23.18 would have rewritten a
published tag.

**Lesson recorded for the next release:** run `npx npm@10 ci --dry-run` before pushing a version tag, since the local npm
is newer than the one in CI and silently accepts a lockfile CI rejects.

The 0.23.19 run then passed `Install`'s validation and failed while executing install scripts:

```
npm error path …/node_modules/onnxruntime-node
npm error command sh -c node ./script/install
npm error Downloading "…/onnxruntime-linux-x64-gpu-1.21.0.tgz"…
npm error `nvcc` not found. Assuming CUDA 12.
npm error Error: Failed to download the binaries: 404 Not Found.
```

`onnxruntime-node@1.21.0` is an optional path of `@huggingface/transformers`. Its postinstall picks a CUDA build when
`nvcc` is missing, and that asset does not exist for this version, so a plain `npm ci` cannot finish on a runner. Nothing
that produces or tests the bundle needs the runtime binary: `esbuild` gets its executable from `@esbuild/linux-x64`, and
the semantic tests mock the provider. The workflow therefore installs with `npm ci --ignore-scripts` (0.23.20), which is
also what the workstation's npm 12 does implicitly — it blocks install scripts it has not approved, which is why the
local runs were green.

**Verified before the retry, in a fresh clone of the repository** (so no inherited `node_modules`): `npx npm@10 ci
--ignore-scripts` exit 0; `npm run typecheck` exit 0; `node scripts/bundle-mcp-server.mjs` wrote `dist/mcp-server.js`
(1.4 MB) and `dist/embed-worker.js` (287 KB) with `0.23.19` in the bundle; `npm test` 49 suites / 425 tests pass.

**Lesson the second time:** a package's postinstall is part of the install, and a workstation that blocks scripts proves
nothing about a runner that executes them.

The 0.23.20 run then reached the tests and failed two cases of `tests/opencode-mcp.test.ts`:

```
FAIL  tests/opencode-mcp.test.ts > agent config registration > creates the entry and reports it as installed
AssertionError: expected { detected: true, installed: true, upToDate: false } to match { …, upToDate: true }
FAIL  tests/opencode-mcp.test.ts > agent config registration > refreshes an entry that points at an old install
AssertionError: expected false to be true
```

**Diagnosis.** `configStatus()` builds the expected entry from `mcpServerCommand()`, which resolves `dist/mcp-server.js`
through `$PASEO_HOME/config.json` → `plugins.obsidian-bridge.path`, and `upToDate` additionally requires that file to
exist. The workstation has a real `~/.paseo/config.json` naming this checkout, so the resolution found the built bundle
and the assertion passed for the wrong reason; the runner has no Paseo home, the fallback candidate does not exist, and
`upToDate` is `false` for every registration.

**Fix (0.23.21).** The test now owns its host state: `beforeEach` writes a temporary `$PASEO_HOME` whose `config.json`
points at a temporary checkout containing a `dist/mcp-server.js`, and `afterEach` restores `PASEO_HOME`. Verified with
`~/.paseo/config.json` moved aside and `PASEO_HOME` unset — 7/7 in that file, then 49 suites / 425 tests for the whole
suite with the real home back in place.

**Lesson the third time:** a test that reads the developer's home directory is not a test until it fails on a machine
without it.

**The green run and the release.** Run #4 (`obsidian-bridge@0.23.21`) passed all eleven steps in about four minutes and
published GitHub Release `obsidian-bridge@0.23.21` with `obsidian-bridge-mcp-0.23.21.tar.gz` (348 652 bytes),
`obsidian-bridge-install.sh` and `SHA256SUMS`. Downloaded from the release and checked: both files match `SHA256SUMS`;
the archive contains `dist/mcp-server.js`, `dist/embed-worker.js`, `skills/`, `package.json`, `README.md`,
`AGENT-SETUP.md`, the installer and `install.json` = `{"version":"0.23.21","ref":"obsidian-bridge@0.23.21",…,"source":"release"}`;
the archived bundle carries `"0.23.21"`.

**The `curl | bash` path, now exercised for real** (it was not in 0.23.18): the installer was fetched from
`raw.githubusercontent.com/.../obsidian-bridge@0.23.21/obsidian-bridge/obsidian-bridge-install.sh`, and run with
`--dir /tmp/ob-curl-home --skills-dir /tmp/ob-curl-skills --vault /tmp/ob-curl-vault --no-semantic`. Exit 0: it built the
bundle, wrote `settings.json` and `install.json`, copied four skills and printed the client block. A stdio session with
neither `OBSIDIAN_BRIDGE_HOME` nor `OBSIDIAN_VAULT_PATH` answered `initialize` with `2025-06-18` and version `0.23.21`, the
standalone paragraph present, 31 tools, and `obsidian_search` found the note in the vault it was pointed at, indexing into
`/tmp/ob-curl-home/data/vaults/<hash>/index.db`. `~/.paseo` was not written.

That run also exposed the `ref` wrinkle: an installer fetched from a tag defaulted to `main`, so `install.json` said
`"ref":"main"` and the build followed `main` at run time rather than the tag whose URL was used. 0.24.21 makes the
script name its own release (`SCRIPT_VERSION`), which is what the default ref and the recorded `ref` now follow — see
§19.2.1.

### 0.24.22 — a guard against machine-specific home paths

Every home directory the plugin touches is resolved where the code runs: `os.homedir()` in `server/paths.ts`,
`server/agent-record.ts`, `server/cline-mcp.ts`, `server/agent-skill.ts` and `server/opencode-mcp.ts`; `${HOME}` in
`obsidian-bridge-install.sh`; and `~/…` in a configured `vaultPath`, expanded by `resolveVaultRoot`. The shipped sources
never named a user's home, but nothing stopped a future change from doing so — a path copied from a workstation log or a
placeholder typed as an example survives into a bundle that every user installs.

`tests/no-hardcoded-home.test.ts` closes that: it walks `server/`, `shared/` and `client/` (the code that ends up in the
bundle and in the standalone MCP server), matches `/home/<name>` and reports file, line and the matched text. A second
case proves the detector itself works — it must report a literal, and must stay silent for `os.homedir()`, a `~/…`
value and `${HOME}` — so a regex that matches nothing cannot make the suite green. Tests, fixtures and documentation are
outside the scan, so a fixture may still use a synthetic home; the one that did (`tests/plan-import.test.ts`, whose
export carried `/home/sirafim/projects/helios`) now uses `/home/user/projects/helios`. The same rule changed one visible
string: the settings screen's vault-path placeholder was `/home/you/.obsidian/Main/Paseo` and now reads
`~/.obsidian/Main/Paseo`, the form the field already accepted.

### 0.25.22 — a clean standalone installation

The 0.23.18 installer was the first path for a runtime without Paseo, and a review of it found defects that a successful
build hid: `--dry-run` and `--uninstall` exited 1 because the EXIT trap returned the status of an empty `[ -n "$work" ]`;
an explicit `--version`/`--ref` was ignored while standing in a checkout; `--uninstall` would `rm -rf` any directory;
an existing `settings.json` kept a group-writable mode and was then rejected by the server; every update overwrote
`semanticSearch`; and the global `planning-*` skills could overwrite or delete another plugin's copy.

The standalone surface is now closed around those cases:

| Area | 0.25.22 behaviour |
| --- | --- |
| exit status | `cleanup()` always returns 0; `--dry-run` and `--uninstall` exit 0 on success |
| source precedence | `--source` conflicts with `--ref`/`--version`; explicit refs skip checkout autodetection and are recorded truthfully |
| uninstall | requires `install.json` (or `--force`), resolves the path with `realpath`/`pwd -P`, refuses `/`, `$HOME`, ancestors of `$HOME`, the skills root and a vault |
| install target | refuses a non-empty directory that is not an earlier installation unless `--force` |
| settings | atomic temp + rename, always `0600`, foreign files copied to a timestamped backup; `semanticSearch` preserved on update and only `false` in a new file |
| skills | `obsidian-bridge` by default; `--with-planning-skills` adds `obsidian-planning-{create,execute,review}`; the manifest is `installed-skills.txt`, uninstall removes only marked recorded copies; legacy `planning-*` needs `--force` |
| build | exact `esbuild`/`zod`/`yaml` versions and `--ignore-scripts`, so one installer produces the same bundle; `install.json` is written last |
| paths | `OBSIDIAN_BRIDGE_HOME` expands `~`; `--dir` and `--skills-dir` become absolute; a symlinked entry is resolved once |
| server text | every refusal names `settings.json` standalone and the Paseo screen only under Paseo; `obsidian_status` no longer claims a plugin host is embedding a standalone vault |
| settings reload | `initialize` and every `tools/call` re-read `settings.json`; an edit applies to the next call without restarting the client |
| index freshness | the automatic scan is standalone-only and bounded by `indexRefreshSeconds` (default 15, `OBSIDIAN_INDEX_REFRESH_SECONDS`); Paseo keeps its watcher |
| search paging | an offset beyond the last hit no longer reports "No notes matched" or an exclusion hint |
| semantic | the standalone server is lexical + graph; `--with-semantic` is rejected with that explanation, and no 380 MB runtime is installed for vectors nothing builds |

The no-hardcoded-home guard now also covers macOS `/Users/<name>`, Windows `C:\Users\<name>`, `scripts/` and the two
root entry points. `tests/installer.test.ts` runs the script as a shell user and covers help, dry-run exit status, relative
`--dir`, argument conflicts, `--no-semantic`, uninstall, the missing-`install.json` refusal, and the skills manifest
without building the bundle.

Still true: Linux first; macOS expected; Windows needs WSL until the installer is exercised there.

### 0.26.22 — the agent integration can be removed

The *Installation* card could report where the plugin registered itself, but nothing could take that back. Turning a
switch off removed one artifact at a time, and an entry written under a name the current version no longer uses was
invisible to every name-based lookup — exactly the state a rename of the MCP server, of a skill, or of the tool
namespace leaves behind.

`server/agent-integration-remove.ts` is now the single removal path, exposed as the
`obsidian-bridge.remove-agent-integration` RPC and as *Remove agent integration* in the Installation card (two presses;
the first arms the action, the second performs it). One call removes:

- the plugin's entries from `~/.config/opencode/opencode.json` (or `.jsonc`), the Kilo config,
  `~/.cline/data/settings/cline_mcp_settings.json` and Pi's `mcp.json`;
- the four shipped skill directories from every skills root that exists;
- the saved `obsidian-bridge` MCP server from the agent records Paseo persists under
  `$PASEO_HOME/agents/<workspace>/<agentId>.json`.

**Ownership decides, not the name.** `server/owned-entry.ts` treats an entry as the plugin's when it is registered under
the plugin's server name *or* when its command/args point inside `$PASEO_HOME/plugins/obsidian-bridge`. The second rule
is what makes the action work after a rename: the old key is gone from the code, the path the old version wrote is not.
Skills get the same treatment through the marker every shipped `SKILL.md` already carries
(`<!-- installed-by: obsidian-bridge -->`), so a renamed skill directory is still removed while another plugin's skill
is untouched. Both writers keep their previous guarantees: every other key and server is preserved, the write is atomic
(temp file + rename, mode preserved), and a config file that does not parse is reported rather than rewritten.

Until 0.28.25 the screen also turned `injectIntoAgents`, the four per-agent registration switches and the nine
per-agent skill switches off in the same step: the loader, the settings listener and the five-minute currency check
would otherwise have installed the same entries again within minutes. Since 0.29.25 nothing installs itself, so the
button is a plain one-call removal and the rows above it are the way to reinstall a part.

### 0.26.23 — what the live planning run found

The 0.26.22 rerun of the `session-manager` planning scenario built a 92-node tree and confirmed every deviation of
0.21.14 that 0.26.x claimed to close. It also left eleven smaller findings; this release fixes the ten that are code and
documents the eleventh. No tool is added or removed.

**Nulls had no path into the tool.** `plan_update_node` already deleted `brief`/`payload` when it saw `null`, but the
schema declared `type: "object"`, and a client validating arguments against it removed the key — so `{payload: null}`
answered "Nothing to update" and `{payload: null, description: …}` reported success while leaving the field in place.
Both schemas now say `type: ["object", "null"]` (and `plan_goal.plan` says `["array", "null"]`), which is what makes the
documented removal form reachable. `JsonSchemaProperty.type` accepts the union so the catalogue can state it.

**The body was less readable than its own history.** `takeSnapshot` writes `# <name>`; the live file did not, because
`renderPlanBody` rendered only the five generated sections. A node opened in Obsidian therefore showed `—` five times
unless the reader switched to Properties. The renderer now writes `# <name>` and the description paragraph first. The
divergence check follows: `bodyMatchesFrontmatter` compares from the first generated section, so the change does not
report every pre-existing file as hand-edited — a real risk, since `plan_validate` reads a mismatch as a fact about the
file.

**A filtered overview counted everything.** `plan_read({project})` returned `documents: 184` for a project holding 92
nodes; `documents` was `tree.nodes.size` regardless of the filter. It now sums the rows the answer returns. The same
field on `plan_scope` keeps counting the whole planning root — its description says so, and it is the only number that
can describe a root holding several projects.

**`—` travelled as a note.** `extractNotes` returned the empty-section placeholder, so `plan_read.notes` on a node with
no notes was the string `—`, which an agent can reasonably read as text the user wrote. It is `""` now.

**An incident's body did not name its victims.** `## Блокировки` rendered `blocked_by` only, so an incident with three
`blocks` entries showed `—`; the direction that answers "what does this stop?" existed only in Properties and
backlinks. The section renders both directions, de-duplicated.

**A goal could not be followed to its trunk.** `plan_read` returned `goal` (the link from a node to its goal) but not
`materialized` (the trunk an approved goal created), which lived only in the `plan_approve_goal` result. `plan_read` now
returns `materialized` for every node.

**Kind changes made history unrestorable, silently.** A snapshot taken before a leaf became a sub-branch keeps its old
`kind`, and `plan_restore` refuses it — correctly, since a kind change is a new version. The refusal, however, arrived
only when the restore was attempted. `plan_history` now carries `kind`, `restorable` and `restore_blocked` per entry and
`restorable_count` for the list, so the limit is visible where the choice is made.

**A leaf in the way was reported as a missing parent.** Creating `…/listing-cache/child` under a leaf answered "would
have no parent. Create the parent node first" — true about the folder, wrong about the cause. The resolver now looks for
the leaf at the parent path and names it: "'…/listing-cache.md' is a leaf and cannot have children".

**Semantic search was never usable from the copy agents launch.** The bundle keeps `@huggingface/transformers` external,
and `paseo plugin update` copies only `dist/mcp-server.js` into `$PASEO_HOME/plugins/obsidian-bridge/`; with no
`node_modules` beside it, `import("@huggingface/transformers")` always failed, while the same code in the checkout
worked. Two changes: `resolveTransformers()` looks the package up from `plugins.obsidian-bridge.path` in
`$PASEO_HOME/config.json` before its own directory and loads it by absolute path; and the result is a cheap probe
(`createRequire(...).resolve`, no model load) that `obsidian_status` and the indexer use to report
`state: "unavailable"` — already a schema member — with the remedy in `error`, instead of `done` for an index no query
can use. The indexer also stops spawning an embedding job that is certain to fail.

**`embedded` could exceed `chunks`.** `embeddings.chunk_id` has no foreign key, and a re-index replaces chunk rows, so
vectors of replaced chunks stayed behind (2933 chunks, 3061 vectors). `embeddingStats` now joins `chunks`, and the worker
drops orphans (`clearOrphanEmbeddings`) before it computes the queue.

Left as documented: the archived subtree's root keeps a `parent` link the live parent no longer lists (D8), and the
Obsidian Local REST API can still answer 404 for a note that exists (D7). Both are environment/design facts, not plan
data loss.

Known limitation, documented in `__compatibility.md`: the agent record is the file Paseo reads on the next open, but a
live agent's configuration also lives in the daemon's memory, so a later save can write the entry back. A running session
keeps the tools it started with until it is reopened.

No MCP tool, input, setting or schema version changed (the settings schema stays 4). Tests:
`tests/agent-integration-remove.test.ts` — removal from all three config files, a renamed server key and a renamed skill
directory both found, foreign entries preserved, the second call is a no-op, and an unparseable agent record is left
alone; `tests/agent-skill.test.ts` keeps the removal path honest (it covered the switch-off path until 0.29.25).

### 0.26.25 — every word first, a semantic pass that runs, an update that keeps its skills root

Two defects, both found by installing the standalone MCP server into Cline and Kilo and reading what the live server
answered rather than what the source said it would.

**Recall was all the ranking there was.** `toFtsQuery` joined the query tokens with `OR`, so FTS5 returned every note
that shared any word and BM25 decided the order. A query for a three-word note name answered with
`Projects/…/session-manager/_journal.md`, which contains the word "kilo" and neither of the other two tokens, while the
note that carried all three sat below it. Retrieval now has two passes: `searchChunks(query, n, "AND")` and
`searchTitles(query, n, "AND")` answer first; only when fewer than `min(limit, 3)` notes matched every word does
`searchIndex` ask for `OR`, keep the notes the strict pass did not already return, weight them at
`WEAK_FACTOR = 0.35`, and mark them `weakMatch: true`. The text block renders `[weak: not every word]`, the signals
name `chunks-or`/`titles-or`, and a page made entirely of weak hits carries a `note` saying so. Graph neighbours are
seeded from the strict hits only, so a shared word cannot pull in a neighbourhood.

**`resolveTransformers()` found the package but loaded the wrong build.** 0.26.23 fixed *where* the package is
(`plugins.obsidian-bridge.path` from `$PASEO_HOME/config.json`) and loaded it by absolute path. `createRequire(...).resolve`
honours the `require` condition, so it returned `dist/transformers.node.cjs`; `import()` of a CommonJS file exposes the
build only as `default` (Node's named-export detection does not see webpack's exports), which made
`transformers.pipeline` `undefined` and every semantic query fail with "transformers.pipeline is not a function" —
while `obsidian_status` still reported a complete vector index, because the index *was* complete: the plugin host,
which imports the ESM build, had built it. The provider now unwraps `default`, so the stable copy agents launch can
embed a query. The availability probe is unchanged: it answers whether the package can be resolved, and the failure
appears in `semantic.error` on the first query.

Live evidence (Linux, Node 24.20.0, Paseo plugin 0.26.24 after `paseo plugin update obsidian-bridge` and
`paseo plugin reload obsidian-bridge`): `obsidian_status` → `embedding.state: "done"`, `embedded: 2931`,
`chunks: 2931`, `stale: 0`; `obsidian_search({"query": "how does the queue design handle retries"})` →
`semantic.used: true`, `semantic.error: null`, signals `["chunks", "titles", "semantic"]`. The defect query
`"Kilo standalone 7734"` returns weak markers instead of a normal top hit. The standalone installer's update path was
re-run with `--source` and with a tag ref (see `AGENT-SETUP.md`): it replaces `dist/`, keeps `settings.json`'s
`vaultPath`/`semanticSearch`, preserves a planning-skill choice, and rewrites `install.json` last.

**An update moved the skills.** The update path was checked on a scratch home: 0.26.23 installed with
`--skills-dir /tmp/ob-upd-skills`, then updated to the new tag with no other flag. The version, `ref`, `vaultPath` and
`semanticSearch` were right, but the four skill directories landed in `~/.agents/skills` — the default — while the
recorded root kept its copies, and `--uninstall` (which also assumed the default) removed only the new ones. The skills
root is now part of the installation: `write_install_json` records `skillsDir`, an update without `--skills-dir` reads
it back before the containment checks, and `--uninstall` therefore removes the same directories it installed. An
explicit `--skills-dir` still wins, and an `install.json` from 0.26.24 or earlier (no field) keeps the default, which is
what those installations actually used.

Tests: `tests/search.test.ts` — the strict hit ranks first and the one-word note is weak, the top-up is absent when three
strict notes exist, an all-weak page says so, and the empty query still lists recent notes. `tests/store.test.ts` closes
`toFtsQuery(..., "AND")` and `searchChunks` operators directly. `tests/installer.test.ts` — a recorded root survives an
update without `--skills-dir`, an explicit one overrides it, and `--uninstall` removes the marked skills from the
recorded root.

### 0.31.27 — complete standalone defaults and direct registration command

Feature release (0.30.27 → 0.31.27). No settings schema bump, RPC change or new MCP tool: the change is in the
standalone installer, its settings example, its documentation and its shipped skill. The Paseo plugin's own behaviour is
unchanged; the four agent writers it already uses are mirrored for standalone installs.

**Settings example.** `obsidian-bridge/settings.example.json` now contains every key that `server/settings-file.ts`
parses (`RuntimeSettings`, 23 keys) at its default, with the `writtenBy: "obsidian-bridge"` marker. The installer copies
it into the installation; a user can copy it to `settings.json`, set `vaultPath` and change only what is needed. The
installer's own `write_settings()` still writes just `vaultPath` and `semanticSearch` into a fresh file — absent keys
fall back to the same compiled defaults. `semanticSearch` stays `false` in the standalone example (no vector builder in
a standalone install) even though the plugin schema default is `true`; this is documented rather than "fixed".

**Registration script.** `obsidian-bridge-register-mcp.sh` is installed next to `dist/mcp-server.js` and linked into
`~/.local/bin` as `obsidian-bridge-register-mcp` (`--bin-dir` / `OBSIDIAN_BRIDGE_BIN_DIR` to move it,
`--no-bin-link` to skip). Its targets are exactly the four ids in `server/agent-mcp.ts`: OpenCode and Kilo write
`mcp["obsidian-bridge"]` into their `opencode.json`/`kilo.jsonc` config with the OpenCode v2 entry shape
(`type: local`, `command: [node, entry]`, `enabled`, `timeout`); Cline writes `mcpServers["obsidian-bridge"]` with a
stdio `transport` in `~/.cline/data/settings/cline_mcp_settings.json`; Pi writes the plain `mcpServers` shape into
`$PI_CODING_AGENT_DIR/mcp.json`. Actions: `status`, `register`, `unregister`; target argument: an agent id, several ids,
or `all` (default). The writer mirrors the plugin's rules: prefer the first parseable config candidate, preserve every
other key, atomic temp-file + rename with the original mode, refuse a missing runtime directory and never rewrite a
config file that cannot be parsed (comments in JSONC are a refusal, not a silent strip). The launch entry uses the
absolute Node binary and `<install>/dist/mcp-server.js`; the script resolves its own real path through the symlink, and
`OBSIDIAN_BRIDGE_HOME` overrides the installation for multiple installs. `install.json` records `binDir`; `--uninstall`
removes the symlink only while it points at the removed installation.

**Documentation and skill.** `AGENT-SETUP.md` — not the root `README.md` — now documents the symlink, the four targets,
the three commands and their guarantees. The shipped `obsidian-bridge` skill gained a "Registering this MCP in your own
agent" section for all other clients (Claude Code, Codex, Kimi Code, Qwen Code): find the bundle, use the absolute
stdio block, preserve other servers, reload and verify `obsidian_directories`. Two stale doc numbers were corrected in
passing: `tools/list` returns 42 tools since `canvas_update_edge` (0.30.27), and the installer copies two core skills by
default (`obsidian-bridge`, `obsidian-canvas`), not one. A duplicated `settings.example.json` row in the root README was
removed.

Tests: `tests/mcp-register.test.ts` exercises all four config shapes, status/register/unregister, preservation of other
servers, the missing-runtime and unparseable-file refusals, and invocation through a symlink; `tests/installer.test.ts`
checks that uninstall removes only its own bin link.

### 0.30.27 — edit edges and retarget cards without losing them

Feature release (0.29.27 → 0.30.27). The Canvas surface gains an eleventh tool and a way to change what a card points
at; both close the last usability gap from the live Canvas run (report D3). No settings key, RPC shape or existing input
field changes.

**`canvas_update_edge`.** Changes one edge by id: `label`, `color`, `from_side`/`to_side`, `from_end`/`to_end`. Only the
fields passed change; an empty string removes an optional one, a patch with none of them is refused with
`nothing to update`, an unknown id is refused with `… is not an edge of <path>`, and the stored edge is validated with the
same `validateCanvas` as every other write. Endpoints are deliberately **not** updatable here: an edge is a relationship
between two ids, and re-pointing it would silently mean "remove this line and draw another" without saying so. The edge
keeps its id, which mattered because the only previous way to change a label or colour was `canvas_remove` +
`canvas_add_edge`, producing a new id.

**Retargeting a file or link card.** `canvas_update_node` now accepts `file`, `subpath` and `url`. `file` and `subpath`
belong to a file node, `url` to a link node; the wrong kind is refused with the kind it actually is, so a text card cannot
be turned into a file card by a stray argument. `file` and `url` cannot be empty (remove the node instead), `subpath`
accepts `#heading`/`#^block` and an empty string clears it. The node keeps its id and every edge attached to it, which is
the whole point: remove + add dropped the edges. The general `nothing to update` message now lists the new fields.

**Skill.** `obsidian-canvas` documents both: change a relationship with `canvas_update_edge` rather than re-adding the
line, and retarget a file/link card with `canvas_update_node` rather than recreating it. The task-first opening from
0.29.27 is unchanged.

Tests: `tests/canvas.test.ts` — an edge's label/colour/sides/ends updated in place with the id kept, optional fields
cleared, unknown id / empty patch / invalid side refused with the file unchanged; file and link cards retargeted while
their two edges and ids survive, anchors set and cleared, and the wrong-kind, empty-target and malformed-anchor refusals.
`tests/mcp-tools.test.ts` pins the eleventh name in the catalogue.

### 0.29.27 — Canvas path and removal guards, and a task-first skill

Patch release (0.29.26 → 0.29.27). No new tool, no input-schema or settings change. Three findings from the live Canvas
run (`obsidian-bridge-canvas-live-test-report.md`, D1 and D4) are closed, and the canvas skill was rewritten so an agent
spends its turns on the user's board instead of on this plugin.

**`canvas_remove` validated nodes but not edges.** Node ids were checked before the write; an edge id that was not in the
file went straight into `removed_edges`, and the result said "Removed … 1 edge(s)" for a line that never existed. Both
sets are now resolved against the open canvas first, and one unknown id of either kind refuses the whole call with
`these ids are not edges of <path>: …` (or `… not nodes …`), leaving the file byte-identical. The description says so.

**A note path is no longer given a second extension.** `normalizeCanvasPath` appended `.canvas` to any name that did not
end in it, so `canvas_read("Notes/Plan.md")` answered `there is no canvas at 'Notes/Plan.md.canvas'` — a path that cannot
exist. The rule is now: an extensionless name gets `.canvas`, a name already ending in `.canvas` is kept, and any other
last extension (letters/digits, 1–8 characters) is refused with the file name and the `.canvas` spelling that would have
been used. A dot inside a name (`Roadmap v1.2 final`) is not an extension and still gets `.canvas`.

**Absolute paths are refused instead of rewritten.** Stripping the leading slash turned `/tmp/board` into the vault file
`tmp/board.canvas`: safe, but not what the caller asked for. POSIX absolute paths, Windows drive paths (`C:\…`, `C:/…`),
UNC paths and `~`/`~/…` now fail with `'…' is an absolute path. Canvas paths are relative to the configured Obsidian
directory; pass one like 'Boards/Plan'.` Nothing is written. The same normaliser serves create, read, update, remove,
layout and both Markdown conversions, so one fix covers the surface.

**The skill starts from the request.** `skills/obsidian-canvas/SKILL.md` now opens with *Do the task, not a tour of the
plugin*: the board's content comes from the prompt (and the note or text it names), the agent must not read this plugin's
source, README, `__doc.md`, settings or MCP configuration to "understand" Canvas, `canvas_list` is for an unnamed board
rather than an opening move, and it must not ask what the request already implies. The workflow ends with reporting the
path and the node/edge counts instead of stopping at an empty `canvas_create`. The tool contract sentence in
`server/canvas/tools.ts` carries the same instruction. Installed copies stay current only when the skill file matches
the checkout (0.29.26 rule), so an update refreshes them.

Tests: `tests/canvas.test.ts` — unknown edge id refused with the file unchanged, a mixed node+edge call refused
atomically, a note path refused without `.md.canvas`, absolute POSIX/Windows/`~`/UNC paths refused with nothing created,
and a dot inside an extensionless name still accepted.

### 0.29.26 — no config for an agent that is not installed, and a stated skill-currency rule

**The gap.** `registerConfig` (OpenCode, Kilo) created the agent's config directory with `mkdir -p` before writing, so
pressing *Register* on a host without OpenCode or Kilo left a `~/.config/opencode/opencode.json` behind and the screen
then reported the agent as `detected` — an entry for a CLI the user does not have. Pi and Cline had always refused;
OpenCode and Kilo now do too, with the same message shape (`<Agent> is not installed (<dir> is missing)`). The settings
row also stops offering the press: a `not detected` row renders its *Register* button dimmed and disabled, and its status
line reads `not detected on this host — install the agent first`.

**Skill currency, written down.** The status comparison was already against the local checkout, never GitHub, which is
what makes it cheap and correct; the review that produced this release found the behaviour undocumented and untested.
The rule is now in §7, the *Agent skills* card prints the source path it compares against, and
`tests/agent-skill.test.ts` covers the transition: a copy installed from a checkout is current, replacing the checkout's
`SKILL.md` (what a plugin update does) makes exactly that copy stale, and Install rewrites only it.

Also fixes a stale docstring: `verifyAgentSkill` claimed to run on load and on a timer, which stopped being true in
0.29.25.

Tests: `tests/agent-mcp.test.ts` (every one of the four agents refuses when its config directory is missing, and no
`~/.config`, `~/.cline` or `~/.pi` is created); `tests/agent-skill.test.ts` (currency follows the installed checkout).

### 0.29.25 — registration as an action, not a setting

The per-agent switches of 0.28.25 fixed the grouping problem but kept the deeper one: registration was *declarative*,
so a stored value and a background pass owned the agents' config files. Turning a switch off removed an entry, and the
next loader run or five-minute check could put it back; the only way to express "do not write here" was to keep a
setting off forever. `memory-flash` has never worked that way — its settings screen lists one row per agent and per
skills root, and each row has its own Register/Remove/Install/Update button — and the same shape is the honest one for
a plugin that writes into files it does not own.

**Registration is an action.** `server/agent-mcp.ts` maps four row ids to the existing writers
(`opencode-mcp.ts`, `cline-mcp.ts`, `pi-mcp.ts`). The `obsidian-bridge.configure-agent-mcp` RPC runs exactly one of
`register` or `remove` for the row the user pressed and returns the new integration snapshot. The sync loop, the
loader-time pass, the settings-listener pass and the five-minute timer are gone; a removal stays removed.

**Skills are an action too.** `SkillRoot` keeps its stable `id` but loses the gating `setting`. `skillRootStatuses()`
reports one summary row per root (detected, installed count, total, `upToDate`), and `installSkillRoot` /
`removeSkillRoot` act on the root the user picked, behind `obsidian-bridge.configure-agent-skill`. `Install` and
`Update` are the same idempotent write (`verifyAgentSkill` rewrites only stale copies), so the button label follows the
state instead of a different code path.

**Schema 5.** The thirteen declarative keys are removed (`registerOpencodeMcp`, `registerKiloMcp`, `registerClineMcp`,
`registerPiMcp`, `installAgentSkill`, the nine `installSkill*`). The migration hook keeps every remaining value and the
schema strips the unknown keys, so a stored version-4 document opens normally and loses only the switches the screen no
longer shows. `injectIntoAgents` is untouched: it still decides whether a session receives the MCP server or the
attached tools.

**What this costs.** A fresh installation no longer writes itself into OpenCode/Kilo/Cline/Pi or any skills root; the
user presses the rows they want. The Installation card and the two new cards explain that, and *Remove agent
integration* still deletes everything at once — including the saved MCP server of agents this plugin created.

Tests: `tests/agent-mcp.test.ts` (the registry, one agent registered or removed without touching the others, a missing
agent refused, an unknown id refused); `tests/agent-skill.test.ts` (one-root install/remove, the per-root summary,
Pi's root and its override); `tests/settings-migration.test.ts` (a version-4 document keeps its values and loses the
removed keys).

### 0.28.25 — per-agent registration settings, and Pi

The integration switches were organised by *mechanism*, not by agent: one switch registered OpenCode and Kilo
together, and one skill switch wrote into every skills root at once. A user who wanted the entry in OpenCode but not in
Kilo, or the skill for Codex but not for Claude Code, had no way to say so.

**Registration is per agent.** `registerOpencodeMcp` keeps its key and now means OpenCode only; Kilo gets
`registerKiloMcp`, Cline keeps `registerClineMcp`, and Pi gets `registerPiMcp`. `index.server.ts` runs one
`syncConfigTarget` per agent, so turning a switch off unregisters that agent and leaves the others alone — before,
turning the shared switch off unregistered both OpenCode and Kilo.

**Skills are per root.** `server/agent-skill.ts` gives every `SkillRoot` an `id` and a `setting` (`installSkillShared`,
`installSkillOpencode`, `installSkillCline`, `installSkillKilo`, `installSkillKimi`, `installSkillQwen`,
`installSkillCodex`, `installSkillClaude`, `installSkillPi`). `installAgentSkill` stays the master switch. The loader,
the settings listener and the five-minute check all go through `enabledSkillRoots`/`disabledSkillRoots`: an enabled
root is verified and repaired, a disabled root is emptied of the plugin's copies only (the name/marker test that
removal already used, so another plugin's skill is never touched). Removal from one root does not disturb the others.

**Pi is served.** Pi reads user-level MCP servers from `<agent-dir>/mcp.json` and skills from `<agent-dir>/skills`,
where `<agent-dir>` is `~/.pi/agent` unless `PI_CODING_AGENT_DIR` overrides it — one directory deeper than the `~/.pi`
a guess would suggest, which is why the path is built from the agent directory instead of hard-coded. `server/pi-mcp.ts`
writes the standard flat `mcpServers` entry (`command`/`args`), preserves every other server and unrelated key, writes
atomically with the file mode preserved, refuses to rewrite a file it cannot parse, and prunes an entry by name or by
launch path (so a rename still leaves nothing behind). `agentConfigCoversProvider` recognises the `pi` provider, so the
hooks stand down the same way they do for OpenCode/Kilo/Cline.

Compatibility notes: the schema version stays 4 — every new key has a default, so a stored document still validates and
no migration is needed. One behaviour change worth stating: a user who turned the shared switch off to keep Kilo clean
now sees `registerKiloMcp` on, and has to turn it off once. An existing `installAgentSkill: false` keeps every skill
root off through the master switch.

Tests: `tests/pi-mcp.test.ts` (entry shape, other servers preserved, outdated detection, unregister by name, prune by
launch path, refusal when Pi is absent, unparseable file left untouched, `PI_CODING_AGENT_DIR` resolution);
`tests/agent-skill.test.ts` (Pi root and its override, one-root install/remove leaving the others alone);
`tests/settings-migration.test.ts` (the new defaults on an older document).

### 0.27.25 — native Obsidian Canvas

The plugin could read a vault and never draw in it. Obsidian's Canvas is the one visual surface the
knowledge base has, and it is a file format, not a plugin API: a `.canvas` file is a JSON document with
`nodes` and `edges` (JSON Canvas 1.0, `jsoncanvas.org/spec/1.0`). This release adds ten `canvas_*` tools and
a fifth skill.

**Why it is written here instead of installed.** The obvious shortcut is another MCP server
(`@lifeng688/obsidian-canvas-mcp`) or a JSON Canvas package. Both would make a plugin that is installed
with `bash` and run by an agent's own Node process depend on something outside the repository: a second
stdio server the user has to register, or a dependency that must be present in a bundle copied to
`$PASEO_HOME/plugins/obsidian-bridge/mcp-server.js`, which has no `node_modules` (the same failure mode
0.26.23–0.26.24 spent two releases on). The format is a small JSON schema, so the model, the validator, the
three layouts and the Markdown conversion are 700 lines of TypeScript in `server/canvas/`, reviewed with the
rest of the code. The tool surface follows what those projects settled on — read/create/add-node/
add-edge/update/remove/layout/import/export — because an agent that has used one of them should not have to
learn a second vocabulary.

**`server/canvas/model.ts`.** Types for the four node kinds and the edge, `validateCanvas` (ids unique,
numeric `x`/`y`/`width`/`height`, positive size, per-type required fields, sides/ends from the spec's
enumerations, both edge endpoints present), `parseCanvasText` (a JSON syntax error is reported, not thrown),
`serializeCanvas` (tab indentation and a trailing newline, so an edit is a one-line diff), path
normalisation (`…` → `….canvas`, `..`, dot segments, `__history`/`_archive` refused; since 0.29.27 a foreign
extension such as `.md` and an absolute path are refused instead of being extended or rewritten), atomic
`writeCanvasAt` (temp file + rename), `placeNode` (first free slot on a coarse grid), `layoutCanvas`
(`grid`/`roadmap`/`hub`) and the Markdown pair (`canvasFromMarkdown`, `canvasToMarkdown`).

Two decisions inside the model matter more than they look:

- **Unknown fields survive.** Every node and edge keeps the object it came from (`[key: string]: unknown`),
  and unknown top-level keys are carried in `extra`. Obsidian adds fields over time; an edit made here must
  not flatten a file another version wrote. The same permissiveness is why `buildNode` returns
  `{ node }` — an index signature defeats `"error" in value` narrowing, and the compiler said so.
- **`id`s and z-order are never regenerated.** Ids are 16 hex characters like Obsidian's, created only for
  new nodes and edges; the array order is z-order, so layout moves `x`/`y` and nothing else.

**`server/canvas/tools.ts`.** The catalogue and the dispatch, wired into `mcp-tools.ts` next to the plan
tools: `MCP_TOOLS` spreads `CANVAS_TOOLS` (41 tools then, 42 since `canvas_update_edge` in 0.30.27), and `dispatchTool`
answers any `canvas_*` name
before it opens the index — a canvas write has no reason to create a SQLite file. Both write gates are
reused, not re-implemented: `resolveInsideVault` (symlink escapes included, via the same helper as the
document tools) and `writeRefusal(settings, serializeCanvas(canvas).length)` for `readOnly` and
`maxWriteChars`.

Behaviour worth stating because an agent will hit it:

- adding a node without coordinates places it beside the existing ones (`placeNode` scans a 320×220 grid),
  so a board never gets two cards on one spot;
- `canvas_add_edge` refuses an identical `from`/`to`/`label` and returns the existing edge id — a retried
  call cannot double a line;
- `canvas_remove` cascades a node's edges and lists the ids it removed; an unknown node **or edge** id refuses the
  whole call before anything is written (edge ids were unchecked until 0.29.27);
- `canvas_read` windows its text summary with `offset`/`limit` and says which slice it showed, since a board
  with a thousand cards must not flood a context window.

**The skill.** `skills/obsidian-canvas/SKILL.md` is installed with `obsidian-bridge` by default
(`SKILL_CORE` in the installer, `SKILL_DEFINITIONS` in `agent-skill.ts`), so standalone installations get it
too; the planning skills stay opt-in. It covers the five-call workflow, the node kinds and their default
sizes, the three layouts, the Markdown round trip and the boundary. Since 0.29.27 it opens with *Do the task, not a
tour of the plugin*: the content comes from the user's prompt, the agent must not read this plugin's source, README,
`__doc.md` or settings to "understand" Canvas, and `canvas_list` is not an opening move when the user named a path.

**Not in this release.** `.canvas` files are not indexed: `obsidian_search` still returns notes only, and
the roadmap now names indexing them as the next step. The attached `obsidian_bridge_*` tools (for providers
without MCP) keep their nine read/write tools; canvas is an MCP surface.

Tests: `tests/canvas.test.ts` — the spec shape and its refusals, JSON error reporting, path normalisation
(`..`, dot directories, `_archive`), unknown-field preservation, roadmap/hub geometry, the Markdown round
trip, and through `dispatchTool`: create → add two nodes (automatic placement) → connect (duplicate refused)
→ read → update → remove (edge cascaded), listing and export, overwrite/outside-vault/readOnly refusals, and
a malformed file reported instead of rewritten. `tests/mcp-tools.test.ts` pins the ten new names in the
catalogue.
