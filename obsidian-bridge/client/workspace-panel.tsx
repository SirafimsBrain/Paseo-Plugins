import { useCallback, useEffect, useRef, useState } from "react";
import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { useRpc, useSubscription, useTabState } from "@getpaseo/plugin/client";
import { z } from "zod";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import {
  openInObsidian,
  readNote,
  searchVaultRpc,
  statusStream,
  vaultStatus,
  type SearchHit,
  type VaultStatus,
} from "../shared/contracts";

/**
 * Compact knowledge-base tab beside agents and terminals.
 *
 * Same index and same search as the sidebar screen, sized for a tab: status,
 * query, hits, a short preview and "Open in Obsidian". The full screen remains
 * the place for the role map and reindexing.
 */
/** The panel's persisted state (Paseo 0.17 `useTabState`): survives a tab switch. */
const panelStateSchema = z.object({
  query: z.string().max(1000),
  previewPath: z.string().nullable(),
});

const PANEL_DEFAULT_STATE = { query: "", previewPath: null };

/**
 * Caller-sent inputs for the panel (Paseo 0.20 `params`).
 *
 * `query` lets a Command Center row, a keybinding or a link land on results: the
 * value is validated here and delivered to the mounted tab, which runs it once.
 */
export const knowledgePanelParamsSchema = z.object({
  query: z.string().trim().max(500).optional(),
});

export type KnowledgePanelParams = z.infer<typeof knowledgePanelParamsSchema>;

/**
 * One tab per workspace, whatever the params: a later open with another query
 * retargets the open tab in place and keeps its state (Paseo 0.20 `identity`).
 */
export function knowledgePanelIdentity(): string {
  return "knowledge-base";
}

export function KnowledgeWorkspacePanel({
  theme,
  layout,
  tab,
  params,
  revision,
}: PluginWorkspacePanelProps<KnowledgePanelParams>) {
  const statusRpc = useRpc(vaultStatus);
  const searchRpc = useRpc(searchVaultRpc);
  const noteRpc = useRpc(readNote);
  const openRpc = useRpc(openInObsidian);

  const [status, setStatus] = useState<VaultStatus | null>(null);
  const [tabState, setTabState] = useTabState(tab, panelStateSchema, PANEL_DEFAULT_STATE);
  const { setTitle } = tab;
  const requestedQuery = (params.query ?? "").trim();
  const handledRequest = useRef<string | null>(null);
  const [hits, setHits] = useState<SearchHit[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [previewText, setPreviewText] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const query = tabState.query;
  const previewPath = tabState.previewPath;
  const setQuery = useCallback(
    (text: string) => setTabState({ ...tabState, query: text }),
    [setTabState, tabState],
  );

  const font = (base: number) => (layout.compact ? base : base + 1);

  const refresh = useCallback(() => {
    void statusRpc({})
      .then((value) => setStatus(value))
      .catch(() => undefined);
  }, [statusRpc]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Live status (0.16.0 subscription): the tab no longer polls. The one-shot
  // read above stays as the first paint and for a host without subscriptions.
  useSubscription(statusStream, {}, (event) => setStatus(event.status));

  const runSearch = useCallback(async (term: string) => {
    const trimmed = term.trim();
    // An empty box is not a query: the RPC requires at least one character, so
    // sending the old `" "` placeholder answered with a schema error instead
    // of a sentence (0.31.28).
    if (trimmed.length === 0) {
      setHits([]);
      setMessage("Type a word or two to search the vault.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const result = await searchRpc({ query: trimmed });
      setHits(result.hits);
      if (result.hits.length === 0) setMessage(result.note ?? "No results.");
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setBusy(false);
    }
  }, [searchRpc]);

  // An open with `params.query` retargets this tab: the query lands in the box
  // and runs once per delivery, so typing afterwards stays untouched.
  useEffect(() => {
    if (requestedQuery.length === 0) return;
    const delivered = `${revision}:${requestedQuery}`;
    if (handledRequest.current === delivered) return;
    handledRequest.current = delivered;
    setTabState({ ...tabState, query: requestedQuery, previewPath: null });
    setPreviewText(null);
    void runSearch(requestedQuery);
  }, [requestedQuery, revision, runSearch, setTabState, tabState]);

  // The tab title follows the query, so two knowledge-base tabs are distinct.
  useEffect(() => {
    const trimmed = query.trim();
    setTitle(trimmed.length > 0 ? `Obsidian: ${trimmed.slice(0, 32)}` : null);
  }, [query, setTitle]);

  const openNote = useCallback(
    async (path: string) => {
      try {
        const note = await noteRpc({ path });
        setPreviewText(note.content.slice(0, 6000));
        setTabState({ ...tabState, previewPath: note.path });
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [noteRpc, setTabState, tabState],
  );

  // Restored tab: the path is persisted, the text is re-read from the index.
  useEffect(() => {
    if (!previewPath) {
      setPreviewText(null);
      return;
    }
    if (previewText !== null) return;
    void noteRpc({ path: previewPath })
      .then((note) => setPreviewText(note.content.slice(0, 6000)))
      .catch(() => setPreviewText(null));
  }, [noteRpc, previewPath, previewText]);

  const preview = previewPath ? { path: previewPath, text: previewText ?? "" } : null;

  const openInApp = useCallback(
    async (path: string) => {
      try {
        const result = await openRpc({ path });
        if (!result.ok) setMessage(result.error ?? "Obsidian did not open the note.");
      } catch (cause) {
        setMessage(cause instanceof Error ? cause.message : String(cause));
      }
    },
    [openRpc],
  );

  return (
    <ScrollView
      style={{ flex: 1, backgroundColor: theme.colors.surface0 }}
      contentContainerStyle={{ padding: layout.compact ? 12 : 20, gap: 10 }}
    >
      <Text style={{ color: theme.colors.foreground, fontSize: font(16), fontWeight: "600" }}>
        Obsidian knowledge base
      </Text>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: font(11) }} numberOfLines={2}>
        {status?.configured
          ? `${status.indexedNotes} notes · ${status.indexedChunks} chunks · ${status.indexedLinks} links`
          : "No directory configured yet — open the Obsidian Bridge settings."}
      </Text>
      {status?.enrichment.enabled ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: font(10) }} numberOfLines={2}>
          Obsidian: {status.enrichment.reachable ? "connected" : "unreachable"}
          {status.enrichment.events ? " · live events" : ""}
        </Text>
      ) : null}

      <View style={{ flexDirection: "row", gap: 8 }}>
        <TextInput
          value={query}
          onChangeText={setQuery}
          onSubmitEditing={() => void runSearch(query)}
          placeholder="Search the vault…"
          placeholderTextColor={theme.colors.foregroundMuted}
          style={{
            flex: 1,
            borderWidth: 1,
            borderColor: theme.colors.border,
            borderRadius: 8,
            paddingHorizontal: 10,
            paddingVertical: 8,
            color: theme.colors.foreground,
            fontSize: font(12),
          }}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Search the Obsidian vault"
          onPress={() => void runSearch(query)}
          disabled={busy}
          style={{
            paddingHorizontal: 12,
            paddingVertical: 8,
            borderRadius: 8,
            backgroundColor: theme.colors.accent,
            opacity: busy ? 0.5 : 1,
          }}
        >
          <Text style={{ color: theme.colors.accentForeground, fontSize: font(11) }}>Search</Text>
        </Pressable>
      </View>

      {message ? (
        <Text style={{ color: theme.colors.foregroundMuted, fontSize: font(11) }} numberOfLines={4}>
          {message}
        </Text>
      ) : null}

      {hits.map((hit, index) => (
        <Pressable
          key={`${hit.path}:${hit.heading}:${index}`}
          accessibilityRole="button"
          onPress={() => void openNote(hit.path)}
          style={{
            borderTopWidth: 1,
            borderColor: theme.colors.border,
            paddingTop: 8,
            gap: 2,
          }}
        >
          <Text style={{ color: theme.colors.foreground, fontSize: font(12) }} numberOfLines={2}>
            {hit.title}
          </Text>
          <Text
            style={{ color: theme.colors.foregroundMuted, fontSize: font(10) }}
            numberOfLines={1}
          >
            {hit.role}
            {hit.callout ? ` · [!${hit.callout}]` : ""} ·{" "}
            {hit.heading.length > 0 ? `${hit.path} § ${hit.heading}` : hit.path}
          </Text>
          <Text
            style={{ color: theme.colors.foregroundMuted, fontSize: font(11) }}
            numberOfLines={2}
          >
            {hit.snippet}
          </Text>
        </Pressable>
      ))}

      {preview ? (
        <View style={{ gap: 6, borderTopWidth: 1, borderColor: theme.colors.border, paddingTop: 8 }}>
          <Text style={{ color: theme.colors.foreground, fontSize: font(12), fontWeight: "600" }}>
            {preview.path}
          </Text>
          <Text
            selectable
            style={{ color: theme.colors.foreground, fontSize: font(11) }}
          >
            {preview.text}
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Open this note in Obsidian"
              onPress={() => void openInApp(preview.path)}
              disabled={!status?.enrichment.enabled}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 8,
                backgroundColor: theme.colors.accent,
                opacity: status?.enrichment.enabled ? 1 : 0.5,
              }}
            >
              <Text style={{ color: theme.colors.accentForeground, fontSize: font(11) }}>
                Open in Obsidian
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setPreviewText(null);
                setTabState({ ...tabState, previewPath: null });
              }}
              style={{
                paddingHorizontal: 12,
                paddingVertical: 8,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: theme.colors.border,
              }}
            >
              <Text style={{ color: theme.colors.foreground, fontSize: font(11) }}>Close</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}
