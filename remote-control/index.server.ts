import * as fs from "node:fs";
import * as path from "node:path";
import type { PluginServerContext } from "@getpaseo/plugin/server";
import type { PaseoApi } from "@getpaseo/client";
import { ConsoleEndpoint } from "./server/http-lifecycle";
import {
  consoleUrl,
  connectionLaunch,
  connectionsList,
  exportBundle,
  exportStatus,
  state,
  vaultSetup,
  vaultUnlock,
  vaultLock,
  workspaceActivity,
} from "./shared/rpc";
import { activityStream, type ActivityReason, type ActivitySnapshot } from "./shared/activity";
import {
  activitySnapshot,
  clearActivity,
  publishActivity,
  setActivityProvider,
  subscribeActivity,
} from "./server/activity";
import { buildExportBundle } from "./server/transfer";
import { resolvePluginVersion } from "./server/paths";
import { launchExternalWindow } from "./server/protocols/external";
import { archiveWarningsForWorkspace, ExternalSessionRegistry } from "./server/sessions";
import { Store } from "./server/store";
import { TerminalService } from "./server/terminals";
import { VaultService } from "./server/vault";
import { defaultSshConfigPath } from "./server/ssh-config";
import { loadSettings, saveSettings, validateSettingsPatch } from "./server/settings";
import { cloudflaredTunnelProvider } from "./server/tunnel";

export default function contribute(server: PluginServerContext): () => void {
  const paseoHome = process.env.PASEO_HOME ?? path.join(process.env.HOME ?? "", ".paseo");
  const store = new Store({ dbPath: `${paseoHome}/plugins/remote-control/remote-control.db` });

  // Settings live in the store (stage 0.25.11, G2): the console port, the
  // vault auto-lock, the pass store directory and the client overrides are
  // read once here and kept in `currentSettings`; every save applies them.
  let currentSettings = loadSettings(store, { storeDir: path.join(paseoHome, "pass-store") });

  // Whether the vault was unlocked at the last change, so the notification fires on
  // the unlocked -> locked edge only (setup, unlock and manual lock all emit).
  let vaultWasUnlocked = false;

  /**
   * 1.4.2: notifications go through Paseo's own centre (`server.notifications`,
   * 0.19.0) and open this plugin's screen — the same surface the panel uses. Every
   * send is best effort: a host without notifications must not break a launch.
   */
  const notify = (input: { title: string; body: string; key: string }): void => {
    void Promise.resolve(
      server.notifications.send({
        ...input,
        open: { type: "screen", screenId: "remote-control" },
      }),
    ).catch(() => undefined);
  };

  const vault = new VaultService({
    storeDir: currentSettings.storeDir,
    autoLockMs: currentSettings.autoLockMinutes * 60_000,
    log: (m) => console.log(m),
    // Stage 1.1.0: setup, unlock and lock (including the auto-lock timer) move
    // the "storage: unlocked" line in every open panel, not just the one that
    // asked.
    onChange: () => {
      publishActivity("vault");
      // 1.4.2: the auto-lock timer is a background action — the vault seals itself
      // while the user is elsewhere. Paseo's notification centre is where they will
      // notice, and the notification opens the panel that can unlock it.
      const unlocked = vault.status().unlocked;
      if (vaultWasUnlocked && !unlocked) {
        void notify({
          title: "Remote control vault locked",
          body: "The pass store is locked. Open Remote control to unlock it.",
          key: "remote-control.vault-locked",
        });
      }
      vaultWasUnlocked = unlocked;
    },
  });

  // The Paseo SDK (terminals, workspaces) reaches plugin code only through
  // the RPC handler context. Every handler below refreshes it, and the
  // console is always opened right after a `console-url` call, so the
  // TerminalService has a live API by the time a terminal is requested.
  let paseo: PaseoApi | null = null;
  const capture = (context: { paseo: PaseoApi }): PaseoApi => {
    paseo = context.paseo;
    return paseo;
  };

  const terminals = new TerminalService({
    paseo: () => paseo,
    store,
    vault,
    onChange: () => publishActivity("terminals"),
  });
  // RDP/VNC windows are detached desktop processes, not Paseo terminals: the
  // registry makes them visible and killable in the console's Sessions view.
  const sessions = new ExternalSessionRegistry();

  const endpoint = new ConsoleEndpoint({
    log: (m) => console.log(m),
    logError: (m) => console.error(m),
    terminals,
    sessions,
    store,
    vault,
    sshConfigPath: defaultSshConfigPath(),
    settings: {
      load: () => currentSettings,
      save: (patch) => {
        const previous = currentSettings;
        const next = saveSettings(store, validateSettingsPatch(previous, patch));
        currentSettings = next;
        vault.setAutoLockMs(next.autoLockMinutes * 60_000);
        if (next.storeDir !== previous.storeDir) vault.reconfigureStore(next.storeDir);
        const restart = next.consolePort !== previous.consolePort;
        if (restart) {
          // ConsoleEndpoint debounces and restarts the listener (0.25.11).
          endpoint.sync({ enabled: true, port: next.consolePort, accessToken: "" });
        }
        return { settings: next, restart };
      },
    },
  });

  // Live Sessions view (G1): a registered/killed/pruned RDP or VNC window is
  // pushed over SSE, so the table updates without waiting for its poll. The
  // same moment feeds the plugin subscription (stage 1.1.0), which is what the
  // Paseo-side panels read.
  // 1.4.2: an RDP/VNC window closing is exactly the event a user is not watching for
  // — the window is gone and the console tab is behind something else. Notify once
  // per session (the key), including the exit code, and stay quiet for a session
  // that started and ended while the plugin was down.
  const notifiedExits = new Set<string>();
  sessions.onChange = (list) => {
    endpoint.broadcast("sessions", { sessions: list });
    publishActivity("sessions");
    // 1.6.0: the set is bounded by the registry. A window that left the list
    // can never come back, so its id is dropped instead of being kept for the
    // life of the daemon (one string per finished window).
    const live = new Set(list.map((session) => session.id));
    for (const id of notifiedExits) {
      if (!live.has(id)) notifiedExits.delete(id);
    }
    for (const session of list) {
      if (session.state !== "exited" || notifiedExits.has(session.id)) continue;
      notifiedExits.add(session.id);
      if (session.exitedAt !== null && Date.now() - session.exitedAt > 5 * 60_000) continue;
      const how =
        session.signal !== null
          ? `killed by ${session.signal}`
          : `exit code ${session.exitCode ?? "unknown"}`;
      void notify({
        title: `${session.kind.toUpperCase()} session ended`,
        body: `${session.name}: ${how}.`,
        key: `remote-control.session-exit.${session.id}`,
      });
    }
  };

  endpoint.sync({ enabled: true, port: currentSettings.consolePort, accessToken: "" });
  void endpoint.settled();

  // One snapshot builder for every producer (stage 1.1.0): the terminal service,
  // the session registry, the vault and the console endpoint all answer here,
  // and `remote-control.activity` pushes the result to every client.
  const buildSnapshot = (reason: ActivityReason): ActivitySnapshot => {
    const v = vault.status();
    return {
      at: new Date().toISOString(),
      reason,
      listening: endpoint.status().listening,
      consoleUrl: endpoint.url(),
      vault: { initialized: v.initialized, unlocked: v.unlocked, entries: v.entries.length },
      terminals: terminals.liveTerminals().map((terminal) => ({
        id: terminal.id,
        workspaceId: terminal.workspaceId,
        name: terminal.name,
        connectionId: terminal.connectionId,
        kind: terminal.kind,
        startedAt: terminal.startedAt,
      })),
      sessions: sessions.list().map((session) => ({
        id: session.id,
        kind: session.kind,
        name: session.name,
        connectionId: session.connectionId,
        workspaceId: session.workspaceId,
        target: session.target,
        state: session.state,
        exitCode: session.exitCode,
        startedAt: session.startedAt,
        exitedAt: session.exitedAt,
      })),
    };
  };
  setActivityProvider(buildSnapshot);

  server.handle(consoleUrl, (input, context) => {
    capture(context);
    return { url: endpoint.url() };
  });
  server.handle(state, (input, context) => {
    capture(context);
    const status = endpoint.status();
    const v = vault.status();
    return {
      consoleUrl: status.url,
      listening: status.listening,
      version: resolvePluginVersion(),
      vault: { initialized: v.initialized, unlocked: v.unlocked, entries: v.entries.length },
    };
  });
  server.handle(vaultSetup, async (input, context) => {
    capture(context);
    return await vault.setup(input.password, input.keyId);
  });
  server.handle(vaultUnlock, async (input, context) => {
    capture(context);
    return await vault.unlock(input.password);
  });
  server.handle(vaultLock, (input, context) => {
    capture(context);
    vault.lock();
    return { ok: true };
  });
  server.handle(connectionsList, (input, context) => {
    capture(context);
    return {
      groups: store.listGroups().map((group) => ({
        id: group.id,
        name: group.name,
        parentId: group.parentId,
      })),
      connections: store.listConnections().map((connection) => ({
        id: connection.id,
        groupId: connection.groupId,
        name: connection.name,
        protocol: connection.protocol,
        host: connection.host,
        port: connection.port,
        username: connection.username,
        hasPassword: Boolean(connection.secretRefs?.passwordSecret ?? connection.secretRefs?.password),
      })),
    };
  });
  server.handle(connectionLaunch, async (input, context) => {
    const api = capture(context);
    const connection = store.getConnection(input.connectionId);
    if (!connection) throw new Error(`Connection not found: ${input.connectionId}`);
    // Stage 1.1.0 (Paseo 0.16.0 plugin metadata): the workspace remembers the
    // connection it was last opened for, so the badge, the New workspace item
    // and any other plugin can tell where this workspace belongs. Best effort
    // only — a host that rejects the patch does not fail the launch.
    const stamp = () =>
      api.workspaces
        .ref(input.workspaceId)
        .setMetadata({
          "remote-control": {
            connectionId: connection.id,
            connectionName: connection.name,
            protocol: connection.protocol,
            host: connection.host,
            at: new Date().toISOString(),
          },
        })
        .catch(() => undefined);
    if (connection.protocol === "ssh") {
      const terminal = await terminals.open({
        workspaceId: input.workspaceId,
        connectionId: connection.id,
      });
      await stamp();
      return { kind: "terminal" as const, terminalId: terminal.id, name: terminal.name };
    }
    const launched = await launchExternalWindow(connection, {
      vault,
      sessions,
      workspaceId: input.workspaceId,
      rdpBinary: currentSettings.rdpBinary,
      vncBinary: currentSettings.vncBinary,
      log: (message) => console.log(message),
    });
    await stamp();
    return {
      kind: "external" as const,
      pid: launched.pid,
      binary: launched.binary,
      ...(launched.sessionId ? { sessionId: launched.sessionId } : {}),
    };
  });

  // --- Live activity (Paseo 0.16.0 subscriptions, stage 1.1.0) -------------
  // Pushes the current snapshot on subscribe and again on every change, so the
  // panel, the screen and the workspace badge stop polling `state`.
  server.handle(activityStream, (_input, context) => {
    let closed = false;
    const initial = activitySnapshot("snapshot");
    // The first snapshot is not awaited: an `async` handler that resolves closes
    // the subscription on Paseo 0.21 (see the `return stop` below).
    if (initial) {
      void context.push(initial).catch((cause: unknown) => {
        console.warn(
          `[remote-control] activity push failed: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        );
      });
    }
    const unsubscribe = subscribeActivity((snapshot) => {
      if (closed) return;
      void context.push(snapshot).catch((cause: unknown) => {
        console.warn(
          `[remote-control] activity push failed: ${
            cause instanceof Error ? cause.message : String(cause)
          }`,
        );
      });
    });
    const stop = () => {
      closed = true;
      unsubscribe();
    };
    if (context.signal.aborted) {
      stop();
      return stop;
    }
    context.signal.addEventListener("abort", stop, { once: true });
    // Paseo 0.21 closes a subscription whose `async` handler resolves to
    // `undefined`, so the cleanup is returned instead of swallowed.
    return stop;
  });

  // Per-workspace counts for the sidebar row badge (stage 1.1.0): the ssh
  // terminals this plugin opened in the workspace plus the RDP/VNC windows the
  // console launched from it.
  server.handle(workspaceActivity, (input, context) => {
    capture(context);
    const ssh = terminals.liveSsh(input.workspaceId);
    const windows = sessions
      .list()
      .filter((session) => session.state === "running" && session.workspaceId === input.workspaceId);
    const newest = ssh[ssh.length - 1] ?? null;
    const connectionId = newest?.connectionId ?? windows[windows.length - 1]?.connectionId ?? null;
    const connection = connectionId ? store.getConnection(connectionId) : null;
    return {
      sessions: ssh.length + windows.length,
      connectionName: connection?.name ?? null,
      host: connection?.host ?? null,
    };
  });

  // Binary export (stage 1.1.0): the same bundle /api/export serves, written to
  // a file on the daemon host and handed back as bytes, so a client never has
  // to round-trip a large JSON file through a base64 string. A byte payload can
  // only be the whole RPC value, so the written file is reported separately.
  let lastExport: { path: string; bytes: number; at: string } | null = null;
  server.handle(exportBundle, async (input, context) => {
    capture(context);
    const result = await buildExportBundle(store, vault, {
      passphrase: input.passphrase ?? "",
      pluginVersion: resolvePluginVersion(),
    });
    const directory = path.join(paseoHome, "plugins", "remote-control", "exports");
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
    const file = path.join(directory, result.filename);
    fs.writeFileSync(file, result.content, { mode: 0o600 });
    const bytes = Buffer.from(result.content, "utf8");
    lastExport = { path: file, bytes: bytes.byteLength, at: new Date().toISOString() };
    return bytes;
  });

  server.handle(exportStatus, (input, context) => {
    capture(context);
    return lastExport;
  });

  // 1.4.2 (Paseo 0.19.0 tunnel providers): the console is a real HTTP application on
  // loopback and was the one surface here reachable only from this machine. The
  // provider reports itself unavailable — rather than failing the share action —
  // when cloudflared is not installed. See server/tunnel.ts.
  // The id is host-wide, and a host that loads this plugin twice in one process — the
  // 0.19.0 update path does — rejects the second registration. A rejected registration
  // must not fail the whole plugin: the provider is an optional surface. (1.4.3: it
  // did, and `paseo plugin update` rolled back every install of 1.4.2.)
  let removeTunnelProvider: (() => void) | null = null;
  try {
    removeTunnelProvider = server.registerTunnelProvider(
      cloudflaredTunnelProvider((message) => console.log(message)),
    );
  } catch (cause) {
    console.warn(
      `[remote-control] tunnel provider not registered: ${
        cause instanceof Error ? cause.message : String(cause)
      }`,
    );
  }

  // Paseo 0.22.2 `workspace.archive.before`: warn before archiving a workspace
  // that still has live Remote Control sessions (SSH terminals from this plugin
  // or RDP/VNC windows opened from it). Paseo blocks the archive until the user
  // forces it.
  const removeArchiveBeforeHook = server.addHook("workspace.archive.before", async (event) => {
    const warnings: Array<{ message: string; code?: string }> = archiveWarningsForWorkspace(
      sessions.list(),
      event.workspace.id,
    );
    const ssh = terminals.liveSsh(event.workspace.id);
    if (ssh.length > 0) {
      warnings.push({
        code: "remote-control-running-ssh",
        message:
          `Remote Control has ${ssh.length} running SSH terminal(s) in this workspace. ` +
          "Archiving ends them.",
      });
    }
    return { warnings };
  });

  console.log(`[remote-control] plugin ready (version ${resolvePluginVersion()})`);

  return async () => {
    removeArchiveBeforeHook();
    removeTunnelProvider?.();
    setActivityProvider(null);
    clearActivity();
    vault.lock();
    terminals.dispose();
    sessions.dispose();
    store.close();
    await endpoint.dispose();
  };
}
