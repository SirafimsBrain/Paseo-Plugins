import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useHosts, usePaseo, useWorkspaceLayout } from "@getpaseo/plugin/client";
import { ScrollView, TextInput, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { scaledFont, type HostTypography } from "../shared/host-fonts";
import {
  buildSyncRows,
  canRegister,
  canRemove,
  describeRow,
  identityKey,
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
  const typography = useHostTypography();

  const queryKey = useMemo(() => ["paseo-host-sync", host.id], [host.id]);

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

  const renderRow = (row: SyncRow) => {
    const registration = row.daemonHost;
    const isDrafting = draftKey === row.key;
    const isArmed = registration !== null && pendingRemove === registration.registrationId;
    const isFocused =
      row.serverId !== null && row.serverId === params.host;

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

        {row.serverId !== null ? (
          <View style={styles.idRow}>
            <Text style={styles.idText}>{row.serverId}</Text>
            {action("Copy id", "neutral", () => copyHostId(row.serverId as string))}
            {row.serverId !== params.host
              ? action("Open in its own tab", "neutral", () => openHostTab(row))
              : null}
          </View>
        ) : (
          <Text style={styles.detail}>No server id yet — the daemon has not reached this host</Text>
        )}

        {registration !== null && registration.serverId === null ? (
          <Text style={styles.detail}>
            Registration {registration.sourceId}://{registration.sourceKey}
          </Text>
        ) : null}
        {registration?.error ? <Text style={styles.detail}>{registration.error}</Text> : null}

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
        {action(directory.isFetching ? "Refreshing…" : "Refresh", "neutral", () => {
          void directory.refetch();
        }, directory.isFetching)}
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
