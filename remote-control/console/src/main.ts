import { nextCopyName } from "../../shared/naming";
import { RDP_CHOICES, RDP_PAYLOAD_DEFAULTS } from "../../shared/rdp-fields";
import { VNC_CHOICES, VNC_CLIENT_LABELS, VNC_PAYLOAD_DEFAULTS } from "../../shared/vnc-fields";

const params = new URLSearchParams(window.location.search);
/**
 * Access token (stage 1.1.0). Opening the console with `?token=` makes the
 * server set an HttpOnly session cookie and redirect to the same URL without
 * it, so by the time this script runs the token is normally empty and every
 * request below rides the cookie. The token is still honoured when present
 * (a script or a bookmark that keeps it), which is what keeps the console
 * usable against an older plugin build.
 */
let token = params.get("token") ?? "";

/** Appends the token to a same-origin URL only when this page still has one. */
function authorized(path: string): string {
  if (token.length === 0) return path;
  return `${path}${path.includes("?") ? "&" : "?"}token=${encodeURIComponent(token)}`;
}
// The opener (Paseo panel/screen) passes the workspace it opened the console
// from; terminals created here become tabs of that workspace.
const workspaceId = params.get("workspaceId") ?? "";

async function api(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(authorized(path), { credentials: "same-origin", ...init });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`${res.status} ${text}`.trim());
  }
  const ct = res.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) return res.json();
  return res.text();
}

/**
 * Escapes text that is interpolated into `innerHTML`.
 *
 * Session and connection fields (name, host, username, target, protocol, id)
 * are user data, and a connection can also arrive through an imported JSON
 * file. Without this, a crafted name would inject markup into the console page
 * — stored XSS in the origin that holds the console's session cookie.
 */
function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

// ---------- modal ----------
const modalRoot = document.getElementById("modal-root")!;

function openModal(content: (close: () => void) => HTMLElement): void {
  modalRoot.classList.remove("hidden");
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  const close = () => {
    modalRoot.classList.add("hidden");
    modalRoot.replaceChildren();
  };
  const modal = content(close);
  modal.className = "modal";
  backdrop.append(modal);
  backdrop.addEventListener("click", (e) => {
    if (e.target === backdrop) close();
  });
  modalRoot.append(backdrop);
}

function field(label: string, input: HTMLElement): HTMLElement {
  const wrap = document.createElement("div");
  wrap.className = "field";
  const l = document.createElement("label");
  l.textContent = label;
  wrap.append(l, input);
  return wrap;
}

function input(value = "", type = "text", placeholder = ""): HTMLInputElement {
  const el = document.createElement("input");
  el.type = type;
  el.value = value;
  el.placeholder = placeholder;
  return el;
}

/** Color picker input (sshpilot-style): shows current color swatch + clear button. */
function colorInput(value: string | null): HTMLDivElement {
  const wrap = document.createElement("div");
  wrap.className = "color-field";
  wrap.style.display = "flex";
  wrap.style.alignItems = "center";
  wrap.style.gap = "0.5rem";

  const swatch = document.createElement("div");
  swatch.className = "color-swatch";
  swatch.style.width = "1.5rem";
  swatch.style.height = "1.5rem";
  swatch.style.border = "1px solid #8886";
  swatch.style.borderRadius = "4px";
  swatch.style.backgroundColor = value ?? "transparent";
  swatch.style.backgroundImage = value ? "" : "repeating-linear-gradient(45deg,#8888 25%,transparent 25%,transparent 75%,#8888 75%),repeating-linear-gradient(45deg,#8888 25%,transparent 25%,transparent 75%,#8888 75%)";
  swatch.style.backgroundSize = "10px 10px";
  swatch.style.backgroundPosition = "0 0,5px 5px";

  const colorI = document.createElement("input");
  colorI.type = "color";
  colorI.value = value ?? "#ffffff";
  colorI.style.border = "none";
  colorI.style.background = "none";
  colorI.style.width = "1.5rem";
  colorI.style.height = "1.5rem";
  colorI.style.cursor = "pointer";
  colorI.style.padding = "0";
  colorI.addEventListener("input", () => { swatch.style.backgroundColor = colorI.value; });
  colorI.addEventListener("change", () => { swatch.style.backgroundColor = colorI.value; });

  const clearBtn = document.createElement("button");
  clearBtn.textContent = "Очистить";
  clearBtn.style.fontSize = "0.8rem";
  clearBtn.addEventListener("click", () => {
    colorI.value = "#ffffff";
    swatch.style.backgroundColor = "transparent";
  });

  wrap.append(swatch, colorI, clearBtn);
  (wrap as any).value = () => colorI.value === "#ffffff" && !value ? null : colorI.value;
  return wrap;
}

function selectEl(options: readonly (readonly [string, string])[], value: string): HTMLSelectElement {
  const el = document.createElement("select");
  for (const [v, text] of options) {
    const o = document.createElement("option");
    o.value = v;
    o.textContent = text;
    if (v === value) o.selected = true;
    el.append(o);
  }
  return el;
}

/** A label+checkbox row for the advanced RDP sections. */
function checkField(label: string, checked: boolean): [HTMLElement, HTMLInputElement] {
  const wrap = document.createElement("label");
  wrap.className = "check";
  const el = document.createElement("input");
  el.type = "checkbox";
  el.checked = checked;
  wrap.append(el, document.createTextNode(label));
  return [wrap, el];
}

/**
 * The RDP payload section of the connection form (stage 0.22.10): every
 * FreeRDP 3 option group from rdp-pilot, basic fields visible and the rest
 * collapsed behind "Advanced (RDP)" so the modal stays laconic. Controls
 * register their payload key at build time; `read()` assembles the payload —
 * keys at their "Automatic"/empty value are dropped, keys the form does not
 * manage (payload.auth, values from an imported backup) pass through.
 */
function rdpForm(initial: any | null): {
  element: HTMLElement;
  read: () => Record<string, unknown>;
  /** Gateway password typed in this dialog (never part of the payload). */
  gatewayPassword: () => string;
} {
  const stored = initial && initial.protocol === "rdp" && initial.payload ? initial.payload : {};
  const base: Record<string, any> = { ...RDP_PAYLOAD_DEFAULTS, ...stored };
  const has = (k: string): boolean => base[k] !== undefined && base[k] !== null;

  const bools: [string, HTMLInputElement][] = [];
  const strs: [string, HTMLInputElement][] = [];
  const selects: [string, HTMLSelectElement][] = [];

  const adv = document.createElement("details");
  adv.className = "rdp-advanced";
  const summary = document.createElement("summary");
  summary.textContent = "Advanced (RDP)";
  adv.append(summary);

  const group = (title: string): void => {
    const h = document.createElement("p");
    h.className = "rdp-group";
    h.textContent = title;
    adv.append(h);
  };
  const addCheck = (label: string, key: string, fallback = false): void => {
    const [row, el] = checkField(label, has(key) ? base[key] === true : fallback);
    bools.push([key, el]);
    adv.append(row);
  };
  const addText = (label: string, key: string, placeholder: string): HTMLInputElement => {
    const el = input(has(key) ? String(base[key]) : "", "text", placeholder);
    strs.push([key, el]);
    adv.append(field(label, el));
    return el;
  };
  const addSelect = (label: string, key: string, choices: readonly (readonly [string, string])[], fallback = ""): void => {
    const el = selectEl(choices, has(key) ? String(base[key]) : fallback);
    selects.push([key, el]);
    adv.append(field(label, el));
  };

  const domainI = input(has("domain") ? String(base.domain) : "", "text", "Windows domain (optional)");
  strs.push(["domain", domainI]);

  group("Display");
  const [fullRow, fullI] = checkField("Fullscreen", base.fullscreen === true);
  bools.push(["fullscreen", fullI]);
  const [dynRow, dynI] = checkField("Dynamic resolution", base.dynamicResolution !== false);
  bools.push(["dynamicResolution", dynI]);
  adv.append(fullRow, dynRow);
  const widthI = input(has("width") ? String(base.width) : "", "number", "width");
  const heightI = input(has("height") ? String(base.height) : "", "number", "height");
  const sizeRow = document.createElement("div");
  sizeRow.className = "row";
  sizeRow.append(widthI, heightI);
  adv.append(field("Window size (width × height)", sizeRow));
  addSelect("Color depth", "bpp", RDP_CHOICES.bpp, "24");
  addCheck("Work area (fit within usable desktop)", "workarea");
  addCheck("Multi-monitor", "multimon");

  group("Performance");
  addCheck("Smooth fonts (ClearType)", "fonts", true);
  addCheck("Desktop composition", "aero");
  addCheck("Full window drag", "windowDrag");
  addCheck("Menu animations", "menuAnims");
  addCheck("Themes", "themes");
  addCheck("Wallpaper", "wallpaper");
  addSelect("GDI rendering", "gdi", RDP_CHOICES.gdi);

  group("Redirection");
  addCheck("Clipboard", "clipboard", true);
  addCheck("Redirect all drives", "drives");
  addCheck("Redirect home directory", "homeDrive");
  addCheck("Redirect printers", "printers");
  addCheck("Redirect smartcards", "smartcards");
  addText("Serial device", "serial", "/dev/ttyUSB0 (optional)");
  addSelect("Audio output", "sound", RDP_CHOICES.sound, "0");
  addCheck("Audio input (microphone)", "microphone");

  group("Security");
  addSelect("Protocol security", "sec", RDP_CHOICES.sec);
  addCheck("Ignore certificate errors", "certIgnore", true);
  addText("Certificate name", "certName", "accept only this name (optional)");

  // RD Gateway (stage 0.29.11, E3): the host/user/domain go to the payload
  // and argv, the password goes to the secret storage and from there to
  // FreeRDP's stdin — never to argv.
  group("RD Gateway");
  addText("Gateway host", "gatewayHost", "gateway host, e.g. rdp.example.com (optional)");
  const gwPortI = input(has("gatewayPort") ? String(base.gatewayPort) : "", "number", "gateway port (empty = default)");
  adv.append(field("Gateway port", gwPortI));
  addText("Gateway user", "gatewayUser", "gateway login (empty = reuse the connection login)");
  addText("Gateway domain", "gatewayDomain", "gateway domain (optional)");
  addSelect("Gateway usage", "gatewayUsageMethod", RDP_CHOICES.gatewayUsageMethod);
  const gwPassI = input("", "password", "gateway password (stored in the secret storage)");
  adv.append(field("Gateway password", gwPassI));

  group("Keyboard");
  addText("Layout", "kbdLayout", "e.g. 0x409 or 'US' (optional)");
  addSelect("Type", "kbdType", RDP_CHOICES.kbdType);

  group("Network");
  addSelect("Connection type", "network", RDP_CHOICES.network);
  addCheck("Compression", "compression", true);

  group("Codecs");
  addCheck("RemoteFX", "rfx");
  addCheck("NSCodec", "nsc");
  addCheck("JPEG codec", "jpeg");
  addSelect("JPEG quality", "jpegQuality", RDP_CHOICES.jpegQuality);

  const root = document.createElement("div");
  root.className = "rdp-fields";
  root.append(field("Domain", domainI), adv);

  const read = (): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...base };
    const put = (key: string, value: unknown): void => {
      if (value === "" || value === undefined || value === null) delete out[key];
      else out[key] = value;
    };
    for (const [key, el] of strs) put(key, el.value.trim());
    for (const [key, el] of selects) put(key, el.value);
    for (const [key, el] of bools) put(key, el.checked);
    const w = Number(widthI.value);
    const h = Number(heightI.value);
    put("width", Number.isInteger(w) && w > 0 ? w : undefined);
    put("height", Number.isInteger(h) && h > 0 ? h : undefined);
    const gatewayPort = Number(gwPortI.value);
    put(
      "gatewayPort",
      gwPortI.value.trim() !== "" && Number.isInteger(gatewayPort) && gatewayPort >= 1 && gatewayPort <= 65535
        ? gatewayPort
        : undefined,
    );
    return out;
  };

  return { element: root, read, gatewayPassword: () => gwPassI.value };
}

/**
 * The VNC payload section of the connection form (stage 0.23.10): the
 * vnc-pilot field groups. The client select is filled from
 * `GET /api/vnc/clients` (the viewers actually installed on this machine);
 * everything beyond the basic target fields is collapsed behind
 * "Advanced (VNC)". `read()` behaves like the RDP form: keys at their
 * "Auto"/empty value are dropped, keys the form does not manage pass through.
 */
function vncForm(initial: any | null): { element: HTMLElement; read: () => Record<string, unknown> } {
  const stored = initial && initial.protocol === "vnc" && initial.payload ? initial.payload : {};
  const base: Record<string, any> = { ...VNC_PAYLOAD_DEFAULTS, ...stored };
  const has = (k: string): boolean => base[k] !== undefined && base[k] !== null;

  const bools: [string, HTMLInputElement][] = [];
  const strs: [string, HTMLInputElement][] = [];
  const selects: [string, HTMLSelectElement][] = [];

  const adv = document.createElement("details");
  adv.className = "rdp-advanced";
  const summary = document.createElement("summary");
  summary.textContent = "Advanced (VNC)";
  adv.append(summary);

  const group = (title: string): void => {
    const h = document.createElement("p");
    h.className = "rdp-group";
    h.textContent = title;
    adv.append(h);
  };
  const addCheck = (label: string, key: string, fallback = false): void => {
    const [row, el] = checkField(label, has(key) ? base[key] === true : fallback);
    bools.push([key, el]);
    adv.append(row);
  };
  const addText = (label: string, key: string, placeholder: string): HTMLInputElement => {
    const el = input(has(key) ? String(base[key]) : "", "text", placeholder);
    strs.push([key, el]);
    adv.append(field(label, el));
    return el;
  };
  const addSelect = (label: string, key: string, choices: readonly (readonly [string, string])[], fallback = ""): void => {
    const el = selectEl(choices, has(key) ? String(base[key]) : fallback);
    selects.push([key, el]);
    adv.append(field(label, el));
  };

  const storedClient = has("vncClient") ? String(base.vncClient) : "";
  const clientOptions: (readonly [string, string])[] = [["", "Automatic (first installed client)"]];
  // The stored viewer is an option from the start: the fetch below only
  // replaces its placeholder label, so a save before/n without the fetch can
  // never silently reset the client to Automatic.
  if (storedClient !== "" && storedClient !== "custom") {
    clientOptions.push([storedClient, `${storedClient} (checking…)`]);
  }
  clientOptions.push(["custom", VNC_CLIENT_LABELS.custom]);
  const clientI = selectEl(clientOptions, storedClient);
  const displayI = input(has("display") ? String(base.display) : "", "number", "e.g. 1 → port 5901");
  const customI = input(has("customBinary") ? String(base.customBinary) : "", "text", "/path/to/vncviewer or a name on PATH");

  group("Display");
  addCheck("View only", "viewOnly");
  addCheck("Fullscreen", "fullscreen");
  addCheck("Shared session", "shared", true);
  addSelect("Quality / JPEG level", "quality", VNC_CHOICES.quality);
  addSelect("Compression level", "compress", VNC_CHOICES.compress);
  addSelect("Preferred encoding", "encoding", VNC_CHOICES.encoding);
  addSelect("Color depth", "colorDepth", VNC_CHOICES.colorDepth, "24");
  addCheck("Accept clipboard", "acceptClipboard", true);
  addCheck("Send clipboard", "sendClipboard", true);

  group("TigerVNC");
  addText("Geometry", "tigervncGeometry", "e.g. 1280x720 (optional)");
  addText("SSH tunnel via", "tigervncVia", "e.g. user@gateway (optional)");

  group("TurboVNC");
  addText("Geometry (DesktopSize)", "turbovncGeometry", "e.g. 1280x720 (optional)");
  addText("SSH tunnel via", "turbovncVia", "e.g. user@gateway (optional)");
  addCheck("Force JPEG compression", "turbovncJpeg");
  addCheck("Local cursor", "turbovncLocal", true);

  group("Extra");
  const extraI = addText("Extra CLI arguments", "extraArgs", "-via user@gateway (quotes supported)");
  // Legacy rows store extraArgs as an array; the field is shell-like text.
  if (Array.isArray(base.extraArgs)) extraI.value = base.extraArgs.join(" ");

  const root = document.createElement("div");
  root.className = "rdp-fields";
  root.append(
    field("VNC client", clientI),
    field("Display number (optional)", displayI),
    field("Custom binary (only for Custom)", customI),
    adv,
  );

  // Fill the client select with what is really installed. A stored client
  // that is no longer installed stays visible (and is saved unchanged), so
  // editing a connection never silently switches its viewer.
  void (async () => {
    try {
      const body = await api("/api/vnc/clients");
      const installed: any[] = Array.isArray(body.clients) ? body.clients : [];
      const current = clientI.value;
      const options: (readonly [string, string])[] = [
        ["", "Automatic (first installed client)"],
        ...installed.map((c) => [String(c.clientId), String(c.displayName)] as const),
        ["custom", VNC_CLIENT_LABELS.custom],
      ];
      if (current !== "" && current !== "custom" && !installed.some((c) => c.clientId === current)) {
        options.splice(options.length - 1, 0, [current, `${current} (not installed)`] as const);
      }
      const next = selectEl(options, current);
      clientI.replaceWith(next);
      // Keep the registry pointing at the live element.
      const entry = selects.find(([key]) => key === "vncClient");
      if (entry) entry[1] = next;
      else selects.push(["vncClient", next]);
    } catch {
      // The select keeps its placeholder/custom entries; the server reports
      // an actionable error if the viewer is missing at launch time.
    }
  })();
  selects.push(["vncClient", clientI]);

  const read = (): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...base };
    const put = (key: string, value: unknown): void => {
      if (value === "" || value === undefined || value === null) delete out[key];
      else out[key] = value;
    };
    for (const [key, el] of strs) put(key, el.value.trim());
    for (const [key, el] of selects) put(key, el.value);
    for (const [key, el] of bools) put(key, el.checked);
    const display = Number(displayI.value);
    put("display", displayI.value.trim() !== "" && Number.isInteger(display) && display >= 0 ? display : undefined);
    return out;
  };

  return { element: root, read };
}

/**
 * The SSH payload section (stage 0.25.11, H3): the fields the managed
 * `~/.ssh/config` block writes and the key deployment reads. Everything is
 * optional — an empty field is dropped from the payload, so a connection with
 * no alias keeps working exactly as before.
 */
function sshForm(initial: any | null): { element: HTMLElement; read: () => Record<string, unknown> } {
  const stored = initial && initial.protocol === "ssh" && initial.payload ? initial.payload : {};
  const base: Record<string, any> = { ...stored };
  const str = (key: string): string => (typeof base[key] === "string" ? base[key] : "");

  const aliasI = input(str("sshAlias"), "text", "alias in ~/.ssh/config (empty = name slug)");
  const identityI = input(str("identityFile"), "text", "IdentityFile, e.g. ~/.ssh/id_ed25519 (optional)");
  const jumpI = input(str("proxyJump"), "text", "ProxyJump, e.g. user@gateway (optional)");
  const publicI = input(str("publicKeyPath"), "text", "public key to deploy, e.g. ~/.ssh/id_ed25519.pub (optional)");

  const adv = document.createElement("details");
  adv.className = "rdp-advanced";
  const summary = document.createElement("summary");
  summary.textContent = "Advanced (SSH)";
  adv.append(
    summary,
    field("Host alias", aliasI),
    field("Identity file", identityI),
    field("Jump host", jumpI),
    field("Public key", publicI),
  );
  const note = document.createElement("p");
  note.className = "muted";
  note.textContent =
    "The alias is the Host token of the managed ~/.ssh/config block; the plugin never rewrites blocks it did not create. \"Copy key\" deploys the public key into the remote authorized_keys.";
  adv.append(note);

  const root = document.createElement("div");
  root.className = "rdp-fields";
  root.append(adv);

  const read = (): Record<string, unknown> => {
    const out: Record<string, unknown> = { ...base };
    const put = (key: string, value: string): void => {
      if (value.length === 0) delete out[key];
      else out[key] = value;
    };
    put("sshAlias", aliasI.value.trim());
    put("identityFile", identityI.value.trim());
    put("proxyJump", jumpI.value.trim());
    put("publicKeyPath", publicI.value.trim());
    return out;
  };

  return { element: root, read };
}

// ---------- state ----------
const state = {
  view: "sessions" as string,
  sessions: [] as any[],
  connections: [] as any[],
  groups: [] as any[],
  notice: null as string | null,
  terminalError: null as string | null,
  selected: new Set<string>(),
  live: false,
  sessionFilters: { kind: "all", connectionId: "", query: "", group: false },
};

// ---------- nav ----------
const NAV = [
  { id: "sessions", label: "Sessions" },
  { id: "connections", label: "Connections" },
  { id: "settings", label: "Settings" },
];

function renderNav(): void {
  const nav = document.getElementById("nav")!;
  nav.replaceChildren();
  for (const item of NAV) {
    const btn = document.createElement("button");
    btn.textContent = item.label;
    if (item.id === state.view) btn.classList.add("active");
    btn.addEventListener("click", () => {
      state.view = item.id;
      render();
    });
    nav.append(btn);
  }
}

function render(): void {
  renderNav();
  const main = document.getElementById("main")!;
  main.replaceChildren();
  const h1 = document.createElement("h1");
  h1.textContent = NAV.find((n) => n.id === state.view)?.label ?? "";
  main.append(h1);
  const view = VIEWS[state.view];
  if (view) view(main);
}

// ---------- sessions view ----------
/**
 * One list for every session the plugin can see (stage 0.23.10): Paseo
 * workspace terminals (ssh/local, owned by the daemon) and the external RDP
 * and VNC windows this plugin spawned (owned by the in-memory registry). The
 * daemon list is polled, so the table follows terminals opened elsewhere.
 */
async function refreshSessions(): Promise<void> {
  try {
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    const body = await api(`/api/sessions${query}`);
    state.sessions = body.sessions ?? [];
    state.terminalError = typeof body.terminalError === "string" ? body.terminalError : null;
    for (const id of [...state.selected]) {
      if (!state.sessions.some((session) => session.id === id)) state.selected.delete(id);
    }
    if (state.view === "sessions") render();
  } catch (e) {
    console.error(e);
  }
}

/** Connection name for a session row (falls back to the id). */
function connectionLabel(connectionId: string | null): string | null {
  if (!connectionId) return null;
  return state.connections.find((connection) => connection.id === connectionId)?.name ?? connectionId;
}

/**
 * Filtered sessions (G1): kind, connection, free text over name/target/id.
 * The filters apply to one flat list; grouping is a presentation choice on
 * top, so the counts in the toolbar always describe the same rows.
 */
function visibleSessions(): any[] {
  const filters = state.sessionFilters;
  const query = filters.query.trim().toLowerCase();
  return state.sessions.filter((session) => {
    if (filters.kind !== "all" && session.kind !== filters.kind) return false;
    if (filters.connectionId !== "" && (session.connectionId ?? "") !== filters.connectionId) return false;
    if (query.length === 0) return true;
    const haystack = `${session.name} ${session.id} ${session.target ?? ""} ${session.kind} ${
      connectionLabel(session.connectionId) ?? ""
    }`.toLowerCase();
    return haystack.includes(query);
  });
}

/** Where a session lives: a Paseo tab (daemon-owned) or a desktop window. */
function sessionSurface(session: any): string {
  return session.kind === "rdp" || session.kind === "vnc" ? "desktop window" : "Paseo tab";
}

/**
 * Process state (stage 0.28.11, E2): a window that ended keeps its row with
 * the exit code, a daemon-owned terminal is running by definition of being
 * listed.
 */
function sessionStateLabel(session: any): string {
  if (session.state === "exited") {
    if (typeof session.exitCode === "number") return `exited (${session.exitCode})`;
    if (typeof session.signal === "string" && session.signal.length > 0) return `exited (${session.signal})`;
    return "exited";
  }
  return "running";
}

/**
 * The plugin cannot focus a Paseo tab or another application's window —
 * neither API exists (the session is a daemon tab; the RDP/VNC window belongs
 * to the window manager) — so the action gives the facts needed to find it.
 */
function sessionHint(session: any): string {
  if (session.kind === "rdp" || session.kind === "vnc") {
    return `${session.name}: ${session.binary ?? "viewer"} window on the desktop (pid ${session.pid ?? "?"}) — bring it forward with your window manager.`;
  }
  return `${session.name}: terminal tab${session.workspaceId ? ` in workspace ${session.workspaceId}` : ""} in Paseo — open it in the app; the daemon owns the tab.`;
}

/**
 * Read-only scrollback peek (0.26.11): a single `capture()` call through the
 * daemon, ANSI stripped, last 200 lines. No stream subscription — the tab
 * stays Paseo's, the console only looks (ADR-5).
 */
function openTerminalPeek(session: any): void {
  openModal((close) => {
    const wrap = document.createElement("div");
    const title = document.createElement("h2");
    title.textContent = `${session.name} — scrollback`;
    const meta = document.createElement("p");
    meta.className = "muted";
    meta.textContent = "Last 200 lines, read-only (ANSI stripped).";
    const pre = document.createElement("pre");
    pre.className = "mono";
    pre.style.maxHeight = "50vh";
    pre.style.overflow = "auto";
    pre.style.whiteSpace = "pre-wrap";
    pre.textContent = "Loading…";

    const load = async (): Promise<void> => {
      try {
        const body = await api(`/api/terminals/${encodeURIComponent(session.id)}/capture?lines=200`);
        pre.textContent = typeof body.text === "string" && body.text.length > 0 ? body.text : "(no output captured yet)";
        const total = typeof body.totalLines === "number" ? body.totalLines : 0;
        meta.textContent = total > 200
          ? `Last 200 of ${total} lines, read-only (ANSI stripped).`
          : `Last ${total} lines, read-only (ANSI stripped).`;
      } catch (e) {
        pre.textContent = `Could not read the terminal: ${String(e)}`;
      }
    };

    const refresh = document.createElement("button");
    refresh.textContent = "Refresh";
    refresh.addEventListener("click", () => void load());
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "Close";
    closeBtn.addEventListener("click", close);
    const actions = document.createElement("div");
    actions.className = "row";
    actions.append(refresh, closeBtn);
    wrap.append(title, meta, pre, actions);
    void load();
    return wrap;
  });
}

async function killSession(session: any): Promise<void> {
  try {
    await api(`/api/sessions/${encodeURIComponent(session.id)}/kill`, { method: "POST" });
    state.notice = null;
  } catch (e) {
    state.notice = `${session.name}: ${String(e)}`;
  }
}

async function killSelectedSessions(): Promise<void> {
  const ids = [...state.selected];
  if (ids.length === 0) return;
  for (const id of ids) {
    const session = state.sessions.find((entry) => entry.id === id);
    if (session) await killSession(session);
  }
  state.selected.clear();
  state.notice = `${ids.length} session${ids.length === 1 ? "" : "s"} stopped.`;
  await refreshSessions();
}

function sessionsView(main: HTMLElement): void {
  const header = document.createElement("div");
  header.className = "row";
  const hint = document.createElement("span");
  hint.className = "muted";
  hint.textContent = workspaceId
    ? `Workspace ${workspaceId} — Paseo terminal tabs and the RDP/VNC windows opened from this plugin.`
    : "Paseo terminal tabs and the RDP/VNC windows opened from this plugin.";
  const live = document.createElement("span");
  live.className = "muted";
  live.textContent = state.live ? "live (SSE)" : "polling";
  header.append(hint, live);
  main.append(header);

  if (state.terminalError) {
    const warning = document.createElement("p");
    warning.className = "muted";
    warning.textContent = `Paseo terminals are unavailable right now: ${state.terminalError}`;
    main.append(warning);
  }

  if (state.notice) {
    const notice = document.createElement("p");
    notice.className = "muted";
    notice.textContent = state.notice;
    main.append(notice);
  }

  // Filters
  const filters = document.createElement("div");
  filters.className = "row";
  const kindSel = selectEl(
    [
      ["all", "All kinds"],
      ["local", "local"],
      ["ssh", "ssh"],
      ["rdp", "rdp"],
      ["vnc", "vnc"],
    ],
    state.sessionFilters.kind,
  );
  kindSel.addEventListener("change", () => {
    state.sessionFilters.kind = kindSel.value;
    render();
  });
  const connectionOptions: (readonly [string, string])[] = [["", "Any connection"]];
  for (const c of state.connections) connectionOptions.push([String(c.id), String(c.name)]);
  const connectionSel = selectEl(connectionOptions, state.sessionFilters.connectionId);
  connectionSel.addEventListener("change", () => {
    state.sessionFilters.connectionId = connectionSel.value;
    render();
  });
  const queryI = input(state.sessionFilters.query, "text", "filter by name, target or id (Enter)");
  // `change` (blur/Enter) instead of `input`: a render replaces the toolbar,
  // and re-rendering on every keystroke would drop the caret.
  queryI.addEventListener("change", () => {
    state.sessionFilters.query = queryI.value;
    render();
  });
  queryI.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    state.sessionFilters.query = queryI.value;
    render();
  });
  const [groupRow, groupI] = checkField("Group by connection", state.sessionFilters.group);
  groupI.addEventListener("change", () => {
    state.sessionFilters.group = groupI.checked;
    render();
  });
  filters.append(kindSel, connectionSel, queryI, groupRow);
  main.append(filters);

  const rows = visibleSessions();
  const selectAllRow = document.createElement("div");
  selectAllRow.className = "row";
  const counter = document.createElement("span");
  counter.className = "muted";
  counter.textContent = `${rows.length} of ${state.sessions.length} session${state.sessions.length === 1 ? "" : "s"}`;
  const selectAll = document.createElement("button");
  selectAll.textContent = state.selected.size === rows.length && rows.length > 0 ? "Deselect all" : "Select all visible";
  selectAll.disabled = rows.length === 0;
  selectAll.addEventListener("click", () => {
    if (state.selected.size === rows.length) state.selected.clear();
    else for (const s of rows) state.selected.add(s.id);
    render();
  });
  const killSelected = document.createElement("button");
  killSelected.className = "danger";
  killSelected.textContent = `Kill selected (${state.selected.size})`;
  killSelected.disabled = state.selected.size === 0;
  killSelected.addEventListener("click", () => void killSelectedSessions());
  selectAllRow.append(counter, selectAll, killSelected);
  main.append(selectAllRow);

  const buildTable = (entries: any[]): HTMLTableElement => {
    const table = document.createElement("table");
    const thead = document.createElement("thead");
    thead.innerHTML =
      "<tr><th></th><th>ID</th><th>Name</th><th>Kind</th><th>State</th><th>Connection</th><th>Target</th><th>Surface</th><th>Started</th><th>Actions</th></tr>";
    table.append(thead);
    const tbody = document.createElement("tbody");
    for (const session of entries) {
      tbody.append(sessionRow(session));
    }
    table.append(tbody);
    return table;
  };

  if (rows.length === 0) {
    const empty = document.createElement("p");
    empty.className = "muted";
    empty.textContent = state.sessions.length === 0 ? "No sessions yet." : "No session matches these filters.";
    main.append(empty);
    return;
  }

  if (state.sessionFilters.group) {
    const groups = new Map<string, any[]>();
    for (const session of rows) {
      const key = session.connectionId ?? "";
      const bucket = groups.get(key);
      if (bucket) bucket.push(session);
      else groups.set(key, [session]);
    }
    for (const [key, entries] of groups) {
      const heading = document.createElement("h2");
      heading.textContent = `${key === "" ? "(no connection)" : connectionLabel(key) ?? key} — ${entries.length}`;
      main.append(heading, buildTable(entries));
    }
    return;
  }
  main.append(buildTable(rows));
}

/** One session row, with the selection checkbox and the per-kind hint. */
function sessionRow(session: any): HTMLTableRowElement {
  const tr = document.createElement("tr");
  const started = session.startedAt ? new Date(session.startedAt).toLocaleTimeString() : "-";
  const connection = connectionLabel(session.connectionId) ?? "-";
  const stateLabel = sessionStateLabel(session);
  tr.innerHTML = `<td></td><td class="mono">${escapeHtml(session.id)}</td><td>${escapeHtml(session.name)}</td><td>${escapeHtml(session.kind)}</td><td${
    session.state === "exited" ? ' class="muted"' : ""
  }>${escapeHtml(stateLabel)}</td><td>${
    connection === "-" ? '<span class="muted">-</span>' : escapeHtml(connection)
  }</td><td class="mono">${escapeHtml(session.target || "-")}</td><td>${escapeHtml(sessionSurface(session))}</td><td>${escapeHtml(started)}</td>`;

  const checkCell = tr.firstElementChild as HTMLTableCellElement;
  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = state.selected.has(session.id);
  checkbox.addEventListener("change", () => {
    if (checkbox.checked) state.selected.add(session.id);
    else state.selected.delete(session.id);
    render();
  });
  checkCell.append(checkbox);

  const actions = document.createElement("td");
  const exited = session.state === "exited";
  // A closed window has nothing to focus and nothing to signal: the row only
  // offers to leave the list (stage 0.28.11, E2).
  if (!exited) {
    const hintBtn = document.createElement("button");
    hintBtn.textContent = session.kind === "rdp" || session.kind === "vnc" ? "focus window" : "open";
    hintBtn.addEventListener("click", () => {
      state.notice = sessionHint(session);
      render();
    });
    if (session.kind !== "rdp" && session.kind !== "vnc") {
      const peekBtn = document.createElement("button");
      peekBtn.textContent = "peek";
      peekBtn.title = "Read the last 200 lines of this terminal (read-only)";
      peekBtn.addEventListener("click", () => openTerminalPeek(session));
      actions.append(peekBtn);
    }
    actions.append(hintBtn);
  }
  const killBtn = document.createElement("button");
  killBtn.className = exited ? "" : "danger";
  killBtn.textContent = exited ? "remove" : "kill";
  killBtn.title = exited ? "Remove this finished window from the list" : "Stop the window";
  killBtn.addEventListener("click", async () => {
    await killSession(session);
    await refreshSessions();
  });
  actions.append(killBtn);
  tr.append(actions);
  return tr;
}

// ---------- connections view ----------
/**
 * Create (initial = null) or edit a connection. The password field feeds the
 * secret storage: a non-empty value is stored there (the storage must already
 * be open — first run and unlock live in the Remote Control panel), an empty
 * one in edit mode keeps the stored password as it is.
 */
function openConnectionForm(initial: any | null, opts: { duplicateOf?: string } = {}): void {
  const duplicateOf = opts.duplicateOf;
  const isNew = initial === null || duplicateOf !== undefined;
  const nameI = input(
    duplicateOf
      ? nextCopyName(String(initial?.name ?? ""), state.connections.map((c) => String(c.name)))
      : (initial?.name ?? ""),
    "text",
    "name",
  );
  const hostI = input(initial?.host ?? "", "text", "host");
  const portI = input(initial?.port ? String(initial.port) : "", "text", "port (empty=default)");
  const userI = input(initial?.username ?? "", "text", "username");
  const tagsI = input(
    Array.isArray(initial?.tags) ? initial.tags.join(", ") : "",
    "text",
    "tags, comma separated",
  );
  const noteI = input(initial?.note ?? "", "text", "note");
  const passI = input(
    "",
    "password",
    duplicateOf
      ? "password (empty = copy the stored password of the source)"
      : isNew
        ? "password (stored in the secret storage)"
        : "new password (empty = keep current)",
  );
  const protoI = document.createElement("select");
  for (const p of ["ssh", "rdp", "vnc"]) {
    const o = document.createElement("option");
    o.value = p;
    o.textContent = p.toUpperCase();
    if (initial && initial.protocol === p) o.selected = true;
    protoI.append(o);
  }
  const groupI = document.createElement("select");
  const noneOpt = document.createElement("option");
  noneOpt.value = "";
  noneOpt.textContent = "(root)";
  groupI.append(noneOpt);
  for (const g of state.groups) {
    const o = document.createElement("option");
    o.value = g.id;
    o.textContent = g.name;
    if (initial && initial.groupId === g.id) o.selected = true;
    groupI.append(o);
  }
  // New = `initial === null` → defaults; duplicate/edit prefill from the
  // source row (each payload section only reads a payload of its protocol).
  const rdp = rdpForm(initial);
  const vnc = vncForm(initial);
  const ssh = sshForm(initial);
  openModal((close) => {
    const m = document.createElement("div");
    m.innerHTML = `<h3>${duplicateOf ? "Duplicate connection" : isNew ? "New connection" : "Edit connection"}</h3>`;
    const err = document.createElement("p");
    err.style.color = "#ef4444";
    err.style.fontSize = "0.85rem";
    err.style.display = "none";
    m.append(
      field("Group", groupI),
      field("Name", nameI),
      field("Protocol", protoI),
      field("Host", hostI),
      field("Port", portI),
      field("Username", userI),
      field("Tags", tagsI),
      field("Note", noteI),
      field(isNew ? "Password" : "New password", passI),
      ssh.element,
      rdp.element,
      vnc.element,
      err,
    );
    // Each protocol's option groups exist only for that protocol; switching
    // the select hides the other section and the submit handler then drops
    // the payload it does not belong to.
    const syncProtocol = (): void => {
      ssh.element.style.display = protoI.value === "ssh" ? "" : "none";
      rdp.element.style.display = protoI.value === "rdp" ? "" : "none";
      vnc.element.style.display = protoI.value === "vnc" ? "" : "none";
    };
    protoI.addEventListener("change", syncProtocol);
    syncProtocol();
    const actions = document.createElement("div");
    actions.className = "actions";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", close);
    const ok = document.createElement("button");
    ok.className = "primary";
    ok.textContent = duplicateOf ? "Create copy" : isNew ? "Create" : "Save";
    ok.addEventListener("click", async () => {
      try {
        const port = portI.value.trim() === "" ? null : Number(portI.value);
        const body: Record<string, unknown> = {
          groupId: groupI.value || null,
          name: nameI.value,
          protocol: protoI.value,
          host: hostI.value,
          port,
          username: userI.value,
          tags: tagsI.value
            .split(",")
            .map((tag) => tag.trim())
            .filter((tag) => tag.length > 0),
          note: noteI.value.trim(),
        };
        if (passI.value !== "") {
          body.password = passI.value;
        }
        if (protoI.value === "rdp") {
          body.payload = rdp.read();
          // A gateway password typed here goes to the secret storage, an
          // empty field keeps whatever is stored (edit) or stores nothing.
          const gatewayPassword = rdp.gatewayPassword();
          if (gatewayPassword !== "") body.gatewayPassword = gatewayPassword;
        } else if (protoI.value === "vnc") {
          body.payload = vnc.read();
        } else {
          body.payload = ssh.read();
        }
        if (duplicateOf) {
          body.duplicateOf = duplicateOf;
        }
        if (isNew) {
          await api("/api/connections", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        } else {
          await api(`/api/connections/${encodeURIComponent(initial.id)}`, {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          });
        }
        close();
        await refreshConnections();
      } catch (e) {
        err.textContent = String(e);
        err.style.display = "";
      }
    });
    actions.append(cancel, ok);
    m.append(actions);
    return m;
  });
}

async function refreshConnections(): Promise<void> {
  try {
    const groups = await api("/api/groups");
    const conns = await api("/api/connections");
    state.groups = groups.groups ?? [];
    state.connections = conns.connections ?? [];
    if (state.view === "connections") render();
  } catch (e) { console.error(e); }
}

function connectionsView(main: HTMLElement): void {
  const row = document.createElement("div");
  row.className = "row";
  if (state.notice) {
    const notice = document.createElement("p");
    notice.className = "muted";
    notice.textContent = state.notice;
    main.append(notice);
  }
  const newGroupBtn = document.createElement("button");
  newGroupBtn.textContent = "New group";
  newGroupBtn.addEventListener("click", () => {
    const nameInput = input("", "text", "group name");
    const colorEl = colorInput(null);
    openModal((close) => {
      const m = document.createElement("div");
      m.innerHTML = "<h3>New group</h3>";
      m.append(field("Name", nameInput), field("Цвет группы", colorEl));
      const actions = document.createElement("div");
      actions.className = "actions";
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel";
      cancel.addEventListener("click", close);
      const ok = document.createElement("button");
      ok.className = "primary";
      ok.textContent = "Create";
      ok.addEventListener("click", async () => {
        const name = nameInput.value.trim();
        if (!name) return;
        const color = (colorEl as any).value?.();
        await api("/api/groups", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, color }) });
        close();
        await refreshConnections();
      });
      actions.append(cancel, ok);
      m.append(actions);
      return m;
    });
  });
  const newConnBtn = document.createElement("button");
  newConnBtn.className = "primary";
  newConnBtn.textContent = "New connection";
  newConnBtn.addEventListener("click", () => openConnectionForm(null));
  row.append(newGroupBtn, newConnBtn);
  row.append(openExportButton(), openImportButton(), openImportMottyButton());
  main.append(row);

  // 0.21.10: rows are split into per-group sections so it is visible which
  // group a connection was created in; empty groups stay on screen too.
  const sections = connectionSections();
  for (const section of sections) {
    const groupBar = document.createElement("div");
    groupBar.style.display = "flex";
    groupBar.style.alignItems = "center";
    groupBar.style.gap = "0.5rem";
    groupBar.style.marginLeft = `${section.depth * 1.25}rem`;
    groupBar.style.marginBottom = "0.25rem";

    const h = document.createElement("h2");
    h.textContent = section.label;
    h.style.margin = "0";
    if (section.color) {
      h.style.backgroundColor = section.color;
      const isLight = section.color === "#ffffff" || section.color === "#fff";
      h.style.color = isLight ? "#000000" : "#ffffff";
      h.style.padding = "0.15rem 0.5rem";
      h.style.borderRadius = "4px";
    }
    groupBar.append(h);

    if (section.id !== null) {
      const groupId = section.id;
      const editBtn = document.createElement("button");
      editBtn.textContent = "edit";
      editBtn.addEventListener("click", () => openEditGroupModal(groupId, section.label, section.color));
      groupBar.append(editBtn);

      const delBtn = document.createElement("button");
      delBtn.className = "danger";
      delBtn.textContent = "delete";
      delBtn.addEventListener("click", () => deleteGroup(groupId, section.label));
      groupBar.append(delBtn);
    }

    main.append(groupBar);
    if (section.connections.length === 0) {
      const empty = document.createElement("p");
      empty.className = "muted";
      empty.textContent = "no connections";
      main.append(empty);
      continue;
    }
    const table = document.createElement("table");
    table.innerHTML = "<thead><tr><th>Name</th><th>Protocol</th><th>Target</th><th>Auth</th><th>Tags</th><th>Actions</th></tr></thead>";
    const tbody = document.createElement("tbody");
    for (const c of section.connections) {
      tbody.append(connectionRow(c));
    }
    table.append(tbody);
    main.append(table);
  }
  if (sections.length === 0) {
    const p = document.createElement("p");
    p.className = "muted";
    p.textContent = "No connections yet.";
    main.append(p);
  }
}

/** Root-level connections first, then every group in tree order (0.21.10). */
function connectionSections(): { label: string; id: string | null; color: string | null; depth: number; connections: any[] }[] {
  const sections: { label: string; id: string | null; color: string | null; depth: number; connections: any[] }[] = [];
  const root = state.connections.filter((c) => !c.groupId);
  if (root.length > 0) {
    sections.push({ label: "(no group)", id: null, color: null, depth: 0, connections: root });
  }
  const walk = (parentId: string | null, depth: number): void => {
    for (const g of state.groups.filter((x) => (x.parentId ?? null) === parentId)) {
      sections.push({
        label: g.name,
        id: g.id,
        color: g.color ?? null,
        depth,
        connections: state.connections.filter((c) => c.groupId === g.id),
      });
      walk(g.id, depth + 1);
    }
  };
  walk(null, 0);
  return sections;
}

/** Edit a group's name and color. */
function openEditGroupModal(groupId: string, currentName: string, currentColor: string | null): void {
  const nameI = input(currentName, "text", "group name");
  const colorEl = colorInput(currentColor);
  openModal((close) => {
    const m = document.createElement("div");
    m.innerHTML = "<h3>Edit group</h3>";
    const err = document.createElement("p");
    err.style.color = "#ef4444";
    err.style.fontSize = "0.85rem";
    err.style.display = "none";
    m.append(field("Name", nameI), field("Цвет группы", colorEl), err);
    const actions = document.createElement("div");
    actions.className = "actions";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", close);
    const ok = document.createElement("button");
    ok.className = "primary";
    ok.textContent = "Save";
    ok.addEventListener("click", async () => {
      const name = nameI.value.trim();
      if (!name) {
        err.textContent = "group name is required";
        err.style.display = "";
        return;
      }
      const color = (colorEl as any).value?.();
      try {
        await api(`/api/groups/${encodeURIComponent(groupId)}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, color }),
        });
        close();
        await refreshConnections();
      } catch (e) {
        err.textContent = String(e);
        err.style.display = "";
      }
    });
    actions.append(cancel, ok);
    m.append(actions);
    return m;
  });
}

/** Delete a group. Connections inside it become root-level (group_id = NULL). */
async function deleteGroup(groupId: string, groupName: string): Promise<void> {
  if (!confirm(`Delete group “${groupName}”? Its connections become root-level (no group).`)) return;
  try {
    await api(`/api/groups/${encodeURIComponent(groupId)}`, { method: "DELETE" });
    await refreshConnections();
  } catch (e) {
    state.notice = String(e);
  }
}

/**
 * Auth column (stage 0.23.10): a proven probe result wins; otherwise the
 * protocol's only supported method is shown — RDP and VNC authenticate with
 * the stored password, SSH may use a key or a password until a test proves
 * which one, so it stays `unknown`.
 */
function authLabel(c: any): string {
  if (c.payload?.auth === "key" || c.payload?.auth === "password") return c.payload.auth;
  if (c.protocol === "rdp" || c.protocol === "vnc") return "password";
  return "unknown";
}

/**
 * One connection row: target, the auth flag the last successful test left
 * (`unknown` when never proven) and the service actions — Launch, test the
 * connection, duplicate, edit, delete.
 */
function connectionRow(c: any): HTMLTableRowElement {
  const tr = document.createElement("tr");
  const auth = authLabel(c);
  tr.innerHTML = `<td>${escapeHtml(c.name)}</td><td>${escapeHtml(c.protocol)}</td><td class="mono">${c.username ? `${escapeHtml(c.username)}@` : ""}${escapeHtml(c.host)}${c.port ? `:${escapeHtml(c.port)}` : ""}</td><td class="mono${auth === "unknown" ? " muted" : ""}">${escapeHtml(auth)}</td>`;
  if (typeof c.note === "string" && c.note.length > 0) tr.title = c.note;
  const actions = document.createElement("td");
  if (c.protocol === "ssh") {
    const launchBtn = document.createElement("button");
    launchBtn.className = "primary";
    launchBtn.textContent = "Launch";
    launchBtn.addEventListener("click", async () => {
      try {
        const res = await api("/api/terminals", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ connectionId: c.id, workspaceId: workspaceId || null }),
        });
        state.notice = `SSH session opened as terminal tab ${res.terminal.id} in Paseo.`;
      } catch (e) {
        state.notice = String(e);
      }
      state.view = "sessions";
      await refreshSessions();
      render();
    });
    actions.append(launchBtn);

    // Probe the host: public key first, then the stored password; the result
    // lands in payload.auth and the row refreshes with its new status.
    const testBtn = document.createElement("button");
    testBtn.textContent = "test";
    testBtn.addEventListener("click", async () => {
      testBtn.disabled = true;
      testBtn.textContent = "\u2026";
      try {
        const r = await api(`/api/connections/${encodeURIComponent(c.id)}/test`, {
          method: "POST",
        });
        state.notice = r.ok
          ? `${c.name}: test passed — authenticated by ${r.auth === "key" ? "public key" : "stored password"} (${r.message}).`
          : `${c.name}: test failed — ${r.message}`;
      } catch (e) {
        state.notice = `${c.name}: ${String(e)}`;
      }
      await refreshConnections();
    });
    actions.append(testBtn);

    // H3: write/update the managed Host block in ~/.ssh/config. Only the
    // block this plugin owns is touched; a hand-written alias is an error.
    const configBtn = document.createElement("button");
    configBtn.textContent = "ssh-config";
    configBtn.title = "Write or update this connection's Host block in ~/.ssh/config";
    configBtn.addEventListener("click", async () => {
      configBtn.disabled = true;
      try {
        const r = await api("/api/ssh-config/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ connectionId: c.id }),
        });
        state.notice = `${c.name}: Host ${r.alias} ${r.action} in ${r.path} (backup: ${r.backup ?? "none"}).`;
      } catch (e) {
        state.notice = `${c.name}: ${String(e)}`;
      }
      configBtn.disabled = false;
      render();
    });
    actions.append(configBtn);

    // H3: ssh-copy-id semantics — append the public key to authorized_keys.
    const keyBtn = document.createElement("button");
    keyBtn.textContent = "copy key";
    keyBtn.title = "Deploy this connection's public key into the remote authorized_keys";
    keyBtn.addEventListener("click", async () => {
      keyBtn.disabled = true;
      try {
        const r = await api(`/api/connections/${encodeURIComponent(c.id)}/copy-key`, { method: "POST" });
        state.notice = r.ok
          ? `${c.name}: ${r.message}${r.fingerprint ? ` (${r.fingerprint})` : ""}${r.source ? ` — ${r.source}` : ""}.`
          : `${c.name}: copy key failed — ${r.message}`;
      } catch (e) {
        state.notice = `${c.name}: ${String(e)}`;
      }
      keyBtn.disabled = false;
      render();
    });
    actions.append(keyBtn);
  }
  const dupBtn = document.createElement("button");
  dupBtn.textContent = "duplicate";
  dupBtn.addEventListener("click", () => openConnectionForm(c, { duplicateOf: c.id }));
  actions.append(dupBtn);
  const editBtn = document.createElement("button");
  editBtn.textContent = "edit";
  editBtn.addEventListener("click", () => openConnectionForm(c));
  actions.append(editBtn);
  const delBtn = document.createElement("button");
  delBtn.className = "danger";
  delBtn.textContent = "delete";
  delBtn.addEventListener("click", async () => {
    await api(`/api/connections/${encodeURIComponent(c.id)}`, { method: "DELETE" });
    await refreshConnections();
  });
  actions.append(delBtn);
  tr.append(actions);
  const tagsCell = document.createElement("td");
  tagsCell.className = "mono muted";
  tagsCell.textContent = Array.isArray(c.tags) ? c.tags.join(", ") : "";
  tr.insertBefore(tagsCell, actions);
  return tr;
}

// ---------- export / import ----------
/**
 * Export every group + connection + stored secret as one JSON file
 * (sshpilot-style backup). Optional passphrase seals the file with
 * AES-256-GCM/scrypt; an empty passphrase exports plaintext JSON — the
 * download is a browser blob, the secret never touches a page field.
 */
function openExportButton(): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.textContent = "Export";
  btn.addEventListener("click", () => {
    const passI = input("", "password", "passphrase to seal the file (optional)");
    openModal((close) => {
      const m = document.createElement("div");
      m.innerHTML = "<h3>Export connections</h3>";
      const note = document.createElement("p");
      note.className = "muted";
      note.textContent =
        "Downloads every group, connection and stored password. With a passphrase the file is encrypted; without one the passwords are readable by anyone holding the file.";
      const err = document.createElement("p");
      err.style.color = "#ef4444";
      err.style.fontSize = "0.85rem";
      err.style.display = "none";
      m.append(note, field("Passphrase", passI), err);
      const actions = document.createElement("div");
      actions.className = "actions";
      const cancel = document.createElement("button");
      cancel.textContent = "Cancel";
      cancel.addEventListener("click", close);
      const ok = document.createElement("button");
      ok.className = "primary";
      ok.textContent = "Download";
      ok.addEventListener("click", async () => {
        try {
          const res = await fetch(authorized("/api/export"), {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ passphrase: passI.value }),
          });
          if (!res.ok) throw new Error(`${res.status} ${await res.text()}`.trim());
          const disposition = res.headers.get("content-disposition") ?? "";
          const match = /filename="([^"]+)"/.exec(disposition);
          const filename = match?.[1] ?? "remote-control-export.json";
          const text = await res.text();
          const url = URL.createObjectURL(new Blob([text], { type: "application/json" }));
          const a = document.createElement("a");
          a.href = url;
          a.download = filename;
          a.click();
          URL.revokeObjectURL(url);
          close();
        } catch (e) {
          err.textContent = String(e);
          err.style.display = "";
        }
      });
      actions.append(cancel, ok);
      m.append(actions);
      return m;
    });
  });
  return btn;
}

/** Import a previously exported file: merge (default) or replace. */
function openImportButton(): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.textContent = "Import";
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".json,application/json";
  picker.style.display = "none";
  picker.addEventListener("change", () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    void file.text().then((text) => importModal(file.name, text));
  });
  btn.addEventListener("click", () => picker.click());
  btn.after(picker);
  return btn;
}

function importModal(filename: string, fileText: string): void {
  const modeI = document.createElement("select");
  for (const [value, label] of [
    ["merge", "Merge — keep existing, update matches"],
    ["replace", "Replace — wipe connections and groups first"],
  ]) {
    const o = document.createElement("option");
    o.value = value;
    o.textContent = label;
    modeI.append(o);
  }
  const passI = input("", "password", "passphrase (only if the file is sealed)");
  openModal((close) => {
    const m = document.createElement("div");
    m.innerHTML = "<h3>Import connections</h3>";
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = `File: ${filename}. Stored passwords come back with the connections; the secret storage must be open.`;
    const err = document.createElement("p");
    err.style.color = "#ef4444";
    err.style.fontSize = "0.85rem";
    err.style.display = "none";
    m.append(note, field("Mode", modeI), field("Passphrase", passI), err);
    const actions = document.createElement("div");
    actions.className = "actions";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", close);
    const ok = document.createElement("button");
    ok.className = "primary";
    ok.textContent = "Import";
    ok.addEventListener("click", async () => {
      try {
        const body = JSON.stringify({ file: fileText, mode: modeI.value, passphrase: passI.value });
        const report = await api("/api/import", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
        });
        state.notice = `Import (${report.mode}): ${report.connections.created} created, ${report.connections.updated} updated, ${report.groups.created} groups created, ${report.groups.reused} reused, ${report.passwords} passwords restored.`;
        close();
        await refreshConnections();
      } catch (e) {
        err.textContent = String(e);
        err.style.display = "";
      }
    });
    actions.append(cancel, ok);
    m.append(actions);
    return m;
  });
}

/**
 * Import ssh/rdp/vnc hosts from a Motty backup (`.mottybak`). The file is
 * Argon2id + AES-256-GCM sealed and carries the passwords in the clear once
 * opened, so the password is typed here and the storage must be open. Merge is
 * the only mode: a connection matching protocol+host+port+login+name is
 * updated, everything else is created.
 */
function openImportMottyButton(): HTMLButtonElement {
  const btn = document.createElement("button");
  btn.textContent = "Import Motty";
  btn.title = "Import ssh/rdp/vnc connections from a Motty backup (.mottybak)";
  const picker = document.createElement("input");
  picker.type = "file";
  picker.accept = ".mottybak,application/json";
  picker.style.display = "none";
  picker.addEventListener("change", () => {
    const file = picker.files?.[0];
    picker.value = "";
    if (!file) return;
    void file.text().then((text) => importMottyModal(file.name, text));
  });
  btn.addEventListener("click", () => picker.click());
  btn.after(picker);
  return btn;
}

function importMottyModal(filename: string, fileText: string): void {
  const passI = input("", "password", "Motty backup password");
  openModal((close) => {
    const m = document.createElement("div");
    m.innerHTML = "<h3>Import from Motty</h3>";
    const note = document.createElement("p");
    note.className = "muted";
    note.textContent = `File: ${filename}. ssh, rdp and vnc hosts come across with their groups, tags, notes and stored passwords. Existing connections are kept; matches (protocol, host, port, login, name) are updated, the rest are created. The secret storage must be open.`;
    const err = document.createElement("p");
    err.style.color = "#ef4444";
    err.style.fontSize = "0.85rem";
    err.style.display = "none";
    m.append(note, field("Password", passI), err);
    const actions = document.createElement("div");
    actions.className = "actions";
    const cancel = document.createElement("button");
    cancel.textContent = "Cancel";
    cancel.addEventListener("click", close);
    const ok = document.createElement("button");
    ok.className = "primary";
    ok.textContent = "Import";
    ok.addEventListener("click", async () => {
      ok.disabled = true;
      try {
        const report = await api("/api/import/motty", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ file: fileText, password: passI.value, mode: "merge" }),
        });
        const skipped = report.skipped > 0 ? `, ${report.skipped} skipped (other protocols or deleted)` : "";
        state.notice = `Motty import (merge): ${report.connections.created} created, ${report.connections.updated} updated, ${report.groups.created} groups created, ${report.groups.reused} reused, ${report.passwords} passwords restored${skipped}.`;
        close();
        await refreshConnections();
      } catch (e) {
        err.textContent = String(e);
        err.style.display = "";
        ok.disabled = false;
      }
    });
    actions.append(cancel, ok);
    m.append(actions);
    return m;
  });
}

// ---------- settings view ----------

function cardEl(title?: string): { card: HTMLDivElement; body: HTMLDivElement } {
  const card = document.createElement("div");
  card.className = "card";
  const body = document.createElement("div");
  if (title) {
    const h = document.createElement("h2");
    h.textContent = title;
    card.append(h);
  }
  card.append(body);
  return { card, body };
}

function preEl(text = ""): HTMLPreElement {
  const pre = document.createElement("pre");
  pre.textContent = text;
  return pre;
}

/**
 * Console settings (G2): server port/status, vault auto-lock, pass store
 * directory, RDP/VNC client overrides, ghostty import and the ssh config
 * summary. Every field is persisted through PATCH /api/settings, so it is
 * visible in GET /api/state as well.
 */
function settingsView(main: HTMLElement): void {
  const { card, body } = cardEl("Server and storage");
  const status = preEl("loading…");
  const portI = input("0", "number", "0 = ephemeral port");
  const autoLockI = input("0", "number", "0 = never lock automatically");
  const storeDirI = input("", "text", "/path/to/pass-store");
  const rdpI = input("", "text", "xfreerdp3 (empty = PATH discovery)");
  const vncI = input("", "text", "vncviewer (empty = per-connection / discovery)");
  const message = document.createElement("p");
  message.className = "muted";

  const saveBtn = document.createElement("button");
  saveBtn.className = "primary";
  saveBtn.textContent = "Save settings";
  const lockBtn = document.createElement("button");
  lockBtn.textContent = "Lock now";
  const actions = document.createElement("div");
  actions.className = "actions";
  actions.append(saveBtn, lockBtn);

  body.append(
    status,
    field("Console port", portI),
    field("Vault auto-lock (minutes)", autoLockI),
    field("Secret storage directory (PASSWORD_STORE_DIR)", storeDirI),
    field("RDP client override", rdpI),
    field("VNC viewer override", vncI),
    actions,
    message,
  );
  main.append(card);

  const refreshStatus = async (): Promise<void> => {
    try {
      const [stateBody, settingsBody] = await Promise.all([api("/api/state"), api("/api/settings")]);
      status.textContent = JSON.stringify(
        {
          version: stateBody.version,
          console: stateBody.console,
          vault: stateBody.vault,
          settings: stateBody.settings,
          sshConfigPath: stateBody.sshConfigPath,
        },
        null,
        2,
      );
      const settings = settingsBody.settings ?? {};
      portI.value = String(settings.consolePort ?? 0);
      autoLockI.value = String(settings.autoLockMinutes ?? 0);
      storeDirI.value = String(settings.storeDir ?? "");
      rdpI.value = String(settings.rdpBinary ?? "");
      vncI.value = String(settings.vncBinary ?? "");
    } catch (e) {
      status.textContent = String(e);
    }
  };
  void refreshStatus();

  saveBtn.addEventListener("click", async () => {
    message.textContent = "";
    try {
      const patch = {
        consolePort: Number(portI.value || 0),
        autoLockMinutes: Number(autoLockI.value || 0),
        storeDir: storeDirI.value.trim(),
        rdpBinary: rdpI.value.trim(),
        vncBinary: vncI.value.trim(),
      };
      const result = await api("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      if (result.restart) {
        message.textContent =
          "Saved. The console port changed: this tab's origin is about to stop serving — reopen the console from the Remote Control panel.";
      } else {
        message.textContent = "Saved.";
      }
      await refreshStatus();
    } catch (e) {
      message.textContent = String(e);
    }
  });

  lockBtn.addEventListener("click", async () => {
    try {
      await api("/api/vault/lock", { method: "POST" });
      message.textContent = "Secret storage locked.";
    } catch (e) {
      message.textContent = String(e);
    }
    await refreshStatus();
  });

  // Ghostty import. The Apply button used to POST a second, non-existent
  // route under this one (the stage-0.18.10 defect): the server serves only
  // POST /api/ghostty/import, which is what it calls now.
  const { card: gcard, body: gbody } = cardEl("Ghostty settings import");
  const previewBtn = document.createElement("button");
  previewBtn.textContent = "Preview import";
  const applyBtn = document.createElement("button");
  applyBtn.className = "primary";
  applyBtn.textContent = "Apply";
  applyBtn.disabled = true;
  const gresult = preEl("");
  gbody.append(previewBtn, applyBtn, gresult);
  main.append(gcard);

  let lastSettings: unknown = {};
  previewBtn.addEventListener("click", async () => {
    try {
      const preview = await api("/api/ghostty/import");
      gresult.textContent = JSON.stringify(preview, null, 2);
      lastSettings = preview.settings;
      applyBtn.disabled = !preview.found;
    } catch (e) {
      gresult.textContent = String(e);
    }
  });
  applyBtn.addEventListener("click", async () => {
    try {
      const r = await api("/api/ghostty/import", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: lastSettings }),
      });
      gresult.textContent = JSON.stringify(r, null, 2);
    } catch (e) {
      gresult.textContent = String(e);
    }
  });

  // SSH config (H3): what the plugin sees, plus a batch sync of the ssh
  // connections. A hand-written alias is reported per connection, never
  // overwritten.
  const { card: scard, body: sbody } = cardEl("~/.ssh/config");
  const sresult = preEl("loading…");
  const reloadBtn = document.createElement("button");
  reloadBtn.textContent = "Reload";
  const syncAllBtn = document.createElement("button");
  syncAllBtn.textContent = "Sync all SSH connections";
  sbody.append(reloadBtn, syncAllBtn, sresult);
  main.append(scard);

  const loadSshConfig = async (): Promise<void> => {
    try {
      const body = await api("/api/ssh-config");
      const config = body.config ?? {};
      const hosts = Array.isArray(config.hosts) ? config.hosts : [];
      const managed = hosts.filter((host: any) => host.managedConnectionId);
      sresult.textContent = JSON.stringify(
        {
          path: config.path,
          exists: config.exists,
          revision: String(config.revision ?? "").slice(0, 12),
          hosts: hosts.length,
          managed: managed.map((host: any) => `${host.alias} → ${host.managedConnectionId}`),
          includes: config.includes,
          warnings: config.warnings,
        },
        null,
        2,
      );
    } catch (e) {
      sresult.textContent = String(e);
    }
  };
  void loadSshConfig();
  reloadBtn.addEventListener("click", () => void loadSshConfig());
  syncAllBtn.addEventListener("click", async () => {
    syncAllBtn.disabled = true;
    const sshConnections = state.connections.filter((c) => c.protocol === "ssh");
    const lines: string[] = [];
    for (const connection of sshConnections) {
      try {
        const r = await api("/api/ssh-config/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ connectionId: connection.id }),
        });
        lines.push(`${connection.name}: ${r.alias} ${r.action}`);
      } catch (e) {
        lines.push(`${connection.name}: ${String(e)}`);
      }
    }
    sresult.textContent = lines.length > 0 ? lines.join("\n") : "No SSH connections yet.";
    syncAllBtn.disabled = false;
  });
}

const VIEWS: Record<string, (m: HTMLElement) => void> = {
  sessions: sessionsView,
  connections: connectionsView,
  settings: settingsView,
};

// ---------- SSE + polling ----------
function startLiveUpdates(): void {
  try {
    const events = new EventSource(authorized("/api/events"));
    events.onopen = () => {
      state.live = true;
      if (state.view === "sessions") render();
    };
    events.onerror = () => {
      state.live = false;
    };
    // An external window was registered, killed or pruned (G1): refresh at
    // once instead of waiting for the poll.
    events.addEventListener("sessions", () => {
      if (state.view === "sessions") void refreshSessions();
    });
  } catch {
    // ignore — the poll below still keeps the view current
  }
  // Paseo terminals are owned by the daemon and have no change event the
  // plugin can subscribe to, so the view also polls (SSE makes the RDP/VNC
  // rows instant).
  setInterval(() => {
    if (state.view === "sessions") void refreshSessions();
  }, 5000);
}

// ---------- init ----------
// The screen/RPC can ask for a specific landing action (stage 0.25.11, G3:
// the `/remote new` slash command and the "New remote connection" item).
const initialAction = params.get("action") ?? "";

render();
void refreshSessions();
void refreshConnections().then(() => {
  if (initialAction === "new") {
    state.view = "connections";
    render();
    openConnectionForm(null);
  }
});
startLiveUpdates();
