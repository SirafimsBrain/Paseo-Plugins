import { describe, expect, it, vi } from "vitest";

/**
 * 0.19.0 — registration of the workspace panel, tested from the client entry
 * down. The entry imports React Native primitives that only the Paseo app can
 * supply, so the platform module is stubbed here; everything else (the entry,
 * the panel component, the surface, the contracts) is the shipped code.
 */
vi.mock("react-native", () => {
  const Null = () => null;
  return {
    View: Null,
    Text: Null,
    Pressable: Null,
    ScrollView: Null,
    TextInput: Null,
    // The code-text marker is web-only, so the real client takes the `dataSet`
    // branch on this surface.
    Platform: { OS: "web" },
    StyleSheet: { create: (styles: unknown) => styles },
  };
});

const { default: contribute } = await import("../index.client");
const { HOSTS_PANEL_ID, HOSTS_PANEL_MIN_WIDTH, HOSTS_PANEL_TITLE } = await import(
  "../shared/panel"
);

interface PanelRegistration {
  id: string;
  title: string;
  icon: string;
  minWidth?: number;
  params?: { safeParse(value: unknown): { success: boolean } };
  identity?: (params: Record<string, unknown>) => string;
  Component: unknown;
}

interface CommandItem {
  id: string;
  context: string;
  onSelect(context: Record<string, unknown>): void | Promise<void>;
}

function fakeClient() {
  const panels: PanelRegistration[] = [];
  const commands: CommandItem[] = [];
  const screens: Array<{ id: string }> = [];
  const settings: Array<{ id: string }> = [];
  const sidebar: Array<{ id: string }> = [];
  const footerIcons: Array<{ id: string }> = [];
  const noop = () => {};

  const client = {
    addWorkspacePanel(contribution: PanelRegistration) {
      panels.push(contribution);
      return noop;
    },
    addScreen(contribution: { id: string }) {
      screens.push(contribution);
      return noop;
    },
    addSidebarHeaderItem(contribution: { id: string }) {
      sidebar.push(contribution);
      return noop;
    },
    addSidebarFooterIcon(contribution: { id: string }) {
      footerIcons.push(contribution);
      return noop;
    },
    addSettingsScreen(contribution: { id: string }) {
      settings.push(contribution);
      return noop;
    },
    addCommandCenterItem(contribution: CommandItem) {
      commands.push(contribution);
      return noop;
    },
  };

  return { client, panels, commands, screens, settings, sidebar, footerIcons };
}

describe("client entry", () => {
  it("registers the memory hosts workspace panel with params, identity and minWidth", () => {
    const fake = fakeClient();
    const cleanup = contribute(fake.client as never);
    expect(typeof cleanup).toBe("function");

    const panel = fake.panels.find((entry) => entry.id === HOSTS_PANEL_ID);
    expect(panel).toBeDefined();
    if (!panel) throw new Error("panel not registered");
    expect(panel.title).toBe(HOSTS_PANEL_TITLE);
    expect(panel.icon).toBe("Database");
    expect(panel.minWidth).toBe(HOSTS_PANEL_MIN_WIDTH);
    expect(typeof panel.Component).toBe("function");
    // The host validates params with this schema before opening the tab.
    expect(panel.params?.safeParse({}).success).toBe(true);
    expect(panel.params?.safeParse({ connection: "conn_1" }).success).toBe(true);
    expect(panel.params?.safeParse({ connection: false }).success).toBe(false);
    // …and coalesces tabs with this key.
    expect(panel.identity?.({})).toBe("all");
    expect(panel.identity?.({ connection: "conn_1" })).toBe("conn_1");
    cleanup();
  });

  it("keeps the screen the sidebar row and the global Command Center item open", () => {
    const fake = fakeClient();
    contribute(fake.client as never);
    // The screen keeps its own id (the sidebar row and the global item navigate
    // to it by that id); the panel is a separate registration.
    expect(fake.screens).toHaveLength(1);
    expect(fake.sidebar.map((entry) => entry.id)).toEqual(
      fake.screens.map((entry) => entry.id),
    );
    expect(fake.footerIcons.map((entry) => entry.id)).toEqual(["memory-flash-client-footer"]);
    expect(fake.settings).toHaveLength(1);
  });

  it("opens the panel beside the agent from its agent-context action", () => {
    const fake = fakeClient();
    contribute(fake.client as never);

    const action = fake.commands.find((entry) => entry.id === "open-memory-hosts-panel");
    expect(action?.context).toBe("agent");

    const opens: Array<{ target: unknown; options: unknown }> = [];
    action?.onSelect({
      workspaceLayout: {
        open(target: unknown, options: unknown) {
          opens.push({ target, options });
          return { tabId: "tab-1", paneId: "side" };
        },
      },
    });

    expect(opens).toEqual([
      { target: { panelId: HOSTS_PANEL_ID }, options: { placement: { type: "beside" } } },
    ]);
  });

  it("reports a refused open instead of failing silently", () => {
    const fake = fakeClient();
    contribute(fake.client as never);
    const action = fake.commands.find((entry) => entry.id === "open-memory-hosts-panel");

    expect(() =>
      action?.onSelect({
        workspaceLayout: {
          open() {
            throw new Error("workspace is not on this client");
          },
        },
      }),
    ).toThrow(/memory hosts panel: workspace is not on this client/);
  });
});
