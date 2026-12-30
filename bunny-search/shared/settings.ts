import { z } from "zod";
import { defineSettings } from "@getpaseo/plugin";
import { DEFAULT_AGENT_INSTRUCTIONS } from "./agent-instructions";

/**
 * Plugin settings (host-scoped, edited in Paseo Settings → Plugins →
 * Bunny Search).
 *
 * The same values are read by the spawned MCP server process from the
 * host-written `settings.json` (`server/settings-file.ts`), so the UI and
 * every agent see one configuration.
 */
export const bunnySearchSettings = defineSettings({
  id: "bunny-search",
  scope: "host",
  version: 1,
  schema: z.object({
    /**
     * Inject the bunny-search MCP server into every agent created through
     * Paseo (via the `agent.create.before` hook).
     */
    injectIntoAgents: z.boolean().default(true),
    /** Server name reported in the MCP `initialize` result. */
    mcpServerName: z.string().trim().min(1).max(60).default("bunny-search"),
    /**
     * Search service used by the MCP tools. "duckduckjs" (the default)
     * is the DuckDuckJS meta-search library (DuckDuckGo, Brave, Google,
     * Mojeek, Yahoo — no API key); "ddgs" runs the user-installed
     * PyPI `ddgs` library in a Python subprocess (availability is
     * checked, never installed); "searxng" talks to any SearXNG
     * instance's JSON API; "duckduckgo" and "brave" are built-in
     * single-engine alternatives; "custom-json" points at any JSON
     * search endpoint the user configures. "tavily", "exa", "kagi" and
     * "perplexity" are API-key services behind the same adapter (0.7.5).
     * "keenable" (0.14.0) is a client of Keenable's remote MCP server
     * (`search_web_pages` tool over streamable HTTP): keyless against
     * `/mcp-public`, or with the optional API key against `/mcp`.
     */
    searchService: z
      .enum([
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
      ])
      .default("duckduckjs"),
    /**
     * Which DuckDuckJS engine the default provider queries. "auto"
     * tries DuckDuckGo, Brave, Google, Mojeek and Yahoo in order until
     * one returns results (resilient against per-engine rate limits);
     * a concrete id pins a single engine.
     */
    duckduckjsEngine: z
      .enum(["auto", "duckduckgo", "brave", "google", "mojeek", "yahoo"])
      .default("auto"),
    /**
     * Optional http(s) proxy for DuckDuckJS requests and http(s)/socks5
     * proxy for DDGS Python requests (e.g. "http://127.0.0.1:8080").
     * Empty means a direct connection. DuckDuckJS applies it through
     * undici's global dispatcher; DDGS Python receives it as the
     * library's `proxy` constructor argument.
     */
    proxyUrl: z.string().trim().max(512).default(""),
    /**
     * Explicit Python interpreter for the "ddgs" service (e.g.
     * "/home/user/venv/bin/python"). Empty = automatic discovery:
     * BUNNY_SEARCH_PYTHON, VIRTUAL_ENV, CONDA_PREFIX, PATH, then
     * ~/.venv, ~/venv and other well-known virtualenv locations.
     */
    ddgsPythonPath: z.string().trim().max(512).default(""),
    /** Base URL of the SearXNG instance (its `/search` endpoint). */
    searxngBaseUrl: z
      .string()
      .trim()
      .min(1)
      .max(512)
      .default("http://127.0.0.1:8888/search"),
    /** Base URL template for the "custom-json" provider (`{query}` placeholder). */
    customBaseUrl: z.string().trim().max(512).default(""),
    /**
     * MCP endpoint of the Keenable server for the "keenable" provider.
     * Empty uses the documented default: `https://api.keenable.ai/mcp`
     * when an API key is set, the keyless `https://api.keenable.ai/mcp-public`
     * otherwise (the public endpoint publishes no OAuth discovery).
     */
    keenableBaseUrl: z.string().trim().max(512).default(""),
    /**
     * Web interface URL of the search service, opened by the
     * "Open search interface" action in the UI. Deliberately
     * separate from the API URLs above: an instance like
     * `http://omnirouter/search` serves its interface at
     * `http://omnirouter`. When empty, the API base URL's
     * origin is used (built-in providers use their front
     * pages).
     */
    searchUiUrl: z.string().trim().max(512).default(""),
    /**
     * API key of the selected service — legacy single field (0.14.1): kept
     * as a migration fallback for settings stored before per-provider keys
     * existed, and mirrored by the settings screen whenever a provider key
     * is edited. The key actually used is `providerApiKeys[searchService]`
     * when present (see `effectiveApiKey` in `shared/contracts.ts`); brave
     * sends it as `X-Subscription-Token`, tavily and perplexity as a Bearer
     * token, exa as `x-api-key`, kagi as `Bot <key>`, custom-json as a Bearer
     * token when set. For keenable the key is optional: sent as `X-API-Key`
     * to raise rate limits, and without it the keyless `/mcp-public`
     * endpoint is used.
     */
    apiKey: z.string().trim().max(512).default(""),
    /**
     * Per-provider API keys (0.14.1), keyed by search service id. Each
     * keyed service keeps its own key here, so switching the selected
     * service neither loses the other providers' keys nor sends one
     * provider's key to another. A service absent from the record has no
     * key of its own (the legacy `apiKey` fallback applies only while the
     * record is completely empty).
     */
    // Keys are search service ids — validated against the known services
    // on read (`server/settings-file.ts`); an enum-keyed record would make
    // a missing slot a schema error instead of "no key for this provider".
    providerApiKeys: z.record(z.string(), z.string().trim().max(512)).default({}),
    /** Per-request timeout in milliseconds (1000–60000). */
    timeoutMs: z.number().int().min(1000).max(60000).default(20000),
    /** Default number of results per search (1–30, mirrors SearXNG MCP convention). */
    maxResults: z.number().int().min(1).max(30).default(10),
    /** Default SearXNG categories (comma-separated, e.g. "general,web"). */
    categories: z.string().trim().min(1).max(200).default("general,web"),
    /** Default language code ("ru", "en", …) or "" for auto-detect. */
    language: z.string().trim().max(20).default(""),
    /**
     * Per-agent label gate, evaluated from `request.labels` on every session open
     * (Paseo 0.14). Empty = no gate, one host-wide switch for every agent — the
     * behaviour this plugin had before. When set (e.g. "web-search"), an agent only
     * receives the MCP server and the attached tool when its labels carry that key
     * with an opt-in value: anything except "off", "false", "no", "0" or empty.
     *
     * Labels are not available to the `agent.create.before` hook (its request has only
     * `config` and `env`), so with a gate configured the create-time injection is
     * deferred to `agent.open.before`, where the labels are read.
     */
    labelGateKey: z.string().trim().max(60).default(""),
    /**
     * Providers that never receive search tools, comma-separated and matched
     * case-insensitively (e.g. "acpx, claude-code") — for models the user does not
     * want to pay search latency for. Empty = no exclusion.
     */
    skipProviders: z.string().trim().max(500).default(""),
    /**
     * Background agents (Paseo 0.16.0: helpers hidden from tabs, notifications and
     * default agent lists) get search like any other agent. This switch excludes
     * them at the session open, where `request.background` is available; the
     * creation-time hook cannot see the flag, so an agent created as background and
     * then excluded keeps nothing it does not already have.
     */
    skipBackgroundAgents: z.boolean().default(false),
    /**
     * Workspaces Paseo marks `untrusted` — a worktree cut from a fork change
     * request (Paseo 0.19.0) — contain code the user has not reviewed. Agents there
     * are given no search tools by default: the agent would otherwise read
     * attacker-influenced content with a live web-search tool attached. Turn the
     * switch off to treat every workspace alike (the behaviour before 0.10.10). An
     * unknown workspace always counts as trusted; see `server/untrusted.ts`.
     */
    skipUntrustedWorkspaces: z.boolean().default(true),
    /**
     * How long a search answer is reused for an identical request, in seconds.
     * 0 disables the cache. Agents re-search the same error string within a turn or
     * two, and every repeat is a real upstream request; the cached answer is marked
     * as such in the formatted text.
     */
    cacheTtlSeconds: z.number().int().min(0).max(3600).default(300),
    /**
     * Instruction appended to every session open that leaves the agent with search
     * (Paseo 0.17.x `appendSystemPrompt`, 0.8.7). `{tool}` is replaced with the tool the
     * agent actually received — `web_search` for the MCP server, `bunny_web_search` for
     * the attached tool. Empty disables it. The text is appended for that open only and
     * is never saved on the agent.
     */
    agentInstructions: z
      .string()
      .max(2000)
      .default(DEFAULT_AGENT_INSTRUCTIONS),
  }),
});

export type BunnySearchSettings = z.infer<(typeof bunnySearchSettings)["schema"]>;
