import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/** El buscador de Descubrí encuentra primero tus vinos y después los del catálogo, y dice qué tenés y qué ya tomaste. */
const { navigate, red, avisos } = vi.hoisted(() => ({
  avisos: [],
  navigate: vi.fn(),
  red: { getWines: vi.fn(), searchWines: vi.fn(), createWine: vi.fn(), deleteWine: vi.fn(), addWish: vi.fn(async () => ({})) },
}));
vi.mock("react-router-dom", async (importOriginal) => ({ ...(await importOriginal()), useNavigate: () => navigate }));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));
vi.mock("../src/hooks/useWineStats", () => ({ useWineStats: () => ({ stats: null }) }));
vi.mock("../src/hooks/useWishlist", () => ({
  useWishlist: () => ({ wishes: [], addWish: red.addWish, removeWish: vi.fn() }),
  limpiarCacheDeDeseos: vi.fn(),
}));
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), addToast: (...a) => avisos.push(a), removeToast: vi.fn() }),
}));
vi.mock("../src/services/wineSearchApi", () => ({
  getFeaturedWines: async () => [],
  searchWines: red.searchWines,
  invalidarDestacados: vi.fn(),
}));
vi.mock("../src/services/wineApi", async (importOriginal) => ({
  ...(await importOriginal()),
  getWines: red.getWines,
  createWine: red.createWine,
  deleteWine: red.deleteWine,
}));
vi.mock("../src/services/wishApi", () => ({ getWishes: async () => [], deleteWish: vi.fn(), createWish: vi.fn() }));
vi.mock("../src/services/promotionsApi", () => ({ getPromotions: async () => [] }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));
vi.mock("../src/components/ExploreFeed", () => ({ default: () => null }));

const { default: DiscoverPage } = await import("../src/pages/DiscoverPage");
const { olvidarNavegacion } = await import("../src/hooks/useRestaurarScroll");
const { limpiarCacheDeBodega } = await import("../src/utils/bodegaCache");
const { vinosPropiosDe, catalogoSinPropios, estadoEnBodega } = await import("../src/utils/busquedaPropia");

const mio = (_id, name, extra = {}) => ({ _id, name, winery: "Bodega Inventada", varietal: "Malbec", type: "red", quantity: 0, tasted: false, ...extra });
const deCatalogo = (id, name, extra = {}) => ({ id, name, winery: "Otra", varietal: "Malbec", type: "red", ...extra });

const montar = (url = "/") => render(<MemoryRouter initialEntries={[url]}><DiscoverPage /></MemoryRouter>);
const buscar = (texto) => fireEvent.change(screen.getByRole("searchbox"), { target: { value: texto } });
const grupo = async (titulo) => (await screen.findByRole("heading", { level: 2, name: titulo }, { timeout: 3000 })).parentElement;
const nombres = (g) => [...g.querySelectorAll(".wine-result-card__name")].map((n) => n.textContent);

beforeEach(() => {
  olvidarNavegacion();
  avisos.length = 0;
  limpiarCacheDeBodega();
  localStorage.clear();
  navigate.mockReset();
  red.getWines.mockReset().mockResolvedValue([]);
  red.searchWines.mockReset().mockResolvedValue([]);
  red.createWine.mockReset();
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("qué dice cada vino propio", () => {
  it.each([
    [{ quantity: 2, tasted: false }, "2 en stock"],
    [{ quantity: 1, tasted: true }, "1 en stock · Ya lo tomaste"],
    [{ quantity: 0, tasted: true }, "Ya lo tomaste · Sin stock"],
    [{ quantity: 0, tasted: false }, "Sin stock"],
  ])("%o → %s", (wine, texto) => expect(estadoEnBodega(wine)).toBe(texto));
});

describe("qué vinos propios aparecen", () => {
  it("lo que hay en stock va antes que lo tomado, aunque lo tomado sea más reciente", () => {
    const lista = [
      mio("t", "Loma Tomada", { tasted: true, createdAt: "2026-12-20" }),
      mio("s", "Loma Guardada", { quantity: 1, createdAt: "2026-01-01" }),
    ];
    expect(vinosPropiosDe(lista, "loma").map((w) => w._id)).toEqual(["s", "t"]);
  });

  it("sin mirar tildes, y sin texto no devuelve la bodega entera", () => {
    const lista = [mio("a", "Ágata", { varietal: "Torrontés" })];
    expect(vinosPropiosDe(lista, "torrontes")).toHaveLength(1);
    expect(vinosPropiosDe(lista, "  ")).toEqual([]);
    expect(vinosPropiosDe(lista, "··")).toEqual([]);
  });

  it("suma el que el servidor reconoció como tuyo, y no lo repite en el catálogo", () => {
    const lista = [mio("x", "Nombre Distinto")];
    const resultados = [deCatalogo("c1", "Loma", { owned: { id: "x", bottles: 0 } }), deCatalogo("c2", "Loma Dos")];
    const propios = vinosPropiosDe(lista, "loma", resultados);
    expect(propios.map((w) => w._id)).toEqual(["x"]);
    expect(catalogoSinPropios(resultados, propios).map((r) => r.id)).toEqual(["c2"]);
  });
});

describe("Descubrí: buscar", () => {
  it("primero «En tu bodega» y después «En el catálogo», sin repetir el que ya tenés", async () => {
    red.getWines.mockResolvedValue([mio("a", "Loma Ficticia", { quantity: 2 }), mio("b", "Loma Vieja", { tasted: true })]);
    red.searchWines.mockResolvedValue([
      deCatalogo("c1", "Loma Ficticia", { owned: { id: "a", bottles: 2, vintages: [] } }),
      deCatalogo("c2", "Loma Nueva"),
    ]);
    montar();
    buscar("loma");
    // El grupo se vuelve a buscar: mientras carga, el rótulo es el del esqueleto.
    await waitFor(async () => expect(nombres(await grupo("En el catálogo"))).toEqual(["Loma Nueva"]));
    const catalogo = await grupo("En el catálogo");
    const bodega = await grupo("En tu bodega");
    expect(nombres(bodega)).toEqual(["Loma Ficticia", "Loma Vieja"]);
    expect(within(bodega).getByText("2 en stock")).toBeInTheDocument();
    expect(within(bodega).getByText("Ya lo tomaste · Sin stock")).toBeInTheDocument();
    expect(bodega.compareDocumentPosition(catalogo) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("un vino que sólo está en tu bodega aparece y abre tu ficha", async () => {
    red.getWines.mockResolvedValue([mio("a", "Loma Ficticia", { quantity: 1 })]);
    montar();
    buscar("ficticia");
    fireEvent.click(within(await grupo("En tu bodega")).getByRole("button", { name: /Loma Ficticia/ }));
    expect(navigate).toHaveBeenCalledWith("/vino/a", expect.anything());
    await screen.findByText("1 en tu bodega, 0 en el catálogo");
    expect(screen.queryByText(/Sin resultados/)).toBeNull();
  });

  it("muestra tres y el resto a pedido, para no tapar el catálogo", async () => {
    red.getWines.mockResolvedValue(Array.from({ length: 5 }, (_, i) => mio(`m${i}`, `Loma ${i}`, { quantity: 1 })));
    montar();
    buscar("loma");
    const bodega = await grupo("En tu bodega");
    expect(nombres(bodega)).toHaveLength(3);
    fireEvent.click(within(bodega).getByRole("button", { name: "Ver los 5 de tu bodega" }));
    expect(nombres(bodega)).toHaveLength(5);
    expect(within(bodega).getAllByRole("button")[3]).toHaveFocus();
    // Con otra búsqueda vuelve a arrancar corta.
    buscar("lom");
    expect(nombres(await grupo("En tu bodega"))).toHaveLength(3);
  });

  it("si no está en ningún lado, lo dice de los dos", async () => {
    montar();
    buscar("zzz");
    expect(await screen.findByText(/No está en tu bodega ni en el catálogo/, {}, { timeout: 3000 })).toBeInTheDocument();
  });

  it("si falla el catálogo, tus vinos se ven igual", async () => {
    red.getWines.mockResolvedValue([mio("a", "Loma Ficticia", { quantity: 1 })]);
    red.searchWines.mockRejectedValue(new Error("red"));
    montar();
    buscar("loma");
    expect(await screen.findByText("No se pudo buscar en el catálogo", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(nombres(await grupo("En tu bodega"))).toEqual(["Loma Ficticia"]);
  });

  it("si falla tu bodega, lo dice y no afirma que el vino no esté", async () => {
    red.getWines.mockRejectedValue(new Error("red"));
    montar();
    buscar("loma");
    expect(await screen.findByText("No se pudo revisar tu bodega", {}, { timeout: 3000 })).toBeInTheDocument();
    expect(await screen.findByText(/Sin resultados/, {}, { timeout: 3000 })).toBeInTheDocument();
    expect(screen.queryByText(/No está en tu bodega/)).toBeNull();
  });

  it("si falla tu bodega, lo que el catálogo reconoce como tuyo se dice, abre tu ficha y no ofrece agregarlo", async () => {
    red.getWines.mockRejectedValue(new Error("red"));
    red.searchWines.mockResolvedValue([deCatalogo("c", "Loma", { owned: { id: "a", ids: ["a"], bottles: 0, tasted: true, vintages: [] } })]);
    montar();
    buscar("loma");
    const catalogo = await grupo("En el catálogo");
    expect(await within(catalogo).findByText("Ya lo tomaste · Sin stock")).toBeInTheDocument();
    expect(within(catalogo).queryByRole("button", { name: "Agregar" })).toBeNull();
    fireEvent.click(within(catalogo).getByRole("button", { name: "Ver Loma en mi bodega" }));
    expect(navigate).toHaveBeenCalledWith("/vino/a");
  });

  it("el catálogo espera a tu bodega: no se adelanta ni dice que no hay nada", async () => {
    let llegar;
    red.getWines.mockImplementation(() => new Promise((ok) => (llegar = ok)));
    red.searchWines.mockResolvedValue([deCatalogo("c", "Loma Nueva")]);
    montar();
    buscar("loma");
    await waitFor(() => expect(red.searchWines).toHaveBeenCalled());
    await act(async () => {});
    expect(screen.queryByText("Loma Nueva")).toBeNull();
    expect(screen.queryByText(/Sin resultados/)).toBeNull();
    await act(async () => llegar([mio("a", "Loma Ficticia", { quantity: 1 })]));
    expect(nombres(await grupo("En tu bodega"))).toEqual(["Loma Ficticia"]);
    expect(nombres(await grupo("En el catálogo"))).toEqual(["Loma Nueva"]);
  });

  it("el corazón de un resultado lo guarda en Favoritos", async () => {
    red.searchWines.mockResolvedValue([deCatalogo("c", "Loma Nueva")]);
    montar();
    buscar("loma");
    fireEvent.click(await screen.findByRole("button", { name: "Guardar en Favoritos: Loma Nueva" }));
    await waitFor(() => expect(red.addWish).toHaveBeenCalledWith(expect.objectContaining({ name: "Loma Nueva", source: "search" })));
  });

  it("sumar botellas a uno que ya tenías lo deja en «En tu bodega», con la cantidad nueva", async () => {
    let cantidad = 1;
    red.getWines.mockImplementation(async () => [mio("w", "Loma Ficticia", { quantity: cantidad })]);
    red.searchWines.mockResolvedValue([deCatalogo("c", "Loma Ficticia")]);
    red.createWine.mockImplementation(async () => {
      cantidad = 2;
      return { wine: mio("w", "Loma Ficticia", { quantity: 2 }), merged: true, added: 1 };
    });
    montar();
    buscar("loma");
    fireEvent.click(await screen.findByRole("button", { name: "Agregar" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Guardar" }));
    expect(await within(await grupo("En tu bodega")).findByText("2 en stock")).toBeInTheDocument();
  });

  it("un enlace con ?q= abre con esa búsqueda", async () => {
    red.getWines.mockResolvedValue([mio("a", "Loma Ficticia", { quantity: 1 })]);
    montar("/?q=loma");
    expect(nombres(await grupo("En tu bodega"))).toEqual(["Loma Ficticia"]);
  });

  it("si fallan los dos, un solo aviso que reintenta todo", async () => {
    red.getWines.mockRejectedValue(new Error("red"));
    red.searchWines.mockRejectedValue(new Error("red"));
    montar();
    buscar("loma");
    await screen.findByText("No se pudo completar la búsqueda", {}, { timeout: 3000 });
    red.getWines.mockResolvedValue([mio("a", "Loma Ficticia", { quantity: 1 })]);
    red.searchWines.mockResolvedValue([deCatalogo("c", "Loma Nueva")]);
    fireEvent.click(screen.getByRole("button", { name: /reintentar/i }));
    expect(nombres(await grupo("En tu bodega"))).toEqual(["Loma Ficticia"]);
    await waitFor(async () => expect(nombres(await grupo("En el catálogo"))).toEqual(["Loma Nueva"]));
  });

  it("una respuesta vieja que llega tarde no pisa a la nueva", async () => {
    const pendientes = {};
    red.searchWines.mockImplementation((q) => new Promise((ok) => (pendientes[q] = ok)));
    montar();
    buscar("vieja");
    await waitFor(() => expect(pendientes.vieja).toBeTruthy(), { timeout: 2000 });
    buscar("nueva");
    await waitFor(() => expect(pendientes.nueva).toBeTruthy(), { timeout: 2000 });
    await act(async () => pendientes.nueva([deCatalogo("n", "Vino Nuevo")]));
    await act(async () => pendientes.vieja([deCatalogo("v", "Vino Viejo")]));
    expect(nombres(await grupo("En el catálogo"))).toEqual(["Vino Nuevo"]);
  });

  it("no baja la bodega hasta que se busca", async () => {
    montar();
    await act(async () => {});
    expect(red.getWines).not.toHaveBeenCalled();
    buscar("loma");
    await waitFor(() => expect(red.getWines).toHaveBeenCalledTimes(1));
  });

  it("con una búsqueda aproximada aparecen todas las cosechas que el servidor reconoció", () => {
    const lista = [mio("v19", "Loma", { vintage: 2019, quantity: 3 }), mio("v21", "Loma", { vintage: 2021, quantity: 1 })];
    const resultados = [deCatalogo("c", "Loma", { owned: { id: "v21", ids: ["v19", "v21"], bottles: 4 } })];
    const propios = vinosPropiosDe(lista, "lomma", resultados);
    expect(propios.map((w) => w._id).sort()).toEqual(["v19", "v21"]);
    expect(catalogoSinPropios(resultados, propios)).toEqual([]);
  });

  it("al volver a la pantalla recuerda la búsqueda", async () => {
    red.getWines.mockResolvedValue([mio("a", "Loma Ficticia", { quantity: 1 })]);
    montar();
    buscar("loma");
    await grupo("En tu bodega");
    cleanup();
    montar();
    expect(screen.getByRole("searchbox")).toHaveValue("loma");
    expect(nombres(await grupo("En tu bodega"))).toEqual(["Loma Ficticia"]);
  });

  it("lo agregado pasa a «En tu bodega» en la búsqueda siguiente, y «Deshacer» lo devuelve al catálogo", async () => {
    let guardado = false;
    const nuevo = mio("w", "Loma Nueva", { quantity: 1 });
    red.getWines.mockImplementation(async () => (guardado ? [nuevo] : []));
    red.searchWines.mockImplementation(async () => [
      deCatalogo("c", "Loma Nueva", guardado ? { owned: { id: "w", ids: ["w"], bottles: 1 } } : {}),
    ]);
    red.createWine.mockImplementation(async () => {
      guardado = true;
      return { wine: nuevo, merged: false };
    });
    red.deleteWine.mockImplementation(async () => {
      guardado = false;
    });
    montar();
    buscar("loma");
    fireEvent.click(within(await grupo("En el catálogo")).getByRole("button", { name: "Agregar" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Guardar" }));
    await screen.findByText("1 agregada");
    await waitFor(() => expect(red.getWines).toHaveBeenCalledTimes(2));
    expect(screen.queryByRole("heading", { name: "En tu bodega" })).toBeNull();

    buscar("loma nueva");
    await waitFor(() => expect(red.searchWines).toHaveBeenCalledWith("loma nueva"));
    expect(nombres(await grupo("En tu bodega"))).toEqual(["Loma Nueva"]);
    await waitFor(() => expect(screen.queryByRole("heading", { name: "En el catálogo" })).toBeNull());

    await act(async () => avisos[0][3].onClick());
    await waitFor(async () =>
      expect(within(await grupo("En el catálogo")).getByRole("button", { name: "Agregar" })).toBeInTheDocument()
    );
    expect(screen.queryByRole("heading", { name: "En tu bodega" })).toBeNull();
  });

  it("agregar desde el catálogo deja la fila en su lugar, con lo que sumaste", async () => {
    red.searchWines.mockResolvedValue([deCatalogo("c", "Loma Nueva")]);
    red.createWine.mockResolvedValue({ wine: { _id: "w", name: "Loma Nueva", quantity: 1 }, merged: false });
    montar();
    buscar("loma");
    fireEvent.click(within(await grupo("En el catálogo")).getByRole("button", { name: "Agregar" }));
    const hoja = await screen.findByRole("dialog");
    fireEvent.click(within(hoja).getByRole("button", { name: "Guardar" }));
    expect(await screen.findByText("1 agregada")).toBeInTheDocument();
  });
});

describe("el campo", () => {
  it("la ✕ borra y deja el foco en el campo; Escape también borra", async () => {
    montar();
    buscar("loma");
    fireEvent.click(screen.getByRole("button", { name: "Limpiar búsqueda" }));
    const campo = screen.getByRole("searchbox");
    expect(campo).toHaveValue("");
    expect(campo).toHaveFocus();
    buscar("loma");
    fireEvent.keyDown(campo, { key: "Escape" });
    expect(campo).toHaveValue("");
  });
});
