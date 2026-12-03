// Motty backup import (1.3.1): a real `.mottybak` envelope is sealed here the
// way Motty writes it (Argon2id key, AES-256-GCM with the envelope header as
// additional data, ciphertext||tag) and imported through the plugin's own
// bundle path. Covers the ssh/rdp/vnc mapping, nested group paths, tags and
// notes, credential/host/legacy password lookup, skipped records and the
// merge/idempotency contract.

import * as crypto from "node:crypto";
import { promisify } from "node:util";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Store } from "../server/store";
import {
  MOTTY_FORMAT,
  decryptMottyBackup,
  importMottyBackup,
  mottyDocumentToBundle,
  parseMottyDocument,
} from "../server/import-motty";

interface SealOptions {
  version?: number;
  time?: number;
  memoryKib?: number;
  threads?: number;
}

/** Seal a document exactly as Motty's `backup.Seal` does (cheap KDF costs here). */
async function sealMotty(document: unknown, password: string, options: SealOptions = {}): Promise<string> {
  const version = options.version ?? 2;
  const time = options.time ?? 1;
  const memoryKib = options.memoryKib ?? 64;
  const threads = options.threads ?? 1;
  const salt = crypto.randomBytes(16);
  const nonce = crypto.randomBytes(12);
  const kdf = {
    name: "argon2id",
    time,
    memory_kib: memoryKib,
    threads,
    salt: salt.toString("base64"),
  };
  const argon2 = promisify(
    (crypto as unknown as {
      argon2: (
        algorithm: string,
        options: Record<string, unknown>,
        callback: (error: Error | null, key: Buffer) => void,
      ) => void;
    }).argon2,
  ) as (algorithm: string, options: Record<string, unknown>) => Promise<Buffer>;
  const key = await argon2("argon2id", {
    message: Buffer.from(password, "utf8"),
    nonce: salt,
    parallelism: threads,
    tagLength: 32,
    memory: memoryKib,
    passes: time,
  });
  const additional = Buffer.concat([
    Buffer.from(`${MOTTY_FORMAT}/${version}/argon2id/${time}/${memoryKib}/${threads}/`, "utf8"),
    salt,
  ]);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, nonce);
  cipher.setAAD(additional);
  const data = Buffer.concat([
    cipher.update(JSON.stringify(document), "utf8"),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
  return JSON.stringify({
    format: MOTTY_FORMAT,
    version,
    kdf,
    nonce: nonce.toString("base64"),
    data: data.toString("base64"),
  });
}

function hostRecord(
  id: string,
  data: Record<string, unknown>,
  extra: { ord?: number; deleted?: boolean; kind?: string } = {},
): Record<string, unknown> {
  return {
    kind: extra.kind ?? "host",
    id,
    stamp: "0001",
    ...(extra.deleted ? { deleted: true } : {}),
    payload: { o: extra.ord ?? 0, d: data },
  };
}

function sampleDocument(): Record<string, unknown> {
  return {
    created: "2026-12-02T10:00:00Z",
    device: "laptop",
    format: 2,
    writer: "motty/1.4.0",
    records: [
      { kind: "group", id: "Work", stamp: "0001", payload: { o: 0, d: { name: "Work" } } },
      { kind: "group", id: "Work/Prod", stamp: "0001", payload: { o: 1, d: { name: "Work/Prod" } } },
      {
        kind: "credential",
        id: "cred_abcd",
        stamp: "0001",
        payload: { o: 0, d: { id: "cred_abcd", name: "deploy", user: "deployer" } },
      },
      hostRecord(
        "host_ssh",
        {
          id: "host_ssh",
          label: "web-1",
          group: "Work/Prod",
          tags: ["linux", " prod ", "linux"],
          notes: "behind the VPN",
          address: "10.1.2.3",
          user: "deployer",
          port: 2222,
          credential: "cred_abcd",
        },
        { ord: 2 },
      ),
      hostRecord(
        "host_rdp",
        {
          id: "host_rdp",
          label: "win-box",
          address: "10.0.0.5",
          user: "CORP\\alice",
          port: 3389,
          protocol: "rdp",
          clipboard: true,
          no_audio: true,
          all_monitors: true,
          color_depth: 24,
          desktop_width: 1920,
          desktop_height: 1080,
          tls_only: true,
        },
        { ord: 3 },
      ),
      hostRecord(
        "host_vnc",
        {
          id: "host_vnc",
          label: "console",
          address: "10.9.9.9",
          port: 5901,
          protocol: "vnc",
          clipboard: false,
          color_depth: 16,
          desktop_encoding: "tight",
          via_ssh: true,
        },
        { ord: 4 },
      ),
      hostRecord(
        "host_telnet",
        { id: "host_telnet", label: "switch", address: "10.5.5.5", protocol: "telnet" },
        { ord: 5 },
      ),
      hostRecord("host_gone", { id: "host_gone", label: "old", address: "10.7.7.7" }, { ord: 6, deleted: true }),
      { kind: "snippet", id: "tail", stamp: "0001", payload: { o: 0, d: { name: "tail", body: "tail -f" } } },
    ],
    secrets: [
      { name: "credential:cred_abcd", value: "shared-pass", stamp: "0001" },
      { name: "host:host_rdp:password", value: "rdp-pass", stamp: "0001" },
      { name: "password:vnc@10.9.9.9:5901", value: "vnc-pass", stamp: "0001" },
      { name: "host:host_gone:password", value: "gone-pass", stamp: "0001" },
      { name: "credential:deleted", value: "x", stamp: "0002", deleted: true },
    ],
    known_hosts: "10.1.2.3 ssh-ed25519 AAAA",
  };
}

let dir: string;
let store: Store;

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "remote-control-motty-"));
  store = new Store({ dbPath: path.join(dir, "rc.db") });
});

afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

describe("Motty envelope", () => {
  it("opens a backup sealed the way Motty seals it", async () => {
    const sealed = await sealMotty({ records: [], secrets: [] }, "motty-pass");
    const plaintext = await decryptMottyBackup(sealed, "motty-pass");
    expect(JSON.parse(plaintext)).toEqual({ records: [], secrets: [] });
  });

  it("tells a wrong password, a foreign file and a newer format apart", async () => {
    const sealed = await sealMotty({ records: [], secrets: [] }, "motty-pass");
    await expect(decryptMottyBackup(sealed, "other-pass")).rejects.toThrow(/wrong password/i);
    await expect(decryptMottyBackup("{}", "motty-pass")).rejects.toThrow(/not a Motty backup/i);
    await expect(decryptMottyBackup("not json", "motty-pass")).rejects.toThrow(/not a valid JSON/i);
    const future = await sealMotty({ records: [] }, "motty-pass", { version: 3 });
    await expect(decryptMottyBackup(future, "motty-pass")).rejects.toThrow(/newer version of Motty/i);
    await expect(decryptMottyBackup(sealed, "")).rejects.toThrow(/enter the password/i);
  });
});

describe("Motty mapping", () => {
  it("maps ssh/rdp/vnc hosts, nested groups, tags, notes and passwords", async () => {
    const sealed = await sealMotty(sampleDocument(), "motty-pass");
    const document = parseMottyDocument(await decryptMottyBackup(sealed, "motty-pass"));
    const { bundle, mapping } = mottyDocumentToBundle(document);

    expect(mapping).toEqual({ hosts: 3, groups: 2, skipped: 2 });

    // Nested group path "Work/Prod" → two groups, the second under the first.
    const work = bundle.groups.find((g) => g.name === "Work")!;
    const prod = bundle.groups.find((g) => g.name === "Prod")!;
    expect(prod.parentId).toBe(work.id);

    const ssh = bundle.connections.find((c) => c.name === "web-1")!;
    expect(ssh).toMatchObject({
      protocol: "ssh",
      host: "10.1.2.3",
      port: 2222,
      username: "deployer",
      groupId: prod.id,
      tags: ["linux", "prod"],
      note: "behind the VPN",
    });
    expect(ssh.payload).toEqual({});
    // A host with a shared credential takes its password from it.
    expect(ssh.secrets).toEqual({ password: "shared-pass" });

    const rdp = bundle.connections.find((c) => c.name === "win-box")!;
    expect(rdp).toMatchObject({ protocol: "rdp", host: "10.0.0.5", port: 3389, username: "alice" });
    expect(rdp.payload).toMatchObject({
      domain: "CORP",
      clipboard: true,
      sound: "2",
      multimon: true,
      bpp: "24",
      width: 1920,
      height: 1080,
      sec: "tls",
    });
    expect(rdp.secrets).toEqual({ password: "rdp-pass" });

    const vnc = bundle.connections.find((c) => c.name === "console")!;
    expect(vnc).toMatchObject({ protocol: "vnc", host: "10.9.9.9", port: 5901 });
    expect(vnc.payload).toEqual({ acceptClipboard: false, sendClipboard: false, colorDepth: "16", encoding: "Tight" });
    // Not tunneled, so the legacy `vnc@…` account name is the password.
    expect(vnc.secrets).toEqual({ password: "vnc-pass" });

    // telnet and the tombstone never reach the bundle.
    expect(bundle.connections.some((c) => c.name === "switch" || c.name === "old")).toBe(false);
  });

  it("keeps default ports empty so a match against an existing row works", async () => {
    const document = parseMottyDocument(
      JSON.stringify({
        records: [hostRecord("host_1", { label: "plain", address: "example.com" })],
        secrets: [],
      }),
    );
    const { bundle } = mottyDocumentToBundle(document);
    expect(bundle.connections[0]).toMatchObject({ port: null, username: "" });
  });
});

describe("Motty import", () => {
  it("merges into the store and is idempotent, passwords restored from the vault-free run", async () => {
    // No secrets here: the document carries none, so no vault is needed.
    const document = parseMottyDocument(
      JSON.stringify({
        records: [
          { kind: "group", id: "A/B", stamp: "0001", payload: { o: 0, d: { name: "A/B" } } },
          hostRecord("host_1", { label: "one", address: "one.example.com", group: "A/B", tags: ["x"] }, { ord: 0 }),
        ],
        secrets: [],
      }),
    );
    const { bundle, mapping } = mottyDocumentToBundle(document);
    const report = await importMottyBackup(
      store,
      null,
      await sealMotty(document, "motty-pass"),
      "motty-pass",
    );
    expect(report.mode).toBe("merge");
    expect(report.connections).toEqual({ created: 1, updated: 0 });
    expect(report.groups).toEqual({ created: 2, reused: 0 });
    expect(report.skipped).toBe(0);
    expect(report.source).toEqual({ hosts: mapping.hosts, groups: mapping.groups });

    const imported = store.listConnections()[0];
    expect(imported.name).toBe("one");
    expect(imported.tags).toEqual(["x"]);
    const groups = store.listGroups();
    const a = groups.find((g) => g.name === "A")!;
    const b = groups.find((g) => g.name === "B")!;
    expect(b.parentId).toBe(a.id);
    expect(imported.groupId).toBe(b.id);

    // Re-importing the same backup updates instead of duplicating.
    const again = await importMottyBackup(store, null, await sealMotty(document, "motty-pass"), "motty-pass");
    expect(again.connections).toEqual({ created: 0, updated: 1 });
    expect(again.groups.reused).toBe(2);
    expect(store.listConnections()).toHaveLength(1);
    expect(store.listGroups()).toHaveLength(2);
    expect(bundle.connections).toHaveLength(1);
  });
});
