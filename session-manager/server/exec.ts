import * as fs from "node:fs";
import * as path from "node:path";
import { execFile } from "node:child_process";
import { exists, homeDir } from "./util";

/**
 * Extra search locations for agent CLIs. The Paseo daemon is usually started
 * from the desktop session, whose PATH frequently misses version managers, so
 * PATH alone is not enough to find `cline`, `opencode`, `kilo`, or `qwen`.
 */
function extraBinDirs(): string[] {
  const home = homeDir();
  const dirs = [
    path.join(home, ".local", "bin"),
    path.join(home, "bin"),
    path.join(home, ".opencode", "bin"),
    path.join(home, ".bun", "bin"),
    path.join(home, ".local", "share", "pnpm"),
    path.join(home, ".volta", "bin"),
    path.join(home, "AppData", "Roaming", "npm"),
    path.join(home, "AppData", "Local", "pnpm"),
    "/usr/local/bin",
    "/opt/homebrew/bin",
    ...nvmBinDirs(home),
  ];
  return dirs;
}

function nvmBinDirs(home: string): string[] {
  const root = path.join(home, ".nvm", "versions", "node");
  try {
    return fs
      .readdirSync(root)
      .map((version) => path.join(root, version, "bin"))
      .reverse();
  } catch {
    return [];
  }
}

export function searchPath(): string[] {
  const fromEnv = (process.env.PATH ?? "").split(path.delimiter).filter((entry) => entry.length > 0);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const dir of [...fromEnv, ...extraBinDirs()]) {
    if (seen.has(dir)) continue;
    seen.add(dir);
    result.push(dir);
  }
  return result;
}

/**
 * Every executable that matches `name`, in search order.
 *
 * More than one binary with the same name can exist on a host (for example an
 * unrelated desktop application that installs into `/usr/bin` while the agent
 * CLI lives under a Node version manager). Callers that need the real CLI
 * validate the candidates in order instead of taking the first file.
 */
export function resolveBinaries(name: string): string[] {
  const names =
    process.platform === "win32" ? [`${name}.cmd`, `${name}.exe`, `${name}.bat`, name] : [name];
  const found: string[] = [];
  for (const dir of searchPath()) {
    for (const candidate of names) {
      const full = path.join(dir, candidate);
      if (exists(full) && !found.includes(full)) found.push(full);
    }
  }
  return found;
}

/** Resolves an executable name against PATH plus well-known install locations. */
export function resolveBinary(name: string): string | null {
  return resolveBinaries(name)[0] ?? null;
}

export interface CliResult {
  ok: boolean;
  stdout: string;
  stderr: string;
  code: number | null;
  error: string | null;
}

/** Runs a resolved binary without a shell, with a hard timeout and bounded output. */
export function runCli(
  file: string,
  args: string[],
  options: { timeoutMs?: number; cwd?: string } = {},
): Promise<CliResult> {
  return new Promise((resolve) => {
    execFile(
      file,
      args,
      {
        timeout: options.timeoutMs ?? 45_000,
        cwd: options.cwd,
        maxBuffer: 32 * 1024 * 1024,
        windowsHide: true,
        env: { ...process.env, NO_COLOR: "1", CI: "1" },
      },
      (error, stdout, stderr) => {
        const out = stdout ?? "";
        const err = stderr ?? "";
        if (!error) {
          resolve({ ok: true, stdout: out, stderr: err, code: 0, error: null });
          return;
        }
        const code = typeof (error as { code?: unknown }).code === "number"
          ? ((error as { code: number }).code)
          : null;
        const message = error instanceof Error ? error.message : String(error);
        const detail = err.trim().split("\n").slice(-3).join(" ").trim();
        resolve({
          ok: false,
          stdout: out,
          stderr: err,
          code,
          error: detail.length > 0 ? detail : message,
        });
      },
    );
  });
}

/**
 * Returns the index of the bracket that closes the value starting at `start`,
 * skipping brackets inside strings, or null when the value is unterminated.
 */
function matchEnd(text: string, start: number): number | null {
  const stack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let index = start; index < text.length; index += 1) {
    const char = text[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === "\\") {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
    } else if (char === "{" || char === "[") {
      stack.push(char === "{" ? "}" : "]");
    } else if (char === "}" || char === "]") {
      if (stack.pop() !== char) return null;
      if (stack.length === 0) return index;
    }
  }

  return null;
}

/**
 * Parses JSON from CLI stdout that may be wrapped in banners or log lines.
 *
 * Every `{` or `[` that starts a balanced value is tried in order, so a banner
 * that itself contains braces (kilo prints a box drawing header, opencode prints
 * an ASCII logo) does not hide the payload. Returns null when nothing parses.
 */
export function parseJsonLoose(text: string): unknown {
  const trimmed = text.trim();
  if (trimmed.length === 0) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    // Fall through to the balanced-value scan.
  }

  for (let start = 0; start < trimmed.length; start += 1) {
    const open = trimmed[start];
    if (open !== "{" && open !== "[") continue;
    const end = matchEnd(trimmed, start);
    if (end === null) continue;
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      // Not JSON after all: keep scanning for the next candidate.
    }
  }

  return null;
}
