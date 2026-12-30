import { useCallback, useEffect, useState } from "react";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import {
  SettingsAction,
  SettingsCard,
  SettingsInput,
  SettingsSection,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import {
  agentIntegrationStatus,
  checkPlanDirectory,
  configureAgentMcp,
  configureAgentSkill,
  previewIndexFilters,
  reindexVault,
  removeAgentIntegration,
  testEnrichment,
  vaultStatus,
  verifyVault,
  type AgentIntegrationStatus,
  type AgentMcpId,
  type IndexFilterPreview,
  type PlanDirectoryState,
  type VerifyVaultResult,
} from "../shared/contracts";
import { obsidianBridgeSettings } from "../shared/settings";
import { interfaceFontFamily, scaledFont, useHostTypography } from "./use-host-typography";

/**
 * Status line of one MCP row, phrased the same way the memory-flash screen
 * phrases its per-agent registration rows.
 */
function configRowStatus(row: AgentIntegrationStatus["configs"][number]): string {
  if (row.error) return `error — ${row.error}`;
  if (!row.detected) return "not detected on this host — install the agent first";
  if (row.installed) return row.upToDate ? "registered · current" : "registered · outdated — press Update";
  return "config detected · not registered";
}

/**
 * Plugin settings screen (Paseo Settings → Plugins → Obsidian Bridge).
 *
 * Every setting of this plugin lives here — there is no side-channel HTTP
 * server. The vault path is the one value the plugin cannot infer, so the
 * screen validates it ("Check path") before indexing is started by saving it.
 */
export function ObsidianBridgeSettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(obsidianBridgeSettings);
  const typography = useHostTypography(theme);
  const font = (base: number) => scaledFont(base, typography);
  const uiFont = interfaceFontFamily(typography);
  const uiFontStyle = uiFont ? { fontFamily: uiFont } : null;
  const fg = theme.colors.foreground;
  const fgMuted = theme.colors.foregroundMuted;
  const accent = theme.colors.accent;
  const success = theme.colors.statusSuccess;
  const danger = theme.colors.statusDanger;

  const verifyRpc = useRpc(verifyVault);
  const statusRpc = useRpc(vaultStatus);
  const reindexRpc = useRpc(reindexVault);
  const testRpc = useRpc(testEnrichment);
  const integrationRpc = useRpc(agentIntegrationStatus);
  const removeIntegrationRpc = useRpc(removeAgentIntegration);
  const configureMcpRpc = useRpc(configureAgentMcp);
  const configureSkillRpc = useRpc(configureAgentSkill);
  const planRpc = useRpc(checkPlanDirectory);

  const [integration, setIntegration] = useState<AgentIntegrationStatus | null>(null);
  const [checkingIntegration, setCheckingIntegration] = useState(false);
  const [confirmingRemoval, setConfirmingRemoval] = useState(false);
  const [removingIntegration, setRemovingIntegration] = useState(false);
  const [removalMessage, setRemovalMessage] = useState<string | null>(null);

  const refreshIntegration = useCallback(async () => {
    setCheckingIntegration(true);
    try {
      setIntegration(await integrationRpc({}));
    } catch {
      setIntegration(null);
    } finally {
      setCheckingIntegration(false);
    }
  }, [integrationRpc]);

  useEffect(() => {
    void refreshIntegration();
  }, [refreshIntegration]);

  /**
   * Per-row registration actions (0.29.25).
   *
   * The screen no longer stores "should this agent have the server" as a
   * setting: pressing a row's button is the whole command. Each answer carries
   * the fresh integration state, so the row and its status line update without
   * a second request.
   */
  const [busyRow, setBusyRow] = useState<string | null>(null);
  const [mcpMessage, setMcpMessage] = useState<string | null>(null);
  const [skillMessage, setSkillMessage] = useState<string | null>(null);

  const configureMcp = async (agent: AgentMcpId, action: "register" | "remove") => {
    setBusyRow(`mcp:${agent}`);
    setMcpMessage(null);
    try {
      const result = await configureMcpRpc({ agent, action });
      setIntegration(result.status);
      const label = result.status.configs.find((row) => row.id === agent)?.label ?? agent;
      setMcpMessage(
        result.ok
          ? action === "register"
            ? `obsidian-bridge registered in ${label}'s MCP config.`
            : `obsidian-bridge removed from ${label}'s MCP config.`
          : (result.error ?? "The config file could not be changed."),
      );
    } catch (cause) {
      setMcpMessage(
        `The config file could not be changed: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    } finally {
      setBusyRow(null);
    }
  };

  const configureSkill = async (root: string, action: "install" | "remove") => {
    setBusyRow(`skill:${root}`);
    setSkillMessage(null);
    try {
      const result = await configureSkillRpc({ root, action });
      setIntegration(result.status);
      const changed = result.changed.length;
      setSkillMessage(
        result.ok
          ? action === "install"
            ? `Skill files written or refreshed: ${changed}${changed === 0 ? " (already current)" : ""}.`
            : `Removed ${changed} skill director${changed === 1 ? "y" : "ies"}.`
          : (result.error ?? "The skills directory could not be changed."),
      );
    } catch (cause) {
      setSkillMessage(
        `The skills directory could not be changed: ${
          cause instanceof Error ? cause.message : String(cause)
        }`,
      );
    } finally {
      setBusyRow(null);
    }
  };

  const [check, setCheck] = useState<VerifyVaultResult | null>(null);
  const [enrichmentCheck, setEnrichmentCheck] = useState<string | null>(null);
  const [testingEnrichment, setTestingEnrichment] = useState(false);
  const [checking, setChecking] = useState(false);
  const [indexMessage, setIndexMessage] = useState<string | null>(null);
  const [indexing, setIndexing] = useState(false);

  const currentPath = settings.status === "ready" ? settings.values.vaultPath : "";

  const runCheck = useCallback(
    async (path: string) => {
      if (path.trim().length === 0) {
        setCheck(null);
        return;
      }
      setChecking(true);
      try {
        setCheck(await verifyRpc({ path }));
      } catch (cause) {
        setCheck({
          ok: false,
          path,
          exists: false,
          isDirectory: false,
          isObsidianVault: false,
          markdownFiles: 0,
          capped: false,
          sample: [],
          error: cause instanceof Error ? cause.message : String(cause),
        });
      } finally {
        setChecking(false);
      }
    },
    [verifyRpc],
  );

  useEffect(() => {
    if (currentPath.trim().length > 0) void runCheck(currentPath);
  }, [currentPath, runCheck]);

  const [planState, setPlanState] = useState<PlanDirectoryState | null>(null);
  const [planBusy, setPlanBusy] = useState<"check" | "create" | null>(null);

  const runPlanAction = useCallback(
    async (create: boolean, path: string) => {
      setPlanBusy(create ? "create" : "check");
      try {
        setPlanState(await planRpc({ path, create }));
      } catch (cause) {
        setPlanState({
          folder: path,
          absolute: null,
          exists: false,
          isDirectory: false,
          created: false,
          error: cause instanceof Error ? cause.message : String(cause),
        });
      } finally {
        setPlanBusy(null);
      }
    },
    [planRpc],
  );

  const testObsidianApi = useCallback(async () => {
    setTestingEnrichment(true);
    setEnrichmentCheck(null);
    try {
      const probe = await testRpc({});
      setEnrichmentCheck(
        probe.ok
          ? `Connected${probe.version ? ` — Obsidian ${probe.version}` : ""}.`
          : (probe.error ?? "Obsidian did not answer."),
      );
    } catch (cause) {
      setEnrichmentCheck(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setTestingEnrichment(false);
    }
  }, [testRpc]);

  // "What would these rules hide?" (0.32.0): the counts come from a bounded
  // walk, so a glob that removes a whole folder is visible before it is saved.
  const filtersRpc = useRpc(previewIndexFilters);
  const [filtersBusy, setFiltersBusy] = useState(false);
  const [filtersCheck, setFiltersCheck] = useState<IndexFilterPreview | null>(null);

  const checkFilters = useCallback(
    async (includeFolders: string, excludeGlobs: string) => {
      setFiltersBusy(true);
      try {
        setFiltersCheck(await filtersRpc({ includeFolders, excludeGlobs }));
      } catch (cause) {
        setFiltersCheck({
          ok: false,
          total: 0,
          included: 0,
          excluded: 0,
          capped: false,
          sampleExcluded: [],
          error: cause instanceof Error ? cause.message : String(cause),
        });
      } finally {
        setFiltersBusy(false);
      }
    },
    [filtersRpc],
  );

  const rebuild = useCallback(async () => {
    setIndexing(true);
    setIndexMessage(null);
    try {
      const result = await reindexRpc({});
      setIndexMessage(
        result.ok
          ? `Indexed ${result.notes} notes (${result.chunks} chunks) in ${result.tookMs} ms.`
          : (result.error ?? "Reindex failed."),
      );
      void statusRpc({}).catch(() => undefined);
    } catch (cause) {
      setIndexMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setIndexing(false);
    }
  }, [reindexRpc, statusRpc]);

  if (settings.status === "loading") {
    return (
      <View style={styles.container}>
        <Text style={{ color: fg, fontSize: font(13), ...uiFontStyle }}>Loading settings…</Text>
      </View>
    );
  }
  if (settings.status !== "ready") {
    return (
      <View style={styles.container}>
        <Text style={{ color: danger, fontSize: font(12), ...uiFontStyle }}>
          Settings are invalid: {settings.error}
        </Text>
      </View>
    );
  }

  const values = settings.values;
  const patch = (partial: Partial<typeof values>) => {
    void settings.save({ ...values, ...partial }, settings.revision);
  };

  /**
   * Removes every artifact the plugin wrote into agent configuration, in two
   * presses: the first arms the action, the second performs it. Nothing is
   * written back afterwards: installing is a row action, never a background
   * pass, so the same entries stay gone until a row is pressed again.
   */
  const removeIntegration = async () => {
    if (!confirmingRemoval) {
      setConfirmingRemoval(true);
      setRemovalMessage(null);
      return;
    }
    setConfirmingRemoval(false);
    setRemovingIntegration(true);
    try {
      const result = await removeIntegrationRpc({});
      setIntegration(result.status);
      setRemovalMessage(
        result.ok
          ? `Removed ${result.removed.length} item(s).`
          : `Removed ${result.removed.length} item(s); ${result.errors.length} could not be removed: ${result.errors.join("; ")}`,
      );
    } catch (cause) {
      setRemovalMessage(`Removal failed: ${cause instanceof Error ? cause.message : String(cause)}`);
    } finally {
      setRemovingIntegration(false);
    }
  };

  return (
    <ScrollView style={styles.container}>
      {settings.saveError ? (
        <Text style={{ color: danger, fontSize: font(12), ...uiFontStyle }}>
          {settings.saveError}
        </Text>
      ) : null}

      <SettingsCard>
        <SettingsSection
          title="Directory available to Paseo"
          info="The one directory this plugin may touch. Agents cannot reach anything above it, and writes are confined to the roles below. Read from disk, so Obsidian does not need to be running."
        >
          <SettingsInput
            label="Directory path"
            hint="Absolute path, a ~ path, or a path relative to your home directory — either a whole vault or a project directory inside one, e.g. ~/.obsidian/Main/Paseo. Saving a valid path starts the first scan."
            initialValue={values.vaultPath}
            placeholder="~/.obsidian/Main/Paseo"
            onChangeText={(text: string) => patch({ vaultPath: text })}
          />
          <SettingsAction
            label="Validate path"
            hint={
              check
                ? `${check.markdownFiles}${check.capped ? "+" : ""} Markdown files${
                    check.isObsidianVault ? " · looks like an Obsidian vault" : " · no .obsidian folder"
                  }`
                : "Checks the path before it is used for indexing."
            }
            actionLabel={checking ? "Checking…" : "Check path"}
            onPress={() => void runCheck(values.vaultPath)}
            disabled={checking || values.vaultPath.trim().length === 0}
          />
          {check ? (
            <Text
              style={{
                color: check.ok ? success : danger,
                fontSize: font(11),
                ...uiFontStyle,
              }}
              numberOfLines={5}
            >
              {check.ok
                ? `OK — ${check.markdownFiles}${check.capped ? "+" : ""} notes found${
                    check.sample.length > 0 ? `, e.g. ${check.sample[0]}` : ""
                  }`
                : (check.error ?? "This path cannot be used.")}
            </Text>
          ) : null}
          <SettingsSwitch
            label="Indexing enabled"
            hint="Pause indexing without clearing the path. The last index stays readable while paused."
            value={values.indexingEnabled}
            onValueChange={(enabled: boolean) => patch({ indexingEnabled: enabled })}
          />
          <SettingsAction
            label="Rebuild index"
            hint="Forces a full scan of the vault right now."
            actionLabel={indexing ? "Indexing…" : "Reindex now"}
            onPress={() => void rebuild()}
            disabled={indexing || values.vaultPath.trim().length === 0}
          />
          {indexMessage ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }} numberOfLines={4}>
              {indexMessage}
            </Text>
          ) : null}
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Directories"
          info="Paths relative to the directory above. Agents are told which directory is for what, and write only inside these roles."
        >
          <SettingsInput
            label="Inbox (incoming documents)"
            hint="Converted documents, reference books, primary sources. Read; append only when the user asks. Empty = no inbox role."
            initialValue={values.inboxDir}
            placeholder="Inbox"
            onChangeText={(text: string) => patch({ inboxDir: text })}
          />
          <SettingsInput
            label="Documentation (authored documents)"
            hint="Where an agent writes the extended document it was asked for. Created on demand; appends only."
            initialValue={values.outDir}
            placeholder="Documentation"
            onChangeText={(text: string) => patch({ outDir: text })}
          />
          <SettingsInput
            label="Raw (intermediate documents)"
            hint="Scratch material the agent may compose freely: clarifications, bugfix alternatives, temporary notes that lose value after the work."
            initialValue={values.rawDir}
            placeholder="raw"
            onChangeText={(text: string) => patch({ rawDir: text })}
          />
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Planning"
          info="Where the plan_* tools work. A directory inside the one above, never a second vault: nothing above the vault and nothing outside this folder can be addressed."
        >
          <SettingsInput
            label="Planning directory"
            hint="Vault-relative folder, e.g. Projects; empty uses Projects. The plugin creates it plus a subfolder named after the current Paseo project (the root of its Git checkout); all workspaces of that project share the tree, and plan_* cannot reach another project. Its __history and _archive folders are never indexed."
            initialValue={values.planRoot}
            placeholder="Projects"
            onChangeText={(text: string) => {
              setPlanState(null);
              patch({ planRoot: text });
            }}
          />
          <SettingsAction
            label="Planning folder"
            hint="Checks whether the folder above exists under the configured directory."
            actionLabel={planBusy === "check" ? "Checking…" : "Check folder"}
            onPress={() => void runPlanAction(false, values.planRoot)}
            disabled={planBusy !== null || values.vaultPath.trim().length === 0}
          />
          <SettingsAction
            label="Create the planning folder"
            hint="Creates the folder above, with missing parents, when it is not there yet. The per-project subfolder is still created by plan_* on first use."
            actionLabel={planBusy === "create" ? "Creating…" : "Create folder"}
            onPress={() => void runPlanAction(true, values.planRoot)}
            disabled={planBusy !== null || values.vaultPath.trim().length === 0}
          />
          {planState ? (
            <Text
              style={{
                color: planState.error
                  ? danger
                  : planState.exists
                    ? success
                    : fgMuted,
                fontSize: font(11),
                ...uiFontStyle,
              }}
              numberOfLines={4}
            >
              {planState.error
                ? planState.error
                : planState.created
                  ? `Created '${planState.folder}' at ${planState.absolute}.`
                  : planState.exists
                    ? `Folder '${planState.folder}' exists: ${planState.absolute}`
                    : `Folder '${planState.folder}' does not exist yet — plan_* would create it on first use, or press "Create folder".`}
            </Text>
          ) : null}
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Indexing"
          info="Which notes are indexed, how often the index is reconciled, and how the full-text index tokenizes text."
        >
          <SettingsInput
            label="Include folders"
            hint="Comma-separated vault-relative folders, e.g. Projects, Research. Empty = the whole vault."
            initialValue={values.includeFolders}
            placeholder="(whole vault)"
            onChangeText={(text: string) => patch({ includeFolders: text })}
          />
          <SettingsInput
            label="Exclude globs"
            hint="Comma-separated vault-relative globs, * and ** supported. .obsidian is always excluded."
            initialValue={values.excludeGlobs}
            placeholder=".obsidian/**, .trash/**"
            onChangeText={(text: string) => {
              setFiltersCheck(null);
              patch({ excludeGlobs: text });
            }}
          />
          <SettingsAction
            label="Excluded notes"
            hint="Counts the notes the two fields above keep and drop. Nothing is saved or scanned."
            actionLabel={filtersBusy ? "Checking…" : "Check filters"}
            onPress={() => void checkFilters(values.includeFolders, values.excludeGlobs)}
            disabled={filtersBusy || values.vaultPath.trim().length === 0}
          />
          {filtersCheck ? (
            <Text
              style={{
                color: filtersCheck.ok ? (filtersCheck.excluded > 0 ? fgMuted : success) : danger,
                fontSize: font(11),
                ...uiFontStyle,
              }}
              numberOfLines={4}
            >
              {filtersCheck.ok
                ? filtersCheck.total === 0
                  ? "No Markdown notes found under the configured directory."
                  : `${filtersCheck.included} of ${filtersCheck.total}${filtersCheck.capped ? "+" : ""} notes indexed · ${filtersCheck.excluded} hidden${
                      filtersCheck.sampleExcluded.length > 0
                        ? `, e.g. ${filtersCheck.sampleExcluded.slice(0, 3).join(", ")}`
                        : ""
                    }`
                : (filtersCheck.error ?? "The filters could not be checked.")}
            </Text>
          ) : null}
          <SettingsSwitch
            label="Porter stemming"
            hint="English-only stemmer. Leave off for mixed Russian/English vaults; changing it triggers a full reindex."
            value={values.ftsStemming}
            onValueChange={(enabled: boolean) => patch({ ftsStemming: enabled })}
          />
          <SettingsInput
            label="Reconcile interval (minutes)"
            hint="Background full compare against the vault. File changes are picked up by the watcher immediately; this covers missed events."
            initialValue={String(values.reconcileMinutes)}
            onChangeText={(text: string) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isFinite(parsed) && String(parsed) === text.trim()) {
                patch({ reconcileMinutes: parsed });
              }
            }}
          />
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Search"
          info="Defaults for the obsidian_search tool and the panel's search box."
        >
          <SettingsInput
            label="Max results"
            hint="Hits per search, 1–50."
            initialValue={String(values.maxResults)}
            onChangeText={(text: string) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isFinite(parsed) && String(parsed) === text.trim()) {
                patch({ maxResults: parsed });
              }
            }}
          />
          <SettingsInput
            label="Answer budget (characters)"
            hint="Upper bound for the text block returned to an agent. Snippets are trimmed to fit."
            initialValue={String(values.searchBudgetChars)}
            onChangeText={(text: string) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isFinite(parsed) && String(parsed) === text.trim()) {
                patch({ searchBudgetChars: parsed });
              }
            }}
          />
          <SettingsInput
            label="Snippet length (characters)"
            hint="How much of each matching chunk is shown per hit."
            initialValue={String(values.snippetChars)}
            onChangeText={(text: string) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isFinite(parsed) && String(parsed) === text.trim()) {
                patch({ snippetChars: parsed });
              }
            }}
          />
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Semantic search"
          info="Local embeddings from @huggingface/transformers, fused with full text and the link graph. Runs in-process: no Ollama, no Python, no external service. The model is downloaded once (~118 MB for q8)."
        >
          <SettingsSwitch
            label="Semantic signal"
            hint="Adds meaning-based matches to search (works across Russian and English). Lexical search keeps working while vectors are still being built."
            value={values.semanticSearch}
            onValueChange={(enabled: boolean) => patch({ semanticSearch: enabled })}
          />
          <SettingsInput
            label="Embedding model"
            hint="Hugging Face repo with ONNX weights. Default: Xenova/multilingual-e5-small (384 dimensions, Russian + English)."
            initialValue={values.embeddingModel}
            onChangeText={(text: string) => patch({ embeddingModel: text })}
          />
          <SettingsInput
            label="Model dtype"
            hint="q8 ≈ 118 MB and is the measured default (batch 1); fp32 ≈ 470 MB; q4 is smaller and less accurate."
            initialValue={values.embeddingDtype}
            onChangeText={(text: string) => patch({ embeddingDtype: text })}
          />
          <SettingsInput
            label="Unload model after (minutes)"
            hint="0 keeps it loaded. Memory is a warning, not a limit: up to 2 GB is normal, 2–4 GB is reported in the panel."
            initialValue={String(values.embeddingIdleMinutes)}
            onChangeText={(text: string) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isFinite(parsed) && String(parsed) === text.trim()) {
                patch({ embeddingIdleMinutes: parsed });
              }
            }}
          />
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Obsidian enrichment (optional)"
          info="Uses the Local REST API plugin in a running Obsidian: its fuzzy search joins retrieval, its metadata cache supplies authoritative links and backlinks, and vault events supplement the file watcher. Off or unavailable leaves search exactly as before."
        >
          <SettingsSwitch
            label="Use the Local REST API"
            hint="Requires Obsidian to be running with the Local REST API with MCP plugin enabled. Nothing here is used while the switch is off."
            value={values.obsidianApiEnabled}
            onValueChange={(enabled: boolean) => patch({ obsidianApiEnabled: enabled })}
          />
          <SettingsInput
            label="API URL"
            hint="Default is the plugin's loopback HTTPS endpoint. Use http://127.0.0.1:27123 if its insecure HTTP server is enabled."
            initialValue={values.obsidianApiUrl}
            placeholder="https://127.0.0.1:27124"
            onChangeText={(text: string) => patch({ obsidianApiUrl: text })}
          />
          <SettingsInput
            label="API key"
            hint="Copy it from Obsidian → Settings → Local REST API with MCP. Stored locally; never logged and never sent with note text."
            initialValue={values.obsidianApiKey}
            secureTextEntry
            onChangeText={(text: string) => patch({ obsidianApiKey: text })}
          />
          <SettingsAction
            label="Test connection"
            hint="Probes GET / on the configured URL with the saved key."
            actionLabel={testingEnrichment ? "Testing…" : "Test"}
            onPress={() => void testObsidianApi()}
            disabled={testingEnrichment || values.obsidianApiUrl.trim().length === 0}
          />
          {enrichmentCheck ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }} numberOfLines={4}>
              {enrichmentCheck}
            </Text>
          ) : null}
          <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }}>
            Optional: everything except "Open in Obsidian", live vault events and the extra fuzzy
            signal works with Obsidian closed.
          </Text>
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Agent MCP registration"
          info="Writes the obsidian-bridge entry into an agent's own MCP config file. OpenCode refuses a custom server delivered through the session when it shares the local service, and Cline and Pi only read servers from their own files, so this is the path that actually delivers the vault tools there. Every other server in the file is preserved, and a file that is not plain JSON is reported instead of rewritten. Registration is an explicit action: nothing is written until you press a row's button, and nothing is restored after you remove it."
        >
          {integration === null ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }}>
              Reading the agent config files…
            </Text>
          ) : null}
          {integration?.configs.map((row) => {
            const busy = busyRow === `mcp:${row.id}`;
            // A row whose config directory is missing cannot be registered: the
            // server refuses rather than creating the directory (0.29.26), so the
            // button is inert instead of offering a press that can only fail.
            const unavailable = !row.detected;
            return (
              <View key={row.id} style={styles.row}>
                <View style={styles.rowInfo}>
                  <Text style={{ color: fg, fontSize: font(12), ...uiFontStyle }}>{row.label}</Text>
                  <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }} numberOfLines={2}>
                    {row.path}
                    {"\n"}
                    {configRowStatus(row)}
                  </Text>
                </View>
                <View style={styles.rowActions}>
                  <Pressable
                    onPress={() => void configureMcp(row.id, "register")}
                    disabled={busy || unavailable}
                    style={[
                      styles.rowButton,
                      {
                        borderColor: unavailable ? fgMuted : accent,
                        opacity: busy ? 0.5 : unavailable ? 0.35 : 1,
                      },
                    ]}
                  >
                    <Text
                      style={{
                        color: unavailable ? fgMuted : accent,
                        fontSize: font(11),
                        ...uiFontStyle,
                      }}
                    >
                      {row.installed ? (row.upToDate ? "Update" : "Re-register") : "Register"}
                    </Text>
                  </Pressable>
                  {row.installed ? (
                    <Pressable
                      onPress={() => void configureMcp(row.id, "remove")}
                      disabled={busy}
                      style={[styles.rowButton, { borderColor: danger, opacity: busy ? 0.5 : 1 }]}
                    >
                      <Text style={{ color: danger, fontSize: font(11), ...uiFontStyle }}>Remove</Text>
                    </Pressable>
                  ) : null}
                </View>
              </View>
            );
          })}
          {mcpMessage ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }} numberOfLines={4}>
              {mcpMessage}
            </Text>
          ) : null}
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Agent skills"
          info="The five shipped SKILL.md skills (vault, canvas and the three planning skills), copied into the skills directories the installed agents already read. Only a directory that exists is written, and an unchanged copy is left alone. Each row is an explicit action: Install writes every missing or stale file, Update repairs a drifted copy, Remove deletes the plugin's skills from that root only."
        >
          {integration === null ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }}>Checking…</Text>
          ) : null}
          {integration?.skills
            .filter((row) => row.detected)
            .map((row) => {
              const busy = busyRow === `skill:${row.id}`;
              return (
                <View key={row.id} style={styles.row}>
                  <View style={styles.rowInfo}>
                    <Text style={{ color: fg, fontSize: font(12), ...uiFontStyle }}>{row.label}</Text>
                    <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }} numberOfLines={2}>
                      {row.root}
                      {"\n"}
                      {row.installed === 0
                        ? `not installed · ${row.total} skills available`
                        : row.upToDate
                          ? `installed · current · ${row.installed}/${row.total}`
                          : `installed · outdated · ${row.installed}/${row.total} — press Update`}
                    </Text>
                  </View>
                  <View style={styles.rowActions}>
                    <Pressable
                      onPress={() => void configureSkill(row.id, "install")}
                      disabled={busy}
                      style={[styles.rowButton, { borderColor: accent, opacity: busy ? 0.5 : 1 }]}
                    >
                      <Text style={{ color: accent, fontSize: font(11), ...uiFontStyle }}>
                        {row.installed === 0 ? "Install" : "Update"}
                      </Text>
                    </Pressable>
                    {row.installed > 0 ? (
                      <Pressable
                        onPress={() => void configureSkill(row.id, "remove")}
                        disabled={busy}
                        style={[styles.rowButton, { borderColor: danger, opacity: busy ? 0.5 : 1 }]}
                      >
                        <Text style={{ color: danger, fontSize: font(11), ...uiFontStyle }}>Remove</Text>
                      </Pressable>
                    ) : null}
                  </View>
                </View>
              );
            })}
          {integration?.skillSource ? (
            <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }} numberOfLines={3}>
              {`Compared against ${integration.skillSource} — the SKILL.md in the installed checkout, not the repository. A plugin update replaces it, and the row then reads outdated until you press Update.`}
            </Text>
          ) : null}
          {integration && integration.skills.every((row) => !row.detected) ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }}>
              No agent skills directory found on this machine. Install an agent, or create one of the
              directories above, and press Check again.
            </Text>
          ) : null}
          {skillMessage ? (
            <Text style={{ color: fgMuted, fontSize: font(11), ...uiFontStyle }} numberOfLines={4}>
              {skillMessage}
            </Text>
          ) : null}
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Integration"
          info="Agents receive read-only vault tools. They are available so an agent can answer an explicit request; nothing here makes an agent consult the vault on its own."
        >
          <SettingsSwitch
            label="Give agents the vault tools"
            hint="Injects the obsidian-bridge MCP server into every agent, or the equivalent native tools for providers without MCP support."
            value={values.injectIntoAgents}
            onValueChange={(enabled: boolean) => patch({ injectIntoAgents: enabled })}
          />
          <SettingsInput
            label="Agent instructions"
            hint="Appended on every session open that leaves the agent with the vault tools, for that session only (Paseo 0.17 appendSystemPrompt). {server} is replaced with the MCP prefix the tools carry. Empty = no instruction. Max 2000 characters."
            initialValue={values.agentInstructions}
            placeholder="Search the vault before answering from memory…"
            onChangeText={(text: string) => patch({ agentInstructions: text })}
          />
          <SettingsInput
            label="Document extensions"
            hint="Comma-separated extensions the read and edit tools accept. Default .md; add .txt, .rst and so on only if those files belong to the knowledge base. Dot files (.env, .git/config) and extensionless files are always refused."
            initialValue={values.allowedExtensions}
            placeholder=".md"
            onChangeText={(text: string) => patch({ allowedExtensions: text })}
          />
          <SettingsSwitch
            label="Append through the Obsidian CLI"
            hint="When Obsidian is running with its command line interface enabled, an append to an existing note goes through `obsidian append`, so the open editor stays in sync. Plain text up to 4,000 characters only; any other text, a missing CLI or a closed app writes to disk as before."
            value={values.useObsidianCli}
            onValueChange={(enabled: boolean) => patch({ useObsidianCli: enabled })}
          />
          <SettingsSwitch
            label="Refuse writes"
            hint="Turns every write tool off. Appends are already confined to the inbox/out/raw directories, and obsidian_edit rewrites only existing notes inside the configured directory, so this is an extra brake."
            value={values.readOnly}
            onValueChange={(enabled: boolean) => patch({ readOnly: enabled })}
          />
          <SettingsInput
            label="Max document size (characters)"
            hint="Upper bound for one written body; larger documents are rejected with a request to split them."
            initialValue={String(values.maxWriteChars)}
            onChangeText={(text: string) => {
              const parsed = Number.parseInt(text, 10);
              if (Number.isFinite(parsed) && String(parsed) === text.trim()) {
                patch({ maxWriteChars: parsed });
              }
            }}
          />
          <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }}>
            The vault is read from disk; the Obsidian application does not have to be running.
          </Text>
        </SettingsSection>
      </SettingsCard>

      <SettingsCard>
        <SettingsSection
          title="Installation"
          info="Where this plugin registered itself. The state is read on load and after every action above; an entry or skill copy pointing at an old install is reported as outdated and updated by its own row's button."
        >
          <SettingsAction
            label="Agent integration"
            hint={
              integration
                ? `Checked ${new Date(integration.refreshedAt).toLocaleTimeString()}`
                : "Reads the agent config files and installed skill copies."
            }
            actionLabel={checkingIntegration ? "Checking…" : "Check again"}
            onPress={() => void refreshIntegration()}
            disabled={checkingIntegration}
          />
          <SettingsAction
            label="Remove agent integration"
            hint="Deletes everything this plugin wrote into the agents' configuration at once: the OpenCode, Kilo, Cline and Pi MCP entries, the installed skill directories, and the MCP server saved in the agents it created. Nothing is written back afterwards — use the rows above to register or install again. Press twice to confirm."
            actionLabel={
              removingIntegration
                ? "Removing…"
                : confirmingRemoval
                  ? "Press again to remove"
                  : "Remove"
            }
            onPress={() => void removeIntegration()}
            disabled={removingIntegration}
          />
          {removalMessage ? (
            <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }} numberOfLines={4}>
              {removalMessage}
            </Text>
          ) : null}
          {integration
            ? integration.configs.map((row) => (
                <Text
                  key={`config-${row.label}`}
                  style={{ color: row.installed && row.upToDate ? success : fgMuted, fontSize: font(10), ...uiFontStyle }}
                  numberOfLines={2}
                >
                  {`${row.label} MCP: ${
                    !row.detected
                      ? "not installed"
                      : row.error
                        ? `error — ${row.error}`
                        : row.installed
                          ? row.upToDate
                            ? "registered, current"
                            : "registered, outdated — press Update"
                          : "detected, not registered"
                  } · ${row.path}`}
                </Text>
              ))
            : null}
          {integration
            ? integration.skills
                .filter((row) => row.detected)
                .map((row) => (
                  <Text
                    key={`skill-${row.root}`}
                    style={{ color: row.installed && row.upToDate ? success : fgMuted, fontSize: font(10), ...uiFontStyle }}
                    numberOfLines={2}
                  >{`Skill · ${row.label}: ${
                    row.installed === 0
                      ? "not installed"
                      : row.upToDate
                        ? `installed, current · ${row.installed}/${row.total}`
                        : `installed, outdated · ${row.installed}/${row.total} — press Update`
                  } · ${row.root}`}</Text>
                ))
            : null}
          {integration && integration.skills.every((row) => !row.detected) ? (
            <Text style={{ color: fgMuted, fontSize: font(10), ...uiFontStyle }}>
              No agent skills directory found on this machine.
            </Text>
          ) : null}
        </SettingsSection>
      </SettingsCard>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 12, gap: 8 },
  row: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: "rgba(128,128,128,0.25)",
  },
  rowInfo: { flex: 1, paddingRight: 8 },
  rowActions: { flexDirection: "row", gap: 8 },
  rowButton: { borderWidth: 1, borderRadius: 6, paddingHorizontal: 10, paddingVertical: 4 },
});
