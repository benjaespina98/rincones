import { test, expect } from "@playwright/test";
import { API, con, crearUsuarioListo, entrar } from "./helpers";

// El layout de escritorio, medido. Cada aserción es algo que se veía mal en 1440px:
// no depende de un screenshot sino de cajas.
const VINOS = [
  { name: "Gran Reserva Malbec", winery: "Bodega del Valle", varietal: "Malbec", type: "red", quantity: 3, vintage: 2019, rating: 4.5 },
  { name: "Chardonnay de Altura", winery: "Finca Alta", varietal: "Chardonnay", type: "white", quantity: 2 },
  { name: "Rosado Joven", winery: "Casa Rosa", varietal: "Malbec", type: "rosé", quantity: 1 },
];

const caja = (page, selector) =>
  page.locator(selector).first().evaluate((el) => {
    const b = el.getBoundingClientRect();
    return { left: b.left, top: b.top, width: b.width, height: b.height };
  });

// Las filas entran con una animación escalonada (transform): medir antes de que termine da posiciones
// distintas para tarjetas que en reposo están en la misma hilera.
const esperarAnimaciones = (page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));

const preparar = async (request, page) => {
  const u = await crearUsuarioListo(request, "lay");
  const ids = [];
  for (const v of VINOS) ids.push((await (await request.post(`${API}/wines`, { ...con(u.token), data: v })).json()).data._id);
  await request.patch(`${API}/wines/${ids[0]}/stock`, { ...con(u.token), data: { delta: -1, markTasted: true } });
  await entrar(page, u);
  return ids;
};

test.describe("escritorio 1440", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("la ficha alinea el póster con la columna de datos y respeta el margen lateral", async ({ page, request }) => {
    const ids = await preparar(request, page);
    await page.goto(`/vino/${ids[0]}`);
    await page.locator(".wine-detail-body").waitFor();
    const hero = await caja(page, ".ficha-foto");
    const cuerpo = await caja(page, ".wine-detail-body");
    expect(Math.abs(hero.top - cuerpo.top), "el póster arranca a la altura de los datos").toBeLessThanOrEqual(8);
    expect(hero.left, "no pega al sidebar").toBeGreaterThanOrEqual(208 + 16);
    expect(cuerpo.left + cuerpo.width, "no llega al borde derecho").toBeLessThanOrEqual(1440 - 16);
  });

  test("Mi Bodega: las filas miden lo mismo, y en fotos una hilera tiene varias del mismo alto", async ({ page, request }) => {
    await preparar(request, page);
    await page.goto("/bodega");
    await page.locator(".wine-row").first().waitFor();
    await esperarAnimaciones(page);
    const filas = () =>
      page.locator(".wines-list .wine-row").evaluateAll((els) =>
        els.map((e) => { const b = e.getBoundingClientRect(); return { top: Math.round(b.top), h: Math.round(b.height) }; })
      );
    const lista = await filas();
    expect(lista.length).toBeGreaterThanOrEqual(2);
    // En lista van en dos columnas, todas del mismo alto.
    expect(lista[1].top, "dos por renglón").toBe(lista[0].top);
    expect(new Set(lista.map((f) => f.h)).size, "misma altura en la lista").toBe(1);

    await page.getByRole("button", { name: "Ver como fotos" }).click();
    await esperarAnimaciones(page);
    const fotos = await filas();
    const hilera = fotos.filter((f) => f.top === fotos[0].top);
    expect(hilera.length).toBeGreaterThanOrEqual(2);
    expect(new Set(hilera.map((f) => f.h)).size, "misma altura en la hilera").toBe(1);
  });

  test("Cuenta: arranca en el mismo margen que las demás pantallas", async ({ page, request }) => {
    await preparar(request, page);
    await page.goto("/");
    const comun = (await caja(page, ".discover-page input[type=search]")).left;
    await page.goto("/perfil");
    await page.locator(".cuenta__cabeza").waitFor();
    await esperarAnimaciones(page);
    expect(Math.abs((await caja(page, ".cuenta__avatar")).left - comun)).toBeLessThanOrEqual(24);
  });

  test("Descubrí no repite la marca que ya está en el sidebar, pero conserva su h1", async ({ page, request }) => {
    await preparar(request, page);
    await page.goto("/");
    await expect(page.locator("main h1")).toHaveCount(1);
    expect((await caja(page, "main h1")).width).toBeLessThanOrEqual(1);
  });
});

test.describe("escritorio 1920", () => {
  test.use({ viewport: { width: 1920, height: 900 } });

  test("el botón de volver queda sobre el borde de la columna, no a 160px de ella", async ({ page, request }) => {
    const ids = await preparar(request, page);
    await page.goto(`/vino/${ids[0]}`);
    await page.locator(".ficha-foto").waitFor();
    const volver = await caja(page, ".app-topbar__nav-btn");
    const hero = await caja(page, ".ficha-foto");
    expect(Math.abs(volver.left - hero.left)).toBeLessThanOrEqual(24);
  });
});

test.describe("escritorio 1440, bordes", () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test("el botón de volver queda sobre el borde del contenido también a 1440px", async ({ page, request }) => {
    const ids = await preparar(request, page);
    await page.goto(`/vino/${ids[0]}`);
    await page.locator(".ficha-foto").waitFor();
    const volver = await caja(page, ".app-topbar__nav-btn");
    const hero = await caja(page, ".ficha-foto");
    expect(Math.abs(volver.left - hero.left)).toBeLessThanOrEqual(24);
  });

  test("abrir la hoja de la cantidad no mueve la lista", async ({ page, request }) => {
    await preparar(request, page);
    await page.goto("/bodega");
    await page.locator(".wines-list .wine-row").nth(1).waitFor();
    await esperarAnimaciones(page);
    const cajas = () =>
      page.locator(".wines-list .wine-row").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    const antes = await cajas();
    await page.locator(".wine-row__qty").first().click();
    await page.getByRole("dialog").waitFor();
    expect(await cajas()).toEqual(antes);
  });
});
