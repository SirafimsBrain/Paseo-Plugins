import type { SearchService } from "./contracts";

/**
 * The API key in effect for the selected service (0.14.1).
 *
 * The provider's own slot wins — including an explicitly cleared "".
 * The legacy single `apiKey` field is only a migration fallback, and only
 * while no per-provider slots exist at all; once any slot exists, a
 * service without one has no key instead of inheriting whatever the
 * previously selected provider left in the legacy field.
 *
 * This lives in its own leaf module (only a type-only import from
 * `contracts`) so the standalone MCP server bundle can resolve the key
 * without pulling the plugin contracts/SDK runtime into it.
 */
export function effectiveApiKey(values: {
  searchService: SearchService;
  apiKey: string;
  providerApiKeys?: Partial<Record<SearchService, string>>;
}): string {
  const slots = values.providerApiKeys ?? {};
  if (Object.prototype.hasOwnProperty.call(slots, values.searchService)) {
    return slots[values.searchService] ?? "";
  }
  return Object.keys(slots).length === 0 ? values.apiKey : "";
}
