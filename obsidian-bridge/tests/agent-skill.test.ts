import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  SKILL_DEFINITIONS,
  SKILL_NAME,
  SKILL_NAMES,
  agentSkillStatus,
  installAgentSkill,
  installSkillRoot,
  removeAgentSkill,
  removeSkillRoot,
  resolveSkillSource,
  resolveSkillSources,
  skillRootById,
  skillRootStatuses,
  skillRoots,
  skillStatuses,
  verifyAgentSkill,
} from "../server/agent-skill";

/**
 * The plugin's own skill: shipped in the checkout and copied into the skills
 * directories the installed agents already use. Only existing roots are touched,
 * unchanged copies are not rewritten, and turning the switch off removes it.
 */

const repoSkill = path.join(__dirname, "..", "skills", SKILL_NAME, "SKILL.md");
const PLANNING_SKILLS = ["obsidian-planning-create", "obsidian-planning-execute", "obsidian-planning-review"];

function skillFile(name: string): string {
  return path.join(__dirname, "..", "skills", name, "SKILL.md");
}
let home = "";
const previousHome = process.env.HOME;
const previousPaseoHome = process.env.PASEO_HOME;
const previousXdg = process.env.XDG_CONFIG_HOME;

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), "obb-skill-"));
  // `os.homedir()` follows $HOME on POSIX, which is what the module uses.
  process.env.HOME = home;
  // The daemon config may point at an older installed checkout; sources must
  // come from this checkout so a hand-edited copy is repaired from current text.
  process.env.PASEO_HOME = home;
});

afterEach(() => {
  if (previousHome === undefined) delete process.env.HOME;
  else process.env.HOME = previousHome;
  if (previousPaseoHome === undefined) delete process.env.PASEO_HOME;
  else process.env.PASEO_HOME = previousPaseoHome;
  if (previousXdg === undefined) delete process.env.XDG_CONFIG_HOME;
  else process.env.XDG_CONFIG_HOME = previousXdg;
  fs.rmSync(home, { recursive: true, force: true });
});

function roots(): string[] {
  return skillRoots().map((root) => root.dir);
}

function makeRoot(dir: string): void {
  fs.mkdirSync(dir, { recursive: true });
}

describe("agent skill", () => {
  it("ships a skill with the Agent Skills frontmatter", () => {
    const text = fs.readFileSync(repoSkill, "utf-8");
    expect(text.startsWith("---\n")).toBe(true);
    expect(text).toContain(`name: ${SKILL_NAME}`);
    expect(text).toMatch(/\ndescription: .+\n/);
    expect(text).toContain("obsidian_edit");
  });

  it("finds the shipped skill next to the code", () => {
    expect(resolveSkillSource()).toContain(path.join("skills", SKILL_NAME, "SKILL.md"));
  });

  it("installs only into skills roots that already exist", () => {
    const [first, second] = roots();
    makeRoot(second);
    const result = installAgentSkill();
    expect(result.ok).toBe(true);
    const installed = path.join(second, SKILL_NAME, "SKILL.md");
    expect(result.targets.length).toBe(SKILL_NAMES.length);
    expect(result.targets).toContain(installed);
    expect(fs.existsSync(path.join(first, SKILL_NAME))).toBe(false);
    expect(fs.readFileSync(installed, "utf-8")).toContain("Obsidian Bridge Skill");
    for (const name of PLANNING_SKILLS) {
      expect(fs.existsSync(path.join(second, name, "SKILL.md"))).toBe(true);
    }
  });

  it("does not rewrite a copy that is already current", () => {
    const [root] = roots();
    makeRoot(root);
    expect(installAgentSkill().targets.length).toBe(SKILL_NAMES.length);
    expect(installAgentSkill().targets).toEqual([]);
    expect(agentSkillStatus().installed.length).toBe(SKILL_NAMES.length);
    expect(agentSkillStatus().installed).toContain(path.join(root, SKILL_NAME, "SKILL.md"));
  });

  it("replaces a stale copy", () => {
    const [root] = roots();
    makeRoot(root);
    const file = path.join(root, SKILL_NAME, "SKILL.md");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "old", "utf-8");
    expect(agentSkillStatus().stale).toContain(file);
    expect(installAgentSkill().targets).toContain(file);
    expect(agentSkillStatus().stale).toEqual([]);
  });

  it("removes its own skill directory and leaves other skills alone", () => {
    const [root] = roots();
    makeRoot(root);
    fs.mkdirSync(path.join(root, "other-skill"), { recursive: true });
    fs.writeFileSync(path.join(root, "other-skill", "SKILL.md"), "other", "utf-8");
    installAgentSkill();
    const { removed } = removeAgentSkill();
    expect(removed.length).toBe(SKILL_NAMES.length);
    expect(removed).toContain(path.join(root, SKILL_NAME));
    for (const name of SKILL_NAMES) {
      expect(fs.existsSync(path.join(root, name))).toBe(false);
    }
    expect(fs.existsSync(path.join(root, "other-skill", "SKILL.md"))).toBe(true);
  });

  it("verifies and repairs what drifted, including a hand-edited skill", () => {
    const [shared] = roots();
    makeRoot(shared);
    const file = path.join(shared, SKILL_NAME, "SKILL.md");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, "stale", "utf-8");
    const result = verifyAgentSkill();
    expect(result.checked).toContain(shared);
    expect(result.repaired).toContain(file);
    expect(result.repaired.length).toBe(SKILL_NAMES.length);
    expect(fs.readFileSync(file, "utf-8")).toBe(fs.readFileSync(repoSkill, "utf-8"));
    // A second pass has nothing to repair.
    expect(verifyAgentSkill().repaired).toEqual([]);
  });

  it("covers the shared, Cline and Kilo skills directories", () => {
    const labels = skillRoots().map((root) => `${root.label}:${root.dir}`);
    expect(labels.some((entry) => entry.includes(".agents/skills"))).toBe(true);
    expect(labels.some((entry) => entry.includes(".cline/skills"))).toBe(true);
    expect(labels.some((entry) => entry.includes(".kilo/skills"))).toBe(true);
    expect(labels[0]).toContain(".agents/skills");
  });

  it("stays current only while the copy matches the installed checkout", () => {
    // A checkout shaped like an installed plugin, recorded in the daemon config
    // exactly the way `paseo plugin update` leaves it.
    const checkout = path.join(home, "checkout");
    for (const name of SKILL_NAMES) {
      const file = path.join(checkout, "skills", name, "SKILL.md");
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, `# ${name}\n\nv1\n`, "utf-8");
    }
    fs.writeFileSync(
      path.join(home, "config.json"),
      JSON.stringify({ plugins: { "obsidian-bridge": { path: checkout } } }),
      "utf-8",
    );

    const shared = skillRootById("shared")!;
    makeRoot(shared.dir);
    expect(resolveSkillSource()).toBe(path.join(checkout, "skills", SKILL_NAME, "SKILL.md"));
    expect(installSkillRoot(shared).ok).toBe(true);
    expect(skillRootStatuses().find((row) => row.id === "shared")?.upToDate).toBe(true);

    // A plugin update replaces the checkout's skill: the copy is no longer current
    // even though nothing touched the installed file, and only that skill is stale.
    fs.writeFileSync(path.join(checkout, "skills", SKILL_NAME, "SKILL.md"), "# newer\n", "utf-8");
    expect(skillRootStatuses().find((row) => row.id === "shared")?.upToDate).toBe(false);
    expect(agentSkillStatus().stale).toEqual([path.join(shared.dir, SKILL_NAME, "SKILL.md")]);
    expect(installSkillRoot(shared).targets).toEqual([
      path.join(shared.dir, SKILL_NAME, "SKILL.md"),
    ]);
    expect(skillRootStatuses().find((row) => row.id === "shared")?.upToDate).toBe(true);
  });

  it("reports a per-root status list for the settings screen", () => {
    const [shared, opencode] = roots();
    makeRoot(shared);
    makeRoot(opencode);
    installAgentSkill();
    const statuses = skillStatuses().filter((row) => row.detected);
    expect(statuses.length).toBe(2 * SKILL_NAMES.length);
    expect(statuses.every((row) => row.installed && row.upToDate === true)).toBe(true);
    expect([...new Set(statuses.map((row) => row.root))].sort()).toEqual([opencode, shared].sort());
    expect(new Set(statuses.map((row) => row.skill)).size).toBe(SKILL_NAMES.length);
  });

  it("reports no root when no agent is installed", () => {
    expect(agentSkillStatus().detected).toEqual([]);
    expect(installAgentSkill()).toEqual({ ok: true, targets: [] });
  });

  it("ships the three planning skills, each naming its tools and the planning root", () => {
    for (const name of PLANNING_SKILLS) {
      const text = fs.readFileSync(skillFile(name), "utf-8");
      expect(text.startsWith("---\n")).toBe(true);
      expect(text).toContain(`name: ${name}`);
      expect(text).toMatch(/\ndescription: .+\n/);
      expect(text).toContain("planRoot");
      expect(text).toMatch(/plan_[a-z_]+/);
      // The skills never carry a machine-specific path: the root is configured, not assumed.
      expect(text).not.toMatch(/(^|\s)\/(home|Users|tmp|var|DISK1|mnt)\//);
    }
  });

  it("installs and removes every shipped skill, not just the first", () => {
    const [root] = roots();
    makeRoot(root);
    const installed = installAgentSkill();
    expect(installed.ok).toBe(true);
    expect(installed.targets.length).toBe(SKILL_DEFINITIONS.length);
    for (const name of SKILL_NAMES) {
      expect(fs.existsSync(path.join(root, name, "SKILL.md"))).toBe(true);
    }
    expect(removeAgentSkill().removed.sort()).toEqual(
      SKILL_NAMES.map((name) => path.join(root, name)).sort(),
    );
  });

  it("repairs exactly the planning skill that drifted", () => {
    const [root] = roots();
    makeRoot(root);
    installAgentSkill();
    const target = path.join(root, "obsidian-planning-execute", "SKILL.md");
    fs.writeFileSync(target, "old instructions", "utf-8");
    expect(agentSkillStatus().stale).toEqual([target]);
    expect(verifyAgentSkill().repaired).toEqual([target]);
    expect(fs.readFileSync(target, "utf-8")).toBe(
      fs.readFileSync(skillFile("obsidian-planning-execute"), "utf-8"),
    );
  });

  it("reports one row per skill and root in the settings list", () => {
    makeRoot(roots()[0]);
    const rows = skillStatuses().filter((row) => row.detected);
    expect(rows.map((row) => row.skill).sort()).toEqual([...SKILL_NAMES].sort());
    expect(rows.every((row) => row.purpose.length > 0)).toBe(true);
    expect(resolveSkillSources().every((entry) => entry.path !== null)).toBe(true);
  });

  it("covers Pi's agent skills directory, honouring PI_CODING_AGENT_DIR", () => {
    const pi = skillRootById("pi");
    expect(pi?.dir).toBe(path.join(home, ".pi", "agent", "skills"));
    process.env.PI_CODING_AGENT_DIR = path.join(home, "pi-elsewhere");
    expect(skillRootById("pi")?.dir).toBe(path.join(home, "pi-elsewhere", "skills"));
    delete process.env.PI_CODING_AGENT_DIR;
  });

  it("installs and removes one root at a time, leaving the others alone", () => {
    const [shared] = roots();
    const pi = skillRootById("pi");
    expect(pi).not.toBeNull();
    makeRoot(shared);
    makeRoot(pi!.dir);

    // The settings screen's row action: one root, chosen by the user.
    expect(installSkillRoot(pi!).ok).toBe(true);
    expect(fs.existsSync(path.join(shared, SKILL_NAME))).toBe(false);
    expect(fs.existsSync(path.join(pi!.dir, SKILL_NAME))).toBe(true);
    expect(installSkillRoot(pi!).targets).toEqual([]);

    const removed = removeSkillRoot(pi!);
    expect(removed.errors).toEqual([]);
    expect(removed.removed).toContain(path.join(pi!.dir, SKILL_NAME));
    expect(fs.existsSync(path.join(pi!.dir, SKILL_NAME))).toBe(false);
    expect(fs.existsSync(path.join(shared, SKILL_NAME))).toBe(false);
  });

  it("summarises each skills root for its settings row", () => {
    const [shared] = roots();
    makeRoot(shared);
    const before = skillRootStatuses().find((row) => row.root === shared);
    expect(before).toMatchObject({ detected: true, installed: 0, total: SKILL_NAMES.length, upToDate: false });

    installAgentSkill();
    const after = skillRootStatuses().find((row) => row.root === shared);
    expect(after).toMatchObject({ installed: SKILL_NAMES.length, upToDate: true });

    fs.writeFileSync(path.join(shared, SKILL_NAME, "SKILL.md"), "stale", "utf-8");
    expect(skillRootStatuses().find((row) => row.root === shared)?.upToDate).toBe(false);
  });
});
