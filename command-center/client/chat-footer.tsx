import { useCallback, useEffect, useState } from "react";
import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useRpc, useSubscription } from "@getpaseo/plugin/client";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { listHistory, type HistoryEntry } from "../shared/commands";
import { eventsStream, type CommandEvent } from "../shared/events";
import { SCREEN_ID, screenParams, toOpenScreenParams } from "../shared/screen-params";
import { scaledFont, useHostTypography } from "./use-host-typography";

/**
 * Chat footer item (0.17.0, Paseo 0.21.1 `addChatFooterItem`).
 *
 * One line under an agent's chat answers "did a Command Center command run on
 * this agent, and did it work?" — the same question the sidebar badge answers
 * for a workspace, at the place the transcript is read. It shows the latest
 * history entry whose target agent is this one and opens the History tab; an
 * agent Command Center never touched renders nothing, so the footer stays as
 * the host drew it.
 *
 * The row follows the live feed (`command-center.events`) instead of polling,
 * and reloads once on mount because a footer mounted after the last run never
 * saw an event.
 */
export function CommandCenterChatFooter({
  agentId,
  theme,
  openScreen,
}: PluginChatFooterItemProps) {
  const historyRpc = useRpc(listHistory);
  const typography = useHostTypography(theme);
  const font = (base: number) => scaledFont(base, typography);
  const [latest, setLatest] = useState<HistoryEntry | null>(null);

  const reload = useCallback(() => {
    historyRpc({})
      .then((result) => {
        const entry =
          result.entries.find((candidate) => candidate.targetAgentId === agentId) ?? null;
        setLatest(entry);
      })
      .catch(() => setLatest(null));
  }, [agentId, historyRpc]);

  useEffect(reload, [reload]);

  const onEvent = useCallback(
    (payload: { event: CommandEvent | null }) => {
      if (payload.event && payload.event.kind !== "provisioning") reload();
    },
    [reload],
  );
  useSubscription(eventsStream, {}, onEvent);

  if (!latest) return null;

  const tone = latest.ok ? theme.colors.statusSuccess : theme.colors.statusDanger;
  const verdict = latest.ok ? "succeeded" : "failed";

  return (
    <Pressable
      onPress={() =>
        openScreen({
          screenId: SCREEN_ID,
          params: toOpenScreenParams(screenParams("history")),
        })
      }
      accessibilityLabel={`Open the Command Center history; the last run “${latest.commandName}” ${verdict}`}
      style={[styles.row, { borderColor: theme.colors.border }]}
    >
      <View style={[styles.dot, { backgroundColor: tone }]} />
      <Text
        style={{ color: theme.colors.foreground, fontSize: font(11) }}
        numberOfLines={1}
      >
        Command Center · {latest.commandName}
      </Text>
      <Text style={{ color: tone, fontSize: font(10) }}>{latest.ok ? "ok" : "failed"}</Text>
      <Text style={{ color: theme.colors.foregroundMuted, fontSize: font(10) }}>
        {new Date(latest.at).toLocaleTimeString()}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    borderWidth: 1,
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
