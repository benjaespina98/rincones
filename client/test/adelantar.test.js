import { describe, it, expect, vi, afterEach } from "vitest";

const cargadas = vi.hoisted(() => []);
vi.mock("../src/pages/DiscoverPage", () => (cargadas.push("descubri"), {}));
vi.mock("../src/pages/BodyPage", () => (cargadas.push("bodega"), {}));
vi.mock("../src/pages/LoginPage", () => (cargadas.push("login"), {}));
vi.mock("../src/pages/SuggestionsPage", () => (cargadas.push("sommelier"), {}));
vi.mock("../src/pages/ProfilePage", () => (cargadas.push("cuenta"), {}));
vi.mock("../src/pages/WineDetailPage", () => (cargadas.push("ficha"), {}));

const gets = vi.hoisted(() => []);
vi.mock("../src/services/wishApi", () => ({ getWishes: async () => gets.push("wishes") }));
vi.mock("../src/services/wineStatsApi", () => ({ getUserWineStats: async () => gets.push("stats") }));
vi.mock("../src/services/promotionsApi", () => ({ getPromotions: async () => gets.push("promos") }));

import { adelantarPuertas, adelantarConSesion } from "../src/utils/adelantarPantallas";
import { precargarInicio } from "../src/services/precargaInicio";

const esperar = () => new Promise((r) => setTimeout(r, 400));

afterEach(() => {
  delete navigator.connection;
  gets.length = 0;
});

const ahorrarDatos = () => Object.defineProperty(navigator, "connection", { configurable: true, value: { saveData: true } });

describe("pantallas adelantadas", () => {
  it("sin sesión sólo las puertas de entrada; con sesión y sin ahorro de datos, las otras tres", async () => {
    adelantarPuertas();
    await esperar();
    await vi.dynamicImportSettled();
    expect(cargadas.sort()).toEqual(["bodega", "descubri", "login"]);

    ahorrarDatos();
    adelantarConSesion();
    await esperar();
    expect(cargadas).toHaveLength(3);

    delete navigator.connection;
    adelantarConSesion();
    await esperar();
    await vi.dynamicImportSettled();
    expect(cargadas.sort()).toEqual(["bodega", "cuenta", "descubri", "ficha", "login", "sommelier"]);
  });
});

describe("precarga de datos según la ruta", () => {
  it.each([
    ["/", ["promos", "stats", "wishes"]],
    ["/bodega", ["wishes"]],
    ["/sommelier", []],
    ["/invitado", []],
  ])("en %s pide %j", async (ruta, esperado) => {
    precargarInicio("u1", ruta);
    await esperar();
    expect(gets.sort()).toEqual(esperado);
  });

  it("con ahorro de datos no adelanta nada", async () => {
    ahorrarDatos();
    precargarInicio("u1", "/");
    await esperar();
    expect(gets).toEqual([]);
  });
});
