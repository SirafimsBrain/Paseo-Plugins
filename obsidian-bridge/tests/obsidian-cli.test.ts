import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  OBSIDIAN_CLI_MAX_CHARS,
  appendSectionViaObsidianCli,
  cliSafeChunk,
} from "../server/obsidian-cli";
import { appendToNote, resolveRoleDirs } from "../server/dirs";
import { runtimeSettings } from "./fixtures";

/**
 * 0.34.0: optional append through the Obsidian CLI when the app is running.
 * Every doubt falls back to the direct disk append; only an unconfirmed
 * success is an error, because a second write could duplicate the section.
 */

const tempDirs: string[] = [];
const previousCliPath = process.env.OBSIDIAN_CLI_PATH;
const previousRunning = process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING;
const previousFail = process.env.FAKE_OBSIDIAN_CLI_FAIL;

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
  if (previousCliPath === undefined) delete process.env.OBSIDIAN_CLI_PATH;
  else process.env.OBSIDIAN_CLI_PATH = previousCliPath;
  if (previousRunning === undefined) delete process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING;
  else process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING = previousRunning;
  if (previousFail === undefined) delete process.env.FAKE_OBSIDIAN_CLI_FAIL;
  else process.env.FAKE_OBSIDIAN_CLI_FAIL = previousFail;
});

function tempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function fakeCli(dir: string): string {
  const script = path.join(dir, "obsidian");
  fs.writeFileSync(
    script,
    [
      "#!/usr/bin/env node",
      "const fs = require('node:fs');",
      "const path = require('node:path');",
      "if (process.env.FAKE_OBSIDIAN_CLI_FAIL === '1') {",
      "  process.stdout.write('Error: File not found.\\n');",
      "  process.exit(0);",
      "}",
      "const args = process.argv.slice(2);",
      "const p = args.find((a) => a.startsWith('path='));",
      "const c = args.find((a) => a.startsWith('content='));",
      "if (args[0] !== 'append' || !p || !c || !args.includes('inline')) {",
      "  process.stdout.write('Error: bad arguments\\n');",
      "  process.exit(0);",
      "}",
      "const decoded = c.slice('content='.length).replace(/\\\\n/g, '\\n').replace(/\\\\t/g, '\\t');",
      "fs.appendFileSync(path.join(process.cwd(), p.slice('path='.length)), decoded);",
    ].join("\n"),
    "utf-8",
  );
  fs.chmodSync(script, 0o755);
  return script;
}

describe("cliSafeChunk", () => {
  it("accepts plain text with newlines and refuses backslash, NUL and oversized text", () => {
    expect(cliSafeChunk("## 2026-12-30 — Note\n\nBody text.\n")).toBe(true);
    expect(cliSafeChunk("path C:\\notes")).toBe(false);
    expect(cliSafeChunk("bad\u0000text")).toBe(false);
    expect(cliSafeChunk("x".repeat(OBSIDIAN_CLI_MAX_CHARS + 1))).toBe(false);
  });
});

describe("appendSectionViaObsidianCli", () => {
  it("encodes newlines, appends through the CLI and confirms the text", () => {
    const dir = tempDir("obb-cli-");
    const file = path.join(dir, "Note.md");
    fs.writeFileSync(file, "# Note\n", "utf-8");
    const chunk = "\n## 2026-12-30 — Test\n\nLine one\n\tindented line\n";
    const calls: string[][] = [];

    const outcome = appendSectionViaObsidianCli({
      root: dir,
      relPath: "Note.md",
      chunk,
      body: "Line one",
      deps: {
        cliPath: "/fake/obsidian",
        running: true,
        run: (_binary, args) => {
          calls.push(args);
          const content = args
            .find((arg) => arg.startsWith("content="))!
            .slice("content=".length)
            .replace(/\\n/g, "\n")
            .replace(/\\t/g, "\t");
          fs.appendFileSync(file, content);
          return { status: 0, stdout: "", stderr: "" };
        },
      },
    });

    expect(outcome).toEqual({ result: "ok" });
    expect(calls[0]).toEqual([
      "append",
      "path=Note.md",
      `content=${chunk.replace(/\t/g, "\\t").replace(/\n/g, "\\n")}`,
      "inline",
    ]);
    expect(fs.readFileSync(file, "utf-8")).toBe(`# Note\n${chunk}`);
  });

  it("skips when the app is not running or the text is not plain CLI text", () => {
    const dir = tempDir("obb-cli-");
    fs.writeFileSync(path.join(dir, "Note.md"), "# Note\n", "utf-8");
    const base = {
      root: dir,
      relPath: "Note.md",
      chunk: "\n## 2026-12-30 — Test\n\nBody\n",
      body: "Body",
    };
    expect(
      appendSectionViaObsidianCli({
        ...base,
        deps: { cliPath: "/fake/obsidian", running: false, run: () => ({ status: 0, stdout: "", stderr: "" }) },
      }),
    ).toMatchObject({ result: "skipped" });
    expect(
      appendSectionViaObsidianCli({
        ...base,
        chunk: "\n## 2026-12-30 — Test\n\n\\theta\n",
        deps: { cliPath: "/fake/obsidian", running: true, run: () => ({ status: 0, stdout: "", stderr: "" }) },
      }),
    ).toMatchObject({ result: "skipped" });
    expect(
      appendSectionViaObsidianCli({
        ...base,
        deps: { cliPath: null, running: true, run: () => ({ status: 0, stdout: "", stderr: "" }) },
      }),
    ).toMatchObject({ result: "skipped" });
  });

  it("treats an error line as skipped and an unconfirmed success as an error", () => {
    const dir = tempDir("obb-cli-");
    fs.writeFileSync(path.join(dir, "Note.md"), "# Note\n", "utf-8");
    const base = {
      root: dir,
      relPath: "Note.md",
      chunk: "\n## 2026-12-30 — Test\n\nBody\n",
      body: "Body",
    };
    expect(
      appendSectionViaObsidianCli({
        ...base,
        deps: {
          cliPath: "/fake/obsidian",
          running: true,
          run: () => ({ status: 0, stdout: "Error: File not found.\n", stderr: "" }),
        },
      }),
    ).toMatchObject({ result: "skipped" });

    const unconfirmed = appendSectionViaObsidianCli({
      ...base,
      deps: {
        cliPath: "/fake/obsidian",
        running: true,
        run: () => ({ status: 0, stdout: "", stderr: "" }),
      },
    });
    expect(unconfirmed.result).toBe("error");
    if (unconfirmed.result === "error") expect(unconfirmed.error).toContain("not found in the note");
  });
});

describe("appendToNote with the Obsidian CLI", () => {
  function vaultWithNote(): { vault: string; dir: string } {
    const vault = tempDir("obb-cli-vault-");
    const dir = tempDir("obb-cli-bin-");
    fs.mkdirSync(path.join(vault, ".obsidian"), { recursive: true });
    fs.mkdirSync(path.join(vault, "Documentation"), { recursive: true });
    fs.writeFileSync(path.join(vault, "Documentation", "Guide.md"), "# Guide\n\nIntro.\n", "utf-8");
    return { vault, dir };
  }

  it("appends through the running app and reports the path it took", () => {
    const { vault, dir } = vaultWithNote();
    process.env.OBSIDIAN_CLI_PATH = fakeCli(dir);
    process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING = "1";

    const outcome = appendToNote({
      root: vault,
      dirs: resolveRoleDirs(runtimeSettings(vault)),
      role: "out",
      name: "Guide",
      body: "First body.",
      create: true,
      useObsidianCli: true,
    });
    expect(outcome).toMatchObject({ path: "Documentation/Guide.md", created: false, via: "obsidian-cli" });
    const text = fs.readFileSync(path.join(vault, "Documentation", "Guide.md"), "utf-8");
    expect(text).toContain("# Guide");
    expect(text).toContain("First body.");
    // The section follows the exact format the disk writer produces.
    expect(text).toMatch(/Intro\.\n\n## \d{4}-\d{2}-\d{2} — Guide\n\nFirst body\.\n$/);
  });

  it("falls back to the disk append when the CLI reports an error", () => {
    const { vault, dir } = vaultWithNote();
    process.env.OBSIDIAN_CLI_PATH = fakeCli(dir);
    process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING = "1";
    process.env.FAKE_OBSIDIAN_CLI_FAIL = "1";

    const outcome = appendToNote({
      root: vault,
      dirs: resolveRoleDirs(runtimeSettings(vault)),
      role: "out",
      name: "Guide",
      body: "Fallback body.",
      create: true,
      useObsidianCli: true,
    });
    expect(outcome).toMatchObject({ path: "Documentation/Guide.md", via: "file" });
    expect(fs.readFileSync(path.join(vault, "Documentation", "Guide.md"), "utf-8")).toContain("Fallback body.");
  });

  it("never calls the CLI when the setting is off", () => {
    const { vault, dir } = vaultWithNote();
    process.env.OBSIDIAN_CLI_PATH = fakeCli(dir);
    process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING = "1";

    const outcome = appendToNote({
      root: vault,
      dirs: resolveRoleDirs(runtimeSettings(vault)),
      role: "out",
      name: "Guide",
      body: "Disk body.",
      create: true,
      useObsidianCli: false,
    });
    expect(outcome).toMatchObject({ via: "file" });
    expect(fs.readFileSync(path.join(vault, "Documentation", "Guide.md"), "utf-8")).toContain("Disk body.");
  });
});
