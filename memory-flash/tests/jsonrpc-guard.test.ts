import { describe, expect, it } from "vitest";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  handleJsonRpcRequest,
  invalidRequest,
  isJsonRpcRequest,
} from "../server/mcp-jsonrpc";
import { handleUnavailableRequest } from "../server/mcp-unavailable";
import { createLineReader, MAX_LINE_LENGTH } from "../server/stdio-framing";
import { MemoryStore } from "../server/store";

/**
 * Regression tests for 0.18.2: a request payload is untrusted input.
 *
 * `JSON.parse` can produce `null`, an array (a JSON-RPC batch, which MCP does
 * not use), a scalar, or an object without `method`. The dispatcher used to
 * reach `request.method.startsWith(...)` with any of them and throw a TypeError
 * out of the transport: over stdio that killed the MCP server process, over HTTP
 * it escaped the request callback and killed the daemon.
 */

const serverInfo = { name: "memory-flash", version: "test" };

function context(): { store: MemoryStore; cleanup: () => void } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "mf-jsonrpc-"));
  const store = new MemoryStore({ dbPath: path.join(dir, "memory.db") });
  return {
    store,
    cleanup: () => {
      store.close();
      fs.rmSync(dir, { recursive: true, force: true });
    },
  };
}

describe("JSON-RPC request validation", () => {
  const invalidPayloads: unknown[] = [
    null,
    [],
    [{ jsonrpc: "2.0", id: 1, method: "ping" }],
    42,
    "ping",
    {},
    { jsonrpc: "2.0", id: 1 },
    { jsonrpc: "2.0", id: 1, method: 42 },
    { jsonrpc: "2.0", id: 1, method: "   " },
  ];

  it("recognises only objects with a non-empty string method", () => {
    expect(isJsonRpcRequest({ jsonrpc: "2.0", id: 1, method: "ping" })).toBe(true);
    for (const payload of invalidPayloads) {
      expect(isJsonRpcRequest(payload)).toBe(false);
    }
  });

  it("answers -32600 instead of throwing for every invalid payload", () => {
    const { store, cleanup } = context();
    try {
      for (const payload of invalidPayloads) {
        const response = handleJsonRpcRequest(
          payload as never,
          { store },
          serverInfo,
        );
        expect(response).toEqual(invalidRequest());
        expect(response?.id).toBeNull();
        expect(response?.error?.code).toBe(-32600);
      }
    } finally {
      cleanup();
    }
  });

  it("keeps serving valid requests after an invalid one", () => {
    const { store, cleanup } = context();
    try {
      handleJsonRpcRequest(null as never, { store }, serverInfo);
      const response = handleJsonRpcRequest(
        { jsonrpc: "2.0", id: 7, method: "ping" },
        { store },
        serverInfo,
      );
      expect(response).toEqual({ jsonrpc: "2.0", id: 7, result: {} });
    } finally {
      cleanup();
    }
  });

  it("guards the Paseo-down gate the same way", () => {
    for (const payload of invalidPayloads) {
      const response = handleUnavailableRequest(payload as never, serverInfo);
      expect(response?.error?.code).toBe(-32600);
    }
    // The gate still answers a real handshake.
    const init = handleUnavailableRequest(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: {} },
      serverInfo,
    );
    expect((init?.result as { serverInfo: { name: string } }).serverInfo.name).toBe(
      "memory-flash",
    );
  });
});

describe("createLineReader", () => {
  function collect(maxLineLength?: number) {
    const lines: string[] = [];
    const overflows: number[] = [];
    const reader = createLineReader({
      onLine: (line) => lines.push(line),
      onOverflow: (length) => overflows.push(length),
      ...(maxLineLength === undefined ? {} : { maxLineLength }),
    });
    return { reader, lines, overflows };
  }

  it("frames newline-delimited messages and skips blank lines", () => {
    const { reader, lines } = collect();
    reader.push('{"a":1}\n\n{"b":2}\n{"c"');
    expect(lines).toEqual(['{"a":1}', '{"b":2}']);
    reader.push(':3}\n');
    expect(lines).toEqual(['{"a":1}', '{"b":2}', '{"c":3}']);
  });

  it("drops an over-long line and reports it once", () => {
    const { reader, lines, overflows } = collect(16);
    reader.push("x".repeat(40));
    expect(overflows).toEqual([40]);
    expect(lines).toEqual([]);
    // The tail of the dropped line is discarded, the next line is served.
    reader.push("y".repeat(10));
    reader.push('\n{"ok":true}\n');
    expect(overflows).toEqual([40]);
    expect(lines).toEqual(['{"ok":true}']);
  });

  it("stops buffering when no newline ever arrives", () => {
    const { reader, lines, overflows } = collect(1024);
    for (let i = 0; i < 100; i++) reader.push("z".repeat(512));
    expect(overflows).toHaveLength(1);
    expect(lines).toEqual([]);
    reader.push('\n{"ok":1}\n');
    expect(lines).toEqual(['{"ok":1}']);
  });

  it("accepts a realistic large tool call under the default limit", () => {
    const { reader, lines, overflows } = collect();
    const content = "a".repeat(1024 * 1024);
    reader.push(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "memory_save", arguments: { content } } })}\n`);
    expect(overflows).toEqual([]);
    expect(lines).toHaveLength(1);
    expect(MAX_LINE_LENGTH).toBeGreaterThan(content.length);
  });
});
