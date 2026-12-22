import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { diferirMetrica } from "../src/utils/stockCommit";

const ocultar = (estado) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => estado });
  document.dispatchEvent(new Event("visibilitychange"));
};

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  delete document.visibilityState;
  vi.useRealTimers();
});

describe("métricas de stock al cerrar la pestaña", () => {
  it("pagehide manda las pendientes una sola vez y no las deshechas", () => {
    const hecha = vi.fn();
    const deshecha = vi.fn();
    diferirMetrica(hecha);
    diferirMetrica(deshecha)();
    window.dispatchEvent(new Event("pagehide"));
    vi.runAllTimers();
    expect(hecha).toHaveBeenCalledTimes(1);
    expect(deshecha).not.toHaveBeenCalled();
  });

  it("también al ocultarse, y antes que un listener puesto en burbuja (el de analytics)", () => {
    const orden = [];
    const analytics = () => orden.push("vaciado de la cola");
    document.addEventListener("visibilitychange", analytics);
    diferirMetrica(() => orden.push("métrica"));
    ocultar("visible");
    expect(orden).toEqual(["vaciado de la cola"]);
    orden.length = 0;
    ocultar("hidden");
    expect(orden).toEqual(["métrica", "vaciado de la cola"]);
    document.removeEventListener("visibilitychange", analytics);
  });
});
