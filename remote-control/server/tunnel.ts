/**
 * A tunnel provider for the loopback console (1.4.2, §Paseo 0.19.0 recommendation 1).
 *
 * Paseo 0.19.0 lets a plugin publish a workspace service through
 * `server.registerTunnelProvider(...)`; the provider is what the app calls when the
 * user picks "Share" for that service. This plugin already runs a real HTTP
 * application on loopback — the console — which until now was reachable only from
 * this machine.
 *
 * The implementation is deliberately one well-known binary: `cloudflared`'s quick
 * tunnel (`cloudflared tunnel --url http://127.0.0.1:<port>`), which needs no
 * account, no token and no configuration, and prints its public URL on stderr. When
 * the binary is missing the provider reports `unavailable` with an install link
 * instead of failing the share action.
 *
 * What this does **not** do: it does not take over authentication. The console
 * already issues its own `HttpOnly` session cookie, so a tunnel only proxies — the
 * public URL is exactly as protected (or not) as the console is. That is why the
 * description says so.
 */

import { execFile, spawn, type ChildProcess } from "node:child_process";
import type {
  TunnelEvent,
  TunnelOpenContext,
  TunnelProviderStatus,
  TunnelTarget,
} from "@getpaseo/plugin/server";

/** Override for a `cloudflared` outside `PATH` (tests, unusual installs). */
export const TUNNEL_BINARY_ENV = "REMOTE_CONTROL_TUNNEL_BIN";

/** A quick-tunnel hostname, as printed in cloudflared's banner. */
const QUICK_TUNNEL_URL = /https:\/\/[a-z0-9][a-z0-9-]*\.trycloudflare\.com/;

const INSTALL_URL =
  "https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/";

/** `cloudflared`'s banner is one long line; scan each chunk as it arrives. */
export function findTunnelUrl(chunk: string): string | null {
  const match = QUICK_TUNNEL_URL.exec(chunk);
  return match === null ? null : match[0];
}

/** The binary to run, honouring the override. */
export function tunnelBinary(): string {
  const configured = process.env[TUNNEL_BINARY_ENV]?.trim();
  return configured && configured.length > 0 ? configured : "cloudflared";
}

/**
 * `cloudflared --version` output, or `null` when the binary cannot be run. A
 * non-zero exit is a `null` too: an unreadable binary is not usable.
 */
export function probeCloudflared(
  binary: string = tunnelBinary(),
  timeoutMs = 5_000,
): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(binary, ["--version"], { timeout: timeoutMs }, (error, stdout) => {
        if (error) {
          resolve(null);
          return;
        }
        const version = String(stdout).trim().split("\n")[0] ?? "";
        resolve(version.length > 0 ? version : "cloudflared");
      });
    } catch {
      resolve(null);
    }
  });
}

/** Status for the share menu: cheap, bounded and never throwing. */
export async function cloudflaredStatus(): Promise<TunnelProviderStatus> {
  const version = await probeCloudflared();
  if (version === null) {
    return {
      status: "unavailable",
      reason: "cloudflared is not installed (or not executable)",
      installUrl: INSTALL_URL,
      fixHint: `Install cloudflared, or point ${TUNNEL_BINARY_ENV} at it.`,
    };
  }
  return { status: "available", detail: version };
}

export interface OpenTunnelOptions {
  target: TunnelTarget;
  report: (event: TunnelEvent) => void;
  signal: AbortSignal;
  binary?: string;
  /** Test seam: replace the spawned process. */
  spawnProcess?: (binary: string, args: string[]) => ChildProcess;
}

/**
 * Opens a quick tunnel to `target` and keeps it open until `signal` aborts.
 *
 * Resolves when the tunnel has closed, for any reason: the process exited, the
 * user aborted, or cloudflared never produced a URL (which is reported as an
 * error, so the UI can offer a retry instead of waiting forever).
 */
export async function openQuickTunnel(options: OpenTunnelOptions): Promise<void> {
  const binary = options.binary ?? tunnelBinary();
  const url = `http://${options.target.host}:${options.target.port}`;
  options.report({ type: "connecting", detail: url });

  const spawnProcess =
    options.spawnProcess ??
    ((command: string, args: string[]) =>
      spawn(command, args, { stdio: ["ignore", "pipe", "pipe"] }));

  let child: ChildProcess;
  try {
    child = spawnProcess(binary, ["tunnel", "--no-autoupdate", "--url", url]);
  } catch (cause) {
    options.report({
      type: "error",
      message: cause instanceof Error ? cause.message : String(cause),
      recoverable: true,
    });
    return;
  }

  await new Promise<void>((resolve) => {
    let settled = false;
    let buffer = "";

    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };

    const onData = (chunk: unknown): void => {
      const text = String(chunk);
      buffer = (buffer + text).slice(-8_192);
      const found = findTunnelUrl(buffer);
      if (found !== null) {
        options.report({ type: "ready", url: found, stability: "ephemeral" });
      }
    };

    const onAbort = (): void => {
      options.report({ type: "closed", reason: "share stopped by the user" });
      child.kill("SIGTERM");
    };

    if (options.signal.aborted) {
      finish();
      return;
    }
    options.signal.addEventListener("abort", onAbort, { once: true });

    child.stderr?.on("data", onData);
    child.stdout?.on("data", onData);

    child.on("error", (cause: Error) => {
      options.report({ type: "error", message: cause.message, recoverable: true });
      finish();
    });

    child.on("exit", (code, signal) => {
      options.signal.removeEventListener("abort", onAbort);
      // A tunnel that never produced a URL and then died is a failure the user can
      // act on, not a normal close.
      if (buffer.length === 0 || findTunnelUrl(buffer) === null) {
        options.report({
          type: "error",
          message:
            `cloudflared exited before publishing a URL ` +
            `(code ${code ?? "null"}${signal ? `, ${signal}` : ""})`,
          recoverable: true,
        });
      } else {
        options.report({
          type: "closed",
          reason: `cloudflared exited (code ${code ?? "null"})`,
        });
      }
      finish();
    });
  });
}

/**
 * Provider id. Deliberately not `cloudflared`: tunnel provider ids are host-wide, and
 * Paseo 0.19.1 ships a built-in `cloudflared-tunnel` plugin that already registers
 * `cloudflared`. Registering the same id made the daemon reject this plugin's start
 * (`Tunnel provider "cloudflared" is already registered`), which failed every install and
 * rolled `paseo plugin update` back (1.4.4).
 */
export const TUNNEL_PROVIDER_ID = "remote-control-cloudflared";

/** Registration the server entry hands to `registerTunnelProvider`. */
export function cloudflaredTunnelProvider(log: (message: string) => void) {
  return {
    id: TUNNEL_PROVIDER_ID,
    label: "Cloudflare Quick Tunnel",
    description:
      "Publishes the loopback service at a public trycloudflare.com URL. No account " +
      "needed; the console's own session cookie still guards it.",
    docsUrl:
      "https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/",
    status: cloudflaredStatus,
    async open(target: TunnelTarget, context: TunnelOpenContext): Promise<void> {
      log(`[remote-control] tunnel ${target.label ?? target.id} -> ${target.host}:${target.port}`);
      await openQuickTunnel({
        target,
        report: context.report,
        signal: context.signal,
      });
    },
  };
}
