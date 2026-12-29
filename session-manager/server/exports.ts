import * as fs from "node:fs";
import * as path from "node:path";
import { configuredDataDirPath } from "./data-dir";
import { isProviderDisabled } from "./session-manager";
import { providerById } from "./providers/registry";
import { paseoHome, safeFileSegment } from "./util";

/**
 * "Export before delete" writes one file per session into the Paseo home
 * directory, so the transcripts of a destructive cleanup stay recoverable
 * without the plugin asking for a file picker it cannot show.
 *
 * A transcript is the agent's whole conversation, which can hold paths, source
 * code and secrets the user pasted, so the export directory is created `0o700`
 * and every written file is re-moded to `0o600`. The adapters write the file
 * themselves (`server/providers/*`), which is why the mode is applied here,
 * once, right after a successful export.
 */
export function exportDirectory(): string {
  const dataDir = configuredDataDirPath();
  // 0.23.0: exports live inside the plugin data directory. Without
  // `server.dataDir` (older host, tests) the legacy home-level folder stays.
  return dataDir !== null
    ? path.join(dataDir, "exports")
    : path.join(paseoHome(), "session-manager-exports");
}

export interface ExportOutcome {
  exported: boolean;
  path: string | null;
  bytes: number | null;
  error: string | null;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function exportAgentSession(input: {
  provider: string;
  id: string;
}): Promise<ExportOutcome> {
  const adapter = providerById(input.provider);
  if (!adapter) {
    return { exported: false, path: null, bytes: null, error: `Unknown provider "${input.provider}"` };
  }
  if (isProviderDisabled(adapter.id)) {
    return {
      exported: false,
      path: null,
      bytes: null,
      error: `${adapter.label} is disabled in session-manager settings`,
    };
  }
  if (!adapter.exportSession) {
    return {
      exported: false,
      path: null,
      bytes: null,
      error: `${adapter.label} does not support export; the session can only be deleted`,
    };
  }

  const directory = exportDirectory();
  const outPath = path.join(
    directory,
    `${adapter.id}-${safeFileSegment(input.id)}.${adapter.exportExtension ?? "json"}`,
  );

  try {
    fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  } catch (error) {
    return { exported: false, path: null, bytes: null, error: messageOf(error) };
  }

  try {
    const result = await adapter.exportSession({ id: input.id, outPath });
    if (!result.ok) {
      return { exported: false, path: null, bytes: null, error: result.error };
    }
    try {
      fs.chmodSync(outPath, 0o600);
    } catch {
      // The export itself succeeded; a filesystem without chmod keeps the
      // mode it chose, which is still the user's own home directory.
    }
    return { exported: true, path: outPath, bytes: result.bytes, error: null };
  } catch (error) {
    return { exported: false, path: null, bytes: null, error: messageOf(error) };
  }
}
