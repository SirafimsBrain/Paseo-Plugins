import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  forgetWorkspaceTrust,
  isUntrusted,
  recordPathTrust,
  recordWorkspaceTrust,
  resetTrustCache,
} from "../server/untrusted";

describe("untrusted workspace ledger (0.9.3)", () => {
  let home: string;
  let previous: string | undefined;

  beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "sm-trust-"));
    previous = process.env.PASEO_HOME;
    process.env.PASEO_HOME = home;
    resetTrustCache();
  });

  afterEach(() => {
    if (previous === undefined) delete process.env.PASEO_HOME;
    else process.env.PASEO_HOME = previous;
    resetTrustCache();
    fs.rmSync(home, { recursive: true, force: true });
  });

  it("treats an unrecorded workspace as trusted", () => {
    expect(isUntrusted({ workspaceId: "ws_unknown", cwd: "/tmp/whatever" })).toBe(false);
  });

  it("remembers a workspace created untrusted", () => {
    recordWorkspaceTrust({ id: "ws_1", cwd: home, untrusted: true });
    expect(isUntrusted({ workspaceId: "ws_1" })).toBe(true);
    expect(isUntrusted({ workspaceId: "ws_1", cwd: home })).toBe(true);
    expect(isUntrusted({ workspaceId: "ws_other" })).toBe(false);
  });

  it("inherits the flag for a cwd inside an untrusted worktree", () => {
    const worktree = path.join(home, "wt");
    recordPathTrust(worktree, true);
    expect(isUntrusted({ cwd: path.join(worktree, "packages", "app") })).toBe(true);
    expect(isUntrusted({ cwd: `${worktree}-sibling` })).toBe(false);
  });

  it("forgets a workspace once it is archived", () => {
    recordWorkspaceTrust({ id: "ws_2", cwd: path.join(home, "w2"), untrusted: true });
    forgetWorkspaceTrust("ws_2");
    expect(isUntrusted({ workspaceId: "ws_2" })).toBe(false);
  });

  it("survives a corrupt ledger file", () => {
    fs.mkdirSync(path.join(home, "plugins", "session-manager"), { recursive: true });
    fs.writeFileSync(
      path.join(home, "plugins", "session-manager", "workspace-trust.json"),
      "{not json",
    );
    resetTrustCache();
    expect(isUntrusted({ workspaceId: "ws_1", cwd: home })).toBe(false);
  });
});
