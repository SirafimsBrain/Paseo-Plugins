// Import of connections from a Motty backup (`internal/backup` in
// t8y2/motty, written by *Backup & sync → Export*). The file is one JSON
// envelope: {format:"motty-backup", version, kdf:{name:"argon2id", time,
// memory_kib, threads, salt}, nonce, data} where `data` is
// AES-256-GCM(ciphertext||tag) under
// argon2id(password, salt, time, memory_kib, threads) and the envelope
// header (format/version/kdf name+costs/salt) is the GCM additional data.
//
// The plaintext document holds records — hosts, groups, credentials and the
// rest of Motty's configuration — plus the saved secrets as plaintext
// `{name, value, stamp}` entries. Only `host`, `group` and `credential`
// records with protocol ssh/rdp/vnc are mapped; everything else (telnets,
// serial, WSL, snippets, notes, forwards, sessions, known_hosts, OTP and key
// material) is skipped and counted.
//
// The mapping produces the plugin's own ExportBundle and hands it to
// importBundle(), so group nesting, merge matching, secret storage and the
// replace mode stay in one place.

import * as crypto from "node:crypto";
import { promisify } from "node:util";
import { z } from "zod";
import { defaultPortFor } from "../shared/protocols";
import { RDP_BPP } from "../shared/rdp-fields";
import { VNC_COLOR_DEPTHS, VNC_ENCODINGS } from "../shared/vnc-fields";
import {
  EXPORT_FORMAT,
  EXPORT_VERSION,
  importBundle,
  type ExportBundle,
  type ImportReport,
} from "./transfer";
import type { Store } from "./store";
import type { VaultService } from "./vault";

export const MOTTY_FORMAT = "motty-backup";
/** Highest backup epoch this importer understands (`backup.version`). */
export const MOTTY_MAX_VERSION = 2;
/** Motty refuses to read or write a backup bigger than 64 MiB. */
export const MOTTY_MAX_BYTES = 64 * 1024 * 1024;

// ---------- envelope ----------

const mottyKdfSchema = z.object({
  name: z.string(),
  time: z.number().int(),
  memory_kib: z.number().int(),
  threads: z.number().int(),
  salt: z.string().min(1),
});

const mottyEnvelopeSchema = z.object({
  format: z.literal(MOTTY_FORMAT),
  version: z.number().int(),
  kdf: mottyKdfSchema,
  nonce: z.string().min(1),
  data: z.string().min(1),
});

export type MottyEnvelope = z.infer<typeof mottyEnvelopeSchema>;

/** `format/version/kdfName/time/memoryKiB/threads/` + salt bytes, as Go builds it. */
export function mottyAdditionalData(envelope: Pick<MottyEnvelope, "format" | "version" | "kdf">): Buffer {
  const { kdf } = envelope;
  const header = `${envelope.format}/${envelope.version}/${kdf.name}/${kdf.time}/${kdf.memory_kib}/${kdf.threads}/`;
  return Buffer.concat([Buffer.from(header, "utf8"), Buffer.from(kdf.salt, "base64")]);
}

interface Argon2Options {
  message: Buffer;
  nonce: Buffer;
  parallelism: number;
  tagLength: number;
  memory: number;
  passes: number;
}

type Argon2Callback = (error: Error | null, derivedKey: Buffer) => void;
type Argon2Impl = (algorithm: string, options: Argon2Options, callback: Argon2Callback) => void;

/**
 * `node:crypto.argon2` (Node 24+) is callback-only — it returns nothing when the
 * callback is omitted — and is absent from the older @types/node this plugin
 * pins, so it is reached through a narrow cast and promisified.
 */
export async function deriveArgon2idKey(password: string, kdf: MottyEnvelope["kdf"]): Promise<Buffer> {
  const impl = (crypto as unknown as { argon2?: Argon2Impl }).argon2;
  if (typeof impl !== "function") {
    throw new Error("this Node runtime cannot derive Argon2id keys (node:crypto.argon2 is missing)");
  }
  const derive = promisify(impl) as (algorithm: string, options: Argon2Options) => Promise<Buffer>;
  return await derive("argon2id", {
    message: Buffer.from(password, "utf8"),
    nonce: Buffer.from(kdf.salt, "base64"),
    parallelism: kdf.threads,
    tagLength: 32,
    memory: kdf.memory_kib,
    passes: kdf.time,
  });
}

/** Parse the readable envelope and check everything before the KDF runs. */
export function parseMottyEnvelope(fileText: string): MottyEnvelope {
  if (Buffer.byteLength(fileText, "utf8") > MOTTY_MAX_BYTES) {
    throw new Error("this Motty backup is larger than 64 MiB");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(fileText);
  } catch {
    throw new Error("not a valid JSON file");
  }
  if (!parsed || typeof parsed !== "object" || (parsed as { format?: unknown }).format !== MOTTY_FORMAT) {
    throw new Error("not a Motty backup file (expected a .mottybak export with format \"motty-backup\")");
  }
  const envelope = mottyEnvelopeSchema.safeParse(parsed);
  if (!envelope.success) {
    const issue = envelope.error.issues[0];
    throw new Error(
      `not a valid Motty backup file${issue ? ` (${issue.path.join(".") || "file"}: ${issue.message})` : ""}`,
    );
  }
  const value = envelope.data;
  if (value.version > MOTTY_MAX_VERSION) {
    throw new Error(
      `this Motty backup was made by a newer version of Motty (format version ${value.version}; this plugin understands ${MOTTY_MAX_VERSION})`,
    );
  }
  if (value.kdf.name !== "argon2id") {
    throw new Error(`this Motty backup uses an unsupported key derivation: ${value.kdf.name}`);
  }
  if (
    value.kdf.time < 1 ||
    value.kdf.time > 16 ||
    value.kdf.memory_kib < 8 ||
    value.kdf.memory_kib > 1 << 20 ||
    value.kdf.threads < 1 ||
    value.kdf.threads > 16 ||
    Buffer.from(value.kdf.salt, "base64").length < 8
  ) {
    throw new Error("this Motty backup carries invalid key-derivation costs");
  }
  return value;
}

/** Open the envelope and return the plaintext document JSON. */
export async function decryptMottyBackup(fileText: string, password: string): Promise<string> {
  const envelope = parseMottyEnvelope(fileText);
  if (password.length === 0) {
    throw new Error("this Motty backup is encrypted: enter the password it was exported with");
  }
  const key = await deriveArgon2idKey(password, envelope.kdf);
  const nonce = Buffer.from(envelope.nonce, "base64");
  const sealed = Buffer.from(envelope.data, "base64");
  if (nonce.length !== 12 || sealed.length < 16) {
    throw new Error("not a valid Motty backup file (malformed nonce or ciphertext)");
  }
  const tag = sealed.subarray(sealed.length - 16);
  const ciphertext = sealed.subarray(0, sealed.length - 16);
  const decipher = crypto.createDecipheriv("aes-256-gcm", key, nonce);
  decipher.setAAD(mottyAdditionalData(envelope));
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("wrong password for this Motty backup, or the file was changed");
  }
}

// ---------- document ----------

const mottyRecordSchema = z.looseObject({
  kind: z.string(),
  id: z.string(),
  deleted: z.boolean().optional(),
  payload: z
    .looseObject({
      o: z.number().optional(),
      d: z.unknown().optional(),
    })
    .optional(),
});

const mottySecretSchema = z.looseObject({
  name: z.string(),
  value: z.string().optional(),
  deleted: z.boolean().optional(),
});

/** `savedHost` from internal/workbench/persist.go — only the fields that matter here. */
const mottyHostSchema = z.looseObject({
  id: z.string().optional(),
  label: z.string().optional(),
  group: z.string().optional(),
  tags: z.array(z.string()).optional(),
  notes: z.string().optional(),
  address: z.string().optional(),
  user: z.string().optional(),
  port: z.number().int().optional(),
  protocol: z.string().optional(),
  credential: z.string().optional(),
  clipboard: z.boolean().optional(),
  color_depth: z.number().int().optional(),
  microphone: z.boolean().optional(),
  all_monitors: z.boolean().optional(),
  no_audio: z.boolean().optional(),
  desktop_width: z.number().int().optional(),
  desktop_height: z.number().int().optional(),
  desktop_encoding: z.string().optional(),
  standard_security: z.boolean().optional(),
  tls_only: z.boolean().optional(),
  via_ssh: z.boolean().optional(),
});

const mottyCredentialSchema = z.looseObject({
  id: z.string().optional(),
  name: z.string().optional(),
  user: z.string().optional(),
});

const mottyGroupSchema = z.looseObject({
  name: z.string().optional(),
});

export interface MottyDocument {
  created?: string;
  device?: string;
  format?: number;
  writer?: string;
  records: z.infer<typeof mottyRecordSchema>[];
  secrets: z.infer<typeof mottySecretSchema>[];
}

export function parseMottyDocument(plaintext: string): MottyDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw new Error("the Motty backup does not contain a JSON document");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("the Motty backup does not contain a JSON document");
  }
  const source = parsed as Record<string, unknown>;
  const records = Array.isArray(source.records) ? source.records : [];
  const secrets = Array.isArray(source.secrets) ? source.secrets : [];
  return {
    created: typeof source.created === "string" ? source.created : undefined,
    device: typeof source.device === "string" ? source.device : undefined,
    format: typeof source.format === "number" ? source.format : undefined,
    writer: typeof source.writer === "string" ? source.writer : undefined,
    records: records.flatMap((entry) => {
      const record = mottyRecordSchema.safeParse(entry);
      return record.success ? [record.data] : [];
    }),
    secrets: secrets.flatMap((entry) => {
      const secret = mottySecretSchema.safeParse(entry);
      return secret.success ? [secret.data] : [];
    }),
  };
}

// ---------- mapping ----------

export interface MottyMappingReport {
  /** Connections mapped into the bundle (ssh/rdp/vnc, live records only). */
  hosts: number;
  /** Groups in the bundle (every folder path used by a host or a group record). */
  groups: number;
  /** Hosts left out: deleted tombstones and protocols the plugin does not run. */
  skipped: number;
}

export interface MottyBundle {
  bundle: ExportBundle;
  mapping: MottyMappingReport;
}

/** Motty's group folder separator; empty segments are dropped like Motty does. */
function normalizeGroupPath(path: string): string {
  return path
    .split("/")
    .map((segment) => segment.trim())
    .filter((segment) => segment.length > 0)
    .join("/");
}

function mapProtocol(raw: string | undefined): "ssh" | "rdp" | "vnc" | null {
  const value = (raw ?? "").trim().toLowerCase();
  if (value === "" || value === "ssh") return "ssh";
  if (value === "rdp") return "rdp";
  if (value === "vnc") return "vnc";
  return null;
}

function uniqueTags(tags: string[] | undefined): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags ?? []) {
    const tag = raw.trim();
    if (tag.length === 0 || seen.has(tag)) continue;
    seen.add(tag);
    out.push(tag);
  }
  return out;
}

function rdpPayload(host: z.infer<typeof mottyHostSchema>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (host.clipboard !== undefined) payload.clipboard = host.clipboard;
  if (host.microphone !== undefined) payload.microphone = host.microphone;
  if (host.all_monitors !== undefined) payload.multimon = host.all_monitors;
  // Motty's "no audio" is FreeRDP's /audio-mode:2 (do not play).
  if (host.no_audio !== undefined) payload.sound = host.no_audio ? "2" : "0";
  if (host.standard_security) payload.sec = "rdp";
  else if (host.tls_only) payload.sec = "tls";
  const bpp = host.color_depth ? String(host.color_depth) : "";
  if ((RDP_BPP as readonly string[]).includes(bpp)) payload.bpp = bpp;
  if (host.desktop_width && host.desktop_width > 0) payload.width = host.desktop_width;
  if (host.desktop_height && host.desktop_height > 0) payload.height = host.desktop_height;
  return payload;
}

function vncPayload(host: z.infer<typeof mottyHostSchema>): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  // Motty has one clipboard switch for the whole desktop; the plugin splits
  // it into the two directions.
  if (host.clipboard !== undefined) {
    payload.acceptClipboard = host.clipboard;
    payload.sendClipboard = host.clipboard;
  }
  const depth = host.color_depth ? String(host.color_depth) : "";
  if ((VNC_COLOR_DEPTHS as readonly string[]).includes(depth)) payload.colorDepth = depth;
  const encoding = (host.desktop_encoding ?? "").trim();
  if (encoding.length > 0) {
    const match = (VNC_ENCODINGS as readonly string[]).find((value) => value.toLowerCase() === encoding.toLowerCase());
    if (match) payload.encoding = match;
  }
  // `via_ssh` (a desktop reached through an SSH tunnel) has no portable
  // equivalent here: the plugin's VNC payload has no tunnel hop.
  return payload;
}

function payloadFor(
  protocol: "ssh" | "rdp" | "vnc",
  host: z.infer<typeof mottyHostSchema>,
): Record<string, unknown> {
  if (protocol === "rdp") return rdpPayload(host);
  if (protocol === "vnc") return vncPayload(host);
  return {};
}

/**
 * Motty keeps a host password under its credential (`credential:<id>`) or
 * under the host itself (`host:<catalog id>:password`, VNC system accounts
 * under `host:<id>:vnc-system-password:<user>`); backups written before that
 * scheme use `password:<account>@<address>:<port>`. Every candidate is tried,
 * most specific first.
 */
function passwordFor(
  host: z.infer<typeof mottyHostSchema>,
  recordId: string,
  protocol: "ssh" | "rdp" | "vnc",
  secrets: Map<string, string>,
): string | undefined {
  const candidates: string[] = [];
  if (host.credential) candidates.push(`credential:${host.credential}`);
  if (recordId) {
    candidates.push(`host:${recordId}:password`);
    if (protocol === "vnc" && host.user) candidates.push(`host:${recordId}:vnc-system-password:${host.user}`);
  }
  const address = (host.address ?? "").trim();
  if (address) {
    const ports = new Set<number>();
    if (host.port && host.port > 0) ports.add(host.port);
    ports.add(defaultPortFor(protocol));
    const accounts = new Set<string>();
    if (host.user) {
      accounts.add(host.user);
      accounts.add(`rdp:${host.user}`);
      accounts.add(`vnc:${host.user}`);
    }
    accounts.add("vnc");
    for (const account of accounts) {
      for (const port of ports) candidates.push(`password:${account}@${address}:${port}`);
    }
  }
  for (const name of candidates) {
    const value = secrets.get(name);
    if (value !== undefined && value.length > 0) return value;
  }
  return undefined;
}

/**
 * Map a parsed Motty document onto the plugin's export bundle. `pluginVersion`
 * only stamps the bundle header.
 */
export function mottyDocumentToBundle(document: MottyDocument, options: { pluginVersion?: string } = {}): MottyBundle {
  const skippedRecords = document.records.filter((record) => record.deleted === true);
  const live = document.records.filter((record) => record.deleted !== true);

  const secrets = new Map<string, string>();
  for (const secret of document.secrets) {
    if (secret.deleted === true) continue;
    if (typeof secret.value !== "string" || secret.value.length === 0) continue;
    secrets.set(secret.name, secret.value);
  }

  const credentials = new Map<string, { user: string }>();
  for (const record of live) {
    if (record.kind !== "credential") continue;
    const payload = mottyCredentialSchema.safeParse(record.payload?.d ?? {});
    if (!payload.success) continue;
    credentials.set(record.id, { user: (payload.data.user ?? "").trim() });
  }

  // Every folder path, from explicit group records and from the hosts that
  // sit in them; each prefix is a nested group in the bundle.
  const groupPaths = new Set<string>();
  const addGroupPath = (raw: string | undefined): string => {
    const path = normalizeGroupPath(raw ?? "");
    if (path.length === 0) return "";
    const segments = path.split("/");
    for (let index = 1; index <= segments.length; index += 1) {
      groupPaths.add(segments.slice(0, index).join("/"));
    }
    return path;
  };
  for (const record of live) {
    if (record.kind !== "group") continue;
    const payload = mottyGroupSchema.safeParse(record.payload?.d ?? {});
    if (!payload.success) continue;
    addGroupPath(payload.data.name ?? record.id);
  }

  const connections: ExportBundle["connections"] = [];
  let skipped = skippedRecords.length;
  document.records.forEach((record, index) => {
    if (record.deleted === true) return;
    if (record.kind !== "host") return;
    const host = mottyHostSchema.safeParse(record.payload?.d ?? {});
    if (!host.success) {
      skipped += 1;
      return;
    }
    const protocol = mapProtocol(host.data.protocol);
    const address = (host.data.address ?? "").trim();
    if (!protocol || address.length === 0) {
      skipped += 1;
      return;
    }
    const recordId = record.id || host.data.id || "";
    const groupPath = addGroupPath(host.data.group);

    const credentialUser = host.data.credential ? (credentials.get(host.data.credential)?.user ?? "") : "";
    let username = (host.data.user ?? "").trim();
    let domain: string | undefined;
    if (protocol === "rdp" && username.includes("\\")) {
      const separator = username.indexOf("\\");
      domain = username.slice(0, separator);
      username = username.slice(separator + 1);
    }
    if (username.length === 0 && credentialUser.length > 0) username = credentialUser;

    const payload = payloadFor(protocol, host.data);
    if (domain) payload.domain = domain;

    const password = passwordFor(host.data, recordId, protocol, secrets);
    const name = (host.data.label ?? "").trim() || address;
    const rawSort = record.payload?.o;
    connections.push({
      id: `motty_${recordId || index}`,
      groupId: groupPath.length > 0 ? `motty:${groupPath}` : null,
      name,
      protocol,
      host: address,
      port: host.data.port && host.data.port > 0 ? host.data.port : null,
      username,
      payload,
      sortOrder: typeof rawSort === "number" ? rawSort : index,
      tags: uniqueTags(host.data.tags),
      note: (host.data.notes ?? "").trim(),
      ...(password !== undefined ? { secrets: { password } } : {}),
    });
  });

  const groups: ExportBundle["groups"] = [];
  for (const path of [...groupPaths].sort((left, right) => left.split("/").length - right.split("/").length || left.localeCompare(right))) {
    const segments = path.split("/");
    const parentPath = segments.slice(0, -1).join("/");
    groups.push({
      id: `motty:${path}`,
      parentId: parentPath.length > 0 ? `motty:${parentPath}` : null,
      name: segments[segments.length - 1],
      sortOrder: 0,
    });
  }

  return {
    bundle: {
      format: EXPORT_FORMAT,
      version: EXPORT_VERSION,
      exportedAt: new Date().toISOString(),
      pluginVersion: options.pluginVersion,
      groups,
      connections,
    },
    mapping: { hosts: connections.length, groups: groups.length, skipped },
  };
}

// ---------- import ----------

export interface MottyImportReport extends ImportReport {
  skipped: number;
  source: { hosts: number; groups: number };
}

/**
 * Decrypt a `.mottybak` file and import its ssh/rdp/vnc hosts, groups, tags,
 * notes and stored passwords. Merge is the default: a connection that matches
 * on protocol+host+port+username+name is updated, anything else is created.
 */
export async function importMottyBackup(
  store: Store,
  vault: VaultService | null,
  fileText: string,
  password: string,
  options: { mode?: "merge" | "replace"; pluginVersion?: string } = {},
): Promise<MottyImportReport> {
  const plaintext = await decryptMottyBackup(fileText, password);
  const document = parseMottyDocument(plaintext);
  const { bundle, mapping } = mottyDocumentToBundle(document, {
    ...(options.pluginVersion !== undefined ? { pluginVersion: options.pluginVersion } : {}),
  });
  const report = await importBundle(store, vault, bundle, { mode: options.mode ?? "merge" });
  return { ...report, skipped: mapping.skipped, source: { hosts: mapping.hosts, groups: mapping.groups } };
}
