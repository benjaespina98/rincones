import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Si el vino que escaneás ya está en tu bodega, el servidor le suma las botellas (`merged`) en vez
 * de crear otro. Ese vino tiene historial: "Deshacer" borrándolo se llevaría puntaje, notas y
 * momentos. En ese caso el aviso cuenta lo que pasó y su «Deshacer» NO borra el vino: devuelve sólo lo que
 * esa alta movió (las botellas que sumó, o la toma que contó).
 */
const { createWine, deleteWine, updateWine, adjustWineStock, toast } = vi.hoisted(() => ({
  adjustWineStock: vi.fn(async () => ({})),
  createWine: vi.fn(),
  deleteWine: vi.fn(),
  updateWine: vi.fn(async () => ({})),
  toast: { addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
}));

vi.mock("../src/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../src/services/wineApi", () => ({ createWine, deleteWine, updateWine, adjustWineStock }));
vi.mock("../src/services/wishApi", () => ({ createWish: vi.fn(), deleteWish: vi.fn() }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));
vi.mock("../src/components/LabelScanner", () => ({ default: () => null }));

const { default: ScanWinePage } = await import("../src/pages/ScanWinePage");

beforeEach(() => {
  createWine.mockReset();
  updateWine.mockClear();
  deleteWine.mockReset();
  toast.addToast.mockReset();
});
afterEach(cleanup);

const guardar = async (antes) => {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/agregar", state: { wish: { name: "Norton Reserva", winery: "Norton", type: "red" } } }]}>
      <ScanWinePage />
    </MemoryRouter>
  );
  const boton = await waitFor(() => {
    const b = document.querySelector(".scan-review__save");
    expect(b).not.toBeNull();
    return b;
  });
  antes?.();
  boton.click();
  await waitFor(() => expect(createWine).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
  return toast.addToast.mock.calls[0];
};

describe("guardar un vino que ya tenías", () => {
  it("avisa cuántas botellas se sumaron y ofrece Deshacer, que saca esas botellas y NO borra el vino", async () => {
    createWine.mockResolvedValue({ wine: { _id: "w1", name: "Norton Reserva" }, merged: true, added: 2 });
    const [mensaje, , , accion] = await guardar();
    expect(mensaje).toMatch(/Ya tenías "Norton Reserva": sumamos 2 botellas/);
    expect(accion.label).toBe("Deshacer");
    await accion.onClick();
    expect(adjustWineStock).toHaveBeenCalledWith("w1", -2, { undoRestock: true });
    expect(deleteWine).not.toHaveBeenCalled();
  });

  it("un vino nuevo sí ofrece Deshacer", async () => {
    createWine.mockResolvedValue({ wine: { _id: "w2", name: "Norton Reserva" }, merged: false, added: 0 });
    const [mensaje, , , accion] = await guardar();
    expect(mensaje).toMatch(/agregado a tu bodega/);
    expect(accion.label).toBe("Deshacer");
  });

  const tomadoConCinco = () => {
    fireEvent.click(screen.getByRole("button", { name: "Ya lo tomé" }));
    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));
  };

  it("«Ya lo tomé» con puntaje: en uno que ya tenías se guarda aparte, y Deshacer devuelve el de antes", async () => {
    createWine.mockResolvedValue({ wine: { _id: "w1", name: "Norton Reserva", rating: 3 }, merged: true, added: 0, previo: { tasted: true } });
    const [, , , accion] = await guardar(tomadoConCinco);
    expect(createWine.mock.calls[0][0]).toMatchObject({ rating: 5, quantity: 0, tasted: true });
    expect(updateWine).toHaveBeenCalledWith("w1", { rating: 5 });
    await accion.onClick();
    expect(updateWine).toHaveBeenLastCalledWith("w1", { rating: 3 });
    expect(deleteWine).not.toHaveBeenCalled();
  });

  it("en uno nuevo el puntaje viaja con el alta, sin un segundo pedido; sin puntaje no se manda", async () => {
    createWine.mockResolvedValue({ wine: { _id: "w2", name: "Norton Reserva" }, merged: false, added: 0 });
    await guardar(tomadoConCinco);
    expect(createWine.mock.calls[0][0].rating).toBe(5);
    expect(updateWine).not.toHaveBeenCalled();
    cleanup();
    createWine.mockClear();
    toast.addToast.mockClear();
    await guardar();
    expect(createWine.mock.calls[0][0]).not.toHaveProperty("rating");
  });
});
