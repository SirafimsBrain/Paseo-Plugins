import { MCP_TOOLS, dispatchMcpTool, type McpDispatchContext } from "./mcp-tools";
import { PLUGIN_VERSION } from "../shared/version";

/**
 * Transport-agnostic MCP JSON-RPC 2.0 handling (0.5.0).
 *
 * Both transports — the stdio server (`mcp-server.ts`) and the HTTP
 * endpoint (`http-server.ts`) — parse incoming messages and hand them
 * to `handleJsonRpcRequest`, so the MCP semantics (initialize, ping,
 * tools/list, tools/call) stay identical regardless of how the client
 * connected. Transports own framing: stdio uses newline-delimited
 * JSON, HTTP uses one JSON body per POST.
 */

/**
 * Latest MCP revision this server implements.
 *
 * The HTTP endpoint has always spoken the Streamable HTTP transport, which the
 * protocol introduced in `2025-03-26`; announcing `2024-11-05` told modern
 * clients the older HTTP+SSE transport was in use. The revision below is what
 * the server answers when a client requests something it does not know.
 */
export const PROTOCOL_VERSION = "2025-06-18";

/**
 * Revisions this server answers. MCP requires the server to reply with the
 * version the client asked for when it supports it; answering an unknown or
 * missing version with the latest supported one is the documented fallback.
 */
export const SUPPORTED_PROTOCOL_VERSIONS: readonly string[] = [
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
];

export const SERVER_VERSION = PLUGIN_VERSION;

/**
 * Picks the `protocolVersion` of the `initialize` result.
 *
 * Older clients keep the revision they asked for (no behavior change for
 * them), a client that asks for a newer revision is answered with a revision
 * it also speaks, and a request without one gets the latest.
 */
export function negotiateProtocolVersion(requested: unknown): string {
  return typeof requested === "string" && SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
    ? requested
    : PROTOCOL_VERSION;
}

/**
 * `instructions` of the MCP `initialize` result (0.9.4).
 *
 * The MCP spec lets a server describe itself to the client, and the harnesses
 * that surface it show these sentences next to the tool list — the one place an
 * agent reads on every session, before it decides how to use the `memory_*`
 * tools. It restates the skill's baseline in one paragraph rather than
 * duplicating it: mandatory-before-work search, save-the-bugfix-now, always a
 * handoff, English, and `memory_get` instead of a snippet.
 */
export const MCP_INSTRUCTIONS =
  "Shared team memory for all coding agents: treat it as mandatory, not optional. " +
  "Start a non-trivial task with 2-4 differently worded memory_search calls — one " +
  "empty query is not a search — save every bugfix, decision and working solution " +
  "with memory_save the moment it exists rather than at the end of the session, " +
  "and always leave a memory_handoff before you stop, on success as well as on " +
  "failure. Read a hit in full with memory_get instead of trusting the snippet, " +
  "update an existing memory instead of writing a conflicting duplicate, tag every " +
  "memory with the project name and a topic, and write titles, content and tags in " +
  "English.";

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: Record<string, unknown>;
}

export interface JsonRpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: { code: number; message: string };
}

/** Sink for transport-level diagnostics (stdio writes to stderr). */
export type JsonRpcLog = (message: string) => void;

/**
 * True for a payload this server can dispatch: a plain object carrying a
 * non-empty string `method`.
 *
 * Transports hand `handleJsonRpcRequest` whatever `JSON.parse` produced, which
 * is untrusted: `null`, an array (a JSON-RPC batch, which MCP does not use), a
 * number, or an object without `method`. None of those may reach the `switch`:
 * the old code read `request.method.startsWith(...)` in the default branch and
 * a TypeError escaped the request handler, taking the daemon (HTTP transport)
 * or the whole MCP server process (stdio transport) down with it.
 */
export function isJsonRpcRequest(value: unknown): value is JsonRpcRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const method = (value as { method?: unknown }).method;
  return typeof method === "string" && method.trim().length > 0;
}

/** `-32600 Invalid Request` — the answer to a payload that is not a request. */
export function invalidRequest(id: number | string | null = null): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code: -32600, message: "Invalid Request" } };
}

/**
 * Handle a parsed JSON-RPC request. Returns the response to send, or
 * null for notifications (no response). Tool dispatch errors are
 * answered with an MCP `isError` result, not a JSON-RPC error, so
 * agents can read the failure text.
 */
export function handleJsonRpcRequest(
  request: JsonRpcRequest,
  context: McpDispatchContext,
  serverInfo: { name: string; version: string },
  log: JsonRpcLog = () => {},
): JsonRpcResponse | null {
  // Protocol error, not an exception: see `isJsonRpcRequest`.
  if (!isJsonRpcRequest(request)) return invalidRequest();
  const id = request.id ?? null;
  switch (request.method) {
    case "initialize": {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiateProtocolVersion(
            (request.params ?? {}).protocolVersion,
          ),
          capabilities: { tools: { listChanged: false } },
          serverInfo,
          instructions: MCP_INSTRUCTIONS,
        },
      };
    }
    case "notifications/initialized":
    case "initialized":
      return null; // notification — no response
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
    case "tools/call": {
      const params = request.params ?? {};
      const name = String(params.name ?? "");
      try {
        const result = dispatchMcpTool(name, params.arguments ?? {}, context);
        return { jsonrpc: "2.0", id, result };
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        log(`[memory-flash] tool ${name} failed: ${message}`);
        return {
          jsonrpc: "2.0",
          id,
          result: { content: [{ type: "text", text: message }], isError: true },
        };
      }
    }
    default:
      if (request.method.startsWith("notifications/")) return null;
      return {
        jsonrpc: "2.0",
        id,
        error: { code: -32601, message: `Method not found: ${request.method}` },
      };
  }
}
