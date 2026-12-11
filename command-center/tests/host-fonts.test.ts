import { describe, expect, it } from "vitest";
import {
  defaultHostTypography,
  interfaceFontFamily,
  monoFontFamily,
  scaledFont,
  typographyFromHostSizes,
} from "../shared/host-fonts";

const SIZES = {
  sm: 12,
  base: 14,
  lg: 16,
  xl: 18,
  "2xl": 20,
  "3xl": 22,
  "4xl": 26,
  content: 15,
  code: 12,
};

describe("typographyFromHostSizes", () => {
  it("returns null when the host supplies no sizes", () => {
    // Older clients have no `theme.fontSize`; callers fall back to defaults.
    expect(typographyFromHostSizes(undefined)).toBeNull();
    expect(typographyFromHostSizes(null)).toBeNull();
  });

  it("maps the theme tokens onto the typography record", () => {
    const result = typographyFromHostSizes({ ...SIZES, base: 16, content: 17, code: 14 })!;
    expect(result.scale).toBeCloseTo(16 / 14, 5);
    expect(result.uiBaseFontSize).toBe(16);
    expect(result.contentFontSize).toBe(17);
    expect(result.codeFontSize).toBe(14);
  });

  it("keeps default sizes at scale 1", () => {
    const result = typographyFromHostSizes(SIZES)!;
    expect(result.scale).toBe(1);
    expect(result.uiBaseFontSize).toBe(14);
    expect(result.contentFontSize).toBe(15);
    expect(result.codeFontSize).toBe(12);
  });

  it("falls back per field for a corrupt theme", () => {
    const result = typographyFromHostSizes({
      ...SIZES,
      base: Number.NaN,
      content: "junk" as unknown as number,
    })!;
    expect(result.scale).toBe(1);
    expect(result.uiBaseFontSize).toBe(14);
    expect(result.contentFontSize).toBe(15);
  });

  it("clamps insane scales", () => {
    expect(typographyFromHostSizes({ ...SIZES, base: 999 })!.scale).toBe(2);
    expect(typographyFromHostSizes({ ...SIZES, base: 1 })!.scale).toBe(0.5);
  });

  it("carries no font families: the host applies the interface font", () => {
    const result = typographyFromHostSizes({ ...SIZES, base: 16 })!;
    expect(interfaceFontFamily(result)).toBeNull();
    expect(monoFontFamily(result)).toBeNull();
  });
});

describe("scaledFont", () => {
  it("scales and rounds to integers", () => {
    const typography = typographyFromHostSizes({ ...SIZES, base: 16 })!;
    expect(scaledFont(14, typography)).toBe(Math.round(14 * (16 / 14)));
    expect(scaledFont(12, typography)).toBe(Math.round(12 * (16 / 14)));
  });

  it("keeps defaults untouched", () => {
    expect(scaledFont(12, defaultHostTypography())).toBe(12);
    expect(scaledFont(14, defaultHostTypography())).toBe(14);
  });
});
