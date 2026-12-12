/**
 * Single source of truth for the plugin version that is reported over MCP and
 * shown by `memory-flash.status`.
 *
 * The stdio bundle cannot read `package.json` at runtime (it is copied to
 * `$PASEO_HOME/plugins/memory-flash/mcp-server.js`, outside the checkout), so
 * the constant lives in source. `tests/version.test.ts` fails when it drifts
 * from `package.json`, which is what used to happen: the server announced
 * `0.1.1` while the plugin was at `0.15.1`.
 */
export const PLUGIN_VERSION = "0.19.2";
