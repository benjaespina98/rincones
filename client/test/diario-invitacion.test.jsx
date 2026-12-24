import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, configure, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import MomentsDiary from "../src/components/MomentsDiary";
import { getAllMoments } from "../src/services/wineApi";

vi.mock("../src/services/wineApi", () => ({ getAllMoments: vi.fn() }));

// Con la suite entera corriendo en paralelo el diario (carga perezosa) tardaba más del
// segundo por defecto en aparecer y el test fallaba sin que nada estuviera roto.
configure({ asyncUtilTimeout: 5000 });

/** El diario: vacío invita y dice que es privado; con momentos, los lista. */

const montar = () =>
  render(
    <MemoryRouter>
      <MomentsDiary />
    </MemoryRouter>
  );

beforeEach(() => vi.clearAllMocks());
afterEach(cleanup);

describe("el diario sin momentos", () => {
  it("invita a anotar, dice que es privado y lleva a los vinos tomados", async () => {
    getAllMoments.mockResolvedValue([]);
    const { container } = montar();

    expect(await screen.findByText(/todavía no anotaste ninguna noche/i)).toBeTruthy();
    expect(screen.getByText(/sólo lo ves vos/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /ver los que ya tomaste/i })).toBeTruthy();
    expect(container.querySelector(".diary__list")).toBeNull();
  });

  it("si no carga no dice que está vacío: ofrece reintentar", async () => {
    getAllMoments.mockRejectedValueOnce(new Error("red")).mockResolvedValue([momento({})]);
    montar();
    const boton = await screen.findByRole("button", { name: /reintentar/i });
    expect(screen.queryByText(/todavía no anotaste/i)).toBeNull();
    fireEvent.click(boton);
    expect(await screen.findByText("Saint Felicien")).toBeTruthy();
  });
});

describe("el diario con momentos", () => {
  it("dice que es privado y muestra vino, con quién, dónde y la nota", async () => {
    getAllMoments.mockResolvedValue([momento({ companions: "Sofi", place: "Casa", notes: "Con asado." })]);
    montar();
    expect(await screen.findByText("Sofi · Casa")).toBeTruthy();
    expect(screen.getByText("Con asado.")).toBeTruthy();
    expect(screen.getByText(/sólo lo ves vos/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Saint Felicien/ })).not.toBeDisabled();
  });

  it("un vino que ya no está en la bodega se lee igual, sin llevar a ninguna ficha", async () => {
    getAllMoments.mockResolvedValue([momento({ enBodega: false, wine: { name: "Uno Viejo", type: "red" } })]);
    montar();
    expect(await screen.findByText(/ya no está en tu bodega/i)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Uno Viejo/ })).toBeDisabled();
  });
});

/**
 * La lectura de conjunto que va arriba de la lista. Sale de los momentos ya
 * cargados —no cuesta una consulta— y contesta lo que una pila cronológica no
 * puede: cuántas noches van, cuál repetís y con quién.
 */
const momento = (props) => ({
  _id: Math.random().toString(36),
  consumedAt: "2026-07-01",
  wine: { _id: "w1", name: "Saint Felicien", type: "red" },
  enBodega: true,
  companions: "",
  ...props,
});

describe("el resumen del diario", () => {
  it("con menos de tres momentos no saca conclusiones", async () => {
    getAllMoments.mockResolvedValue([momento({}), momento({})]);
    const { container } = montar();

    await waitFor(() => expect(container.querySelector(".diary__list")).toBeTruthy());
    expect(container.querySelector(".diary__resumen")).toBeNull();
  });

  it("cuenta las noches del año, el vino que más repetiste y con quién", async () => {
    getAllMoments.mockResolvedValue([
      momento({ companions: "Sofi" }),
      momento({ companions: "Sofi" }),
      momento({ wine: { _id: "w2", name: "Pispi", type: "red" }, companions: "" }),
    ]);
    montar();

    await waitFor(() =>
      expect(screen.getByText(/3 noches anotadas en 2026/i)).toBeTruthy()
    );
    expect(screen.getByText(/el que más repetiste es Saint Felicien/i)).toBeTruthy();
    expect(screen.getByText(/casi siempre con Sofi/i)).toBeTruthy();
  });

  it("no inventa una costumbre con un solo caso", async () => {
    // Tres vinos distintos y tres compañías distintas: no hay nada que repetir,
    // así que sólo queda la cuenta de noches.
    getAllMoments.mockResolvedValue([
      momento({ wine: { _id: "a", name: "Uno" }, companions: "Ana" }),
      momento({ wine: { _id: "b", name: "Dos" }, companions: "Beto" }),
      momento({ wine: { _id: "c", name: "Tres" }, companions: "Cami" }),
    ]);
    montar();

    await waitFor(() => expect(screen.getByText(/3 noches anotadas/i)).toBeTruthy());
    expect(screen.queryByText(/el que más repetiste/i)).toBeNull();
    expect(screen.queryByText(/casi siempre con/i)).toBeNull();
  });
});
