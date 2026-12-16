/**
 * Matching between the two host lists Paseo keeps.
 *
 * Paseo stores host information in two independent places:
 *
 *  1. The app's connection list (`@paseo:daemon-registry` in the Desktop
 *     app's local storage). This is what the app settings show, and what the
 *     client hook `useHosts()` exposes to a plugin.
 *  2. The daemon's host registry (`$PASEO_HOME/hosts.json`), read and written
 *     through the daemon's own API (`paseo.hosts.*`, `paseo host add|ls|rm`).
 *     This is the list the daemon — and therefore every agent tool such as
 *     `paseo_list_hosts` — routes calls through.
 *
 * Adding a host in the UI writes only to (1), so an agent sees nothing until
 * the same destination is registered in (2). This module turns both lists
 * into one row model so the panel can show the gap and act on it.
 *
 * The module is runtime-neutral: no React, no Node, no I/O. Everything that
 * touches the daemon lives in the client panel.
 */

/** Connection status of a host in the app's own list (`useHosts()`). */
export const UI_HOST_STATUSES = ["idle", "connecting", "online", "offline", "error"] as const;
export type UiHostStatus = (typeof UI_HOST_STATUSES)[number];

/** Connection status of a registration in the daemon's registry. */
export const DAEMON_HOST_STATUSES = ["error", "connecting", "online", "offline", "disabled"] as const;
export type DaemonHostStatus = (typeof DAEMON_HOST_STATUSES)[number];

/** A host as the Paseo app knows it (structure of `PluginHostSummary`). */
export interface UiHost {
  readonly serverId: string;
  readonly label: string;
  readonly status: UiHostStatus;
}

/**
 * A host as the daemon registry knows it. Mirrors the daemon's `HostSummary`
 * with the nested parts flattened, so the pure functions here stay free of
 * the protocol package.
 */
export interface DaemonHost {
  readonly registrationId: string;
  /** Known once the daemon has reached the destination at least once. */
  readonly serverId: string | null;
  readonly label: string | null;
  /** Connection scheme, e.g. `ssh`, `tcp`, `relay`. */
  readonly sourceId: string;
  /** The connection's own key: the `ssh://` target, or the relay name. */
  readonly sourceKey: string;
  readonly status: DaemonHostStatus;
  readonly enabled: boolean;
  readonly targetDescription: string;
  readonly error: string | null;
}

/**
 * - `synced` — present in both lists.
 * - `missing` — in the app list, not in the daemon registry: needs registration.
 * - `orphan` — in the daemon registry, not in the app list: can be removed.
 */
export type SyncState = "synced" | "missing" | "orphan";

/** How a UI host was paired with a registration. */
export type MatchReason = "serverId" | "sourceKey" | "label";

export interface SyncRow {
  /** Stable React key: the UI server id, or the registration id. */
  readonly key: string;
  readonly state: SyncState;
  /** Identity the agent needs: the UI `serverId`, else the registration's. */
  readonly serverId: string | null;
  readonly label: string;
  readonly uiHost: UiHost | null;
  readonly daemonHost: DaemonHost | null;
  readonly matchedBy: MatchReason | null;
}

export interface SyncSummary {
  readonly total: number;
  readonly synced: number;
  readonly missing: number;
  readonly orphan: number;
}

const STATE_ORDER: Record<SyncState, number> = {
  // Problems first: an unregistered host silently breaks agent tooling, and a
  // registry-only entry is the dead weight left behind by a removed host.
  missing: 0,
  orphan: 1,
  synced: 2,
};

/** Lowercase, dash-separated form of a label or connection key. */
export function slugify(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/**
 * The comparable identity behind a `serverId`.
 *
 * Host server ids are minted from the destination: `srv_build_box` for a host
 * added as `build-box` (`sourceKey: "build-box"`). Stripping the `srv` prefix
 * and normalizing punctuation is what lets a registration be paired with the
 * app's host even when the registration has not reached the destination yet
 * and therefore carries no `serverId` of its own.
 */
export function identityKey(serverId: string): string {
  return slugify(serverId.trim().replace(/^srv[-_]/i, ""));
}

/**
 * A first guess at the connection string for a host that exists only in the
 * app. The app list stores no target, so the panel offers this as an editable
 * prefill instead of registering a guessed target silently.
 *
 * The label comes first: Paseo mints opaque app server ids (`srv_tucfpevzZM9i`),
 * so deriving the ssh target from the id produced unreachable guesses such as
 * `ssh://tucfpevzzm9i` — the daemon then stayed `offline` with `serverId=null`
 * forever. The label is the name the user gave the host, and dots are kept so
 * `pbx.cloud31` stays a host name rather than `pbx-cloud31`.
 */
export function suggestConnection(host: UiHost): string {
  const label = host.label
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (label.length > 0) return `ssh://${label}`;
  const key = identityKey(host.serverId) || "host";
  return `ssh://${key}`;
}

/**
 * A matched registration the daemon route cannot use: disabled, or not online
 * (offline / connecting / error). The app can still list agents through its own
 * connection, so such a host looks alive in the panel while agent orchestration
 * fails with `host_unknown` / `host_offline`.
 */
export function registrationBroken(row: SyncRow): boolean {
  const host = row.daemonHost;
  if (row.state !== "synced" || host === null) return false;
  return !host.enabled || host.status !== "online";
}

function normalizedLabel(label: string | null): string {
  return label ? slugify(label) : "";
}

function rowLabel(uiHost: UiHost | null, daemonHost: DaemonHost | null): string {
  const fromUi = uiHost?.label.trim();
  if (fromUi) return fromUi;
  const fromDaemon = daemonHost?.label?.trim();
  if (fromDaemon) return fromDaemon;
  return daemonHost?.sourceKey ?? uiHost?.serverId ?? "host";
}

/**
 * Pairs the app's hosts with the daemon's registrations.
 *
 * A registration is used at most once, in order of decreasing confidence:
 * `serverId` (the daemon has met the destination), then the connection key
 * against the derived identity, then the label. Registrations left over are
 * `orphan` rows; UI hosts left over are `missing` rows.
 */
export function buildSyncRows(
  uiHosts: readonly UiHost[],
  daemonHosts: readonly DaemonHost[],
): SyncRow[] {
  const used = new Set<string>();

  const take = (predicate: (host: DaemonHost) => boolean): DaemonHost | null => {
    for (const host of daemonHosts) {
      if (used.has(host.registrationId)) continue;
      if (predicate(host)) {
        used.add(host.registrationId);
        return host;
      }
    }
    return null;
  };

  const rows: SyncRow[] = [];

  for (const uiHost of uiHosts) {
    let match = take((host) => host.serverId !== null && host.serverId === uiHost.serverId);
    let matchedBy: MatchReason | null = match ? "serverId" : null;

    if (!match) {
      const keys = new Set(
        [identityKey(uiHost.serverId), slugify(uiHost.serverId), slugify(uiHost.label)].filter(
          (key) => key.length > 0,
        ),
      );
      match = take((host) => keys.has(slugify(host.sourceKey)));
      if (match) matchedBy = "sourceKey";
    }

    if (!match) {
      const label = normalizedLabel(uiHost.label);
      if (label.length > 0) {
        match = take((host) => normalizedLabel(host.label) === label);
        if (match) matchedBy = "label";
      }
    }

    rows.push({
      key: uiHost.serverId,
      state: match ? "synced" : "missing",
      serverId: uiHost.serverId,
      label: rowLabel(uiHost, match),
      uiHost,
      daemonHost: match,
      matchedBy,
    });
  }

  for (const daemonHost of daemonHosts) {
    if (used.has(daemonHost.registrationId)) continue;
    rows.push({
      key: `registration:${daemonHost.registrationId}`,
      state: "orphan",
      serverId: daemonHost.serverId,
      label: rowLabel(null, daemonHost),
      uiHost: null,
      daemonHost,
      matchedBy: null,
    });
  }

  return rows.sort((left, right) => {
    const byState = STATE_ORDER[left.state] - STATE_ORDER[right.state];
    if (byState !== 0) return byState;
    return left.label.localeCompare(right.label);
  });
}

export function summarizeRows(rows: readonly SyncRow[]): SyncSummary {
  let synced = 0;
  let missing = 0;
  let orphan = 0;
  for (const row of rows) {
    if (row.state === "synced") synced += 1;
    else if (row.state === "missing") missing += 1;
    else orphan += 1;
  }
  return { total: rows.length, synced, missing, orphan };
}

/** One line describing what the panel should do with a row. */
export function describeRow(row: SyncRow): string {
  switch (row.state) {
    case "synced": {
      const base =
        row.matchedBy === "label"
          ? "Registered in the daemon registry (paired by label)"
          : "Registered in the daemon registry";
      if (registrationBroken(row) && row.daemonHost !== null) {
        const state = row.daemonHost.enabled ? row.daemonHost.status : "disabled";
        return `${base} — daemon route ${state} (${row.daemonHost.targetDescription}); agents cannot route tasks to this host`;
      }
      return base;
    }
    case "missing":
      return "In the Paseo UI only — agents cannot reach this host";
    case "orphan":
      return "In the daemon registry only — not in the Paseo UI";
  }
}

/** Short state badge text. */
export function stateBadge(row: SyncRow): string {
  switch (row.state) {
    case "synced":
      if (registrationBroken(row) && row.daemonHost !== null) {
        const state = row.daemonHost.enabled ? row.daemonHost.status : "disabled";
        return `Registered · ${state}`;
      }
      return "Registered";
    case "missing":
      return "Not registered";
    case "orphan":
      return "Registry only";
  }
}

/**
 * The serverId an agent must pass to `paseo_*` tools for this row, or null
 * when the host cannot receive orchestrated tasks.
 *
 * Only the daemon-reported serverId works for connected-host routing: it is
 * what `paseo_list_hosts` returns. The app-side id is not usable while the
 * daemon has not reached the host, an unregistered (`missing`) host has no
 * daemon route at all, and an offline/disabled registration cannot answer.
 */
export function orchestrationServerId(row: SyncRow): string | null {
  const daemon = row.daemonHost;
  if (daemon === null || !daemon.enabled || daemon.status !== "online") return null;
  return daemon.serverId;
}

/**
 * Whether the removal action applies: a registration that has no UI
 * counterpart (`orphan`), or a matched registration whose daemon route is
 * broken — removing it turns the row back into `missing`, so the host can be
 * registered again with the connection that actually reaches it.
 */
export function canRemove(row: SyncRow): boolean {
  return row.daemonHost !== null && (row.state === "orphan" || registrationBroken(row));
}

/** Whether the registration action applies. */
export function canRegister(row: SyncRow): boolean {
  return row.state === "missing" && row.uiHost !== null;
}
