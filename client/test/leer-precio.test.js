import { describe, it, expect } from "vitest";
import { leerPrecio, ultimoPrecio } from "../src/utils/leerPrecio";

describe("leerPrecio", () => {
  it.each([
    ["12500", 12500],
    ["12.500", 12500],
    ["1.250.000", 1250000],
    ["12500,50", 12500.5],
    ["$ 12.500,50", 12500.5],
    // El teclado decimal del teléfono da punto: multiplicaba el precio por cien.
    ["12500.50", 12500.5],
    ["0", 0],
  ])("%s es %d", (texto, valor) => expect(leerPrecio(texto)).toBe(valor));

  it("vacío es null y lo que no se entiende es NaN", () => {
    expect(leerPrecio("  ")).toBeNull();
    for (const malo of ["caro", "12,5,0", "1.25.00", "-5", "1e9"]) expect(leerPrecio(malo)).toBeNaN();
  });
});

describe("ultimoPrecio", () => {
  const l = (dia, price) => ({ addedAt: `2026-01-${dia}`, price });
  it("la recompra más nueva con precio, venga en el orden que venga", () => {
    expect(ultimoPrecio({ purchase: { price: 100 }, lots: [l("20", 300), l("01", 100), l("10", 200)] })).toBe(300);
  });
  it("sin recompra con precio, el cargado en el vino, aunque el primer lote diga otro", () => {
    expect(ultimoPrecio({ purchase: { price: 150 }, lots: [l("01", 100), l("10")] })).toBe(150);
  });
  it("uno tomado afuera y después comprado muestra lo que costó esa compra; sin nada, cero", () => {
    expect(ultimoPrecio({ lots: [l("10", 900)] })).toBe(900);
    expect(ultimoPrecio({})).toBe(0);
  });
});
