import { z } from "zod";

/**
 * The panel's identity and its caller-sent params (0.2.0, Paseo 0.20.0).
 *
 * Until 0.20 a workspace panel was one tab per workspace: the registry table
 * could only be looked at as a whole. 0.20 lets a panel declare a params
 * schema and an identity key, so the same table can be opened once per host —
 * `params.host` is a `serverId`, and the identity keeps one tab per host while
 * a repeated open updates the params in place instead of piling up tabs.
 */
export const HOST_SYNC_PANEL_ID = "host-sync";

export const hostSyncPanelParams = z.object({
  /** `serverId` of the host to focus; absent means the whole registry. */
  host: z.string().min(1).max(256).optional(),
});

export type HostSyncPanelParams = z.infer<typeof hostSyncPanelParams>;

/** One tab per focused host; the unfocused table is its own tab. */
export function hostSyncPanelIdentity(params: Readonly<HostSyncPanelParams>): string {
  return params.host ?? "all";
}

/** Tab title for a focused host, so a row of host tabs is readable. */
export function hostSyncPanelTitle(label: string | null | undefined, host: string): string {
  const name = label && label.trim().length > 0 ? label.trim() : host;
  return `${name} · host sync`;
}
