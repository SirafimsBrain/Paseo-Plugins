import { z } from "zod";

/**
 * Caller-sent params of the sessions panel (0.10.0, Paseo 0.20.0).
 *
 * The panel used to be one tab per workspace with its filter in another place.
 * 0.20 makes `params` a declared contract and `identity` the key that decides
 * which opens share a tab, so a provider can have a cleanup tab of its own:
 * `{ provider }` filters the list and names the tab, and opening the same
 * provider again retargets that tab instead of adding another.
 */
export const SESSIONS_PANEL_ID = "session-manager";

export const sessionsPanelParams = z.object({
  /** Provider id (`claude`, `codex`, …) to show; absent means every provider. */
  provider: z.string().min(1).max(64).optional(),
});

export type SessionsPanelParams = z.infer<typeof sessionsPanelParams>;

/** One tab per provider; the unfiltered list is its own tab. */
export function sessionsPanelIdentity(params: Readonly<SessionsPanelParams>): string {
  return params.provider ?? "all";
}

/** Tab title for a provider tab, so a row of session tabs is readable. */
export function sessionsPanelTitle(label: string | null | undefined, provider: string): string {
  const name = label && label.trim().length > 0 ? label.trim() : provider;
  return `Sessions · ${name}`;
}
