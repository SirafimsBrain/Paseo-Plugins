import type {
  PluginClientContext,
  PluginSidebarItemProps,
} from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { ConnectionsSurface } from "./client/connections-surface";
import { MemoryHostsPanel } from "./client/hosts-panel";
import { ConnectionsSettingsScreen } from "./client/settings-screen";
import { MemoryHostsFooterIcon } from "./client/sidebar-item";
import { agentReload } from "./shared/contracts";
import {
  HOSTS_PANEL_ID,
  HOSTS_PANEL_MIN_WIDTH,
  HOSTS_PANEL_TITLE,
  hostsPanelIdentity,
  hostsPanelParams,
} from "./shared/panel";

const SCREEN_ID = "memory-flash-client";

/**
 * Sidebar header row for the Memory Hosts screen.
 *
 * Paseo 0.11+ renders sidebar items as plugin components: the item decides
 * what a press does, the host owns the row's layout and highlight. The
 * contribution `title` is the Settings → Sidebar row label and the row's
 * default label, so the row itself needs no `label`.
 */
function MemoryHostsSidebarItem({
  currentScreen,
  openScreen,
}: PluginSidebarItemProps) {
  return (
    <SidebarRow
      icon="Database"
      active={currentScreen?.screenId === SCREEN_ID}
      onPress={() => openScreen({ screenId: SCREEN_ID })}
    />
  );
}

export default function contribute(client: PluginClientContext) {
  // The same connection list as a workspace panel (0.19.0). A panel is what can
  // be opened *beside* an agent; the screen below stays because the sidebar row
  // and the global Command Center item navigate to a screen, not into a pane.
  client.addWorkspacePanel({
    id: HOSTS_PANEL_ID,
    title: HOSTS_PANEL_TITLE,
    icon: "Database",
    minWidth: HOSTS_PANEL_MIN_WIDTH,
    params: hostsPanelParams,
    identity: hostsPanelIdentity,
    Component: MemoryHostsPanel,
  });

  client.addScreen({
    id: SCREEN_ID,
    title: "Memory Hosts",
    Component: ConnectionsSurface,
  });

  client.addSidebarHeaderItem({
    id: SCREEN_ID,
    title: "Memory Hosts",
    Component: MemoryHostsSidebarItem,
  });

  // Compact footer icon (0.20.0, Paseo 0.22.2 `addSidebarFooterIcon`): remote
  // host count with a warning badge for unverified or failed connections.
  client.addSidebarFooterIcon({
    id: "memory-flash-client-footer",
    title: "Memory Hosts",
    Component: MemoryHostsFooterIcon,
  });

  client.addCommandCenterItem({
    id: "open-memory-flash-client",
    title: "Open remote memory hosts (memory-flash-client)",
    icon: "Database",
    keywords: [
      "memory",
      "remote",
      "host",
      "client",
      "api key",
      "mcp",
      "http",
      "connect",
    ],
    context: "global",
    onSelect({ openScreen }) {
      openScreen({ screenId: SCREEN_ID });
    },
  });

  // Opens the panel in the side pane, so the memory hosts sit next to the agent
  // chat instead of taking over the workspace. Throwing is how a command
  // reports a refused open: the host shows it as an error toast.
  client.addCommandCenterItem({
    id: "open-memory-hosts-panel",
    title: "Open memory hosts beside this agent",
    icon: "Database",
    keywords: ["memory", "remote", "host", "panel", "beside", "side", "mcp"],
    context: "agent",
    onSelect({ workspaceLayout }) {
      try {
        workspaceLayout.open(
          { panelId: HOSTS_PANEL_ID },
          { placement: { type: "beside" } },
        );
      } catch (error) {
        throw new Error(
          `Could not open the memory hosts panel: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    },
  });

  client.addSettingsScreen({
    id: "memory-flash-client-settings",
    title: "Memory Flash Client",
    icon: "Database",
    Component: ConnectionsSettingsScreen,
  });

  // Repair action (0.3.2): reopen the selected agent's provider session, which
  // reruns `before("agent.session_open")` and re-contributes the remote HTTP
  // servers — one click instead of recreating the agent when its memory tools
  // stopped reaching it. A throw is surfaced by the host as an error toast, so
  // a refused reload is never silent.
  client.addCommandCenterItem({
    id: "repair-memory-tools",
    title: "Repair remote memory tools (reopen this agent's session)",
    icon: "Wrench",
    keywords: ["memory", "remote", "mcp", "tools", "missing", "repair", "reload", "reopen"],
    context: "agent",
    async onSelect({ agent, rpc }) {
      const result = await rpc(agentReload, { agentId: agent.id });
      if (!result.ok) {
        throw new Error(result.error ?? "Could not reopen the agent session.");
      }
    },
  });

  return () => {};
}
