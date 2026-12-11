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
  it("tiene un primario «Agregar», un secundario «Guardar» y ningún segundo corazón", () => {
    const { container } = render(
      <MemoryRouter initialEntries={[{ pathname: "/c", state: { wine: { name: "Nicasia", type: "red" } } }]}>
        <Routes>
          <Route path="/c" element={<CatalogWinePage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(screen.getByRole("button", { name: "Agregar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /favorito|probar/i })).toBeNull();
    // Sin foto, la portada es la compacta.
    expect(container.querySelector(".wine-detail-hero")).toHaveClass("is-compact");
  });
});
