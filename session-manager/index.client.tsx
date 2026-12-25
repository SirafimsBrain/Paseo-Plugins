import type { PluginClientContext, PluginWorkspaceLayout } from "@getpaseo/plugin/client";
import { AgentSessionsPanel } from "./client/agent-sessions-panel";
import { SessionManagerPanel } from "./client/session-manager-panel";
import { parseSessionArgs } from "./client/session-slash";
import { SessionManagerSettingsScreen } from "./client/settings-screen";
import { setSessionManagerIntent } from "./client/intent";
import { SessionManagerFooterIcon, SessionManagerSidebarItem } from "./client/sidebar-item";
import { refreshSession } from "./shared/session-manager";
import {
  SESSIONS_PANEL_ID,
  sessionsPanelIdentity,
  sessionsPanelParams,
} from "./shared/panel-params";

const SETTINGS_SCREEN_ID = "session-manager-settings";
const PANEL_ID = SESSIONS_PANEL_ID;

/**
 * Opens the sessions panel through the workspace layout (Paseo 0.19.0).
 *
 * Replaces the `openPanel(id)` callback that Paseo deprecated in 0.19.0 (removal
after 2027-05-01): `workspaceLayout.open` reuses an open tab of the same panel
and focuses it, otherwise it adds one to the focused pane — the behaviour the
callback had. The layout handle throws `PluginWorkspaceUnavailableError` when
this client does not know the workspace, so a panel opened from a workspace the
client has already dropped is reported as a toast instead of a silent no-op.
 */
function openSessionsPanel(layout: PluginWorkspaceLayout): void {
  layout.open({ panelId: PANEL_ID });
}

export default function contribute(client: PluginClientContext) {
  client.addWorkspacePanel({
    id: PANEL_ID,
    title: "Agent Sessions",
    icon: "Database",
    locations: ["workspace", "explorer"],
    // 0.10.0 (Paseo 0.20.0): one cleanup list per provider. The params filter
    // the list, the identity keeps the tabs apart, and the panel names its tab
    // after the provider instead of showing "Agent Sessions" three times.
    params: sessionsPanelParams,
    identity: sessionsPanelIdentity,
    minWidth: 520,
    Component: SessionManagerPanel,
  });
  // 0.7.0: the same listing, scoped to one agent. `params.agentId` is the only
  // target it can act on, so it cannot delete another agent's transcripts.
  client.addAgentPanel({
    id: "session-manager-agent",
    title: "Agent sessions",
    icon: "Database",
    minWidth: 380,
    Component: AgentSessionsPanel,
  });
  // 0.7.0: `/sessions [old [days]] | archived | settings` — the chat-side entry
  // point. It writes the same intent the Command Center items use, so the panel
  // applies the filter with one code path (see `client/session-slash.ts`).
  client.addSlashCommand({
    name: "sessions",
    description: "Open the agent session cleanup panel, filtered",
    argumentHint: "[old [days]] | archived | settings",
    context: "workspace",
    onSubmit({ args, workspaceLayout, openSettings }) {
      const parsed = parseSessionArgs(args);
      if (parsed.openSettings) {
        openSettings(SETTINGS_SCREEN_ID);
        return;
      }
      if (parsed.intent) setSessionManagerIntent(parsed.intent);
      openSessionsPanel(workspaceLayout);
    },
  });
  client.addSettingsScreen({
    id: SETTINGS_SCREEN_ID,
    title: "Agent session cleanup",
    icon: "Database",
    Component: SessionManagerSettingsScreen,
  });
  // 0.5.0 sidebar entry point (§19.3 item 3): a footer status/count row. It
  // opens a summary popover, not the workspace panel: a sidebar item gets
  // `openPopover`/`openScreen` and no `openPanel`, so the panel keeps the
  // destructive flow and the row is the read-only overview.
  client.addSidebarFooterItem({
    id: "session-manager-status",
    title: "Agent sessions",
    Component: SessionManagerSidebarItem,
  });
  // 0.11.0 (Paseo 0.22.2): the same status as a compact icon button with a count
  // badge in the sidebar footer, so the count is visible without an open row.
  client.addSidebarFooterIcon({
    id: "session-manager-footer",
    title: "Agent sessions",
    Component: SessionManagerFooterIcon,
  });
  client.addCommandCenterItem({
    id: "open-session-manager",
    title: "Open agent sessions",
    icon: "Database",
    keywords: ["session", "delete", "cleanup", "history"],
    context: "workspace",
    onSelect({ workspaceLayout }) {
      openSessionsPanel(workspaceLayout);
    },
  });
  client.addCommandCenterItem({
    id: "open-session-manager-old",
    title: "Agent sessions older than 30 days",
    icon: "Database",
    keywords: ["session", "cleanup", "old", "delete"],
    context: "workspace",
    onSelect({ workspaceLayout }) {
      setSessionManagerIntent({ ageDays: 30, selectShown: true });
      openSessionsPanel(workspaceLayout);
    },
  });
  client.addCommandCenterItem({
    id: "open-session-manager-archived",
    title: "Clean up archived agent sessions",
    icon: "Database",
    keywords: ["session", "archived", "cleanup", "delete"],
    context: "workspace",
    onSelect({ workspaceLayout }) {
      setSessionManagerIntent({ archivedOnly: true, selectShown: true });
      openSessionsPanel(workspaceLayout);
    },
  });
  // Refresh action (0.3.3): reopen the selected agent's provider session so
  // `agent.session_open` runs again, then rescan with a cold listing cache — the
  // supported answer to a stale "still running" flag instead of waiting out the
  // 30-second TTL (§18.3 item 3). A throw is surfaced by the host as an error toast,
  // so a refused reload is never silent.
  client.addCommandCenterItem({
    id: "refresh-session-list",
    title: "Refresh session list (reopen this agent's session)",
    icon: "RefreshCw",
    keywords: ["session", "refresh", "reload", "reopen", "stale", "runtime", "list"],
    context: "agent",
    async onSelect({ agent, rpc, workspaceLayout }) {
      const result = await rpc(refreshSession, { agentId: agent.id });
      if (!result.ok) {
        throw new Error(result.error ?? "Could not reopen the agent session.");
      }
      setSessionManagerIntent({ refresh: true });
      openSessionsPanel(workspaceLayout);
    },
  });
  // Paseo 0.20 actions and keybindings (0.10.0): `/sessions` and the two cleanup
  // entries as rebindable actions, so they appear in Settings → Shortcuts and can
  // be run without typing a slash command.
  client.addAction({
    id: "open-sessions",
    title: "Open agent sessions",
    icon: "Database",
    context: "workspace",
    run({ workspaceLayout }) {
      openSessionsPanel(workspaceLayout);
    },
  });
  client.addKeybinding({ action: "open-sessions", combo: "Mod+Shift+S" });
  client.addAction({
    id: "cleanup-old-sessions",
    title: "Select agent sessions older than 30 days",
    icon: "Database",
    context: "workspace",
    run({ workspaceLayout }) {
      setSessionManagerIntent({ ageDays: 30, selectShown: true });
      openSessionsPanel(workspaceLayout);
    },
  });
  client.addCommandCenterItem({
    id: "open-session-manager-settings",
    title: "Agent session cleanup settings",
    icon: "Database",
    keywords: ["session", "settings", "cleanup", "export"],
    context: "workspace",
    onSelect({ openSettings }) {
      openSettings(SETTINGS_SCREEN_ID);
    },
  });
  return () => {};
}
