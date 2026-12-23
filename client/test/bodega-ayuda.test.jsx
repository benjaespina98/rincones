import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/** El aviso de primera vez en Mi Bodega: explica los dos controles de la fila, se cierra y no vuelve. */
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("../src/services/wineApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWines: async () => [{ _id: "a", name: "Alfa", quantity: 3, type: "red" }],
}));
vi.mock("../src/services/wishApi", async (importOriginal) => ({ ...(await importOriginal()), getWishes: async () => [] }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: BodyPage } = await import("../src/pages/BodyPage");

const montar = async () => {
  render(
    <MemoryRouter>
      <BodyPage />
    </MemoryRouter>
  );
  await screen.findByRole("group", { name: /Botellas de Alfa/ }, { timeout: 5000 });
};

afterEach(cleanup);

describe("aviso de primera vez en Mi Bodega", () => {
  it("se muestra, se cierra con «Entendido» y queda recordado", async () => {
    localStorage.clear();
    await montar();
    expect(screen.getByRole("note")).toHaveTextContent("Sumar o corregir el número");
    fireEvent.click(screen.getByRole("button", { name: "Entendido" }));
    expect(screen.queryByRole("note")).toBeNull();
    // El foco no se cae al body: queda en la pestaña elegida.
    expect(screen.getByRole("button", { name: /^En stock/ })).toHaveFocus();
    cleanup();
    await montar();
    expect(screen.queryByRole("note")).toBeNull();
  });
});
