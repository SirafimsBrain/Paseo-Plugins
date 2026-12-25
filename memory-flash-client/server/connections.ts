import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { Connection, ConnectionView } from "../shared/contracts";
import { connectionSchema } from "../shared/contracts";

/**
 * Connection registry for memory-flash-client.
 *
 * Each connection describes one remote memory host (a machine running
 * the memory-flash plugin with its HTTP MCP endpoint enabled): the MCP
 * URL plus the API key generated there. The file lives next to the
 * plugin data — `$PASEO_HOME/plugins/memory-flash-client/connections.json`
 * — mirroring how memory-flash keeps its `hosts.json`.
 *
 * Security: the API key is the client's credential to a remote host, so
 * the file is written with mode 0600 and directory 0700. It is never
 * written to git, agent prompts or logs, and the UI only ever sees the
 * secret's prefix.
 */

interface ConnectionsFile {
  version: 1;
  connections: Connection[];
}

export function paseoHome(): string {
  const configured = process.env.PASEO_HOME;
  return configured && configured.trim().length > 0
    ? configured
    : path.join(os.homedir(), ".paseo");
}

export function connectionsFilePath(): string {
  return path.join(paseoHome(), "plugins", "memory-flash-client", "connections.json");
}

/** Characters of the secret kept for UI recognition. */
const KEY_PREFIX_LENGTH = 12;

function prefixOf(secret: string): string {
  return secret.slice(0, KEY_PREFIX_LENGTH);
}

function load(): ConnectionsFile {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(connectionsFilePath(), "utf-8"));
    if (
      typeof parsed === "object" &&
      parsed !== null &&
      Array.isArray((parsed as ConnectionsFile).connections)
    ) {
      // Validate each record instead of trusting the file. A hand-edited entry
      // without a secret used to reach the agent config as
      // `Authorization: Bearer undefined`, which the memory host rejects with a
      // 401 that looks like a revoked key; an entry with a bad URL failed the
      // whole open. Invalid records are dropped, and the rest keep working.
      const connections = ((parsed as ConnectionsFile).connections as unknown[])
        .map((entry) => connectionSchema.safeParse(entry))
        .filter((result) => result.success)
        .map((result) => (result as { success: true; data: Connection }).data)
        .filter((connection) => validateConnectionUrl(connection.url) === null);
      return { version: 1, connections };
    }
  } catch {
    // Missing or corrupted file — start from an empty registry.
  }
  return { version: 1, connections: [] };
}

/**
 * Atomic write: a temp file in the same directory followed by a rename,
 * so a crash mid-write cannot truncate the registry. The directory and
 * file are created with owner-only permissions because the file holds API
 * keys.
 */
function save(file: ConnectionsFile): void {
  const target = connectionsFilePath();
  fs.mkdirSync(path.dirname(target), { recursive: true, mode: 0o700 });
  const temp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(temp, `${JSON.stringify(file, null, 2)}\n`, { encoding: "utf-8", mode: 0o600 });
  fs.renameSync(temp, target);
}

const HTTP_PROTOCOLS = new Set(["http:", "https:"]);

/** True when the input carries a real URL scheme instead of a host port. */
function hasExplicitScheme(value: string): boolean {
  const match = /^([a-z][a-z0-9+.-]*):/i.exec(value);
  if (match === null) return false;
  if (value.startsWith(`${match[1]}://`)) return true;
  // `host:1234` is a host and a port, not a scheme.
  return !/^\d+(\/|$)/.test(value.slice(match[1].length + 1));
}

/**
 * Normalizes a pasted endpoint: adds `http://` and the `/mcp` path.
 *
 * Only `http` and `https` are accepted. An explicit other scheme throws an
 * actionable error here instead of failing later inside `fetch` (which used to
 * report a generic network failure).
 */
export function normalizeUrl(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return trimmed;
  const withScheme = hasExplicitScheme(trimmed) ? trimmed : `http://${trimmed}`;
  let url: URL;
  try {
    url = new URL(withScheme);
  } catch {
    // Not parseable — hand the trimmed value back; the probe reports why.
    return trimmed;
  }
  if (!HTTP_PROTOCOLS.has(url.protocol)) {
    throw new Error(`Unsupported URL scheme "${url.protocol}". Use http:// or https://.`);
  }
  if (!url.pathname || url.pathname === "/") url.pathname = "/mcp";
  return url.toString();
}

/** Empty when the endpoint is usable, otherwise a user-facing reason. */
export function validateConnectionUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (trimmed.length === 0) return "The memory host URL is empty.";
  let normalized: string;
  try {
    normalized = normalizeUrl(trimmed);
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause);
  }
  try {
    const url = new URL(normalized);
    if (!HTTP_PROTOCOLS.has(url.protocol)) {
      return `Unsupported URL scheme "${url.protocol}". Use http:// or https://.`;
    }
    if (url.hostname.length === 0) {
      return "Enter a valid URL (http:// or https://).";
    }
    return null;
  } catch {
    return "Enter a valid URL (http:// or https://).";
  }
}

/** All connections, newest id last. */
export function listConnections(): Connection[] {
  return load().connections;
}

export function getConnection(id: string): Connection | null {
  return load().connections.find((entry) => entry.id === id) ?? null;
}

/**
 * Creates or updates a connection. `check` state (status / lastError /
 * checkedAt) is preserved from the existing record, since only the probe
 * may set it. Returns the new id.
 */
export function saveConnection(
  input: Omit<Connection, "keyPrefix" | "status" | "lastError" | "checkedAt">,
): { ok: boolean; id: string; error: string | null } {
  const file = load();
  const id =
    input.id && input.id.trim().length > 0
      ? input.id
      : `conn_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  const urlError = validateConnectionUrl(input.url);
  if (urlError !== null) {
    return { ok: false, id: input.id?.trim() ?? "", error: urlError };
  }
  const existing = file.connections.find((entry) => entry.id === id);
  const record: Connection = {
    ...input,
    id,
    url: normalizeUrl(input.url),
    keyPrefix: prefixOf(input.secret),
    status: existing?.status ?? "unknown",
    lastError: existing?.lastError ?? null,
    checkedAt: existing?.checkedAt ?? null,
  };
  const index = file.connections.findIndex((entry) => entry.id === id);
  if (index >= 0) file.connections[index] = record;
  else file.connections.push(record);
  save(file);
  return { ok: true, id, error: null };
}

export function deleteConnection(id: string): boolean {
  const file = load();
  const before = file.connections.length;
  file.connections = file.connections.filter((entry) => entry.id !== id);
  if (file.connections.length === before) return false;
  save(file);
  return true;
}

/** Persists the outcome of a probe for the settings UI. */
export function persistCheck(
  id: string,
  status: Connection["status"],
  lastError: string | null,
): void {
  const file = load();
  const connection = file.connections.find((entry) => entry.id === id);
  if (!connection) return;
  connection.status = status;
  connection.lastError = lastError;
  connection.checkedAt = new Date().toISOString();
  save(file);
}

/** A connection without its secret — the only shape the UI ever receives. */
export function toView(connection: Connection): ConnectionView {
  const { secret: _secret, ...view } = connection;
  return view;
}

export function listViews(): ConnectionView[] {
  return load().connections.map(toView);
}
