import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { PLUGIN_VERSION } from "../shared/version";
import { SERVER_VERSION } from "../server/mcp-jsonrpc";

/**
 * The MCP handshake announces a version to every agent. It used to announce
 * `0.1.1` forever because the constant was never touched when the plugin moved
 * on; these assertions make that drift impossible.
 */
describe("version", () => {
  it("matches package.json", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf-8"),
    ) as { version?: unknown };
    expect(pkg.version).toBe(PLUGIN_VERSION);
  });

  it("is the version the MCP server reports", () => {
    expect(SERVER_VERSION).toBe(PLUGIN_VERSION);
  });
});
