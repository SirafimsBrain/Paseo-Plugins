import { useEffect } from "react";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { listConnections } from "../shared/contracts";
import { HOSTS_PANEL_TITLE, hostsPanelTitle } from "../shared/panel";
import type { HostsPanelParams } from "../shared/panel";
import { ConnectionsSurface } from "./connections-surface";

/**
 * The memory hosts as a workspace panel (0.19.0), so the same screen can sit
 * beside the agent chat instead of replacing the whole workspace.
 *
 * `params.connection` restricts the tab to one saved host; `identity` keeps one
 * tab per host. The tab title follows the host it shows — `tab.setTitle` is the
 * only way a panel can name its own tab, and it is reset to the static title
 * when the param is gone or the host was removed.
 */
export function MemoryHostsPanel({
  theme,
  params,
  revision,
  tab,
}: PluginWorkspacePanelProps<HostsPanelParams>) {
  const listRpc = useRpc(listConnections);
  const connectionId = params.connection;
  const { setTitle } = tab;

  useEffect(() => {
    if (!connectionId) {
      setTitle(HOSTS_PANEL_TITLE);
      return;
    }
    let cancelled = false;
    void listRpc({})
      .then((result) => {
        if (cancelled) return;
        const label = result.connections.find((entry) => entry.id === connectionId)?.label;
        setTitle(hostsPanelTitle(label));
      })
      .catch(() => {
        if (!cancelled) setTitle(hostsPanelTitle(null));
      });
    return () => {
      cancelled = true;
    };
  }, [connectionId, revision, listRpc, setTitle]);

  return <ConnectionsSurface theme={theme} focusedConnectionId={connectionId} />;
}
