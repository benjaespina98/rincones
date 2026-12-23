import { describe, it, expect, vi, afterEach } from "vitest";

const sentry = vi.hoisted(() => ({ init: vi.fn(), captureException: vi.fn() }));
vi.mock("../src/services/sentryBridge", () => sentry);

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("Sentry diferido", () => {
  it("con el primer error no espera a la carga ni al navegador libre", async () => {
    vi.resetModules();
    sentry.init.mockClear();
    sentry.captureException.mockClear();
    vi.stubEnv("VITE_SENTRY_DSN", "https://clave@sentry.test/1");
    vi.useFakeTimers();
    const { initErrorMonitoring, captureError } = await import("../src/services/errorMonitoring");

    const listo = initErrorMonitoring();
    captureError(new Error("temprano"));
    // Sin avanzar ningún timer.
    await listo;
    expect(sentry.init).toHaveBeenCalledTimes(1);
    expect(sentry.captureException).toHaveBeenCalledTimes(1);
  });

  it("sin errores espera; lo que falla antes de cargar se manda después", async () => {
    vi.resetModules();
    sentry.init.mockClear();
    sentry.captureException.mockClear();
    vi.stubEnv("VITE_SENTRY_DSN", "https://clave@sentry.test/1");
    vi.useFakeTimers();
    const { initErrorMonitoring, captureError } = await import("../src/services/errorMonitoring");

    const listo = initErrorMonitoring();
    expect(sentry.init).not.toHaveBeenCalled();
    const antes = new Error("antes");
    captureError(antes, { donde: "boundary" });
    const suelto = new Error("suelto");
    window.dispatchEvent(new ErrorEvent("error", { error: suelto }));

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
