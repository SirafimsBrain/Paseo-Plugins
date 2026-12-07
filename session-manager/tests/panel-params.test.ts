import { describe, expect, it } from "vitest";
import {
  SESSIONS_PANEL_ID,
  sessionsPanelIdentity,
  sessionsPanelParams,
  sessionsPanelTitle,
} from "../shared/panel-params";

describe("sessions panel params (0.10.0, Paseo 0.20.0)", () => {
  it("accepts an empty target and a provider id", () => {
    expect(sessionsPanelParams.parse({})).toEqual({});
    expect(sessionsPanelParams.parse({ provider: "claude" })).toEqual({ provider: "claude" });
  });

  it("rejects an empty or non-string provider", () => {
    expect(sessionsPanelParams.safeParse({ provider: "" }).success).toBe(false);
    expect(sessionsPanelParams.safeParse({ provider: 1 }).success).toBe(false);
  });

  it("keeps one tab per provider and one for every provider", () => {
    expect(sessionsPanelIdentity({})).toBe("all");
    expect(sessionsPanelIdentity({ provider: "claude" })).toBe("claude");
    expect(sessionsPanelIdentity({ provider: "codex" })).not.toBe(
      sessionsPanelIdentity({ provider: "claude" }),
    );
  });

  it("names a provider tab after the provider, falling back to its id", () => {
    expect(sessionsPanelTitle("Claude Code", "claude")).toBe("Sessions · Claude Code");
    expect(sessionsPanelTitle(undefined, "claude")).toBe("Sessions · claude");
  });

  it("keeps the panel id the Command Center items use", () => {
    expect(SESSIONS_PANEL_ID).toBe("session-manager");
  });
});
