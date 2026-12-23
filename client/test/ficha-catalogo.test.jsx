import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
api.get.mockResolvedValue({ data: { data: null } });
api.post.mockResolvedValue({ data: { data: null } });
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }),
}));

const { default: CatalogWinePage } = await import("../src/pages/CatalogWinePage");

afterEach(cleanup);

describe("la ficha del catálogo", () => {
  it("tiene un primario «Agregar a mi bodega», el corazón arriba y ningún segundo corazón", () => {
    const { container } = render(
      <MemoryRouter initialEntries={[{ pathname: "/c", state: { wine: { name: "Nicasia", type: "red" } } }]}>
        <Routes>
          <Route path="/c" element={<CatalogWinePage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Agregar a mi bodega" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Favorito" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /favorito|probar/i })).toHaveLength(1);
    // Sin foto, la portada es la baja y no se ofrece ampliar nada.
    expect(container.querySelector(".ficha-foto")).toHaveClass("ficha-foto--sin");
    expect(screen.queryByRole("button", { name: /ampliar/i })).toBeNull();
  });
});
