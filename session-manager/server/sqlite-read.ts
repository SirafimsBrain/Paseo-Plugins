import { createRequire } from "node:module";
import { parseJsonLoose, resolveBinary, runCli } from "./exec";
import { isFile } from "./util";

/**
 * Read-only SQLite queries used by adapters that need one small piece of
 * metadata the vendor CLI does not print.
 *
 * OpenCode v2 scopes `session list` to the current project directory, so the
 * adapter has to know every project directory first and reads the live
 * `time_busy`/`time_idle` columns for the "running" flag. Reading the store is
 * read-only and never edits a row — the same policy the compaction path
 * follows. The transcript itself is still listed and deleted through the
 * vendor CLI.
 *
 * `node:sqlite` is the primary path (Node 22.5+, already used by compaction);
 * the `sqlite3` CLI is the fallback when the host Node lacks it.
 */

interface NodeSqlite {
  DatabaseSync: new (
    file: string,
    options?: { readOnly?: boolean },
  ) => {
    prepare(sql: string): { all(): unknown[] };
    close(): void;
  };
}

function loadNodeSqlite(): NodeSqlite | null {
  try {
    return createRequire(process.execPath)("node:sqlite") as NodeSqlite;
  } catch {
    return null;
  }
}

function toRows(values: unknown[]): Record<string, unknown>[] {
  const rows: Record<string, unknown>[] = [];
  for (const value of values) {
    if (typeof value !== "object" || value === null) continue;
    rows.push(value as Record<string, unknown>);
  }
  return rows;
}

function queryWithNodeSqlite(file: string, queries: string[]): Record<string, unknown>[] | null {
  const sqlite = loadNodeSqlite();
  if (!sqlite) return null;
  let database: { prepare(sql: string): { all(): unknown[] }; close(): void } | null = null;
  try {
    database = new sqlite.DatabaseSync(file, { readOnly: true });
  } catch {
    try {
      database = new sqlite.DatabaseSync(file);
    } catch {
      return null;
    }
  }
  try {
    for (const query of queries) {
      try {
        return toRows(database.prepare(query).all());
      } catch {
        // Query does not match this schema version: try the next one.
      }
    }
    return null;
  } finally {
    try {
      database.close();
    } catch {
      // ignore
    }
  }
}

async function queryWithSqliteCli(
  file: string,
  queries: string[],
): Promise<Record<string, unknown>[] | null> {
  const binary = resolveBinary("sqlite3");
  if (!binary) return null;
  for (const query of queries) {
    const result = await runCli(binary, ["-readonly", "-json", file, query], {
      timeoutMs: 15_000,
    });
    if (!result.ok) continue;
    const parsed = parseJsonLoose(result.stdout);
    return Array.isArray(parsed) ? toRows(parsed) : [];
  }
  return null;
}

/**
 * Runs the first query that the database schema accepts and returns its rows.
 * Returns null when the file is missing or no query could run (unknown schema,
 * no SQLite support on the host).
 */
export async function queryRows(
  file: string,
  queries: string[],
): Promise<Record<string, unknown>[] | null> {
  if (!isFile(file) || queries.length === 0) return null;
  const native = queryWithNodeSqlite(file, queries);
  if (native !== null) return native;
  return await queryWithSqliteCli(file, queries);
}

/**
 * Runs the first query the schema accepts and returns the string values of its
 * first column.
 */
export async function queryStringColumn(file: string, queries: string[]): Promise<string[] | null> {
  const rows = await queryRows(file, queries);
  if (rows === null) return null;
  const values: string[] = [];
  for (const row of rows) {
    for (const value of Object.values(row)) {
      if (typeof value === "string") {
        values.push(value);
        break;
      }
    }
  }
  return values;
}
