import tokens from "../../../../../design/tokens.json";
import { fontAssets, fontFamily } from "../fonts";
import { colors, darkPalette, hitArea, lightPalette, type ColorName } from "../tokens";

/** WCAG contrast between two #RRGGBB colours. */
function contrast(a: string, b: string) {
  const light = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => {
      const v = parseInt(hex.slice(i, i + 2), 16) / 255;
      return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  const [x, y] = [light(a), light(b)].sort((m, n) => n - m) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

describe("theme", () => {
  it("takes every design colour from design/tokens.json", () => {
    expect(lightPalette).toMatchObject(tokens.color);
    expect(colors.indigo).toBe("#2D3E8C");
    expect(colors.washi).toBe("#F4F0E6");
  });

  it("dark names the same colours as light", () => {
    expect(Object.keys(darkPalette).sort()).toEqual(Object.keys(lightPalette).sort());
  });

  // Text on what it sits on. 4.5 is the WCAG AA floor for body text.
  const pairs: [ColorName, ColorName][] = [
    ["ink", "washi"],
    ["ink", "surface"],
    ["ink", "gold"],
    ["ink", "matcha"],
    ["ink", "chipOff"],
    ["muted", "washi"],
    ["muted", "surface"],
    ["link", "washi"],
    ["link", "surface"],
    ["white", "indigo"],
    ["white", "night"],
    ["night", "vermilion"],
    ["goldBright", "indigo"],
    ["goldBright", "night"],
    ["quiet", "night"],
  ];
  it.each(pairs)("%s reads on %s in both looks", (text, ground) => {
    expect(contrast(lightPalette[text], lightPalette[ground])).toBeGreaterThanOrEqual(4.5);
    expect(contrast(darkPalette[text], darkPalette[ground])).toBeGreaterThanOrEqual(4.5);
  });

  it("vermilion reads as text in dark", () => {
    expect(contrast(darkPalette.vermilion, darkPalette.surface)).toBeGreaterThanOrEqual(4.5);
  });

  it("keeps the 44 point minimum hit area", () => {
    expect(hitArea.min).toBe(44);
  });

  it("only names font families that are loaded", () => {
    for (const family of Object.values(fontFamily)) {
      expect(Object.keys(fontAssets)).toContain(family);
    }
  });
});
