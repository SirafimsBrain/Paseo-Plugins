import { useMemo } from "react";
import type { PluginTheme } from "@getpaseo/plugin";
import {
  defaultHostTypography,
  interfaceFontFamily,
  monoFontFamily,
  scaledFont,
  typographyFromHostSizes,
  type HostTypography,
} from "../shared/host-fonts";

/**
 * Resolves the host's typography from the sizes Paseo hands this component
 * (`theme.fontSize`, already scaled by Settings → Appearance). No page store
 * and no DOM global: the value arrives with the props, so a new interface size
 * reaches the plugin on its next render.
 *
 * Falls back to the defaults on a host older than 0.21.1, which supplies no
 * `theme.fontSize`.
 */
export function useHostTypography(theme: Pick<PluginTheme, "fontSize">): HostTypography {
  return useMemo(
    () => typographyFromHostSizes(theme.fontSize) ?? defaultHostTypography(),
    [theme.fontSize],
  );
}

export { interfaceFontFamily, monoFontFamily, scaledFont };
export type { HostTypography };
