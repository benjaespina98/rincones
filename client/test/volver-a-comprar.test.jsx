import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/**
 * «Volví a comprarlo»: la misma cosecha se suma a este vino; otra cosecha es otro vino. Y el 409 del servidor se
 * muestra sin perder lo escrito.
 */
const { api, avisos, track } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  avisos: { addToast: vi.fn(() => 1), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
  track: vi.fn(),
}));
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => avisos }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: (...a) => track(...a) }));

const { VENTANA_DESHACER_MS } = await import("../src/utils/stockCommit");
const { default: WineDetailPage } = await import("../src/pages/WineDetailPage");

const vino = {
  _id: "w1", name: "Nicasia", winery: "Catena Zapata", varietal: "Blend", type: "red", vintage: 2021, quantity: 0,
  tasted: true, consumptionCount: 1, lots: [{ quantity: 1, remaining: 0 }],
  description: { generatedAt: "2026-01-01", summary: "Un tinto fácil.", known: true },
};
const altas = () => api.post.mock.calls.filter(([url]) => url === "/wines");

beforeEach(() => {
  for (const m of [...Object.values(api), ...Object.values(avisos), track]) m.mockReset();
  avisos.addToast.mockReturnValue(1);
  api.get.mockImplementation(async (url) => ({ data: { data: url === "/wines/w1" ? vino : null } }));
  api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 2 } } });
  api.post.mockResolvedValue({ data: { data: null } });
  api.delete.mockResolvedValue({ data: {} });
});
afterEach(cleanup);

const abrirHoja = async () => {
  render(
    <MemoryRouter initialEntries={["/vino/w1"]}>
      <Routes>
        <Route path="/vino/:id" element={<WineDetailPage />} />
      </Routes>
    </MemoryRouter>
  );
  fireEvent.click(await screen.findByRole("button", { name: "Volví a comprarlo" }));
};
const escribir = (campo, value) => fireEvent.change(screen.getByRole("textbox", { name: campo }), { target: { value } });
const agregar = () => fireEvent.click(screen.getByRole("button", { name: "Agregar" }));

describe("volver a comprar", () => {
  it("arranca con la cosecha del vino, una botella y el precio vacío", async () => {
    await abrirHoja();
    expect(screen.getByRole("textbox", { name: "Cosecha" })).toHaveValue("2021");
    expect(screen.getByRole("textbox", { name: "Precio" })).toHaveValue("");
    expect(screen.getByRole("button", { name: "Una botella menos" })).toBeDisabled();
  });

  it("misma cosecha: suma al vino y Deshacer saca del lote recién agregado", async () => {
    await abrirHoja();
    fireEvent.click(screen.getByRole("button", { name: "Una botella más" }));
    agregar();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/wines/w1/stock", { delta: 2 }));
    expect(altas()).toHaveLength(0);
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    // Con botellas, la primaria pasa a ser tomar.
    expect(screen.getByRole("button", { name: "Tomé una" })).toBeInTheDocument();

    expect(avisos.addToast.mock.calls[0][0]).toBe("Sumaste 2 botellas");
    await act(async () => {
      await avisos.addToast.mock.calls[0][3].onClick();
    });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -2, undoRestock: true, desdeStock: 2 });
    expect(track).not.toHaveBeenCalled();
  });

  it("misma cosecha con precio: suma a ESTE vino por su id, no por un alta que podría repetirlo", async () => {
    api.patch.mockResolvedValue({
      data: {
        data: { ...vino, quantity: 1, lots: [{ quantity: 1, remaining: 0 }, { quantity: 1, remaining: 1, price: 12500 }] },
        stock: { antes: 0, despues: 1, aplicado: 1, precioAntes: null },
      },
    });
    await abrirHoja();
    escribir("Precio", "12.500");
    agregar();
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/wines/w1/stock", { delta: 1, price: 12500 }));
    expect(altas()).toHaveLength(0);
    expect(await screen.findByRole("button", { name: "Tomé una" })).toBeInTheDocument();
    expect(screen.getByText("$12.500")).toBeInTheDocument();
    await act(async () => {
      await avisos.addToast.mock.calls[0][3].onClick();
    });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", {
      delta: -1, undoRestock: true, desdeStock: 1, precioAntes: null,
    });
  });

  it("otra cosecha: lo avisa antes, crea otro vino sin tocar este, y Deshacer borra sólo el nuevo", async () => {
    api.post.mockImplementation(async (url) => ({
      data: url === "/wines" ? { data: { ...vino, _id: "w2", vintage: 2023, quantity: 1, tasted: false }, merged: false } : { data: null },
    }));
    await abrirHoja();
    escribir("Cosecha", "2023");
    expect(screen.getByRole("status")).toHaveTextContent("Se guarda como otro vino, cosecha 2023.");
    agregar();
    await waitFor(() => expect(altas()).toHaveLength(1));
    const cuerpo = altas()[0][1];
    expect(String(cuerpo.vintage)).toBe("2023");
    // Es una compra: no hereda lo que se tomó ni se opinó del otro año.
    expect(cuerpo.tasted).not.toBe(true);
    expect(cuerpo.rating || 0).toBe(0);
    expect(api.patch).not.toHaveBeenCalled();

    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    const [mensaje, , , accion] = avisos.addToast.mock.calls[0];
    expect(mensaje).toBe("Sumaste una botella · cosecha 2023");
    expect(accion.secondary.label).toBe("Ver");
    // Esta ficha sigue siendo la del 2021, sin botellas.
    expect(await screen.findByRole("button", { name: "Volví a comprarlo" })).toBeInTheDocument();
    await act(async () => {
      await accion.onClick();
    });
    expect(api.delete).toHaveBeenCalledWith("/wines/w2");
  });

  it("otra cosecha que YA tenías: Deshacer saca lo sumado y jamás borra ese vino", async () => {
    api.post.mockImplementation(async (url) => ({
      data: url === "/wines"
        ? { data: { ...vino, _id: "w2", vintage: 2023, quantity: 4 }, merged: true, added: 1, previo: { restockedAt: null, precioAntes: 9000 } }
        : { data: null },
    }));
    await abrirHoja();
    escribir("Cosecha", "2023");
    escribir("Precio", "10000");
    agregar();
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    await act(async () => {
      await avisos.addToast.mock.calls[0][3].onClick();
    });
    expect(api.patch).toHaveBeenCalledTimes(1);
    expect(api.patch).toHaveBeenCalledWith("/wines/w2/stock", {
      delta: -1, undoRestock: true, desdeStock: 4, restockedAntes: null, precioAntes: 9000,
    });
    expect(api.delete).not.toHaveBeenCalled();
  });

  it("dos toques en Agregar suman una sola vez, y la compra cuenta en las métricas al cerrar la ventana", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await abrirHoja();
      agregar();
      agregar();
      await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
      expect(api.patch).toHaveBeenCalledTimes(1);
      expect(track).not.toHaveBeenCalled();
      await act(async () => {
        vi.advanceTimersByTime(VENTANA_DESHACER_MS + 1000);
      });
      expect(track).toHaveBeenCalledWith("stock_added", { cantidad: 1, eraSinStock: true });
    } finally {
      vi.useRealTimers();
    }
  });

  it("sin red la hoja queda abierta con lo elegido y no se ofrece Deshacer", async () => {
    api.patch.mockRejectedValue(new Error("sin red"));
    await abrirHoja();
    escribir("Precio", "9000");
    agregar();
    await waitFor(() => expect(avisos.showError).toHaveBeenCalled());
    expect(screen.getByRole("textbox", { name: "Precio" })).toHaveValue("9000");
    expect(avisos.addToast).not.toHaveBeenCalled();
  });

  it("un 409 muestra el mensaje del servidor y deja la hoja abierta con lo escrito", async () => {
    api.post.mockImplementation(async (url) => {
      if (url !== "/wines") return { data: { data: null } };
      throw { response: { status: 409, data: { message: "Ese vino ya está en tu bodega" } } };
    });
    await abrirHoja();
    escribir("Cosecha", "2023");
    agregar();
    await waitFor(() => expect(avisos.showError).toHaveBeenCalledWith("Ese vino ya está en tu bodega"));
    expect(screen.getByRole("textbox", { name: "Cosecha" })).toHaveValue("2023");
    expect(avisos.addToast).not.toHaveBeenCalled();
  });

  it("no deja guardar una cosecha o un precio que no se entienden", async () => {
    await abrirHoja();
    escribir("Cosecha", "20");
    expect(screen.getByRole("button", { name: "Agregar" })).toBeDisabled();
    expect(screen.getByRole("status")).toHaveTextContent("La cosecha es un año de 4 cifras.");
    escribir("Cosecha", "2021");
    escribir("Precio", "caro");
    expect(screen.getByRole("button", { name: "Agregar" })).toBeDisabled();
  });

  it("uno que tomaste afuera nunca fue tuyo: dice «Lo compré», no «volví»", async () => {
    api.get.mockImplementation(async (url) => ({ data: { data: url === "/wines/w1" ? { ...vino, lots: [] } : null } }));
    render(
      <MemoryRouter initialEntries={["/vino/w1"]}>
        <Routes>
          <Route path="/vino/:id" element={<WineDetailPage />} />
        </Routes>
      </MemoryRouter>
    );
    expect(await screen.findByRole("button", { name: "Lo compré" })).toBeInTheDocument();
  });
});
