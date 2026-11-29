import type { AgentMcpId } from "../shared/contracts";
import { clineMcpStatus, registerClineMcp, unregisterClineMcp } from "./cline-mcp";
import {
  kiloMcpStatus,
  opencodeMcpStatus,
  registerKiloMcp,
  registerOpencodeMcp,
  unregisterKiloMcp,
  unregisterOpencodeMcp,
} from "./opencode-mcp";
import { piMcpStatus, registerPiMcp, unregisterPiMcp } from "./pi-mcp";

/**
 * Per-agent MCP registration, driven by the settings screen (0.29.25).
 *
 * Until 0.29.25 the four config writers were called by a declarative sync loop:
 * a stored switch decided what each agent's config file contained, and the loop
 * ran on load, on every settings change and on a five-minute timer. That made
 * "remove" impossible to keep: the next pass wrote the entry back.
 *
 * The screen now has one row per agent with Register / Re-register and Remove
 * buttons, so registration is an explicit action and nothing rewrites a file
 * behind the user's back. This module is the single place that maps the row id
 * from the RPC contract to the writer for that agent — adding an agent is one
 * entry here instead of a branch in the plugin server.
 */

export interface AgentMcpState {
  path: string;
  detected: boolean;
  installed: boolean;
  upToDate: boolean | null;
  error: string | null;
}

export interface AgentMcpTarget {
  id: AgentMcpId;
  label: string;
  status(): AgentMcpState;
  register(): { ok: boolean; error: string | null };
  unregister(): { ok: boolean; error: string | null };
}

const TARGETS: readonly AgentMcpTarget[] = [
  {
    id: "opencode",
    label: "OpenCode",
    status: () => ({ ...opencodeMcpStatus(), error: null }),
    register: registerOpencodeMcp,
    unregister: unregisterOpencodeMcp,
  },
  {
    id: "kilo",
    label: "Kilo",
    status: () => ({ ...kiloMcpStatus(), error: null }),
    register: registerKiloMcp,
    unregister: unregisterKiloMcp,
  },
  {
    id: "cline",
    label: "Cline",
    status: clineMcpStatus,
    register: registerClineMcp,
    unregister: unregisterClineMcp,
  },
  {
    id: "pi",
    label: "Pi",
    status: piMcpStatus,
    register: registerPiMcp,
    unregister: unregisterPiMcp,
  },
];

/** Every agent whose own config file can carry the server. */
export function agentMcpTargets(): readonly AgentMcpTarget[] {
  return TARGETS;
}

/** One target by the id a settings row carries, or `null` for an unknown id. */
export function agentMcpTarget(id: string): AgentMcpTarget | null {
  return TARGETS.find((target) => target.id === id) ?? null;
}
