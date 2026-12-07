import { z } from "zod";

/**
 * Caller-sent `params` of the per-agent panel (0.10.11, Paseo 0.20.0).
 *
 * Until 0.20 the panel simply read `(params as Record<string, string | undefined>).q`
 * out of the props the host happened to pass. Paseo 0.20 made panel params a
 * declared contract: `addAgentPanel({ params })` gives the host a schema to
 * validate the tab target with, and an open of the same panel + identity
 * updates `params` in place and bumps `revision` instead of adding a tab.
 *
 * `agentId` is host-enforced and is declared here as well on purpose: the
 * schema then validates a whole tab target whether the host hands it the extra
 * fields only or the complete record, so the agent the tab was opened for can
 * never be stripped by validation.
 */
export const agentPanelParams = z.object({
  /** Host-enforced agent scope; the panel cannot retarget itself. */
  agentId: z.string().min(1).optional(),
  /** Seed for the search box, sent by the "search for this agent" action. */
  q: z.string().max(512).optional(),
});

export type AgentPanelParams = z.infer<typeof agentPanelParams>;

/** The seed the box starts with and adopts again when a new one arrives. */
export function seedFromPanelParams(params: Readonly<AgentPanelParams>): string {
  return params.q ?? "";
}
