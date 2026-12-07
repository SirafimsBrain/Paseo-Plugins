import type { PluginClientContext } from "@getpaseo/plugin/client";
import { HostSyncPanel } from "./client/host-sync-panel";
import { HOST_SYNC_PANEL_ID, hostSyncPanelIdentity, hostSyncPanelParams } from "./shared/panel";

/**
 * The panel is registered for both workspace panel locations:
 *
 * - `workspace` — the right-hand tab strip beside agents, terminals, files and
 *   diffs, which every project and workspace has;
 * - `explorer` — the explorer side panel, so the host list is also reachable
 *   without opening a workspace tab.
 *
 * Registration is global: the panel appears for every project and workspace on
 * the selected host, and the host picker decides which daemon it reads.
 */
export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: HOST_SYNC_PANEL_ID,
    title: "Paseo host sync",
    icon: "ServerCog",
    locations: ["workspace", "explorer"],
    // 0.2.0 (Paseo 0.20.0): a row can open its host in a tab of its own, so the
    // schema, the coalescing key and the width are declared here rather than
    // guessed by the component.
    params: hostSyncPanelParams,
    identity: hostSyncPanelIdentity,
    // The four-column table (label, state, server id, actions) is unusable when
    // the Explorer squeezes it.
    minWidth: 460,
    Component: HostSyncPanel,
  });
  return () => {};
}
