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

  it("ocultarse no la manda: se puede volver y deshacer", () => {
    const deshecha = vi.fn();
    const cancelar = diferirMetrica(deshecha);
    ocultar("hidden");
    ocultar("visible");
    cancelar();
    vi.runAllTimers();
    expect(deshecha).not.toHaveBeenCalled();
  });

  it("en pagehide va antes que un listener en burbuja (el de analytics)", () => {
    const orden = [];
    const analytics = () => orden.push("vaciado de la cola");
    window.addEventListener("pagehide", analytics);
    diferirMetrica(() => orden.push("métrica"));
    window.dispatchEvent(new Event("pagehide"));
    expect(orden).toEqual(["métrica", "vaciado de la cola"]);
    window.removeEventListener("pagehide", analytics);
  });
});
