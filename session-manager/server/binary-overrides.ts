/**
 * Explicit executable paths per provider (0.14.0 `binaryPaths` setting).
 *
 * A host can have an unrelated program with the same name as an agent CLI
 * (opencode-rune installs `/usr/bin/opencode`). The automatic search already
 * validates candidates with `--version`, and this override lets the user pin
 * the exact absolute path of the CLI instead of relying on the search order.
 *
 * The map is keyed by provider id (`opencode`, `kilo`, `cline`, `kimi`, `pi`)
 * and filled by `index.server.ts` from the host-scoped settings document.
 */
const overrides = new Map<string, string>();

export function setBinaryOverrides(values: Record<string, string>): void {
  overrides.clear();
  for (const [id, value] of Object.entries(values)) {
    const trimmed = value.trim();
    if (id.length > 0 && trimmed.length > 0) overrides.set(id, trimmed);
  }
}

export function binaryOverrideFor(providerId: string): string | null {
  return overrides.get(providerId) ?? null;
}
