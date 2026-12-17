import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const { default: WineRow } = await import("../src/components/WineRow");

/**
 * El stock de cada fila: el número (abre la hoja para sumar o corregir) y la copa («Tomé una botella»).
 * Son DOS botones separados, cada uno con una intención: el toque suelto nunca cambia el stock, salvo
 * «Tomé una botella», que es el único que cuenta como consumo (y trae «Deshacer»).
 */
afterEach(cleanup);

const VINO = { _id: "1", name: "Trumpeter", winery: "Rutini", varietal: "Malbec", type: "red", quantity: 2, tasted: false, favorite: false };

const montar = (extra = {}, wine = VINO) => {
  const h = { onSumarStock: vi.fn(), onAbrirUna: vi.fn() };
  const props = {
    wine,
    vista: "probados",
    esGrilla: false,
    enFavoritos: false,
    modoSeleccion: false,
    elegido: false,
    expanded: false,
    isPending: false,
    onAbrirFicha: vi.fn(),
    onSeleccionar: vi.fn(),
    onToggleTasted: vi.fn(),
    onToggleFavorite: vi.fn(),
    onExpandir: vi.fn(),
    onEliminar: vi.fn(),
    ...h,
    ...extra,
  };
  return { ...h, ...render(<WineRow {...props} />) };
};

describe("WineRow: stock de la fila", () => {
  it("«Tomé una botella» y el número llaman a su handler con el vino, sin abrir la ficha", () => {
    const onAbrirFicha = vi.fn();
    const { onSumarStock, onAbrirUna } = montar({ onAbrirFicha });
    fireEvent.click(screen.getByRole("button", { name: "Tomé una botella" }));
    expect(onAbrirUna).toHaveBeenCalledWith(VINO);
    expect(onSumarStock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: /tocá para sumar o corregir/i }));
    expect(onSumarStock).toHaveBeenCalledWith(VINO);
    expect(onAbrirFicha).not.toHaveBeenCalled();
  });

  it("no hay un «+» ni un «−» que cambien el stock de un toque", () => {
    montar();
    expect(screen.queryByRole("button", { name: /sumar una botella/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /abrir una botella/i })).toBeNull();
  });

  it("sin stock queda un solo botón, «Sumar botellas», que abre la hoja (no suma de una)", () => {
    const { onSumarStock, onAbrirUna } = montar({}, { ...VINO, quantity: 0 });
    expect(screen.queryByRole("button", { name: "Tomé una botella" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sumar botellas" }));
    expect(onSumarStock).toHaveBeenCalledWith({ ...VINO, quantity: 0 });
    expect(onAbrirUna).not.toHaveBeenCalled();
  });

  it("sin stock no muestra un 0: queda el \"+\" solo", () => {
    const { container } = montar({}, { ...VINO, quantity: 0 });
    expect(container.querySelector(".wine-row__stepper-n")).toBeNull();
    expect(container.querySelector(".wine-row__stepper--solo")).not.toBeNull();
  });

  it.each(["instock", "probados", "favoritos"])("está en la vista %s (el stock se maneja sólo acá)", (vista) => {
    montar({ vista });
    expect(screen.getByRole("button", { name: "Tomé una botella" })).toBeInTheDocument();
  });

  it("no aparece en grilla, mientras se selecciona, ni sin el handler", () => {
    montar({ esGrilla: true });
    expect(screen.queryByRole("button", { name: "Tomé una botella" })).toBeNull();
    cleanup();
    montar({ modoSeleccion: true });
    expect(screen.queryByRole("button", { name: "Tomé una botella" })).toBeNull();
    cleanup();
    montar({ onSumarStock: undefined });
    expect(screen.queryByRole("button", { name: "Tomé una botella" })).toBeNull();
  });

  it("con una acción en vuelo los botones se apagan", () => {
    montar({ isPending: true });
    expect(screen.getByRole("button", { name: "Tomé una botella" })).toBeDisabled();
    expect(screen.getByRole("button", { name: /tocá para sumar o corregir/i })).toBeDisabled();
  });

  it("los dos controles no son vecinos pegados: cada uno es un botón propio dentro del grupo", () => {
    const { container } = montar();
    const grupo = container.querySelector(".wine-row__stepper");
    const botones = grupo.querySelectorAll("button");
    expect(botones).toHaveLength(2);
    // Orden: primero el número (ajusta), después la copa (consume): nunca «−» y «+» uno al lado del otro.
    expect(botones[0].className).toContain("wine-row__stepper-n");
    expect(botones[1].className).toContain("wine-row__tomar");
  });

  it("marcar como tomado no ocupa lugar en la fila", () => {
    montar({ vista: "instock" });
    expect(screen.queryByText("Marcar como tomado")).toBeNull();
    expect(screen.queryByText("Ya lo tomé")).toBeNull();
  });
});
