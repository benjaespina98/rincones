import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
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

describe("el stock de la ficha", () => {
  it("un botón para abrir y una fila para corregir, sin un «−» que repita al primero", async () => {
    abrir();
    await screen.findByRole("button", { name: "Abrí una botella" });
    expect(screen.getByRole("button", { name: "Quitar una sin tomarla" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Abrir una botella: baja/ })).toBeNull();
  });

  it("quitar sin tomarla no marca nada como tomado", async () => {
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Quitar una sin tomarla" }));
    await waitFor(() => expect(api.patch).toHaveBeenCalledWith("/wines/w1/stock", { delta: -1 }));
  });

  it("quitar sin tomarla cuando otro dispositivo ya lo dejó sin botellas (aplicado 0): NO ofrece Deshacer", async () => {
    api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 0 }, stock: { antes: 0, despues: 0, aplicado: 0 } } });
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Quitar una sin tomarla" }));
    await waitFor(() => expect(avisos.showSuccess).toHaveBeenCalled());
    expect(avisos.showSuccess.mock.calls[0][0]).toMatch(/Ya no quedaban botellas/);
    expect(avisos.addToast).not.toHaveBeenCalled();
  });

  it("el Deshacer de quitar devuelve lo que el servidor SACÓ (aplicado), a los lotes de los que salió, desde el stock que dejó", async () => {
    const lotes = [{ addedAt: "2019-01-01T00:00:00.000Z", n: 1 }];
    api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 1 }, stock: { antes: 2, despues: 1, aplicado: -1, lotes } } });
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Quitar una sin tomarla" }));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    await avisos.addToast.mock.calls[0][3].onClick();
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 1, undoQuit: true, desdeStock: 1, lotes });
  });

  it("quitar sin tomarla ofrece Deshacer, que devuelve la botella SIN tocar los consumos", async () => {
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Quitar una sin tomarla" }));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    const [aviso, , , accion] = avisos.addToast.mock.calls[0];
    expect(aviso).toMatch(/no cuenta como tomada|Sin botellas/);
    expect(accion.label).toBe("Deshacer");
    await accion.onClick();
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 1, undoQuit: true, desdeStock: 3 });
  });

  it("el «+» ofrece Deshacer y deshace sobre el último lote", async () => {
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Sumar una botella al stock" }));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    const accion = avisos.addToast.mock.calls[0][3];
    expect(accion.label).toBe("Deshacer");
    await accion.onClick();
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -1, undoRestock: true, desdeStock: 3 });
  });
});

describe("lo que la ficha cuenta y lo que guarda", () => {
  it("dice «Tomado» desde la primera toma", async () => {
    abrir();
    await screen.findByRole("button", { name: "Abrí una botella" });
    expect(document.querySelector(".wine-detail-tomado")).toHaveTextContent(/^Tomado/);
  });

  it("guardar otro campo no reenvía una fecha de compra vieja que el servidor rechazaría", async () => {
    api.get.mockImplementation(async (url) => {
      if (url === "/wines/w1") return { data: { data: { ...vino, purchase: { purchasedAt: "0202-05-01T00:00:00.000Z" } } } };
      if (url === "/wines/w1/moments") return { data: { data: [] } };
      return { data: { data: null } };
    });
    api.put.mockResolvedValue({ data: { data: vino } });
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: /^Editar/ }));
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
