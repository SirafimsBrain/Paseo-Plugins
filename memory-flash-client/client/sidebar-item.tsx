import { useEffect, useState } from "react";
import type { PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { useRpc } from "@getpaseo/plugin/client";
import { SidebarFooterIcon } from "@getpaseo/plugin/client/ui";
import { clientStatus, type ClientStatus } from "../shared/contracts";

const SCREEN_ID = "memory-flash-client";

/**
 * Compact footer icon (0.20.0, Paseo 0.22.2 `addSidebarFooterIcon`): shows the
 * remote memory host count in the sidebar footer and opens the Memory Hosts
 * screen. The badge turns warning when an enabled connection has not passed
 * its last check.
 */
export function MemoryHostsFooterIcon({
  currentScreen,
  openScreen,
}: PluginSidebarItemProps) {
  const [status, setStatus] = useState<ClientStatus | null>(null);
  const statusRpc = useRpc(clientStatus);

  useEffect(() => {
    let cancelled = false;
    void statusRpc({})
      .then((result) => {
        if (!cancelled) setStatus(result);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [statusRpc, currentScreen?.screenId]);

  const total = status?.totalConnections ?? 0;
  const enabled = status?.enabledConnections ?? 0;
  const ok = status?.okConnections ?? 0;
  const unhealthy = enabled > ok;
  const label = status
    ? `Memory hosts (${ok} of ${enabled} enabled connected)`
    : "Memory hosts";
  const badge =
    status && total > 0
      ? {
          text: String(total),
          tone: unhealthy ? ("warning" as const) : ("default" as const),
          accessibilityLabel: unhealthy
            ? `${total} memory hosts, ${ok} of ${enabled} enabled connected`
            : `${total} memory hosts`,
        }
      : undefined;

  return (
    <SidebarFooterIcon
      icon="Database"
      label={label}
      active={currentScreen?.screenId === SCREEN_ID}
      badge={badge}
      onPress={() => openScreen({ screenId: SCREEN_ID })}
    />
  );
}
