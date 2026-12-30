---
name: obsidian-bridge
description: Read and write the user's Obsidian vault through the obsidian-bridge tools — `obsidian_search` finds notes by meaning or title, `obsidian_read` reads a whole note or one heading, `obsidian_outline`/`obsidian_list`/`obsidian_links` inspect them, `obsidian_edit`/`obsidian_write_document`/`obsidian_write_scratch`/`obsidian_append_inbox` write Obsidian Flavored Markdown (frontmatter, wikilinks, callouts, tags, embeds). Use when the user asks about their Obsidian notes, documents, plans or research, or asks you to create, append to or edit a note in the vault.
---

<!-- installed-by: obsidian-bridge -->

# Obsidian Bridge Skill

The vault is a **reference library**, not your memory: nothing here is read or written unless the user
explicitly asks about their Obsidian documents or asks for a document. Agent memory belongs to
`memory-flash`; project planning belongs to the `plan_*` tools in this plugin.

The bridge is a directory on disk plus a local index. Obsidian itself does not have to be running.

## Reading

1. **Find first, never guess a path.**
   `obsidian_search` takes `query` plus optional `folder`, `tags`, `scope` (`workspace` | `inbox` | `out` |
   `raw`), `limit`, `budget_chars`, `semantic`. Start without filters; add a filter only when the user
   named a folder or a tag. Hits come back with path, heading, directory role, backlinks and a snippet.
2. **Snippets are not the document.** For a short note call `obsidian_read` with `path`
   and quote from the returned body. Frontmatter, tags, headings and `truncated` come back as structured
   fields.
3. **Long documents: read a section.** Above roughly 20 KB read the outline first
   (`obsidian_outline`), then `obsidian_read` with the `heading` you need — a heading selects that
   subtree only. Reading a 100 KB report whole floods the context; a section does not. `truncated: true`
   means the file exceeded the 4 MiB read limit.
4. **Cite what you used**: the note path, and the heading when the answer came from one section.
5. Other read tools: `obsidian_list` (folder contents), `obsidian_links` (resolved links and backlinks,
   or the vault's unresolved links), `obsidian_directories` (the role map), `obsidian_status` (index
   counts and freshness), `obsidian_index` (rebuild after external changes).
6. When search looks wrong, `obsidian_diagnose` measures recall@k over cases you supply instead of
   guessing whether semantic search helps.
7. A hit may carry `callout` (the section answered from `> [!warning]`, `> [!tip]`, …), and
   `obsidian_outline` returns Dataview inline fields (`key:: value`) as `inlineFields` — read those
   as fields, not as prose.
8. The index also holds Obsidian Bases (`.base`). A hit with `kind: "base"` is a YAML file: read it
   with `obsidian_read` (read-only; never edit it). A hit with `kind: "canvas"` is a board: open it
   with `canvas_read`.

## Truncated results

A tool may answer with `[TRUNCATED]` and a `continuation` object. That object is the plugin's own
next call — copy it **unchanged** into `obsidian_continue`:

```
obsidian_continue {"continuation": <the object from the result>}
```

The continuation advances an offset or a character window, so it never repeats the same page.
Use it instead of opening `tool-output` files, `shell`, `read`, `glob` or `grep`: a few extra
tokens are cheaper than abandoning the answer or guessing a path. `obsidian_search`,
`obsidian_read`, `obsidian_list` and `plan_validate` return continuations; other tools do not
need one.

## Writing

Call `obsidian_directories` first if you do not know the role map. It also returns `vaultSettings`
from the vault's own `.obsidian/` settings: `linkFormat` (`wikilink` or `markdown`), `newLinkFormat`,
`newFileLocation`, `attachmentFolderPath` and `templatesFolder`. Write internal links in the format
`vaultSettings` reports. Roles decide where a write is allowed:

| Role | Meaning | Use |
| --- | --- | --- |
| `out` | authored documents | guides, reports, recommendations the user asked for |
| `raw` | scratch | intermediate notes, alternatives, thinking on paper |
| `inbox` | incoming material | only when the user asks to add something to their source notes |
| `workspace` | everything else | **read-only for the append tools**; edit it with `obsidian_edit` |

- **New section in a document** — `obsidian_write_document` (`out`), `obsidian_write_scratch` (`raw`),
  `obsidian_append_inbox` (`inbox`). Each call appends a `## <date> — <title>` section, creating the note
  with `title`/`kind`/`created`/`source` frontmatter when it does not exist. An identical body is reported
  as a duplicate instead of being written twice.
- **Change an existing note anywhere below the configured directory** — `obsidian_edit` with `path`, `old_text`,
  `new_text`. This is the only tool that writes outside the three roles, and it still stops at the configured
  directory: a path above it is refused with a final message, not a hint to try another route. `old_text` must occur **exactly once**: include enough
  surrounding text to make it unique, otherwise the tool refuses and tells you how many matches there are.
  A refusal is actionable: it lists `suggestions` — the closest text with line numbers (or the places an
  ambiguous fragment occurs) — so copy the exact wording from there instead of retyping from memory.
  When only wrapping or indentation differs, retry with `ignore_whitespace: true`; the exactly-once rule
  still applies. Everything outside the matched span is preserved byte for byte. An empty `new_text`
  deletes the fragment. It never creates a note.
- Nothing moves, renames or deletes a note, and `.obsidian/` is never addressable.
- `readOnly` (reported by `obsidian_directories`) switches every write off; `maxWriteChars` limits one
  body/fragment, and 4 MiB limits the whole note. Split large documents instead of pushing past a limit.
- After a write, say which note you touched. Search reflects the change once the plugin's indexer sees the
  file.

## Few-shot examples

**"What did we decide about the queue, and where is it written down?"**

1. `obsidian_search {"query": "queue decision", "budget_chars": 4000}`
2. Pick the hit whose path and heading answer the question. Long note? `obsidian_outline {"path": …}`
   first, then read one section.
3. `obsidian_read {"path": "Projects/orion/Plan.md", "heading": "Decision"}`
4. Answer and cite `Projects/orion/Plan.md § Decision`.

Do not `glob`, `grep`, guess a path, or read every hit: one search plus one read is the intended cost.

**"Append the timeout change to the risks section of the plan."**

1. `obsidian_outline {"path": "Projects/orion/Plan.md"}` to find the heading, then
   `obsidian_read {"path": …, "heading": "Risks"}` to get the current text.
2. `obsidian_edit {"path": …, "old_text": "<two or three exact lines>", "new_text": "<the new text>"}`.
3. If it refuses `not found`: the result's `suggestions` name the closest line — copy that wording.
   If only line wrapping differs: retry with `"ignore_whitespace": true`. If it reports several
   matches: add one neighbouring line from the suggestions to make the fragment unique.
   Never retype the fragment from memory and never rewrite the whole note.

**"Write the recommendation we just produced into Obsidian."**

1. `obsidian_directories {}` → the role map and whether writes are enabled.
2. `obsidian_write_document {"name": "guides/timeouts", "title": "Timeout policy", "body": …}` → the
   note lands in `out` and gains a dated section; no `create` flag is needed for a new document.
3. Report the note path. Search sees it after the indexer picks up the file.

**When Obsidian is closed** every read and write above still works — the index is on disk. Only the
Obsidian fuzzy signal, authoritative backlinks, live events and "Open in Obsidian" need the app.

## Obsidian Flavored Markdown

Standard Markdown (headings, bold, lists, quotes, tables, code blocks) is assumed; these are the
Obsidian-specific parts that matter when writing:

```markdown
---
title: Note title
tags: [project, active]
aliases: [Short name]
cssclasses: [custom-class]
---

[[Note]]                  wikilink — notes inside the vault
[[Note|Display text]]     with display text
[[Note#Heading]]          to a heading
[[Note#^block-id]]        to a block
[[#Heading]]              within this note
![[Note]]                 embed a whole note
![[Note#Heading]]         embed a section
![[image.png|300]]        embed with width;  |640x480 for width and height
![[document.pdf#page=3]]  embed a PDF page
> [!warning] Custom title
> Callout body.
> [!faq]- Collapsed by default
==highlight==  ==🔴colored highlight==  %%hidden comment%%  #tag  #nested/tag
$e^{i\pi}+1=0$            inline math;  $$ … $$ for a block
Text with a footnote[^1].

[^1]: Footnote content.
```

- Use `[[wikilinks]]` for notes inside the vault (renames are tracked by Obsidian) and `[text](url)`
  for external addresses only. When `vaultSettings.linkFormat` from `obsidian_directories` is
  `markdown`, write `[Note Name](Note%20Name.md)` instead; `newLinkFormat` says whether a link is the
  shortest unique name, a relative path or a vault-root path.
- A link resolves by file name, not by the `aliases` property: `[[Alias]]` stays unresolved. Write
  `[[Note|Alias]]` to show an alias.
- In tables escape the alias pipe: `[[Note\|Alias]]`. Leave a blank line above a table that follows
  a paragraph, or it renders as plain text.
- A block id is `^block-id` at the end of a paragraph, or on its own line after a list or a quote.
- Callout types: `note`, `abstract` (`summary`, `tldr`), `info`, `todo`, `tip` (`hint`, `important`),
  `success` (`check`, `done`), `question` (`help`, `faq`), `warning` (`caution`, `attention`),
  `failure` (`fail`, `missing`), `danger` (`error`), `bug`, `example`, `quote` (`cite`). Append `+`
  or `-` to the type to make the callout expanded or collapsed by default.
- Colored highlights start with 🔴, 🟠, 🟡, 🟢, 🔵 or 🟣 right after `==` (Obsidian 1.14.1 and later).
- `#1984` is not a tag (needs one non-digit); a space ends a tag. Tags contain letters, numbers,
  `_`, `-` and `/`; in frontmatter they go under `tags` as a YAML list.
- In YAML frontmatter quote a wikilink: `related: "[[Other Note]]"`; an unquoted `[[Other Note]]`
  is read as a nested list, not a link.
- Keep the plugin's own shape when appending to a generated document: its `# Title` and
  `## <date> — <section>` headings are part of the contract.

## Boundaries

- Paths are resolved inside the configured directory. `..`, absolute paths, `.obsidian/` and symlinks
  leading outside are refused — do not try to work around a refusal; report it.
- Only the configured document extensions are readable (`.md` by default, listed by `obsidian_directories`).
  Dot files (`.env`, `.git/config`) and extensionless files never are, so a project checkout is not a
  source of secrets or configuration for you.
- A refused write (read-only, wrong role, ambiguous fragment, missing note) is information: relay the
  message and ask how to proceed.
- Write in the language of the user's request unless they ask otherwise.

## Registering this MCP in your own agent

When the `obsidian_*` tools are missing because this server is not registered in the client you are running, register
it instead of answering from memory. Under Paseo the plugin normally does this for you; the rules below are for a
standalone installation.

1. A standalone installation links a dedicated command into `~/.local/bin` for four agents: OpenCode, Kilo, Cline and
   Pi. Use it rather than editing their config by hand:

   ```bash
   obsidian-bridge-register-mcp status                 # inspect all four
   obsidian-bridge-register-mcp register all           # default target
   obsidian-bridge-register-mcp register cline         # one agent
   obsidian-bridge-register-mcp unregister opencode    # remove only this server
   ```

   It writes the entry named `obsidian-bridge` next to whatever is already in `$XDG_CONFIG_HOME/opencode/opencode.json`,
   `$XDG_CONFIG_HOME/kilo/kilo.jsonc`, `~/.cline/data/settings/cline_mcp_settings.json` or
   `$PI_CODING_AGENT_DIR/mcp.json` (default `~/.pi/agent/mcp.json`). It refuses a missing runtime directory and never
   rewrites a config file it cannot parse; reload or restart the agent afterwards.

2. For any other client, add the same stdio server yourself. Find the installation first: the default is
   `~/.agents/obsidian-bridge-mcp/dist/mcp-server.js`, `OBSIDIAN_BRIDGE_HOME` overrides it, and the file must exist.
   Use an absolute Node path from `command -v node` and the absolute entry path:

   ```json
   { "mcpServers": { "obsidian-bridge": { "command": "/path/to/node", "args": ["/path/to/install/dist/mcp-server.js"] } } }
   ```

   Known config locations: Claude Code `~/.claude.json` or a project `.mcp.json` (`mcpServers`); Codex
   `~/.codex/config.toml` (`[mcp_servers.obsidian-bridge]` with `command` and `args`); Kimi Code
   `~/.kimi-code/mcp.json` (`mcpServers`). For a client whose config format you do not know, show this block to the
   user instead of guessing. Preserve every other server and every other key, write atomically, and do not rewrite a
   file containing comments unless you can keep them. No `env` block is needed: the server finds its own
   `settings.json` next to the bundle, where `vaultPath` is configured.

3. Restart or reload the client and verify that `tools/list` contains `obsidian_directories`. If the tools answer that
   the directory is not configured, the connection works but `vaultPath` is still empty — set it in the installation's
   `settings.json` or rerun the installer with `--vault <path>`. Remove only the `obsidian-bridge` entry when asked to
   unregister; leave other MCP servers untouched.

## References

- The official Obsidian agent skills — `obsidian-markdown`, `obsidian-bases`, `json-canvas`,
  `obsidian-cli`, `obsidian-headless`, `defuddle`, `knap`: <https://github.com/obsidianmd/obsidian-skills>.
  Load `obsidian-bases` before you change a `.base` file, and `json-canvas` for the board format; this
  skill is the bridge workflow and only the Markdown vocabulary an agent needs for the notes the
  bridge reads and writes. It restates those rules and does not copy the upstream skills.
- Obsidian Flavored Markdown: <https://help.obsidian.md/obsidian-flavored-markdown>
- Properties: <https://help.obsidian.md/properties>
- Callouts: <https://help.obsidian.md/callouts>
- Embeds: <https://help.obsidian.md/embeds>
