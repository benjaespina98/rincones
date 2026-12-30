import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * La recomendación de Descubrí es SÓLO de vinos con foto de botella confiable: un vino sin foto no se recomienda.
 * Si ninguno la tiene, la sección dice que no hay recomendaciones ahora (nunca muestra uno sin foto).
 */
const { featured, navigate, deseos } = vi.hoisted(() => ({
  featured: { lista: [], llamadas: [] },
  navigate: vi.fn(),
  deseos: { wishes: [], addWish: vi.fn(async () => ({})), removeWish: vi.fn(async () => ({})) },
}));

vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal()),
  useNavigate: () => navigate,
}));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => ({ user: { id: "u-qa", name: "QA", email: "qa@x.com" } }) }));
vi.mock("../src/hooks/useWineStats", () => ({ useWineStats: () => ({ stats: { totals: { total: 5, stock: 0 } } }) }));
vi.mock("../src/hooks/useWishlist", () => ({ useWishlist: () => deseos }));
vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn(), addToast: vi.fn(), removeToast: vi.fn() }),
}));
vi.mock("../src/services/wineSearchApi", () => ({
  getFeaturedWines: (...args) => {
    featured.llamadas.push(args);
    return Promise.resolve(featured.lista);
  },
  searchWines: () => Promise.resolve([]),
}));
vi.mock("../src/services/promotionsApi", () => ({ getPromotions: () => Promise.resolve([]) }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));
vi.mock("../src/components/CellarReady", () => ({ default: () => null }));
vi.mock("../src/components/WineShops", () => ({ default: () => null }));
vi.mock("../src/components/FeaturedEvent", () => ({ default: () => null }));
vi.mock("../src/components/ExploreFeed", () => ({ default: () => null }));

const { default: DiscoverPage } = await import("../src/pages/DiscoverPage");
const { olvidarNavegacion } = await import("../src/hooks/useRestaurarScroll");

const FOTO = (n) => `https://res.cloudinary.com/x/image/upload/${n}.jpg`;
const vino = (id, image = FOTO(id)) => ({ id, name: `Vino ${id}`, winery: "Bodega", varietal: "Malbec", type: "red", region: "Mendoza", image, fotoConfiable: Boolean(image) });

/* La precarga de la foto (Image aparte) no existe en jsdom: se simula. Por defecto "carga" al asignar
   el src; con `imagenes.modo = "nunca"` no responde, para ver el esqueleto y el tope de espera (1,5 s);
   con "manual" la prueba decide cuándo carga (`imagenes.pendientes`). */
const imagenes = { modo: "carga", pendientes: [] };
class ImagenFalsa {
  set src(valor) {
    this._src = valor;
    if (imagenes.modo === "manual") imagenes.pendientes.push(this);
    if (imagenes.modo === "carga") setTimeout(() => this.onload?.(), 0);
    else if (imagenes.modo === "error") setTimeout(() => this.onerror?.(), 0);
  }
  get src() {
    return this._src;
  }
}

beforeEach(() => {
  olvidarNavegacion();
  imagenes.modo = "carga";
  imagenes.pendientes = [];
  vi.stubGlobal("Image", ImagenFalsa);
  navigate.mockReset();
  featured.llamadas = [];
  deseos.wishes = [];
  deseos.addWish.mockClear();
  deseos.removeWish.mockClear();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  vi.useRealTimers();
  cleanup();
  vi.unstubAllGlobals();
});

const montar = async (lista) => {
  featured.lista = lista;
  render(
    <MemoryRouter>
      <DiscoverPage />
    </MemoryRouter>
  );
};

const nombreRecomendado = async () => (await screen.findByRole("heading", { level: 2, name: /^Vino [a-z]$/ }, { timeout: 4000 })).textContent;

describe("Descubrí: recomienda sólo con foto", () => {
  it("nunca entra por uno sin foto aunque haya otros en el set (repetido: el sorteo es al azar)", async () => {
    for (let i = 0; i < 8; i += 1) {
      cleanup();
      await montar([vino("a", ""), vino("b", FOTO("b")), vino("c", FOTO("c")), vino("d", FOTO("d")), vino("e", "  ")]);
      const nombre = await nombreRecomendado();
      expect(["Vino b", "Vino c", "Vino d"]).toContain(nombre);
    }
  }, 20000);

  it("sin ningún vino con foto no recomienda ninguno: dice que no hay, sin pedir una foto", async () => {
    await montar([vino("a", ""), vino("b", "")]);
    expect(await screen.findByText(/no hay recomendaciones ahora/i)).toBeInTheDocument();
    expect(screen.queryByRole("heading", { level: 2, name: /^Vino [a-z]$/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Sumá una foto" })).toBeNull();
  });

  it("'Ver otro' recorre los vinos del set, sin repetir el mismo seguido", async () => {
    await montar([vino("a"), vino("b", FOTO("b")), vino("c", FOTO("c"))]);
    let actual = await nombreRecomendado();
    const vistos = new Set([actual]);
    for (let i = 0; i < 6; i += 1) {
      fireEvent.click(screen.getByRole("button", { name: /ver otro/i }));
      const siguiente = await waitFor(() => {
        const n = screen.getByRole("heading", { level: 2, name: /^Vino [a-z]$/ }).textContent;
        expect(n).not.toBe(actual);
        return n;
      });
      vistos.add(siguiente);
      actual = siguiente;
    }
    expect(vistos.size).toBeGreaterThan(1);
  });

  it("con un solo vino no hay 'Ver otro'", async () => {
    await montar([vino("a")]);
    expect(await nombreRecomendado()).toBe("Vino a");
    expect(screen.queryByRole("button", { name: /ver otro/i })).toBeNull();
  });

  it("si el set viene vacío dice que no hay recomendaciones ahora", async () => {
    await montar([]);
    expect(await screen.findByText(/no hay recomendaciones ahora/i)).toBeInTheDocument();
  });
});

describe("Descubrí: la tarjeta aparece entera (espera la foto, con tope de 1,5 s)", () => {
  const esqueleto = () => screen.queryByRole("status", { name: /cargando la recomendación/i });
  const titulo = () => screen.queryByRole("heading", { level: 2, name: /^Vino [a-z]$/ });
  const avanzar = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

  it("con una foto que nunca carga sigue el esqueleto hasta 1499 ms y a los 1500 aparece la tarjeta", async () => {
    vi.useFakeTimers();
    imagenes.modo = "nunca";
    await montar([vino("b", FOTO("b")), vino("c", FOTO("c"))]);
    await avanzar(1499);
    expect(esqueleto()).not.toBeNull();
    expect(titulo()).toBeNull();
    await avanzar(1);
    expect(esqueleto()).toBeNull();
    expect(["Vino b", "Vino c"]).toContain(titulo()?.textContent);
  });

  it("si la foto carga antes del tope, la tarjeta aparece recién en ese momento (no antes)", async () => {
    vi.useFakeTimers();
    imagenes.modo = "manual";
    await montar([vino("b", FOTO("b"))]);
    await avanzar(300);
    expect(esqueleto()).not.toBeNull();
    expect(titulo()).toBeNull();
    expect(imagenes.pendientes.length).toBeGreaterThan(0);
    await act(async () => { imagenes.pendientes[0].onload(); });
    await avanzar(0);
    expect(esqueleto()).toBeNull();
    expect(titulo()?.textContent).toBe("Vino b");
  });

  it("si la foto falla, la tarjeta sale igual sin esperar el tope", async () => {
    imagenes.modo = "error";
    await montar([vino("b", FOTO("b"))]);
    expect(await nombreRecomendado()).toBe("Vino b");
  });

  it("un vino cuya foto el servidor no marca como confiable no se recomienda", async () => {
    await montar([{ ...vino("b", FOTO("b")), fotoConfiable: false }]);
    expect(await screen.findByText(/no hay recomendaciones ahora/i)).toBeInTheDocument();
    expect(document.querySelector(".spotlight__art")).toBeNull();
  });

  it("muestra la foto real cuando es confiable (una buena foto de vino del pool)", async () => {
    await montar([{ ...vino("b", FOTO("b")), fotoConfiable: true }]);
    await nombreRecomendado();
    const img = document.querySelector(".spotlight__art img");
    expect(img).not.toBeNull();
    expect(img.getAttribute("src")).toBe(FOTO("b"));
  });

  it("una foto marcada confiable pero sin imagen tampoco se recomienda", async () => {
    await montar([{ ...vino("b", ""), fotoConfiable: true }]);
    expect(await screen.findByText(/no hay recomendaciones ahora/i)).toBeInTheDocument();
  });

  it("el esqueleto sólo está mientras llegan los datos", async () => {
    await montar([vino("a")]);
    expect(screen.getByRole("status", { name: /cargando la recomendación/i })).toBeInTheDocument();
    await nombreRecomendado();
    expect(screen.queryByRole("status", { name: /cargando la recomendación/i })).toBeNull();
  });

  it("sin rótulo ni maridaje, con «Guardar» como única acción primaria", async () => {
    await montar([vino("b", FOTO("b"))]);
    await nombreRecomendado();
    expect(document.querySelector(".spotlight__eyebrow, .spotlight__pairing")).toBeNull();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeInTheDocument();
    expect(screen.queryByText(/quiero probar/i)).toBeNull();
  });
});

describe("Descubrí: Guardar", () => {
  it("agrega a Favoritos el vino que se está viendo", async () => {
    await montar([vino("b")]);
    await nombreRecomendado();
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(deseos.addWish).toHaveBeenCalledTimes(1));
    expect(deseos.addWish.mock.calls[0][0]).toMatchObject({ name: "Vino b", winery: "Bodega", image: FOTO("b") });
    expect(deseos.removeWish).not.toHaveBeenCalled();
  });

  it("si ya está dice «Guardado», y tocarlo lo saca", async () => {
    deseos.wishes = [{ _id: "d9", name: "Vino b", winery: "Bodega", varietal: "Malbec" }];
    await montar([vino("b")]);
    await nombreRecomendado();
    fireEvent.click(screen.getByRole("button", { name: "Guardado" }));
    await waitFor(() => expect(deseos.removeWish).toHaveBeenCalledWith("d9"));
    expect(deseos.addWish).not.toHaveBeenCalled();
  });
});

describe("Descubrí: buscar por uva", () => {
  it("los atajos aparecen al enfocar el buscador vacío y se van al escribir", async () => {
    await montar([vino("b")]);
    await nombreRecomendado();
    const grupo = () => screen.queryByRole("group", { name: "Buscar por uva" });
    expect(grupo()).toBeNull();
    const campo = screen.getByRole("searchbox");
    fireEvent.focus(campo);
    expect(grupo()).not.toBeNull();
    fireEvent.change(campo, { target: { value: "mal" } });
    expect(grupo()).toBeNull();
  });
});

describe("Descubrí: el set de la tarjeta es de una persona", () => {
  it("lo pide con el id de quien está usando la app, para que el caché no se mezcle entre personas", async () => {
    await montar([vino("a")]);
    await nombreRecomendado();
    expect(featured.llamadas.length).toBeGreaterThanOrEqual(1);
    expect(featured.llamadas.every((args) => args[0] === "u-qa")).toBe(true);
  });
});

describe("Descubrí: la recomendación no se justifica", () => {
  it.each([
    ["afinidad", { modo: "afinidad", coincidencia: 92, razones: ["Como tomás Malbec, te recomiendo este vino"], motivos: ["Tomaste Malbec"] }],
    ["descubrimiento", { modo: "descubrimiento", coincidencia: null, razones: [], motivos: ["Sumá tu primer Tannat"] }],
    ["un set viejo, sin motivos", { modo: "afinidad", coincidencia: 92, razones: ["Tomás Malbec (3 en tu bodega)"] }],
  ])("%s: ni motivos ni porcentaje, aunque el server los mande", async (_caso, motivo) => {
    await montar([{ ...vino("a"), motivo }]);
    expect(await nombreRecomendado()).toBe("Vino a");
    const tarjeta = document.querySelector(".spotlight").textContent;
    expect(tarjeta).toMatch(/Bodega/);
    expect(tarjeta).not.toMatch(/92|%|Tomaste|Tomás|Como tomás|primer Tannat/);
  });
});
