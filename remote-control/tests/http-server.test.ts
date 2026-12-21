import { mkdtempSync, rmSync } from "node:fs";
import * as http from "node:http";
import * as net from "node:net";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ConsoleHttpServer } from "../server/http-server";

const TOKEN = "test-token";
let dir: string;
let server: ConsoleHttpServer;
let base: string;

beforeEach(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "remote-control-http-"));
  server = new ConsoleHttpServer({ token: TOKEN, port: 0 });
  await server.start();
  base = server.origin!;
});

afterEach(async () => {
  await server.stop();
  rmSync(dir, { recursive: true, force: true });
});

describe("console http server", () => {
  it("health is public", async () => {
    const res = await fetch(`${base}/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok?: boolean; server?: string };
    expect(body.ok).toBe(true);
    expect(body.server).toBe("remote-control");
  });

  it("health names no version", async () => {
    const res = await fetch(`${base}/health`);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.version).toBeUndefined();
  });

  it("sends the console security headers on pages and API replies", async () => {
    for (const path of ["/", "/api/state"]) {
      const res = await fetch(`${base}${path}`, { headers: { authorization: `Bearer ${TOKEN}` } });
      expect(res.headers.get("content-security-policy")).toContain("default-src 'self'");
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("referrer-policy")).toBe("no-referrer");
    }
  });

  it("api requires token", async () => {
    const res = await fetch(`${base}/api/state`);
    expect(res.status).toBe(401);
  });

  it("api works with token", async () => {
    const res = await fetch(`${base}/api/state?token=${TOKEN}`);
    expect(res.status).toBe(200);
  });

  // Stage 1.1.0: the token is traded for an HttpOnly cookie on the first page
  // request and dropped from the URL, so it stops living in browser history.
  it("trades the page token for a session cookie", async () => {
    const res = await fetch(`${base}/?token=${TOKEN}&workspaceId=w1`, { redirect: "manual" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/?workspaceId=w1");
    const cookie = res.headers.get("set-cookie") ?? "";
    expect(cookie).toContain(`rc_session=${TOKEN}`);
    expect(cookie.toLowerCase()).toContain("httponly");
    expect(cookie.toLowerCase()).toContain("samesite=strict");
  });

  it("accepts the session cookie on api calls", async () => {
    const res = await fetch(`${base}/api/state`, {
      headers: { cookie: `other=1; rc_session=${TOKEN}` },
    });
    expect(res.status).toBe(200);
  });

  it("rejects a wrong cookie and does not redirect a wrong token", async () => {
    const withCookie = await fetch(`${base}/api/state`, {
      headers: { cookie: `rc_session=nope` },
    });
    expect(withCookie.status).toBe(401);
    const page = await fetch(`${base}/?token=nope`, { redirect: "manual" });
    expect(page.status).not.toBe(302);
  });

  it("answers 400 to a malformed request line and stays alive", async () => {
    const raw = await new Promise<string>((resolve) => {
      const socket = net.connect(server.boundTcpPort, "127.0.0.1", () => {
        socket.write("GET http://[ HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n");
      });
      let data = "";
      socket.setTimeout(2000, () => socket.destroy());
      socket.on("data", (chunk) => {
        data += chunk.toString();
      });
      socket.on("close", () => resolve(data));
      socket.on("error", () => resolve(data));
    });
    expect(raw).toContain("400");
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
  });

  it("answers 400 to a malformed percent-encoded path instead of throwing", async () => {
    const res = await fetch(`${base}/api/sessions/%E0%A4%A/kill`, {
      method: "POST",
      headers: { authorization: `Bearer ${TOKEN}` },
    });
    expect(res.status).toBe(400);
    const health = await fetch(`${base}/health`);
    expect(health.status).toBe(200);
  });

  it("rejects a JSON body over 4 MiB with 413", async () => {
    const settings = {
      consolePort: 0,
      autoLockMinutes: 0,
      storeDir: "",
      rdpBinary: "",
      vncBinary: "",
    };
    const limited = new ConsoleHttpServer({
      token: TOKEN,
      port: 0,
      settings: { load: () => settings, save: () => ({ settings, restart: false }) },
    });
    await limited.start();
    try {
      const body = JSON.stringify({ padding: "x".repeat(4 * 1024 * 1024 + 16) });
      const res = await fetch(`${limited.origin}/api/settings`, {
        method: "PATCH",
        headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
        body,
      });
      expect(res.status).toBe(413);
      const health = await fetch(`${limited.origin}/health`);
      expect(health.status).toBe(200);
    } finally {
      await limited.stop();
    }
  });
});
