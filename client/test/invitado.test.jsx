import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import GuestPage from "../src/pages/GuestPage";
import GuestFavoritesImport from "../src/components/GuestFavoritesImport";
import { CLAVE_FAVORITOS, TOPE_FAVORITOS, alternarFavorito, leerFavoritos } from "../src/utils/guestFavoritos";
import { candidatos, vinosPara } from "../src/utils/guestElegir";

const { buscar, vidriera, sesion, guardarEnCuenta } = vi.hoisted(() => ({
  buscar: vi.fn(),
  vidriera: vi.fn(),
  sesion: { user: null },
  guardarEnCuenta: vi.fn(),
}));
vi.mock("../src/services/wineSearchApi", () => ({ searchWinesGuest: buscar, getShowcaseGuest: vidriera }));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => sesion }));
vi.mock("../src/services/wishApi", () => ({ createWish: guardarEnCuenta }));

const CATENA = { name: "Catena", winery: "Catena Zapata", varietal: "Malbec", region: "Mendoza", type: "red" };
const montar = () => render(<MemoryRouter><GuestPage /></MemoryRouter>);

beforeEach(() => {
  localStorage.clear();
  sesion.user = null;
  guardarEnCuenta.mockReset();
  buscar.mockReset();
  vidriera.mockReset();
  vidriera.mockResolvedValue([{ id: "asado", titulo: "Para el asado", vinos: [CATENA] }]);
});

describe("consulta como invitado", () => {
  it("muestra vinos sin escribir nada, con crear cuenta a mano", async () => {
    montar();
    expect(await screen.findByRole("heading", { name: "Para el asado" })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Catena Zapata/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
    expect(screen.getByText(/mayores de 18/i)).toBeTruthy();
  });

  it("tocar un vino abre una hoja con sus datos y la uva, y se puede guardar sin cuenta", async () => {
    montar();
    fireEvent.click(await screen.findByRole("button", { name: /Catena Zapata/ }));
    const hoja = screen.getByRole("dialog");
    expect(within(hoja).getByText("Mendoza")).toBeTruthy();
    expect(within(hoja).getByText(/uva insignia de Argentina/)).toBeTruthy();
    fireEvent.click(within(hoja).getByRole("button", { name: "Favorito" }));
    expect(leerFavoritos()).toEqual([CATENA]);
    expect(within(hoja).getByRole("link", { name: /creá tu cuenta/i })).toHaveAttribute("href", "/register");
  });

  it("busca, muestra los resultados y se puede borrar la búsqueda", async () => {
    buscar.mockResolvedValue([CATENA]);
    montar();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "catena" } });

    expect(await screen.findByText("Catena Zapata · Malbec")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Para el asado" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Borrar la búsqueda" }));
    expect(screen.getByRole("searchbox")).toHaveValue("");
    expect(screen.getByRole("searchbox")).toHaveFocus();
    expect(screen.getByRole("heading", { name: "Para el asado" })).toBeTruthy();
  });

  it("si la búsqueda falla lo dice", async () => {
    buscar.mockRejectedValue(new Error("red"));
    montar();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "malbec" } });
    expect(await screen.findByText(/no pudimos buscar/i)).toBeTruthy();
  });

  it("si los vinos no llegan deja reintentar", async () => {
    vidriera.mockRejectedValueOnce(new Error("red"));
    montar();
    fireEvent.click(await screen.findByRole("button", { name: "Probar de nuevo" }));
    expect(await screen.findByRole("heading", { name: "Para el asado" })).toBeTruthy();
  });
});

describe("invitado: hacer cosas sin cuenta", () => {
  it("elegir un plato muestra vinos y el corazón los deja en Favoritos", async () => {
    montar();
    await screen.findByRole("heading", { name: "Para el asado" });
    fireEvent.click(screen.getByRole("button", { name: "Maridar" }));
    fireEvent.click(screen.getByRole("button", { name: "Asado" }));
    fireEvent.click(screen.getByRole("button", { name: "Marcar Catena como favorito" }));
    fireEvent.click(screen.getByRole("button", { name: "Favoritos" }));
    expect(screen.getByText("Catena Zapata · Malbec")).toBeTruthy();
    expect(screen.getByRole("link", { name: /llevalos/i })).toHaveAttribute("href", "/register");
  });

  it("Descubrí tu vino termina en una recomendación", async () => {
    montar();
    await screen.findByRole("heading", { name: "Para el asado" });
    fireEvent.click(screen.getByRole("button", { name: /Descubrí tu vino/ }));
    fireEvent.click(screen.getByRole("button", { name: "Tinto" }));
    fireEvent.click(screen.getByRole("button", { name: "Con cuerpo" }));
    fireEvent.click(screen.getByRole("button", { name: "Me da igual" }));
    expect(within(screen.getByRole("dialog")).getByRole("heading", { name: "Catena" })).toBeTruthy();
  });

  it("las reglas no devuelven otro tipo ni dejan la lista vacía por un filtro de más", () => {
    expect(vinosPara("pescado", [CATENA])).toEqual([]);
    expect(candidatos([CATENA], { tipo: "red", estilo: "suave", zona: "extremos" })).toEqual([CATENA]);
  });

  it("los favoritos tienen tope y aguantan basura guardada", () => {
    let lista = [];
    for (let i = 0; i < TOPE_FAVORITOS + 5; i += 1) lista = alternarFavorito(lista, { ...CATENA, name: `Vino ${i}` });
    expect(lista).toHaveLength(TOPE_FAVORITOS);
    localStorage.setItem(CLAVE_FAVORITOS, "{no es json");
    expect(leerFavoritos()).toEqual([]);
  });
});

describe("pasar los favoritos a la cuenta", () => {
  const CUENTA = { id: "u", emailVerified: true, hasBirthDate: true, onboarded: true };
  const OTRO = { ...CATENA, name: "Otro" };

  it("borra del navegador sólo los que se guardaron", async () => {
    localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify([CATENA, OTRO]));
    guardarEnCuenta.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error("red"));
    sesion.user = CUENTA;
    render(<GuestFavoritesImport />);
    fireEvent.click(screen.getByRole("button", { name: "Sumarlos a mi cuenta" }));
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(leerFavoritos()).toEqual([OTRO]);
    expect(guardarEnCuenta).toHaveBeenCalledWith(expect.objectContaining({ name: "Catena", favorite: true }));
  });

  it("se pregunta una sola vez", () => {
    localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify([CATENA]));
    sesion.user = CUENTA;
    const { unmount } = render(<GuestFavoritesImport />);
    fireEvent.click(screen.getByRole("button", { name: "Ahora no" }));
    unmount();
    render(<GuestFavoritesImport />);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(leerFavoritos()).toEqual([CATENA]);
  });

  it("con la cuenta sin completar no pregunta", () => {
    localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify([CATENA]));
    sesion.user = { ...CUENTA, onboarded: false };
    render(<GuestFavoritesImport />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
