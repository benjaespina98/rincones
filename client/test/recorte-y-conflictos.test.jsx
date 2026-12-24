import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/** Lo que se ve es lo que se toca: selección, favoritos, pestaña de entrada, ficha del catálogo y 409 de stock. */
const { api, toast, datos } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  toast: { addToast: vi.fn(() => 1), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
  datos: { wines: [], wishes: [] },
}));
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../src/services/wineApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWines: async () => datos.wines,
}));
vi.mock("../src/services/wishApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWishes: async () => datos.wishes,
}));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: BodyPage } = await import("../src/pages/BodyPage");
const { default: CatalogWinePage } = await import("../src/pages/CatalogWinePage");
const { default: WineDetailPage } = await import("../src/pages/WineDetailPage");
const { limpiarCacheDeBodega } = await import("../src/hooks/useWineCollection");
const { limpiarCacheDeDeseos } = await import("../src/hooks/useWishlist");
const { guardarCacheDeBodega } = await import("../src/utils/bodegaCache");
const { pasaFiltros } = await import("../src/utils/bodegaFiltros");

const vino = (_id, name, extra = {}) => ({ _id, name, quantity: 2, tasted: false, favorite: false, type: "red", ...extra });
const pestana = (nombre) => screen.getByRole("button", { name: new RegExp(`^${nombre}`) });
const buscar = (texto) => {
  const abrir = screen.queryByRole("button", { name: "Buscar en tu bodega" });
  if (abrir) fireEvent.click(abrir);
  fireEvent.change(screen.getByRole("textbox", { name: /^Buscar por nombre/ }), { target: { value: texto } });
};
const montar = (entrada, ruta, elemento) =>
  render(
    // Clave propia: el estado recordado de Mi Bodega se guarda por entrada del historial.
    <MemoryRouter initialEntries={[{ key: String(Math.random()), ...(typeof entrada === "string" ? { pathname: entrada } : entrada) }]}>
      <Routes>
        <Route path={ruta} element={elemento} />
      </Routes>
    </MemoryRouter>
  );

beforeEach(() => {
  limpiarCacheDeBodega();
  limpiarCacheDeDeseos();
  localStorage.clear();
  [...Object.values(api), ...Object.values(toast)].forEach((f) => f.mockClear());
  api.get.mockResolvedValue({ data: { data: null } });
  api.post.mockResolvedValue({ data: { data: null } });
  datos.wines = [];
  datos.wishes = [];
});
afterEach(cleanup);

describe("Mi Bodega", () => {
  it("buscar saca de la selección lo que deja de verse", async () => {
    datos.wines = [vino("a", "Alfa"), vino("b", "Beta"), vino("c", "Gamma")];
    montar("/bodega", "/bodega", <BodyPage />);
    fireEvent.click(await screen.findByRole("button", { name: /^Filtros y orden/ }, { timeout: 5000 }));
    fireEvent.click(await screen.findByRole("button", { name: "Seleccionar vinos" }));
    fireEvent.click(screen.getByRole("button", { name: "Todos" }));
    expect(screen.getByText("3 elegidos")).toBeTruthy();
    buscar("alfa");
    expect(await screen.findByText("1 elegido")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Eliminar" })).toBeTruthy();
  });

  it("Favoritos no dice que está vacío si hay deseos, y el contador sigue a la búsqueda", async () => {
    datos.wines = [vino("a", "Alfa")];
    datos.wishes = [{ _id: "d1", name: "Deseado", favorite: true }, { _id: "d2", name: "Otro", favorite: true }];
    montar("/bodega", "/bodega", <BodyPage />);
    await screen.findByText("Alfa", {}, { timeout: 5000 });
    fireEvent.click(pestana("Favoritos"));
    await screen.findByText("Deseado");
    expect(screen.queryByText("Sin favoritos")).toBeNull();
    buscar("deseado");
    await waitFor(() => expect(pestana("Favoritos").textContent).toContain("1"));
    expect(screen.queryByText("Sin resultados")).toBeNull();
  });

  it("sin botellas y con vinos ya tomados se entra por «Tomados», y se puede volver a «En stock»", async () => {
    datos.wines = [vino("a", "Alfa", { quantity: 0, tasted: true })];
    montar("/bodega", "/bodega", <BodyPage />);
    await screen.findByText("Alfa", {}, { timeout: 5000 });
    expect(pestana("Tomados")).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(pestana("En stock"));
    expect(pestana("En stock")).toHaveAttribute("aria-pressed", "true");
  });

  it("«Listos para abrir» no incluye vinos sin botellas", () => {
    const year = new Date().getFullYear();
    const listo = { cellar: { drinkFrom: year - 2, drinkUntil: year + 2 } };
    expect(pasaFiltros({ quantity: 0, ...listo }, { soloListos: true })).toBe(false);
  });
});

describe("ficha del catálogo", () => {
  it("avisa que el vino ya está en tu bodega y en Favoritos", async () => {
    guardarCacheDeBodega([vino("a", "Nicasia", { winery: "Catena", quantity: 3, favorite: true })]);
    montar(
      { pathname: "/c", state: { wine: { name: "Nicasia", winery: "Catena", type: "red" } } },
      "/c",
      <CatalogWinePage />
    );
    expect(screen.getByText(/Ya está en tu bodega · 3 botellas/)).toBeInTheDocument();
    // El favorito de un vino tuyo se maneja en su ficha: acá no se quita.
    expect(screen.getByRole("button", { name: "En favoritos" })).toBeDisabled();
  });
});

describe("409 de stock en la ficha", () => {
  it("muestra el mensaje del servidor y recarga el vino", async () => {
    const w = vino("w1", "Nicasia", { description: { generatedAt: "2026-01-01", summary: "x", known: true } });
    api.get.mockImplementation(async (url) => ({ data: { data: url === "/wines/w1" ? w : null } }));
    api.patch.mockRejectedValue({ response: { status: 409, data: { message: "Ese vino cambió en otro dispositivo" } } });
    montar("/vino/w1", "/vino/:id", <WineDetailPage />);
    fireEvent.click(await screen.findByRole("button", { name: "2 botellas: corregir cantidad" }, { timeout: 5000 }));
    fireEvent.click(screen.getByRole("button", { name: "Una botella menos" }));
    fireEvent.click(screen.getByRole("button", { name: "Dejar en 1" }));
    await waitFor(() => expect(toast.showError).toHaveBeenCalledWith("Ese vino cambió en otro dispositivo"));
    await waitFor(() => expect(api.get.mock.calls.filter(([u]) => u === "/wines/w1").length).toBeGreaterThan(1));
  });
});
