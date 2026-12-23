import { describe, it, expect, vi, afterEach } from "vitest";
import { fotoUrl, ALTO_FOTO } from "../src/utils/fotoUrl";
import { precargarSiguientes } from "../src/utils/precargaFoto";

const BASE = "https://res.cloudinary.com/demo/image/upload/";
const guardada = `${BASE}f_auto,q_auto,w_800,c_limit/v1/rincones/wines/a.jpg`;

describe("fotoUrl", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("pide el alto que se va a ver", () => {
    expect(fotoUrl(guardada, ALTO_FOTO.fila)).toBe(`${BASE}f_auto,q_auto,h_240,c_limit/v1/rincones/wines/a.jpg`);
    expect(fotoUrl(guardada, ALTO_FOTO.rail)).toContain("h_400,c_limit");
    expect(fotoUrl(guardada, ALTO_FOTO.spotlight)).toContain("h_700,c_limit");
  });

  it("no toca nada que no coincida exactamente", () => {
    for (const url of [
      "data:image/png;base64,AAAA",
      "https://otro.test/upload/f_auto,q_auto,w_800,c_limit/a.jpg",
      `${BASE}v1/rincones/wines/a.jpg`,
      `${BASE}f_auto,q_auto,w_400,c_limit/a.jpg`,
      "",
      undefined,
    ]) {
      expect(fotoUrl(url, 240)).toBe(url);
    }
  });

  it("la precarga pide la misma URL que pinta la tarjeta", () => {
    const pedidas = [];
    vi.stubGlobal("Image", class {
      set src(v) {
        pedidas.push(v);
      }
    });
    precargarSiguientes([{ image: guardada, fotoConfiable: true }]);
    expect(pedidas).toEqual([fotoUrl(guardada, ALTO_FOTO.spotlight)]);
  });
});
