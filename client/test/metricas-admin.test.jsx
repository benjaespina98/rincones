import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, within, configure } from "@testing-library/react";

configure({ asyncUtilTimeout: 4000 });

const m = vi.hoisted(() => ({
  getAdminGrowth: vi.fn(),
  getAnalyticsSummary: vi.fn(),
  getPromotionStats: vi.fn(),
}));

vi.mock("../src/services/adminApi", () => ({ getAdminGrowth: m.getAdminGrowth }));
vi.mock("../src/services/analyticsApi", () => ({ getAnalyticsSummary: m.getAnalyticsSummary }));
vi.mock("../src/services/promotionsApi", () => ({ getPromotionStats: m.getPromotionStats }));

import AdminAnalyticsPage from "../src/pages/AdminAnalyticsPage";
import PromoStats from "../src/components/PromoStats";
import MetricDelta from "../src/components/MetricDelta";
import { variacion, etiquetaEvento, etiquetaPantalla } from "../src/utils/metricLabels";

const resumen = (over = {}) => ({
  range: { days: 7, from: "2026-12-09", to: "2026-12-15" },
  dataSince: "2026-10-01",
  totals: { views: 120, sessions: 40, visitors: 30, today: 5, visitorsExact: true },
  previous: {
    range: { from: "2026-12-02", to: "2026-12-08" },
    complete: true,
    totals: { views: 100, sessions: 40, visitors: 20 },
  },
  daily: [
    { day: "2026-12-14", views: 10, visitors: 3, sessions: 3 },
    { day: "2026-12-15", views: 12, visitors: 4, sessions: 4 },
  ],
  devices: { mobile: 100, desktop: 20 },
  topPaths: [{ path: "/", views: 60 }, { path: "/vino/:id", views: 20 }],
  byType: [{ type: "wine_added", count: 7 }, { type: "pageview", count: 120 }],
  referrers: [],
  byHour: Array.from({ length: 24 }, (_, hour) => ({ hour, count: hour === 21 ? 9 : 0 })),
  ...over,
});

beforeEach(() => {
  Object.values(m).forEach((f) => f.mockReset());
  m.getAdminGrowth.mockResolvedValue(null);
});

describe("variacion y etiquetas", () => {
  it("la variación nunca inventa un porcentaje sin base", () => {
    expect(variacion(120, 100)).toEqual({ tipo: "sube", pct: 20 });
    expect(variacion(80, 100)).toEqual({ tipo: "baja", pct: 20 });
    expect(variacion(100, 100)).toEqual({ tipo: "igual", pct: 0 });
    expect(variacion(0, 0)).toEqual({ tipo: "igual", pct: 0 });
    // 0 -> 30 sería infinito: sin base, no "+Infinity %".
    expect(variacion(30, 0)).toEqual({ tipo: "sin-base", pct: null });
    expect(variacion(30, null)).toEqual({ tipo: "sin-base", pct: null });
    expect(variacion(undefined, 10)).toEqual({ tipo: "sin-base", pct: null });
  });

  it("traduce las claves técnicas y deja pasar lo que no conoce", () => {
    expect(etiquetaEvento("wine_added")).toBe("Vinos cargados");
    expect(etiquetaEvento("evento_nuevo")).toBe("evento_nuevo");
    expect(etiquetaPantalla("/")).toBe("Descubrí (portada)");
    expect(etiquetaPantalla("/ruta-rara")).toBe("/ruta-rara");
  });
});

describe("MetricDelta", () => {
  it("dice la dirección con texto y flecha, no sólo con color", () => {
    const { container } = render(<MetricDelta actual={120} anterior={100} />);
    expect(container.textContent).toContain("▲ 20 %");
    expect(screen.getByText("Subió 20 % vs. el período anterior")).toBeTruthy();
  });

  it("sin período anterior comparable no muestra nada (o el motivo)", () => {
    const { container, rerender } = render(<MetricDelta actual={5} anterior={0} />);
    expect(container.textContent).toBe("");
    rerender(<MetricDelta actual={5} anterior={4} completo={false} motivo="Sin datos de antes" />);
    expect(container.textContent).toBe("Sin datos de antes");
  });
});

describe("Métricas de uso", () => {
  it("muestra el período con fechas, compara con el anterior y traduce las claves", async () => {
    m.getAnalyticsSummary.mockResolvedValue(resumen());
    render(<AdminAnalyticsPage />);

    expect(await screen.findByText("Vinos cargados")).toBeTruthy();
    // El rango efectivo, con sus fechas, y contra qué se compara.
    expect(screen.getByText(/\(7 días, hora de Argentina\)/)).toBeTruthy();
    expect(screen.getByText(/Se compara con el período anterior/)).toBeTruthy();
    // 30 vs 20 personas: +50 %; 120 vs 100 pantallas: +20 %; ratos iguales.
    expect(screen.getByText("Subió 50 % vs. el período anterior")).toBeTruthy();
    expect(screen.getByText("Subió 20 % vs. el período anterior")).toBeTruthy();
    expect(screen.getByText("Igual que el período anterior")).toBeTruthy();
    // Lenguaje llano en vez de claves técnicas.
    expect(screen.getByText("Vinos cargados")).toBeTruthy();
    expect(screen.getByText("Ficha de un vino de tu bodega")).toBeTruthy();
    expect(screen.queryByText("wine_added")).toBeNull();
  });

  it("si el período anterior no se medía entero, no compara y lo dice", async () => {
    m.getAnalyticsSummary.mockResolvedValue(
      resumen({ previous: { range: { from: "2026-12-02", to: "2026-12-08" }, complete: false, totals: { views: 0, sessions: 0, visitors: 0 } } })
    );
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText(/Sin comparación con el período anterior/)).toBeTruthy();
    expect(screen.queryByText(/vs\. el período anterior/)).toBeNull();
  });

  it("si el período incluye hoy, la variación de cada métrica dice que es parcial", async () => {
    const base = resumen();
    m.getAnalyticsSummary.mockResolvedValue(resumen({ previous: { ...base.previous, partial: true } }));
    render(<AdminAnalyticsPage />);
    expect((await screen.findAllByText(/· parcial/)).length).toBe(3);
  });

  it("un error de carga NO se muestra como ceros y deja reintentar", async () => {
    m.getAnalyticsSummary.mockRejectedValue(new Error("red"));
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText("No se pudieron cargar las métricas.")).toBeTruthy();
    expect(screen.getByText(/no llegó la respuesta del servidor/)).toBeTruthy();
    expect(document.querySelector(".an__card-n")).toBeNull();
    // El selector de período sigue ahí, y reintentar vuelve a pedir.
    expect(screen.getByRole("button", { name: "7 días" })).toBeTruthy();
    m.getAnalyticsSummary.mockResolvedValue(resumen());
    // Acotado al aviso de las métricas de uso: la sección de crecimiento (que acá devuelve null)
    // también dibuja su propio "Reintentar", y según qué consulta resuelva primero aparece o no.
    const aviso = screen.getByText("No se pudieron cargar las métricas.").closest('[role="alert"]');
    within(aviso).getByRole("button", { name: "Reintentar" }).click();
    await waitFor(() => expect(document.querySelector(".an__card-n")).not.toBeNull());
  });

  it("sin visitas explica desde cuándo se mide en vez de mostrar ceros", async () => {
    m.getAnalyticsSummary.mockResolvedValue(
      resumen({
        totals: { views: 0, sessions: 0, visitors: 0, today: 0, visitorsExact: true },
        dataSince: "2026-12-12",
      })
    );
    render(<AdminAnalyticsPage />);
    expect(await screen.findByText("Todavía no hay visitas registradas en este período.")).toBeTruthy();
    expect(screen.getByText(/La medición empezó el/)).toBeTruthy();
    expect(document.querySelector(".an__card-n")).toBeNull();
  });
});

describe("Informe de campaña (PromoStats)", () => {
  const informe = (over = {}) => ({
    range: { days: 30, from: "2026-11-16", to: "2026-12-15" },
    period: { impressions: 300, reach: 120, clicks: 12, clickReach: 9, ctr: 7.5 },
    previous: { complete: true, impressions: 200, reach: 100, clicks: 12, clickReach: 8, ctr: 8 },
    lifetime: { impressions: 900, reach: 400, clicks: 40, clickReach: 30 },
    daily: [{ day: "2026-12-15", impressions: 10, reach: 5, clicks: 1, clickReach: 1 }],
    ...over,
  });

  it("compara cada número contra el período anterior", async () => {
    m.getPromotionStats.mockResolvedValue(informe());
    render(<PromoStats promoId="abc" title="Vinoteca" onClose={() => {}} />);
    expect(await screen.findByText("Impresiones")).toBeTruthy();
    expect(screen.getByText("Subió 50 % vs. el período anterior")).toBeTruthy(); // 300 vs 200
    expect(screen.getByText("Subió 20 % vs. el período anterior")).toBeTruthy(); // 120 vs 100
    expect(screen.getByText("Igual que el período anterior")).toBeTruthy(); // 12 vs 12
  });

  it("no compara si la campaña todavía no existía en el período anterior", async () => {
    m.getPromotionStats.mockResolvedValue(informe({ previous: { complete: false, impressions: 0, reach: 0, clicks: 0, clickReach: 0, ctr: null } }));
    render(<PromoStats promoId="abc" title="Vinoteca" onClose={() => {}} />);
    expect(await screen.findByText("Impresiones")).toBeTruthy();
    expect(screen.queryByText(/vs\. el período anterior/)).toBeNull();
  });

  it("un error no se ve como actividad cero y ofrece reintentar", async () => {
    m.getPromotionStats.mockRejectedValueOnce(new Error("red"));
    render(<PromoStats promoId="abc" title="Vinoteca" onClose={() => {}} />);
    expect(await screen.findByText(/No se pudo traer el informe/)).toBeTruthy();
    expect(screen.queryByText("Impresiones")).toBeNull();
    m.getPromotionStats.mockResolvedValue(informe());
    screen.getByRole("button", { name: "Reintentar" }).click();
    await waitFor(() => expect(screen.getByText("Impresiones")).toBeTruthy());
  });
});
