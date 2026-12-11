import { useCallback, useEffect, useMemo, useState } from "react";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import {
  getPaseoClient,
  useHosts,
  usePaseo,
  useRpc,
  useSubscription,
  useWorkspaceLayout,
} from "@getpaseo/plugin/client";
import { Modal, ProviderIcon, useToast } from "@getpaseo/plugin/client/ui";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import type { CommandDefinition, CommandCategory, HistoryEntry, ProviderOptions, ProviderWithModels } from "../shared/commands";
import { defaultValuesForCommand, isFullModelRef, normalizeProviderModels, resolveModelRef } from "../shared/commands";
import { commandMatchesCategory, commandMatchesQuery } from "../shared/search";
import { mostUsedCommands, sortCommands, type CommandSort } from "../shared/analytics";
import {
  appendHistory,
  clearHistory,
  deleteCommand,
  listCategories,
  listCommands,
  listHistory,
  runBatch,
  runCommand,
  saveCategories,
  saveCommand,
  toggleFavorite,
} from "../shared/commands";
import { createSchedule } from "../shared/schedules";
import { exportCommands, importCommands, importCommandsFromUrl } from "../shared/share";
import { parseScreenParams, screenParams, type ScreenParams, type ScreenView } from "../shared/screen-params";
import { eventsStream, type CommandEvent } from "../shared/events";
import { CommandForm, type CommandFormResult } from "./command-form";
import { DashboardTab } from "./dashboard-tab";
import { ShareDialog } from "./share-dialog";
import { dispatchRemoteTarget } from "./dispatch";
import { renderPreview } from "./preview";
import { RunDialog, type BatchItemResult } from "./run-dialog";
import type { BatchTarget } from "../shared/targets";
import { ScheduleDialog } from "./schedule-dialog";
import { SchedulesTab } from "./schedules-tab";
import { interfaceFontFamily, monoFontFamily, scaledFont, useHostTypography } from "./use-host-typography";

type Tab = "library" | "history" | "schedules" | "dashboard";

interface WorkspaceOption {
  id: string;
  name: string;
  serverId: string;
  hostLabel: string;
  directory: string | null;
}

interface AgentOption {
  id: string;
  title: string | null;
  status: string;
  workspaceId: string | null;
  serverId: string;
  hostLabel: string;
}

export function workspaceKey(option: { serverId: string; id: string }): string {
  return JSON.stringify([option.serverId, option.id]);
}

export function splitWorkspaceKey(key: string): { serverId: string; workspaceId: string } {
  try {
    const parsed: unknown = JSON.parse(key);
    if (Array.isArray(parsed) && typeof parsed[0] === 'string' && typeof parsed[1] === 'string') {
      return { serverId: parsed[0] as string, workspaceId: parsed[1] as string };
    }
  } catch {
    // fall through to plain-id key
  }
  return { serverId: '', workspaceId: key };
}

export function CommandCenterSurface({
  theme,
  host,
  params,
  navigation,
  initialQuery,
}: PluginScreenProps & {
  /** Seed for the search box, sent by the library panel's `q` param (0.17.0). */
  initialQuery?: string;
}) {
  const paseo = usePaseo();
  const toast = useToast();
  const listRpc = useRpc(listCommands);
  const historyRpc = useRpc(listHistory);
  const clearHistoryRpc = useRpc(clearHistory);
  const deleteRpc = useRpc(deleteCommand);
  const favoriteRpc = useRpc(toggleFavorite);
  const saveRpc = useRpc(saveCommand);
  const runBatchRpc = useRpc(runBatch);
  const appendHistoryRpc = useRpc(appendHistory);
  const categoriesRpc = useRpc(listCategories);
  const saveCategoriesRpc = useRpc(saveCategories);
  const createScheduleRpc = useRpc(createSchedule);
  const exportRpc = useRpc(exportCommands);
  const importRpc = useRpc(importCommands);
  const importUrlRpc = useRpc(importCommandsFromUrl);

  // All configured app hosts (multi-host fan-out). Older hosts may not provide
  // the loader — fall back to single-host mode instead of crashing.
  let hosts: readonly { serverId: string; label: string; status: string }[] = [];
  try {
    hosts = useHosts();
  } catch {
    hosts = [];
  }
  const localServerId = host?.id ?? "";
  // Stable key for the hosts array: the loader may return a fresh array
  // identity every render, which must not retrigger the loaders effect.
  const hostsKey = JSON.stringify(hosts.map((item) => [item.serverId, item.label, item.status]));

  const [tab, setTab] = useState<Tab>("library");
  const [editing, setEditing] = useState<CommandDefinition | null>(null);
  const [creating, setCreating] = useState(false);
  const [running, setRunning] = useState<CommandDefinition | null>(null);
  /** Card-level "Schedule" flow: the dialog opens prefilled from this command. */
  const [scheduling, setScheduling] = useState<CommandDefinition | null>(null);
  const [schedulingBusy, setSchedulingBusy] = useState(false);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [repeatPreset, setRepeatPreset] = useState<{
    values: Record<string, string>;
    workspaceKey: string | null;
    provider: string | null;
    agentId: string | null;
  } | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  const [commands, setCommands] = useState<CommandDefinition[] | null>(null);
  const [commandsError, setCommandsError] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceOption[]>([]);
  const [agents, setAgents] = useState<AgentOption[]>([]);
  const [providers, setProviders] = useState<ProviderWithModels[]>([]);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [categories, setCategories] = useState<CommandCategory[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState(initialQuery ?? "");
  const [searchVisible, setSearchVisible] = useState((initialQuery ?? "").length > 0);
  const [sharing, setSharing] = useState(false);
  /** Library ordering (0.11.0): favorites-first or most-runs-first. */
  const [sortMode, setSortMode] = useState<CommandSort>("default");
  /** Deep links (0.6.0): command/schedule the screen params asked to focus. */
  const [focusedCommandId, setFocusedCommandId] = useState<string | null>(null);
  const [highlightScheduleId, setHighlightScheduleId] = useState<string | null>(null);
  /** Live activity feed (0.13.0): pushed by `command-center.events`. */
  const [events, setEvents] = useState<CommandEvent[]>([]);
  const [live, setLive] = useState(false);
  /** Deep link `run=`: the dialog opens once the library is loaded. */
  const [pendingRunId, setPendingRunId] = useState<string | null>(null);

  /**
   * Apply validated screen params (`shared/screen-params.ts`) — the one path
   * used by the host deep links (`/cc`, `openScreen({ params })`) and by the
   * in-screen "Show" actions, which build the same params object.
   */
  const applyParams = useCallback((next: ScreenParams) => {
    setTab(next.view);
    if (next.view === "library" && next.commandId) {
      // A focused command must be visible: drop the filters that could hide it.
      setCategoryFilter(null);
      setSearchQuery("");
      setSearchVisible(false);
      setFocusedCommandId(next.commandId);
    }
    if (next.view === "schedules" && next.scheduleId) {
      setHighlightScheduleId(next.scheduleId);
    }
    if (next.runCommandId) setPendingRunId(next.runCommandId);
  }, []);

  useEffect(() => {
    applyParams(parseScreenParams(params));
  }, [params, applyParams]);

  // Live feed: runs and schedule changes invalidate what the tabs are showing, so
  // they reload themselves instead of waiting for the next visit (0.13.0).
  const onCommandEvent = useCallback(
    (payload: { event: CommandEvent | null; recent: CommandEvent[] }) => {
      setLive(true);
      setEvents(payload.recent);
      if (payload.event && payload.event.kind !== "provisioning") {
        setReloadKey((key) => key + 1);
      }
    },
    [],
  );
  useSubscription(eventsStream, {}, onCommandEvent);

  // A `run=<command id>` link opens the run dialog only once the library is
  // loaded (the params arrive before the RPC answers).
  useEffect(() => {
    if (!pendingRunId || !commands) return;
    const target = commands.find((command) => command.id === pendingRunId);
    setPendingRunId(null);
    if (!target) return;
    setRepeatPreset(null);
    setRunning(target);
  }, [pendingRunId, commands]);

  /** Manual tab switches drop any deep-link focus. */
  const selectTab = useCallback((next: ScreenView) => {
    setFocusedCommandId(null);
    setHighlightScheduleId(null);
    setTab(next);
  }, []);

  const refresh = useCallback(() => {
    setReloadKey((key) => key + 1);
  }, []);

  const closeRunDialog = useCallback(() => {
    setRunning(null);
    setRepeatPreset(null);
  }, []);

  /** Re-run a history entry: reopens the dialog prefilled with its values, target and model. */
  const handleRepeat = useCallback(
    (entry: HistoryEntry) => {
      const command = commands?.find((candidate) => candidate.id === entry.commandId) ?? null;
      if (!command) {
        toast.error("The command was deleted — recreate it first to repeat this run.");
        return;
      }
      const workspace =
        entry.targetWorkspaceId !== null
          ? (workspaces.find((option) => option.id === entry.targetWorkspaceId) ?? null)
          : null;
      const agentOpen =
        entry.targetAgentId !== null && agents.some((agent) => agent.id === entry.targetAgentId);
      setRepeatPreset({
        values: entry.values ? { ...entry.values } : {},
        workspaceKey: workspace ? workspaceKey(workspace) : null,
        provider: entry.provider ?? command.provider ?? null,
        agentId: agentOpen ? entry.targetAgentId : null,
      });
      setRunning(command);
    },
    [commands, workspaces, agents, toast],
  );

  /**
   * Jump to a history entry's target (0.14.4, Paseo 0.17 `focusHost`): the agent a run
   * was sent to, else the workspace it ran in. `focusHost` makes the sidebar select the
   * destination host and drop the filters that could hide it, which is what makes the
   * jump work on a multi-host setup; clients without it still navigate.
   */
  const openHistoryTarget = useCallback(
    (entry: HistoryEntry) => {
      if (!navigation) return;
      const focusHost = navigation.supportsFocusHost ? { focusHost: true } : {};
      const agent = entry.targetAgentId
        ? (agents.find((candidate) => candidate.id === entry.targetAgentId) ?? null)
        : null;
      if (agent) {
        navigation.openAgent({ agentId: agent.id, serverId: agent.serverId, ...focusHost });
        return;
      }
      const workspace = entry.targetWorkspaceId
        ? (workspaces.find((candidate) => candidate.id === entry.targetWorkspaceId) ?? null)
        : null;
      if (workspace) {
        navigation.openWorkspace({
          workspaceId: workspace.id,
          serverId: workspace.serverId,
          ...focusHost,
        });
      }
    },
    [navigation, agents, workspaces],
  );

  useEffect(() => {
    let cancelled = false;
    listRpc({})
      .then((result) => {
        if (!cancelled) {
          setCommands(result.commands);
          setCommandsError(null);
        }
      })
      .catch((error: Error) => {
        if (!cancelled) setCommandsError(error.message);
      });
    return () => {
      cancelled = true;
    };
  }, [listRpc, reloadKey]);

  useEffect(() => {
    if (tab !== "history") return;
    let cancelled = false;
    historyRpc({})
      .then((result) => {
        if (!cancelled) setHistory(result.entries);
      })
      .catch(() => {
        if (!cancelled) setHistory([]);
      });
    return () => {
      cancelled = true;
    };
  }, [historyRpc, tab, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    categoriesRpc({})
      .then((result) => {
        if (!cancelled) setCategories(result.categories);
      })
      .catch(() => {
        if (!cancelled) setCategories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [categoriesRpc, reloadKey]);

  useEffect(() => {
    let cancelled = false;

    const apiFor = (serverId: string) =>
      serverId !== "" && serverId === localServerId ? paseo : getPaseoClient(serverId);

    const loadWorkspaces = async () => {
      if (hosts.length === 0) {
        const result = await paseo.workspaces.list().catch(() => null);
        if (cancelled) return;
        setWorkspaces(
          (result?.entries ?? []).map((entry) => {
            const record = entry as {
              id: string;
              projectCustomName?: string | null;
              title?: string | null;
              name: string;
              workspaceDirectory?: string | null;
              directory?: string | null;
              projectRootPath?: string | null;
            };
            const name = record.projectCustomName ?? record.title ?? record.name;
            return {
              id: record.id,
              name: name && name.length > 0 ? name : record.id,
              serverId: localServerId,
              hostLabel: "",
              directory:
                record.workspaceDirectory ?? record.directory ?? record.projectRootPath ?? null,
            };
          }),
        );
        return;
      }
      const all: WorkspaceOption[] = [];
      for (const item of hosts) {
        try {
          const api = apiFor(item.serverId);
          const result = await api.workspaces.list();
          for (const entry of result.entries) {
            const record = entry as {
              id: string;
              projectCustomName?: string | null;
              title?: string | null;
              name: string;
              workspaceDirectory?: string | null;
              directory?: string | null;
              projectRootPath?: string | null;
            };
            const name = record.projectCustomName ?? record.title ?? record.name;
            all.push({
              id: record.id,
              name: name && name.length > 0 ? name : record.id,
              serverId: item.serverId,
              hostLabel: item.label,
              directory:
                record.workspaceDirectory ?? record.directory ?? record.projectRootPath ?? null,
            });
          }
        } catch {
          // Unreachable host — skipped, its workspaces simply cannot be targeted.
        }
      }
      if (!cancelled) setWorkspaces(all);
    };

    const loadAgents = async () => {
      const collect = async (
        serverId: string,
        hostLabel: string,
        list: () => Promise<{ entries: unknown[] }>,
      ): Promise<AgentOption[]> => {
        const result = await list().catch(() => null);
        return (result?.entries ?? [])
          .map((entry) => {
            const record = entry as {
              id?: string;
              title?: string | null;
              status?: string;
              workspaceId?: string | null;
            };
            return {
              id: typeof record.id === "string" ? record.id : "",
              title: typeof record.title === "string" ? record.title : null,
              status: typeof record.status === "string" ? record.status : "unknown",
              workspaceId: typeof record.workspaceId === "string" ? record.workspaceId : null,
              serverId,
              hostLabel,
            };
          })
          .filter((agent) => agent.id !== "");
      };
      if (hosts.length === 0) {
        const entries = await collect(localServerId, "", () =>
          paseo.agents.list({ scope: "active", filter: { includeArchived: false } }),
        );
        if (!cancelled) setAgents(entries);
        return;
      }
      const all: AgentOption[] = [];
      for (const item of hosts) {
        try {
          const api = apiFor(item.serverId);
          const entries = await collect(item.serverId, item.label, () =>
            api.agents.list({ scope: "active", filter: { includeArchived: false } }),
          );
          all.push(...entries);
        } catch {
          // Unreachable host — skipped.
        }
      }
      if (!cancelled) setAgents(all);
    };

    const loadProviders = async () => {
      // Models are resolved here — before the run modal can open — so the
      // provider picker always offers full `provider/model` references.
      // Disabled providers are hidden entirely, not dimmed.
      setModelsLoading(true);
      try {
        const collect = async (
          serverId: string,
          hostLabel: string,
          api: {
            providers: {
              snapshot: () => Promise<{ entries: unknown[] } | null>;
              listModels: (provider: string) => Promise<{ models?: unknown[] } | null>;
            };
          },
        ): Promise<ProviderWithModels[]> => {
          const snapshot = await api.providers.snapshot().catch(() => null);
          const seen = new Map<string, ProviderWithModels>();
          const modelFetches: Promise<void>[] = [];
          for (const entry of snapshot?.entries ?? []) {
            const record = entry as {
              provider?: unknown;
              enabled?: unknown;
              models?: unknown;
            };
            const id = typeof record.provider === "string" ? record.provider : "";
            if (id.length === 0 || record.enabled === false) continue;
            if (seen.has(id)) continue;
            const provider: ProviderWithModels = { id, serverId, hostLabel, models: [] };
            seen.set(id, provider);
            const inline = normalizeProviderModels(record.models, id);
            if (inline) {
              provider.models = inline;
            } else {
              modelFetches.push(
                api.providers
                  .listModels(id)
                  .then((result) => {
                    provider.models = normalizeProviderModels(result?.models, id) ?? [];
                  })
                  .catch(() => {
                    provider.models = [];
                  }),
              );
            }
          }
          await Promise.all(modelFetches);
          return [...seen.values()].filter((provider) => provider.models.length > 0);
        };
        if (hosts.length === 0) {
          const entries = await collect(localServerId, "", paseo);
          if (!cancelled) setProviders(entries);
          return;
        }
        const all: ProviderWithModels[] = [];
        for (const item of hosts) {
          try {
            const api = apiFor(item.serverId);
            const entries = await collect(item.serverId, item.label, api);
            all.push(...entries);
          } catch {
            // Unreachable host — skipped.
          }
        }
        if (!cancelled) setProviders(all);
      } finally {
        if (!cancelled) setModelsLoading(false);
      }
    };

    void loadWorkspaces();
    void loadAgents();
    void loadProviders();
    return () => {
      cancelled = true;
    };
  }, [paseo, hostsKey, localServerId, reloadKey]);

  const sorted = useMemo(
    () =>
      sortCommands(
        (commands ?? [])
          .filter((command) => commandMatchesCategory(command, categoryFilter))
          .filter((command) => commandMatchesQuery(command, searchQuery)),
        sortMode,
      ),
    [commands, categoryFilter, searchQuery, sortMode],
  );
  /** "Most used" summary (0.11.0): hidden while a filter would make it lie. */
  const mostUsed = useMemo(
    () =>
      searchQuery.trim().length > 0 || categoryFilter !== null
        ? []
        : mostUsedCommands(commands ?? [], 3),
    [commands, searchQuery, categoryFilter],
  );

  const { foreground, foregroundMuted } = theme.colors;
  const typography = useHostTypography(theme);
  const uiFont = interfaceFontFamily(typography);
  const monoFont = monoFontFamily(typography);
  const font = (base: number) => scaledFont(base, typography);
  const fontFamilyStyle = uiFont ? { fontFamily: uiFont } : null;
  const monoFontStyle = monoFont ? { fontFamily: monoFont } : null;

  const handleSave = async (form: CommandFormResult) => {
    const now = new Date().toISOString();
    const base = editing;
    const id = base?.id ?? `cmd_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    try {
      const result = await saveRpc({
        command: {
          id,
          name: form.name,
          type: form.type,
          template: form.template,
          steps: form.steps,
          provider: form.provider ?? undefined,
          terminalName: form.terminalName ?? undefined,
          scope: form.scope,
          category: form.category ?? undefined,
          variables: form.variables,
          providerOptions: form.providerOptions ?? undefined,
          favorite: base?.favorite ?? false,
          createdAt: base?.createdAt ?? now,
          updatedAt: now,
          useCount: base?.useCount ?? 0,
        },
      });
      if (result.saved) {
        // A brand-new category label is registered together with the command
        // so it appears in the filter row immediately.
        if (form.category && !categories.some((entry) => entry.sortKey === form.category!.toLowerCase())) {
          await saveCategoriesRpc({
            category: { name: form.category, sortKey: form.category.toLowerCase() },
          }).catch(() => null);
        }
        toast.show("Command saved", { variant: "success" });
        setEditing(null);
        setCreating(false);
        refresh();
      } else if (result.error) {
        toast.error(result.error);
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  /**
   * Creates a daemon schedule from the run dialog state. Values and provider
   * are frozen into the schedule prompt; scheduling always targets the local
   * daemon (the native scheduler runs on its own host). Returns null on
   * success or a message shown inside the dialog.
   */
  const handleCreateSchedule = async (input: {
    command: CommandDefinition;
    values: Record<string, string>;
    provider: string;
    workspaceId: string | undefined;
    newWorktree: boolean;
    name: string;
    cron: string;
    maxRuns: number | null;
    runOnCreate: boolean;
  }): Promise<string | null> => {
    if (!isFullModelRef(input.provider)) {
      return "No provider/model is loaded yet — wait for the model list, then try again.";
    }
    try {
      const result = await createScheduleRpc({
        commandId: input.command.id,
        name: input.name,
        values: input.values,
        workspaceId: input.workspaceId,
        provider: input.provider,
        newWorktree: input.newWorktree,
        archiveOnFinish: true,
        cron: input.cron,
        maxRuns: input.maxRuns,
        runOnCreate: input.runOnCreate,
      });
      if (result.ok) {
        toast.show("Schedule created — see the Schedules tab", { variant: "success" });
        refresh();
        return null;
      }
      return result.error ?? "The daemon rejected the schedule.";
    } catch (error) {
      return error instanceof Error ? error.message : String(error);
    }
  };

  /** Stable identity: the share dialog loads the export once on mount. */
  const handleShareExport = useCallback(
    (ids: string[] | undefined) => exportRpc(ids ? { ids } : {}),
    [exportRpc],
  );

  const handleDelete = async (command: CommandDefinition) => {
    try {
      await deleteRpc({ id: command.id });
      toast.show("Command deleted");
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  const handleFavorite = async (command: CommandDefinition) => {
    try {
      await favoriteRpc({ id: command.id, favorite: !command.favorite });
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error));
    }
  };

  /**
   * Fan-out run. Local targets go through the daemon-side `run-batch` RPC;
   * targets on other hosts are dispatched from the client via their host API
   * (the daemon cannot reach other daemons) and reported back through
   * `history-append`. Returns per-target outcomes in target order.
   */
  const handleRunBatch = async (input: {
    command: CommandDefinition;
    values: Record<string, string>;
    targets: BatchTarget[];
    /** Provider option picks from the run dialog (0.13.0). */
    providerOptions?: ProviderOptions;
  }): Promise<BatchItemResult[]> => {    const resolved = input.targets.map((target) => {
      const workspace =
        target.workspaceKey !== null
          ? (workspaces.find((candidate) => workspaceKey(candidate) === target.workspaceKey) ?? null)
          : null;
      const parsed = target.serverId
        ? { serverId: target.serverId, workspaceId: workspace?.id }
        : target.workspaceKey
          ? splitWorkspaceKey(target.workspaceKey)
          : { serverId: localServerId, workspaceId: undefined as string | undefined };
      return { target, workspace, serverId: parsed.serverId, workspaceId: parsed.workspaceId };
    });

    const outcomes: BatchItemResult[] = resolved.map(({ workspace, target }) => ({
      key: "",
      workspaceName:
        workspace?.name ??
        (target.agentId
          ? (agents.find((agent) => agent.id === target.agentId)?.title ??
            `agent ${target.agentId.slice(0, 10)}`)
          : "Best-guess workspace"),
      hostLabel: workspace?.hostLabel ?? "",
      ok: false,
      kind:
        input.command.type === "shell"
          ? "terminal"
          : input.command.type === "workflow"
            ? "workflow"
            : "new-agent",
      error: null,
    }));
    resolved.forEach(({ target }, index) => {
      outcomes[index]!.key = target.workspaceKey ?? `target:${index}`;
    });

    const isLocalServer = (serverId: string) => serverId === "" || serverId === localServerId;
    const localIndices: number[] = [];
    const remoteIndices: number[] = [];
    resolved.forEach(({ serverId }, index) => {
      (isLocalServer(serverId) ? localIndices : remoteIndices).push(index);
    });
    const batchId = `b_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

    // 1. Local targets — a single daemon-side batch call.
    if (localIndices.length > 0) {
      try {
        const { results } = await runBatchRpc({
          commandId: input.command.id,
          values: input.values,
          batchId,
          providerOptions: input.providerOptions,
          targets: localIndices.map((index) => ({
            workspaceId: resolved[index]!.workspaceId,
            agentId: resolved[index]!.target.agentId,
            provider: resolved[index]!.target.provider,
            newWorktree: resolved[index]!.target.newWorktree,
            activeTurnBehavior: resolved[index]!.target.activeTurnBehavior,
            background: resolved[index]!.target.background,
          })),
        });
        results.forEach((result, position) => {
          const index = localIndices[position];
          if (index === undefined) return;
          outcomes[index] = { ...outcomes[index]!, ok: result.ok, kind: result.kind, error: result.error };
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        for (const index of localIndices) {
          outcomes[index] = { ...outcomes[index]!, ok: false, error: message };
        }
      }
    }

    // 2. Remote targets — client-side dispatch per host, history reported back.
    // A workflow cannot cross hosts: its steps live in this daemon's library
    // and the remote daemon's session-open hooks know nothing about them.
    if (input.command.type === "workflow") {
      for (const index of remoteIndices) {
        outcomes[index] = {
          ...outcomes[index]!,
          ok: false,
          error: "Workflows run on the daemon that owns the command library; pick a local workspace.",
        };
      }
      remoteIndices.length = 0;
    }
    for (const index of remoteIndices) {
      const { target, workspace, serverId, workspaceId } = resolved[index]!;
      try {
        const api = getPaseoClient(serverId);
        const dispatched = await dispatchRemoteTarget(
          api,
          input.command,
          input.values,
          {
            workspaceId,
            agentId: target.agentId,
            provider: target.provider,
            newWorktree: target.newWorktree,
            activeTurnBehavior: target.activeTurnBehavior,
          },
          workspace
            ? { id: workspace.id, name: workspace.name, directory: workspace.directory }
            : null,
        );
        try {
          await appendHistoryRpc({
            entry: {
              commandId: input.command.id,
              commandName: input.command.name,
              rendered: dispatched.rendered.length > 0 ? dispatched.rendered : "(no output)",
              targetWorkspaceId: dispatched.workspaceId,
              targetAgentId: dispatched.agentId,
              kind: dispatched.kind,
              ok: dispatched.ok,
              error: dispatched.error,
              provider: target.provider ?? input.command.provider ?? null,
              values: { ...input.values },
              batchId,
            },
          });
        } catch {
          // History is best-effort for remote targets; the run itself succeeded.
        }
        outcomes[index] = {
          ...outcomes[index]!,
          ok: dispatched.ok,
          kind: dispatched.kind,
          error: dispatched.error,
        };
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        outcomes[index] = { ...outcomes[index]!, ok: false, error: message };
      }
    }

    const succeeded = outcomes.filter((outcome) => outcome.ok).length;
    if (succeeded === outcomes.length && outcomes.length > 0) {
      if (input.command.type === "workflow") {
        toast.show(
          outcomes.length === 1 ? "Workflow finished" : `Workflow finished on ${outcomes.length} targets`,
          { variant: "success" },
        );
      } else if (input.command.type === "shell") {
        toast.show(
          outcomes.length === 1 ? "Command written to a new terminal" : `Written to terminals on ${outcomes.length} targets`,
          { variant: "success" },
        );
      } else if (outcomes.every((outcome) => outcome.kind === "existing-agent")) {
        toast.show("Prompt sent to the agent", { variant: "success" });
      } else if (outcomes.length === 1) {
        toast.show("Agent created", { variant: "success" });
      } else {
        toast.show(`Agents created on ${outcomes.length} targets`, { variant: "success" });
      }
    } else if (succeeded > 0) {
      toast.show(`Ran on ${succeeded} of ${outcomes.length} targets — see errors in the dialog`);
    }
    refresh();
    return outcomes;
  };

  if (creating || editing) {
    return (
      <ScrollView contentContainerStyle={styles.formContainer}>
        <Text style={[styles.heading, { color: foreground }]}>{editing ? "Edit command" : "New command"}</Text>
        <CommandForm
          initial={editing}
          commands={commands ?? []}
          providers={providers}
          modelsLoading={modelsLoading}
          multiHost={hosts.length > 1}
          categories={categories}
          theme={theme}
          onCancel={() => {
            setEditing(null);
            setCreating(false);
          }}
          onSubmit={(form) => void handleSave(form)}
        />
      </ScrollView>
    );
  }

  const categoryChips: { key: string; label: string }[] = [
    { key: "", label: "All" },
    ...categories.map((entry) => ({ key: entry.sortKey, label: entry.name })),
  ];
  const hasCategoryOnAny = (commands ?? []).some(
    (command) => typeof command.category === "string" && command.category.trim().length > 0,
  );

  return (
    <View style={styles.container}>
      <View style={styles.tabRow}>
        {(["library", "history", "schedules", "dashboard"] as Tab[]).map((option) => (
          <Pressable
            key={option}
            style={[styles.tab, tab === option && styles.tabActive]}
            onPress={() => selectTab(option)}
          >
            <Text
              style={[
                styles.tabText,
                { color: foreground, fontSize: font(13) },
                tab === option && styles.tabTextActive,
              ]}
            >
              {option === "library"
                ? "Commands"
                : option === "history"
                  ? "History"
                  : option === "schedules"
                    ? "Schedules"
                    : "Dashboard"}
            </Text>
          </Pressable>
        ))}
        <View style={styles.spacer} />
        <Pressable
          style={styles.smallButton}
          onPress={() => {
            if (tab === "history") {
              void clearHistoryRpc({}).then(() => {
                toast.show("History cleared");
                refresh();
              });
            } else {
              selectTab("history");
            }
          }}
        >
          <Text style={[styles.smallButtonText, { color: foreground, fontSize: font(12) }]}>
            {tab === "history" ? "Clear" : "History"}
          </Text>
        </Pressable>
        {tab === "library" ? (
          <Pressable style={[styles.smallButton, styles.primarySmallButton]} onPress={() => setCreating(true)}>
            <Text style={[styles.smallButtonText, styles.primarySmallButtonText, { fontSize: font(12) }]}>+ New</Text>
          </Pressable>
        ) : null}
      </View>

      {tab === "schedules" ? (
        <SchedulesTab
          theme={theme}
          reloadKey={reloadKey}
          onChanged={refresh}
          focusScheduleId={highlightScheduleId}
          onShowCommand={(commandId) => applyParams(screenParams("library", { commandId }))}
        />
      ) : tab === "dashboard" ? (
        <DashboardTab theme={theme} reloadKey={reloadKey} events={events} live={live} />
      ) : tab === "library" ? (
        <ScrollView contentContainerStyle={styles.list}>
          <View style={styles.toolbar}>
            <View style={styles.categoryRow}>
              {hasCategoryOnAny || categoryFilter !== null
                ? categoryChips.map((chip) => (
                    <Pressable
                      key={chip.key || "all"}
                      style={[
                        styles.chip,
                        { borderColor: theme.colors.border },
                        (categoryFilter ?? "") === chip.key && styles.chipActive,
                      ]}
                      onPress={() => setCategoryFilter(chip.key === "" ? null : chip.key)}
                    >
                      <Text
                        style={[
                          styles.chipText,
                          { color: foreground, fontSize: font(12) },
                          (categoryFilter ?? "") === chip.key && styles.chipTextActive,
                        ]}
                      >
                        {chip.label}
                      </Text>
                    </Pressable>
                  ))
                : null}
            </View>
            {searchVisible ? (
              <TextInput
                autoFocus
                value={searchQuery}
                onChangeText={setSearchQuery}
                placeholder="Search commands…"
                placeholderTextColor={foregroundMuted}
                style={[styles.searchInput, { color: foreground, borderColor: theme.colors.border }]}
              />
            ) : null}
            <View style={styles.toolbarRow}>
              <Pressable
                style={[styles.smallButton, sortMode === "default" && styles.smallButtonActive]}
                onPress={() => setSortMode("default")}
              >
                <Text style={[styles.smallButtonText, { color: foreground, fontSize: font(12) }]}>A–Z</Text>
              </Pressable>
              <Pressable
                style={[styles.smallButton, sortMode === "used" && styles.smallButtonActive]}
                onPress={() => setSortMode("used")}
              >
                <Text style={[styles.smallButtonText, { color: foreground, fontSize: font(12) }]}>Most used</Text>
              </Pressable>
              <Pressable
                style={[styles.smallButton, searchVisible && { backgroundColor: "rgba(90,140,255,0.25)" }]}
                onPress={() => {
                  setSearchVisible((visible) => !visible);
                  if (searchVisible) setSearchQuery("");
                }}
              >
                <Text style={[styles.smallButtonText, { color: foreground, fontSize: font(12) }]}>Search</Text>
              </Pressable>
              <Pressable style={styles.smallButton} onPress={() => setSharing(true)}>
                <Text style={[styles.smallButtonText, { color: foreground, fontSize: font(12) }]}>Share</Text>
              </Pressable>
            </View>
          </View>
          {mostUsed.length > 0 ? (
            <View style={[styles.mostUsed, { borderColor: theme.colors.border }]}>
              <Text style={[styles.mostUsedTitle, { color: foregroundMuted, fontSize: font(11) }]}>
                Most used
              </Text>
              <Text style={[styles.mostUsedBody, { color: foreground, fontSize: font(12) }]}>
                {mostUsed.map((command) => `${command.name} (${command.useCount})`).join(" · ")}
              </Text>
            </View>
          ) : null}
          {commands === null && commandsError === null ? (
            <Text style={[styles.muted, { color: foregroundMuted, fontSize: font(13) }]}>Loading…</Text>
          ) : null}
          {commandsError ? (
            <Text style={[styles.errorText, { fontSize: font(12) }]}>Failed to load commands: {commandsError}</Text>
          ) : null}
          {commands !== null && sorted.length === 0 ? (
            <Text style={[styles.muted, { color: foregroundMuted, fontSize: font(13) }]}>
              {(commands ?? []).length === 0
                ? "No commands yet. Create one with “+ New” — for example a review prompt or a build shell line."
                : "No commands match the current search or category filter."}
            </Text>
          ) : null}
          {sorted.map((command) => (
            <View
              key={command.id}
              style={[
                styles.card,
                { borderColor: theme.colors.border },
                command.id === focusedCommandId ? { borderColor: theme.colors.accent } : null,
              ]}
            >
              <View style={styles.cardHeader}>
                <Pressable style={styles.star} onPress={() => void handleFavorite(command)}>
                  <Text style={[styles.starText, { color: foreground, fontSize: font(16) }]}>
                    {command.favorite ? "★" : "☆"}
                  </Text>
                </Pressable>
                <Text style={[styles.cardTitle, { color: foreground }, fontFamilyStyle, { fontSize: font(14) }]} numberOfLines={1}>
                  {command.name}
                </Text>
                {typeof command.category === "string" && command.category.trim().length > 0 ? (
                  <Text style={[styles.categoryBadge, { color: foregroundMuted }, { fontSize: font(10) }]}>
                    {command.category}
                  </Text>
                ) : null}
                <Text style={[styles.badge, { color: foreground, fontSize: font(10) }]}>
                  {command.type === "shell"
                    ? "shell"
                    : command.type === "workflow"
                      ? `workflow · ${command.steps.length} ${command.steps.length === 1 ? "step" : "steps"}`
                      : command.provider ?? "prompt"}
                </Text>
              </View>
              <Text
                style={[
                  styles.cardTemplate,
                  { color: foregroundMuted },
                  monoFontStyle,
                  { fontSize: font(12) },
                ]}
                numberOfLines={2}
              >
                {command.type === "workflow"
                  ? command.steps
                      .map((step) =>
                        (commands ?? []).find((candidate) => candidate.id === step.commandId)?.name ??
                        "missing command",
                      )
                      .join(" → ") || "No steps"
                  : command.template}
              </Text>
              <View style={styles.cardActions}>
                <Pressable
                  style={[styles.actionButton, styles.runButton]}
                  onPress={() => {
                    setRunning(command);
                  }}
                >
                  <Text style={[styles.actionText, styles.runText, { color: foreground, fontSize: font(12) }]}>Run</Text>
                </Pressable>
                <Pressable style={styles.actionButton} onPress={() => setEditing(command)}>
                  <Text style={[styles.actionText, { color: foreground, fontSize: font(12) }]}>Edit</Text>
                </Pressable>
                {command.type === "workflow" ? null : (
                  <Pressable
                    style={styles.actionButton}
                    onPress={() => {
                      setScheduleError(null);
                      setScheduling(command);
                    }}
                  >
                    <Text style={[styles.actionText, { color: foreground, fontSize: font(12) }]}>Schedule</Text>
                  </Pressable>
                )}
                <Pressable style={styles.actionButton} onPress={() => void handleDelete(command)}>
                  <Text style={[styles.actionText, styles.deleteText, { fontSize: font(12) }]}>Delete</Text>
                </Pressable>
                <Text style={[styles.useCount, { color: foregroundMuted, fontSize: font(11) }]}>{command.useCount} runs</Text>
              </View>
            </View>
          ))}
        </ScrollView>
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {history === null ? (
            <Text style={[styles.muted, { color: foregroundMuted }]}>Loading…</Text>
          ) : null}
          {history !== null && history.length === 0 ? (
            <Text style={[styles.muted, { color: foregroundMuted }]}>Nothing has run yet.</Text>
          ) : null}
          {(history ?? []).map((entry: HistoryEntry) => {
            const repeatable = (commands ?? []).some((command) => command.id === entry.commandId);
            const agent = entry.targetAgentId
              ? (agents.find((candidate) => candidate.id === entry.targetAgentId) ?? null)
              : null;
            const agentLabel = agent ? (agent.title ?? agent.id.slice(0, 10)) : entry.targetAgentId?.slice(0, 10);
            // A target the loaded lists know is one the navigation API can open.
            const targetAgent = entry.targetAgentId
              ? (agents.find((candidate) => candidate.id === entry.targetAgentId) ?? null)
              : null;
            const targetWorkspace = entry.targetWorkspaceId
              ? (workspaces.find((candidate) => candidate.id === entry.targetWorkspaceId) ?? null)
              : null;
            const canOpenTarget = Boolean(navigation && (targetAgent ?? targetWorkspace));
            return (
              <View key={entry.id} style={[styles.card, { borderColor: theme.colors.border }]}>
                <View style={styles.cardHeader}>
                  <Text style={[styles.cardTitle, { color: foreground }, fontFamilyStyle, { fontSize: font(14) }]} numberOfLines={1}>
                    {entry.commandName}
                  </Text>
                  <Text style={[styles.badge, { color: foreground, fontSize: font(10) }, !entry.ok && styles.badgeError]}>
                    {entry.ok ? entry.kind : "failed"}
                  </Text>
                </View>
                <Text style={[styles.cardTemplate, { color: foregroundMuted }, monoFontStyle, { fontSize: font(12) }]} numberOfLines={3}>
                  {entry.rendered}
                </Text>
                <Text style={[styles.timestamp, { color: foregroundMuted, fontSize: font(11) }]}>
                  {new Date(entry.at).toLocaleString()}
                </Text>
                {entry.provider || agentLabel ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    {/* 0.15.6: Paseo's own provider icon, so a long history is
                        scannable by agent family instead of by an id string. */}
                    {entry.provider ? (
                      <ProviderIcon
                        provider={entry.provider.split("/")[0] ?? entry.provider}
                        size={12}
                        color={foregroundMuted}
                      />
                    ) : null}
                    <Text style={[styles.timestamp, { color: foregroundMuted, fontSize: font(11) }]} numberOfLines={1}>
                      {[entry.provider ?? null, agentLabel ? `agent ${agentLabel}` : null]
                        .filter((part): part is string => typeof part === "string" && part.length > 0)
                        .join(" · ")}
                      {(entry.queued ?? 0) > 0 ? ` · ${entry.queued} queued` : ""}
                    </Text>
                  </View>
                ) : null}
                {entry.error ? <Text style={styles.errorText}>{entry.error}</Text> : null}
                <View style={styles.cardActions}>
                  <Pressable
                    style={[styles.actionButton, !repeatable && { opacity: 0.5 }]}
                    disabled={!repeatable}
                    onPress={() => handleRepeat(entry)}
                  >
                    <Text style={[styles.actionText, { color: foreground, fontSize: font(12) }]}>
                      {repeatable ? "Repeat the task" : "Command deleted"}
                    </Text>
                  </Pressable>
                  {repeatable ? (
                    // Deep link (0.6.0): jump to the source command in the
                    // library — the same params the host links use.
                    <Pressable
                      style={styles.actionButton}
                      onPress={() => applyParams(screenParams("library", { commandId: entry.commandId }))}
                    >
                      <Text style={[styles.actionText, { color: foreground, fontSize: font(12) }]}>Show command</Text>
                    </Pressable>
                  ) : null}
                  {canOpenTarget ? (
                    // 0.14.4: open the agent (else the workspace) this run targeted,
                    // selecting its host — the answer to "where did this go?".
                    // 0.15.6: an agent opens BESIDE the Command Center, so the run
                    // list stays visible while the result is inspected.
                    <HistoryTargetButton
                      entry={entry}
                      label={targetAgent ? "Show agent beside" : "Show workspace"}
                      color={foreground}
                      fontSize={font(12)}
                      onFallback={() => openHistoryTarget(entry)}
                    />
                  ) : null}
                </View>
              </View>
            );
          })}
        </ScrollView>
      )}

      <Modal
        open={running !== null}
        onOpenChange={(open) => !open && closeRunDialog()}
        title={`Run “${running?.name ?? ""}”`}
      >
        <Modal.Content>
          {running ? (
            <RunDialog
              command={running}
              library={commands ?? []}
              workspaces={workspaces}
              agents={agents}
              providers={providers}
              modelsLoading={modelsLoading}
              multiHost={hosts.length > 1}
              theme={theme}
              initialValues={repeatPreset?.values}
              initialProvider={repeatPreset?.provider}
              initialWorkspaceKey={repeatPreset?.workspaceKey}
              initialAgentId={repeatPreset?.agentId}
              onCancel={closeRunDialog}
              onRun={(input) =>
                handleRunBatch({
                  command: running,
                  values: input.values,
                  targets: input.targets,
                  providerOptions: input.providerOptions,
                })
              }
              // Workflows are not schedulable (the schedule bridge cannot model
              // per-step conditions); the card hides the button for the same reason.
              onSchedule={
                running.type === "workflow"
                  ? undefined
                  : (input) => handleCreateSchedule({ command: running, ...input })
              }
            />
          ) : null}
        </Modal.Content>
      </Modal>

      <Modal
        open={sharing}
        onOpenChange={(open) => !open && setSharing(false)}
        title="Share the library"
      >
        <Modal.Content>
          <ShareDialog
            theme={theme}
            commands={commands ?? []}
            onExport={handleShareExport}
            onImport={async (json, mode) => {
              const outcome = await importRpc({ json, mode });
              if (outcome.ok) refresh();
              return outcome;
            }}
            onImportUrl={async (url, mode) => {
              const outcome = await importUrlRpc({ url, mode });
              if (outcome.ok) refresh();
              return outcome;
            }}
            onImported={refresh}
            onClose={() => setSharing(false)}
          />
        </Modal.Content>
      </Modal>

      <Modal
        open={scheduling !== null}
        onOpenChange={(open) => {
          if (!open) {
            setScheduling(null);
            setScheduleError(null);
          }
        }}
        title={`Schedule “${scheduling?.name ?? ""}”`}
      >
        <Modal.Content>
          {scheduling ? (
            <ScheduleDialog
              command={scheduling}
              theme={theme}
              renderedPrompt={renderPreview(
                scheduling.template,
                defaultValuesForCommand(scheduling),
                workspaces[0]?.id,
                workspaces.map((option) => ({ id: option.id, name: option.name })),
              )}
              provider={resolveModelRef(providers, scheduling.provider)}
              workspaceName={workspaces[0]?.name ?? null}
              newWorktree={false}
              busy={schedulingBusy}
              error={scheduleError}
              onCancel={() => {
                setScheduling(null);
                setScheduleError(null);
              }}
              onCreate={(input) => {
                const command = scheduling;
                if (!command) return;
                setSchedulingBusy(true);
                setScheduleError(null);
                void handleCreateSchedule({
                  command,
                  values: defaultValuesForCommand(command),
                  provider: resolveModelRef(providers, command.provider),
                  workspaceId: workspaces[0]?.id,
                  newWorktree: false,
                  name: input.name,
                  cron: input.cron,
                  maxRuns: input.maxRuns,
                  runOnCreate: input.runOnCreate,
                })
                  .then((errorMessage) => {
                    if (errorMessage === null) {
                      setScheduling(null);
                      setScheduleError(null);
                    } else {
                      setScheduleError(errorMessage);
                    }
                  })
                  .finally(() => setSchedulingBusy(false));
              }}
            />
          ) : null}
        </Modal.Content>
      </Modal>
    </View>
  );
}

interface HistoryTargetButtonProps {
  entry: HistoryEntry;
  label: string;
  color: string;
  fontSize: number;
  /** `navigation.openAgent` / `openWorkspace`: the path when the layout cannot place a tab. */
  onFallback: () => void;
}

/**
 * "Show agent beside" (0.15.6, Paseo 0.19.0 workspace layout).
 *
 * A component rather than a callback because `useWorkspaceLayout` is a hook and the
 * workspace is per history entry. The agent chat is placed beside the Command Center
 * tab, which is what makes the run list usable for review: without it, following a
 * run replaces the list you were reading it from. `openWorkspace` stays the fallback
 * for an entry without an agent, for a workspace the client no longer knows (the
 * layout handle throws), and for a host that predates the API.
 */
function HistoryTargetButton({
  entry,
  label,
  color,
  fontSize,
  onFallback,
}: HistoryTargetButtonProps) {
  const layout = useWorkspaceLayout(entry.targetWorkspaceId ?? "");
  return (
    <Pressable
      style={styles.actionButton}
      onPress={() => {
        if (entry.targetAgentId && entry.targetWorkspaceId) {
          try {
            layout.open(
              { panelId: "paseo/agent", params: { agentId: entry.targetAgentId } },
              { placement: { type: "beside" } },
            );
            return;
          } catch {
            // Fall through to navigation: an unknown workspace must still open.
          }
        }
        onFallback();
      }}
    >
      <Text style={[styles.actionText, { color, fontSize }]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  heading: { fontSize: 18, fontWeight: "700", marginBottom: 10 },
  formContainer: { padding: 4 },
  toolbar: { gap: 8, marginBottom: 2 },
  toolbarRow: { flexDirection: "row", gap: 8, alignItems: "center" },
  categoryRow: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(128,128,128,0.4)",
  },
  chipActive: { backgroundColor: "rgba(90,140,255,0.25)", borderColor: "rgba(90,140,255,0.8)" },
  chipText: { fontSize: 12 },
  chipTextActive: { fontWeight: "700" },
  searchInput: {
    borderWidth: 1,
    borderColor: "rgba(128,128,128,0.4)",
    borderRadius: 8,
    paddingHorizontal: 10,
    paddingVertical: 6,
    fontSize: 13,
  },
  categoryBadge: {
    fontSize: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(90,140,255,0.15)",
    overflow: "hidden",
    opacity: 0.9,
  },
  tabRow: { flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 10 },
  tab: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8 },
  tabActive: { backgroundColor: "rgba(90,140,255,0.2)" },
  tabText: { fontSize: 13 },
  tabTextActive: { fontWeight: "700" },
  spacer: { flex: 1 },
  smallButton: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    backgroundColor: "rgba(128,128,128,0.2)",
  },
  primarySmallButton: { backgroundColor: "rgba(90,140,255,0.9)" },
  smallButtonActive: { backgroundColor: "rgba(90,140,255,0.25)" },
  mostUsed: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 8,
    gap: 2,
    backgroundColor: "rgba(128,128,128,0.08)",
  },
  mostUsedTitle: { fontSize: 11, opacity: 0.7, textTransform: "uppercase", letterSpacing: 0.4 },
  mostUsedBody: { fontSize: 12 },
  primarySmallButtonText: { color: "white", fontWeight: "600" },
  smallButtonText: { fontSize: 12 },
  list: { gap: 10, paddingBottom: 24 },
  card: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "rgba(128,128,128,0.3)",
    padding: 12,
    gap: 6,
  },
  cardHeader: { flexDirection: "row", alignItems: "center", gap: 8 },
  star: { padding: 2 },
  starText: { fontSize: 16 },
  cardTitle: { fontSize: 14, fontWeight: "600", flexShrink: 1 },
  badge: {
    fontSize: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 999,
    backgroundColor: "rgba(128,128,128,0.2)",
    overflow: "hidden",
  },
  badgeError: { backgroundColor: "rgba(220,80,80,0.25)" },
  cardTemplate: { fontSize: 12, opacity: 0.75, fontFamily: "monospace" },
  cardActions: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 2 },
  actionButton: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 8,
    backgroundColor: "rgba(128,128,128,0.18)",
  },
  runButton: { backgroundColor: "rgba(90,140,255,0.25)" },
  actionText: { fontSize: 12 },
  runText: { fontWeight: "700" },
  deleteText: { color: "rgb(220,80,80)" },
  useCount: { fontSize: 11, opacity: 0.5, marginLeft: "auto" },
  timestamp: { fontSize: 11, opacity: 0.5 },
  muted: { opacity: 0.6, fontSize: 13 },
  errorText: { color: "rgb(220,80,80)", fontSize: 12 },
});
