import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, act, waitFor, cleanup } from "@testing-library/react";
import { useContext } from "react";

vi.mock("../src/services/authApi", () => ({
  getMe: async () => ({ id: "u1" }),
  login: vi.fn(),
  logout: vi.fn(),
}));
vi.mock("../src/services/wineSearchApi", () => ({ precargarDestacados: vi.fn(), invalidarDestacados: vi.fn() }));

import api from "../src/services/api";
import { compartir, fijarPersona, invalidarPedidos } from "../src/utils/pedidosCompartidos";
import { precargarInicio } from "../src/services/precargaInicio";
import { getWishes } from "../src/services/wishApi";
import { getUserWineStats } from "../src/services/wineStatsApi";
import { AuthContext, AuthProvider } from "../src/context/AuthContext";

/** El adaptador falso reemplaza a la red: los interceptores de `api` corren de verdad. */
const original = api.defaults.adapter;
let pedidos = [];
let alEscribir = () => {};
let fallar = false;

beforeEach(() => {
  pedidos = [];
  alEscribir = () => {};
  fallar = false;
  invalidarPedidos();
  fijarPersona("");
  localStorage.clear();
  api.defaults.adapter = async (config) => {
    pedidos.push(`${config.method} ${config.url}`);
    if (config.method === "post") {
      alEscribir();
      if (fallar) {
        const error = new Error("400");
        error.config = config;
        error.response = { status: 400, data: {}, config };
        throw error;
      }
    }
    return { data: { data: [] }, status: 200, statusText: "OK", headers: {}, config };
  };
});

afterEach(() => {
  cleanup();
  api.defaults.adapter = original;
});

const veces = (pedido) => pedidos.filter((p) => p === pedido).length;
const pedirCosa = () => compartir("cosa", () => api.get("/cosa"), { adelantado: true });

describe("una escritura por api.post deja viejo lo compartido", () => {
  it.each([
    ["con éxito", false],
    ["con error", true],
  ])("%s: comparte, post, vuelve a pedir", async (_nombre, conError) => {
    fallar = conError;
    await pedirCosa();
    await pedirCosa();
    expect(veces("get /cosa")).toBe(1);

    // Lo que se pide con la escritura EN VUELO también queda viejo al volver la respuesta.
    let enVuelo;
    alEscribir = () => {
      enVuelo = pedirCosa();
    };
    await api.post("/cosa", {}).catch(() => {});
    await enVuelo;
    expect(veces("get /cosa")).toBe(2);
    await pedirCosa();
    expect(veces("get /cosa")).toBe(3);
  });
});

describe("precarga del inicio", () => {
  it("la pantalla se engancha a lo adelantado: un solo GET de cada cosa", async () => {
    fijarPersona("u1");
    precargarInicio("u1");
    await new Promise((r) => setTimeout(r, 0));
    await Promise.all([getWishes(), getUserWineStats("u1")]);
    expect(veces("get /wishes")).toBe(1);
    expect(veces("get /users/u1/wine-stats")).toBe(1);
  });

  it("al cambiar de sesión en AuthContext se vuelve a pedir", async () => {
    let auth;
    const Espia = ({ alMontar }) => {
      alMontar(useContext(AuthContext));
      return null;
    };
    render(
      <AuthProvider>
        <Espia alMontar={(valor) => (auth = valor)} />
      </AuthProvider>
    );
    await waitFor(() => expect(veces("get /users/u1/wine-stats")).toBe(1));
    await getWishes();
    expect(veces("get /wishes")).toBe(1);

    act(() => auth.applySession({ id: "u2" }));
    await waitFor(() => expect(veces("get /users/u2/wine-stats")).toBe(1));
    await getWishes();
    expect(veces("get /wishes")).toBe(2);
  });
});
