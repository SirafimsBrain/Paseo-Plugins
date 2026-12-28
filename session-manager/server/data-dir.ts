/**
 * Plugin data directory (Paseo 0.23.0 `server.dataDir`).
 *
 * Paseo now gives each plugin a data directory at
 * `$PASEO_HOME/plugin-data/<pluginId>` that survives reloads, updates and a
 * remove/reinstall cycle. Older hosts have no `server.dataDir`, and standalone
 * processes (tests, helper scripts) do not get it either, so the legacy
 * `$PASEO_HOME/plugins/session-manager` location stays the fallback.
 */

import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const PLUGIN_ID = "session-manager";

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

/** The configured `server.dataDir`, or `null` when the host did not provide one. */
export function configuredDataDirPath(): string | null {
  return configuredDataDir;
}

function movePath(source: string, target: string): void {
  if (path.resolve(source) === path.resolve(target)) return;
  try {
    if (!fs.existsSync(source) || fs.existsSync(target)) return;
    fs.mkdirSync(path.dirname(target), { recursive: true });
    try {
      fs.renameSync(source, target);
    } catch {
      // Cross-device move: copy, then remove the legacy copy.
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
  movePath(path.join(legacy, "workspace-trust.json"), path.join(dataDir, "workspace-trust.json"));
  movePath(path.join(paseoHome(), "session-manager-exports"), path.join(dataDir, "exports"));
}
