import { useCallback, useEffect, useState } from "react";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import {
  openExternalUrl,
  usePaseo,
  useRpc,
} from "@getpaseo/plugin/client";
import { Pressable, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { consoleUrl, vaultLock, vaultSetup, vaultUnlock } from "../shared/rpc";
import { useRemoteActivity } from "./use-activity";
import { openConsoleUrl } from "./open-console";

const SCREEN_ID = "remote-control";

export { SCREEN_ID };

export function RemoteControlScreen(
  props: PluginScreenProps & { onSelectDefaultSidebar?: () => void },
) {
  const { theme, onSelectDefaultSidebar } = props;
  // Stage 0.25.11 (G3): `/remote new` and the "New remote connection" item
  // open the screen with `action=new`; the console then starts on the
  // connection form instead of the Sessions list.
  const action = props.params?.action ?? "";
  // Stage 1.1.0: listening state, the console URL and the vault state arrive
  // through `remote-control.activity`; the screen no longer polls `state`.
  const activity = useRemoteActivity();
  const consoleUrlRpc = useRpc(consoleUrl);
  const vaultSetupRpc = useRpc(vaultSetup);
  const vaultUnlockRpc = useRpc(vaultUnlock);
  const vaultLockRpc = useRpc(vaultLock);
  const paseo = usePaseo();

  const listening = activity?.listening ?? false;
  const url = activity?.consoleUrl ?? null;
  const vault = activity?.vault ?? null;
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const open = useCallback(async () => {
    setMessage(null);
    setError(null);
    try {
      const result = await consoleUrlRpc({});
      if (!result.url) {
        setMessage("Console is not listening yet.");
        return;
      }
      const outcome = await openConsoleUrl(
        result.url,
        {
          openBrowser: props.navigation?.openBrowser,
          openExternal: (u) => openExternalUrl(u),
          listWorkspaceIds: async () => {
            try {
              const { entries } = await paseo.workspaces.list();
              return entries.map((entry: { id: string }) => entry.id);
            } catch {
              return [];
            }
          },
        },
        undefined,
        action.length > 0 ? { action } : {},
      );
      setMessage(
        outcome.via === "browser"
          ? "Opened in a Paseo browser tab."
          : "Opened in your external browser.",
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [consoleUrlRpc, props.navigation, paseo, action]);

  const [autoOpened, setAutoOpened] = useState(false);
  useEffect(() => {
    if (autoOpened) return;
    setAutoOpened(true);
    void open();
  }, [autoOpened, open]);

  const doUnlock = useCallback(async () => {
    if (password.length === 0) {
      setError("enter a master password first");
      return;
    }
    setError(null);
    setMessage(null);
    try {
      if (!vault?.initialized) {
        await vaultSetupRpc({ password });
      }
      const result = await vaultUnlockRpc({ password });
      if (!result.ok) setError("unlock failed");
      else setMessage(vault?.initialized ? "unlocked" : "vault set up and unlocked");
      setPassword("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [password, vault, vaultSetupRpc, vaultUnlockRpc]);

  const doLock = useCallback(async () => {
    setError(null);
    setMessage(null);
    try {
      await vaultLockRpc({});
      setMessage("locked");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }, [vaultLockRpc]);

  const fg = theme.colors.foreground;
  const muted = theme.colors.foregroundMuted;
  const accent = theme.colors.accent;

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Text style={{ color: fg, fontSize: 16, fontWeight: "600" }}>Remote Control</Text>
      <Text style={{ color: muted, fontSize: 13 }}>
        Console: {listening ? "listening" : "stopped"}
      </Text>
      {url ? <Text style={{ color: muted, fontSize: 12 }}>{url}</Text> : null}
      <Pressable onPress={open} style={[styles.button, { borderColor: accent }]}>
        <Text style={{ color: accent, fontSize: 13 }}>Open console</Text>
      </Pressable>
      {onSelectDefaultSidebar ? (
        <Pressable
          onPress={onSelectDefaultSidebar}
          style={[styles.button, { borderColor: muted }]}
        >
          <Text style={{ color: muted, fontSize: 13 }}>Show the default sidebar</Text>
        </Pressable>
      ) : null}

      <Text style={{ color: fg, fontSize: 14, fontWeight: "600", marginTop: 12 }}>Vault</Text>
      <Text style={{ color: muted, fontSize: 13 }}>
        {vault ? (vault.initialized ? (vault.unlocked ? "unlocked" : "locked") : "not initialized") : "…"}
        {vault?.initialized ? ` (${vault.entries} secrets)` : ""}
      </Text>
      <TextInput
        value={password}
        onChangeText={setPassword}
        placeholder="master password"
        secureTextEntry
        style={[styles.input, { color: fg, borderColor: muted }]}
      />
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Pressable onPress={doUnlock} style={[styles.button, { borderColor: accent }]}>
          <Text style={{ color: accent, fontSize: 13 }}>{vault?.initialized ? "Unlock" : "Setup"}</Text>
        </Pressable>
        <Pressable onPress={doLock} style={[styles.button, { borderColor: accent }]}>
          <Text style={{ color: accent, fontSize: 13 }}>Lock</Text>
        </Pressable>
      </View>
      {message ? <Text style={{ color: theme.colors.statusSuccess, fontSize: 12 }}>{message}</Text> : null}
      {error ? <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{error}</Text> : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, gap: 8 },
  button: { borderWidth: 1, borderRadius: 6, padding: 10, alignSelf: "flex-start" },
  input: { borderWidth: 1, borderRadius: 6, padding: 8, width: 240 },
});
