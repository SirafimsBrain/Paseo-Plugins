import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type { RuntimeSettings, SearchService } from "../shared/contracts";
import { effectiveApiKey } from "../shared/api-key";

/**
 * Reads the plugin's persisted settings for the MCP server process.
 *
 * The MCP server is spawned by agent providers (outside the plugin
 * host), so it cannot receive settings through the SDK. It therefore
 * reads the same JSON file the host writes for `registerSettings`:
 * `$PASEO_HOME/plugins/bunny-search/settings.json`. Missing or invalid
 * files fall back to the schema defaults.
 *
 * Environment variables override the file, so the server also works
 * standalone (outside Paseo) — the same mechanism the reference
 * SearXNG MCP uses (`SEARXNG_BASE_URL` is honored for drop-in
 * compatibility).
 */

const DEFAULTS: RuntimeSettings = {
  searchService: "duckduckjs",
  duckduckjsEngine: "auto",
  proxyUrl: "",
  ddgsPythonPath: "",
  searxngBaseUrl: "http://127.0.0.1:8888/search",
  customBaseUrl: "",
  keenableBaseUrl: "",
  apiKey: "",
  timeoutMs: 20000,
  maxResults: 10,
  categories: "general,web",
  language: "",
  cacheTtlSeconds: 300,
};

/** The search service ids accepted in the file and in the environment. */
const SERVICES = [
  "duckduckjs",
  "ddgs",
  "searxng",
  "duckduckgo",
  "brave",
  "custom-json",
  "tavily",
  "exa",
  "kagi",
  "perplexity",
  "keenable",
] as const;

/** Services that carry their own API-key slot in `providerApiKeys` (0.14.1). */
const API_KEY_SERVICES: readonly SearchService[] = [
  "brave",
  "tavily",
  "exa",
  "kagi",
  "perplexity",
  "keenable",
  "custom-json",
];

/** The DuckDuckJS engine ids accepted in the file and in the environment. */
const DUCKDUCKJS_ENGINES = ["auto", "duckduckgo", "brave", "google", "mojeek", "yahoo"] as const;

function parseService(value: unknown): RuntimeSettings["searchService"] | undefined {
  return SERVICES.find((service) => service === value);
}

function parseEngine(value: unknown): RuntimeSettings["duckduckjsEngine"] | undefined {
  return DUCKDUCKJS_ENGINES.find((engine) => engine === value);
}

function settingsFilePath(): string {
  const configured = process.env.PASEO_HOME;
  const home =
    configured && configured.trim().length > 0 ? configured : path.join(os.homedir(), ".paseo");
  // Paseo 0.23.0 moves plugin data to `plugin-data/<id>`. Prefer the new
  // mirror when it exists, else keep reading the legacy one.
  const next = path.join(home, "plugin-data", "bunny-search", "settings.json");
  const legacy = path.join(home, "plugins", "bunny-search", "settings.json");
  return fs.existsSync(next) ? next : legacy;
}

function optionalString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim().length > 0 ? value : undefined;
}

function optionalInt(value: unknown, min: number, max: number): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

interface ParsedFile {
  values: Partial<RuntimeSettings>;
  /** Per-provider API-key slots (0.14.1); kept beside `values.apiKey` (legacy). */
  providerApiKeys: Partial<Record<SearchService, string>>;
}

function parseFile(filePath: string): ParsedFile {
  try {
    const raw: unknown = JSON.parse(fs.readFileSync(filePath, "utf-8"));
    if (typeof raw !== "object" || raw === null) return { values: {}, providerApiKeys: {} };
    const record = raw as Record<string, unknown>;
    // Accept both the host layout `{revision, values}` and a flat object.
    const values =
      typeof record.values === "object" && record.values !== null
        ? (record.values as Record<string, unknown>)
        : record;
    const parsed: Partial<RuntimeSettings> = {};
    const searchService = parseService(values.searchService);
    if (searchService) parsed.searchService = searchService;
    const duckduckjsEngine = parseEngine(values.duckduckjsEngine);
    if (duckduckjsEngine) parsed.duckduckjsEngine = duckduckjsEngine;
    if (typeof values.proxyUrl === "string") parsed.proxyUrl = values.proxyUrl.trim().slice(0, 512);
    if (typeof values.ddgsPythonPath === "string") {
      parsed.ddgsPythonPath = values.ddgsPythonPath.trim().slice(0, 512);
    }
    const searxngBaseUrl = optionalString(values.searxngBaseUrl);
    if (searxngBaseUrl) parsed.searxngBaseUrl = searxngBaseUrl.slice(0, 512);
    const customBaseUrl = optionalString(values.customBaseUrl);
    if (customBaseUrl) parsed.customBaseUrl = customBaseUrl.slice(0, 512);
    const keenableBaseUrl = optionalString(values.keenableBaseUrl);
    if (keenableBaseUrl) parsed.keenableBaseUrl = keenableBaseUrl.slice(0, 512);
    if (typeof values.apiKey === "string") parsed.apiKey = values.apiKey.slice(0, 512);
    // Per-provider slots (0.14.1): only known keyed services, string values.
    const providerApiKeys: Partial<Record<SearchService, string>> = {};
    if (typeof values.providerApiKeys === "object" && values.providerApiKeys !== null) {
      for (const [service, key] of Object.entries(values.providerApiKeys as Record<string, unknown>)) {
        if ((API_KEY_SERVICES as readonly string[]).includes(service) && typeof key === "string") {
          providerApiKeys[service as SearchService] = key.slice(0, 512);
        }
      }
    }
    const timeoutMs = optionalInt(values.timeoutMs, 1000, 60000);
    if (timeoutMs !== undefined) parsed.timeoutMs = timeoutMs;
    const maxResults = optionalInt(values.maxResults, 1, 30);
    if (maxResults !== undefined) parsed.maxResults = maxResults;
    const cacheTtlSeconds = optionalInt(values.cacheTtlSeconds, 0, 3600);
    if (cacheTtlSeconds !== undefined) parsed.cacheTtlSeconds = cacheTtlSeconds;
    const categories = optionalString(values.categories);
    if (categories) parsed.categories = categories.slice(0, 200);
    if (typeof values.language === "string") parsed.language = values.language.trim().slice(0, 20);
    return { values: parsed, providerApiKeys };
  } catch {
    return { values: {}, providerApiKeys: {} };
  }
}

/** Environment overrides (standalone use outside Paseo). */
function parseEnv(): Partial<RuntimeSettings> {
  const parsed: Partial<RuntimeSettings> = {};
  // `SEARXNG_BASE_URL` is honored for compatibility with the reference MCP.
  const baseUrl = optionalString(process.env.BUNNY_SEARCH_BASE_URL) ?? optionalString(process.env.SEARXNG_BASE_URL);
  if (baseUrl) parsed.searxngBaseUrl = baseUrl;
  const service = optionalString(process.env.BUNNY_SEARCH_PROVIDER);
  const parsedService = parseService(service);
  if (parsedService) parsed.searchService = parsedService;
  const engine = optionalString(process.env.BUNNY_SEARCH_DUCKDUCKJS_ENGINE);
  const parsedEngine = parseEngine(engine);
  if (parsedEngine) parsed.duckduckjsEngine = parsedEngine;
  const proxyUrl = optionalString(process.env.BUNNY_SEARCH_PROXY_URL);
  if (proxyUrl) parsed.proxyUrl = proxyUrl.slice(0, 512);
  const pythonPath = optionalString(process.env.BUNNY_SEARCH_PYTHON);
  if (pythonPath) parsed.ddgsPythonPath = pythonPath.slice(0, 512);
  const customUrl = optionalString(process.env.BUNNY_SEARCH_CUSTOM_URL);
  if (customUrl) parsed.customBaseUrl = customUrl;
  const keenableUrl = optionalString(process.env.BUNNY_SEARCH_KEENABLE_URL);
  if (keenableUrl) parsed.keenableBaseUrl = keenableUrl;
  // `KEENABLE_API_KEY` is the name Keenable's own SDKs/CLI read, so a
  // standalone MCP server picks up the same key with no extra config.
  const apiKey =
    optionalString(process.env.BUNNY_SEARCH_API_KEY) ??
    optionalString(process.env.KEENABLE_API_KEY);
  if (apiKey) parsed.apiKey = apiKey;
  const timeoutMs = process.env.BUNNY_SEARCH_TIMEOUT_MS
    ? optionalInt(Number(process.env.BUNNY_SEARCH_TIMEOUT_MS), 1000, 60000)
    : undefined;
  if (timeoutMs !== undefined) parsed.timeoutMs = timeoutMs;
  const maxResults = process.env.BUNNY_SEARCH_MAX_RESULTS
    ? optionalInt(Number(process.env.BUNNY_SEARCH_MAX_RESULTS), 1, 30)
    : undefined;
  if (maxResults !== undefined) parsed.maxResults = maxResults;
  const categories = optionalString(process.env.BUNNY_SEARCH_CATEGORIES);
  if (categories) parsed.categories = categories;
  const language = optionalString(process.env.BUNNY_SEARCH_LANGUAGE);
  if (language) parsed.language = language;
  const cacheTtlSeconds = process.env.BUNNY_SEARCH_CACHE_TTL_SECONDS
    ? optionalInt(Number(process.env.BUNNY_SEARCH_CACHE_TTL_SECONDS), 0, 3600)
    : undefined;
  if (cacheTtlSeconds !== undefined) parsed.cacheTtlSeconds = cacheTtlSeconds;
  return parsed;
}

/** Settings the MCP server process runs with: defaults ← file ← env. */
export function parseSettingsFile(filePath: string = settingsFilePath()): RuntimeSettings {
  const file = parseFile(filePath);
  const env = parseEnv();
  const merged: RuntimeSettings = {
    ...DEFAULTS,
    ...file.values,
    ...env,
  };
  // Effective key (0.14.1): an environment key wins (standalone override,
  // as before); otherwise the selected service's own slot, with the legacy
  // single field only while no slots exist — never another provider's key.
  merged.apiKey =
    env.apiKey ??
    effectiveApiKey({
      searchService: merged.searchService,
      apiKey: file.values.apiKey ?? "",
      providerApiKeys: file.providerApiKeys,
    });
  return merged;
}
