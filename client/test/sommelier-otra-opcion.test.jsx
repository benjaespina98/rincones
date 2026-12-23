import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const m = vi.hoisted(() => ({ preguntarEnVivo: vi.fn(), traerConversacion: vi.fn() }));

vi.mock("../src/services/sommelierStream", () => ({ preguntarEnVivo: m.preguntarEnVivo, SinStreaming: class extends Error {} }));
vi.mock("../src/services/sommelierApi", () => ({
  preguntarAlSommelier: vi.fn(),
  traerConversacion: m.traerConversacion,
  enviarFeedback: vi.fn(),
  mensajeDeError: () => "error",
}));
vi.mock("../src/components/SommelierChats", () => ({
  default: ({ onAbrir }) => <button onClick={() => onAbrir("c1")}>abrir charla guardada</button>,
}));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn() }) }));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("../src/hooks/useWishlist", () => ({ useWishlist: () => ({ addWish: vi.fn() }) }));
vi.mock("../src/hooks/useWineStats", () => ({ useWineStats: () => ({ stats: null, loading: false }) }));
vi.mock("../src/services/wineApi", () => ({ getCellarReady: async () => [], getSuggestedWines: async () => [] }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: SuggestionsPage } = await import("../src/pages/SuggestionsPage");

const montar = () =>
  render(
    <MemoryRouter>
      <SuggestionsPage />
    </MemoryRouter>
  );

const preguntar = () => {
  const campo = screen.getByRole("textbox");
  fireEvent.change(campo, { target: { value: "cuantas veces tome vino" } });
  fireEvent.keyDown(campo, { key: "Enter" });
};

beforeEach(() => {
  sessionStorage.clear();
  m.preguntarEnVivo.mockReset();
  m.traerConversacion.mockReset();
});
afterEach(cleanup);

describe("«Otra opción» en la pantalla del Sommelier", () => {
  it.each([
    [true, 0],
    [false, 1],
  ])("respuesta nueva con sinAlternativa=%s", async (sinAlternativa, botones) => {
    m.preguntarEnVivo.mockResolvedValue({ answer: "Tomaste tres veces.", sinAlternativa, mensajeId: "1", conversationId: "c1" });
    montar();
    preguntar();
    await screen.findByRole("button", { name: "Me sirvió" });
    expect(screen.queryAllByRole("button", { name: /otra opción/i })).toHaveLength(botones);
  });

  it.each([
    [true, 0],
    [false, 1],
  ])("charla restaurada con sinAlternativa=%s", async (sinAlternativa, botones) => {
    m.traerConversacion.mockResolvedValue({
      messages: [
        { role: "user", text: "cuantas veces tome" },
        { role: "assistant", text: "Tomaste tres veces.", sinAlternativa, _id: "1" },
      ],
    });
    montar();
    fireEvent.click(screen.getByRole("button", { name: "abrir charla guardada" }));
    await screen.findByRole("button", { name: "Me sirvió" });
    expect(screen.queryAllByRole("button", { name: /otra opción/i })).toHaveLength(botones);
  });
});
