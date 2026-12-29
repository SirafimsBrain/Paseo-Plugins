import { createRequire } from "node:module";
import { resolveBinary, runCli } from "./exec";
import { isFile } from "./util";

/**
 * Read-only SQLite queries used by adapters that need one small piece of
 * metadata the vendor CLI does not print.
 *
 * OpenCode v2 scopes `session list` to the current project directory, so the
 * adapter has to know every project directory first. Reading the directory
 * list from the store is read-only and never edits a row — the same policy the
 * compaction path follows. The transcript itself is still listed and deleted
 * through the vendor CLI.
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

function firstStringColumn(rows: unknown[]): string[] {
  const values: string[] = [];
  for (const row of rows) {
    if (typeof row !== "object" || row === null) continue;
    for (const value of Object.values(row as Record<string, unknown>)) {
      if (typeof value === "string") {
        values.push(value);
        break;
      }
    }
  }
  return values;
}

function queryWithNodeSqlite(file: string, queries: string[]): string[] | null {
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
        return firstStringColumn(database.prepare(query).all());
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

async function queryWithSqliteCli(file: string, queries: string[]): Promise<string[] | null> {
  const binary = resolveBinary("sqlite3");
  if (!binary) return null;
  for (const query of queries) {
    const result = await runCli(binary, ["-readonly", file, query], { timeoutMs: 15_000 });
    if (!result.ok) continue;
    return result.stdout
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
  }
  return null;
}

/**
 * Runs the first query that the database schema accepts and returns the string
 * values of its first column. Returns null when the file is missing or no query
 * could run (unknown schema, no SQLite support on the host).
 */
export async function queryStringColumn(file: string, queries: string[]): Promise<string[] | null> {
  if (!isFile(file) || queries.length === 0) return null;
  const native = queryWithNodeSqlite(file, queries);
  if (native !== null) return native;
  return await queryWithSqliteCli(file, queries);
}
