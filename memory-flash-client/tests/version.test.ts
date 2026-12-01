import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as path from "node:path";
import { PLUGIN_VERSION } from "../shared/version";

/** The MCP `clientInfo` version used to be a hard-coded `0.1.0`. */
describe("version", () => {
  it("matches package.json", () => {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), "package.json"), "utf-8"),
    ) as { version?: unknown };
    expect(pkg.version).toBe(PLUGIN_VERSION);
  });
});
