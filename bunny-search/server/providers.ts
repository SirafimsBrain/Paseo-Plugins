import type { RuntimeSettings, SearchRequest, SearchResponse, WebResult } from "../shared/contracts";
import {
  BraveEngine,
  DuckDuckGoEngine,
  GoogleEngine,
  MojeekEngine,
  YahooEngine,
} from "@overclockedsenku/duckduckjs";
import type {
  BaseSearchEngine,
  SearchOptions,
  SearchResult,
} from "@overclockedsenku/duckduckjs";
import { Agent, ProxyAgent, setGlobalDispatcher } from "undici";
import { checkDdgsAvailability, ddgsTextSearch } from "./ddgs-python";
import { clearSearchCache, readCachedSearch, searchCacheKey, writeCachedSearch } from "./search-cache";

/**
 * Search provider adapters for the bunny-search MCP server.
 *
 * Every adapter implements one interface: `search()` performs a real
 * web search and returns normalized results, `check()` answers "is
 * this service reachable and working right now" (the connection
 * test button). The default provider is SearXNG (ported from the
 * reference `searxng_mcp_server.py`); the other adapters make the
 * service selectable, per the plugin requirements.
 *
 * All HTTP goes through the global `fetch` (Node ≥ 18) with an
 * `AbortController` timeout — no runtime dependencies.
 */

/** User-Agent sent to search services (mirrors the reference MCP). */
export const USER_AGENT = "bunny-search-mcp/1.0 (+searxng)";

/** Browser-like UA for services that reject tool user-agents. */
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36";

/** Error thrown on any provider failure; `.message` is user/agent-friendly. */
export class SearchServiceError extends Error {}

/** Absolute URL of the service the adapter talks to (for status display). */
export function providerBaseUrl(settings: RuntimeSettings): string | null {
  switch (settings.searchService) {
    case "searxng":
      return settings.searxngBaseUrl;
    case "duckduckgo":
      return "https://html.duckduckgo.com/html/";
    case "brave":
      return "https://api.search.brave.com/res/v1/web/search";
    case "custom-json":
      return settings.customBaseUrl.length > 0 ? settings.customBaseUrl : null;
    case "duckduckjs":
      // Multi-engine: there is no single base URL to report.
      return null;
    case "ddgs":
      // A local Python interpreter, not a URL.
      return null;
    case "tavily":
      return TAVILY_URL;
    case "exa":
      return EXA_URL;
    case "kagi":
      return KAGI_URL;
    case "perplexity":
      return PERPLEXITY_URL;
    case "keenable":
      return keenableEndpoint(settings);
  }
}

/** The adapter interface shared by every provider. */
export interface SearchProvider {
  readonly id: RuntimeSettings["searchService"];
  search(request: SearchRequest, settings: RuntimeSettings): Promise<SearchResponse>;
  check(settings: RuntimeSettings): Promise<CheckResult>;
}

export interface CheckResult {
  ok: boolean;
  latencyMs: number | null;
  error: string | null;
}

// ---------------------------------------------------------------------------
// Shared HTTP helpers
// ---------------------------------------------------------------------------

interface FetchOutcome<T> {
  ok: boolean;
  latencyMs: number;
  value: T | null;
  error: string | null;
}

/**
 * POST with the configured timeout, JSON body and the same error mapping as
 * `timedGet`. Used by the API-key services added in 0.7.5 (Tavily, Exa,
 * Perplexity) whose endpoints only accept a JSON body.
 */
async function timedPost(
  url: string,
  settings: RuntimeSettings,
  headers: Record<string, string>,
  body: unknown,
  serviceLabel: string,
): Promise<FetchOutcome<Response>> {
  const startedAt = Date.now();
  const signal = AbortSignal.timeout(settings.timeoutMs);
  try {
    const response = await fetch(url, {
      method: "POST",
      signal,
      headers: { "User-Agent": USER_AGENT, "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
    });
    return { ok: true, latencyMs: Date.now() - startedAt, value: response, error: null };
  } catch (cause) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      value: null,
      error: friendlyNetworkError(cause, serviceLabel, url),
    };
  }
}

/**
 * GET with the configured timeout. Maps failures to friendly
 * messages the way the reference MCP does: HTTP status codes,
 * connection failures (refused / DNS) and invalid JSON each get
 * a distinct, actionable message.
 */
async function timedGet(
  url: string,
  settings: RuntimeSettings,
  headers: Record<string, string>,
  serviceLabel: string,
): Promise<FetchOutcome<Response>> {
  const startedAt = Date.now();
  // `AbortSignal.timeout` hands fetch an abort signal typed as the
  // global AbortSignal, so the call stays valid regardless of which
  // ambient declaration (@types/node / react-native) wins the merge
  // in this mixed client+server type program.
  const signal = AbortSignal.timeout(settings.timeoutMs);
  try {
    const response = await fetch(url, {
      signal,
      headers,
      redirect: "follow",
    });
    const latencyMs = Date.now() - startedAt;
    return { ok: true, latencyMs, value: response, error: null };
  } catch (cause) {
    const latencyMs = Date.now() - startedAt;
    return {
      ok: false,
      latencyMs,
      value: null,
      error: friendlyNetworkError(cause, serviceLabel, url),
    };
  }
}

function friendlyNetworkError(cause: unknown, serviceLabel: string, url: string): string {
  const reason =
    cause instanceof Error
      ? (cause as Error & { code?: string }).code ?? cause.message
      : String(cause);
  if (reason === "ABORT_ERR" || reason === "This operation was aborted") {
    return `${serviceLabel} did not respond within the configured timeout (see the timeout setting).`;
  }
  if (reason === "ECONNREFUSED") {
    return `Cannot connect to ${serviceLabel} (${url}): connection refused. Check that the service is running.`;
  }
  if (reason === "ENOTFOUND" || reason === "EAI_AGAIN") {
    return `Cannot resolve the host of ${serviceLabel} (${url}). Check the URL and your network.`;
  }
  return `Cannot connect to ${serviceLabel} (${url}): ${reason}.`;
}

function serviceLabel(settings: RuntimeSettings): string {
  switch (settings.searchService) {
    case "searxng":
      return "SearXNG";
    case "duckduckgo":
      return "DuckDuckGo";
    case "brave":
      return "Brave Search";
    case "custom-json":
      return "the custom search endpoint";
    case "duckduckjs":
      return "DuckDuckJS";
    case "ddgs":
      return "DDGS Python";
    case "tavily":
      return "Tavily";
    case "exa":
      return "Exa";
    case "kagi":
      return "Kagi Search";
    case "perplexity":
      return "Perplexity";
    case "keenable":
      return "Keenable";
  }
}

/** Appends query parameters to a base URL that may already carry a query string. */
function withQuery(base: string, params: Record<string, string>): string {
  const search = new URLSearchParams(params).toString();
  if (search.length === 0) return base;
  return `${base}${base.includes("?") ? "&" : "?"}${search}`;
}

/** Clamps the requested result count to the 1–30 band (SearXNG MCP convention). */
export function clampMaxResults(value: number): number {
  return Math.max(1, Math.min(30, Math.trunc(value) || 1));
}

// ---------------------------------------------------------------------------
// SearXNG (default provider — ported from searxng_mcp_server.py)
// ---------------------------------------------------------------------------

interface SearxngRawResult {
  title?: unknown;
  url?: unknown;
  content?: unknown;
  engines?: unknown;
}

interface SearxngRawResponse {
  query?: unknown;
  results?: unknown;
  answers?: unknown;
  suggestion?: unknown;
  suggestions?: unknown;
  corrections?: unknown;
}

function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((entry): entry is string => typeof entry === "string");
}

function searchSearxng(request: SearchRequest, settings: RuntimeSettings): Promise<SearchResponse> {
  const params: Record<string, string> = {
    q: request.query,
    format: "json",
  };
  const categories = request.categories ?? settings.categories;
  if (categories.length > 0) params.categories = categories;
  const language = request.language ?? settings.language;
  if (language.length > 0) params.language = language;
  const url = withQuery(settings.searxngBaseUrl, params);

  return timedGet(url, settings, { "User-Agent": USER_AGENT }, serviceLabel(settings)).then(
    (outcome): Promise<SearchResponse> => {
      if (!outcome.ok || outcome.value === null) {
        throw new SearchServiceError(outcome.error ?? "SearXNG request failed.");
      }
      const response = outcome.value;
      if (!response.ok) {
        throw new SearchServiceError(
          `SearXNG returned HTTP ${response.status} for query: ${request.query}`,
        );
      }
      let raw: SearxngRawResponse;
      return response
        .json()
        .then((parsed: unknown) => {
          raw = parsed as SearxngRawResponse;
          return normalizeSearxng(raw, request);
        })
        .catch((cause: unknown) => {
          throw new SearchServiceError(
            `SearXNG returned invalid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
          );
        });
    },
  );
}

function normalizeSearxng(raw: SearxngRawResponse, request: SearchRequest): SearchResponse {
  const results: WebResult[] = (Array.isArray(raw.results) ? (raw.results as SearxngRawResult[]) : [])
    .slice(0, clampMaxResults(request.maxResults))
    .map((entry) => ({
      title: typeof entry.title === "string" ? entry.title.trim() : "",
      url: typeof entry.url === "string" ? entry.url : "",
      content: typeof entry.content === "string" ? entry.content.trim().replace(/\s+/g, " ") : "",
      engines: asStringArray(entry.engines),
    }));
  const answers = asStringArray(raw.answers);
  // The reference MCP reads `suggestion` / `corrections`; live SearXNG
  // instances return `suggestions` (array) — accept all three.
  const suggestion =
    typeof raw.suggestion === "string" && raw.suggestion.length > 0
      ? raw.suggestion
      : (asStringArray(raw.suggestions)[0] ?? asStringArray(raw.corrections)[0]);
  return {
    query: typeof raw.query === "string" && raw.query.length > 0 ? raw.query : request.query,
    results,
    answers: answers.length > 0 ? answers : undefined,
    suggestion,
  };
}

function checkSearxng(settings: RuntimeSettings): Promise<CheckResult> {
  return searchSearxng({ query: "bunny-search connection test", maxResults: 1 }, settings)
    .then(() => ({ ok: true, latencyMs: null, error: null }))
    .catch((cause: unknown) => ({
      ok: false,
      latencyMs: null,
      error: cause instanceof Error ? cause.message : String(cause),
    }));
}

// ---------------------------------------------------------------------------
// DuckDuckGo (HTML endpoint, no API key)
// ---------------------------------------------------------------------------

const DDG_RESULT_RE =
  /<a[^>]*class="result__a"[^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gis;
const DDG_SNIPPET_RE = /<a[^>]*class="result__snippet"[^>]*>(.*?)<\/a>/gis;

function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

function stripTags(value: string): string {
  return value.replace(/<[^>]*>/g, "").trim();
}

/** Extracts the real target URL from a DuckDuckGo redirect link. */
function unwrapDdgUrl(href: string): string {
  try {
    const url = new URL(href, "https://duckduckgo.com");
    const target = url.searchParams.get("uddg");
    if (target) return target;
    return url.href;
  } catch {
    return href;
  }
}

function parseDdgHtml(html: string, maxResults: number): WebResult[] {
  const links: Array<{ url: string; title: string }> = [];
  for (const match of html.matchAll(DDG_RESULT_RE)) {
    links.push({
      url: unwrapDdgUrl(decodeHtmlEntities(match[1])),
      title: decodeHtmlEntities(stripTags(match[2])),
    });
  }
  const snippets: string[] = [];
  for (const match of html.matchAll(DDG_SNIPPET_RE)) {
    snippets.push(decodeHtmlEntities(stripTags(match[1])));
  }
  return links.slice(0, maxResults).map((link, index) => ({
    title: link.title.length > 0 ? link.title : "(no title)",
    url: link.url,
    content: snippets[index] ?? "",
  }));
}

function searchDuckDuckGo(request: SearchRequest, settings: RuntimeSettings): Promise<SearchResponse> {
  const url = withQuery("https://html.duckduckgo.com/html/", {
    q: request.query,
  });
  return timedGet(url, settings, { "User-Agent": BROWSER_UA }, serviceLabel(settings)).then(
    (outcome): Promise<SearchResponse> => {
      if (!outcome.ok || outcome.value === null) {
        throw new SearchServiceError(outcome.error ?? "DuckDuckGo request failed.");
      }
      const response = outcome.value;
      if (!response.ok) {
        throw new SearchServiceError(
          `DuckDuckGo returned HTTP ${response.status} for query: ${request.query}`,
        );
      }
      return response
        .text()
        .then((html) => ({
          query: request.query,
          results: parseDdgHtml(html, clampMaxResults(request.maxResults)),
        }))
        .catch((cause: unknown) => {
          throw new SearchServiceError(
            `DuckDuckGo returned an unreadable page: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          );
        });
    },
  );
}

function checkDuckDuckGo(settings: RuntimeSettings): Promise<CheckResult> {
  return searchDuckDuckGo({ query: "bunny search connection test", maxResults: 1 }, settings)
    .then(() => ({ ok: true, latencyMs: null, error: null }))
    .catch((cause: unknown) => ({
      ok: false,
      latencyMs: null,
      error: cause instanceof Error ? cause.message : String(cause),
    }));
}

// ---------------------------------------------------------------------------
// Brave Search (API key)
// ---------------------------------------------------------------------------

interface BraveRawResponse {
  web?: { results?: Array<{ title?: unknown; url?: unknown; description?: unknown }> };
}

function searchBrave(request: SearchRequest, settings: RuntimeSettings): Promise<SearchResponse> {
  if (settings.apiKey.length === 0) {
    return Promise.reject(
      new SearchServiceError(
        "Brave Search needs an API key — set it in Bunny Search settings (Settings → Plugins → Bunny Search).",
      ),
    );
  }
  const params: Record<string, string> = {
    q: request.query,
    count: String(clampMaxResults(request.maxResults)),
  };
  if ((request.language ?? settings.language).length > 0) {
    params.search_lang = request.language ?? settings.language;
  }
  const url = withQuery("https://api.search.brave.com/res/v1/web/search", params);
  return timedGet(
    url,
    settings,
    { "User-Agent": USER_AGENT, "X-Subscription-Token": settings.apiKey },
    serviceLabel(settings),
  ).then((outcome): Promise<SearchResponse> => {
    if (!outcome.ok || outcome.value === null) {
      throw new SearchServiceError(outcome.error ?? "Brave Search request failed.");
    }
    const response = outcome.value;
    if (response.status === 401 || response.status === 403) {
      throw new SearchServiceError(
        `Brave Search rejected the API key (HTTP ${response.status}). Check the key in Bunny Search settings.`,
      );
    }
    if (!response.ok) {
      throw new SearchServiceError(
        `Brave Search returned HTTP ${response.status} for query: ${request.query}`,
      );
    }
    return response
      .json()
      .then((parsed: unknown) => {
        const raw = parsed as BraveRawResponse;
        return {
          query: request.query,
          results: (raw.web?.results ?? []).map((entry) => ({
            title: typeof entry.title === "string" ? entry.title : "(no title)",
            url: typeof entry.url === "string" ? entry.url : "",
            content: typeof entry.description === "string" ? entry.description : "",
          })),
        };
      })
      .catch((cause: unknown) => {
        throw new SearchServiceError(
          `Brave Search returned invalid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
        );
      });
  });
}

function checkBrave(settings: RuntimeSettings): Promise<CheckResult> {
  return searchBrave({ query: "bunny search connection test", maxResults: 1 }, settings)
    .then(() => ({ ok: true, latencyMs: null, error: null }))
    .catch((cause: unknown) => ({
      ok: false,
      latencyMs: null,
      error: cause instanceof Error ? cause.message : String(cause),
    }));
}

// ---------------------------------------------------------------------------
// Custom JSON endpoint (any JSON search API)
// ---------------------------------------------------------------------------

/**
 * Builds the request URL for the custom-json provider: `{query}`
 * placeholders in the configured URL are replaced (URL-encoded);
 * without a placeholder the query is appended as `q`.
 */
function customUrl(settings: RuntimeSettings, query: string): string {
  const template = settings.customBaseUrl;
  if (template.includes("{query}")) {
    return template.replaceAll("{query}", encodeURIComponent(query));
  }
  return withQuery(template, { q: query });
}

/** Heuristic field mapping: accepts the common key spellings of JSON search APIs. */
function pickField(entry: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = entry[key];
    if (typeof value === "string" && value.trim().length > 0) return value.trim();
  }
  return "";
}

function extractResults(payload: unknown): Record<string, unknown>[] {
  if (Array.isArray(payload)) return payload.filter(isRecord);
  if (isRecord(payload)) {
    for (const key of ["results", "data", "items", "web"]) {
      const value = payload[key];
      if (Array.isArray(value)) return value.filter(isRecord);
      if (isRecord(value)) {
        for (const nested of ["results", "data", "items"]) {
          if (Array.isArray(value[nested])) return value[nested].filter(isRecord);
        }
      }
    }
  }
  return [];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function searchCustomJson(request: SearchRequest, settings: RuntimeSettings): Promise<SearchResponse> {
  if (settings.customBaseUrl.length === 0) {
    return Promise.reject(
      new SearchServiceError(
        "Custom search endpoint URL is empty — set it in Bunny Search settings.",
      ),
    );
  }
  const url = customUrl(settings, request.query);
  const headers: Record<string, string> = { "User-Agent": USER_AGENT };
  if (settings.apiKey.length > 0) headers.Authorization = `Bearer ${settings.apiKey}`;
  return timedGet(url, settings, headers, serviceLabel(settings)).then(
    (outcome): Promise<SearchResponse> => {
      if (!outcome.ok || outcome.value === null) {
        throw new SearchServiceError(outcome.error ?? "Custom search endpoint request failed.");
      }
      const response = outcome.value;
      if (!response.ok) {
        throw new SearchServiceError(
          `Custom search endpoint returned HTTP ${response.status} for query: ${request.query}`,
        );
      }
      return response
        .json()
        .then((parsed: unknown) => ({
          query: request.query,
          results: extractResults(parsed)
            .slice(0, clampMaxResults(request.maxResults))
            .map((entry) => ({
              title: pickField(entry, ["title", "name", "heading"]) || "(no title)",
              url: pickField(entry, ["url", "link", "href"]),
              content: pickField(entry, ["content", "snippet", "description", "body", "text"]),
            })),
        }))
        .catch((cause: unknown) => {
          throw new SearchServiceError(
            `Custom search endpoint returned invalid JSON: ${
              cause instanceof Error ? cause.message : String(cause)
            }`,
          );
        });
    },
  );
}

function checkCustomJson(settings: RuntimeSettings): Promise<CheckResult> {
  return searchCustomJson({ query: "test", maxResults: 1 }, settings)
    .then(() => ({ ok: true, latencyMs: null, error: null }))
    .catch((cause: unknown) => ({
      ok: false,
      latencyMs: null,
      error: cause instanceof Error ? cause.message : String(cause),
    }));
}

// ---------------------------------------------------------------------------
// DuckDuckJS (default provider — multi-engine meta-search library)
// ---------------------------------------------------------------------------

/** Engine ids accepted by the `duckduckjsEngine` setting. */
type DuckduckjsEngineId = RuntimeSettings["duckduckjsEngine"];

/** Concrete DuckDuckJS engines (the "auto" mode walks this order). */
const DUCKDUCKJS_ENGINES: Record<Exclude<DuckduckjsEngineId, "auto">, () => BaseSearchEngine> = {
  duckduckgo: () => new DuckDuckGoEngine(),
  brave: () => new BraveEngine(),
  google: () => new GoogleEngine(),
  mojeek: () => new MojeekEngine(),
  yahoo: () => new YahooEngine(),
};

/** Fallback order for "auto": first engine with results wins. */
const DUCKDUCKJS_AUTO_ORDER: Array<Exclude<DuckduckjsEngineId, "auto">> = [
  "duckduckgo",
  "brave",
  "google",
  "mojeek",
  "yahoo",
];

/**
 * Proxy routing for DuckDuckJS requests. The engines call undici's
 * `fetch`, so the proxy is applied through undici's global dispatcher —
 * a process-wide switch. The last applied value is remembered so a
 * cleared setting restores a direct connection on the next search.
 */
let appliedProxyUrl: string | null = null;

export function applyProxyUrl(proxyUrl: string): void {
  const proxy = proxyUrl.trim();
  if (proxy === (appliedProxyUrl ?? "")) return;
  if (proxy.length === 0) {
    setGlobalDispatcher(new Agent());
    appliedProxyUrl = null;
    return;
  }
  let parsed: URL;
  try {
    parsed = new URL(proxy);
  } catch {
    throw new SearchServiceError(
      `Invalid proxy URL "${proxy}": expected an absolute URL like http://127.0.0.1:8080.`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new SearchServiceError(
      `Unsupported proxy protocol "${parsed.protocol}" in "${proxy}": DuckDuckJS accepts http(s) proxies only.`,
    );
  }
  setGlobalDispatcher(new ProxyAgent(proxy));
  appliedProxyUrl = proxy;
}

/**
 * Maps the language setting ("ru", "uk-UA", …) to the `ll-ll` region
 * convention shared by DuckDuckJS and the Python ddgs library
 * ("ru-ru", "uk-ua").
 */
function languageToRegion(request: SearchRequest, settings: RuntimeSettings): string | undefined {
  const language = (request.language ?? settings.language).trim();
  if (language.length === 0) return undefined;
  if (/^[a-z]{2}$/i.test(language)) {
    const lower = language.toLowerCase();
    return `${lower}-${lower}`;
  }
  return language.toLowerCase();
}

/**
 * Races a DuckDuckJS engine call against the configured timeout.
 * The library has no abort support, so a timed-out request is
 * abandoned (its late settlement is ignored by the race).
 */
function withEngineTimeout<T>(
  promise: Promise<T>,
  timeoutMs: number,
  label: string,
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () =>
        reject(
          new SearchServiceError(
            `${label} did not respond within the configured timeout (see the timeout setting).`,
          ),
        ),
      timeoutMs,
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (cause: unknown) => {
        clearTimeout(timer);
        reject(cause);
      },
    );
  });
}

/** Normalizes DuckDuckJS text results into the shared result shape. */
function normalizeDuckduckjs(
  results: SearchResult[],
  engineName: string,
  maxResults: number,
): WebResult[] {
  return results
    .filter((entry): entry is Extract<SearchResult, { type: "text" }> => entry.type === "text")
    .slice(0, clampMaxResults(maxResults))
    .map((entry) => ({
      title: entry.title.trim().length > 0 ? entry.title.trim() : "(no title)",
      url: entry.href,
      content: entry.body.trim().replace(/\s+/g, " "),
      engines: [engineName],
    }));
}

/**
 * Searches through the DuckDuckJS library (default provider).
 *
 * "auto" walks the engine order and returns the first non-empty
 * answer, collecting per-engine failures so a rate-limited engine
 * does not fail the whole search; a pinned engine returns whatever
 * it produces and surfaces its error directly.
 */
async function searchDuckduckjs(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  applyProxyUrl(settings.proxyUrl);
  const pinned = settings.duckduckjsEngine !== "auto";
  const order: Array<Exclude<DuckduckjsEngineId, "auto">> = pinned
    ? [settings.duckduckjsEngine as Exclude<DuckduckjsEngineId, "auto">]
    : DUCKDUCKJS_AUTO_ORDER;
  const region = languageToRegion(request, settings);
  const options: SearchOptions | undefined = region ? { region } : undefined;
  const failures: string[] = [];

  for (const id of order) {
    const label = `DuckDuckJS (${DUCKDUCKJS_ENGINES[id]().name})`;
    try {
      const engine = DUCKDUCKJS_ENGINES[id]();
      const raw = await withEngineTimeout(
        engine.search(request.query, options),
        settings.timeoutMs,
        label,
      );
      const results = normalizeDuckduckjs(raw, engine.name, request.maxResults);
      if (results.length > 0 || pinned) {
        return { query: request.query, results };
      }
      // "auto" + empty answer: try the next engine.
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (pinned) throw new SearchServiceError(`${label} failed: ${message}`);
      failures.push(`${label}: ${message}`);
    }
  }

  if (failures.length >= order.length) {
    throw new SearchServiceError(`DuckDuckJS: all engines failed — ${failures.join("; ")}`);
  }
  return { query: request.query, results: [] };
}

function checkDuckduckjs(settings: RuntimeSettings): Promise<CheckResult> {
  return searchDuckduckjs({ query: "bunny-search connection test", maxResults: 3 }, settings)
    .then((response) =>
      response.results.length > 0
        ? { ok: true, latencyMs: null, error: null }
        : {
            ok: false,
            latencyMs: null,
            error:
              "DuckDuckJS engines answered but returned no results — the search services may be rate-limiting anonymous requests.",
          },
    )
    .catch((cause: unknown) => ({
      ok: false,
      latencyMs: null,
      error: cause instanceof Error ? cause.message : String(cause),
    }));
}

// ---------------------------------------------------------------------------
// DDGS Python (stage 2 — user-installed PyPI ddgs library, subprocess)
// ---------------------------------------------------------------------------

/** Normalizes ddgs `text()` records ({title, href, body}) into the shared shape. */
function normalizeDdgs(
  raw: Array<{ title?: unknown; href?: unknown; body?: unknown }>,
  maxResults: number,
): WebResult[] {
  return raw
    .slice(0, clampMaxResults(maxResults))
    .map((entry) => ({
      title:
        typeof entry.title === "string" && entry.title.trim().length > 0
          ? entry.title.trim()
          : "(no title)",
      url: typeof entry.href === "string" ? entry.href : "",
      content: typeof entry.body === "string" ? entry.body.trim().replace(/\s+/g, " ") : "",
    }));
}

async function searchDdgs(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const region = languageToRegion(request, settings) ?? "";
  try {
    const raw = await ddgsTextSearch(
      {
        query: request.query,
        maxResults: clampMaxResults(request.maxResults),
        region,
        proxy: settings.proxyUrl.trim(),
        timeoutMs: settings.timeoutMs,
      },
      settings.ddgsPythonPath,
    );
    return { query: request.query, results: normalizeDdgs(raw, request.maxResults) };
  } catch (cause) {
    const message = cause instanceof Error ? cause.message : String(cause);
    throw new SearchServiceError(message);
  }
}

async function checkDdgs(settings: RuntimeSettings): Promise<CheckResult> {
  // Availability first: a missing library must produce the actionable
  // "install it yourself" error rather than a confusing search failure.
  const availability = await checkDdgsAvailability(settings.ddgsPythonPath);
  if (!availability.ok) {
    return { ok: false, latencyMs: null, error: availability.error };
  }
  const result = await searchDdgs(
    { query: "bunny-search connection test", maxResults: 3 },
    settings,
  )
    .then((response) =>
      response.results.length > 0
        ? { ok: true, latencyMs: null, error: null }
        : {
            ok: false,
            latencyMs: null,
            error:
              "DDGS Python answered but returned no results — the search services may be rate-limiting anonymous requests.",
          },
    )
    .catch((cause: unknown) => ({
      ok: false,
      latencyMs: null,
      error: cause instanceof Error ? cause.message : String(cause),
    }));
  return result;
}

// ---------------------------------------------------------------------------
// Tavily, Exa, Kagi, Perplexity (API-key services, 0.7.5)
//
// Four more adapters behind the same interface as the built-in ones. The one
// API-key field is sent the way each vendor expects it, because only one service
// is active at a time; a missing key fails with the same actionable message the
// Brave adapter uses instead of a bare 401.
// ---------------------------------------------------------------------------

const TAVILY_URL = "https://api.tavily.com/search";
const EXA_URL = "https://api.exa.ai/search";
const KAGI_URL = "https://kagi.com/api/v0/search";
const PERPLEXITY_URL = "https://api.perplexity.ai/chat/completions";

function missingKey(label: string): SearchServiceError {
  return new SearchServiceError(
    `${label} needs an API key — set it in Bunny Search settings (Settings → Plugins → Bunny Search).`,
  );
}

function keyRejected(label: string, status: number): SearchServiceError {
  return new SearchServiceError(
    `${label} rejected the API key (HTTP ${status}). Check the key in Bunny Search settings.`,
  );
}

/**
 * Checks the transport and the status code, then parses the body. A 401/403 is
 * reported as a key problem, because that is the only thing it can mean for a
 * keyed service.
 */
async function readJsonBody(
  outcome: FetchOutcome<Response>,
  label: string,
  query: string,
): Promise<unknown> {
  if (!outcome.ok || outcome.value === null) {
    throw new SearchServiceError(outcome.error ?? `${label} request failed.`);
  }
  const response = outcome.value;
  if (response.status === 401 || response.status === 403) throw keyRejected(label, response.status);
  if (!response.ok) {
    throw new SearchServiceError(
      `${label} returned HTTP ${response.status} for query: ${query}`,
    );
  }
  try {
    return await response.json();
  } catch (cause) {
    throw new SearchServiceError(
      `${label} returned invalid JSON: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ") : "";
}

async function searchTavily(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const key = settings.apiKey.trim();
  if (key.length === 0) throw missingKey("Tavily");
  const outcome = await timedPost(
    TAVILY_URL,
    settings,
    { Authorization: `Bearer ${key}` },
    {
      query: request.query,
      max_results: clampMaxResults(request.maxResults),
      search_depth: "basic",
    },
    "Tavily",
  );
  const parsed = await readJsonBody(outcome, "Tavily", request.query);
  const results = isRecord(parsed) && Array.isArray(parsed["results"]) ? parsed["results"] : [];
  return {
    query: request.query,
    results: results.filter(isRecord).map((entry) => ({
      title: text(entry["title"]) || "(no title)",
      url: text(entry["url"]),
      content: text(entry["content"]),
    })),
  };
}

async function searchExa(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const key = settings.apiKey.trim();
  if (key.length === 0) throw missingKey("Exa");
  const outcome = await timedPost(
    EXA_URL,
    settings,
    { "x-api-key": key },
    {
      query: request.query,
      numResults: clampMaxResults(request.maxResults),
      contents: { text: { maxCharacters: 1000 } },
    },
    "Exa",
  );
  const parsed = await readJsonBody(outcome, "Exa", request.query);
  const results = isRecord(parsed) && Array.isArray(parsed["results"]) ? parsed["results"] : [];
  return {
    query: request.query,
    results: results.filter(isRecord).map((entry) => ({
      title: text(entry["title"]) || "(no title)",
      url: text(entry["url"]),
      // Exa returns the page text rather than a snippet; the formatter caps it.
      content: text(entry["text"] ?? entry["summary"]),
      engines: ["Exa"],
    })),
  };
}

async function searchKagi(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const key = settings.apiKey.trim();
  if (key.length === 0) throw missingKey("Kagi Search");
  const url = withQuery(KAGI_URL, {
    q: request.query,
    limit: String(clampMaxResults(request.maxResults)),
  });
  const outcome = await timedGet(
    url,
    settings,
    { "User-Agent": USER_AGENT, Authorization: `Bot ${key}` },
    "Kagi Search",
  );
  const parsed = await readJsonBody(outcome, "Kagi Search", request.query);
  const data = isRecord(parsed) && Array.isArray(parsed["data"]) ? parsed["data"] : [];
  return {
    query: request.query,
    // `t: 0` marks a search result; `t: 1` entries are related searches.
    results: data
      .filter(isRecord)
      .filter((entry) => entry["t"] === 0)
      .map((entry) => ({
        title: text(entry["title"]) || "(no title)",
        url: text(entry["url"]),
        content: text(entry["snippet"]),
      })),
  };
}

async function searchPerplexity(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const key = settings.apiKey.trim();
  if (key.length === 0) throw missingKey("Perplexity");
  const outcome = await timedPost(
    PERPLEXITY_URL,
    settings,
    { Authorization: `Bearer ${key}` },
    {
      model: "sonar",
      messages: [{ role: "user", content: request.query }],
      max_tokens: 600,
    },
    "Perplexity",
  );
  const parsed = await readJsonBody(outcome, "Perplexity", request.query);
  const record = isRecord(parsed) ? parsed : {};
  const choices = Array.isArray(record["choices"]) ? record["choices"] : [];
  const first = choices.filter(isRecord)[0];
  const message = first && isRecord(first["message"]) ? first["message"] : null;
  const answer = text(message?.["content"]);

  const searchResults = Array.isArray(record["search_results"])
    ? record["search_results"].filter(isRecord)
    : [];
  const citations = Array.isArray(record["citations"])
    ? record["citations"].filter((entry): entry is string => typeof entry === "string")
    : [];

  const results: WebResult[] = searchResults.map((entry) => ({
    title: text(entry["title"]) || text(entry["url"]),
    url: text(entry["url"]),
    content: text(entry["date"]),
    engines: ["Perplexity"],
  }));
  for (const url of citations) {
    if (results.some((entry) => entry.url === url)) continue;
    results.push({ title: hostOf(url), url, content: "", engines: ["Perplexity"] });
  }

  return {
    query: request.query,
    results: results.slice(0, clampMaxResults(request.maxResults)),
    answers: answer.length > 0 ? [answer] : undefined,
  };
}

/** Host name of a URL, used as the title of a bare citation. */
function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

function checkKeyed(
  label: string,
  search: (request: SearchRequest, settings: RuntimeSettings) => Promise<SearchResponse>,
): (settings: RuntimeSettings) => Promise<CheckResult> {
  return (settings) =>
    search({ query: "bunny search connection test", maxResults: 1 }, settings)
      .then(() => ({ ok: true, latencyMs: null, error: null }))
      .catch((cause: unknown) => ({
        ok: false,
        latencyMs: null,
        error: cause instanceof Error ? cause.message : String(cause),
      }));
}

const checkTavily = checkKeyed("Tavily", searchTavily);
const checkExa = checkKeyed("Exa", searchExa);
const checkKagi = checkKeyed("Kagi Search", searchKagi);
const checkPerplexity = checkKeyed("Perplexity", searchPerplexity);

// ---------------------------------------------------------------------------
// Keenable (remote MCP search server, 0.14.0)
//
// Keenable is itself an MCP server: bunny-search acts as its client over
// streamable HTTP and calls the `search_web_pages` tool, asking for
// `output_format: "json"` so the tool result parses back into ranked
// title/url/snippet rows. The endpoint follows Keenable's documented
// access methods (https://docs.keenable.ai/mcp-server):
//   - with an API key  -> POST https://api.keenable.ai/mcp          (X-API-Key)
//   - without a key    -> POST https://api.keenable.ai/mcp-public   (keyless,
//     no OAuth discovery, so a headless server process never stalls on a
//     browser sign-in prompt)
// A configured `keenableBaseUrl` overrides both. The key may also come
// from the `KEENABLE_API_KEY` environment variable (the name Keenable's
// own SDKs read) when the settings field is empty.
// ---------------------------------------------------------------------------

export const KEENABLE_MCP_URL = "https://api.keenable.ai/mcp";
export const KEENABLE_MCP_PUBLIC_URL = "https://api.keenable.ai/mcp-public";

/** The Keenable API key in effect: settings field first, then the environment. */
export function keenableApiKey(settings: RuntimeSettings): string {
  const fromSettings = settings.apiKey.trim();
  if (fromSettings.length > 0) return fromSettings;
  return typeof process !== "undefined" ? (process.env.KEENABLE_API_KEY?.trim() ?? "") : "";
}

/** Keenable MCP endpoint for these settings (override wins over the defaults). */
export function keenableEndpoint(settings: RuntimeSettings): string {
  const override = settings.keenableBaseUrl.trim();
  if (override.length > 0) return override;
  return keenableApiKey(settings).length > 0 ? KEENABLE_MCP_URL : KEENABLE_MCP_PUBLIC_URL;
}

interface KeenableRpcOutcome {
  result: Record<string, unknown>;
  sessionId: string | null;
}

/**
 * Parses one JSON-RPC message out of an MCP HTTP response body. Streamable
 * HTTP servers answer either with plain JSON or with an SSE stream of
 * `data:` lines; both shapes are accepted, and with SSE the message whose
 * `id` matches the request wins.
 */
function parseKeenableRpcBody(body: string, id: number): Record<string, unknown> {
  const messages: Array<Record<string, unknown>> = [];
  const tryParse = (chunk: string): void => {
    try {
      const parsed: unknown = JSON.parse(chunk);
      if (isRecord(parsed)) messages.push(parsed);
    } catch {
      // Not JSON — skipped; SSE framing lines land here too.
    }
  };
  tryParse(body.trim());
  if (messages.length === 0) {
    for (const line of body.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed.startsWith("data:")) tryParse(trimmed.slice("data:".length).trim());
    }
  }
  const message =
    messages.find((entry) => entry["id"] === id) ?? messages[messages.length - 1];
  if (!message) {
    throw new SearchServiceError("Keenable MCP returned an unreadable response (no JSON-RPC message).");
  }
  return message;
}

/** One JSON-RPC round trip to the Keenable MCP endpoint. */
async function keenableRpc(
  settings: RuntimeSettings,
  endpoint: string,
  headers: Record<string, string>,
  payload: Record<string, unknown>,
  sessionId: string | null,
): Promise<KeenableRpcOutcome> {
  const outcome = await timedPost(
    endpoint,
    settings,
    {
      Accept: "application/json, text/event-stream",
      ...(sessionId ? { "Mcp-Session-Id": sessionId } : {}),
      ...headers,
    },
    payload,
    "Keenable MCP",
  );
  if (!outcome.ok || outcome.value === null) {
    throw new SearchServiceError(
      outcome.error ?? "Keenable MCP request failed.",
    );
  }
  const response = outcome.value;
  const hasKey = headers["X-API-Key"] !== undefined;
  if (response.status === 401 || response.status === 403) {
    if (hasKey) throw keyRejected("Keenable", response.status);
    throw new SearchServiceError(
      `Keenable MCP returned HTTP ${response.status} without credentials — set a Keenable API key in Bunny Search settings, or use the keyless endpoint.`,
    );
  }
  if (response.status === 429) {
    const retryAfter = response.headers?.get?.("Retry-After");
    throw new SearchServiceError(
      `Keenable rate limit hit (HTTP 429)${retryAfter ? ` — retry after ${retryAfter}s` : ""}. A Keenable API key raises the limit.`,
    );
  }
  if (!response.ok) {
    throw new SearchServiceError(`Keenable MCP returned HTTP ${response.status}.`);
  }
  let body: string;
  try {
    body = await response.text();
  } catch (cause) {
    throw new SearchServiceError(
      `Keenable MCP response could not be read: ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }
  const id = typeof payload["id"] === "number" ? payload["id"] : 0;
  const message = parseKeenableRpcBody(body, id);
  const error = message["error"];
  if (isRecord(error)) {
    const text = typeof error["message"] === "string" ? error["message"] : "unknown JSON-RPC error";
    const code = error["code"] !== undefined ? ` (code ${String(error["code"])})` : "";
    throw new SearchServiceError(`Keenable MCP error: ${text}${code}`);
  }
  const result = message["result"];
  if (!isRecord(result)) {
    throw new SearchServiceError("Keenable MCP returned no result object.");
  }
  let newSessionId: string | null = null;
  try {
    newSessionId = response.headers?.get?.("Mcp-Session-Id") ?? null;
  } catch {
    newSessionId = null;
  }
  return { result, sessionId: sessionId ?? newSessionId };
}

/** Concatenates the text blocks of an MCP tool result. */
function mcpResultText(result: Record<string, unknown>): string {
  const content = Array.isArray(result["content"]) ? result["content"] : [];
  return content
    .filter(isRecord)
    .map((entry) => (typeof entry["text"] === "string" ? entry["text"] : ""))
    .join("\n")
    .trim();
}

async function searchKeenable(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const endpoint = keenableEndpoint(settings);
  const key = keenableApiKey(settings);
  const headers: Record<string, string> = key.length > 0 ? { "X-API-Key": key } : {};

  // MCP handshake: initialize (capturing a session id when the server
  // issues one), then the initialized notification, best-effort — a
  // stateless server may answer it with an empty 202.
  const initialized = await keenableRpc(
    settings,
    endpoint,
    headers,
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-03-26",
        capabilities: {},
        clientInfo: { name: "bunny-search", version: "1.0" },
      },
    },
    null,
  );
  await timedPost(
    endpoint,
    settings,
    {
      Accept: "application/json, text/event-stream",
      ...(initialized.sessionId ? { "Mcp-Session-Id": initialized.sessionId } : {}),
      ...headers,
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    "Keenable MCP",
  ).catch(() => null);

  const query = request.query;
  const objective = `Find the pages that best answer this search: ${query.slice(0, 800)}. Prefer authoritative, current pages that state the facts directly.`;
  const call = await keenableRpc(
    settings,
    endpoint,
    headers,
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "search_web_pages",
        arguments: {
          query,
          objective: objective.slice(0, 1000),
          max_results: clampMaxResults(request.maxResults),
          snippet_max_length: 300,
          output_format: "json",
        },
      },
    },
    initialized.sessionId,
  );

  if (call.result["isError"] === true) {
    const text = mcpResultText(call.result);
    throw new SearchServiceError(text.length > 0 ? `Keenable: ${text}` : "Keenable search failed.");
  }

  // Preferred shape: structuredContent, else the JSON text block that
  // `output_format: "json"` produces.
  let parsed: Record<string, unknown> | null = isRecord(call.result["structuredContent"])
    ? (call.result["structuredContent"] as Record<string, unknown>)
    : null;
  if (!parsed || !Array.isArray(parsed["results"])) {
    const text = mcpResultText(call.result);
    try {
      const json: unknown = JSON.parse(text);
      parsed = isRecord(json) ? json : null;
    } catch {
      parsed = null;
    }
    if (!parsed) {
      throw new SearchServiceError(
        "Keenable MCP returned tool output that is not JSON, although JSON output was requested.",
      );
    }
  }

  const rawResults = Array.isArray(parsed["results"]) ? parsed["results"] : [];
  return {
    query: typeof parsed["query"] === "string" && parsed["query"].length > 0 ? parsed["query"] : query,
    results: rawResults
      .filter(isRecord)
      .slice(0, clampMaxResults(request.maxResults))
      .map((entry) => ({
        title: text(entry["title"]) || "(no title)",
        url: text(entry["url"]),
        content: text(entry["snippet"] ?? entry["content"]),
        engines: ["Keenable"],
      })),
  };
}

const checkKeenable = checkKeyed("Keenable", searchKeenable);

// ---------------------------------------------------------------------------
// Registry + result formatting
// ---------------------------------------------------------------------------

const PROVIDERS: Record<RuntimeSettings["searchService"], SearchProvider> = {
  duckduckjs: { id: "duckduckjs", search: searchDuckduckjs, check: checkDuckduckjs },
  ddgs: { id: "ddgs", search: searchDdgs, check: checkDdgs },
  searxng: { id: "searxng", search: searchSearxng, check: checkSearxng },
  duckduckgo: { id: "duckduckgo", search: searchDuckDuckGo, check: checkDuckDuckGo },
  brave: { id: "brave", search: searchBrave, check: checkBrave },
  "custom-json": { id: "custom-json", search: searchCustomJson, check: checkCustomJson },
  tavily: { id: "tavily", search: searchTavily, check: checkTavily },
  exa: { id: "exa", search: searchExa, check: checkExa },
  kagi: { id: "kagi", search: searchKagi, check: checkKagi },
  perplexity: { id: "perplexity", search: searchPerplexity, check: checkPerplexity },
  keenable: { id: "keenable", search: searchKeenable, check: checkKeenable },
};

/** Resolves the adapter for the configured service. */
export function getProvider(settings: RuntimeSettings): SearchProvider {
  return PROVIDERS[settings.searchService];
}

/**
 * Runs a search through the configured provider, reusing an identical answer
 * from the TTL cache when `cacheTtlSeconds` allows it (0.7.5).
 *
 * Every caller — the MCP `web_search` tool, the attached `bunny_web_search`
 * tool and the UI quick search — goes through here, so a repeat inside one agent
 * turn or between two agents costs no upstream request. The cached answer is
 * returned with `cached: true`, which the formatter marks in the text.
 */
export async function searchWeb(
  request: SearchRequest,
  settings: RuntimeSettings,
): Promise<SearchResponse> {
  const ttlMs = Math.max(0, settings.cacheTtlSeconds) * 1000;
  if (ttlMs === 0) return getProvider(settings).search(request, settings);

  const key = searchCacheKey(request, settings);
  const cached = readCachedSearch(key, ttlMs);
  if (cached) return { ...cached, cached: true };

  const fresh = await getProvider(settings).search(request, settings);
  writeCachedSearch(key, fresh);
  return fresh;
}

/** Drops the response cache (settings change, or a provider edit). */
export function resetSearchCache(): void {
  clearSearchCache();
}

/** Checks the configured provider — the backend of the connection test. */
export async function checkSearchService(settings: RuntimeSettings): Promise<CheckResult> {
  const startedAt = Date.now();
  const result = await getProvider(settings).check(settings);
  return result.latencyMs === null
    ? { ...result, latencyMs: result.ok ? Date.now() - startedAt : null }
    : result;
}

/** Snippet cap from the reference MCP (300 chars, ellipsis). */
const SNIPPET_LIMIT = 300;

function truncateSnippet(value: string): string {
  return value.length <= SNIPPET_LIMIT ? value : `${value.slice(0, SNIPPET_LIMIT)}…`;
}

/**
 * Formats a search response as plain text for agents — the same
 * layout the reference SearXNG MCP produces (query line, optional
 * instant answer, numbered results with title/url/snippet/engines,
 * optional suggestion).
 */
export function formatSearchResponse(response: SearchResponse): string {
  // The cache marker lives on the query line: an agent that sees it knows the
  // answer may be a few minutes old and can re-ask with a different query.
  const lines: string[] = [
    response.cached ? `Query: ${response.query} (cached)` : `Query: ${response.query}`,
  ];
  const answer = response.answers?.[0];
  if (answer) lines.push(`Answer: ${answer}`);
  lines.push("");

  if (response.results.length === 0) {
    lines.push("No results found.");
    if (response.suggestion) lines.push(`Did you mean: ${response.suggestion}`);
    return lines.join("\n");
  }

  response.results.forEach((result, index) => {
    lines.push(`${index + 1}. ${result.title || "(no title)"}`);
    lines.push(`   ${result.url}`);
    if (result.content.length > 0) lines.push(`   ${truncateSnippet(result.content)}`);
    if (result.engines && result.engines.length > 0) {
      lines.push(`   Engines: ${result.engines.join(", ")}`);
    }
    lines.push("");
  });

  if (response.suggestion) lines.push(`Did you mean: ${response.suggestion}`);
  return lines.join("\n").trimEnd();
}
