import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { get } = vi.hoisted(() => ({ get: vi.fn() }));
vi.mock("../src/services/api", () => ({ default: { get } }));

const { precargarDestacados } = await import("../src/services/wineSearchApi");

let pedidas;
class FakeImage {
  set src(v) {
    pedidas.push(v);
  }
}

const vino = (n, confiable = true) => ({ id: `v${n}`, name: `Vino ${n}`, image: `https://x.test/destacado-${n}.jpg`, fotoConfiable: confiable });
const esperar = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  pedidas = [];
  get.mockReset();
  localStorage.clear();
  vi.stubGlobal("Image", FakeImage);
});
afterEach(() => vi.unstubAllGlobals());

describe("precargarDestacados (al abrir sesión)", () => {
  it("baja la foto de las primeras 3 con foto confiable, no más", async () => {
    get.mockResolvedValue({ data: { data: [vino(1), vino(2, false), vino(3), vino(4), vino(5)] } });
    precargarDestacados("u-pre");
    await esperar();
    expect(pedidas).toEqual(["https://x.test/destacado-1.jpg", "https://x.test/destacado-3.jpg", "https://x.test/destacado-4.jpg"]);
  });

  it("sin persona no pide nada", async () => {
    precargarDestacados("");
    await esperar();
    expect(get).not.toHaveBeenCalled();
    expect(pedidas).toEqual([]);
  });

  it("si el pedido falla no tira ningún rechazo suelto", async () => {
    const sueltos = [];
    const alRechazar = (e) => sueltos.push(e);
    process.on("unhandledRejection", alRechazar);
    get.mockRejectedValue(new Error("sin red"));
    expect(() => precargarDestacados("u-falla")).not.toThrow();
    await esperar();
    process.off("unhandledRejection", alRechazar);
    expect(sueltos).toEqual([]);
    expect(pedidas).toEqual([]);
  });
});
