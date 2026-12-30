import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as path from "node:path";
import type { VaultStatus } from "../shared/contracts";
import type { RuntimeSettings } from "../shared/settings";
import { resolveRoleDirs } from "./dirs";
import { EmbedJob } from "./embed/job";
import { transformersAvailability } from "./embed/local";
import { EnrichmentService } from "./enrichment";
import { writeEnrichmentState } from "./enrichment-state";
import type { VaultEvent } from "./obsidian-api";
import { queryProviderStatus } from "./embed/query";
import { memoryReport } from "./memory";
import { parseNote } from "./parse";
import { indexPathFor, modelsDir, resolveVaultRoot } from "./paths";
import { scanVault, type ScanOutcome } from "./scan";
import { BridgeStore } from "./store";
import { isExcluded, isIncluded, isIndexablePath, isPlanSystemPath, looksLikeVault, MAX_NOTE_BYTES } from "./vault";
import { DEFAULT_PLAN_ROOT, planRootSummary } from "./plan/paths";

/**
 * Owns the vault index for the plugin process.
 *
 * Nothing here is triggered by an agent: the indexer starts with the plugin,
 * reconfigures when the user changes settings, and otherwise works on its own
 * queue and timer. A missing `vaultPath` keeps it idle — that is the "ask
 * before the first scan" gate, expressed in code: no path, no index, no write.
 */

export interface IndexerState {
  lastScanAt: string | null;
  lastChangeAt: string | null;
  /** Summary of the last scan (0.10.11), so status can report what it skipped. */
  lastScan: ScanOutcome | null;
  lastFullScanAt: string | null;
  error: string | null;
  indexRunning: boolean;
  watching: boolean;
}

/**
 * Quiet period before embedding starts after watched-note changes (0.10.11).
 *
 * A Git pull or a Syncthing burst delivers dozens of file events in seconds; the
 * index flush is already debounced, but starting the embedding child on the
 * first flush meant several consecutive model loads. One short pause after the
 * last change turns a burst into one job.
 */
export const EMBEDDING_QUIET_MS = 12_000;

/**
 * A watch failure in words the user can act on (0.32.0).
 *
 * Linux reports a full inotify table as `ENOSPC`, which reads like a disk error
 * and sends the user looking in the wrong place. The limit is per user and one
 * `sysctl` raises it; until then the reconcile timer still keeps the index
 * current, so the message says that too.
 */
export function describeWatchFailure(cause: unknown): string {
  const message = cause instanceof Error ? cause.message : String(cause);
  const code = (cause as NodeJS.ErrnoException | null)?.code ?? "";
  if (code === "ENOSPC" || message.includes("ENOSPC")) {
    return (
      "the system's file-watch table is full (ENOSPC). Raise fs.inotify.max_user_watches " +
      "(for example `sudo sysctl fs.inotify.max_user_watches=524288`) or narrow Include folders. " +
      "The index still updates on the reconcile timer."
    );
  }
  return message;
}

export class VaultIndexer {
  private store: BridgeStore | null = null;
  private root: string | null = null;
  private watcher: fs.FSWatcher | null = null;
  private reconcileTimer: NodeJS.Timeout | null = null;
  private rescanTimer: NodeJS.Timeout | null = null;
  private pending = new Set<string>();
  private pendingTimer: NodeJS.Timeout | null = null;
  private scanning = false;
  private disposed = false;
  private settings: RuntimeSettings | null = null;
  private readonly embedJob = new EmbedJob();
  private readonly enrichment = new EnrichmentService(
    (event) => this.handleVaultEvent(event),
    (state) => writeEnrichmentState(state),
  );
  private state: IndexerState = {
    lastScanAt: null,
    lastChangeAt: null,
    lastScan: null,
    lastFullScanAt: null,
    error: null,
    indexRunning: false,
    watching: false,
  };

  private readonly statusListeners = new Set<() => void>();
  private embedTimer: NodeJS.Timeout | null = null;
  private embedNotifyTimer: NodeJS.Timeout | null = null;

  constructor(private readonly readSettings: () => Promise<RuntimeSettings>) {
    // Embedding progress is a status change like any other: push it, throttled so
    // one progress line per chunk cannot flood a subscriber.
    this.embedJob.setListener(() => {
      if (this.embedNotifyTimer) return;
      this.embedNotifyTimer = setTimeout(() => {
        this.embedNotifyTimer = null;
        this.notifyStatus();
      }, 750);
      this.embedNotifyTimer.unref?.();
    });
  }

  /**
   * Subscribes to status changes (0.9.11): a scan, a watched-note flush, a
   * reconcile, or a settings change. The plugin's `status-stream` subscription
   * pushes a fresh snapshot on every notification.
   */
  subscribeStatus(listener: () => void): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  private notifyStatus(): void {
    for (const listener of this.statusListeners) {
      try {
        listener();
      } catch {
        // A broken subscriber must never take indexing down with it.
      }
    }
  }

  /** Starts (or restarts) the indexer from the current settings. */
  async start(): Promise<void> {
    await this.reconfigure();
  }

  async stop(): Promise<void> {
    this.disposed = true;
    this.closeResources();
  }

  /**
   * Applies new settings: a changed vault path, include/exclude list or
   * tokenizer closes and reopens the index, then a scan runs.
   */
  async reconfigure(): Promise<void> {
    try {
      await this.applySettings();
    } finally {
      this.notifyStatus();
    }
  }

  /** Applies settings; `reconfigure` publishes the resulting status. */
  private async applySettings(): Promise<void> {
    const settings = await this.readSettings();
    this.settings = settings;
    const wantedRoot = settings.vaultPath.trim();

    if (wantedRoot.length === 0) {
      this.closeResources();
      this.state.error = null;
      return;
    }

    // `~` and home-relative values are accepted; `path.resolve` alone would
    // depend on the daemon's working directory.
    const resolvedRoot = resolveVaultRoot(wantedRoot);
    let isDirectory = false;
    try {
      isDirectory = fs.statSync(resolvedRoot).isDirectory();
    } catch {
      isDirectory = false;
    }
    if (!isDirectory) {
      this.closeResources();
      this.state.error = `Vault path '${wantedRoot}' is not a readable directory.`;
      return;
    }

    const rootChanged = this.root !== resolvedRoot;
    if (rootChanged || !this.store) {
      this.closeResources();
      this.root = resolvedRoot;
      try {
        this.store = new BridgeStore(indexPathFor(resolvedRoot), {
          stemming: settings.ftsStemming,
        });
      } catch (cause) {
        this.store = null;
        this.state.error = `Could not open the index: ${
          cause instanceof Error ? cause.message : String(cause)
        }`;
        return;
      }
    }

    this.state.error = null;
    if (!settings.indexingEnabled) {
      this.stopWatching();
      // No index to refresh, so live vault events have nothing to update.
      this.enrichment.stop();
      return;
    }

    await this.scanNow();
    this.startWatching();
    this.scheduleReconcile(settings.reconcileMinutes);
    // Optional and never blocking: a closed app must not delay indexing.
    void this.enrichment
      .configure(settings)
      .catch((cause) =>
        console.warn(
          `[obsidian-bridge] enrichment unavailable: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        ),
      );
  }

  /** Runs one scan on the plugin queue (also used by the reindex RPC). */
  async scanNow(): Promise<ScanOutcome | null> {
    if (!this.store || !this.root || !this.settings) return null;
    if (this.scanning) return null;
    this.scanning = true;
    this.state.indexRunning = true;
    try {
      const outcome = scanVault({
        root: this.root,
        store: this.store,
        settings: this.settings,
        force: true,
        log: (message) => console.warn(`[obsidian-bridge] ${message}`),
      });
      this.state.lastScanAt = new Date().toISOString();
      this.state.error = null;
      this.state.lastScan = outcome;
      if (outcome.full) this.state.lastFullScanAt = this.state.lastScanAt;
      this.ensureEmbeddings();
      return outcome;
    } catch (cause) {
      this.state.error = `Indexing failed: ${cause instanceof Error ? cause.message : String(cause)}`;
      console.error(`[obsidian-bridge] ${this.state.error}`);
      return null;
    } finally {
      this.scanning = false;
      this.state.indexRunning = false;
      this.notifyStatus();
    }
  }

  /** Snapshot for the `obsidian-bridge.status` RPC. */
  status(): VaultStatus {
    const attempt = <T,>(read: () => T, fallback: T): T => {
      try {
        return read();
      } catch {
        return fallback;
      }
    };
    const settings = this.settings;
    const model = settings?.embeddingModel ?? "";
    const vectors =
      this.store && model
        ? attempt(() => this.store!.embeddingStats(model), { chunks: 0, embedded: 0, stale: 0 })
        : { chunks: 0, embedded: 0, stale: 0 };
    const job = this.embedJob.snapshot();
    const provider = queryProviderStatus();
    const semanticEnabled = this.settings?.semanticSearch ?? false;
    // Enabled but unloadable is its own state: reporting coverage as `done`
    // while every query fails is the lie the live test caught (D1).
    const availability = transformersAvailability();
    const semanticState = !semanticEnabled
      ? "idle"
      : !availability.available
        ? "unavailable"
        : job.state === "running"
          ? "running"
          : job.state === "error"
            ? "error"
            : vectors.chunks > 0 && vectors.embedded >= vectors.chunks
              ? "done"
              : vectors.embedded > 0
                ? "running"
                : "idle";
    const emptyCounts = { notes: 0, chunks: 0, links: 0, unresolvedLinks: 0 };
    const counts = this.store ? attempt(() => this.store!.counts(), emptyCounts) : emptyCounts;
    const size = this.store ? attempt(() => this.store!.sizeBytes(), 0) : 0;
    const lastScanMs = this.store
      ? attempt(() => this.store!.getMeta("last_scan_ms"), null)
      : null;
    const lastFullScanMs = this.store
      ? attempt(() => this.store!.getMeta("last_full_scan_ms"), null)
      : null;
    const exists = this.root !== null;
    return {
      vaultPath: settings?.vaultPath ?? "",
      configured: settings !== null && settings.vaultPath.trim().length > 0,
      vaultExists: exists,
      isObsidianVault: this.root !== null && looksLikeVault(this.root),
      indexingEnabled: settings?.indexingEnabled ?? false,
      indexedNotes: counts.notes,
      indexedChunks: counts.chunks,
      indexedLinks: counts.links,
      unresolvedLinks: counts.unresolvedLinks,
      indexBytes: size,
      lastScanAt:
        this.state.lastScanAt ??
        (lastScanMs ? new Date(Number(lastScanMs)).toISOString() : null),
      lastChangeAt: this.state.lastChangeAt,
      scan: {
        full: this.state.lastScan?.full ?? false,
        at:
          this.state.lastScanAt ??
          (lastScanMs ? new Date(Number(lastScanMs)).toISOString() : null),
        tookMs: this.state.lastScan?.tookMs ?? 0,
        scanned: this.state.lastScan?.scanned ?? 0,
        removed: this.state.lastScan?.removed ?? 0,
        skipped: this.state.lastScan?.skipped ?? 0,
        unreadable: this.state.lastScan?.unreadable ?? 0,
      },
      lastFullScanAt:
        this.state.lastFullScanAt ??
        (lastFullScanMs ? new Date(Number(lastFullScanMs)).toISOString() : null),
      watching: this.state.watching,
      indexRunning: this.state.indexRunning,
      readOnly: settings?.readOnly ?? true,
      enrichment: this.enrichment.status(),
      directories: settings
        ? resolveRoleDirs(settings)
        : { workspace: "", inbox: null, out: null, raw: null },
      plan: settings
        ? planRootSummary(settings)
        : { root: DEFAULT_PLAN_ROOT, path: null, exists: false },
      dbPath: this.root ? indexPathFor(this.root) : null,
      error: this.state.error,
      embedding: {
        enabled: semanticEnabled,
        model,
        dtype: this.settings?.embeddingDtype ?? "",
        state: semanticState,
        chunks: vectors.chunks,
        embedded: vectors.embedded,
        stale: vectors.stale,
        done: job.done,
        total: job.total > 0 ? job.total : vectors.chunks,
        modelLoaded: provider.loaded,
        rssMb: job.rssMb ?? provider.rssMb,
        error:
          job.error ??
          provider.error ??
          (semanticEnabled && !availability.available ? availability.error : null),
        note: !semanticEnabled
          ? null
          : !availability.available
            ? vectors.embedded > 0
              ? "Vectors are already indexed, but this installation cannot embed a query. " +
                "Lexical search works; semantic ranking does not."
              : "This installation cannot load the embedding model; semantic ranking is off. " +
                "Lexical search works."
            : vectors.chunks > 0 && vectors.embedded < vectors.chunks
              ? "Embedding the vault in the background; lexical search works meanwhile."
              : null,
      },
      memory: memoryReport(process.memoryUsage().rss),
    };
  }

  private startWatching(): void {
    if (!this.root || this.watcher || !this.settings?.indexingEnabled) return;
    try {
      this.watcher = fs.watch(this.root, { recursive: true }, (_event, filename) => {
        const rel = typeof filename === "string" ? filename.replace(/\\/g, "/") : null;
        if (!rel) return;
        const settings = this.settings;
        if (!settings) return;
        // A folder rename, a delete or a move into `_archive`/`__history` does
        // not name one note: the per-file flush cannot know which rows vanished,
        // so it is answered with a reconciliation pass. Without this, search
        // kept returning archived paths until a manual `obsidian_index`
        // (live test N3).
        if (!isIndexablePath(rel) || isPlanSystemPath(rel)) {
          this.scheduleRescan();
          return;
        }
        if (!isIncluded(rel, settings.includeFolders)) return;
        if (isExcluded(rel, settings.excludeGlobs)) return;
        this.pending.add(rel);
        this.schedulePendingFlush();
      });
      this.watcher.on("error", (cause) => {
        this.state.error = `File watch lost: ${describeWatchFailure(cause)}`;
        this.stopWatching();
      });
      this.state.watching = true;
    } catch (cause) {
      // Recursive watch is unavailable on some platforms: the reconcile timer
      // still keeps the index current, just with a delay.
      this.state.watching = false;
      this.state.error = `File watch unavailable: ${describeWatchFailure(cause)}`;
      console.warn(
        `[obsidian-bridge] watch unavailable, relying on reconcile: ${describeWatchFailure(cause)}`,
      );
    }
  }

  private stopWatching(): void {
    if (this.watcher) {
      try {
        this.watcher.close();
      } catch {
        // already closed
      }
      this.watcher = null;
    }
    this.state.watching = false;
    if (this.pendingTimer) {
      clearTimeout(this.pendingTimer);
      this.pendingTimer = null;
    }
    this.pending.clear();
  }

  private scheduleReconcile(minutes: number): void {
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
    const interval = Math.max(1, minutes) * 60_000;
    this.reconcileTimer = setInterval(() => {
      if (this.disposed) return;
      void this.reconcile();
    }, interval);
    // Do not keep the process alive just for the timer.
    this.reconcileTimer.unref?.();
  }

  private async reconcile(): Promise<void> {
    if (!this.store || !this.root || !this.settings || this.scanning) return;
    this.scanning = true;
    this.state.indexRunning = true;
    try {
      const outcome = scanVault({
        root: this.root,
        store: this.store,
        settings: this.settings,
        log: (message) => console.warn(`[obsidian-bridge] ${message}`),
      });
      this.state.lastScanAt = new Date().toISOString();
      this.state.error = null;
      this.state.lastScan = outcome;
      this.ensureEmbeddings();
    } catch (cause) {
      this.state.error = `Reconcile failed: ${cause instanceof Error ? cause.message : String(cause)}`;
    } finally {
      this.scanning = false;
      this.state.indexRunning = false;
      this.notifyStatus();
    }
  }

  private schedulePendingFlush(): void {
    if (this.pendingTimer) clearTimeout(this.pendingTimer);
    this.pendingTimer = setTimeout(() => {
      this.pendingTimer = null;
      void this.flushPending();
    }, 1500);
    this.pendingTimer.unref?.();
  }

  /** Debounced reconciliation after a change that may have removed notes. */
  private scheduleRescan(): void {
    if (this.rescanTimer) return;
    this.rescanTimer = setTimeout(() => {
      this.rescanTimer = null;
      void this.reconcile();
    }, 1500);
    this.rescanTimer.unref?.();
  }

  private async flushPending(): Promise<void> {
    if (!this.store || !this.root || !this.settings) return;
    const paths = [...this.pending];
    this.pending.clear();
    if (paths.length === 0) return;

    let changed = false;
    for (const rel of paths) {
      const absolute = path.join(this.root, rel);
      let stat: fs.Stats | null = null;
      try {
        stat = fs.statSync(absolute);
      } catch {
        stat = null;
      }
      try {
        if (!stat || !stat.isFile()) {
          this.store.deleteNote(rel);
          changed = true;
          // A directory event may hide many removed notes under its prefix.
          if (stat?.isDirectory()) this.scheduleRescan();
          continue;
        }
        if (isPlanSystemPath(rel)) {
          // A note moved into `_archive` or `__history` leaves the index.
          this.store.deleteNote(rel);
          changed = true;
          continue;
        }
        // The same size cap the scanner applies: a watched change must not read
        // a multi-gigabyte attachment into memory (0.31.28).
        if (stat.size > MAX_NOTE_BYTES) {
          this.store.deleteNote(rel);
          changed = true;
          continue;
        }
        const text = fs.readFileSync(absolute, "utf-8");
        this.store.upsertNote({
          relPath: rel,
          parsed: parseNote(text, rel),
          mtimeMs: stat.mtimeMs,
          size: stat.size,
          hash: crypto.createHash("sha1").update(text).digest("hex"),
        });
        changed = true;
      } catch (cause) {
        console.warn(
          `[obsidian-bridge] could not update ${rel}: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        );
      }
    }
    if (changed) {
      try {
        this.store.resolveLinks();
        this.state.lastChangeAt = new Date().toISOString();
        this.store.setMeta("last_scan_ms", String(Date.now()));
        // 0.10.11: a burst of watched changes waits for a quiet period, so one
        // batch becomes one embedding job instead of several model loads.
        this.scheduleEmbeddings();
      } catch (cause) {
        this.state.error = `Link resolution failed: ${
          cause instanceof Error ? cause.message : String(cause)
        }`;
      }
      this.notifyStatus();
    }
  }

  /** Debounces the embedding job behind a burst of watched changes. */
  private scheduleEmbeddings(): void {
    if (this.embedTimer) clearTimeout(this.embedTimer);
    this.embedTimer = setTimeout(() => {
      this.embedTimer = null;
      this.ensureEmbeddings();
    }, EMBEDDING_QUIET_MS);
    this.embedTimer.unref?.();
  }

  /**
   * Starts the short-lived embedding process when vectors are missing.
   *
   * Runs in the background: the lexical index is usable immediately, and the
   * child process exits with the ~1 GB peak it needed, instead of keeping it in
   * the daemon.
   */
  private ensureEmbeddings(): void {
    const settings = this.settings;
    const store = this.store;
    const root = this.root;
    if (!settings || !store || !root) return;
    if (!settings.semanticSearch) {
      this.embedJob.stop();
      return;
    }
    // Without the package every run ends in the same error; do not spawn it.
    if (!transformersAvailability().available) {
      this.embedJob.stop();
      return;
    }
    if (this.embedJob.running) return;
    let pending = 0;
    try {
      pending = store.chunksToEmbed(settings.embeddingModel, 1).length;
    } catch (cause) {
      this.state.error = `Could not read the embedding queue: ${
        cause instanceof Error ? cause.message : String(cause)
      }`;
      return;
    }
    if (pending === 0) return;
    this.embedJob.start({
      dbPath: indexPathFor(root),
      model: settings.embeddingModel,
      dtype: settings.embeddingDtype,
      cacheDir: modelsDir(),
      stemming: settings.ftsStemming,
    });
  }

  /**
   * Obsidian vault events supplement the filesystem watcher: a rename or a
   * metadata change that `fs.watch` reports late still lands in the pending
   * queue, and the normal flush turns it into an index update.
   */
  private handleVaultEvent(event: VaultEvent): void {
    const settings = this.settings;
    if (!settings) return;
    const paths = [event.path, event.type === "rename" ? event.oldPath : null];
    let queued = false;
    for (const candidate of paths) {
      if (!candidate) continue;
      const rel = candidate.replace(/\\/g, "/").replace(/^\/+/, "");
      // A rename reports the new and the old path; a move into a system folder
      // or a directory event is reconciled instead of flushed one note at a time.
      if (!isIndexablePath(rel) || isPlanSystemPath(rel)) {
        this.scheduleRescan();
        continue;
      }
      if (!isIncluded(rel, settings.includeFolders)) continue;
      if (isExcluded(rel, settings.excludeGlobs)) continue;
      this.pending.add(rel);
      queued = true;
    }
    if (queued) this.schedulePendingFlush();
  }

  private closeResources(): void {
    if (this.embedTimer) {
      clearTimeout(this.embedTimer);
      this.embedTimer = null;
    }
    if (this.rescanTimer) {
      clearTimeout(this.rescanTimer);
      this.rescanTimer = null;
    }
    if (this.embedNotifyTimer) {
      clearTimeout(this.embedNotifyTimer);
      this.embedNotifyTimer = null;
    }
    this.embedJob.stop();
    this.enrichment.stop();
    this.stopWatching();
    if (this.reconcileTimer) {
      clearInterval(this.reconcileTimer);
      this.reconcileTimer = null;
    }
    if (this.store) {
      try {
        this.store.close();
      } catch {
        // already closed
      }
      this.store = null;
    }
    this.root = null;
    this.state.watching = false;
  }
}
