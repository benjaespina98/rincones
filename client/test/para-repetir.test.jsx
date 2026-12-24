import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { vinosParaRepetir } from "../src/utils/paraRepetir";

const { bodega } = vi.hoisted(() => ({ bodega: { wines: [] } }));
vi.mock("../src/hooks/useWineCollection", () => ({ useWineCollection: () => bodega }));
const { default: ParaRepetir } = await import("../src/components/ParaRepetir");

afterEach(cleanup);

const vino = (id, extra = {}) => ({ _id: id, name: `Vino ${id}`, varietal: "Malbec", type: "red", tasted: true, quantity: 0, rating: 5, ...extra });

describe("vinosParaRepetir", () => {
  it("sólo tomados, con 4 o más y sin botellas", () => {
    const lista = vinosParaRepetir([
      vino("si"),
      vino("cuatro", { rating: 4 }),
      vino("bajo", { rating: 3.5 }),
      vino("con-stock", { quantity: 1 }),
      vino("sin-tomar", { tasted: false }),
      vino("sin-puntaje", { rating: 0 }),
    ]);
    expect(lista.map((w) => w._id)).toEqual(["si", "cuatro"]);
  });

  it("ordena por puntaje y, a igual puntaje, por el tomado hace menos", () => {
    const lista = vinosParaRepetir([
      vino("a", { rating: 4 }),
      vino("viejo", { lastConsumedAt: "2026-01-01" }),
      vino("nuevo", { lastConsumedAt: "2026-10-01" }),
    ]);
    expect(lista.map((w) => w._id)).toEqual(["nuevo", "viejo", "a"]);
  });

  it("con datos raros devuelve una lista vacía", () => {
    expect(vinosParaRepetir(null)).toEqual([]);
    expect(vinosParaRepetir([null, {}])).toEqual([]);
  });
});

describe("la sección", () => {
  const montar = () => render(<MemoryRouter><ParaRepetir /></MemoryRouter>);

  it("no se dibuja si no hay ninguno", () => {
    bodega.wines = [vino("x", { quantity: 2 })];
    expect(montar().container).toBeEmptyDOMElement();
  });

  it("cada uno lleva a su ficha y dice el puntaje", () => {
    bodega.wines = [vino("x", { rating: 4.5 })];
    montar();
    expect(screen.getByRole("heading", { name: "Para repetir" })).toBeInTheDocument();
    expect(screen.getByRole("link")).toHaveAttribute("href", "/vino/x");
    expect(screen.getByRole("img", { name: "4,5 de 5" })).toBeInTheDocument();
  });
});
