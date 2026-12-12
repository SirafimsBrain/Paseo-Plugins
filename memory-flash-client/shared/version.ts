/**
 * Single source of truth for the client plugin's version.
 *
 * `probe.ts` used to announce a hard-coded `0.1.0` in the MCP `clientInfo`
 * while the plugin was at `0.8.1`, so a memory host's log showed a client
 * version that never existed. The plugin server cannot read `package.json` at
 * runtime (Paseo bundles the entry), so the constant lives in source and
 * `tests/version.test.ts` keeps it equal to `package.json`.
 */
export const PLUGIN_VERSION = "0.19.1";
