import { describe, expect, it } from "vitest";
import {
  LIBRARY_PANEL_ID,
  libraryPanelIdentity,
  libraryPanelParams,
  libraryPanelScreenParams,
  libraryPanelTitle,
} from "../shared/library-panel";

describe("library panel (0.17.0, Paseo 0.20.0)", () => {
  it("accepts an empty target, a view and a query", () => {
    expect(libraryPanelParams.parse({})).toEqual({});
    expect(libraryPanelParams.parse({ view: "history" })).toEqual({ view: "history" });
    expect(libraryPanelParams.parse({ view: "library", q: "review" })).toEqual({
      view: "library",
      q: "review",
    });
  });

  it("rejects an unknown view and an over-long query", () => {
    expect(libraryPanelParams.safeParse({ view: "runs" }).success).toBe(false);
    expect(libraryPanelParams.safeParse({ q: "x".repeat(201) }).success).toBe(false);
  });

  it("keys one tab per view, so a new query retargets instead of adding a tab", () => {
    expect(libraryPanelIdentity({})).toBe("library");
    expect(libraryPanelIdentity({ view: "history" })).toBe("history");
    expect(libraryPanelIdentity({ view: "library", q: "one" })).toBe(
      libraryPanelIdentity({ view: "library", q: "two" }),
    );
    expect(libraryPanelIdentity({ view: "history" })).not.toBe(
      libraryPanelIdentity({ view: "library" }),
    );
  });

  it("names the tab after the view it shows", () => {
    expect(libraryPanelTitle("library")).toBe("Command Center — Commands");
    expect(libraryPanelTitle("history")).toBe("Command Center — History");
    expect(libraryPanelTitle("schedules")).toBe("Command Center — Schedules");
    expect(libraryPanelTitle("dashboard")).toBe("Command Center — Dashboard");
  });

  it("maps to the screen params the shared surface parses", () => {
    expect(libraryPanelScreenParams({})).toEqual({ view: "library" });
    expect(libraryPanelScreenParams({ view: "history", q: "x" })).toEqual({
      view: "history",
      q: "x",
    });
    expect(libraryPanelScreenParams({ q: "" })).toEqual({ view: "library" });
  });

  it("keeps the id the actions open", () => {
    expect(LIBRARY_PANEL_ID).toBe("command-center-library");
  });
});
