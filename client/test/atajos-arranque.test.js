import { describe, it, expect } from "vitest";
import { sugerenciasDeArranque, momentoDelDia, esFinde } from "../src/utils/atajosDeArranque";

/** Las cuatro sugerencias del Sommelier: tres comidas según la hora, el día y la estación, y qué comprar. */
const COMPRAR = "¿Qué me recomendás comprar?";
// 2026: martes 14/07 (invierno, día hábil), sábado 17/01 (verano, finde).
const martesMediodia = new Date(2026, 6, 14, 13, 0);
const sabadoNoche = new Date(2026, 0, 17, 21, 0);

const etiquetas = (args) => sugerenciasDeArranque(args).map((s) => s.label);
const frecuencia = (ahora, veces = 400) => {
  const cuenta = {};
  for (let i = 0; i < veces; i += 1) {
    for (const l of etiquetas({ ahora, semilla: i / veces })) cuenta[l] = (cuenta[l] || 0) + 1;
  }
  return cuenta;
};

describe("momentoDelDia / esFinde", () => {
  it("parte el día en mediodía, tarde, noche y mañana", () => {
    expect(momentoDelDia(13)).toBe("mediodia");
    expect(momentoDelDia(17)).toBe("tarde");
    expect(momentoDelDia(21)).toBe("noche");
    expect(momentoDelDia(2)).toBe("noche");
    expect(momentoDelDia(8)).toBe("manana");
  });

  it("el fin de semana empieza el viernes a la noche", () => {
    expect(esFinde(new Date(2026, 0, 17, 10))).toBe(true); // sábado
    expect(esFinde(new Date(2026, 0, 18, 10))).toBe(true); // domingo
    expect(esFinde(new Date(2026, 0, 16, 21))).toBe(true); // viernes 21h
    expect(esFinde(new Date(2026, 0, 16, 10))).toBe(false); // viernes 10h
    expect(esFinde(new Date(2026, 0, 14, 21))).toBe(false); // miércoles
  });
});

describe("sugerenciasDeArranque", () => {
  it("son cuatro, sin repetir: tres comidas y comprar, en primera persona", () => {
    for (let i = 0; i < 40; i += 1) {
      const lista = sugerenciasDeArranque({ ahora: martesMediodia, semilla: i / 40 });
      expect(new Set(lista.map((s) => s.label)).size).toBe(4);
      expect(lista[3].label).toBe(COMPRAR);
      for (const s of lista.slice(0, 3)) expect(s.pregunta).toMatch(/^¿Qué tomo con /);
    }
  });

  it("sin botellas, comprar va primero", () => {
    const lista = etiquetas({ ahora: martesMediodia, sinStock: true, semilla: 0.3 });
    expect(lista).toHaveLength(4);
    expect(lista[0]).toBe(COMPRAR);
  });

  it("con la misma semilla las comidas no cambian cuando llega el stock", () => {
    const con = etiquetas({ ahora: martesMediodia, semilla: 0.7 }).slice(0, 3);
    const sin = etiquetas({ ahora: martesMediodia, semilla: 0.7, sinStock: true }).slice(1);
    expect(sin).toEqual(con);
  });

  it("cambia de una visita a otra", () => {
    const distintas = new Set();
    for (let i = 0; i < 40; i += 1) distintas.add(etiquetas({ ahora: martesMediodia, semilla: i / 40 }).join("|"));
    expect(distintas.size).toBeGreaterThan(15);
  });

  it("el fin de semana pesan el asado y la picada (mismo mes y hora: sólo cambia el día)", () => {
    const finde = frecuencia(sabadoNoche);
    const semana = frecuencia(new Date(2026, 0, 14, 21, 0));
    expect(finde.Asado).toBeGreaterThan(semana.Asado);
    expect(finde.Picada).toBeGreaterThan(semana.Picada);
  });

  it("al mediodía sale más ensalada que de noche", () => {
    expect(frecuencia(new Date(2026, 2, 10, 13)).Ensalada).toBeGreaterThan(frecuencia(new Date(2026, 2, 10, 21)).Ensalada);
  });

  it("sigue la estación: pescado en verano, pasta en invierno", () => {
    const verano = frecuencia(new Date(2026, 0, 14, 13));
    const invierno = frecuencia(martesMediodia);
    expect(verano.Pescado).toBeGreaterThan(invierno.Pescado);
    expect(invierno.Pasta).toBeGreaterThan(verano.Pasta);
  });
});
