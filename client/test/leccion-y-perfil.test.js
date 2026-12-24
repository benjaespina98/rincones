import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CONCEPTS, pickLesson } from "../src/data/wineConcepts";
import { loMasTomado } from "../src/utils/loMasTomado";

describe("pickLesson: el concepto del día", () => {
  const stats = (totals) => ({ totals, topVarietals: [] });
  const elegidos = (s) => new Set(Array.from({ length: 200 }, (_, seed) => pickLesson({ stats: s, seed })));

  it("con 15 vinos y ninguna botella no habla de guardar: cuenta botellas, no vinos", () => {
    expect(elegidos(stats({ total: 15, stock: 0, bottles: 0, consumed: 15 }))).not.toContain("guarda");
  });

  it("con botellas en casa, sí puede tocar", () => {
    expect(elegidos(stats({ total: 2, stock: 2, bottles: 6 }))).toContain("guarda");
  });

  it("siempre devuelve un concepto que existe, también sin datos", () => {
    for (const s of [undefined, null, stats({})]) for (const id of elegidos(s)) expect(CONCEPTS[id]).toBeTruthy();
  });

  it("ningún texto afirma cuántas botellas tenés", () => {
    const fuente = readFileSync(resolve(process.cwd(), "src/data/wineConcepts.js"), "utf8");
    expect(fuente).not.toMatch(/Tenés \$\{/);
  });
});

describe("loMasTomado", () => {
  const w = (varietal, region, extra = {}) => ({ varietal, region, tasted: true, quantity: 0, ...extra });

  it("cuenta sólo los tomados y de a un vino, no de a botella", () => {
    const { uvas } = loMasTomado([
      w("Malbec", "", { quantity: 6 }),
      w("Malbec", ""),
      w("Tannat", ""),
      w("Tannat", "", { tasted: false, quantity: 12 }),
    ]);
    expect(uvas).toEqual([{ nombre: "Malbec", n: 2 }, { nombre: "Tannat", n: 1 }]);
  });

  it("muestra hasta cuatro uvas, sin inventar una fila «Otras»", () => {
    const { uvas } = loMasTomado(["A", "B", "C", "D", "E", ""].map((u) => w(u, "")));
    expect(uvas).toHaveLength(4);
    expect(uvas.map((u) => u.nombre)).not.toContain("Otras");
  });

  it("las regiones van sólo si hay dos que se repiten, unificadas", () => {
    expect(loMasTomado([w("Malbec", "Mendoza"), w("Malbec", "Mendoza Argentina")]).regiones).toEqual([]);
    const { regiones } = loMasTomado([
      w("Malbec", "Mendoza"), w("Malbec", "Mendoza Argentina"), w("Tannat", "Mendoza"),
      w("Torrontés", "Salta | Argentina"), w("Torrontés", "Salta"), w("Merlot", "Neuquén"),
    ]);
    expect(regiones).toEqual([{ nombre: "Mendoza", n: 3 }, { nombre: "Salta", n: 2 }]);
  });

  it("sin bodega no rompe", () => {
    expect(loMasTomado(null)).toEqual({ uvas: [], regiones: [] });
  });
});
