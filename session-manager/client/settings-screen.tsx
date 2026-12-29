import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import {
  SettingsAction,
  SettingsInput,
  SettingsSection,
  SettingsSelect,
  SettingsSwitch,
} from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { Text } from "react-native";
import { PROVIDER_CATALOG } from "../shared/providers";
import {
  CLEANUP_DAY_OPTIONS,
  DEFAULT_SETTINGS,
  cleanupDaysOf,
  sessionManagerSettings,
} from "../shared/settings";

/**
 * Settings screens are host-owned: the values live in Paseo, the panel reads
 * them back through `useSettings`, and this screen is only the editor. Nothing
 * here can delete a session, so an unset or invalid document degrades to the
 * defaults instead of blocking the plugin.
 */
export function SessionManagerSettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(sessionManagerSettings);
  const [draft, setDraft] = useState(DEFAULT_SETTINGS);

  const revisionRef = useRef<string | null>(null);
  useEffect(() => {
    if (settings.status !== "ready") return;
    // Only adopt values that came from the host, never a half-finished edit.
    if (revisionRef.current === settings.revision) return;
    revisionRef.current = settings.revision;
    setDraft(settings.values);
  }, [settings]);

  const disabled = settings.status !== "ready" || settings.saving;

  const setProviderEnabled = (providerId: string, enabled: boolean) => {
    const current = draft.disabledProviders;
    const next = enabled
      ? current.filter((id) => id !== providerId)
      : current.includes(providerId)
        ? current
        : [...current, providerId];
    setDraft({ ...draft, disabledProviders: next });
  };

  const setProviderBinary = (providerId: string, text: string) => {
    const next = { ...draft.binaryPaths };
    const trimmed = text.trim();
    if (trimmed.length > 0) next[providerId] = trimmed;
    else delete next[providerId];
    setDraft({ ...draft, binaryPaths: next });
  };

  const inputKeyBase = settings.status === "ready" ? settings.revision : "draft";

  return (
    <>
      <SettingsSection
        title="Agent session cleanup"
        info="Session Manager never deletes without confirmation. These values only drive shortcuts, defaults, and the cleanup hint in the panel."
      >
        <SettingsSelect
          label="Cleanup reminder"
          hint="Highlights sessions older than this threshold, and pre-selects them on request."
          value={String(draft.cleanupDays)}
          options={CLEANUP_DAY_OPTIONS.map((option) => ({
            label: option.label,
            value: option.value,
          }))}
          disabled={disabled}
          onValueChange={(value) => setDraft({ ...draft, cleanupDays: cleanupDaysOf(value) })}
        />
        <SettingsSwitch
          label="Oldest sessions first"
          hint="Default order of the session list."
          value={draft.sortOldestFirst}
          disabled={disabled}
          onValueChange={(value) => setDraft({ ...draft, sortOldestFirst: value })}
        />
        <SettingsSwitch
          label="Pre-select export before delete"
          hint="The confirmation block still lets you turn it off for a single batch."
          value={draft.exportBeforeDelete}
          disabled={disabled}
          onValueChange={(value) => setDraft({ ...draft, exportBeforeDelete: value })}
        />
      </SettingsSection>
      <SettingsSection
        title="Agents under session-manager"
        info="Registered agents the plugin lists and cleans up. Turn an agent off to hide its sessions and block delete, export and compaction for it. The plugin never changes the agent's own files when it is off."
      >
        {PROVIDER_CATALOG.map((provider) => (
          <SettingsSwitch
            key={provider.id}
            label={provider.label}
            hint={`List and clean up ${provider.label} sessions.`}
            value={!draft.disabledProviders.includes(provider.id)}
            disabled={disabled}
            onValueChange={(value) => setProviderEnabled(provider.id, value)}
          />
        ))}
      </SettingsSection>
      <SettingsSection
        title="Agent CLI paths"
        info="Optional absolute path of each agent's executable. Leave a field empty to search PATH automatically; the plugin checks the version before use, so a same-named program is skipped on its own."
      >
        {PROVIDER_CATALOG.filter((provider) => provider.binary !== undefined).map((provider) => (
          <SettingsInput
            key={`${inputKeyBase}-${provider.id}`}
            label={`${provider.label} executable path`}
            hint={`Absolute path to the ${provider.binary} executable. Empty = automatic search (PATH, ~/.local/bin, version managers).`}
            initialValue={draft.binaryPaths[provider.id] ?? ""}
            placeholder="(automatic)"
            disabled={disabled}
            onChangeText={(text: string) => setProviderBinary(provider.id, text)}
          />
        ))}
      </SettingsSection>
      <SettingsSection title="Save settings">
        <SettingsAction
          label="Save"
          actionLabel={settings.saving ? "Saving..." : "Save"}
          disabled={disabled}
          onPress={() => {
            if (settings.status !== "ready") return;
            void settings.save(draft, settings.revision);
          }}
        />
        <SettingsAction
          label="Reset to defaults"
          actionLabel="Reset"
          disabled={disabled}
          onPress={() => {
            void settings.reset();
          }}
        />
        {settings.status === "error" ? (
          <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>
            {settings.error}
          </Text>
        ) : null}
        {settings.status === "invalid" ? (
          <Text style={{ color: theme.colors.statusWarning, fontSize: 12 }}>{settings.error}</Text>
        ) : null}
        {settings.saveError ? (
          <Text style={{ color: theme.colors.statusDanger, fontSize: 12 }}>{settings.saveError}</Text>
        ) : null}
      </SettingsSection>
    </>
  );
}
