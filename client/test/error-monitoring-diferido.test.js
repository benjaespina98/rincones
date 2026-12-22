import { describe, it, expect, vi, afterEach } from "vitest";

const sentry = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }));
vi.mock("../src/services/sentryBridge", () => sentry);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Sentry diferido", () => {
  it("no carga al arrancar y manda después lo que falló antes", async () => {
    vi.stubEnv("VITE_SENTRY_DSN", "https://clave@sentry.test/1");
    vi.useFakeTimers();
    const { initErrorMonitoring, captureError } = await import("../src/services/errorMonitoring");

    const listo = initErrorMonitoring();
    const antes = new Error("antes");
    captureError(antes, { donde: "boundary" });
    const suelto = new Error("suelto");
    window.dispatchEvent(new ErrorEvent("error", { error: suelto }));
    expect(sentry.init).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(5000);
    await listo;
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(sentry.captureException.mock.calls.map((c) => c[0])).toEqual([antes, suelto]);

    // Ya cargado, va directo y los listeners propios no duplican los de Sentry.
    window.addEventListener("error", (e) => e.preventDefault(), { once: true });
    captureError(new Error("después"));
    window.dispatchEvent(new ErrorEvent("error", { error: new Error("otro") }));
    expect(sentry.captureException).toHaveBeenCalledTimes(3);
  });
});
