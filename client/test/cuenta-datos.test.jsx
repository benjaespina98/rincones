import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const datos = vi.hoisted(() => ({ stats: null, spending: null }));
vi.mock("../src/hooks/useAuth", () => ({
  useAuth: () => ({ user: { firstName: "Ana", email: "a@example.test" }, isAdmin: false, logout: vi.fn(), refreshUser: vi.fn() }),
}));
vi.mock("../src/context/ToastContext", () => {
  const toast = { showSuccess: () => {}, showError: () => {} };
  return { useToast: () => toast };
});
vi.mock("../src/hooks/useWineStats", () => ({ useWineStats: () => ({ stats: datos.stats, loading: false }) }));
vi.mock("../src/hooks/useSpendingStats", () => ({ useSpendingStats: () => ({ spending: datos.spending }) }));
vi.mock("../src/hooks/useWineCollection", () => ({ useWineCollection: () => ({ wines: [] }) }));
vi.mock("../src/services/authApi", () => ({ getProfile: async () => ({}), updateProfile: vi.fn() }));

import ProfilePage from "../src/pages/ProfilePage";

const abrir = async () => {
  render(<MemoryRouter><ProfilePage /></MemoryRouter>);
  await screen.findByText("Ajustes");
};

describe("Cuenta: botellas y precio-calidad", () => {
  beforeEach(() => {
    datos.stats = { totals: { total: 4, stock: 2, bottles: 7, consumed: 2 } };
    datos.spending = { totalSpent: 30000, winesWithPrice: 3, bestValueWine: { name: "Cafayate", rating: 5 } };
  });

  it("muestra las botellas, no la cantidad de vinos, y el vino que más rinde", async () => {
    await abrir();
    expect(screen.getByText("Botellas en casa").textContent).toBe("Botellas en casa7");
    expect(screen.getByText("Mejor precio-calidad").textContent).toContain("Cafayate");
  });

  it("sin botellas no muestra un cero", async () => {
    datos.stats.totals.bottles = 0;
    await abrir();
    expect(screen.queryByText("Botellas en casa")).toBeNull();
  });

  it("con un solo precio cargado no elige un mejor", async () => {
    datos.spending.winesWithPrice = 1;
    await abrir();
    expect(screen.queryByText("Mejor precio-calidad")).toBeNull();
    expect(screen.queryByText("Gastado")).toBeNull();
  });
});
