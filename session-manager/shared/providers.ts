/**
 * Catalog of the agent stores the plugin registers.
 *
 * Kept free of server imports so the client settings screen can render one
 * switch per agent without pulling `node:fs` or provider adapters into the
 * client bundle. `server/providers/registry.ts` must register the same ids;
 * `tests/opencode.test.ts` checks the catalog against the registry.
 */
export interface ProviderCatalogEntry {
  id: string;
  label: string;
}

export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  { id: "cline", label: "Cline" },
  { id: "opencode", label: "OpenCode" },
  { id: "kilo", label: "Kilo" },
  { id: "qwen-code", label: "Qwen Code" },
  { id: "kimi", label: "Kimi Code" },
  { id: "pi", label: "Pi" },
  { id: "acpx", label: "acpx (ACP CLI)" },
];
