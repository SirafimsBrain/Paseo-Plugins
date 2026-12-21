import { timingSafeEqual } from "node:crypto";
import * as fs from "node:fs";
import * as http from "node:http";
import * as path from "node:path";
import { resolveConsoleDir, resolvePluginVersion } from "./paths";
import type { TerminalService } from "./terminals";
import {
  applyGhosttySettings,
  loadGhosttySettings,
  previewGhosttyImport,
} from "./ghostty-config";
import { bundleHasSecrets, buildExportBundle, importBundle, openBundle } from "./transfer";
import { importMottyBackup } from "./import-motty";
import { testSshConnection } from "./probe";
import type { SshProbe } from "./probe";
import { copyPublicKey } from "./key-copy";
import type { SshExec } from "./key-copy";
import { defaultSshConfigPath, loadSshConfigTree, sshConfigView, syncConnectionToSshConfig } from "./ssh-config";
import type { ConsoleSettings } from "./settings";
import { nextCopyName } from "../shared/naming";
import { validatePayload } from "../shared/protocols";
import { discoverVncClients } from "./protocols/vnc";
import type { ExternalSessionInfo } from "./sessions";

/**
 * One external-window row for `/api/sessions` (stage 0.28.11, E2): the
 * registry's state/exit fields travel with the list, so the console can show a
 * closed window as `exited (code)` instead of forgetting it.
 */
function externalSessionRow(session: ExternalSessionInfo): Record<string, unknown> {
  return {
    id: session.id,
    kind: session.kind,
    name: session.name,
    workspaceId: null,
    connectionId: session.connectionId,
    target: session.target,
    cwd: null,
    pid: session.pid,
    binary: session.binary,
    startedAt: session.startedAt,
    state: session.state,
    exitCode: session.exitCode,
    signal: session.signal,
    exitedAt: session.exitedAt,
  };
}

export const DEFAULT_CONSOLE_HOST = "127.0.0.1";

/** Caps a JSON request body so one client cannot grow the daemon's memory without bound. */
const MAX_JSON_BODY_BYTES = 4 * 1024 * 1024;

/** Rejection used to answer 413 instead of the generic 400. */
class RequestBodyTooLargeError extends Error {
  constructor() {
    super("request body too large");
  }
}

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".map": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wasm": "application/wasm",
};

function contentTypeFor(file: string): string {
  return CONTENT_TYPES[path.extname(file).toLowerCase()] ?? "application/octet-stream";
}

/**
 * Applied to every console response.
 *
 * The console loads one external module script (`./main.js`) and keeps its
 * styles in one inline `<style>` block, so scripts need no inline exception
 * while styles do. `frame-ancestors 'none'` keeps the tokenized origin out of
 * a frame, and `connect-src 'self'` keeps a future fetch or EventSource on the
 * console's own origin.
 */
const CONSOLE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
  "Content-Security-Policy": [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; "),
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
};

const PLACEHOLDER_HTML = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>remote-control console</title></head>
<body style="font-family: system-ui, sans-serif; margin: 3rem; line-height: 1.5">
<h1>remote-control console</h1>
<p>The console web app is not built in this checkout (run the plugin build).</p>
</body>
</html>
`;

export interface ConsoleHttpServerOptions {
  token: string;
  port: number;
  host?: string;
  version?: string;
  consoleDir?: string;
  /** Workspace terminals: create/list/kill through the Paseo SDK. */
  terminals?: TerminalService;
  /** External-window sessions (RDP/VNC): list/kill via the in-memory registry. */
  sessions?: import("./sessions").ExternalSessionRegistry;
  /** Store for connection lookups. */
  store?: import("./store").Store;
  /** Vault service: status route + connection-password storage. */
  vault?: import("./vault").VaultService;
  /** Connection test (0.21.10): key-first probe, injectable in tests. */
  sshProbe?: SshProbe;
  /**
   * Settings bridge (0.25.11, G2): `load` for GET, `save` for PATCH — the
   * bridge validates, persists and applies the side effects (endpoint restart,
   * vault reconfigure) and reports whether the console origin moves.
   */
  settings?: {
    load(): ConsoleSettings;
    save(patch: unknown): { settings: ConsoleSettings; restart: boolean };
  };
  /** Console endpoint status for `/api/state` (port, bound port, fallback). */
  endpointStatus?: () => unknown;
  /** `~/.ssh/config` used by the H3 routes; `REMOTE_CONTROL_SSH_CONFIG` or the default. */
  sshConfigPath?: string;
  /** Key-deployment process runner, injectable in tests. */
  sshExec?: SshExec;
}

export class ConsoleHttpServer {
  private readonly token: string;
  private readonly host: string;
  private readonly version: string;
  private readonly consoleDir: string;
  private readonly terminals: TerminalService | null;
  private readonly sessions: import("./sessions").ExternalSessionRegistry | null;
  private readonly store: import("./store").Store | null;
  private readonly vault: import("./vault").VaultService | null;
  private readonly sshProbe: SshProbe;
  private readonly options: ConsoleHttpServerOptions;
  private readonly sshConfigPath: string;
  private server: http.Server | null = null;
  private boundPort: number | null = null;
  private boundAddress: string | null = null;

  /**
   * Fallback channel probe (ADR-6/ADR-12 groundwork): a trivial SSE stream
   * with heartbeats. No state changes are emitted yet — that arrives with
   * the change-feed stage; here the route only proves the workspace
   * browser streams from the plugin server at all.
   */
  private eventClients = new Set<http.ServerResponse>();
  private eventTicker: ReturnType<typeof setInterval> | null = null;

  constructor(options: ConsoleHttpServerOptions) {
    if (options.token.length === 0) {
      throw new Error("the console HTTP server requires a non-empty access token");
    }
    this.options = options;
    this.token = options.token;
    this.host = options.host ?? DEFAULT_CONSOLE_HOST;
    this.version = options.version ?? resolvePluginVersion();
    this.consoleDir = options.consoleDir ?? resolveConsoleDir();
    this.terminals = options.terminals ?? null;
    this.sessions = options.sessions ?? null;
    this.store = options.store ?? null;
    this.vault = options.vault ?? null;
    this.sshProbe =
      options.sshProbe ?? ((connection, vault) => testSshConnection(connection, { vault }));
    this.sshConfigPath = options.sshConfigPath ?? defaultSshConfigPath();
  }

  get listening(): boolean {
    return this.server !== null && this.server.listening;
  }

  get boundHost(): string {
    return this.boundAddress ?? this.host;
  }

  get boundTcpPort(): number {
    return this.boundPort ?? this.options.port;
  }

  get origin(): string | null {
    if (!this.listening) return null;
    return `http://${this.boundHost}:${this.boundTcpPort}`;
  }

  get url(): string | null {
    const origin = this.origin;
    if (origin === null) return null;
    return `${origin}/?token=${encodeURIComponent(this.token)}`;
  }

  start(): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        this.handleRequest(req, res);
      });
      server.on("error", (error) => {
        if (server.listening) return;
        reject(error);
      });
      server.on("clientError", (_error, socket) => {
        socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
      });
      this.server = server;
      server.listen(this.options.port, this.host, () => {
        const address = server.address();
        if (address && typeof address === "object") {
          this.boundPort = address.port;
          this.boundAddress = address.address;
        }
        resolve();
      });
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      const server = this.server;
      this.server = null;
      this.eventClients.clear();
      if (this.eventTicker !== null) {
        clearInterval(this.eventTicker);
        this.eventTicker = null;
      }
      if (!server || !server.listening) {
        return resolve();
      }
      server.close(() => resolve());
      server.closeAllConnections();
    });
  }

  private handleRequest(req: http.IncomingMessage, res: http.ServerResponse): void {
    let url: URL;
    try {
      url = new URL(req.url ?? "/", "http://localhost");
    } catch {
      // `new URL` throws on some malformed absolute-form request lines; an
      // exception here would escape the server callback and stop the daemon.
      this.sendJson(res, 400, { error: "bad request" });
      return;
    }
    for (const [name, value] of Object.entries(CONSOLE_SECURITY_HEADERS)) {
      res.setHeader(name, value);
    }

    // Public by design, so a launcher can wait for the port. It names no
    // version: the token is the only credential and an unauthenticated caller
    // learns nothing about the build.
    if (url.pathname === "/health") {
      if (req.method !== "GET") {
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      this.sendJson(res, 200, { ok: true, server: "remote-control" });
      return;
    }

    // Session cookie (stage 1.1.0): a tokenized page request trades the token
    // for an HttpOnly cookie and redirects to the same URL without it, so the
    // secret stops appearing in browser history, the Referer header and any
    // proxy or access log that records query strings.
    if (req.method === "GET" && !url.pathname.startsWith("/api/")) {
      const fromQuery = url.searchParams.get("token");
      if (fromQuery !== null && this.tokenMatches(fromQuery)) {
        const target = new URL(url.toString());
        target.searchParams.delete("token");
        res.writeHead(302, {
          Location: `${target.pathname}${target.search}`,
          "Set-Cookie": this.sessionCookie(),
          "Cache-Control": "no-store",
          "Referrer-Policy": "no-referrer",
        });
        res.end();
        return;
      }
    }

    if (url.pathname.startsWith("/api/")) {
      if (!this.authorized(req, url)) {
        this.sendJson(res, 401, { error: "unauthorized" });
        return;
      }

      // /api/state — the console's single status document. Every settings
      // change is visible here (G2 acceptance): console port/bound port, the
      // vault's store and auto-lock, and the client overrides.
      if (url.pathname === "/api/state") {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        const status = this.vault ? this.vault.status() : null;
        this.sendJson(res, 200, {
          ok: true,
          listening: true,
          version: this.version,
          console: this.options.endpointStatus?.() ?? null,
          vault: status
            ? {
                initialized: status.initialized,
                unlocked: status.unlocked,
                storeDir: status.storeDir,
                autoLockMs: status.autoLockMs,
              }
            : null,
          settings: this.options.settings?.load() ?? null,
          sshConfigPath: this.sshConfigPath,
        });
        return;
      }
      // /api/settings — plugin settings (G2). PATCH validates, persists and
      // applies; `restart` says the console origin is about to move.
      if (url.pathname === "/api/settings") {
        if (!this.options.settings) { this.sendJson(res, 503, { error: "settings unavailable" }); return; }
        if (req.method === "GET") {
          this.sendJson(res, 200, { settings: this.options.settings.load() });
          return;
        }
        if (req.method === "PATCH") {
          void this.readJsonBody(req).then((body) => {
            const result = this.options.settings!.save(body);
            this.sendJson(res, 200, { ok: true, ...result });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      // /api/vault/lock — locking is a session action, not secret management
      // (0.25.11): setup/unlock stay panel-only, but “Lock now” in the
      // console settings must be able to drop the cached passphrase.
      if (url.pathname === "/api/vault/lock") {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        if (!this.vault) { this.sendJson(res, 503, { error: "vault unavailable" }); return; }
        this.vault.lock();
        this.sendJson(res, 200, { ok: true });
        return;
      }
      // /api/ssh-config — the parsed ~/.ssh/config (H3): managed and
      // hand-written hosts, includes and the root revision used by /sync.
      if (url.pathname === "/api/ssh-config") {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        try {
          this.sendJson(res, 200, { config: sshConfigView(loadSshConfigTree(this.sshConfigPath)) });
        } catch (cause) {
          this.sendRouteError(res, cause);
        }
        return;
      }
      // /api/ssh-config/sync — read-modify-write of the block owned by one
      // connection: append when new, rewrite in place when already managed,
      // refuse an alias the user typed by hand.
      if (url.pathname === "/api/ssh-config/sync") {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        if (!this.store) { this.sendJson(res, 503, { error: "store unavailable" }); return; }
        void this.readJsonBody(req).then((body) => {
          const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
          const connectionId = typeof b.connectionId === "string" ? b.connectionId : "";
          if (connectionId.length === 0) throw new Error("connectionId is required");
          const connection = this.store!.getConnection(connectionId);
          if (!connection) throw new Error(`connection not found: ${connectionId}`);
          const result = syncConnectionToSshConfig(connection, { configPath: this.sshConfigPath });
          this.sendJson(res, 200, { ok: true, ...result });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/events (SSE)
      if (url.pathname === "/api/events") {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        this.serveEvents(req, res);
        return;
      }
      // /api/vault/*
      if (url.pathname === "/api/vault/status") {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        if (!this.vault) { this.sendJson(res, 503, { error: "vault unavailable" }); return; }
        this.sendJson(res, 200, this.vault.status());
        return;
      }
      // Vault setup/unlock/lock and the raw /api/secrets routes are gone by
      // design (0.19.10): initialization and unlock happen once, in the
      // Remote Control panel, and secrets exist only inside connections.
      // Only GET /api/vault/status remains, for the Settings screen.
      if (
        url.pathname === "/api/vault/setup" ||
        url.pathname === "/api/vault/unlock" ||
        url.pathname.startsWith("/api/secrets")
      ) {
        this.sendJson(res, 404, {
          error: "removed: set up and unlock the storage in the Remote Control panel; secrets are managed only through connections",
        });
        return;
      }
      // /api/sessions — one list for every session the plugin can see:
      // Paseo workspace terminals (ssh/local) plus the external RDP/VNC
      // windows tracked by the in-memory registry. The console's Sessions
      // view renders this; kill checks the registry first, then terminals.
      if (url.pathname === "/api/sessions") {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        const workspaceId = url.searchParams.get("workspaceId");
        const external = this.sessions?.list() ?? [];
        const terminalPromise = this.terminals ? this.terminals.list(workspaceId) : Promise.resolve([]);
        void terminalPromise.then((terminals) => {
          const sessions = [
            ...external.map(externalSessionRow),
            ...terminals.map((terminal) => ({
              id: terminal.id,
              kind: terminal.kind,
              name: terminal.name,
              workspaceId: terminal.workspaceId,
              connectionId: terminal.connectionId,
              target: terminal.cwd || "",
              cwd: terminal.cwd,
              pid: null,
              binary: null,
              startedAt: terminal.startedAt,
            })),
          ];
          this.sendJson(res, 200, { sessions });
        }).catch((cause) => {
          // The Paseo API is captured from an RPC context; a console opened
          // directly (no panel call yet) has none. That must not hide the
          // RDP/VNC windows the plugin itself tracks (0.25.11, G1): answer
          // with the external rows and an explicit warning.
          const message = cause instanceof Error ? cause.message : String(cause);
          this.sendJson(res, 200, {
            sessions: external.map(externalSessionRow),
            terminalError: message,
          });
        });
        return;
      }
      const sessionKillMatch = /^\/api\/sessions\/(.+)\/kill$/.exec(url.pathname);
      if (sessionKillMatch) {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        const sessionId = this.decodePathSegment(sessionKillMatch[1]);
        if (sessionId === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        if (this.sessions?.get(sessionId)) {
          const ok = this.sessions.kill(sessionId);
          this.sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not found" });
          return;
        }
        if (!this.terminals) { this.sendJson(res, 404, { error: "not found" }); return; }
        void this.terminals.kill(sessionId).then((ok) => {
          this.sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not found" });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/vnc/clients — installed viewers for the connection form
      // (vnc-pilot's PATH + version fingerprint discovery).
      if (url.pathname === "/api/vnc/clients") {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        void discoverVncClients().then((clients) => {
          this.sendJson(res, 200, { clients });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/terminals — Paseo workspace terminals. Creating one makes the
      // Paseo app open it as a workspace tab; the console never renders it.
      if (url.pathname === "/api/terminals") {
        if (!this.terminals) { this.sendJson(res, 503, { error: "terminals unavailable" }); return; }
        if (req.method === "GET") {
          const workspaceId = url.searchParams.get("workspaceId");
          void this.terminals.list(workspaceId).then((terminals) => {
            this.sendJson(res, 200, { terminals });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        if (req.method === "POST") {
          void this.readJsonBody(req).then(async (body) => {
            const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
            const terminal = await this.terminals!.open({
              workspaceId: b.workspaceId ? String(b.workspaceId) : null,
              connectionId: b.connectionId ? String(b.connectionId) : null,
              cwd: b.cwd ? String(b.cwd) : null,
              name: b.name ? String(b.name) : null,
            });
            this.sendJson(res, 201, { terminal });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      // /api/terminals/:id/capture — read-only tail of a Paseo terminal's
      // scrollback (0.26.11). The console peeks; the tab and its PTY stay the
      // daemon's.
      const terminalCaptureMatch = /^\/api\/terminals\/(.+)\/capture$/.exec(url.pathname);
      if (terminalCaptureMatch && this.terminals) {
        if (req.method !== "GET") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        const captureId = this.decodePathSegment(terminalCaptureMatch[1]);
        if (captureId === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        const linesParam = Number(url.searchParams.get("lines") ?? "");
        void this.terminals.capture(captureId, {
          ...(Number.isFinite(linesParam) && linesParam > 0 ? { lines: linesParam } : {}),
        }).then((result) => {
          this.sendJson(res, 200, { ok: true, ...result });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      const terminalKillMatch = /^\/api\/terminals\/(.+)\/kill$/.exec(url.pathname);
      if (terminalKillMatch && this.terminals) {
        if (req.method !== "POST") {
          this.sendJson(res, 405, { error: "method not allowed" });
          return;
        }
        const terminalId = this.decodePathSegment(terminalKillMatch[1]);
        if (terminalId === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        void this.terminals.kill(terminalId).then((ok) => {
          this.sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not found" });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/groups
      if (url.pathname === "/api/groups") {
        if (!this.store) { this.sendJson(res, 503, { error: "store unavailable" }); return; }
        if (req.method === "GET") {
          this.sendJson(res, 200, { groups: this.store.listGroups() });
          return;
        }
        if (req.method === "POST") {
          void this.readJsonBody(req).then((body) => {
            const name = body && typeof body === "object" && "name" in body ? String((body as { name: unknown }).name) : "";
            const parentId = body && typeof body === "object" && "parentId" in body
              ? ((body as { parentId: unknown }).parentId === null ? null : String((body as { parentId: unknown }).parentId))
              : null;
            const color = body && typeof body === "object" && "color" in body
              ? ((body as { color: unknown }).color === null ? null : String((body as { color: unknown }).color))
              : null;
            const id = `grp_${Math.random().toString(36).slice(2)}`;
            const group = this.store!.createGroup({ id, parentId, name, color });
            this.sendJson(res, 201, { group });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      const groupMatch = /^\/api\/groups\/(.+)$/.exec(url.pathname);
      if (groupMatch && this.store) {
        const id = this.decodePathSegment(groupMatch[1]);
        if (id === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        if (req.method === "PATCH") {
          void this.readJsonBody(req).then((body) => {
            const patch: { name?: string; parentId?: string | null; color?: string | null } = {};
            if (body && typeof body === "object" && "name" in body) patch.name = String((body as { name: unknown }).name);
            if (body && typeof body === "object" && "parentId" in body) {
              patch.parentId = (body as { parentId: unknown }).parentId === null ? null : String((body as { parentId: unknown }).parentId);
            }
            if (body && typeof body === "object" && "color" in body) {
              patch.color = (body as { color: unknown }).color === null ? null : String((body as { color: unknown }).color);
            }
            const group = this.store!.updateGroup(id, patch);
            if (!group) { this.sendJson(res, 404, { error: "not found" }); return; }
            this.sendJson(res, 200, { group });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        if (req.method === "DELETE") {
          const ok = this.store.deleteGroup(id);
          this.sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not found" });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      // /api/connections
      if (url.pathname === "/api/connections") {
        if (!this.store) { this.sendJson(res, 503, { error: "store unavailable" }); return; }
        if (req.method === "GET") {
          const groupId = url.searchParams.has("groupId") ? url.searchParams.get("groupId") : undefined;
          const resolved = groupId === null ? null : (groupId === undefined ? undefined : groupId);
          this.sendJson(res, 200, { connections: this.store.listConnections(resolved as string | null | undefined) });
          return;
        }
        if (req.method === "POST") {
          void this.readJsonBody(req).then(async (body) => {
            const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
            // `duplicateOf` (0.21.10) copies a connection: fields absent from
            // the body fall back to the source, the stored secrets are
            // re-encrypted under the new id, and an unnamed copy gets the next
            // free `…_copy<n>` name (the console computes it too, so the modal
            // shows it before the user confirms).
            const duplicateOf =
              typeof b.duplicateOf === "string" && b.duplicateOf.length > 0 ? b.duplicateOf : null;
            const source = duplicateOf ? this.store!.getConnection(duplicateOf) : null;
            if (duplicateOf && !source) {
              this.sendJson(res, 404, { error: `source connection not found: ${duplicateOf}` });
              return;
            }
            const name =
              b.name && String(b.name).length > 0
                ? String(b.name)
                : source
                  ? nextCopyName(source.name, this.store!.listConnections().map((c) => c.name))
                  : "";
            const host = b.host ? String(b.host) : (source?.host ?? "");
            const protocol = b.protocol ? String(b.protocol) : (source?.protocol ?? "ssh");
            const groupId = b.groupId
              ? String(b.groupId)
              : b.groupId === null
                ? null
                : (source ? source.groupId : null);
            const port =
              b.port === undefined
                ? (source ? source.port : null)
                : b.port === null
                  ? null
                  : Number(b.port);
            const username = b.username ? String(b.username) : (source?.username ?? "");
            const tags = Array.isArray(b.tags)
              ? (b.tags as unknown[]).map(String)
              : ((source?.tags ?? []) as string[]);
            const note = typeof b.note === "string" ? b.note : (source?.note ?? "");
            // Payload is validated against the protocol schema *before* any
            // vault write, so a rejected create stores nothing (0.22.10).
            const payload = validatePayload(
              protocol,
              (b.payload as Record<string, unknown>) ?? (source ? { ...source.payload } : {}),
            );
            // The gateway password is a secret, never a payload field: a
            // client that puts it into the payload does not get it stored in
            // the database (stage 0.29.11, E3).
            delete payload.gatewayPassword;
            const id = `conn_${Math.random().toString(36).slice(2)}`;
            let secretRefs: Record<string, string> = {
              ...((source?.secretRefs ?? {}) as Record<string, string>),
              ...((b.secretRefs as Record<string, string>) ?? {}),
            };
            const password = typeof b.password === "string" ? b.password : "";
            // RD Gateway secret (stage 0.29.11, E3); RDP only.
            const gatewayPassword =
              protocol === "rdp" && typeof b.gatewayPassword === "string" ? b.gatewayPassword : "";
            // Duplicate: copy every stored secret under the new id (a password
            // given in the body replaces the copied one instead).
            if (source && Object.keys(source.secretRefs ?? {}).length > 0) {
              this.requireOpenVault();
              for (const [key, oldName] of Object.entries(source.secretRefs ?? {})) {
                const isPassword = key === "passwordSecret" || key === "password";
                const isGateway = key === "gatewayPasswordSecret" || key === "gatewayPassword";
                if ((isPassword && password.length > 0) || (isGateway && gatewayPassword.length > 0)) {
                  delete secretRefs[key];
                  continue;
                }
                let value: string;
                try {
                  value = await this.vault!.get(oldName);
                } catch (cause) {
                  throw new Error(
                    `cannot copy the ${key} of the source connection: ${cause instanceof Error ? cause.message : String(cause)}`,
                  );
                }
                const prefix = `connections/${source.id}/`;
                const suffix = oldName.startsWith(prefix)
                  ? oldName.slice(prefix.length)
                  : (oldName.split("/").pop() ?? oldName);
                const secretName = `connections/${id}/${suffix}`;
                await this.vault!.set(secretName, value);
                secretRefs[key] = secretName;
              }
            }
            // Storing the password IS the point of the vault: the value goes
            // into the pass store and the database only gets the secret name.
            if (password.length > 0) {
              this.requireOpenVault();
              const secretName = `connections/${id}/password`;
              await this.vault!.set(secretName, password);
              secretRefs = { ...secretRefs, passwordSecret: secretName };
            }
            // The gateway password of an RDP connection is a second secret:
            // never a payload field, never in argv (it reaches FreeRDP on
            // stdin).
            if (gatewayPassword.length > 0) {
              this.requireOpenVault();
              const secretName = `connections/${id}/gateway-password`;
              await this.vault!.set(secretName, gatewayPassword);
              secretRefs = { ...secretRefs, gatewayPasswordSecret: secretName };
            }
            const conn = this.store!.createConnection({
              id, groupId, name, protocol, host, port, username, tags, note,
              payload,
              secretRefs,
            });
            this.sendJson(res, 201, { connection: conn });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      // /api/connections/:id/test — probe the host (0.21.10): public key
      // first (BatchMode), then the stored password; success records
      // payload.auth ("key"/"password"), a failure leaves the flag as it is.
      const connectionTestMatch = /^\/api\/connections\/(.+)\/test$/.exec(url.pathname);
      if (connectionTestMatch && this.store) {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        const testId = this.decodePathSegment(connectionTestMatch[1]);
        if (testId === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        const testConn = this.store.getConnection(testId);
        if (!testConn) { this.sendJson(res, 404, { error: "not found" }); return; }
        if (testConn.protocol !== "ssh") {
          this.sendJson(res, 400, { error: "the connection test supports ssh only" });
          return;
        }
        void this.sshProbe(testConn, this.vault ?? null).then((result) => {
          let connection = testConn;
          if (result.ok && (result.auth === "key" || result.auth === "password")) {
            const payload = { ...(testConn.payload ?? {}) };
            payload.auth = result.auth;
            connection = this.store!.updateConnection(testId, { payload }) ?? testConn;
          }
          this.sendJson(res, 200, {
            ok: result.ok,
            auth: result.auth,
            message: result.message,
            connection,
          });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/connections/:id/copy-key — deploy the public key into the remote
      // authorized_keys (0.25.11, H3). ssh-copy-id semantics over the plugin's
      // own ssh launch path: identity and stored password are reused, the key
      // is appended only when absent, and the response never echoes a secret.
      const connectionCopyKeyMatch = /^\/api\/connections\/(.+)\/copy-key$/.exec(url.pathname);
      if (connectionCopyKeyMatch && this.store) {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        const copyKeyId = this.decodePathSegment(connectionCopyKeyMatch[1]);
        if (copyKeyId === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        const copyKeyConnection = this.store.getConnection(copyKeyId);
        if (!copyKeyConnection) { this.sendJson(res, 404, { error: "not found" }); return; }
        void copyPublicKey(copyKeyConnection, {
          vault: this.vault ?? null,
          ...(this.options.sshExec ? { exec: this.options.sshExec } : {}),
        }).then((result) => {
          this.sendJson(res, 200, result);
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      const connectionMatch = /^\/api\/connections\/(.+)$/.exec(url.pathname);
      if (connectionMatch && this.store) {
        const id = this.decodePathSegment(connectionMatch[1]);
        if (id === null) { this.sendJson(res, 400, { error: "malformed path" }); return; }
        if (req.method === "GET") {
          const conn = this.store.getConnection(id);
          if (!conn) { this.sendJson(res, 404, { error: "not found" }); return; }
          this.sendJson(res, 200, { connection: conn });
          return;
        }
        if (req.method === "PATCH") {
          void this.readJsonBody(req).then(async (body) => {
            const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
            const existing = this.store!.getConnection(id);
            if (!existing) { this.sendJson(res, 404, { error: "not found" }); return; }
            const patch: { groupId?: string | null; name?: string; protocol?: string; host?: string; port?: number | null; username?: string; tags?: string[]; note?: string; payload?: Record<string, unknown>; secretRefs?: Record<string, string> } = {};
            if ("groupId" in b) patch.groupId = b.groupId === null ? null : String(b.groupId);
            if ("name" in b) patch.name = String(b.name);
            if ("protocol" in b) patch.protocol = String(b.protocol);
            if ("host" in b) patch.host = String(b.host);
            if ("port" in b) patch.port = b.port === null ? null : Number(b.port);
            if ("username" in b) patch.username = String(b.username);
            if ("tags" in b) patch.tags = Array.isArray(b.tags) ? (b.tags as unknown[]).map(String) : [];
            if ("note" in b) patch.note = String(b.note ?? "");
            if ("payload" in b) {
              const effectiveProtocol = "protocol" in b ? String(b.protocol) : existing.protocol;
              patch.payload = validatePayload(effectiveProtocol, b.payload);
              delete patch.payload!.gatewayPassword;
            }
            if ("secretRefs" in b) patch.secretRefs = b.secretRefs as Record<string, string>;
            // A changed target invalidates the recorded auth method (0.21.10):
            // back to "unknown" until the next successful test. An explicit
            // payload in the patch wins.
            if (!("payload" in b)) {
              const targetChanged =
                ("host" in b && String(b.host) !== existing.host) ||
                ("port" in b && (b.port === null || b.port === undefined ? null : Number(b.port)) !== existing.port) ||
                ("username" in b && String(b.username ?? "") !== existing.username) ||
                ("protocol" in b && String(b.protocol) !== existing.protocol);
              if (targetChanged && existing.payload && existing.payload.auth !== undefined) {
                const payload = { ...existing.payload };
                delete payload.auth;
                patch.payload = payload;
              }
            }
            // Password edits: a non-empty value stores/updates the secret, an
            // empty one clears it, an absent field leaves it untouched.
            if ("password" in b) {
              const refs = existing.secretRefs ?? {};
              const value = b.password === null || b.password === undefined ? "" : String(b.password);
              if (value.length > 0) {
                this.requireOpenVault();
                const secretName = refs.passwordSecret ?? refs.password ?? `connections/${id}/password`;
                await this.vault!.set(secretName, value);
                const next: Record<string, string> = {};
                for (const [key, entryValue] of Object.entries(refs)) {
                  if (key !== "password") next[key] = entryValue;
                }
                next.passwordSecret = secretName;
                patch.secretRefs = next;
              } else {
                const secretName = refs.passwordSecret ?? refs.password;
                if (secretName && this.vault) {
                  try { await this.vault.delete(secretName); } catch { /* already gone */ }
                }
                const next: Record<string, string> = {};
                for (const [key, entryValue] of Object.entries(refs)) {
                  if (key !== "password" && key !== "passwordSecret") next[key] = entryValue;
                }
                patch.secretRefs = next;
              }
            }
            // RD Gateway password edits mirror the connection password: a
            // non-empty value stores it, an empty one clears it, absence keeps
            // it. Only meaningful for an RDP connection.
            const protocolAfter = "protocol" in b ? String(b.protocol) : existing.protocol;
            if ("gatewayPassword" in b && protocolAfter === "rdp") {
              const refs = existing.secretRefs ?? {};
              const value =
                b.gatewayPassword === null || b.gatewayPassword === undefined ? "" : String(b.gatewayPassword);
              if (value.length > 0) {
                this.requireOpenVault();
                const secretName =
                  refs.gatewayPasswordSecret ?? refs.gatewayPassword ?? `connections/${id}/gateway-password`;
                await this.vault!.set(secretName, value);
                const next: Record<string, string> = {};
                for (const [key, entryValue] of Object.entries(refs)) {
                  if (key !== "gatewayPassword") next[key] = entryValue;
                }
                next.gatewayPasswordSecret = secretName;
                patch.secretRefs = next;
              } else {
                const secretName = refs.gatewayPasswordSecret ?? refs.gatewayPassword;
                if (secretName && this.vault) {
                  try { await this.vault.delete(secretName); } catch { /* already gone */ }
                }
                const next: Record<string, string> = {};
                for (const [key, entryValue] of Object.entries(refs)) {
                  if (key !== "gatewayPassword" && key !== "gatewayPasswordSecret") next[key] = entryValue;
                }
                patch.secretRefs = next;
              }
            }
            const conn = this.store!.updateConnection(id, patch);
            if (!conn) { this.sendJson(res, 404, { error: "not found" }); return; }
            this.sendJson(res, 200, { connection: conn });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        if (req.method === "DELETE") {
          const ok = this.store.deleteConnection(id);
          this.sendJson(res, ok ? 200 : 404, ok ? { ok: true } : { error: "not found" });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }
      // /api/export — full copy of groups + connections + their secrets
      // (0.20.10): one JSON file, optionally sealed with a passphrase,
      // importable on another machine (sshpilot-style backup).
      if (url.pathname === "/api/export") {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        if (!this.store) { this.sendJson(res, 503, { error: "store unavailable" }); return; }
        void this.readJsonBody(req).then(async (body) => {
          const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
          const result = await buildExportBundle(this.store!, this.vault, {
            passphrase: typeof b.passphrase === "string" ? b.passphrase : "",
            pluginVersion: this.version,
          });
          res.writeHead(200, {
            "Content-Type": "application/json; charset=utf-8",
            "Content-Disposition": `attachment; filename="${result.filename}"`,
            "Cache-Control": "no-store",
          });
          res.end(result.content);
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/import — restore a bundle; mode "merge" (default) keeps what is
      // there and updates matching connections, "replace" wipes first.
      if (url.pathname === "/api/import") {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        if (!this.store) { this.sendJson(res, 503, { error: "store unavailable" }); return; }
        void this.readJsonBody(req).then(async (body) => {
          const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
          const file = typeof b.file === "string" ? b.file : "";
          const mode = b.mode === "replace" ? ("replace" as const) : ("merge" as const);
          const bundle = openBundle(file, typeof b.passphrase === "string" ? b.passphrase : undefined);
          if (bundleHasSecrets(bundle)) this.requireOpenVault();
          const report = await importBundle(this.store!, this.vault, bundle, { mode });
          this.sendJson(res, 200, { ok: true, ...report });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/import/motty — import ssh/rdp/vnc hosts from a Motty backup
      // (`.mottybak`): Argon2id + AES-256-GCM envelope, mapped onto the
      // plugin's bundle and applied with merge semantics (1.3.1).
      if (url.pathname === "/api/import/motty") {
        if (req.method !== "POST") { this.sendJson(res, 405, { error: "method not allowed" }); return; }
        if (!this.store) { this.sendJson(res, 503, { error: "store unavailable" }); return; }
        void this.readJsonBody(req).then(async (body) => {
          const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
          const file = typeof b.file === "string" ? b.file : "";
          if (file.length === 0) throw new Error("file is required");
          const password =
            typeof b.password === "string"
              ? b.password
              : typeof b.passphrase === "string"
                ? b.passphrase
                : "";
          const mode = b.mode === "replace" ? ("replace" as const) : ("merge" as const);
          const report = await importMottyBackup(this.store!, this.vault, file, password, {
            mode,
            pluginVersion: this.version,
          });
          this.sendJson(res, 200, { ok: true, ...report });
        }).catch((cause) => {
          this.sendRouteError(res, cause);
        });
        return;
      }
      // /api/ghostty/import
      if (url.pathname === "/api/ghostty/import") {
        if (req.method === "GET") {
          this.sendJson(res, 200, previewGhosttyImport());
          return;
        }
        if (req.method === "POST") {
          void this.readJsonBody(req).then((body) => {
            const settings = (body && typeof body === "object" && "settings" in body)
              ? (body as { settings: unknown }).settings
              : body;
            applyGhosttySettings(settings as never);
            this.sendJson(res, 200, { ok: true, settings: loadGhosttySettings() });
          }).catch((cause) => {
            this.sendRouteError(res, cause);
          });
          return;
        }
        this.sendJson(res, 405, { error: "method not allowed" });
        return;
      }

      this.sendJson(res, 404, { error: "not found" });
      return;
    }

    this.serveStatic(req, res, url);
  }
  /** Number of open SSE subscriptions. */
  get sseSubscribers(): number {
    return this.eventClients.size;
  }

  broadcastSse(eventName: string, data: unknown): void {
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.eventClients) {
      try {
        client.write(payload);
      } catch {
        this.eventClients.delete(client);
      }
    }
  }

  private serveEvents(req: http.IncomingMessage, res: http.ServerResponse): void {
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store",
      Connection: "keep-alive",
    });
    res.write("retry: 3000\n\n");
    this.eventClients.add(res);
    if (this.eventTicker === null) {
      this.eventTicker = setInterval(() => {
        for (const client of this.eventClients) {
          try {
            client.write(": heartbeat\n\n");
          } catch {
            this.eventClients.delete(client);
          }
        }
      }, 15_000);
    }
    req.on("close", () => {
      this.eventClients.delete(res);
      if (this.eventClients.size === 0 && this.eventTicker !== null) {
        clearInterval(this.eventTicker);
        this.eventTicker = null;
      }
    });
  }

  /**
   * Connection passwords can only be stored in an open storage (0.19.10):
   * setup and unlock happen once, in the Remote Control panel, so by the time
   * a password arrives here the vault must already be unlocked. Throws a
   * user-readable message pointing at the panel when it is not.
   */
  private requireOpenVault(): void {
    if (!this.vault) throw new Error("vault unavailable");
    const status = this.vault.status();
    if (!status.initialized) {
      throw new Error(
        "secret storage is not initialized: open the Remote Control panel and create the master password first",
      );
    }
    if (!status.unlocked) {
      throw new Error("vault is locked: unlock it with the master password in the Remote Control panel");
    }
  }

  private readJsonBody(req: http.IncomingMessage): Promise<unknown> {
    return new Promise((resolve, reject) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let done = false;
      const fail = (cause: unknown): void => {
        if (done) return;
        done = true;
        reject(cause instanceof Error ? cause : new Error(String(cause)));
      };
      req.on("data", (chunk) => {
        if (done) return;
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        size += buffer.length;
        if (size > MAX_JSON_BODY_BYTES) {
          fail(new RequestBodyTooLargeError());
          req.resume();
          return;
        }
        chunks.push(buffer);
      });
      req.on("end", () => {
        if (done) return;
        done = true;
        const text = Buffer.concat(chunks).toString("utf8").trim();
        if (text.length === 0) {
          resolve({});
          return;
        }
        try {
          resolve(JSON.parse(text));
        } catch (cause) {
          reject(cause instanceof Error ? cause : new Error(String(cause)));
        }
      });
      req.on("error", fail);
    });
  }

  /** Decodes one URL path segment; malformed percent escapes answer 400 instead of throwing. */
  private decodePathSegment(value: string): string | null {
    try {
      return decodeURIComponent(value);
    } catch {
      return null;
    }
  }

  /** Answers a route failure, mapping an oversized body to 413. */
  private sendRouteError(res: http.ServerResponse, cause: unknown): void {
    const status = cause instanceof RequestBodyTooLargeError ? 413 : 400;
    this.sendJson(res, status, { error: cause instanceof Error ? cause.message : String(cause) });
  }

  /** The cookie the tokenized page request installs (see `handleRequest`). */
  private sessionCookie(): string {
    return `rc_session=${this.token}; HttpOnly; SameSite=Strict; Path=/`;
  }

  private authorized(req: http.IncomingMessage, url: URL): boolean {
    const fromQuery = url.searchParams.get("token");
    if (fromQuery !== null && this.tokenMatches(fromQuery)) return true;
    const cookie = req.headers.cookie;
    if (typeof cookie === "string") {
      for (const part of cookie.split(";")) {
        const separator = part.indexOf("=");
        if (separator < 0) continue;
        if (part.slice(0, separator).trim() !== "rc_session") continue;
        if (this.tokenMatches(part.slice(separator + 1).trim())) return true;
      }
    }
    const header = req.headers.authorization;
    if (typeof header === "string") {
      const match = /^Bearer\s+(.+)$/i.exec(header.trim());
      if (match && this.tokenMatches(match[1].trim())) return true;
    }
    return false;
  }

  private tokenMatches(provided: string): boolean {
    const expected = Buffer.from(this.token, "utf8");
    const actual = Buffer.from(provided, "utf8");
    if (expected.length !== actual.length) return false;
    return timingSafeEqual(expected, actual);
  }

  private serveStatic(req: http.IncomingMessage, res: http.ServerResponse, url: URL): void {
    if (req.method !== "GET" && req.method !== "HEAD") {
      this.sendJson(res, 405, { error: "method not allowed" });
      return;
    }
    const indexFile = path.join(this.consoleDir, "index.html");
    if (!fs.existsSync(indexFile)) {
      this.sendHtml(res, 200, PLACEHOLDER_HTML, req.method === "HEAD");
      return;
    }
    const root = path.resolve(this.consoleDir);
    let decoded: string;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      this.sendJson(res, 400, { error: "malformed path" });
      return;
    }
    const relative = decoded.replace(/^\/+/, "");
    const candidate = path.resolve(root, relative);
    const inside = candidate === root || candidate.startsWith(`${root}${path.sep}`);
    if (relative.length > 0 && inside && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
      this.sendFile(res, candidate, req.method === "HEAD");
      return;
    }
    if (path.extname(relative).length === 0) {
      this.sendFile(res, indexFile, req.method === "HEAD");
      return;
    }
    this.sendJson(res, 404, { error: "not found" });
  }

  private sendFile(res: http.ServerResponse, file: string, headOnly: boolean): void {
    let data: Buffer;
    try {
      data = fs.readFileSync(file);
    } catch {
      this.sendJson(res, 404, { error: "not found" });
      return;
    }
    res.writeHead(200, {
      "Content-Type": contentTypeFor(file),
      "Content-Length": data.byteLength,
      "Cache-Control": "no-store",
    });
    if (headOnly) res.end();
    else res.end(data);
  }

  private sendHtml(res: http.ServerResponse, status: number, html: string, headOnly: boolean): void {
    const body = Buffer.from(html, "utf8");
    res.writeHead(status, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": body.byteLength,
      "Cache-Control": "no-store",
    });
    if (headOnly) res.end();
    else res.end(body);
  }

  private sendJson(res: http.ServerResponse, status: number, body: unknown): void {
    const payload = `${JSON.stringify(body)}\n`;
    res.writeHead(status, {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Length": Buffer.byteLength(payload),
      "Cache-Control": "no-store",
    });
    res.end(payload);
  }
}
