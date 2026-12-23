import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { compartir, fijarPersona, invalidarPedidos, VIGENCIA_MS } from "../src/utils/pedidosCompartidos";
import { esEscritura } from "../src/services/api";

beforeEach(() => {
  fijarPersona("");
  invalidarPedidos();
});
afterEach(() => vi.useRealTimers());

describe("pedidos compartidos", () => {
  it("dos pedidos a la vez son un solo viaje; el siguiente vuelve a preguntar", async () => {
    const pedir = vi.fn().mockResolvedValue(1);
    await Promise.all([compartir("a", pedir), compartir("a", pedir)]);
    await compartir("a", pedir);
    expect(pedir).toHaveBeenCalledTimes(2);
  });

  it("lo adelantado sirve unos segundos y después vence", async () => {
    vi.useFakeTimers();
    const pedir = vi.fn().mockResolvedValue(1);
    await compartir("a", pedir, { adelantado: true });
    await compartir("a", pedir);
    expect(pedir).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(VIGENCIA_MS);
    await compartir("a", pedir);
    expect(pedir).toHaveBeenCalledTimes(2);
  });

  it("después de una escritura no se sirve lo viejo, ni lo que estaba en vuelo", async () => {
    let soltar;
    const pedir = vi
      .fn()
      .mockImplementationOnce(() => new Promise((r) => (soltar = r)))
      .mockResolvedValue("nuevo");
    const viejo = compartir("a", pedir, { adelantado: true });
    invalidarPedidos();
    expect(await compartir("a", pedir)).toBe("nuevo");
    soltar("viejo");
    expect(await viejo).toBe("viejo");
    expect(await compartir("a", pedir)).toBe("nuevo");
  });

  it("no se comparte entre personas", async () => {
    const pedir = vi.fn().mockResolvedValue(1);
    fijarPersona("u1");
    await compartir("a", pedir, { adelantado: true });
    fijarPersona("u2");
    await compartir("a", pedir);
    expect(pedir).toHaveBeenCalledTimes(2);
  });

  it("un fallo no queda guardado", async () => {
    const pedir = vi.fn().mockRejectedValueOnce(new Error("sin red")).mockResolvedValue(2);
    await expect(compartir("a", pedir, { adelantado: true })).rejects.toThrow("sin red");
    expect(await compartir("a", pedir)).toBe(2);
  });

  it("cuentan como escritura los cambios de datos, no las métricas ni el refresh", () => {
    expect(esEscritura({ method: "post", url: "/wishes" })).toBe(true);
    expect(esEscritura({ method: "patch", url: "/wines/1/stock" })).toBe(true);
    expect(esEscritura({ method: "get", url: "/wishes" })).toBe(false);
    expect(esEscritura({ method: "post", url: "/analytics/collect" })).toBe(false);
    expect(esEscritura({ method: "post", url: "/promotions/events" })).toBe(false);
    expect(esEscritura({ method: "post", url: "/auth/refresh" })).toBe(false);
  });
});
