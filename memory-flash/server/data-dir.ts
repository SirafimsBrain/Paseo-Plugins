/**
 * Plugin data directory (Paseo 0.23.0 `server.dataDir`).
 *
 * Paseo now gives each plugin a data directory at
 * `$PASEO_HOME/plugin-data/<pluginId>` that survives reloads, updates and a
 * remove/reinstall cycle. Older hosts have no `server.dataDir`, and standalone
 * processes (the spawned MCP server, tests) do not get it either, so the legacy
 * `$PASEO_HOME/plugins/memory-flash` location stays the fallback.
 *
 * The stable `mcp-server.js` copy stays in the legacy directory on purpose:
 * agent configurations saved by earlier versions name that absolute path.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const PLUGIN_ID = "memory-flash";

let configuredDataDir: string | null = null;

function paseoHome(): string {
  const configured = process.env.PASEO_HOME;
  return configured && configured.trim().length > 0
    ? configured
    : path.join(os.homedir(), ".paseo");
}

/** Legacy location used before Paseo 0.23.0. */
export function legacyPluginDataDir(): string {
  return path.join(paseoHome(), "plugins", PLUGIN_ID);
}

function defaultPluginDataDir(): string {
  return path.join(paseoHome(), "plugin-data", PLUGIN_ID);
}

/**
 * Directory this process should use for plugin data. With `configureDataDir`
 * called from the server entry it is `server.dataDir`; otherwise the new
 * location when it already exists, else the legacy one.
 */
export function pluginDataDir(): string {
  if (configuredDataDir !== null) return configuredDataDir;
  const next = defaultPluginDataDir();
  return fs.existsSync(next) ? next : legacyPluginDataDir();
}

function movePath(source: string, target: string): void {
  if (path.resolve(source) === path.resolve(target)) return;
  try {
    if (!fs.existsSync(source) || fs.existsSync(target)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      fs.renameSync(source, target);
    } catch {
      fs.cpSync(source, target, { recursive: true });
      fs.rmSync(source, { recursive: true, force: true });
    }
  } catch {
    // Leave the legacy data in place when it cannot be moved.
  }
}

/** Adopts `server.dataDir` and moves legacy data files into it once. */
export function configureDataDir(dataDir: string | undefined): void {
  if (!dataDir) return;
  configuredDataDir = dataDir;
  const legacy = legacyPluginDataDir();
  for (const name of [
    "memory.db",
    "memory.db-wal",
    "memory.db-shm",
    "workspaces.json",
    "hosts.json",
    "daemon-heartbeat.json",
  ]) {
    movePath(path.join(legacy, name), path.join(dataDir, name));
  }
}
