import { describe, it, expect, vi, beforeEach } from "vitest";

const { api } = vi.hoisted(() => ({ api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() } }));
vi.mock("../src/services/api", () => ({ default: api }));

const { adjustWineStock, openBottle, undoOpenBottle, corregirStock, deshacerCorreccion } = await import("../src/services/wineApi");

beforeEach(() => {
  for (const m of Object.values(api)) m.mockReset();
  api.patch.mockResolvedValue({ data: { data: {} } });
});

describe("el stock manda lo que hace falta para que «Deshacer» saque de donde corresponde", () => {
  it("«Deshacer» una reposición manda undoRestock; un «−» común no", async () => {
    await adjustWineStock("w1", -2, { undoRestock: true });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -2, undoRestock: true });
    await adjustWineStock("w1", -1);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -1 });
  });

  it("abrir y deshacer una apertura siguen siendo sus operaciones (no se mezclan con la reposición)", async () => {
    await openBottle("w1", 2);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -2, markTasted: true });
    await undoOpenBottle("w1", false, 2);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 2, undoOpen: true, wasTasted: false });
  });
});

describe("corregir el número: ajuste sin consumo, y su deshacer exacto", () => {
  it("corregir manda el TOTAL elegido (no un delta contra el stock local) y devuelve lo que el servidor movió", async () => {
    api.patch.mockResolvedValue({ data: { data: { quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } } });
    const r = await corregirStock("w1", 2);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { quantity: 2 });
    expect(r).toEqual({ wine: { quantity: 2 }, stock: { antes: 3, despues: 2, aplicado: -1 } });
    // Servidor viejo: no informa `stock`.
    api.patch.mockResolvedValue({ data: { data: { quantity: 2 } } });
    expect((await corregirStock("w1", 2)).stock).toBeNull();
  });

  it("deshacer una corrección hacia abajo devuelve lo APLICADO, sin undoOpen, y dice desde qué stock deshace", async () => {
    await deshacerCorreccion("w1", -2, { desdeStock: 1 });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 2, undoQuit: true, desdeStock: 1 });
    await deshacerCorreccion("w1", -2);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 2, undoQuit: true });
  });

  it("deshacer una corrección hacia arriba saca del último lote, y sólo si el stock sigue como lo dejó", async () => {
    await deshacerCorreccion("w1", 3);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -3, undoRestock: true });
    await deshacerCorreccion("w1", 3, { desdeStock: 8 });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: -3, undoRestock: true, desdeStock: 8 });
  });

  it("deshacer hacia abajo manda de QUÉ lotes salieron las botellas (para devolverlas a ésos)", async () => {
    const lotes = [{ addedAt: "2019-01-01T00:00:00.000Z", n: 3 }];
    await deshacerCorreccion("w1", -3, { desdeStock: 7, lotes });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 3, undoQuit: true, desdeStock: 7, lotes });
    await deshacerCorreccion("w1", -3, { desdeStock: 7, lotes: [] });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", { delta: 3, undoQuit: true, desdeStock: 7 });
  });

  it("deshacer una toma manda cómo quedó el vino con ESA toma (desdeStock/desdeConsumos) sólo si se conocen", async () => {
    await undoOpenBottle("w1", true, 1, 2, "2026-11-01T20:00:00.000Z", "2026-11-20T20:00:00.000Z", { desdeStock: 4, desdeConsumos: 3 });
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", {
      delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2,
      ultimaAntes: "2026-11-01T20:00:00.000Z", ultimaDespues: "2026-11-20T20:00:00.000Z", desdeStock: 4, desdeConsumos: 3,
    });
    await undoOpenBottle("w1", false, 1, 0, null, undefined, { desdeStock: undefined });
    expect(api.patch.mock.calls.at(-1)[1]).not.toHaveProperty("desdeStock");
  });

  it("si el servidor no movió nada (aplicado 0) no hay nada que deshacer y no llama", async () => {
    api.patch.mockClear();
    expect(await deshacerCorreccion("w1", 0)).toBeNull();
    expect(api.patch).not.toHaveBeenCalled();
  });

  it("deshacer una toma manda también la fecha que dejó ESA toma (para no pisar una posterior)", async () => {
    await undoOpenBottle("w1", true, 1, 2, "2026-11-01T20:00:00.000Z", "2026-11-20T20:00:00.000Z");
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", {
      delta: 1,
      undoOpen: true,
      wasTasted: true,
      consumosAntes: 2,
      ultimaAntes: "2026-11-01T20:00:00.000Z",
      ultimaDespues: "2026-11-20T20:00:00.000Z",
    });
  });

  it("deshacer una toma manda la fecha de la última toma de antes (o null) para devolver «este mes»", async () => {
    await undoOpenBottle("w1", true, 1, 2, "2026-11-01T20:00:00.000Z");
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", {
      delta: 1,
      undoOpen: true,
      wasTasted: true,
      consumosAntes: 2,
      ultimaAntes: "2026-11-01T20:00:00.000Z",
    });
    await undoOpenBottle("w1", false, 1, 0, null);
    expect(api.patch).toHaveBeenLastCalledWith("/wines/w1/stock", {
      delta: 1,
      undoOpen: true,
      wasTasted: false,
      consumosAntes: 0,
      ultimaAntes: null,
    });
  });
});
