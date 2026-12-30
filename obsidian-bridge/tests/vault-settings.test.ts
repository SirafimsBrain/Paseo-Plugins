import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { describeVaultSettings, readVaultSettings } from "../server/vault-settings";
import { dispatchTool } from "../server/mcp-tools";
import { makeWorkspace, runtimeSettings, type TestWorkspace } from "./fixtures";

const workspaces: TestWorkspace[] = [];
const tempDirs: string[] = [];

afterEach(() => {
  while (workspaces.length > 0) workspaces.pop()?.cleanup();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) fs.rmSync(dir, { recursive: true, force: true });
  }
});

function vault(files: Record<string, string> = {}): TestWorkspace {
  const created = makeWorkspace(files);
  workspaces.push(created);
  return created;
}

describe("readVaultSettings", () => {
  it("reads the link format and new-note settings from .obsidian and drops every other key", () => {
    const created = vault({
      ".obsidian/app.json": JSON.stringify({
        useMarkdownLinks: true,
        newLinkFormat: "absolute",
        newFileLocation: "folder",
        newFileFolderPath: "Notes",
        attachmentFolderPath: "Attachments",
        secretKey: "must-not-appear",
      }),
      ".obsidian/templates.json": JSON.stringify({ folder: "Templates" }),
      ".obsidian/daily-notes.json": JSON.stringify({ folder: "Daily", format: "YYYY-MM-DD" }),
    });

    const settings = readVaultSettings(created.vault);
    expect(settings).toMatchObject({
      linkFormat: "markdown",
      useMarkdownLinks: true,
      newLinkFormat: "absolute",
      newFileLocation: "folder",
      newFileFolderPath: "Notes",
      attachmentFolderPath: "Attachments",
      templatesFolder: "Templates",
      dailyNotesFolder: "Daily",
      dailyNotesFormat: "YYYY-MM-DD",
    });
    expect(JSON.stringify(settings)).not.toContain("secretKey");
    expect(JSON.stringify(settings)).not.toContain("must-not-appear");
  });

  it("answers Obsidian's defaults when the config files are missing or broken", () => {
    const created = vault({ ".obsidian/app.json": "{ not json" });
    expect(readVaultSettings(created.vault)).toMatchObject({
      linkFormat: "wikilink",
      useMarkdownLinks: false,
      newLinkFormat: "shortest",
      newFileLocation: "root",
      attachmentFolderPath: "/",
      templatesFolder: null,
    });
  });

  it("ignores an app.json symlinked outside the config folder", () => {
    const created = vault();
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), "obb-outside-"));
    tempDirs.push(outside);
    fs.writeFileSync(path.join(outside, "app.json"), JSON.stringify({ useMarkdownLinks: true }));
    fs.rmSync(path.join(created.vault, ".obsidian"), { recursive: true, force: true });
    fs.mkdirSync(path.join(created.vault, ".obsidian"), { recursive: true });
    fs.symlinkSync(path.join(outside, "app.json"), path.join(created.vault, ".obsidian", "app.json"));

    expect(readVaultSettings(created.vault)?.useMarkdownLinks).toBe(false);
  });

  it("returns null for a path that is not a directory", () => {
    expect(readVaultSettings("")).toBeNull();
    expect(readVaultSettings(path.join(os.tmpdir(), "obb-missing-vault-xyz"))).toBeNull();
  });

  it("describes the link format in one line", () => {
    const created = vault({
      ".obsidian/app.json": JSON.stringify({ useMarkdownLinks: false, newLinkFormat: "relative" }),
    });
    const text = describeVaultSettings(readVaultSettings(created.vault));
    expect(text).toContain("wikilinks");
    expect(text).toContain("relative");
  });
});

describe("obsidian_directories vaultSettings", () => {
  it("returns the vault settings and a one-line note without opening the index", async () => {
    const created = vault({
      ".obsidian/app.json": JSON.stringify({ useMarkdownLinks: true }),
    });
    const outcome = await dispatchTool("obsidian_directories", {}, runtimeSettings(created.vault));
    const structured = outcome.structuredContent as {
      vaultSettings: { useMarkdownLinks: boolean; linkFormat: string } | null;
      vaultSettingsNote: string;
    };
    expect(structured.vaultSettings).toMatchObject({ useMarkdownLinks: true, linkFormat: "markdown" });
    expect(structured.vaultSettingsNote).toContain("Markdown links");
  });
});
