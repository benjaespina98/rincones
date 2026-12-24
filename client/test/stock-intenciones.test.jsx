import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, within, act, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Las intenciones del stock y qué cuenta como métrica:
 *   Tomé una           → consumo (openBottle: marca probado, suma a «Tomado N veces» y «este mes»).
 *   Corregir cantidad  → ajuste de inventario: NO es consumo (sin markTasted) ni cuenta para la analítica
 *                        si se deshace dentro de la ventana.
 * Las dos viven en la misma hoja, y «Deshacer» siempre revierte también lo que las métricas contaron.
 * «Volví a comprarlo» se prueba en volver-a-comprar.test.jsx.
 */
const { api, toast, track } = vi.hoisted(() => ({
  api: {
    getWines: vi.fn(),
    getWishes: vi.fn(),
    adjustWineStock: vi.fn(),
    openBottle: vi.fn(),
    undoOpenBottle: vi.fn(),
    corregirStock: vi.fn(),
    deshacerCorreccion: vi.fn(),
  },
  toast: { addToast: vi.fn(() => "t1"), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
  track: vi.fn(),
}));

vi.mock("../src/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../src/services/wineApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWines: (...a) => api.getWines(...a),
  adjustWineStock: (...a) => api.adjustWineStock(...a),
  openBottle: (...a) => api.openBottle(...a),
  undoOpenBottle: (...a) => api.undoOpenBottle(...a),
  corregirStock: (...a) => api.corregirStock(...a),
  deshacerCorreccion: (...a) => api.deshacerCorreccion(...a),
}));
vi.mock("../src/services/wishApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWishes: (...a) => api.getWishes(...a),
}));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: (...a) => track(...a) }));

const { default: BodyPage } = await import("../src/pages/BodyPage");
const { default: StockSheet } = await import("../src/components/StockSheet");
const { limpiarCacheDeBodega } = await import("../src/hooks/useWineCollection");
const { limpiarCacheDeDeseos } = await import("../src/hooks/useWishlist");
const { diferirMetrica, deltaDeCorreccion, VENTANA_DESHACER_MS } = await import("../src/utils/stockCommit");
const { mensajeCorregir, mensajeTomar } = await import("../src/utils/tomados");

const vino = (_id, name, extra = {}) => ({ _id, name, quantity: 3, tasted: false, favorite: false, type: "red", ...extra });
const A = vino("a", "Alfa", { consumptionCount: 2, lastConsumedAt: "2026-11-01T20:00:00.000Z", tasted: true });
const B = vino("b", "Beta", { quantity: 1 });

beforeEach(() => {
  // Timers falsos en todos: la ventana de «Deshacer» (9 s) deja un timer vivo en cada acción, y uno real de
  // un test saltaría en el siguiente.
  vi.useFakeTimers({ shouldAdvanceTime: true });
  limpiarCacheDeBodega();
  limpiarCacheDeDeseos();
  localStorage.clear();
  Object.values(api).forEach((f) => f.mockReset());
  Object.values(toast).forEach((f) => f.mockReset());
  toast.addToast.mockReturnValue("t1");
  track.mockReset();
  api.getWines.mockResolvedValue([A, B]);
  api.getWishes.mockResolvedValue([]);
});
afterEach(() => {
  vi.clearAllTimers();
  cleanup();
  vi.useRealTimers();
});

const montar = async () => {
  render(
    <MemoryRouter>
      <BodyPage />
    </MemoryRouter>
  );
  await screen.findByRole("button", { name: /botellas? de Alfa$/ });
};
const abrirHoja = (nombre) => fireEvent.click(screen.getByRole("button", { name: new RegExp(`botellas? de ${nombre}$`) }));
/** «Tomé una» desde la hoja: abrirla y un toque. */
const tomarUna = (nombre) => {
  abrirHoja(nombre);
  fireEvent.click(screen.getByRole("button", { name: "Tomé una" }));
};

describe("Corregir cantidad (ajuste, no consumo)", () => {
  it("corregir hacia abajo manda el TOTAL: sin markTasted, así que no suma consumo ni marca probado", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    await montar();
    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 2" }));

    await waitFor(() => expect(api.corregirStock).toHaveBeenCalledTimes(1));
    expect(api.corregirStock).toHaveBeenCalledWith("a", 2);
    // Y nunca por el camino del consumo.
    expect(api.openBottle).not.toHaveBeenCalled();
  });

  it("el aviso trae Deshacer, dice que no cuenta como tomada y deshacer devuelve la botella sin tocar consumos", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    await montar();
    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 2" }));

    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    const [mensaje, , , accion] = toast.addToast.mock.calls[0];
    expect(mensaje).toMatch(/no cuenta como tomada/);
    expect(accion.label).toBe("Deshacer");

    api.deshacerCorreccion.mockResolvedValue({ ...A, quantity: 3 });
    await act(async () => {
      await accion.onClick();
    });
    // Lo que el servidor APLICÓ (-1) y el stock que dejó (2): el wrapper de la API lo traduce a «devolver sin consumo».
    expect(api.deshacerCorreccion).toHaveBeenLastCalledWith("a", -1, { desdeStock: 2 });
    expect(api.openBottle).not.toHaveBeenCalled();
    expect(api.undoOpenBottle).not.toHaveBeenCalled();
  });

  it("corregir hacia arriba se deshace sacando del último lote (no es una toma)", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 4 }, stock: { antes: 3, despues: 4, aplicado: 1 } });
    api.deshacerCorreccion.mockResolvedValue({ ...A });
    await montar();
    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella más" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 4" }));
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick();
    });
    expect(api.corregirStock).toHaveBeenCalledWith("a", 4);
    expect(api.deshacerCorreccion).toHaveBeenLastCalledWith("a", 1, { desdeStock: 4 });
  });

  it("con otro dispositivo de por medio, el Deshacer usa lo que el servidor APLICÓ, no el delta local", async () => {
    // Localmente 3 → «Dejar en 2» sería −1, pero el stock real era 1: el servidor llevó a 2 (+1).
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 1, despues: 2, aplicado: 1 } });
    api.deshacerCorreccion.mockResolvedValue({ ...A });
    await montar();
    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 2" }));
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    expect(api.corregirStock).toHaveBeenCalledWith("a", 2);
    expect(toast.addToast.mock.calls[0][0]).toMatch(/Tenés 2 botellas/);
    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick();
    });
    expect(api.deshacerCorreccion).toHaveBeenLastCalledWith("a", 1, { desdeStock: 2 });
  });

  it("la analítica de una corrección espera a que cierre la ventana y no se manda si se deshace", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    api.deshacerCorreccion.mockResolvedValue({ ...A });
    await montar();
    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 2" }));
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());

    expect(track).not.toHaveBeenCalled();
    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick(); // Deshacer
    });
    await act(async () => {
      vi.advanceTimersByTime(VENTANA_DESHACER_MS + 1000);
    });
    expect(track).not.toHaveBeenCalled();
  });
});

describe("Tomé una (consumo)", () => {
  it("si falla, lo dice, no ofrece Deshacer y la hoja queda abierta", async () => {
    api.openBottle.mockRejectedValue(new Error("sin red"));
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(toast.showError).toHaveBeenCalled());
    expect(toast.addToast).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tomé una" })).toBeEnabled();
  });

  it("si Deshacer ya no se puede, muestra el motivo, recarga y no dice que devolvió la botella", async () => {
    api.openBottle.mockResolvedValue({ ...A, quantity: 2, consumptionCount: 3 });
    api.undoOpenBottle.mockRejectedValue({ response: { status: 409, data: { error: "Ya no se puede deshacer" } } });
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    const cargas = api.getWines.mock.calls.length;
    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick();
    });
    expect(toast.showError).toHaveBeenCalledWith("Ya no se puede deshacer");
    expect(toast.showSuccess).not.toHaveBeenCalled();
    await waitFor(() => expect(api.getWines.mock.calls.length).toBeGreaterThan(cargas));
  });

  it("con más de una botella toma de una y el Deshacer lleva la fecha de la última toma de antes", async () => {
    api.openBottle.mockResolvedValue({ ...A, quantity: 2, consumptionCount: 3, lastConsumedAt: "2026-11-20T20:00:00.000Z" });
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(api.openBottle).toHaveBeenCalledWith("a", 1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const accion = toast.addToast.mock.calls[0][3];
    expect(accion.label).toBe("Deshacer");
    expect(accion.secondary.label).toBe("Puntuar");

    api.undoOpenBottle.mockResolvedValue({ ...A });
    await act(async () => {
      await accion.onClick();
    });
    expect(api.undoOpenBottle).toHaveBeenCalledWith("a", true, 1, 2, "2026-11-01T20:00:00.000Z", "2026-11-20T20:00:00.000Z", { desdeStock: 2, desdeConsumos: 3 });
  });

  it("la ÚLTIMA botella no pide un segundo diálogo: se toma, la hoja se cierra y el aviso ofrece Deshacer", async () => {
    const vacia = { ...B, quantity: 0, tasted: true, consumptionCount: 1, lastConsumedAt: "2026-11-20T20:00:00.000Z" };
    api.openBottle.mockResolvedValue(vacia);
    api.undoOpenBottle.mockResolvedValue(B);
    await montar();
    tomarUna("Beta");
    await waitFor(() => expect(api.openBottle).toHaveBeenCalledWith("b", 1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    const [mensaje, , , accion] = toast.addToast.mock.calls[0];
    // Dice a dónde pasa: salir de «En stock» sin decirlo parece un borrado.
    expect(mensaje).toBe("Tomaste la última. Está en Tomados.");
    await act(async () => {
      await accion.onClick();
    });
    expect(api.undoOpenBottle).toHaveBeenCalledWith("b", false, 1, 0, null, "2026-11-20T20:00:00.000Z", { desdeStock: 0, desdeConsumos: 1 });
  });

  it("«Puntuar» del aviso abre las estrellas de ese vino", async () => {
    api.openBottle.mockResolvedValue({ ...A, quantity: 2, consumptionCount: 3 });
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    act(() => toast.addToast.mock.calls[0][3].secondary.onClick());
    const hoja = screen.getByRole("dialog");
    expect(hoja).toHaveTextContent("Alfa");
    expect(within(hoja).getAllByRole("button", { name: /estrella/ })).toHaveLength(5);
  });

  it("la analítica de la toma espera a la ventana y se cancela si se deshace", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.openBottle.mockResolvedValue({ ...A, quantity: 2 });
    api.undoOpenBottle.mockResolvedValue({ ...A });
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    expect(track).not.toHaveBeenCalled();

    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick(); // Deshacer
    });
    await act(async () => {
      vi.advanceTimersByTime(VENTANA_DESHACER_MS + 1000);
    });
    expect(track).not.toHaveBeenCalled();
  });

  it("si NO se deshace, la analítica se manda cuando cierra la ventana", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.openBottle.mockResolvedValue({ ...A, quantity: 2 });
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    expect(track).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(VENTANA_DESHACER_MS + 1000);
    });
    expect(track).toHaveBeenCalledWith("bottle_opened", { emptied: false, cantidad: 1 });
  });
});

describe("StockSheet: una hoja, dos cosas", () => {
  const con = { _id: "1", name: "Trumpeter", quantity: 3, tasted: true };
  const montarHoja = (wine = con, extra = {}) => {
    const h = { onTomar: vi.fn(), onCorregir: vi.fn(), onClose: vi.fn() };
    render(<StockSheet wine={wine} {...h} {...extra} />);
    return h;
  };
  const menos = () => screen.getByRole("button", { name: "Una botella menos" });

  it("«Tomé una» es la primaria y no corrige", () => {
    const h = montarHoja();
    fireEvent.click(screen.getByRole("button", { name: "Tomé una" }));
    expect(h.onTomar).toHaveBeenCalledTimes(1);
    expect(h.onCorregir).not.toHaveBeenCalled();
  });

  it("mover − no guarda nada: el botón dice en cuánto queda y recién ahí se confirma, sin contar como tomada", () => {
    const h = montarHoja();
    fireEvent.click(menos());
    fireEvent.click(menos());
    expect(h.onCorregir).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Tomé una" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 1" }));
    expect(h.onCorregir).toHaveBeenCalledWith(1);
    expect(h.onTomar).not.toHaveBeenCalled();
  });

  it("corregir puede llegar a 0, con el botón diciéndolo, y no baja de ahí", () => {
    const h = montarHoja({ ...con, quantity: 1 });
    fireEvent.click(menos());
    expect(menos()).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 0" }));
    expect(h.onCorregir).toHaveBeenCalledWith(0);
  });

  it("volver al número de partida vuelve a ofrecer «Tomé una»", () => {
    montarHoja();
    fireEvent.click(menos());
    fireEvent.click(screen.getByRole("button", { name: "Una botella más" }));
    expect(screen.getByRole("button", { name: "Tomé una" })).toBeEnabled();
  });

  it("con un pedido en vuelo los controles se apagan", () => {
    montarHoja(con, { guardando: true });
    expect(screen.getByRole("button", { name: "Tomé una" })).toBeDisabled();
    expect(menos()).toBeDisabled();
  });
});

describe("stockCommit y mensajes", () => {
  it("diferirMetrica dispara al cerrar la ventana y no si se cancela", () => {
    vi.useFakeTimers();
    const a = vi.fn();
    const b = vi.fn();
    diferirMetrica(a);
    const cancelar = diferirMetrica(b);
    cancelar();
    vi.advanceTimersByTime(VENTANA_DESHACER_MS + 1);
    expect(a).toHaveBeenCalledTimes(1);
    expect(b).not.toHaveBeenCalled();
  });

  it("deltaDeCorreccion acota a 0..999 y da el movimiento necesario", () => {
    expect(deltaDeCorreccion(3, 1)).toBe(-2);
    expect(deltaDeCorreccion(3, 5)).toBe(2);
    expect(deltaDeCorreccion(3, 3)).toBe(0);
    expect(deltaDeCorreccion(3, -4)).toBe(-3);
    expect(deltaDeCorreccion(3, 5000)).toBe(996);
    expect(deltaDeCorreccion(undefined, 2)).toBe(2);
  });

  it("mensajeCorregir aclara que no cuenta como tomada y dice dónde queda el vino sin botellas", () => {
    expect(mensajeCorregir({ wine: A, despues: 2 })).toBe("Tenés 2 botellas · no cuenta como tomada");
    expect(mensajeCorregir({ wine: A, despues: 1 })).toMatch(/Tenés 1 botella /);
    expect(mensajeCorregir({ wine: { tasted: true }, despues: 0 })).toMatch(/sigue en «Tomados»/);
    expect(mensajeCorregir({ wine: { tasted: false }, despues: 0 })).toMatch(/«Sin stock»/);
  });

  it("mensajeTomar dice cuántas quedan, y con la última a dónde pasa", () => {
    expect(mensajeTomar(2)).toBe("Tomaste una · te quedan 2");
    expect(mensajeTomar(1)).toBe("Tomaste una · te queda 1");
    expect(mensajeTomar(0)).toBe("Tomaste la última. Está en Tomados.");
  });
});

describe("Corregir: los bordes del pedido (handleCorregir)", () => {
  const corregirAbajo = async () => {
    abrirHoja("Alfa");
    fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 2" }));
  };

  it("espejo positivo: si NO se deshace, la analítica stock_corrected sale al cerrar la ventana con el delta aplicado", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    await montar();
    await corregirAbajo();
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    expect(track).not.toHaveBeenCalled();
    await act(async () => {
      vi.advanceTimersByTime(VENTANA_DESHACER_MS + 1000);
    });
    expect(track).toHaveBeenCalledWith("stock_corrected", { delta: -1 });
  });

  it("si el servidor no movió nada (aplicado 0) no ofrece Deshacer y lo dice", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 2, despues: 2, aplicado: 0 } });
    await montar();
    await corregirAbajo();
    await waitFor(() => expect(toast.showSuccess).toHaveBeenCalled());
    expect(toast.showSuccess.mock.calls[0][0]).toMatch(/Ya tenías 2 botellas/);
    expect(toast.addToast).not.toHaveBeenCalled();
  });

  it("con un servidor viejo (sin `stock`) se cae a la cuenta local y el Deshacer sigue andando", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: null });
    api.deshacerCorreccion.mockResolvedValue({ ...A });
    await montar();
    await corregirAbajo();
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    expect(toast.addToast.mock.calls[0][0]).toMatch(/Tenés 2 botellas/);
    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick();
    });
    expect(api.deshacerCorreccion).toHaveBeenLastCalledWith("a", -1, { desdeStock: 2, lotes: undefined });
  });

  it("sin mover el número no hay nada que corregir: no se ofrece «Dejar en 3»", async () => {
    await montar();
    abrirHoja("Alfa");
    expect(screen.queryByRole("button", { name: /Dejar en/ })).toBeNull();
    expect(api.corregirStock).not.toHaveBeenCalled();
  });

  it("si el pedido falla, la hoja QUEDA abierta con el número elegido y el error a la vista", async () => {
    api.corregirStock.mockRejectedValue(new Error("red"));
    await montar();
    await corregirAbajo();
    await waitFor(() => expect(toast.showError).toHaveBeenCalled());
    expect(toast.addToast).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Dejar en 2" })).toBeInTheDocument();
  });

  it("si el pedido sale bien, la hoja se cierra", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    await montar();
    await corregirAbajo();
    await waitFor(() => expect(screen.queryByRole("button", { name: "Dejar en 2" })).toBeNull());
  });

  it("un 409 al Deshacer muestra el mensaje del servidor y recarga la lista", async () => {
    api.corregirStock.mockResolvedValue({ wine: { ...A, quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    api.deshacerCorreccion.mockRejectedValue({ response: { status: 409, data: { error: "Ya no se puede deshacer: el stock cambió desde entonces." } } });
    await montar();
    await corregirAbajo();
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    const cargasAntes = api.getWines.mock.calls.length;
    await act(async () => {
      await toast.addToast.mock.calls[0][3].onClick();
    });
    expect(toast.showError).toHaveBeenCalledWith("Ya no se puede deshacer: el stock cambió desde entonces.");
    await waitFor(() => expect(api.getWines.mock.calls.length).toBeGreaterThan(cargasAntes));
  });

  it("un movimiento nuevo del MISMO vino retira el aviso anterior (su Deshacer llevaba un estado viejo)", async () => {
    api.openBottle.mockResolvedValue({ ...A, quantity: 2, consumptionCount: 3 });
    toast.addToast.mockReturnValueOnce("aviso-1").mockReturnValueOnce("aviso-2");
    await montar();
    tomarUna("Alfa");
    await waitFor(() => expect(toast.addToast).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.removeToast).not.toHaveBeenCalledWith("aviso-1");
    tomarUna("Alfa");
    await waitFor(() => expect(toast.addToast).toHaveBeenCalledTimes(2));
    expect(toast.removeToast).toHaveBeenCalledWith("aviso-1");
  });
});
