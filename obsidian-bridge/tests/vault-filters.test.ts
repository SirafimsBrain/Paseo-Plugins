import { describe, expect, it } from "vitest";
import { globToRegExp, isExcluded } from "../server/vault";

/**
 * 0.31.28: a double-star segment followed by a slash means "at any depth, the
 * root included", the way gitignore reads it. Before this, the pattern only
 * matched a nested note, so the note the user excluded at the root of the vault
 * was indexed anyway.
 */
describe("exclude globs", () => {
  it("matches a `**/` pattern at the root as well as at any depth", () => {
    expect(isExcluded("secrets.md", "**/secrets.md")).toBe(true);
    expect(isExcluded("notes/secrets.md", "**/secrets.md")).toBe(true);
    expect(isExcluded("a/b/secrets.md", "**/secrets.md")).toBe(true);
    expect(isExcluded("secrets.txt", "**/secrets.md")).toBe(false);
  });

  it("keeps `*`, folder blocks and `**/` in the middle working", () => {
    expect(isExcluded("a.md", "*.md")).toBe(true);
    expect(isExcluded("notes/a.md", "*.md")).toBe(false);
    expect(isExcluded("Private/notes.md", "Private/**")).toBe(true);
    expect(isExcluded("Private/nested/a.md", "Private/**")).toBe(true);
    expect(isExcluded("x.key", "**/*.key")).toBe(true);
    expect(isExcluded("a/file.key", "**/*.key")).toBe(true);
    expect(isExcluded("a/c.md", "a/**/c.md")).toBe(true);
    expect(isExcluded("a/b/c.md", "a/**/c.md")).toBe(true);
  });

  it("anchors the whole path instead of accepting a prefix", () => {
    expect(isExcluded("drafts-old/a.md", "drafts/**")).toBe(false);
    expect(globToRegExp("drafts/*").test("drafts/a.md")).toBe(true);
  });
});
