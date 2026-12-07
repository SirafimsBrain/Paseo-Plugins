import { z } from "zod";

/**
 * The workspace panel (0.19.0): the memory hosts beside an agent.
 *
 * Paseo 0.20.0 lets a workspace panel declare a `params` zod schema, an
 * `identity(params)` tab-coalescing key and a `minWidth`. The panel is opened
 * with `workspaceLayout.open({ panelId }, { placement: { type: "beside" } })`,
 * so it lands in the side pane next to the agent chat.
 *
 * `params.connection` narrows the tab to one saved memory host — that is what
 * an agent-context action opens — and it is also the tab identity, so two hosts
 * open as two tabs while re-opening the same host retargets one tab in place.
 */
export const HOSTS_PANEL_ID = "hosts";

/** The panel's static title, and the title a tab falls back to. */
export const HOSTS_PANEL_TITLE = "Memory Hosts";

/** Narrower than this and the connection cards lose their labels. */
export const HOSTS_PANEL_MIN_WIDTH = 320;

/**
 * Read-only, caller-sent panel params. Every field is a flat primitive, which
 * is what `PluginPanelTargetParams` requires so a tab target persists cleanly.
 * `{}` is valid on purpose: a panel whose schema rejects `{}` is left out of
 * the parameterless tab launchers.
 */
export const hostsPanelParams = z.object({
  connection: z
    .string()
    .min(1)
    .optional()
    .describe("Show only this saved memory host, by connection id."),
});

export type HostsPanelParams = z.infer<typeof hostsPanelParams>;

/**
 * One tab per saved host, plus one "all hosts" tab. Anything left out of the
 * key would act as a retargeting hint instead, so nothing is left out today.
 */
export function hostsPanelIdentity(params: Readonly<HostsPanelParams>): string {
  return params.connection ?? "all";
}

/**
 * The tab title: the focused host's name when a `connection` param is set and
 * the host is known, the static title otherwise (an unset param, or a host that
 * was removed after the tab was opened).
 */
export function hostsPanelTitle(connectionLabel: string | null | undefined): string {
  const label = connectionLabel?.trim();
  return label ? `Memory · ${label}` : HOSTS_PANEL_TITLE;
}
