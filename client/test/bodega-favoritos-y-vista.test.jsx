import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { deseosSinRepetir } from "../src/utils/bodegaFiltros";

/** Favoritos sin repetir un vino que ya es tuyo, y la vista (fotos o lista) recordada por pestaña. */
const { datos } = vi.hoisted(() => ({ datos: { wines: [], wishes: [] } }));
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() }),
}));
vi.mock("../src/services/wineApi", async (importOriginal) => ({ ...(await importOriginal()), getWines: async () => datos.wines }));
vi.mock("../src/services/wishApi", async (importOriginal) => ({ ...(await importOriginal()), getWishes: async () => datos.wishes }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: BodyPage } = await import("../src/pages/BodyPage");
const { limpiarCacheDeBodega } = await import("../src/hooks/useWineCollection");
const { limpiarCacheDeDeseos } = await import("../src/hooks/useWishlist");

const propio = { _id: "a", name: "Saint Felicien", winery: "Catena Zapata", varietal: "Malbec", vintage: 2025, type: "red", quantity: 2, favorite: true };
const deseo = (extra) => ({ _id: "d1", name: "Saint Felicien", winery: "Catena Zapata", varietal: "Malbec", type: "red", ...extra });
const pestana = (n) => screen.getByRole("button", { name: new RegExp(`^${n}`) });

const montar = async () => {
  render(
    <MemoryRouter initialEntries={[{ pathname: "/bodega", key: String(Math.random()) }]}>
      <BodyPage />
    </MemoryRouter>
  );
  await screen.findByRole("button", { name: "2 botellas de Saint Felicien" }, { timeout: 5000 });
};

beforeEach(() => {
  limpiarCacheDeBodega();
  limpiarCacheDeDeseos();
  localStorage.clear();
  datos.wines = [propio];
  datos.wishes = [];
});
afterEach(cleanup);

describe("un deseo que ya es tuyo", () => {
  it.each([
    ["misma cosecha", { vintage: 2025 }, 0],
    ["sin cosecha", {}, 0],
    ["otra cosecha", { vintage: 2021 }, 1],
  ])("%s", (_, extra, quedan) => {
    expect(deseosSinRepetir([deseo(extra)], [propio])).toHaveLength(quedan);
  });

  it("no se muestra dos veces, y el contador coincide con lo que se ve", async () => {
    datos.wishes = [deseo({ vintage: 2025 }), deseo({ _id: "d2", name: "Gran Enemigo", winery: "Aleanna" })];
    await montar();
    fireEvent.click(pestana("Favoritos"));
    expect(await screen.findByText("Gran Enemigo")).toBeInTheDocument();
    expect(screen.getAllByText("Saint Felicien")).toHaveLength(1);
    expect(pestana("Favoritos").textContent).toContain("2");
  });

  it("con otra cosecha se ven los dos, cada uno con su año", async () => {
    datos.wishes = [deseo({ vintage: 2021 })];
    await montar();
    fireEvent.click(pestana("Favoritos"));
    expect(await screen.findAllByText("Saint Felicien")).toHaveLength(2);
    expect(screen.getByText(/2025/)).toBeInTheDocument();
    expect(screen.getByText(/2021/)).toBeInTheDocument();
    expect(pestana("Favoritos").textContent).toContain("2");
  });

  it("un deseo no abre la hoja de stock: ofrece «Lo tengo» y «Quitar»", async () => {
    datos.wishes = [deseo({ name: "Gran Enemigo", winery: "Aleanna" })];
    await montar();
    fireEvent.click(pestana("Favoritos"));
    await screen.findByText("Gran Enemigo");
    expect(screen.getByRole("button", { name: /^Lo tengo/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Quitar.*Gran Enemigo/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /botellas? de Gran Enemigo/ })).toBeNull();
  });
});

describe("fotos o lista", () => {
  const boton = () => screen.getByRole("button", { name: /^Ver como/ }).getAttribute("aria-label");

  it("En stock arranca en lista y Tomados en fotos", async () => {
    datos.wines = [{ ...propio, tasted: true }];
    await montar();
    expect(boton()).toBe("Ver como fotos");
    fireEvent.click(pestana("Tomados"));
    expect(boton()).toBe("Ver como lista");
  });

  it("lo que elegís vale para esa pestaña y queda guardado", async () => {
    datos.wines = [{ ...propio, tasted: true }];
    await montar();
    fireEvent.click(pestana("Tomados"));
    fireEvent.click(screen.getByRole("button", { name: "Ver como lista" }));
    fireEvent.click(pestana("En stock"));
    expect(boton()).toBe("Ver como fotos");
    cleanup();
    await montar();
    fireEvent.click(pestana("Tomados"));
    expect(boton()).toBe("Ver como fotos");
  });
});

describe("lo discreto sigue estando", () => {
  it("la hoja de filtros tiene orden, «¿Qué abro esta noche?» y seleccionar", async () => {
    datos.wines = [propio, { ...propio, _id: "b", name: "Alfa" }];
    await montar();
    fireEvent.click(screen.getByRole("button", { name: /^Filtros y orden/ }));
    const hoja = within(await screen.findByRole("dialog"));
    expect(hoja.getByText("Ordenar por")).toBeInTheDocument();
    expect(hoja.getByRole("button", { name: "¿Qué abro esta noche?" })).toBeInTheDocument();
    expect(hoja.getByRole("button", { name: "Seleccionar vinos" })).toBeInTheDocument();
  });
});
