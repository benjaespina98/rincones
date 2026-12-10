import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import GuestPage from "../src/pages/GuestPage";

const { buscar, sesion } = vi.hoisted(() => ({ buscar: vi.fn(), sesion: { user: null } }));
vi.mock("../src/services/wineSearchApi", () => ({ searchWinesGuest: buscar }));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => sesion }));

const montar = () => render(<MemoryRouter><GuestPage /></MemoryRouter>);

describe("consulta como invitado", () => {
  it("busca y muestra los vinos, sin ofrecer guardar nada", async () => {
    buscar.mockResolvedValue([{ name: "Catena", winery: "Catena Zapata", varietal: "Malbec", region: "Mendoza", type: "red" }]);
    montar();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "catena" } });

    expect(await screen.findByText("Catena Zapata · Malbec")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /guardar|agregar/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Crear cuenta" })).toHaveAttribute("href", "/register");
  });

  it("si la búsqueda falla lo dice", async () => {
    buscar.mockRejectedValue(new Error("red"));
    montar();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "malbec" } });
    expect(await screen.findByText(/no pudimos buscar/i)).toBeTruthy();
  });
});
