import { describe, expect, it } from "vitest";
import {
  REMOTE_PANEL_ID,
  remotePanelIdentity,
  remotePanelParams,
  remotePanelTitle,
} from "../shared/panel-params";

describe("remote-control panel params (1.5.0, Paseo 0.20.0)", () => {
  it("accepts an empty target and a connection id", () => {
    expect(remotePanelParams.parse({})).toEqual({});
    expect(remotePanelParams.parse({ connection: "conn_1" })).toEqual({ connection: "conn_1" });
  });

  it("rejects an empty or non-string connection", () => {
    expect(remotePanelParams.safeParse({ connection: "" }).success).toBe(false);
    expect(remotePanelParams.safeParse({ connection: null }).success).toBe(false);
  });

  it("keeps one tab per connection and one for the whole list", () => {
    expect(remotePanelIdentity({})).toBe("all");
    expect(remotePanelIdentity({ connection: "conn_1" })).toBe("conn_1");
  });

  it("names a connection tab after the connection, falling back to its id", () => {
    expect(remotePanelTitle("centurion", "conn_1")).toBe("Remote · centurion");
    expect(remotePanelTitle(null, "conn_1")).toBe("Remote · conn_1");
  });

  it("keeps the panel id registered in index.client.tsx", () => {
    expect(REMOTE_PANEL_ID).toBe("remote-control");
  });
});
