import { z } from "zod";

/**
 * The connection panel's params (1.5.0, Paseo 0.20.0).
 *
 * `params.connection` names one saved connection; the identity gives that
 * connection its own tab (and keeps the unfiltered list in another), so a user
 * who works across several machines can keep the sessions of two of them open
 * side by side. The panel never treats the param as a lock: the connection
 * tree stays whole, the named row is highlighted and moved to the top.
 */
export const REMOTE_PANEL_ID = "remote-control";

export const remotePanelParams = z.object({
  /** Id of the saved connection to focus; absent means the whole list. */
  connection: z.string().min(1).max(128).optional(),
});

export type RemotePanelParams = z.infer<typeof remotePanelParams>;

/** One tab per focused connection; the unfiltered list is its own tab. */
export function remotePanelIdentity(params: Readonly<RemotePanelParams>): string {
  return params.connection ?? "all";
}

/** Tab title for a connection tab, so a row of Remote tabs is readable. */
export function remotePanelTitle(name: string | null | undefined, connection: string): string {
  const label = name && name.trim().length > 0 ? name.trim() : connection;
  return `Remote · ${label}`;
}
