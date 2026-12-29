import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/** La estrella sin marcar es un control: WCAG 1.4.11 pide 3:1 contra donde se apoya. */
const css = readFileSync("src/index.css", "utf8");
const token = (n) => css.match(new RegExp(`--${n}:\\s*(#[0-9a-f]{6})`, "i"))[1];
const luz = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contraste = (a, b) => {
  const [x, y] = [luz(a), luz(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe("--star-off", () => {
  it.each(["bg", "surface-overlay"])("llega a 3:1 sobre --%s", (fondo) => {
    expect(contraste(token("star-off"), token(fondo))).toBeGreaterThanOrEqual(3);
  });

  it("la marcada se distingue de la apagada", () => {
    expect(contraste(token("gold"), token("star-off"))).toBeGreaterThanOrEqual(2);
  });
});

describe("--border-field", () => {
  it.each(["bg", "surface-overlay"])("el borde del buscador llega a 3:1 sobre --%s", (fondo) => {
    expect(contraste(token("border-field"), token(fondo))).toBeGreaterThanOrEqual(3);
  });
});
