import { describe, it, expect } from "vitest";
import { SUBTITULOS, TABS } from "../src/data/navigation";

describe("línea de apoyo de las pestañas", () => {
  it("sólo hay líneas para pestañas reales, cortas y en voseo", () => {
    const rutas = new Set(TABS.map((t) => t.path));
    for (const [ruta, texto] of Object.entries(SUBTITULOS)) {
      expect(rutas.has(ruta)).toBe(true);
      expect(texto.length).toBeLessThanOrEqual(80);
      expect(texto).not.toMatch(/\b(tienes|puedes|elige|pregunta)\b/i);
    }
  });
});
