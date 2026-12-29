/**
 * Catalog of the agent stores the plugin registers.
 *
 * Kept free of server imports so the client settings screen can render one
 * switch per agent without pulling `node:fs` or provider adapters into the
 * client bundle. `server/providers/registry.ts` must register the same ids;
 * `tests/opencode.test.ts` checks the catalog against the registry.
 *
 * `binary` names the CLI the agent uses, so the settings screen can offer an
 * explicit executable path for those agents (0.14.0). Providers that work from
 * files only have no `binary`.
 */
export interface ProviderCatalogEntry {
  id: string;
  label: string;
  binary?: string;
}

export const PROVIDER_CATALOG: readonly ProviderCatalogEntry[] = [
  { id: "cline", label: "Cline", binary: "cline" },
  { id: "opencode", label: "OpenCode", binary: "opencode" },
  { id: "kilo", label: "Kilo", binary: "kilo" },
  { id: "qwen-code", label: "Qwen Code" },
  { id: "kimi", label: "Kimi Code", binary: "kimi" },
  { id: "pi", label: "Pi", binary: "pi" },
  { id: "acpx", label: "acpx (ACP CLI)" },
];
