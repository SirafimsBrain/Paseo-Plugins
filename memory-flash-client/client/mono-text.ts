import { Platform } from "react-native";

/**
 * Marks text that shows code: a client UUID, a host URL or an API key prefix.
 *
 * Paseo paints the configured interface font on every element under the app
 * root with `:is(#root, #overlay-root) *:not([data-pmono])…`. `data-pmono` is
 * the host's marker for a code surface, so the interface font does not reach
 * these elements. Paseo 0.21.1 gives plugins no code font (the theme carries
 * colors and sizes only) and styles the marker no further, so the text keeps
 * the host's default font.
 *
 * The marker is web-only: `dataSet` is how React Native Web writes a `data-*`
 * attribute, and a native client has no DOM.
 */
export const MONO_TEXT_PROPS =
  Platform.OS === "web" ? ({ dataSet: { pmono: "" } } as const) : {};
