import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";

const { default: WineRow } = await import("../src/components/WineRow");

/**
 * Lo reportado: un vino tomado al que le sumabas una botella y se la abrías
 * quedaba EXACTAMENTE igual en la lista. El historial avanzaba en el servidor y
 * la fila no lo decía. Estos tests fijan que ahora lo dice, y dónde no.
 */
const hoy = new Date().toISOString();
const TOMADO = {
  _id: "1",
  name: "Catena Alta",
  winery: "Catena Zapata",
  varietal: "Malbec",
  type: "red",
  quantity: 0,
  tasted: true,
  consumptionCount: 2,
  lastConsumedAt: hoy,
  favorite: false,
};

const props = {
  wine: TOMADO,
  vista: "probados",
  esGrilla: false,
  modoSeleccion: false,
  elegido: false,
  isPending: false,
  onAbrirFicha: () => {},
  onSeleccionar: () => {},
  onToggleFavorite: () => {},
  onStock: () => {},
  onEliminar: () => {},
};

const dato = (c) => c.querySelector(".wine-row__dato")?.textContent;

describe("WineRow: lo que pasó con el vino", () => {
  it("en Tomados dice cuándo, y cuántas veces desde la segunda", () => {
    const { container, rerender } = render(<WineRow {...props} />);
    expect(dato(container)).toBe("2 veces · hoy");
    rerender(<WineRow {...props} wine={{ ...TOMADO, consumptionCount: 1, lots: [{ quantity: 1, remaining: 0 }] }} />);
    expect(dato(container)).toBe("Hoy");
  });

  it("en En stock ese lugar es de la botella que tenés: dónde está y hasta cuándo", () => {
    const año = new Date().getFullYear();
    const wine = { ...TOMADO, quantity: 2, cellar: { location: "Heladera", drinkFrom: año - 1, drinkUntil: año + 2 } };
    const { container } = render(<WineRow {...props} vista="instock" wine={wine} />);
    expect(dato(container)).toBe(`Heladera · Tomalo hasta ${año + 2}`);
  });

  it("en fotos no hay renglón de fecha", () => {
    const { container } = render(<WineRow {...props} esGrilla />);
    expect(dato(container)).toBeUndefined();
  });

  it("un vino sin tomar no dice nada aunque tenga un contador viejo", () => {
    const { container } = render(<WineRow {...props} wine={{ ...TOMADO, quantity: 2, tasted: false }} />);
    expect(dato(container)).toBeUndefined();
  });
});
