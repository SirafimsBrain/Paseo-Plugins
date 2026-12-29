import * as fs from "node:fs";
import { createRequire } from "node:module";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { setBinaryOverrides } from "../server/binary-overrides";
import { providers } from "../server/providers/registry";
import { opencodeProvider } from "../server/providers/opencode";
import { PROVIDER_CATALOG } from "../shared/providers";

/**
 * OpenCode 2.6 adapter behaviour:
 *
 * - `session list` is scoped to the current project directory, so the adapter
 *   reads the project directories from opencode.db and lists each of them;
 * - a binary whose `--version` is not `opencode vX.Y` (opencode-rune) is
 *   skipped in favour of the real CLI further down the search path;
 * - `session export` is tried before the older top-level `export`.
 *
 * The CLI is a shell stub that answers from its working directory; the store is
 * a real SQLite file built with node:sqlite.
 */

interface SqliteModule {
  DatabaseSync: new (file: string) => {
    exec(sql: string): void;
    close(): void;
  };
}

const sqlite = (() => {
  try {
    return createRequire(process.execPath)("node:sqlite") as SqliteModule;
  } catch {
    return null;
  }
})();

let root: string;
let dirA: string;
let dirB: string;
let originalPath: string | undefined;
let originalXdg: string | undefined;
let binDirs: string[];

function writeExecutable(dir: string, name: string, body: string): string {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  fs.writeFileSync(file, `#!/bin/sh\n${body}\n`, "utf-8");
  fs.chmodSync(file, 0o755);
  return file;
}

function createDatabase(dataHome: string, directories: string[]): void {
  const dbDir = path.join(dataHome, "opencode");
  fs.mkdirSync(dbDir, { recursive: true });
  const db = new sqlite!.DatabaseSync(path.join(dbDir, "opencode.db"));
  try {
    db.exec(
      "create table session_v2 (id text primary key, title text, directory text, created integer, updated integer)",
    );
    const ids = ["a-1", "b-1", "c-1"];
    directories.forEach((directory, index) => {
      db.exec(
        `insert into session_v2 values ('${ids[index] ?? `s-${index}`}', 'title', '${directory}', 1794660515189, 1794660520293)`,
      );
    });
    db.exec("alter table session_v2 add column time_busy integer");
    db.exec("alter table session_v2 add column time_idle integer");
    db.exec(
      `update session_v2 set time_busy = 200, time_idle = 100 where directory = '${directories[0]}'`,
    );
  } finally {
    db.close();
  }
}

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "session-manager-opencode-"));
  dirA = path.join(root, "project-a");
  dirB = path.join(root, "project-b");
  fs.mkdirSync(dirA, { recursive: true });
  fs.mkdirSync(dirB, { recursive: true });
  binDirs = [];
  originalPath = process.env.PATH;
  originalXdg = process.env.XDG_DATA_HOME;
  process.env.XDG_DATA_HOME = path.join(root, "share");
});

afterEach(() => {
  setBinaryOverrides({});
  process.env.PATH = originalPath;
  if (originalXdg === undefined) delete process.env.XDG_DATA_HOME;
  else process.env.XDG_DATA_HOME = originalXdg;
  fs.rmSync(root, { recursive: true, force: true });
});

function usePath(...dirs: string[]): void {
  binDirs = dirs;
  process.env.PATH = dirs.join(path.delimiter);
}

function realCliScript(a: string, b: string): string {
  const rowA = JSON.stringify({
    id: "a-1",
    title: "Alpha",
    directory: a,
    created: 1,
    updated: 2,
  });
  const rowB = JSON.stringify({
    id: "b-1",
    title: "Beta",
    directory: b,
    created: 1,
    updated: 3,
  });
  return [
    'if [ "$1" = "--version" ]; then echo "opencode v2.6.7"; exit 0; fi',
    'if [ "$1" = "session" ] && [ "$2" = "list" ]; then',
    `  if [ "$(pwd)" = "${a}" ]; then`,
    `    printf '%s\\n' '[${rowA}]'; exit 0;`,
    "  fi",
    `  if [ "$(pwd)" = "${b}" ]; then`,
    `    printf '%s\\n' '[${rowB}]'; exit 0;`,
    "  fi",
    '  echo "[]"; exit 0;',
    "fi",
    'if [ "$1" = "session" ] && [ "$2" = "export" ]; then echo "new-export"; exit 0; fi',
    'if [ "$1" = "export" ]; then echo "legacy-export"; exit 0; fi',
    "exit 1",
  ].join("\n");
}

const REAL_CLI_EXPORT_LEGACY = [
  'if [ "$1" = "--version" ]; then echo "opencode v1.18.4"; exit 0; fi',
  'if [ "$1" = "session" ] && [ "$2" = "list" ]; then echo "[]"; exit 0; fi',
  'if [ "$1" = "session" ] && [ "$2" = "export" ]; then echo "no such command" >&2; exit 1; fi',
  'if [ "$1" = "export" ]; then echo "legacy-export"; exit 0; fi',
  "exit 1",
].join("\n");

describe.skipIf(!sqlite)("opencode adapter", () => {
  it("lists sessions of every project directory and skips a shadowing binary", async () => {
    createDatabase(process.env.XDG_DATA_HOME!, [dirA, dirB]);

    // A program named `opencode` ahead on PATH that is not the CLI.
    const shadowDir = path.join(root, "shadow-bin");
    writeExecutable(
      shadowDir,
      "opencode",
      'if [ "$1" = "--version" ]; then echo "opencode-rune 2.7.0 (stable)"; exit 0; fi\necho "not json"',
    );

    const realDir = path.join(root, "real-bin");
    const realCli = writeExecutable(realDir, "opencode", realCliScript(dirA, dirB));
    usePath(shadowDir, realDir);

    const result = await opencodeProvider.list();

    expect(result.error).toBeNull();
    expect(result.deletable).toBe(true);
    expect(result.detail).toBe(realCli);
    expect(result.sessions.map((session) => session.id).sort()).toEqual(["a-1", "b-1"]);
    // `time_busy` 200 > `time_idle` 100 on project A's session: running.
    expect(result.sessions.find((session) => session.id === "a-1")?.running).toBe(true);
    expect(result.sessions.find((session) => session.id === "b-1")?.running).toBe(false);
  });

  it("uses the explicit executable path from settings", async () => {
    createDatabase(process.env.XDG_DATA_HOME!, [dirA]);
    const autoDir = path.join(root, "auto-bin");
    writeExecutable(autoDir, "opencode", 'echo "should not be used" >&2\nexit 1');
    const overrideDir = path.join(root, "override-bin");
    const overrideCli = writeExecutable(
      overrideDir,
      "opencode",
      realCliScript(dirA, dirB),
    );
    usePath(autoDir);
    setBinaryOverrides({ opencode: overrideCli });

    const result = await opencodeProvider.list();
    expect(result.error).toBeNull();
    expect(result.detail).toBe(overrideCli);
    expect(result.sessions.map((session) => session.id)).toEqual(["a-1"]);
  });

  it("exports through `session export`", async () => {
    const newDir = path.join(root, "new-bin");
    writeExecutable(newDir, "opencode", realCliScript(dirA, dirB));
    usePath(newDir);
    const outPath = path.join(root, "out", "new.json");
    const result = await opencodeProvider.exportSession?.({ id: "a-1", outPath });
    expect(result?.ok).toBe(true);
    expect(fs.readFileSync(outPath, "utf-8")).toContain("new-export");
  });

  it("falls back to the legacy top-level `export`", async () => {
    const legacyDir = path.join(root, "legacy-bin");
    writeExecutable(legacyDir, "opencode", REAL_CLI_EXPORT_LEGACY);
    usePath(legacyDir);
    const outPath = path.join(root, "out", "legacy.json");
    const result = await opencodeProvider.exportSession?.({ id: "a-1", outPath });
    expect(result?.ok).toBe(true);
    expect(fs.readFileSync(outPath, "utf-8")).toContain("legacy-export");
  });
});

describe("provider catalog", () => {
  it("matches the registered providers in order", () => {
    expect(PROVIDER_CATALOG.map((entry) => entry.id)).toEqual(
      providers.map((provider) => provider.id),
    );
    expect(PROVIDER_CATALOG.map((entry) => entry.label)).toEqual(
      providers.map((provider) => provider.label),
    );
  });
});
