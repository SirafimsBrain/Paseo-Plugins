import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { daemonWsUrl } from "../server/daemon-connection";

const homes: string[] = [];

function homeWithListen(listen: string): string {
  const home = mkdtempSync(path.join(tmpdir(), "cc-daemon-url-"));
  homes.push(home);
  writeFileSync(path.join(home, "config.json"), JSON.stringify({ daemon: { listen } }));
  return home;
}

afterEach(() => {
  process.env.PASEO_HOME = "";
  for (const home of homes.splice(0)) rmSync(home, { recursive: true, force: true });
});

describe("daemonWsUrl", () => {
  it("dials loopback when daemon.listen uses a wildcard address", () => {
    process.env.PASEO_HOME = homeWithListen("0.0.0.0:6767");
    expect(daemonWsUrl()).toBe("ws://127.0.0.1:6767/ws");

    process.env.PASEO_HOME = homeWithListen("[::]:6767");
    expect(daemonWsUrl()).toBe("ws://[::1]:6767/ws");
  });

  it("keeps an explicit host and port", () => {
    process.env.PASEO_HOME = homeWithListen("10.0.0.5:7000");
    expect(daemonWsUrl()).toBe("ws://10.0.0.5:7000/ws");
  });

  it("falls back to the default loopback port without a config file", () => {
    process.env.PASEO_HOME = mkdtempSync(path.join(tmpdir(), "cc-daemon-url-"));
    homes.push(process.env.PASEO_HOME);
    expect(daemonWsUrl()).toBe("ws://127.0.0.1:6767/ws");
  });
});
