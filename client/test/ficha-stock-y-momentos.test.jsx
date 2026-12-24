import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

const { api, avisos } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  avisos: { addToast: vi.fn(() => 1), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
}));
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => avisos }));

const { default: WineDetailPage } = await import("../src/pages/WineDetailPage");

const vino = {
  _id: "w1", name: "Nicasia", winery: "Catena Zapata", type: "red", quantity: 2, tasted: true, consumptionCount: 1,
  description: { generatedAt: "2026-01-01", summary: "Un tinto fácil.", known: true },
};
const momento = { _id: "m1", consumedAt: "2026-10-01T22:00:00.000Z", notes: "Con asado", place: "Casa", photos: [] };

const abrir = () =>
  render(
    <MemoryRouter initialEntries={["/vino/w1"]}>
      <Routes>
        <Route path="/vino/:id" element={<WineDetailPage />} />
      </Routes>
    </MemoryRouter>
  );

beforeEach(() => {
  for (const m of [...Object.values(api), ...Object.values(avisos)]) m.mockClear();
  api.get.mockImplementation(async (url) => {
    if (url === "/wines/w1") return { data: { data: vino } };
    if (url === "/wines/w1/moments") return { data: { data: [momento] } };
    return { data: { data: null } };
  });
  api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 3 } } });
  api.delete.mockResolvedValue({ data: {} });
  api.post.mockResolvedValue({ data: { data: null } });
});
afterEach(cleanup);

const primaria = () => screen.findByRole("button", { name: "Tomé una" });
const abrirCantidad = async () => fireEvent.click(await screen.findByRole("button", { name: "2 botellas: corregir cantidad" }));
const bajarUna = async () => {
  await abrirCantidad();
  fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
  fireEvent.click(screen.getByRole("button", { name: "Dejar en 1" }));
};
const abrirMenu = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Más acciones" }));
  return within(screen.getByRole("dialog"));
};

describe("el stock de la ficha", () => {
  it("con botellas: «Tomé una» y la cantidad, que abre la misma hoja que Mi Bodega", async () => {
    abrir();
    await primaria();
    expect(screen.queryByRole("button", { name: "Volví a comprarlo" })).toBeNull();
    await abrirCantidad();
    const hoja = within(screen.getByRole("dialog"));
    expect(hoja.getByRole("button", { name: "Tomé una" })).toBeInTheDocument();
    expect(hoja.getByText("Corregir cantidad")).toBeInTheDocument();
  });

  it("«Tomé una» pega en el camino del consumo y ofrece Puntuar y Deshacer", async () => {
    abrir();
    fireEvent.click(await primaria());
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    expect(api.patch.mock.calls[0][0]).toBe("/wines/w1/stock");
    expect(api.patch.mock.calls[0][1]).toMatchObject({ delta: -1, markTasted: true });
    const accion = avisos.addToast.mock.calls[0][3];
    expect(accion.label).toBe("Deshacer");
    expect(accion.secondary.label).toBe("Puntuar");
    act(() => accion.secondary.onClick());
    expect(within(screen.getByRole("dialog")).getAllByRole("button", { name: /estrella/ })).toHaveLength(5);
  });

  // El total y nada más: sin `markTasted` no es una toma.
  it("corregir no marca nada como tomado", async () => {
    abrir();
    await bajarUna();
    await waitFor(() => expect(api.patch).toHaveBeenCalledTimes(1));
    const [url, cuerpo] = api.patch.mock.calls[0];
    expect(url).toBe("/wines/w1/stock");
    expect(cuerpo).toEqual({ quantity: 1 });
  });

  it("si otro dispositivo ya lo dejó en ese número (aplicado 0): NO ofrece Deshacer", async () => {
    api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 1 }, stock: { antes: 1, despues: 1, aplicado: 0 } } });
    abrir();
    await bajarUna();
    await waitFor(() => expect(avisos.showSuccess).toHaveBeenCalled());
    expect(avisos.showSuccess.mock.calls[0][0]).toMatch(/Ya tenías 1 botella/);
    expect(avisos.addToast).not.toHaveBeenCalled();
  });

  it("el Deshacer de corregir devuelve lo que el servidor SACÓ, a sus lotes y sin tocar los consumos", async () => {
    const lotes = [{ addedAt: "2019-01-01T00:00:00.000Z", n: 1 }];
    api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 1 }, stock: { antes: 2, despues: 1, aplicado: -1, lotes } } });
    abrir();
    await bajarUna();
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    const [aviso, , , accion] = avisos.addToast.mock.calls[0];
    expect(aviso).toMatch(/no cuenta como tomada/);
    await act(async () => {
      await accion.onClick();
    });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 1, undoQuit: true, desdeStock: 1, lotes });
  });

  it("«Compré más» del menú suma con Deshacer sobre el último lote", async () => {
    abrir();
    fireEvent.click((await abrirMenu()).getByRole("button", { name: "Compré más" }));
    fireEvent.click(screen.getByRole("button", { name: "Agregar" }));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    const accion = avisos.addToast.mock.calls[0][3];
    expect(accion.label).toBe("Deshacer");
    await act(async () => {
      await accion.onClick();
    });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -1, undoRestock: true, desdeStock: 3 });
  });
});

describe("las acciones de la barra", () => {
  it("el menú ⋯ tiene editar, comprar más, sacar de Tomados y eliminar", async () => {
    abrir();
    const menu = await abrirMenu();
    for (const n of ["Editar", "Compré más", "Sacar de Tomados", "Eliminar"]) {
      expect(menu.getByRole("button", { name: n })).toBeInTheDocument();
    }
  });

  it("el corazón marca y dice su estado", async () => {
    api.put.mockResolvedValue({ data: { data: { ...vino, favorite: true } } });
    abrir();
    const corazon = await screen.findByRole("button", { name: "Marcar como favorito" });
    expect(corazon).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(corazon);
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/wines/w1", { favorite: true }));
    expect(await screen.findByRole("button", { name: "Quitar de favoritos" })).toHaveAttribute("aria-pressed", "true");
  });

  it("sacar de Tomados con tomas registradas pide confirmar, y se deshace", async () => {
    api.put.mockResolvedValue({ data: { data: { ...vino, tasted: false } } });
    abrir();
    fireEvent.click((await abrirMenu()).getByRole("button", { name: "Sacar de Tomados" }));
    expect(api.put).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Sacarlo" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/wines/w1", { tasted: false }));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    await act(async () => {
      await avisos.addToast.mock.calls[0][3].onClick();
    });
    expect(api.put).toHaveBeenLastCalledWith("/wines/w1", { tasted: true });
  });

  it("marcar como tomado es de un toque y no toca el stock", async () => {
    const sinTomar = { ...vino, tasted: false, consumptionCount: 0 };
    api.get.mockImplementation(async (url) => ({ data: { data: url === "/wines/w1" ? sinTomar : null } }));
    api.put.mockResolvedValue({ data: { data: { ...sinTomar, tasted: true } } });
    abrir();
    fireEvent.click((await abrirMenu()).getByRole("button", { name: "Marcar como tomado" }));
    await waitFor(() => expect(api.put).toHaveBeenCalledWith("/wines/w1", { tasted: true }));
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("eliminar pide confirmación", async () => {
    abrir();
    fireEvent.click((await abrirMenu()).getByRole("button", { name: "Eliminar" }));
    expect(api.delete).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Eliminar/ }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/wines/w1"));
  });
});

describe("lo que la ficha cuenta y lo que guarda", () => {
  it("dice cuándo lo tomaste desde la primera toma", async () => {
    api.get.mockImplementation(async (url) => ({
      data: { data: url === "/wines/w1" ? { ...vino, lastConsumedAt: new Date().toISOString() } : null },
    }));
    abrir();
    await primaria();
    expect(document.querySelector(".opinion__cuando")).toHaveTextContent(/^hoy$/);
  });

  it("guardar otro campo no reenvía una fecha de compra vieja que el servidor rechazaría", async () => {
    api.get.mockImplementation(async (url) => {
      if (url === "/wines/w1") return { data: { data: { ...vino, purchase: { purchasedAt: "0202-05-01T00:00:00.000Z" } } } };
      if (url === "/wines/w1/moments") return { data: { data: [] } };
      return { data: { data: null } };
    });
    api.put.mockResolvedValue({ data: { data: vino } });
    abrir();
    fireEvent.click((await abrirMenu()).getByRole("button", { name: "Editar" }));
    fireEvent.click(screen.getByRole("button", { name: /^Guardar/ }));
    await waitFor(() => expect(api.put).toHaveBeenCalled());
    expect(api.put.mock.calls[0][1].purchasedAt).toBeUndefined();
  });
});

describe("los momentos se pueden corregir y borrar", () => {
  const opciones = async () => {
    fireEvent.click(await screen.findByRole("button", { name: /Opciones del momento/ }));
    return screen.getByRole("dialog");
  };

  it("editar trae lo escrito y manda PATCH a ese momento", async () => {
    abrir();
    await opciones();
    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    const notas = screen.getByRole("textbox", { name: "Notas del momento" });
    expect(notas).toHaveValue("Con asado");
    fireEvent.change(notas, { target: { value: "Con empanadas" } });
    fireEvent.click(screen.getByRole("button", { name: "Guardar cambios" }));
    await waitFor(() =>
      expect(api.patch).toHaveBeenCalledWith("/wines/moments/m1", expect.objectContaining({ notes: "Con empanadas", place: "Casa" }))
    );
    expect(api.post.mock.calls.some(([url]) => url === "/wines/w1/moments")).toBe(false);
  });

  it("borrar pide confirmación antes de mandar DELETE", async () => {
    abrir();
    await opciones();
    fireEvent.click(screen.getByRole("button", { name: "Borrar" }));
    expect(api.delete).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toHaveTextContent("¿Borrar este momento?");
    fireEvent.click(screen.getByRole("button", { name: "Borrar" }));
    await waitFor(() => expect(api.delete).toHaveBeenCalledWith("/wines/moments/m1"));
    await waitFor(() => expect(screen.queryByText("Con asado")).toBeNull());
  });
});
