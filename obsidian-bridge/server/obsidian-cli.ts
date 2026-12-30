import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as path from "node:path";

/**
 * Optional append through the Obsidian CLI (Obsidian 1.15+, app running).
 *
 * Why: when a note is open in Obsidian, a plain disk append can race with the
 * editor saving its stale buffer. `obsidian append ... inline` puts the text
 * into the running app, so the open editor sees it at once.
 *
 * Limits, checked before the CLI is called:
 * - content must be plain: no backslash, because the CLI turns every `\n`,
 *   `\t` and `\x` escape it sees into characters and would corrupt LaTeX or a
 *   Windows path;
 * - content must be at most 4,000 characters, the size the CLI documents as
 *   safe for `content=`;
 * - Obsidian must already be running. The CLI launches the app when it is not
 *   running, which a tool call must never do, so a Linux `/proc` scan checks
 *   first and other platforms stay on the disk path.
 *
 * Any doubt (CLI missing, app not running, plain-text or size limit, error
 * output, unconfirmed write) falls back to the direct disk append; only a
 * CLI that reported success without the text appearing is an error, because a
 * second write could then duplicate the section.
 */

export const OBSIDIAN_CLI_MAX_CHARS = 4000;

export interface CliRunResult {
  status: number | null;
  stdout: string;
  stderr: string;
}

export interface CliDeps {
  /** Binary path; default: `$OBSIDIAN_CLI_PATH`, then `obsidian` on PATH. */
  cliPath?: string | null;
  /** Whether the app is running; default: {@link isObsidianRunning}. */
  running?: boolean;
  /** Test seam for the process call. */
  run?: (binary: string, args: string[], cwd: string) => CliRunResult;
}

/** Path of the Obsidian CLI binary, or `null` when none is installed. */
export function findObsidianCli(): string | null {
  const override = (process.env.OBSIDIAN_CLI_PATH ?? "").trim();
  if (override.length > 0) {
    try {
      fs.accessSync(override, fs.constants.X_OK);
      return override;
    } catch {
      return null;
    }
  }
  const name = process.platform === "win32" ? "obsidian.exe" : "obsidian";
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (dir.length === 0) continue;
    const candidate = path.join(dir, name);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      // next directory
    }
  }
  return null;
}

/**
 * True when a desktop Obsidian process is already running.
 *
 * Linux reads `/proc/<pid>/comm`; other platforms answer `false` and keep the
 * direct disk write. `OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING=1|0` overrides the check
 * for tests and for an operator who knows better.
 */
export function isObsidianRunning(): boolean {
  const override = (process.env.OBSIDIAN_BRIDGE_OBSIDIAN_RUNNING ?? "").trim();
  if (override === "1") return true;
  if (override === "0") return false;
  if (process.platform !== "linux") return false;
  try {
    for (const entry of fs.readdirSync("/proc")) {
      if (!/^\d+$/.test(entry)) continue;
      try {
        const comm = fs.readFileSync(`/proc/${entry}/comm`, "utf-8").trim().toLowerCase();
        if (comm === "obsidian" || comm.startsWith("obsidian ")) return true;
      } catch {
        // a process that exited while we scanned
      }
    }
  } catch {
    return false;
  }
  return false;
}

/** True when the CLI may carry this exact text without changing it. */
export function cliSafeChunk(chunk: string): boolean {
  if (chunk.length === 0 || chunk.length > OBSIDIAN_CLI_MAX_CHARS) return false;
  if (chunk.includes("\\")) return false;
  if (chunk.includes("\u0000")) return false;
  return true;
}

function encodeCliContent(chunk: string): string {
  // No backslash in the chunk, so the only backslashes here are our own escapes.
  return chunk.replace(/\t/g, "\\t").replace(/\r/g, "").replace(/\n/g, "\\n");
}

function defaultRun(binary: string, args: string[], cwd: string): CliRunResult {
  const result = spawnSync(binary, args, {
    cwd,
    encoding: "utf-8",
    timeout: 5000,
    env: process.env,
  });
  return {
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
  };
}

export type CliAppendOutcome =
  | { result: "ok" }
  | { result: "skipped"; reason: string }
  | { result: "error"; error: string };

/**
 * Appends `chunk` to an existing note through the running app.
 *
 * `chunk` is the exact text to add (leading newline included); the `inline`
 * flag tells the CLI not to add line breaks of its own.
 */
export function appendSectionViaObsidianCli(input: {
  root: string;
  relPath: string;
  chunk: string;
  /** Confirmation needle: the section body that must appear in the file. */
  body: string;
  deps?: CliDeps;
}): CliAppendOutcome {
  const cliPath = input.deps?.cliPath !== undefined ? input.deps.cliPath : findObsidianCli();
  if (cliPath === null || cliPath.length === 0) {
    return { result: "skipped", reason: "Obsidian CLI not found" };
  }
  const running = input.deps?.running ?? isObsidianRunning();
  if (!running) return { result: "skipped", reason: "Obsidian is not running" };
  if (!cliSafeChunk(input.chunk)) {
    return { result: "skipped", reason: "content is not plain CLI text or is over the size limit" };
  }
  const run = input.deps?.run ?? defaultRun;
  const args = ["append", `path=${input.relPath}`, `content=${encodeCliContent(input.chunk)}`, "inline"];
  let outcome: CliRunResult;
  try {
    outcome = run(cliPath, args, input.root);
  } catch (cause) {
    return { result: "skipped", reason: cause instanceof Error ? cause.message : String(cause) };
  }
  const output = `${outcome.stdout}\n${outcome.stderr}`;
  if (outcome.status !== 0 || /^Error:/m.test(output)) {
    // The CLI exits 0 even on many failures; an error line means nothing was
    // appended, so the caller can still write to disk.
    return { result: "skipped", reason: output.trim().slice(0, 300) || "Obsidian CLI reported an error" };
  }
  try {
    const file = path.join(input.root, input.relPath);
    const text = fs.readFileSync(file, "utf-8");
    if (text.includes(input.body)) return { result: "ok" };
  } catch (cause) {
    return {
      result: "error",
      error: `The Obsidian CLI reported success, but the note could not be read back: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    };
  }
  return {
    result: "error",
    error:
      "The Obsidian CLI reported success, but the appended text was not found in the note. " +
      "Wait for Obsidian to finish saving and retry, or turn off \"Append through the Obsidian CLI\" " +
      "in Settings → Plugins → Obsidian Bridge to write to disk directly.",
  };
}
