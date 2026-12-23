import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { api, deseos } = vi.hoisted(() => ({
  api: { get: vi.fn(async () => ({ data: { data: null } })), post: vi.fn(async () => ({ data: { data: null } })) },
  deseos: { wishes: [], addWish: vi.fn(async () => ({})), removeWish: vi.fn(async () => ({})) },
}));
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/hooks/useWishlist", () => ({ useWishlist: () => deseos }));
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }),
}));
const { default: CatalogWinePage } = await import("../src/pages/CatalogWinePage");

const montar = () =>
  render(
    <MemoryRouter initialEntries={[{ pathname: "/c", state: { wine: { name: "Nicasia", winery: "Catena", type: "red" } } }]}>
      <CatalogWinePage />
    </MemoryRouter>
  );

beforeEach(() => {
  deseos.wishes = [];
  deseos.addWish.mockClear();
  deseos.removeWish.mockClear();
});
afterEach(cleanup);

describe("el favorito en la ficha del catálogo", () => {
  it("tocarlo lo agrega", async () => {
    montar();
    fireEvent.click(screen.getByRole("button", { name: "Favorito" }));
    await waitFor(() => expect(deseos.addWish).toHaveBeenCalledTimes(1));
    expect(deseos.removeWish).not.toHaveBeenCalled();
  });

  it("si ya estaba, se puede quitar", async () => {
    deseos.wishes = [{ _id: "d1", name: "Nicasia", winery: "Catena" }];
    montar();
    const boton = screen.getByRole("button", { name: "En favoritos" });
    expect(boton).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(boton);
    await waitFor(() => expect(deseos.removeWish).toHaveBeenCalledWith("d1"));
    expect(deseos.addWish).not.toHaveBeenCalled();
  });
});
