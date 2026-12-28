import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * Filesystem locations for this plugin.
 *
 * The index deliberately lives outside the vault: it does not pollute the
 * user's note tree, is never synced, and survives plugin updates. One database
 * per vault, keyed by a short hash of the vault path.
 */

/** `$PASEO_HOME` when set, else `~/.paseo` — the same rule the daemon uses. */
export function paseoHome(): string {
  const configured = process.env.PASEO_HOME;
  return configured && configured.trim().length > 0
    ? configured.trim()
    : path.join(os.homedir(), ".paseo");
}

let configuredDataDir: string | null = null;

/** Legacy location used before Paseo 0.23.0. */
export function legacyPluginDataDir(): string {
  return path.join(paseoHome(), "plugins", "obsidian-bridge");
}

function defaultPluginDataDir(): string {
  return path.join(paseoHome(), "plugin-data", "obsidian-bridge");
}

/**
 * Plugin data directory. Paseo 0.23.0 passes `server.dataDir`
 * (`$PASEO_HOME/plugin-data/obsidian-bridge`); when it is configured it wins,
 * otherwise the new location is used once it exists, else the legacy folder.
 * Standalone installations resolve `bridgeHome()` from their own home instead.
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

/** Adopts `server.dataDir` and moves legacy data into it once (Paseo plugin only). */
export function configureDataDir(dataDir: string | undefined): void {
  if (!dataDir) return;
  configuredDataDir = dataDir;
  const legacy = legacyPluginDataDir();
  for (const name of [
    "settings.json",
    "vaults",
    "models",
    "locks",
    "enrichment-state.json",
  ]) {
    movePath(path.join(legacy, name), path.join(dataDir, name));
  }
}

/**
 * Root of a standalone installation (0.23.18).
 *
 * `obsidian-bridge-install.sh` installs the bundled server outside Paseo, into
 * `~/.agents/obsidian-bridge-mcp` by default, and sets `OBSIDIAN_BRIDGE_HOME`
 * to that directory. The settings file, the model cache and the per-vault
 * indexes then live under the installation, so a standalone server never
 * creates or writes a Paseo home that the user may not even have.
 *
 * The variable is optional: a bundle that sits next to an `install.json` — the
 * layout the installer writes — is recognised by its own path, so an agent
 * configuration that forgets the variable still resolves the right home. A
 * Paseo installation satisfies neither condition and keeps its locations
 * exactly as they were.
 */
export function bridgeHome(): string {
  const configured = (process.env.OBSIDIAN_BRIDGE_HOME ?? "").trim();
  if (configured.length > 0) return resolveVaultRoot(configured);
  return standaloneHomeFromEntry() ?? pluginDataDir();
}

/** True when this process serves a standalone installation, not the Paseo plugin. */
export function isStandaloneBridge(): boolean {
  if ((process.env.OBSIDIAN_BRIDGE_HOME ?? "").trim().length > 0) return true;
  return standaloneHomeFromEntry() !== null;
}

/**
 * Where generated data lives: `<bridgeHome>/data` standalone, `<bridgeHome>`
 * itself under Paseo (whose data directory already is a plugin-private folder).
 */
export function bridgeDataDir(): string {
  return isStandaloneBridge() ? path.join(bridgeHome(), "data") : bridgeHome();
}

/**
 * Installation root inferred from the running bundle (`dist/mcp-server.js`),
 * or `null`. Only a directory the installer created carries `install.json`.
 *
 * Resolved once: a long-lived MCP process must not switch between the Paseo
 * and standalone layouts if the file disappears while it is running. A
 * symlinked launcher is resolved to the real bundle first.
 */
let cachedStandaloneHome: string | null | undefined;
function standaloneHomeFromEntry(): string | null {
  if (cachedStandaloneHome !== undefined) return cachedStandaloneHome;
  const entry = process.argv[1];
  if (!entry) return (cachedStandaloneHome = null);
  let resolved = path.resolve(entry);
  try {
    resolved = fs.realpathSync(resolved);
  } catch {
    // A vanished or unreadable entry is handled by the stat below.
  }
  const home = path.dirname(path.dirname(resolved));
  try {
    cachedStandaloneHome = fs.statSync(path.join(home, "install.json")).isFile() ? home : null;
  } catch {
    cachedStandaloneHome = null;
  }
  return cachedStandaloneHome;
}

/**
 * Where a setting should be changed: the standalone `settings.json` or the
 * Paseo settings screen. Every refusal names the surface that actually exists.
 */
export function settingsKeyHint(key: string, paseoLabel?: string): string {
  if (isStandaloneBridge()) {
    return `Set \`${key}\` in \`${settingsMirrorPath()}\`.`;
  }
  return `Open Settings → Plugins → Obsidian Bridge and set ${paseoLabel ?? `\`${key}\``}.`;
}

/** The one setting every tool refuses without. */
export function vaultPathHint(): string {
  if (isStandaloneBridge()) {
    return (
      `Set \`vaultPath\` in \`${settingsMirrorPath()}\`, or run the installer again with ` +
      "`--vault <path>`."
    );
  }
  return "Open Settings → Plugins → Obsidian Bridge and set the directory available to Paseo.";
}

/** Read-only refusals, whose Paseo label is the switch, not the key. */
export function readOnlyHint(): string {
  return settingsKeyHint("readOnly", "`readOnly` (the Refuse writes switch)");
}

/**
 * Where embedding models are cached.
 *
 * Deliberately under plugin data, never inside the checkout:
 * `transformers.js` defaults to `node_modules/@huggingface/transformers/.cache`,
 * which `paseo plugin update` replaces, so every update would re-download the
 * model (118 MB for e5-small q8).
 */
export function modelsDir(): string {
  return path.join(bridgeDataDir(), "models");
}

/**
 * Settings file the MCP bundle reads.
 *
 * Under Paseo it is the mirror the plugin writes; standalone it is the
 * installation's own `settings.json`, in the same format and with the same
 * `writtenBy` marker, so one reader serves both.
 */
export function settingsMirrorPath(): string {
  return path.join(bridgeHome(), "settings.json");
}

/**
 * Normalizes the configured directory into an absolute path.
 *
 * `~`, `~/…` and relative paths are resolved against the home directory, so a
 * value typed as `.obsidian/Main/Paseo` works the same for the plugin process
 * and for the MCP server spawned by an agent (which have different working
 * directories). Returns `""` when nothing is configured.
 */
export function resolveVaultRoot(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) return "";
  if (trimmed === "~") return path.resolve(os.homedir());
  if (trimmed.startsWith("~/")) return path.resolve(os.homedir(), trimmed.slice(2));
  if (path.isAbsolute(trimmed)) return path.resolve(trimmed);
  return path.resolve(os.homedir(), trimmed);
}

/** Stable per-vault identifier (12 hex chars of the absolute path's SHA-1). */
export function vaultId(vaultPath: string): string {
  return crypto.createHash("sha1").update(path.resolve(vaultPath)).digest("hex").slice(0, 12);
}

/** Directory holding one vault's index database. */
export function vaultIndexDir(vaultPath: string): string {
  return path.join(bridgeDataDir(), "vaults", vaultId(vaultPath));
}

/** SQLite file of one vault's index. */
export function indexPathFor(vaultPath: string): string {
  return path.join(vaultIndexDir(vaultPath), "index.db");
}
