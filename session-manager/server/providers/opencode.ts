import * as path from "node:path";
import { asString, firstLine, homeDir, isDirectory, sqliteSize, toIso } from "../util";
import { queryRows, queryStringColumn } from "../sqlite-read";
import { createCliProvider } from "./cli";
import type { ProviderSession } from "./types";

/**
 * OpenCode 1.18+ stores sessions in `opencode.db` (project data directory).
 * The plugin deliberately uses `opencode session list/delete/export` instead
 * of touching that database for session data, so schema changes cannot corrupt
 * agent state.
 *
 * OpenCode 2.6 changed two assumptions this adapter used to make:
 *
 * 1. `session list` is scoped to the current project directory ("List
 *    top-level sessions in the current project") and no longer lists every
 *    session of the store. The adapter reads the distinct project directories
 *    from `opencode.db` (read-only: the `session_v2` table, or the legacy
 *    `session` table) and runs the list command once per directory, merging
 *    the rows by id.
 * 2. The export command moved to `session export`; the old top-level `export`
 *    stays as a fallback for older CLIs.
 *
 * Another hazard is binary shadowing: a desktop program named `opencode`
 * (opencode-rune) can be installed in `/usr/bin` ahead of the real CLI in a
 * Node version manager. `versionPattern` makes the CLI factory reject a binary
 * whose `--version` is not `opencode vX.Y...`.
 *
 * Per-session byte sizes are not available: the transcript lives in SQLite
 * tables, so rows report `sizeBytes: null` and the panel shows the whole store
 * size instead (`storeBytes`).
 */
export function opencodeDataDir(): string {
  const xdg = process.env.XDG_DATA_HOME;
  const base =
    xdg && xdg.trim().length > 0 ? xdg : path.join(homeDir(), ".local", "share");
  return path.join(base, "opencode");
}

export function opencodeDatabasePath(): string {
  return path.join(opencodeDataDir(), "opencode.db");
}

/**
 * Matches `opencode v2.6.7` and older `opencode 1.18.x` output, and rejects
 * unrelated programs that share the name (for example `opencode-rune 2.7.0`).
 */
const OPENCODE_VERSION_PATTERN = /^opencode\s+v?\d+\.\d+/im;

/** Project directories whose sessions `session list` can return. */
export async function opencodeProjectDirectories(): Promise<string[]> {
  const values = await queryStringColumn(opencodeDatabasePath(), [
    "select distinct directory from session_v2 where directory is not null",
    "select distinct directory from session where directory is not null",
  ]);
  if (!values) return [];
  const unique = new Set<string>();
  for (const value of values) {
    const directory = value.trim();
    if (directory.length === 0) continue;
    // `session list` runs inside the directory, so only existing ones work.
    if (isDirectory(directory)) unique.add(directory);
  }
  return [...unique];
}

function parseRow(row: Record<string, unknown>): ProviderSession | null {
  const id = asString(row["id"]);
  if (!id) return null;
  const title = asString(row["title"]);
  return {
    id,
    title: title && !/^new session/i.test(title) ? title : firstLine(title, 90),
    cwd: asString(row["directory"]),
    createdAt: toIso(row["created"]),
    updatedAt: toIso(row["updated"] ?? row["created"]),
    sizeBytes: null,
    running: false,
  };
}

async function listContexts(): Promise<Array<string | null>> {
  const directories = await opencodeProjectDirectories();
  // Without a readable directory list, fall back to the old single call so an
  // unknown schema never hides the store completely.
  return directories.length > 0 ? directories : [null];
}

/**
 * Session ids OpenCode currently runs, from the live `session_v2` columns.
 *
 * `time_busy` is written when a session becomes busy and `time_idle` when it
 * becomes idle again; a row is running while `time_busy` is newer than
 * `time_idle` (or no idle time was written yet). The vendor CLI prints neither
 * column, so a read-only query fills the `running` flag after listing.
 */
export async function opencodeRunningSessionIds(): Promise<Set<string>> {
  const rows = await queryRows(opencodeDatabasePath(), [
    "select id, time_busy, time_idle from session_v2 where time_busy is not null",
  ]);
  const running = new Set<string>();
  if (!rows) return running;
  for (const row of rows) {
    const id = asString(row["id"]);
    if (!id) continue;
    const busy = Number(row["time_busy"]);
    if (!Number.isFinite(busy)) continue;
    const idle =
      row["time_idle"] === null || row["time_idle"] === undefined
        ? null
        : Number(row["time_idle"]);
    if (idle === null || !Number.isFinite(idle) || busy > idle) running.add(id);
  }
  return running;
}

async function enrichRunning(sessions: ProviderSession[]): Promise<ProviderSession[]> {
  const running = await opencodeRunningSessionIds();
  if (running.size === 0) return sessions;
  return sessions.map((session) =>
    running.has(session.id) ? { ...session, running: true } : session,
  );
}

export const opencodeProvider = createCliProvider({
  id: "opencode",
  label: "OpenCode",
  binary: "opencode",
  versionPattern: OPENCODE_VERSION_PATTERN,
  storePath: opencodeDatabasePath,
  storeBytes: () => sqliteSize(opencodeDatabasePath()),
  contexts: listContexts,
  listArgs: (limit) => ["session", "list", "--format", "json", "--max-count", String(limit)],
  parseRow,
  enrichList: enrichRunning,
  deleteArgs: (id) => ["session", "delete", id],
  export: {
    kind: "stdout",
    extension: "json",
    args: (id) => ["session", "export", id],
    fallbackArgs: (id) => ["export", id],
  },
  // The transcript lives in this one database, so `VACUUM` is what returns the
  // space a deleted session left behind as free pages and WAL frames.
  sqliteStores: () => [{ path: opencodeDatabasePath(), label: "opencode.db" }],
});
