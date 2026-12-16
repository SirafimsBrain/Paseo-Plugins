import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import {
  getPaseoClient,
  useComposers,
  useHosts,
  usePaseo,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { Icon, ScrollView, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { scaledFont, type HostTypography } from "../shared/host-fonts";
import {
  AGENT_HANDLING_RULES,
  formatPaseoRemoteAgentPrompt,
  formatPaseoRemoteAgentsPrompt,
  formatPaseoRemoteServerNewAgentPrompt,
  formatPaseoRemoteServerPrompt,
} from "../shared/orchestration-prompt";
import {
  activeRemoteAgents,
  toRemoteAgentSummary,
  type RemoteAgentSummary,
} from "../shared/remote-agents";
import {
  buildSyncRows,
  canRegister,
  canRemove,
  describeRow,
  identityKey,
  orchestrationServerId,
  registrationBroken,
  stateBadge,
  suggestConnection,
  summarizeRows,
  type DaemonHost,
  type SyncRow,
} from "../shared/host-sync";
import { useHostTypography } from "./use-host-typography";
import {
  HOST_SYNC_PANEL_ID,
  hostSyncPanelTitle,
  type HostSyncPanelParams,
} from "../shared/panel";

/**
 * The subset of the daemon's host summary this panel reads. Declared
 * structurally so the plugin does not need `@getpaseo/client` as a dependency:
 * the value arrives through `usePaseo().hosts.list()`, whose types come from
 * the host SDK.
 */
interface RawDaemonHost {
  registrationId: string;
  serverId: string | null;
  label: string | null;
  source: { id: string; key: string };
  status: "error" | "connecting" | "online" | "offline" | "disabled";
  enabled: boolean;
  targetDescription: string;
  error: { code: string; message: string } | null;
}

function toDaemonHost(host: RawDaemonHost): DaemonHost {
  return {
    registrationId: host.registrationId,
    serverId: host.serverId,
    label: host.label,
    sourceId: host.source.id,
    sourceKey: host.source.key,
    status: host.status,
    enabled: host.enabled,
    targetDescription: host.targetDescription,
    error: host.error ? `${host.error.code}: ${host.error.message}` : null,
  };
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) return error.message;
  if (typeof error === "string" && error.trim().length > 0) return error;
  return fallback;
}

type ButtonTone = "primary" | "neutral" | "danger";

export function HostSyncPanel({
  theme,
  host,
  layout,
  params,
  tab,
  workspaceId,
}: PluginWorkspacePanelProps<HostSyncPanelParams>) {
  const paseo = usePaseo();
  // 0.2.0 (Paseo 0.20.0): a row opens its host in a tab of its own, keyed by
  // `params.host`; the layout handle is what places it.
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const hosts = useHosts();
  const toast = useToast();
  const queryClient = useQueryClient();
  const typography = useHostTypography(theme);
  // Paseo exposes active/focused composers to plugins; insertion never sends.
  const focusedComposers = useComposers({ focused: true });
  // Which server rows have their remote-agent dropdown expanded. Collapsed by
  // default: a long flat agent feed made the panel unreadable.
  const [expandedServers, setExpandedServers] = useState<ReadonlySet<string>>(
    () => new Set<string>(),
  );

  const queryKey = useMemo(() => ["paseo-host-sync", host.id], [host.id]);
  const remoteAgentsQueryKeyRoot = useMemo(() => [...queryKey, "remote-agents"], [queryKey]);

  function remoteAgentsQueryKey(serverId: string): readonly unknown[] {
    return [...remoteAgentsQueryKeyRoot, serverId];
  }

  /**
   * Insert a block into the focused composer. Paseo's `insertText` can throw
   * synchronously (for example when the focused composer is a draft or the
   * input refuses the change), so any failure falls back to copying the block
   * to the clipboard instead of surfacing a raw exception to the user.
   */
  function insertPromptBlock(text: string, what: string): void {
    const composer = focusedComposers[0];
    const copyFallback = (reason: string) => {
      void copyText(text).then(
        () => toast.show(`${reason}; ${what} copied to clipboard — paste it into the composer`, {
          variant: "info",
        }),
        () => toast.error(`${reason}, and the clipboard is unavailable on this client`),
      );
    };
    if (!composer) {
      copyFallback("No focused agent composer");
      return;
    }
    try {
      // Insert a self-contained block at the cursor; preserve existing prompt text.
      composer.insertText(composer.prompt.trim().length > 0 ? `\n\n${text}\n` : `${text}\n`);
    } catch (error) {
      copyFallback(errorMessage(error, "Composer insertion failed"));
      return;
    }
    void composer.focus().catch(() => {
      toast.show("Inserted, but the composer could not take focus", { variant: "info" });
    });
  }

  const toggleAgentsDropdown = (serverId: string) => {
    setExpandedServers((current) => {
      const next = new Set(current);
      if (next.has(serverId)) next.delete(serverId);
      else next.add(serverId);
      return next;
    });
  };

  // Per-row register form: only one host is being registered at a time, so the
  // draft lives beside the row key instead of inside every row's state.
  const [draftKey, setDraftKey] = useState<string | null>(null);
  const [connectionDraft, setConnectionDraft] = useState("");
  const [labelDraft, setLabelDraft] = useState("");
  // Two-step removal: the first press arms, the second removes.
  const [pendingRemove, setPendingRemove] = useState<string | null>(null);

  /**
   * The daemon registry. Read through the daemon's own API rather than by
   * editing `hosts.json`: the daemon owns that file, validates its content and
   * keeps it in sync with live connections.
   */
  const directory = useQuery({
    queryKey,
    queryFn: async () => {
      const result = await paseo.hosts.list();
      return { self: result.self, hosts: result.hosts.map(toDaemonHost) };
    },
    staleTime: 0,
  });

  const rows = useMemo(
    () => buildSyncRows(hosts, directory.data?.hosts ?? []),
    [hosts, directory.data],
  );
  const summary = useMemo(() => summarizeRows(rows), [rows]);

  /** Server ids the remote-agent queries are keyed by (unique, non-empty). */
  const serverIds = useMemo(
    () =>
      [
        ...new Set(
          rows
            .map((row) => row.serverId)
            .filter((serverId): serverId is string => serverId !== null && serverId.length > 0),
        ),
      ],
    [rows],
  );

  /**
   * One independently refreshable remote-agent query per server id.
   *
   * Two sources, tried in order:
   * 1. `getPaseoClient(serverId)` borrows the app's own connection to the host.
   *    It answers even when the daemon's connected-host route is down — the
   *    common case when the app shows agents running on a host whose registry
   *    registration reports `host_offline`/`host_unknown`.
   * 2. `paseo.hosts.client(serverId)` opens the daemon-side route; it is the
   *    only path for registry-only rows (no app host), and it must be disposed.
   * The borrowed app client belongs to the app's connection and is never
   * disposed here.
   */
  const remoteAgentQueries = useQueries({
    queries: serverIds.map((serverId) => ({
      queryKey: remoteAgentsQueryKey(serverId),
      queryFn: async (): Promise<RemoteAgentSummary[]> => {
        let appError: unknown = null;
        try {
          const api = getPaseoClient(serverId);
          const result = await api.agents.list({ includeBackground: true });
          return activeRemoteAgents(result.entries.map((entry) => toRemoteAgentSummary(entry.agent)));
        } catch (error) {
          appError = error;
        }
        let remote: Awaited<ReturnType<typeof paseo.hosts.client>> | null = null;
        try {
          remote = await paseo.hosts.client(serverId);
          const result = await remote.agents.list({ includeBackground: true });
          return activeRemoteAgents(result.entries.map((entry) => toRemoteAgentSummary(entry.agent)));
        } catch (daemonError) {
          throw new Error(
            `app connection: ${errorMessage(appError, "not connected")}; daemon route: ${errorMessage(daemonError, "route failed")}`,
          );
        } finally {
          if (remote) await remote.dispose().catch(() => undefined);
        }
      },
      staleTime: 0,
      retry: 1,
    })),
  });

  const remoteAgentQueryByServerId = useMemo(() => {
    const queries = new Map<string, (typeof remoteAgentQueries)[number]>();
    serverIds.forEach((serverId, index) => {
      const query = remoteAgentQueries[index];
      if (query) queries.set(serverId, query);
    });
    return queries;
  }, [remoteAgentQueries, serverIds]);

  const focused =
    params.host === undefined
      ? null
      : (rows.find(
          (row) => row.serverId === params.host || row.daemonHost?.serverId === params.host,
        ) ?? null);
  /** The focused host's row first, so a host tab opens on its own row. */
  const orderedRows = useMemo(() => {
    if (focused === null) return rows;
    return [focused, ...rows.filter((row) => row.key !== focused.key)];
  }, [rows, focused]);

  // A host tab is named after the host once the registry answers; the static
  // panel title stays for the unfiltered table. `setTitle` never changes the
  // tab's identity, so it is safe as the only dependency beside the label.
  const { setTitle } = tab;
  useEffect(() => {
    if (params.host === undefined) {
      setTitle(null);
      return;
    }
    setTitle(hostSyncPanelTitle(focused?.label, params.host));
  }, [params.host, focused?.label, setTitle]);

  /** Opens one host as a tab of its own beside this one. */
  const openHostTab = (row: SyncRow) => {
    if (row.serverId === null) return;
    try {
      workspaceLayout.open(
        { panelId: HOST_SYNC_PANEL_ID, params: { host: row.serverId } },
        { placement: { type: "beside" } },
      );
    } catch {
      toast.error("This workspace cannot open another tab right now");
    }
  };

  const register = useMutation({
    mutationFn: async (input: { connection: string; label: string }) =>
      paseo.hosts.add({
        connection: input.connection,
        ...(input.label.length > 0 ? { label: input.label } : {}),
      }),
    onSuccess: async (registration) => {
      toast.show(
        `Registered ${registration.label ?? registration.targetDescription} in the daemon registry`,
        { variant: "success" },
      );
      setDraftKey(null);
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => toast.error(errorMessage(error, "Registration failed")),
  });

  const remove = useMutation({
    mutationFn: async (registrationId: string) => paseo.hosts.remove(registrationId),
    onSuccess: async () => {
      toast.show("Removed from the daemon registry", { variant: "success" });
      setPendingRemove(null);
      await queryClient.invalidateQueries({ queryKey });
    },
    onError: (error) => toast.error(errorMessage(error, "Removal failed")),
  });

  const copyHostId = (serverId: string) => {
    void copyText(serverId)
      .then(() => toast.show(`Copied host id ${serverId}`, { variant: "success" }))
      .catch(() => toast.error("The clipboard is unavailable on this client"));
  };

  const copyTarget = (value: string, message: string) => {
    void copyText(value)
      .then(() => toast.show(message, { variant: "success" }))
      .catch(() => toast.error("The clipboard is unavailable on this client"));
  };

  const startDraft = (row: SyncRow) => {
    if (!row.uiHost) return;
    setPendingRemove(null);
    setDraftKey(row.key);
    setConnectionDraft(suggestConnection(row.uiHost));
    setLabelDraft(row.uiHost.label);
  };

  const submitDraft = (row: SyncRow) => {
    if (!row.uiHost) return;
    const connection = connectionDraft.trim();
    if (connection.length === 0) {
      toast.error("Enter the host connection, for example ssh://user@host");
      return;
    }
    register.mutate({ connection, label: labelDraft.trim() });
  };

  const styles = useMemo(
    () => ({
      screen: {
        flex: 1,
        backgroundColor: theme.colors.surface0,
        padding: layout.compact ? 12 : 16,
        gap: layout.compact ? 8 : 10,
      },
      header: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        justifyContent: "space-between" as const,
        gap: 8,
      },
      headerActions: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexShrink: 1,
        gap: 8,
      },
      title: {
        color: theme.colors.foreground,
        fontSize: scaledFont(layout.compact ? 17 : 19, typography),
        fontWeight: "600" as const,
      },
      subtitle: {
        color: theme.colors.foregroundMuted,
        fontSize: scaledFont(12, typography),
      },
      banner: {
        borderWidth: 1,
        borderColor: theme.colors.statusDanger,
        borderRadius: 8,
        padding: 10,
        gap: 2,
      },
      bannerTitle: {
        color: theme.colors.statusDanger,
        fontSize: scaledFont(12, typography),
        fontWeight: "600" as const,
      },
      bannerText: {
        color: theme.colors.foregroundMuted,
        fontSize: scaledFont(11, typography),
      },
      list: {
        gap: 8,
        paddingBottom: 24,
      },
      card: {
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface1,
        borderRadius: 10,
        padding: layout.compact ? 10 : 12,
        gap: 6,
      },
      cardHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 8,
      },
      rowLabel: {
        flexShrink: 1,
        color: theme.colors.foreground,
        fontSize: scaledFont(14, typography),
        fontWeight: "600" as const,
      },
      badge: {
        borderRadius: 999,
        borderWidth: 1,
        paddingHorizontal: 8,
        paddingVertical: 1,
      },
      badgeText: {
        fontSize: scaledFont(10, typography),
      },
      detail: {
        color: theme.colors.foregroundMuted,
        fontSize: scaledFont(11, typography),
      },
      idRow: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        flexWrap: "wrap" as const,
        gap: 6,
      },
      idText: {
        color: theme.colors.foreground,
        fontSize: scaledFont(11, typography),
        fontFamily: typography.monoFontFamily || "monospace",
      },
      actions: {
        flexDirection: "row" as const,
        flexWrap: "wrap" as const,
        gap: 8,
        marginTop: 2,
      },
      button: {
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 6,
      },
      buttonText: {
        fontSize: scaledFont(12, typography),
        fontWeight: "600" as const,
      },
      draft: {
        gap: 6,
        marginTop: 4,
      },
      input: {
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface2,
        color: theme.colors.foreground,
        borderRadius: 8,
        paddingHorizontal: 10,
        paddingVertical: 8,
        fontSize: scaledFont(12, typography),
      },
      hint: {
        color: theme.colors.foregroundMuted,
        fontSize: scaledFont(10, typography),
      },
      dropdownHeader: {
        flexDirection: "row" as const,
        alignItems: "center" as const,
        gap: 6,
        paddingVertical: 2,
      },
      dropdownTitle: {
        color: theme.colors.foreground,
        fontSize: scaledFont(12, typography),
        fontWeight: "600" as const,
      },
      agentRow: {
        borderWidth: 1,
        borderColor: theme.colors.border,
        backgroundColor: theme.colors.surface0,
        borderRadius: 8,
        padding: layout.compact ? 8 : 10,
        gap: 3,
      },
      agentTitle: {
        color: theme.colors.foreground,
        fontSize: scaledFont(12, typography),
        fontWeight: "600" as const,
      },
      footer: {
        color: theme.colors.foregroundMuted,
        fontSize: scaledFont(10, typography),
      },
      empty: {
        color: theme.colors.foregroundMuted,
        fontSize: scaledFont(12, typography),
      },
    }),
    [theme, layout.compact, typography],
  );

  const buttonStyle = (tone: ButtonTone) => {
    if (tone === "primary") {
      return [styles.button, { backgroundColor: theme.colors.accent }];
    }
    if (tone === "danger") {
      return [styles.button, { borderWidth: 1, borderColor: theme.colors.statusDanger }];
    }
    return [styles.button, { borderWidth: 1, borderColor: theme.colors.border }];
  };

  const buttonTextColor = (tone: ButtonTone) => {
    if (tone === "primary") return theme.colors.accentForeground;
    if (tone === "danger") return theme.colors.statusDanger;
    return theme.colors.foreground;
  };

  const badgeColor = (row: SyncRow) => {
    if (row.state === "synced") return theme.colors.statusSuccess;
    if (row.state === "missing") return theme.colors.statusWarning;
    return theme.colors.statusDanger;
  };

  const action = (label: string, tone: ButtonTone, onPress: () => void, disabled = false) => (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      disabled={disabled}
      onPress={onPress}
      style={[buttonStyle(tone), disabled ? { opacity: 0.5 } : null]}
    >
      <Text style={[styles.buttonText, { color: buttonTextColor(tone) }]}>{label}</Text>
    </Pressable>
  );

  const refreshServer = async (serverId: string | null): Promise<void> => {
    try {
      // Refresh registration/connection/status fields for the directory...
      await directory.refetch();
      // ...and independently refetch agents for just this server.
      if (serverId !== null) {
        await queryClient.refetchQueries({
          queryKey: remoteAgentsQueryKey(serverId),
          exact: true,
        });
      }
    } catch (error) {
      toast.error(errorMessage(error, "Server refresh failed"));
    }
  };

  const renderRow = (row: SyncRow) => {
    const registration = row.daemonHost;
    const isDrafting = draftKey === row.key;
    const isArmed = registration !== null && pendingRemove === registration.registrationId;
    const isFocused =
      row.serverId !== null && row.serverId === params.host;
    // Only the daemon-reported serverId is valid for paseo_* routing; copy and
    // insertion stay disabled while no online registration provides one.
    const targetServerId = orchestrationServerId(row);

    return (
      <View
        key={row.key}
        style={[
          styles.card,
          isFocused ? { borderColor: theme.colors.accent } : null,
        ]}
      >
        <View style={styles.cardHeader}>
          <Text style={styles.rowLabel}>{row.label}</Text>
          <View style={[styles.badge, { borderColor: badgeColor(row) }]}>
            <Text style={[styles.badgeText, { color: badgeColor(row) }]}>{stateBadge(row)}</Text>
          </View>
        </View>
        <Text style={styles.detail}>{describeRow(row)}</Text>

        {row.serverId !== null || targetServerId !== null ? (
          <View style={styles.idRow}>
            <Text style={styles.idText}>{targetServerId ?? row.serverId}</Text>
            {targetServerId !== null
              ? action("Copy id", "neutral", () => copyHostId(targetServerId))
              : null}
            {targetServerId !== null
              ? action("Insert server target", "neutral", () => {
                  insertPromptBlock(
                    formatPaseoRemoteServerPrompt({
                      serverId: targetServerId,
                      serverLabel: row.label,
                      registrationId: registration?.registrationId ?? null,
                    }),
                    "server target",
                  );
                })
              : null}
            {targetServerId !== null
              ? action("Insert new-agent target", "neutral", () => {
                  insertPromptBlock(
                    formatPaseoRemoteServerNewAgentPrompt({
                      serverId: targetServerId,
                      serverLabel: row.label,
                      registrationId: registration?.registrationId ?? null,
                    }),
                    "new-agent server target",
                  );
                })
              : null}
            {targetServerId !== null
              ? action("Copy new-agent target", "neutral", () => {
                  copyTarget(
                    formatPaseoRemoteServerNewAgentPrompt({
                      serverId: targetServerId,
                      serverLabel: row.label,
                      registrationId: registration?.registrationId ?? null,
                    }),
                    `Copied Paseo new-agent server target ${targetServerId}`,
                  );
                })
              : null}
            {row.serverId !== params.host
              ? action("Open in its own tab", "neutral", () => openHostTab(row))
              : null}
          </View>
        ) : (
          <Text style={styles.detail}>No server id yet — the daemon has not reached this host</Text>
        )}
        {row.serverId !== null && targetServerId === null ? (
          <Text style={styles.detail}>
            Copy and insertion are disabled until an online daemon registration provides the
            serverId that paseo_list_hosts reports.
          </Text>
        ) : null}

        {registration !== null && registration.serverId === null ? (
          <Text style={styles.detail}>
            Registration {registration.sourceId}://{registration.sourceKey}
          </Text>
        ) : null}
        {registration?.error ? <Text style={styles.detail}>{registration.error}</Text> : null}
        {registrationBroken(row) ? (
          <View style={styles.banner}>
            <Text style={styles.bannerTitle}>Daemon route unavailable</Text>
            <Text style={styles.bannerText}>
              The app can still list agents on this host, but agents cannot send tasks to it
              until the registration works. The registration targets{" "}
              {registration?.targetDescription ?? "an unknown address"}. Remove it and register the
              host again with the connection that reaches it.
            </Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          {action(
            directory.isFetching || remoteAgentQueryByServerId.get(row.serverId ?? "")?.isFetching
              ? "Refreshing…"
              : "Refresh",
            "neutral",
            () => void refreshServer(row.serverId),
            directory.isFetching || remoteAgentQueryByServerId.get(row.serverId ?? "")?.isFetching,
          )}
        </View>

        {row.serverId !== null ? (
          <View style={styles.draft}>
            {(() => {
              const serverId = row.serverId;
              if (serverId === null) return null;
              const query = remoteAgentQueryByServerId.get(serverId);
              const agents = query?.data ?? [];
              const expanded = expandedServers.has(serverId);
              const count = agents.length;
              const serverLabel = row.label;
              return (
                <>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={expanded ? "Collapse remote agents" : "Expand remote agents"}
                    onPress={() => toggleAgentsDropdown(serverId)}
                    style={styles.dropdownHeader}
                  >
                    <Icon
                      name={expanded ? "ChevronDown" : "ChevronRight"}
                      size={scaledFont(14, typography)}
                      color={theme.colors.foregroundMuted}
                    />
                    <Text style={styles.dropdownTitle}>
                      Available remote agents{" "}
                      {query?.isFetching
                        ? "…"
                        : query?.error
                          ? "(unavailable)"
                          : ` (${count})`}
                    </Text>
                  </Pressable>
                  {query?.isFetching ? <ActivityIndicator /> : null}
                  {query?.error ? (
                    <Text style={styles.detail}>
                      Remote agents unavailable (app connection and daemon route both failed):{" "}
                      {errorMessage(query.error, "Paseo remote agents could not be listed")}
                    </Text>
                  ) : null}
                  {expanded && count === 0 && !query?.isFetching && !query?.error ? (
                    <Text style={styles.detail}>No available remote agents on this server.</Text>
                  ) : null}
                  {expanded && count > 1 && targetServerId !== null ? (
                    <View style={styles.actions}>
                      {action("Insert all", "neutral", () =>
                        insertPromptBlock(
                          formatPaseoRemoteAgentsPrompt(
                            agents.map((agent) => ({
                              serverId: targetServerId,
                              serverLabel,
                              agentId: agent.id,
                              agentTitle: agent.title,
                            })),
                          ),
                          `fan-out to ${count} agents on ${serverLabel}`,
                        ),
                      )}
                      {action("Copy all", "neutral", () =>
                        copyTarget(
                          formatPaseoRemoteAgentsPrompt(
                            agents.map((agent) => ({
                              serverId: targetServerId,
                              serverLabel,
                              agentId: agent.id,
                              agentTitle: agent.title,
                            })),
                          ),
                          `Copied Paseo fan-out to ${count} agents on ${serverLabel}`,
                        ),
                      )}
                    </View>
                  ) : null}
                  {expanded
                    ? agents.map((agent) => (
                        <View key={agent.id} style={styles.agentRow}>
                          <Text style={styles.agentTitle} numberOfLines={1}>
                            {agent.title?.trim() || "(untitled)"}
                          </Text>
                          <Text style={styles.idText} numberOfLines={1}>
                            {agent.id}
                          </Text>
                          <Text style={styles.detail} numberOfLines={1}>
                            {agent.status} · {agent.provider}
                            {agent.model ? ` · ${agent.model}` : ""}
                            {agent.workspaceId ? ` · wks ${agent.workspaceId}` : ""}
                            {agent.cwd ? ` · ${agent.cwd}` : ""}
                          </Text>
                          {targetServerId !== null ? (
                            <View style={styles.actions}>
                              {action("Insert", "neutral", () =>
                                insertPromptBlock(
                                  formatPaseoRemoteAgentPrompt({
                                    serverId: targetServerId,
                                    serverLabel,
                                    agentId: agent.id,
                                    agentTitle: agent.title,
                                  }),
                                  `agent target ${agent.id}`,
                                ),
                              )}
                              {action("Copy", "neutral", () =>
                                copyTarget(
                                  formatPaseoRemoteAgentPrompt({
                                    serverId: targetServerId,
                                    serverLabel,
                                    agentId: agent.id,
                                    agentTitle: agent.title,
                                  }),
                                  `Copied Paseo remote agent target ${agent.id}`,
                                ),
                              )}
                            </View>
                          ) : (
                            <Text style={styles.detail}>
                              Target copying and insertion need an online daemon registration.
                            </Text>
                          )}
                        </View>
                      ))
                    : null}
                </>
              );
            })()}
          </View>
        ) : (
          <Text style={styles.detail}>
            Remote agent list requires a non-null serverId from Paseo registration.
          </Text>
        )}

        {canRegister(row) && !isDrafting ? (
          <View style={styles.actions}>
            {action("Register", "primary", () => startDraft(row), register.isPending)}
          </View>
        ) : null}

        {isDrafting ? (
          <View style={styles.draft}>
            <Text style={styles.hint}>Connection of this host</Text>
            <TextInput
              value={connectionDraft}
              onChangeText={setConnectionDraft}
              placeholder="ssh://user@host:6767"
              placeholderTextColor={theme.colors.foregroundMuted}
              autoCapitalize="none"
              autoCorrect={false}
              style={styles.input}
            />
            <Text style={styles.hint}>Label shown in the registry</Text>
            <TextInput
              value={labelDraft}
              onChangeText={setLabelDraft}
              placeholder={row.label}
              placeholderTextColor={theme.colors.foregroundMuted}
              style={styles.input}
            />
            <Text style={styles.hint}>
              The app does not expose the target it stores, so confirm the connection the daemon
              should dial ({identityKey(row.serverId ?? "") || "host"} is only a guess).
            </Text>
            <View style={styles.actions}>
              {action("Confirm", "primary", () => submitDraft(row), register.isPending)}
              {action("Cancel", "neutral", () => setDraftKey(null), register.isPending)}
            </View>
          </View>
        ) : null}

        {canRemove(row) && registration !== null ? (
          <View style={styles.actions}>
            {action(
              isArmed ? "Confirm removal" : "Remove",
              "danger",
              () => {
                if (isArmed) {
                  remove.mutate(registration.registrationId);
                  return;
                }
                setDraftKey(null);
                setPendingRemove(registration.registrationId);
              },
              remove.isPending,
            )}
            {isArmed ? action("Cancel", "neutral", () => setPendingRemove(null)) : null}
          </View>
        ) : null}
      </View>
    );
  };

  const directoryError = directory.error
    ? errorMessage(directory.error, "The daemon host registry could not be read")
    : null;

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.title}>Hosts</Text>
        <View style={styles.headerActions}>
          {/* How to drive a remote agent: copied, never inserted into a target block. */}
          {action("Copy agent rules", "neutral", () =>
            copyTarget(AGENT_HANDLING_RULES, "Copied Paseo remote-agent rules to the clipboard"),
          )}
          {action(directory.isFetching ? "Refreshing…" : "Refresh", "neutral", () => {
            void directory.refetch();
          }, directory.isFetching)}
        </View>
      </View>
      <Text style={styles.subtitle}>
        {summary.synced} registered · {summary.missing} in the app only · {summary.orphan} in the
        registry only
      </Text>

      {directoryError ? (
        <View style={styles.banner}>
          <Text style={styles.bannerTitle}>Daemon registry unavailable</Text>
          <Text style={styles.bannerText}>{directoryError}</Text>
        </View>
      ) : null}

      {directory.isPending ? (
        <ActivityIndicator />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {rows.length === 0 ? (
            <Text style={styles.empty}>
              No hosts yet. Add one in Paseo, then register it here so agents can reach it.
            </Text>
          ) : (
            orderedRows.map(renderRow)
          )}
          <Text style={styles.footer}>
            “Registered” means the host is in the daemon registry (`hosts.json`) that agent tools
            read. A host added only in Paseo stays invisible to agents until it is registered.
          </Text>
        </ScrollView>
      )}
    </View>
  );
}
