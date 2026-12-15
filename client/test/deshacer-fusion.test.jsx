import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { renderHook, act, cleanup } from "@testing-library/react";

const { createWine, deleteWine, updateWine, adjustWineStock, getWineById, toasts, trackEvent } = vi.hoisted(() => ({
  getWineById: vi.fn(async () => ({})),
  adjustWineStock: vi.fn(async () => ({})),
  createWine: vi.fn(),
  deleteWine: vi.fn(async () => ({})),
  updateWine: vi.fn(async () => ({})),
  toasts: { addToast: vi.fn(() => "t1"), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
  trackEvent: vi.fn(),
}));
vi.mock("../src/services/wineApi", () => ({ createWine, deleteWine, updateWine, adjustWineStock, getWineById }));
const { getWishes, deleteWish, createWish } = vi.hoisted(() => ({
  getWishes: vi.fn(async () => []),
  deleteWish: vi.fn(async () => ({})),
  createWish: vi.fn(async () => ({})),
}));
vi.mock("../src/services/wishApi", () => ({ getWishes, deleteWish, createWish }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => toasts }));

const { deshacerFusion, deshacerHerencia, useAddToCellar } = await import("../src/hooks/useAddToCellar");
const { variacion } = await import("../src/utils/metricLabels");
const { VENTANA_DESHACER_MS } = await import("../src/utils/stockCommit");

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  cleanup();
  vi.clearAllMocks();
});

describe("deshacerFusion", () => {
  it("«lo tomé afuera» (previo): deshace la toma con los datos de antes", async () => {
    await deshacerFusion({ _id: "w1" }, { added: 0, previo: { tasted: true, consumptionCount: 2, lastConsumedAt: "2026-11-01T20:00:00.000Z" } });
    expect(adjustWineStock).toHaveBeenCalledWith("w1", 0, {
      undoOpen: true,
      wasTasted: true,
      consumosAntes: 2,
      ultimaAntes: "2026-11-01T20:00:00.000Z",
    });
  });

  it("sin lastConsumedAt manda ultimaAntes null (el vino no tenía «última vez»)", async () => {
    await deshacerFusion({ _id: "w1" }, { added: 0, previo: { tasted: false, consumptionCount: 0 } });
    expect(adjustWineStock).toHaveBeenCalledWith("w1", 0, { undoOpen: true, wasTasted: false, consumosAntes: 0, ultimaAntes: null });
  });

  it("una reposición (added 3) saca 3 del último lote", async () => {
    await deshacerFusion({ _id: "w1" }, { added: 3 });
    expect(adjustWineStock).toHaveBeenCalledWith("w1", -3, { undoRestock: true });
  });

  it("una reposición con `previo` devuelve también restockedAt y el aporte de precio de antes", async () => {
    await deshacerFusion({ _id: "w1" }, { added: 2, previo: { restockedAt: "2026-05-01T10:00:00.000Z", precioAntes: 15000 } });
    expect(adjustWineStock).toHaveBeenCalledWith("w1", -2, {
      undoRestock: true,
      restockedAntes: "2026-05-01T10:00:00.000Z",
      precioAntes: 15000,
    });
    await deshacerFusion({ _id: "w1" }, { added: 1, previo: { restockedAt: null } });
    expect(adjustWineStock).toHaveBeenLastCalledWith("w1", -1, { undoRestock: true, restockedAntes: null });
  });

  it("sin previo y sin botellas no hay nada que deshacer: no llama a la API", async () => {
    expect(await deshacerFusion({ _id: "w1" }, { added: 0 })).toBeNull();
    expect(adjustWineStock).not.toHaveBeenCalled();
  });
});

describe("deshacerFusion: no pisa ni repite", () => {
  it("«lo tomé afuera» manda la fecha que dejó el alta (ultimaDespues) y los consumos que dejó (desdeConsumos)", async () => {
    await deshacerFusion(
      { _id: "w1", lastConsumedAt: "2026-12-01T20:00:00.000Z", consumptionCount: 3 },
      { added: 0, previo: { tasted: true, consumptionCount: 2, lastConsumedAt: null } }
    );
    expect(adjustWineStock).toHaveBeenCalledWith("w1", 0, {
      undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes: null,
      ultimaDespues: "2026-12-01T20:00:00.000Z", desdeConsumos: 3,
    });
  });

  it("una reposición manda el stock que dejó (desdeStock): un reintento no saca dos veces", async () => {
    await deshacerFusion({ _id: "w1", quantity: 5 }, { added: 2 });
    expect(adjustWineStock).toHaveBeenCalledWith("w1", -2, { undoRestock: true, desdeStock: 5 });
  });
});

describe("aplicarHerencia y deshacerHerencia: el estado real", () => {
  it("si la escritura falla no devuelve `cambios` (no hay nada que revertir después)", async () => {
    const { aplicarHerencia } = await import("../src/hooks/useAddToCellar");
    updateWine.mockRejectedValueOnce(new Error("red"));
    expect(await aplicarHerencia({ _id: "w1", favorite: false, notes: "" }, { favorite: true, notes: "" })).toEqual({});
    expect(await aplicarHerencia({ _id: "w1", favorite: false, notes: "" }, { favorite: true, notes: "" })).toEqual({ favorite: true });
  });

  it("no pisa el corazón ni las notas si cambiaron después de la herencia", async () => {
    getWineById.mockResolvedValue({ _id: "w1", favorite: false, notes: "otra cosa que escribí" });
    await deshacerHerencia({ _id: "w1", favorite: false, notes: "" }, { heredado: { borrados: [] }, cambios: { favorite: true, notes: "para el asado" } });
    expect(updateWine).not.toHaveBeenCalled();
    // Con una sola de las dos igual a lo que dejó la herencia, se revierte sólo esa.
    getWineById.mockResolvedValue({ _id: "w1", favorite: true, notes: "otra cosa que escribí" });
    await deshacerHerencia({ _id: "w1", favorite: false, notes: "" }, { heredado: { borrados: [] }, cambios: { favorite: true, notes: "para el asado" } });
    expect(updateWine).toHaveBeenCalledWith("w1", { favorite: false });
  });

  it("si no puede leer cómo está el vino, no pisa nada", async () => {
    getWineById.mockRejectedValue(new Error("red"));
    await deshacerHerencia({ _id: "w1", favorite: false }, { heredado: { borrados: [] }, cambios: { favorite: true } });
    expect(updateWine).not.toHaveBeenCalled();
  });

  it("informa qué no se pudo devolver (`fallos`) cuando falla el corazón/notas o los deseos", async () => {
    getWineById.mockResolvedValue({ _id: "w1", favorite: true });
    updateWine.mockRejectedValueOnce(new Error("red"));
    const r1 = await deshacerHerencia({ _id: "w1", favorite: false }, { heredado: { borrados: [] }, cambios: { favorite: true } });
    expect(r1.fallos).toEqual(["corazon-notas"]);
    createWish.mockRejectedValueOnce(new Error("red"));
    const r2 = await deshacerHerencia({ _id: "w1" }, { heredado: { borrados: [{ name: "Alamos" }] }, cambios: {} });
    expect(r2.fallos).toEqual(["deseos"]);
  });

  it("si lo que falla es la segunda parte del Deshacer de la fusión, el aviso dice el estado real", async () => {
    createWine.mockResolvedValue({ wine: { _id: "w1", name: "Alamos", favorite: false, notes: "" }, merged: true, added: 2, previo: { restockedAt: null } });
    getWishes.mockResolvedValue([{ _id: "d1", name: "Alamos", winery: "Catena", varietal: "Malbec", favorite: true, notes: "", type: "red" }]);
    const { result } = renderHook(() => useAddToCellar());
    act(() => result.current.abrir({ id: "c1", name: "Alamos", winery: "Catena", varietal: "Malbec", type: "red" }));
    await act(async () => { await result.current.confirmar(2); });
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    getWineById.mockResolvedValue({ _id: "w1", favorite: true, notes: "" });
    updateWine.mockRejectedValue(new Error("red"));
    await act(async () => { await toasts.addToast.mock.calls[0][3].onClick(); });
    expect(toasts.showSuccess).not.toHaveBeenCalled();
    expect(toasts.showError.mock.calls.at(-1)[0]).toMatch(/Volvieron las botellas, pero no pudimos devolver/);
    updateWine.mockReset();
    updateWine.mockResolvedValue({});
  });
});

describe("deshacerHerencia", () => {
  it("vuelve el corazón y las notas que el alta le dio al vino, y devuelve los deseos borrados", async () => {
    const deseo = { name: "Alamos", winery: "Catena", favorite: true, notes: "para el asado" };
    getWineById.mockResolvedValue({ _id: "w1", favorite: true, notes: "para el asado" });
    await deshacerHerencia(
      { _id: "w1", favorite: false, notes: "" },
      { heredado: { borrados: [deseo] }, cambios: { favorite: true, notes: "para el asado" } }
    );
    expect(updateWine).toHaveBeenCalledWith("w1", { favorite: false, notes: "" });
    expect(createWish).toHaveBeenCalledTimes(1);
    expect(createWish.mock.calls[0][0]).toMatchObject({ name: "Alamos", favorite: true, notes: "para el asado" });
  });

  it("si el alta no heredó nada no toca el vino", async () => {
    await deshacerHerencia({ _id: "w1" }, { heredado: { borrados: [] }, cambios: {} });
    expect(updateWine).not.toHaveBeenCalled();
  });
});

describe("el alta fusionada desde la búsqueda y su Deshacer", () => {
  const VINO = { id: "c1", name: "Alamos", winery: "Catena", varietal: "Malbec", type: "red" };
  const deseo = { _id: "d1", name: "Alamos", winery: "Catena", varietal: "Malbec", favorite: true, notes: "", type: "red" };

  const fusionar = async () => {
    createWine.mockResolvedValue({ wine: { _id: "w1", name: "Alamos", favorite: false, notes: "" }, merged: true, added: 2, previo: { restockedAt: null } });
    getWishes.mockResolvedValue([deseo]);
    const { result } = renderHook(() => useAddToCellar());
    act(() => result.current.abrir(VINO));
    await act(async () => { await result.current.confirmar(2); });
    // dejar que `quitarDeGuardados` y la herencia terminen
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
  };

  it("la analítica wine_added espera la ventana de Deshacer y no se manda si se deshace", async () => {
    await fusionar();
    expect(trackEvent).not.toHaveBeenCalled();
    const accion = toasts.addToast.mock.calls[0][3];
    await act(async () => { await accion.onClick(); });
    await act(async () => { await vi.advanceTimersByTimeAsync(VENTANA_DESHACER_MS + 500); });
    expect(trackEvent).not.toHaveBeenCalledWith("wine_added", expect.anything());
  });

  it("sin deshacer, la analítica sale al cerrarse la ventana", async () => {
    await fusionar();
    await act(async () => { await vi.advanceTimersByTimeAsync(VENTANA_DESHACER_MS + 500); });
    expect(trackEvent).toHaveBeenCalledWith("wine_added", { source: "busqueda", destino: "bodega" });
  });

  it("deshacer la fusión restaura todo: botellas, corazón heredado y el deseo borrado", async () => {
    await fusionar();
    expect(updateWine).toHaveBeenCalledWith("w1", { favorite: true });
    updateWine.mockClear();
    getWineById.mockResolvedValue({ _id: "w1", favorite: true, notes: "" });
    const accion = toasts.addToast.mock.calls[0][3];
    await act(async () => { await accion.onClick(); });
    expect(adjustWineStock).toHaveBeenCalledWith("w1", -2, { undoRestock: true, restockedAntes: null });
    expect(updateWine).toHaveBeenCalledWith("w1", { favorite: false });
    expect(createWish).toHaveBeenCalledTimes(1);
  });
});

describe("variacion", () => {
  it("un NaN en cualquiera de los dos lados es «sin base», nunca «NaN %»", () => {
    expect(variacion(Number.NaN, 5)).toEqual({ tipo: "sin-base", pct: null });
    expect(variacion(5, Number.NaN)).toEqual({ tipo: "sin-base", pct: null });
    expect(variacion(Number.NaN, Number.NaN)).toEqual({ tipo: "sin-base", pct: null });
    expect(variacion(10, 5)).toEqual({ tipo: "sube", pct: 100 });
  });
});
