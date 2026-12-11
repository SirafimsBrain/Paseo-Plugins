import type { PluginClientContext, PluginScreenProps } from "@getpaseo/plugin/client";
import { RemoteControlAgentPanel } from "./client/agent-panel";
import { RemoteControlPanel } from "./client/console-panel";
import { RemoteControlSidebarItem } from "./client/console-sidebar-item";
import { RemoteControlSettingsPanel } from "./client/console-settings-panel";
import { RemoteControlScreen, SCREEN_ID } from "./client/console-screen";
import { RemoteControlSidebarView } from "./client/sidebar-view";
import { RemoteControlWorkspaceBadge } from "./client/workspace-badge";
import { RemoteControlComposerItem } from "./client/composer-item";
import { RemoteControlNewWorkspaceItem } from "./client/new-workspace-item";
import { state, vaultLock } from "./shared/rpc";
import { REMOTE_PANEL_ID, remotePanelIdentity, remotePanelParams } from "./shared/panel-params";

export default function contribute(client: PluginClientContext): () => void {
  // Right sidebar (explorer location): connection list with launch actions
  // (ssh → terminal tab, rdp/vnc → external window) + console access.
  client.addWorkspacePanel({
    id: REMOTE_PANEL_ID,
    title: "Remote Control",
    icon: "Terminal",
    locations: ["explorer"],
    // 1.5.0 (Paseo 0.20.0): a connection can hold a tab of its own, named after
    // itself, so two machines' sessions can be watched side by side.
    params: remotePanelParams,
    identity: remotePanelIdentity,
    minWidth: 360,
    Component: RemoteControlPanel,
  });

  // Agent location (stage 1.1.2, Paseo 0.17.1 recommendation 2, `addAgentPanel`):
  // the same remote surface next to an agent, scoped to its workspace — the
  // place a user actually is while working. It never claims per-agent scope:
  // sessions belong to the workspace, and the panel says so.
  client.addAgentPanel({
    id: "remote-control-agent",
    title: "Remote Control",
    icon: "Terminal",
    minWidth: 340,
    Component: RemoteControlAgentPanel,
  });

  // Workspace tab (workspace location): settings & configuration.
  client.addWorkspacePanel({
    id: "remote-control-settings",
    title: "Remote Control Settings",
    icon: "Settings",
    locations: ["workspace"],
    Component: RemoteControlSettingsPanel,
  });

  // Stage 0.26.11 (recommendation 4): the sidebar row that has existed in
  // client/console-sidebar-item.tsx since 0.11 and was never registered. It
  // opens the console screen; the Explorer panel stays the connection list.
  client.addSidebarHeaderItem({
    id: "remote-control-console-row",
    title: "Remote Control",
    Component: RemoteControlSidebarItem,
  });

  // Stage 1.1.0 (Paseo 0.16.0): a sidebar view of its own, chosen per device in
  // Settings → Sidebar, replacing the host's tree with connections and the
  // live sessions of the active workspace.
  client.addSidebarView({
    id: "remote-control-sidebar-view",
    title: "Remote Control",
    description: "Connections and live remote sessions, with the console one press away.",
    Component: RemoteControlSidebarView,
  });

  // Stage 1.1.0: `2 remote` on a workspace row while that workspace has live
  // sessions. The item can be switched off from the sidebar's Show menu.
  client.addWorkspaceRowBadgeItem({
    id: "remote-control-workspace-badge",
    title: "Remote sessions",
    icon: "Terminal",
    Component: RemoteControlWorkspaceBadge,
  });

  // Stage 1.1.0: "Connect to host" in the composer — insert the ssh line of a
  // saved connection at the cursor.
  client.addComposerItem({
    id: "remote-control-composer-connect",
    Component: RemoteControlComposerItem,
  });

  // Stage 1.1.0: remember which remote host a new workspace belongs to, in the
  // workspace's own metadata.
  client.addNewWorkspaceItem({
    id: "remote-control-new-workspace",
    Component: RemoteControlNewWorkspaceItem,
  });

  // Paseo 0.21.1 `client.sidebarView`: a device that switched the sidebar to the
  // Remote Control view can return to the stock tree from the console itself,
  // instead of walking to Settings → Sidebar. Guarded because a host older than
  // 0.21.1 has no controller; there the button does nothing.
  const exitSidebarView = (): void => {
    const controller = client.sidebarView;
    if (!controller) return;
    void controller.selectDefault().catch(() => undefined);
  };

  // Global entry points.
  client.addScreen({
    id: SCREEN_ID,
    title: "Remote Control",
    Component: (props: PluginScreenProps) => (
      <RemoteControlScreen {...props} onSelectDefaultSidebar={exitSidebarView} />
    ),
  });

  client.addCommandCenterItem({
    id: "remote-control-open-console",
    title: "Open remote-control console",
    icon: "Globe",
    keywords: ["remote", "control", "console", "ssh", "rdp", "vnc"],
    context: "global",
    async onSelect({ openScreen }) {
      openScreen({ screenId: SCREEN_ID });
    },
  });

  // Stage 0.25.11 (G3): the two entries the plan asks for. "New connection"
  // lands on the console's connection form; "Lock vault" drops the cached
  // master password without opening the console at all.
  client.addCommandCenterItem({
    id: "remote-control-new-connection",
    title: "New remote connection",
    icon: "Server",
    keywords: ["remote", "new", "connection", "ssh", "rdp", "vnc"],
    context: "global",
    async onSelect({ openScreen }) {
      openScreen({ screenId: SCREEN_ID, params: { action: "new" } });
    },
  });

  client.addCommandCenterItem({
    id: "remote-control-lock-vault",
    title: "Lock remote-control vault",
    icon: "Lock",
    keywords: ["remote", "vault", "lock", "secret"],
    context: "global",
    async onSelect({ rpc }) {
      await rpc(vaultLock, {});
    },
  });

  // Paseo 0.20 actions and keybindings (1.5.0): the console and the vault lock as
  // rebindable actions instead of Command Center rows only.
  client.addAction({
    id: "open-console",
    title: "Open remote-control console",
    icon: "Globe",
    context: "global",
    run({ openScreen }) {
      openScreen({ screenId: SCREEN_ID });
    },
  });
  client.addKeybinding({ action: "open-console", combo: "Mod+Shift+M" });
  client.addAction({
    id: "lock-vault",
    title: "Lock remote-control vault",
    icon: "Lock",
    context: "global",
    async run({ rpc }) {
      await rpc(vaultLock, {});
    },
  });

  // `/remote` (stage 0.25.11, G3): the console, the connection form or the
  // lock action without leaving the composer.
  client.addSlashCommand({
    name: "remote",
    description: "Open the remote-control console, add a connection or lock the storage",
    argumentHint: "console | new | lock",
    context: "workspace",
    async onSubmit({ args, rpc, openScreen }) {
      const subcommand = args.trim().toLowerCase();
      if (subcommand === "lock") {
        await rpc(vaultLock, {});
        return;
      }
      openScreen({
        screenId: SCREEN_ID,
        ...(subcommand === "new" ? { params: { action: "new" } } : {}),
      });
    },
  });

  // Opening sessions lives in the sidebar panel, which lists the
  // connections: ssh opens a terminal tab, rdp/vnc an external window.

  // The daemon-side Paseo API (needed by the console to open terminals) only
  // reaches plugin code with an RPC handler context, so refresh it from the
  // client even when no panel is mounted — otherwise a console opened right
  // after a plugin reload gets 503 until some UI happens to call an RPC.
  const ping = (): void => {
    void client.rpc(state, {}).catch(() => {
      // The daemon may be reconnecting; the next tick retries.
    });
  };
  ping();
  const heartbeat = setInterval(ping, 10_000);

  return () => clearInterval(heartbeat);
}
