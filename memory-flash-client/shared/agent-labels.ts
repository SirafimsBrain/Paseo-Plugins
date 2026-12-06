/**
 * Per-agent opt-out label (0.18.1).
 *
 * `injectIntoAgents` is a host-wide switch. Some agents must be left without
 * the remote memory even so — a throwaway audit agent, a sandboxed experiment,
 * an agent whose MCP configuration another tool owns. Paseo hands every session
 * open the agent's labels (`request.labels`), so one label says "not this
 * agent".
 *
 * The key is exact — a typo must not switch remote memory off for everyone —
 * while the value accepts the spellings a human writes by hand.
 *
 * Kept in `shared/` because it is pure and used by both sides.
 */

/** Label key read by this plugin on a session open. */
export const OPT_OUT_LABEL = "memory-flash-client";

/** Values that mean "off" (case-insensitive, trimmed). */
const OPT_OUT_VALUES: readonly string[] = [
  "off",
  "false",
  "no",
  "0",
  "disable",
  "disabled",
  "none",
];

/**
 * True when the label set asks for this agent to be left without the remote
 * memory. Anything else — no label, an empty value, an unrelated string — reads
 * as "keep it on", so an unlabelled agent behaves exactly as before.
 */
export function labelsDisableMemory(
  labels: Readonly<Record<string, string>> | null | undefined,
): boolean {
  if (!labels) return false;
  const raw = labels[OPT_OUT_LABEL];
  if (typeof raw !== "string") return false;
  return OPT_OUT_VALUES.includes(raw.trim().toLowerCase());
}
