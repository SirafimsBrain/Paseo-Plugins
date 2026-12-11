/**
 * Host typography for plugin UIs.
 *
 * Paseo 0.21.1 hands every component the scaled interface sizes as
 * `theme.fontSize` (`PluginFontSizes`): the host applies Settings → Appearance
 * → Interface / Content / Code size itself. Older copies of this module rebuilt
 * the scale by reading the app settings out of web `localStorage`, which the
 * cross-platform rules keep out of cross-platform modules and which ignored
 * browser zoom. The sizes now arrive with the props, so the page store is not read.
 *
 * The host also applies the configured interface font through its own
 * `--paseo-ui-font` rule, so this module never sets a `fontFamily` for
 * interface text — it inherits the host rule. The theme carries no font
 * families, so `uiFontFamily` and `monoFontFamily` stay empty.
 *
 * `scale` is the bridge between the theme tokens and the hardcoded numbers
 * plugin styles use: `scaledFont(13, typography)` reproduces the host's own
 * multiplication and rounding.
 */

/** Host-side fontSize presets, unscaled (the host's own base table). */
export const HOST_FONT_SIZE = {
  sm: 12,
  base: 14,
  lg: 16,
  xl: 18,
  "2xl": 20,
  "3xl": 22,
  "4xl": 26,
} as const;

/** Host-side fontSize presets that the scale factor is applied to. */
export type HostFontSizeToken = keyof typeof HOST_FONT_SIZE;

/** The scaled sizes the host supplies as `theme.fontSize`. */
export interface HostFontSizes {
  readonly sm: number;
  readonly base: number;
  readonly lg: number;
  readonly xl: number;
  readonly "2xl": number;
  readonly "3xl": number;
  readonly "4xl": number;
  readonly content: number;
  readonly code: number;
}

export interface HostTypography {
  /** Computed interface text scale: uiBaseFontSize / 14. 1 = default. */
  scale: number;
  /** Always "" — the host applies the interface font itself. */
  uiFontFamily: string;
  /** Always "" — the theme carries no code font family. */
  monoFontFamily: string;
  /** Interface size (px), 14 when unset. */
  uiBaseFontSize: number;
  /** Content size (px), 15 when unset. */
  contentFontSize: number;
  /** Code size (px), 12 when unset. */
  codeFontSize: number;
}

const DEFAULT_TYPOGRAPHY: HostTypography = {
  scale: 1,
  uiFontFamily: "",
  monoFontFamily: "",
  uiBaseFontSize: HOST_FONT_SIZE.base,
  contentFontSize: 15,
  codeFontSize: 12,
};

export function defaultHostTypography(): HostTypography {
  return { ...DEFAULT_TYPOGRAPHY };
}

function toFiniteNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim().length > 0) {
    const parsed = Number(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return null;
}

function clampScale(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 1;
  // Keep the exact ratio so scaled sizes track the host's own math; clamp to
  // a sane band against a corrupt or missing theme.
  return Math.min(2, Math.max(0.5, value));
}

/**
 * Turns the host's scaled sizes (`theme.fontSize`) into `HostTypography`.
 * Returns `null` when the host supplies no sizes — a client older than
 * 0.21.1 — so the caller falls back to the defaults.
 */
export function typographyFromHostSizes(
  sizes: HostFontSizes | null | undefined,
): HostTypography | null {
  if (!sizes) return null;
  const uiBaseFontSize = toFiniteNumber(sizes.base) ?? DEFAULT_TYPOGRAPHY.uiBaseFontSize;
  return {
    scale: clampScale(uiBaseFontSize / HOST_FONT_SIZE.base),
    uiFontFamily: "",
    monoFontFamily: "",
    uiBaseFontSize,
    contentFontSize: toFiniteNumber(sizes.content) ?? DEFAULT_TYPOGRAPHY.contentFontSize,
    codeFontSize: toFiniteNumber(sizes.code) ?? DEFAULT_TYPOGRAPHY.codeFontSize,
  };
}

/**
 * Applies the host typography to a raw fontSize number the way the host
 * applies its presets: multiplies by the user's scale and rounds to integer.
 * Use this for every hardcoded fontSize in plugin styles.
 */
export function scaledFont(base: number, typography: HostTypography): number {
  const value = base * typography.scale;
  return Math.max(1, Math.round(value));
}

/**
 * Resolves the font family to use for interface text. Empty here — the host's
 * `--paseo-ui-font` rule already applies the configured interface font to
 * plugin surfaces, and the plugin must not override it.
 */
export function interfaceFontFamily(typography: HostTypography): string | null {
  const family = typography.uiFontFamily;
  return family.length > 0 ? family : null;
}

/**
 * Resolves the font family for monospace text (templates, code). Empty here:
 * the theme carries no code font, so plugin styles fall back to their own
 * `"monospace"` stack.
 */
export function monoFontFamily(typography: HostTypography): string | null {
  const family = typography.monoFontFamily;
  return family.length > 0 ? family : null;
}
