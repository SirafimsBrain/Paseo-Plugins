import { describe, expect, it } from "vitest";
import {
  buildSyncRows,
  canRegister,
  canRemove,
  describeRow,
  identityKey,
  orchestrationServerId,
  registrationBroken,
  slugify,
  stateBadge,
  suggestConnection,
  summarizeRows,
  type DaemonHost,
  type UiHost,
} from "../shared/host-sync";

function ui(serverId: string, label: string, status: UiHost["status"] = "online"): UiHost {
  return { serverId, label, status };
}

function daemon(overrides: Partial<DaemonHost> & { registrationId: string }): DaemonHost {
  return {
    serverId: null,
    label: null,
    sourceId: "ssh",
    sourceKey: "centurion",
    status: "online",
    enabled: true,
    targetDescription: "centurion",
    error: null,
    ...overrides,
  };
}

describe("slugify", () => {
  it("normalizes punctuation and case", () => {
    expect(slugify("  Build Box  ")).toBe("build-box");
    expect(slugify("deploy@10.0.0.2:6767")).toBe("deploy-10-0-0-2-6767");
    expect(slugify("!!!")).toBe("");
  });
});

describe("identityKey", () => {
  it("strips the server prefix minted by the daemon", () => {
    expect(identityKey("srv_build_box")).toBe("build-box");
    expect(identityKey("srv-centurion")).toBe("centurion");
    expect(identityKey("centurion")).toBe("centurion");
  });
});

describe("suggestConnection", () => {
  it("derives an ssh target from the server id", () => {
    expect(suggestConnection(ui("srv_centurion", "Centurion"))).toBe("ssh://centurion");
  });

  it("falls back to the label when the id has no usable identity", () => {
    expect(suggestConnection(ui("srv_", "Build Box"))).toBe("ssh://build-box");
  });

  it("prefers the label over an opaque app server id and keeps dots", () => {
    expect(suggestConnection(ui("srv_tucfpevzZM9i", "pbx.cloud31"))).toBe("ssh://pbx.cloud31");
  });
});

describe("buildSyncRows", () => {
  it("pairs hosts by serverId", () => {
    const rows = buildSyncRows(
      [ui("srv_centurion", "Centurion")],
      [daemon({ registrationId: "reg_1", serverId: "srv_centurion", label: "centurion" })],
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]?.state).toBe("synced");
    expect(rows[0]?.matchedBy).toBe("serverId");
    expect(canRegister(rows[0]!)).toBe(false);
    expect(canRemove(rows[0]!)).toBe(false);
  });

  it("pairs an unconnected registration by its source key", () => {
    const rows = buildSyncRows(
      [ui("srv_build_box", "Build box")],
      [daemon({ registrationId: "reg_1", sourceKey: "build-box" })],
    );
    expect(rows[0]?.state).toBe("synced");
    expect(rows[0]?.matchedBy).toBe("sourceKey");
  });

  it("falls back to a label match", () => {
    const rows = buildSyncRows(
      [ui("srv_whatever", "Centurion Prod")],
      [daemon({ registrationId: "reg_1", label: "centurion-prod", sourceKey: "deploy" })],
    );
    expect(rows[0]?.state).toBe("synced");
    expect(rows[0]?.matchedBy).toBe("label");
  });

  it("marks an app host without a registration as missing", () => {
    const rows = buildSyncRows([ui("srv_centurion", "Centurion")], []);
    expect(rows[0]?.state).toBe("missing");
    expect(canRegister(rows[0]!)).toBe(true);
    expect(stateBadge(rows[0]!)).toBe("Not registered");
  });

  it("marks a registration without an app host as an orphan", () => {
    const rows = buildSyncRows(
      [],
      [daemon({ registrationId: "reg_9", serverId: "srv_gone", label: "gone" })],
    );
    expect(rows[0]?.state).toBe("orphan");
    expect(rows[0]?.serverId).toBe("srv_gone");
    expect(canRemove(rows[0]!)).toBe(true);
    expect(canRegister(rows[0]!)).toBe(false);
  });

  it("uses each registration once, so a duplicate shows up as an orphan", () => {
    const rows = buildSyncRows(
      [ui("srv_centurion", "Centurion")],
      [
        daemon({ registrationId: "reg_1", serverId: "srv_centurion" }),
        daemon({ registrationId: "reg_2", serverId: "srv_centurion", label: "duplicate" }),
      ],
    );
    const states = rows.map((row) => row.state).sort();
    expect(states).toEqual(["orphan", "synced"]);
  });

  it("orders problems before synced rows", () => {
    const rows = buildSyncRows(
      [ui("srv_a", "Alpha"), ui("srv_b", "Bravo")],
      [
        daemon({ registrationId: "reg_a", serverId: "srv_a", label: "alpha" }),
        daemon({ registrationId: "reg_z", serverId: "srv_z", label: "zulu" }),
      ],
    );
    expect(rows.map((row) => row.state)).toEqual(["missing", "orphan", "synced"]);
  });

  it("keeps the daemon server id on an orphan row so it can still be copied", () => {
    const rows = buildSyncRows([], [daemon({ registrationId: "reg_1", serverId: "srv_remote" })]);
    expect(rows[0]?.serverId).toBe("srv_remote");
  });

  it("flags a matched registration whose daemon route is offline and lets it be removed", () => {
    const rows = buildSyncRows(
      [ui("srv_tucfpevzZM9i", "pbx.cloud31")],
      [
        daemon({
          registrationId: "reg_1",
          label: "pbx.cloud31",
          sourceKey: "tucfpevzzm9i",
          status: "offline",
          targetDescription: "ssh://tucfpevzzm9i (daemon port 6767)",
        }),
      ],
    );
    const row = rows[0]!;
    expect(row.state).toBe("synced");
    expect(registrationBroken(row)).toBe(true);
    expect(stateBadge(row)).toBe("Registered · offline");
    expect(describeRow(row)).toContain("daemon route offline");
    expect(describeRow(row)).toContain("ssh://tucfpevzzm9i");
    expect(canRemove(row)).toBe(true);
  });

  it("does not flag a healthy online registration", () => {
    const rows = buildSyncRows(
      [ui("srv_centurion", "Centurion")],
      [daemon({ registrationId: "reg_1", serverId: "srv_centurion", label: "centurion" })],
    );
    expect(registrationBroken(rows[0]!)).toBe(false);
    expect(stateBadge(rows[0]!)).toBe("Registered");
    expect(describeRow(rows[0]!)).toBe("Registered in the daemon registry");
  });
});

describe("orchestrationServerId", () => {
  it("uses the daemon-reported serverId, not the app-side id", () => {
    const rows = buildSyncRows(
      [ui("srv_app_side", "pbx.cloud31")],
      [
        daemon({
          registrationId: "reg_1",
          serverId: "srv_tucfpevzZM9i",
          label: "pbx.cloud31",
          status: "online",
        }),
      ],
    );
    expect(orchestrationServerId(rows[0]!)).toBe("srv_tucfpevzZM9i");
  });

  it("is null for an unregistered app host", () => {
    const rows = buildSyncRows([ui("srv_app_side", "pbx.cloud31")], []);
    expect(orchestrationServerId(rows[0]!)).toBeNull();
  });

  it("is null for an offline, disabled or id-less registration", () => {
    const offline = buildSyncRows(
      [ui("srv_app_side", "pbx.cloud31")],
      [daemon({ registrationId: "reg_1", label: "pbx.cloud31", status: "offline" })],
    );
    expect(orchestrationServerId(offline[0]!)).toBeNull();

    const disabled = buildSyncRows(
      [ui("srv_app_side", "pbx.cloud31")],
      [
        daemon({
          registrationId: "reg_1",
          serverId: "srv_x",
          label: "pbx.cloud31",
          enabled: false,
        }),
      ],
    );
    expect(orchestrationServerId(disabled[0]!)).toBeNull();

    const noId = buildSyncRows(
      [ui("srv_app_side", "pbx.cloud31")],
      [
        daemon({
          registrationId: "reg_1",
          serverId: null,
          sourceKey: "app-side",
          status: "online",
        }),
      ],
    );
    expect(orchestrationServerId(noId[0]!)).toBeNull();
  });

  it("accepts an online registry-only row that carries an id", () => {
    const rows = buildSyncRows(
      [],
      [daemon({ registrationId: "reg_1", serverId: "srv_remote", status: "online" })],
    );
    expect(orchestrationServerId(rows[0]!)).toBe("srv_remote");
  });
});

describe("summarizeRows", () => {
  it("counts each state", () => {
    const rows = buildSyncRows(
      [ui("srv_a", "Alpha"), ui("srv_b", "Bravo")],
      [daemon({ registrationId: "reg_a", serverId: "srv_a" })],
    );
    expect(summarizeRows(rows)).toEqual({ total: 2, synced: 1, missing: 1, orphan: 0 });
  });
});
