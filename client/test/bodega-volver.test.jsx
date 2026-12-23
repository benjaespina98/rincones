import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useNavigate } from "react-router-dom";

/** Volver de una ficha deja Mi Bodega en la misma pestaña y con la misma búsqueda. */
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("../src/services/wineApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWines: async () => [
    { _id: "a", name: "Alfa", quantity: 3, type: "red", tasted: true },
    { _id: "b", name: "Beta", quantity: 0, type: "red", tasted: true },
  ],
}));
vi.mock("../src/services/wishApi", async (importOriginal) => ({ ...(await importOriginal()), getWishes: async () => [] }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: BodyPage } = await import("../src/pages/BodyPage");

function Ficha() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate(-1)}>volver</button>
      <button onClick={() => navigate("/bodega")}>entrar de nuevo</button>
    </>
  );
}

const pestana = (nombre) => screen.getByRole("button", { name: new RegExp(`^${nombre}`) });

afterEach(cleanup);

describe("volver a Mi Bodega", () => {
  it("con «atrás» recuerda pestaña y búsqueda; una visita nueva arranca de cero", async () => {
    localStorage.clear();
    let ir;
    const Espia = () => {
      ir = useNavigate();
      return null;
    };
    render(
      <MemoryRouter initialEntries={["/bodega"]}>
        <Espia />
        <Routes>
          <Route path="/bodega" element={<BodyPage />} />
          <Route path="/ficha" element={<Ficha />} />
        </Routes>
      </MemoryRouter>
    );
    await screen.findByText("Alfa", {}, { timeout: 5000 });
    fireEvent.click(pestana("Tomados"));
    fireEvent.click(screen.getByRole("button", { name: "Buscar en tu bodega" }));
    fireEvent.change(screen.getByRole("textbox", { name: /^Buscar por nombre/ }), { target: { value: "beta" } });

    act(() => ir("/ficha"));
    fireEvent.click(screen.getByText("volver"));
    expect(pestana("Tomados")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("textbox", { name: /^Buscar por nombre/ })).toHaveValue("beta");

    act(() => ir("/ficha"));
    fireEvent.click(screen.getByText("entrar de nuevo"));
    expect(pestana("En stock")).toHaveAttribute("aria-pressed", "true");
    // Sin búsqueda en curso el campo está cerrado.
    fireEvent.click(await screen.findByRole("button", { name: "Buscar en tu bodega" }));
    expect(screen.getByRole("textbox", { name: /^Buscar por nombre/ })).toHaveValue("");
  });
});
