import { useCallback, useEffect, useState } from "react";
import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { ScrollView, StyleSheet, Text, View } from "react-native";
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
  reindexVault,
  removeAgentIntegration,
  testEnrichment,
  vaultStatus,
  verifyVault,
  type AgentIntegrationStatus,
  type PlanDirectoryState,
  type VerifyVaultResult,
} from "../shared/contracts";
import { obsidianBridgeSettings } from "../shared/settings";
import { interfaceFontFamily, scaledFont, useHostTypography } from "./use-host-typography";

/**
 * Every switch the *Remove agent integration* action turns off (0.28.25).
 *
 * The per-agent switches were introduced so one agent could be served without
 * the others; removal has to clear all of them, otherwise the next loader pass
 * would write the entries straight back.
 */
const INTEGRATION_SWITCHES = {
  injectIntoAgents: false,
  registerOpencodeMcp: false,
  registerKiloMcp: false,
  registerClineMcp: false,
  registerPiMcp: false,
  installAgentSkill: false,
  installSkillShared: false,
  installSkillOpencode: false,
  installSkillCline: false,
  installSkillKilo: false,
  installSkillKimi: false,
  installSkillQwen: false,
  installSkillCodex: false,
  installSkillClaude: false,
  installSkillPi: false,
} as const;

/**
 * Plugin settings screen (Paseo Settings → Plugins → Obsidian Bridge).
 *
 * Every setting of this plugin lives here — there is no side-channel HTTP
 * server. The vault path is the one value the plugin cannot infer, so the
 * screen validates it ("Check path") before indexing is started by saving it.
 */
export function ObsidianBridgeSettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(obsidianBridgeSettings);
  const typography = useHostTypography();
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
   * presses: the first arms the action, the second performs it. The switches
   * are turned off in the same step — otherwise the loader, the settings
   * listener and the five-minute check would install the same entries again.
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
      patch({ ...INTEGRATION_SWITCHES });
      setRemovalMessage(
        result.ok
          ? `Removed ${result.removed.length} item(s). The integration switches are now off.`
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
            onChangeText={(text: string) => patch({ excludeGlobs: text })}
          />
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
          <SettingsSwitch
            label="Register in OpenCode"
            hint="Writes an `obsidian-bridge` entry into OpenCode's own MCP config (`~/.config/opencode/opencode.json` or `~/.opencode/opencode.json`) — only where the directory exists — so OpenCode sessions get the tools even where Paseo cannot inject a server. Removed when this switch is off."
            value={values.registerOpencodeMcp}
            onValueChange={(enabled: boolean) => patch({ registerOpencodeMcp: enabled })}
          />
          <SettingsSwitch
            label="Register in Kilo"
            hint="Writes the entry into Kilo's own config (`~/.config/kilo/kilo.jsonc`), independently of the OpenCode switch. Removed when this switch is off."
            value={values.registerKiloMcp}
            onValueChange={(enabled: boolean) => patch({ registerKiloMcp: enabled })}
          />
          <SettingsSwitch
            label="Register in Cline"
            hint="Cline never spawns a stdio server from the session payload; it reads its own `~/.cline/data/settings/cline_mcp_settings.json`. This writes the obsidian-bridge entry there and keeps it current."
            value={values.registerClineMcp}
            onValueChange={(enabled: boolean) => patch({ registerClineMcp: enabled })}
          />
          <SettingsSwitch
            label="Register in Pi"
            hint="Writes the entry into Pi's user-level MCP file, `~/.pi/agent/mcp.json` (or `$PI_CODING_AGENT_DIR/mcp.json`). Other servers in that file are preserved."
            value={values.registerPiMcp}
            onValueChange={(enabled: boolean) => patch({ registerPiMcp: enabled })}
          />
          <SettingsSwitch
            label="Install agent skills"
            hint="Master switch for the five shipped SKILL.md skills. Off removes every installed copy; on lets the per-agent switches below decide. Only skills directories that already exist are written."
            value={values.installAgentSkill}
            onValueChange={(enabled: boolean) => patch({ installAgentSkill: enabled })}
          />
          <SettingsSwitch
            label="Skill · Shared (~/.agents)"
            hint="Installs the plugin's skills into `~/.agents/skills`, the shared convention. Off removes them from that root only."
            value={values.installSkillShared}
            onValueChange={(enabled: boolean) => patch({ installSkillShared: enabled })}
          />
          <SettingsSwitch
            label="Skill · OpenCode"
            hint="Installs into `~/.config/opencode/skills` and `~/.opencode/skills`."
            value={values.installSkillOpencode}
            onValueChange={(enabled: boolean) => patch({ installSkillOpencode: enabled })}
          />
          <SettingsSwitch
            label="Skill · Cline"
            hint="Installs into `~/.cline/skills`."
            value={values.installSkillCline}
            onValueChange={(enabled: boolean) => patch({ installSkillCline: enabled })}
          />
          <SettingsSwitch
            label="Skill · Kilo"
            hint="Installs into `~/.kilo/skills`."
            value={values.installSkillKilo}
            onValueChange={(enabled: boolean) => patch({ installSkillKilo: enabled })}
          />
          <SettingsSwitch
            label="Skill · Kimi Code CLI"
            hint="Installs into `$KIMI_CODE_HOME/skills` (default `~/.kimi-code/skills`)."
            value={values.installSkillKimi}
            onValueChange={(enabled: boolean) => patch({ installSkillKimi: enabled })}
          />
          <SettingsSwitch
            label="Skill · Qwen Code"
            hint="Installs into `~/.qwen/skills`."
            value={values.installSkillQwen}
            onValueChange={(enabled: boolean) => patch({ installSkillQwen: enabled })}
          />
          <SettingsSwitch
            label="Skill · Codex CLI"
            hint="Installs into `~/.codex/skills`."
            value={values.installSkillCodex}
            onValueChange={(enabled: boolean) => patch({ installSkillCodex: enabled })}
          />
          <SettingsSwitch
            label="Skill · Claude Code"
            hint="Installs into `~/.claude/skills`."
            value={values.installSkillClaude}
            onValueChange={(enabled: boolean) => patch({ installSkillClaude: enabled })}
          />
          <SettingsSwitch
            label="Skill · Pi"
            hint="Installs into `~/.pi/agent/skills` (or `$PI_CODING_AGENT_DIR/skills`)."
            value={values.installSkillPi}
            onValueChange={(enabled: boolean) => patch({ installSkillPi: enabled })}
          />
          <SettingsInput
            label="Document extensions"
            hint="Comma-separated extensions the read and edit tools accept. Default .md; add .txt, .rst and so on only if those files belong to the knowledge base. Dot files (.env, .git/config) and extensionless files are always refused."
            initialValue={values.allowedExtensions}
            placeholder=".md"
            onChangeText={(text: string) => patch({ allowedExtensions: text })}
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
          info="Where this plugin registered itself. The state is checked on load, after every settings change and on a timer; a stale skill copy is rewritten automatically, and a config entry pointing at an old install is reported as outdated."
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
            hint="Deletes what this plugin wrote into the agents' configuration: the OpenCode, Kilo, Cline and Pi MCP entries, the installed skill directories, and the MCP server saved in the agents it created. Turns every integration and per-agent switch off so nothing is written back; turn one on to install that part again. Press twice to confirm."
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
                            : "registered, outdated — save a setting to refresh"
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
                    row.installed
                      ? row.upToDate
                        ? "installed, current"
                        : "installed, outdated — repaired on the next check"
                      : "missing — installed on the next check"
                  } · ${row.path}`}</Text>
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
});
