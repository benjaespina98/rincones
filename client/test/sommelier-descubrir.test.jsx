import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const foto = "https://example.test/botella.jpg";
vi.mock("../src/services/sommelierStream", () => ({
  preguntarEnVivo: async () => ({ answer: "Va un Malbec.", mensajeId: "1", conversationId: "c1" }),
  SinStreaming: class extends Error {},
}));
vi.mock("../src/services/wineSearchApi", () => ({
  searchWines: async () => [
    { id: "1", name: "Ya Es Mio", type: "red", image: foto, owned: { id: "w1", bottles: 0 } },
    { id: "2", name: "Para Probar", type: "red", image: foto },
  ],
  getWineRecipe: vi.fn(),
}));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn() }) }));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("../src/hooks/useWishlist", () => ({ useWishlist: () => ({ addWish: vi.fn() }) }));
vi.mock("../src/hooks/useWineStats", () => ({ useWineStats: () => ({ stats: null, loading: false }) }));
vi.mock("../src/services/wineApi", () => ({ getCellarReady: async () => [], getSuggestedWines: async () => [] }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: SuggestionsPage } = await import("../src/pages/SuggestionsPage");

describe("«Para descubrir» del Sommelier", () => {
  it("no repite nada que ya esté en tu bodega", async () => {
    render(
      <MemoryRouter>
        <SuggestionsPage />
      </MemoryRouter>
    );
    const campo = screen.getByRole("textbox");
    fireEvent.change(campo, { target: { value: "asado" } });
    fireEvent.keyDown(campo, { key: "Enter" });
    expect(await screen.findByText("Para Probar", {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.queryByText("Ya Es Mio")).toBeNull();
  });
});
