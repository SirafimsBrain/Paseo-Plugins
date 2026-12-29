import * as fs from "node:fs";
import * as path from "node:path";
import { exists, fileSize, pathSize } from "../util";
import { parseJsonLoose, resolveBinaries, runCli } from "../exec";
import { binaryOverrideFor } from "../binary-overrides";
import type {
  ProviderAdapter,
  ProviderDeleteResult,
  ProviderExportResult,
  ProviderListResult,
  ProviderSession,
  SqliteStore,
} from "./types";

/**
 * How an agent CLI dumps a session. `file` is for CLIs that write the export
 * themselves (`cline history export --output`), `stdout` for the ones that
 * print it (`opencode session export`).
 *
 * `fallbackArgs` covers a command rename between CLI majors without probing
 * the version first: when the primary argv fails, the older argv is tried.
 */
export type CliExportConfig =
  | { kind: "file"; extension: string; args: (id: string, outPath: string) => string[] }
  | {
      kind: "stdout";
      extension: string;
      args: (id: string) => string[];
      fallbackArgs?: (id: string) => string[];
    };

export interface CliProviderConfig {
  id: string;
  label: string;
  /** Executable name, e.g. "cline" or "opencode". */
  binary: string;
  /**
   * Regex the `<binary> --version` output must match for the candidate to be
   * accepted as this agent's CLI. Without it the first binary found on the
   * search path is used. Set it when the program name can collide with an
   * unrelated application (opencode-rune installs a GUI named `opencode`).
   */
  versionPattern?: RegExp;
  /** Directory or database that holds the sessions, for status reporting. */
  storePath: () => string;
  /** Total on-disk size of the store; defaults to the size of `storePath()`. */
  storeBytes?: () => number | null;
  /** Skip CLI discovery entirely and read the store directly. */
  fallbackList?: () => Promise<ProviderListResult>;
  /**
   * Working directories to run the list command in. Some CLIs (OpenCode 2.6+)
   * scope `session list` to the current project directory, so the plugin runs
   * the command once per project directory and merges the results. `null` means
   * "run once without a cwd override" (the daemon's own directory).
   */
  contexts?: () => Promise<Array<string | null>>;
  listArgs: (limit: number) => string[];
  /**
   * Older argv to retry when `listArgs` fails, for flags added in a later CLI
   * version (Kilo `--all`).
   */
  listArgsFallback?: (limit: number) => string[];
  /** Maps one CLI row to a session; return null to skip unknown rows. */
  parseRow: (row: Record<string, unknown>) => ProviderSession | null;
  deleteArgs: (id: string) => string[];
  /** Optional post-processing, e.g. computing the on-disk size of a session. */
  enrich?: (session: ProviderSession) => Promise<ProviderSession> | ProviderSession;
  /** Post-processes the whole merged listing (e.g. a DB lookup for running state). */
  enrichList?: (sessions: ProviderSession[]) => Promise<ProviderSession[]>;
  /** Optional transcript dump used by the "export before delete" flow. */
  export?: CliExportConfig;
  /** SQLite databases of the store, for the compaction button. */
  sqliteStores?: () => SqliteStore[];
  listLimit?: number;
  timeoutMs?: number;
}

/**
 * Sessions of agents that ship their own session commands (cline, opencode,
 * kilo). Listing and deleting through the vendor CLI keeps the plugin
 * independent of private database schemas, and lets the agent clean up its
 * own indexes, snapshots, and message rows.
 */
export function createCliProvider(config: CliProviderConfig): ProviderAdapter {
  const limit = config.listLimit ?? 500;
  const timeoutMs = config.timeoutMs ?? 45_000;
  const storeBytes = config.storeBytes ?? (() => pathSize(config.storePath()));
  // Cache keyed by PATH and the explicit override: the probe spawns processes,
  // but a changed search path (a new install, an isolated test PATH) or a new
  // settings value must resolve again.
  let cachedBinary: { key: string; binary: string | null } | null = null;

  /**
   * Picks the first candidate binary that passes the optional `--version`
   * probe. An explicit path from the `binaryPaths` setting wins when it exists
   * and passes the probe; otherwise the search path decides. A failed run clears
   * the cache so the next call resolves again (for example after an upgrade
   * replaced the binary).
   */
  async function resolveCli(): Promise<string | null> {
    const override = binaryOverrideFor(config.id);
    const cacheKey = `${process.env.PATH ?? ""}|${override ?? ""}`;
    if (cachedBinary && cachedBinary.key === cacheKey) return cachedBinary.binary;
    const candidates: string[] = [];
    if (override) candidates.push(override);
    candidates.push(...resolveBinaries(config.binary));
    let chosen: string | null = null;
    for (const candidate of candidates) {
      if (!exists(candidate)) continue;
      if (config.versionPattern) {
        const probe = await runCli(candidate, ["--version"], { timeoutMs: 8_000 });
        const text = `${probe.stdout}\n${probe.stderr}`;
        if (!config.versionPattern.test(text)) continue;
      }
      chosen = candidate;
      break;
    }
    cachedBinary = { key: cacheKey, binary: chosen };
    return chosen;
  }

  async function list(): Promise<ProviderListResult> {
    const binary = await resolveCli();
    if (!binary) {
      if (config.fallbackList) {
        const fallback = await config.fallbackList();
        // The disk fallback knows the store size even though deletion is off.
        return { ...fallback, storeBytes: fallback.storeBytes ?? storeBytes() };
      }
      return {
        sessions: [],
        detected: false,
        detail: `${config.storePath()} (CLI "${config.binary}" not found)`,
        deletable: false,
        storeBytes: storeBytes(),
        error: null,
      };
    }

    let contexts: Array<string | null> = [null];
    if (config.contexts) {
      try {
        const resolved = await config.contexts();
        if (resolved.length > 0) contexts = resolved;
      } catch {
        contexts = [null];
      }
    }

    const sessions: ProviderSession[] = [];
    const seen = new Set<string>();
    const errors: string[] = [];
    let commandFailed = false;

    for (const cwd of contexts) {
      let result = await runCli(binary, config.listArgs(limit), {
        timeoutMs,
        cwd: cwd ?? undefined,
      });
      if (!result.ok && config.listArgsFallback) {
        const retry = await runCli(binary, config.listArgsFallback(limit), {
          timeoutMs,
          cwd: cwd ?? undefined,
        });
        if (retry.ok) result = retry;
      }
      if (!result.ok) {
        commandFailed = true;
        errors.push(`${config.binary} failed: ${result.error ?? "unknown error"}`);
        continue;
      }

      const parsed = parseJsonLoose(result.stdout);
      if (!Array.isArray(parsed)) {
        errors.push(`${config.binary} returned unexpected output`);
        continue;
      }

      for (const entry of parsed) {
        if (typeof entry !== "object" || entry === null) continue;
        const session = config.parseRow(entry as Record<string, unknown>);
        if (!session) continue;
        // The same session can appear under more than one project directory.
        if (seen.has(session.id)) continue;
        seen.add(session.id);
        sessions.push(config.enrich ? await config.enrich(session) : session);
      }
    }

    if (sessions.length === 0 && errors.length === contexts.length) {
      // Output that is not JSON at all: the CLI answered, so deletion stays
      // available and only the listing is reported as broken.
      if (!commandFailed) {
        return {
          sessions: [],
          detected: true,
          detail: binary,
          deletable: true,
          storeBytes: storeBytes(),
          error: errors[0] ?? `${config.binary} returned unexpected output`,
        };
      }
      // Every context failed to run: the binary is the likely cause, so
      // re-resolve it on the next call instead of serving a broken path forever.
      cachedBinary = null;
      if (config.fallbackList) {
        const fallback = await config.fallbackList();
        return { ...fallback, storeBytes: fallback.storeBytes ?? storeBytes() };
      }
      return {
        sessions: [],
        detected: true,
        detail: binary,
        deletable: false,
        storeBytes: storeBytes(),
        error: errors[0] ?? `${config.binary} failed: unknown error`,
      };
    }

    const finalSessions = config.enrichList ? await config.enrichList(sessions) : sessions;
    return {
      sessions: finalSessions,
      detected: true,
      detail: binary,
      deletable: true,
      storeBytes: storeBytes(),
      error: errors.length > 0 ? errors[0] ?? null : null,
    };
  }

  async function deleteMany(ids: string[]): Promise<ProviderDeleteResult> {
    const binary = await resolveCli();
    if (!binary) {
      return {
        deleted: [],
        failures: ids.map((id) => ({
          id,
          error: `CLI "${config.binary}" not found; refusing to edit the store directly`,
        })),
      };
    }

    const deleted: string[] = [];
    const failures: { id: string; error: string }[] = [];
    for (const id of ids) {
      const result = await runCli(binary, config.deleteArgs(id), { timeoutMs });
      if (result.ok) {
        deleted.push(id);
      } else {
        failures.push({ id, error: result.error ?? "delete failed" });
      }
    }
    return { deleted, failures };
  }

  async function exportSession(input: {
    id: string;
    outPath: string;
  }): Promise<ProviderExportResult> {
    const exportConfig = config.export;
    if (!exportConfig) return { ok: false, error: `${config.binary} cannot export sessions` };

    const binary = await resolveCli();
    if (!binary) {
      return { ok: false, error: `CLI "${config.binary}" not found; cannot export` };
    }

    if (exportConfig.kind === "file") {
      const result = await runCli(binary, exportConfig.args(input.id, input.outPath), { timeoutMs });
      if (!result.ok) return { ok: false, error: result.error ?? "export failed" };
      const bytes = fileSize(input.outPath);
      if (bytes === null) {
        return { ok: false, error: `${config.binary} did not write the export file` };
      }
      return { ok: true, bytes };
    }

    let result = await runCli(binary, exportConfig.args(input.id), { timeoutMs });
    if (!result.ok && exportConfig.fallbackArgs) {
      result = await runCli(binary, exportConfig.fallbackArgs(input.id), { timeoutMs });
    }
    if (!result.ok) return { ok: false, error: result.error ?? "export failed" };
    if (result.stdout.trim().length === 0) {
      return { ok: false, error: `${config.binary} returned an empty export` };
    }
    try {
      fs.mkdirSync(path.dirname(input.outPath), { recursive: true });
      fs.writeFileSync(input.outPath, result.stdout, "utf-8");
    } catch (error) {
      return { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    return { ok: true, bytes: fileSize(input.outPath) ?? 0 };
  }

  const adapter: ProviderAdapter = { id: config.id, label: config.label, list, delete: deleteMany };
  if (config.sqliteStores) adapter.sqliteStores = config.sqliteStores;
  if (config.export) {
    adapter.exportSession = exportSession;
    adapter.exportExtension = config.export.extension;
  }
  return adapter;
}
