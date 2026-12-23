import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { esperarFoto, precargarFoto, precargarSiguientes } from "../src/utils/precargaFoto";

/** Un Image falso: el test decide cuándo carga o falla. */
let instancias;
class FakeImage {
  constructor() {
    instancias.push(this);
  }
  set src(v) {
    this._src = v;
  }
  get src() {
    return this._src;
  }
  decode() {
    return Promise.resolve();
  }
}

beforeEach(() => {
  instancias = [];
  vi.stubGlobal("Image", FakeImage);
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("precarga de fotos", () => {
  it("resuelve true cuando la foto carga", async () => {
    const p = esperarFoto("https://x.test/a.jpg", 1500);
    instancias[0].onload();
    await expect(p).resolves.toBe(true);
  });

  it("resuelve false si la foto falla, sin esperar al tope", async () => {
    const p = esperarFoto("https://x.test/b.jpg", 1500);
    instancias[0].onerror();
    await expect(p).resolves.toBe(false);
  });

  it("no espera más que el tope: la tarjeta sale igual con la silueta", async () => {
    const p = esperarFoto("https://x.test/c.jpg", 1500);
    await vi.advanceTimersByTimeAsync(1500);
    await expect(p).resolves.toBe(false);
  });

  it("ignora lo que no es una URL bajable (vacío, data:)", async () => {
    await expect(precargarFoto("")).resolves.toBe(false);
    await expect(precargarFoto("data:image/png;base64,AAAA")).resolves.toBe(false);
    expect(instancias).toHaveLength(0);
  });

  it("calienta sólo las siguientes con foto confiable y no repite", () => {
    const vinos = [
      { image: "https://x.test/1.jpg", fotoConfiable: true },
      { image: "https://x.test/2.jpg", fotoConfiable: false },
      { image: "https://x.test/3.jpg", fotoConfiable: true },
      { image: "https://x.test/4.jpg", fotoConfiable: true },
    ];
    precargarSiguientes(vinos, { cantidad: 2 });
    expect(instancias.map((i) => i.src)).toEqual(["https://x.test/1.jpg", "https://x.test/3.jpg"]);
    precargarSiguientes(vinos, { cantidad: 2 });
    expect(instancias.map((i) => i.src)).toEqual(["https://x.test/1.jpg", "https://x.test/3.jpg", "https://x.test/4.jpg"]);
  });
});
