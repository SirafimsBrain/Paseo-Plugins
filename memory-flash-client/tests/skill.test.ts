import { afterEach, beforeEach, describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

/**
 * Agent skill tests. The install targets are derived from `os.homedir()`,
 * so `HOME` is pointed at a temp directory for the suite — nothing is ever
 * written into the real agent skill directories.
 */

let tempHome: string;
const previousHome = process.env.HOME;
const previousKimiHome = process.env.KIMI_CODE_HOME;
const previousPiAgentDir = process.env.PI_CODING_AGENT_DIR;

beforeEach(() => {
  tempHome = fs.mkdtempSync(path.join(os.tmpdir(), "mfc-skill-home-"));
  process.env.HOME = tempHome;
  // Kimi Code CLI's own skills directory moves with `KIMI_CODE_HOME`, Pi's
  // with `PI_CODING_AGENT_DIR`; an inherited value would point the target at a
  // real directory.
  delete process.env.KIMI_CODE_HOME;
  delete process.env.PI_CODING_AGENT_DIR;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  if (previousKimiHome === undefined) delete process.env.KIMI_CODE_HOME;
  else process.env.KIMI_CODE_HOME = previousKimiHome;
  if (previousPiAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousPiAgentDir;
  fs.rmSync(tempHome, { recursive: true, force: true });
});

async function loadModule() {
  return import("../server/skill");
}

describe("remote memory skill", () => {
  it("is a valid SKILL.md with a name and description frontmatter", async () => {
    const { skillMarkdown } = await loadModule();
    const markdown = skillMarkdown();
    expect(markdown.startsWith("---\n")).toBe(true);
    expect(markdown).toContain("name: memory-flash-remote");
    expect(markdown).toContain("description:");
    // Frontmatter must close before the body starts.
    expect(markdown.indexOf("---", 4)).toBeGreaterThan(0);
  });

  it("names every tool a remote memory host serves", async () => {
    const { REMOTE_TOOL_NAMES, skillMarkdown } = await loadModule();
    const markdown = skillMarkdown();
    // The description is what an agent reads before the body, so every tool
    // has to appear there as well as in the tool list.
    expect(REMOTE_TOOL_NAMES).toEqual([
      "memory_save",
      "memory_search",
      "memory_get",
      "memory_update",
      "memory_delete",
      "memory_list_by_tag",
      "memory_handoff",
      "memory_stats",
      "memory_diagnose",
    ]);
    for (const name of REMOTE_TOOL_NAMES) {
      expect(markdown).toContain(name);
    }
  });

  it("drives intensive read and write behaviour", async () => {
    const { skillMarkdown } = await loadModule();
    const markdown = skillMarkdown();
    // Read: more than one search, and never trust a fragment.
    expect(markdown).toContain("2-4");
    expect(markdown).toContain("memory_get");
    expect(markdown).toContain("memory_list_by_tag");
    expect(markdown).toContain("memory_stats");
    // Write: every bugfix, positive results, corrections, dedup before save.
    expect(markdown).toContain("Every bugfix is recorded");
    expect(markdown).toContain("Record positive results");
    expect(markdown).toContain("User corrections are decisions");
    expect(markdown).toContain("Search before you save");
    expect(markdown).toContain("memory_update");
    // Always a handoff, and the shared-base tagging rule.
    expect(markdown).toContain("memory_handoff");
    expect(markdown).toContain("untagged memory is lost memory");
  });

  it("explains the remote specifics: shared host, scope, several hosts", async () => {
    const { skillMarkdown } = await loadModule();
    const markdown = skillMarkdown();
    expect(markdown).toContain("memory host");
    expect(markdown).toContain("insufficient-scope");
    expect(markdown).toContain("read");
    expect(markdown).toContain("write");
    expect(markdown).toContain("identically");
  });

  it("installs, reports status and uninstalls into a target directory", async () => {
    const { SKILL_NAME, installSkill, skillFiles, skillMarkdown, skillStatuses, uninstallSkill } =
      await loadModule();

    const before = skillStatuses();
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((row) => row.installed === false)).toBe(true);

    const result = installSkill("agents");
    expect(result.ok).toBe(true);
    expect(result.path).toBe(path.join(tempHome, ".agents", "skills", SKILL_NAME, "SKILL.md"));
    expect(fs.readFileSync(result.path!, "utf-8")).toBe(skillMarkdown());

    const after = skillStatuses();
    expect(after.find((row) => row.id === "agents")?.installed).toBe(true);
    expect(after.find((row) => row.id === "agents")?.upToDate).toBe(true);

    expect(skillFiles()).toEqual([{ name: "SKILL.md", content: skillMarkdown() }]);

    expect(uninstallSkill("agents").ok).toBe(true);
    expect(fs.existsSync(result.path!)).toBe(false);
    expect(skillStatuses().find((row) => row.id === "agents")?.installed).toBe(false);
  });

  it("offers Kimi Code CLI, following KIMI_CODE_HOME", async () => {
    const { SKILL_NAME, installSkill, skillStatuses, uninstallSkill } = await loadModule();

    const kimi = skillStatuses().find((row) => row.id === "kimi");
    expect(kimi?.path).toBe(
      path.join(tempHome, ".kimi-code", "skills", SKILL_NAME, "SKILL.md"),
    );

    const moved = path.join(tempHome, "kimi-root");
    process.env.KIMI_CODE_HOME = moved;
    expect(skillStatuses().find((row) => row.id === "kimi")?.path).toBe(
      path.join(moved, "skills", SKILL_NAME, "SKILL.md"),
    );

    expect(installSkill("kimi").ok).toBe(true);
    expect(fs.existsSync(path.join(moved, "skills", SKILL_NAME, "SKILL.md"))).toBe(true);
    expect(uninstallSkill("kimi").ok).toBe(true);
    delete process.env.KIMI_CODE_HOME;
  });

  it("offers Pi, following PI_CODING_AGENT_DIR", async () => {
    const { SKILL_NAME, installSkill, skillStatuses, uninstallSkill } = await loadModule();

    const pi = skillStatuses().find((row) => row.id === "pi");
    expect(pi?.path).toBe(
      path.join(tempHome, ".pi", "agent", "skills", SKILL_NAME, "SKILL.md"),
    );

    const moved = path.join(tempHome, "pi-root");
    process.env.PI_CODING_AGENT_DIR = moved;
    expect(skillStatuses().find((row) => row.id === "pi")?.path).toBe(
      path.join(moved, "skills", SKILL_NAME, "SKILL.md"),
    );

    expect(installSkill("pi").ok).toBe(true);
    expect(fs.existsSync(path.join(moved, "skills", SKILL_NAME, "SKILL.md"))).toBe(true);
    expect(uninstallSkill("pi").ok).toBe(true);
    delete process.env.PI_CODING_AGENT_DIR;
  });

  it("rejects an unknown target instead of writing somewhere unexpected", async () => {
    const { installSkill, uninstallSkill } = await loadModule();
    expect(installSkill("nope").ok).toBe(false);
    expect(uninstallSkill("nope").ok).toBe(false);
  });

  it("refreshes an outdated installation in place (the row Update action)", async () => {
    const { SKILL_NAME, installSkill, skillMarkdown, skillStatuses } = await loadModule();
    expect(installSkill("agents").ok).toBe(true);
    const file = path.join(tempHome, ".agents", "skills", SKILL_NAME, "SKILL.md");

    // Simulate a plugin update that changed the bundled SKILL.md: the row
    // becomes "installed · outdated" and must offer Update, not only Remove.
    fs.writeFileSync(file, "# stale skill\n", "utf-8");
    const stale = skillStatuses().find((row) => row.id === "agents");
    expect(stale?.installed).toBe(true);
    expect(stale?.upToDate).toBe(false);

    const refreshed = installSkill("agents");
    expect(refreshed.ok).toBe(true);
    expect(refreshed.path).toBe(file);
    expect(fs.readFileSync(file, "utf-8")).toBe(skillMarkdown());
    expect(skillStatuses().find((row) => row.id === "agents")?.upToDate).toBe(true);
  });
});