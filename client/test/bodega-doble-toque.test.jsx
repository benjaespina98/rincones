import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Doble toque en el stock de una fila de Mi Bodega.
 *
 * Dos toques seguidos salen antes de que React repinte, así que el `disabled` del botón no
 * alcanza: los dos verían la fila libre y se descontarían dos botellas con un solo gesto. El
 * bloqueo vive en un ref por fila. Acá se dispara el doble toque de verdad (dos clicks síncronos).
 *
 * Los dos caminos de la hoja (tomar y corregir) pasan por el mismo bloqueo y se prueban los dos.
 */
const { api, toast } = vi.hoisted(() => ({
  api: {
    getWines: vi.fn(),
    getWishes: vi.fn(),
    corregirStock: vi.fn(),
    openBottle: vi.fn(),
  },
  toast: { addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
}));

vi.mock("../src/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../src/services/wineApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWines: (...a) => api.getWines(...a),
  corregirStock: (...a) => api.corregirStock(...a),
  openBottle: (...a) => api.openBottle(...a),
}));
vi.mock("../src/services/wishApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWishes: (...a) => api.getWishes(...a),
}));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: BodyPage } = await import("../src/pages/BodyPage");
const { limpiarCacheDeBodega } = await import("../src/hooks/useWineCollection");
const { limpiarCacheDeDeseos } = await import("../src/hooks/useWishlist");

const vino = (_id, name) => ({ _id, name, quantity: 3, tasted: false, favorite: false, type: "red" });
const A = vino("a", "Alfa");
const B = vino("b", "Beta");

beforeEach(() => {
  limpiarCacheDeBodega();
  limpiarCacheDeDeseos();
  localStorage.clear();
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
  api.getWines.mockResolvedValue([A, B]);
  api.getWishes.mockResolvedValue([]);
});
afterEach(cleanup);

const montar = async () => {
  render(
    <MemoryRouter>
      <BodyPage />
    </MemoryRouter>
  );
  await screen.findByRole("button", { name: "3 botellas de Alfa" });
};

const abrirHoja = (nombre) => fireEvent.click(screen.getByRole("button", { name: `3 botellas de ${nombre}` }));

/** Abre la hoja, suma una con «+» y confirma el número. */
const corregirA4 = (nombre) => {
  abrirHoja(nombre);
  fireEvent.click(screen.getByRole("button", { name: "Una botella más" }));
  fireEvent.click(screen.getByRole("button", { name: "Dejar en 4" }));
};

describe("doble toque en el stock de la fila", () => {
  it("dos clicks síncronos en «Tomé una» descuentan una sola botella; otra fila sí puede", async () => {
    api.openBottle.mockReturnValue(new Promise(() => {})); // sigue en vuelo
    await montar();

    abrirHoja("Alfa");
    const tomar = screen.getByRole("button", { name: "Tomé una" });
    fireEvent.click(tomar);
    fireEvent.click(tomar);
    expect(api.openBottle).toHaveBeenCalledTimes(1);

    // Otra fila no está bloqueada.
    fireEvent.keyDown(document, { key: "Escape" });
    abrirHoja("Beta");
    fireEvent.click(screen.getByRole("button", { name: "Tomé una" }));
    expect(api.openBottle).toHaveBeenCalledTimes(2);
    expect(api.openBottle.mock.calls[1][0]).toBe("b");
  });

  it("tocar el número NO cambia el stock: abre la hoja y hace falta confirmar", async () => {
    api.corregirStock.mockReturnValue(new Promise(() => {}));
    await montar();

    abrirHoja("Alfa");
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(api.corregirStock).not.toHaveBeenCalled();
    expect(api.openBottle).not.toHaveBeenCalled();
  });

  it("confirmar la hoja dos veces seguidas ajusta el stock una sola vez; otra fila sí puede", async () => {
    api.corregirStock.mockReturnValue(new Promise(() => {}));
    await montar();

    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella más" }));
    const confirmar = screen.getByRole("button", { name: "Dejar en 4" });
    fireEvent.click(confirmar);
    fireEvent.click(confirmar);
    expect(api.corregirStock).toHaveBeenCalledTimes(1);

    fireEvent.keyDown(document, { key: "Escape" });
    corregirA4("Beta");
    expect(api.corregirStock).toHaveBeenCalledTimes(2);
    expect(api.corregirStock.mock.calls[1][0]).toBe("b");
  });

  it("un 409 muestra el mensaje del server, recarga y libera la fila para reintentar", async () => {
    api.corregirStock.mockRejectedValueOnce({
      response: { status: 409, data: { message: "El stock cambió en otro dispositivo" } },
    });
    await montar();
    expect(api.getWines).toHaveBeenCalledTimes(1);

    corregirA4("Alfa");

    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith("El stock cambió en otro dispositivo"));
    // Recarga: la fila que se veía quedó vieja.
    await waitFor(() => expect(api.getWines).toHaveBeenCalledTimes(2));

    // El ref se liberó: un nuevo toque llega al server.
    api.corregirStock.mockResolvedValueOnce({ wine: { ...A, quantity: 4 }, stock: { antes: 3, despues: 4, aplicado: 1 } });
    // La hoja sigue abierta, con el número elegido.
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dejar en 4" }));
    });
    expect(api.corregirStock).toHaveBeenCalledTimes(2);
  });
});
