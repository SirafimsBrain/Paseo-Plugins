import type { PluginClientContext } from "@getpaseo/plugin/client";
import { HostSyncPanel } from "./client/host-sync-panel";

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
    id: "host-sync",
    title: "Paseo host sync",
    icon: "ServerCog",
    locations: ["workspace", "explorer"],
    Component: HostSyncPanel,
  });
  return () => {};
}
