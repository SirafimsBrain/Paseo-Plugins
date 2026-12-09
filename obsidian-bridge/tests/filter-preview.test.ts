import { afterEach, describe, expect, it } from "vitest";
import { previewVaultFilters } from "../server/vault";
import { makeWorkspace, type TestWorkspace } from "./fixtures";

/**
 * 0.32.0: the settings screen counts what the include folders and exclude globs
 * keep before it saves them. The numbers come from the scanner's own walk, so a
 * glob that hides a folder shows up as a smaller `included`, not as a surprise
 * after the next scan.
 */

const workspaces: TestWorkspace[] = [];

function workspace(): TestWorkspace {
  const created = makeWorkspace({
    "root.md": "# Root\n",
    "notes/a.md": "# A\n",
    "notes/b.md": "# B\n",
    "Private/secret.md": "# Secret\n",
    "secrets.md": "# Secret\n",
  });
  workspaces.push(created);
  return created;
}

afterEach(() => {
  while (workspaces.length > 0) workspaces.pop()?.cleanup();
});

describe("previewVaultFilters", () => {
  it("counts kept and dropped notes and names a sample of the dropped ones", () => {
    const created = workspace();
    const preview = previewVaultFilters(created.vault, {
      includeFolders: "",
      excludeGlobs: "Private/**, **/secrets.md",
    });
    expect(preview.ok).toBe(true);
    expect(preview.total).toBe(5);
    expect(preview.included).toBe(3);
    expect(preview.excluded).toBe(2);
    expect(preview.sampleExcluded).toContain("secrets.md");
    expect(preview.sampleExcluded).toContain("Private/secret.md");
    expect(preview.error).toBeNull();
  });

  it("keeps everything when the rules are empty", () => {
    const created = workspace();
    const preview = previewVaultFilters(created.vault, { includeFolders: "", excludeGlobs: "" });
    expect(preview.included).toBe(preview.total);
    expect(preview.excluded).toBe(0);
    expect(preview.sampleExcluded).toEqual([]);
  });

  it("honors an include folder and reports a missing directory as an error", () => {
    const created = workspace();
    const preview = previewVaultFilters(created.vault, {
      includeFolders: "notes",
      excludeGlobs: "",
    });
    expect(preview.included).toBe(2);
    expect(preview.ok).toBe(true);

    const missing = previewVaultFilters("", { includeFolders: "", excludeGlobs: "" });
    expect(missing.ok).toBe(false);
    expect(missing.error).toBeTruthy();
  });
});
