/**
 * Per-agent opt-out label (0.18.1).
 *
 * `injectIntoAgents` is a host-wide switch, and some agents must be left
 * without memory while the rest of the host keeps it: a throwaway audit agent,
 * a sandboxed experiment, an agent whose config another tool owns. Paseo hands
 * every session open the agent's labels (`request.labels`), so one label is
 * enough to say "not this agent".
 *
 * Accepted spellings of the value are deliberately generous — a human writes
 * these by hand in the app — but the key is exact: a typo must not silently
 * switch memory off for everyone.
 *
 * Kept in `shared/` because it is pure and has no Node or React dependencies.
 */

/** Label key read by this plugin on a session open. */
export const OPT_OUT_LABEL = "memory-flash";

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
 * True when the label set asks for this agent to be left without memory.
 *
 * Anything else — a missing label, an empty value, an unrelated string — reads
 * as "memory stays on", so the default behaviour of an unlabelled agent never
 * changes.
 */
export function labelsDisableMemory(
  labels: Readonly<Record<string, string>> | null | undefined,
): boolean {
  if (!labels) return false;
  const raw = labels[OPT_OUT_LABEL];
  if (typeof raw !== "string") return false;
  return OPT_OUT_VALUES.includes(raw.trim().toLowerCase());
}
