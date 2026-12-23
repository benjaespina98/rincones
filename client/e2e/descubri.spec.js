import { test, expect } from "@playwright/test";
import { API, con, crearUsuarioListo, entrar } from "./helpers";

// La recomendación de Descubrí: que no se justifique, que no use fotos ajenas ni porcentaje, que se pueda guardar, y que el segundo
// arranque no espere a la API (el set es estable todo el día y se guarda en el dispositivo).
const LENTA_MS = 2500;

const prepararConHistorial = async (request) => {
  const u = await crearUsuarioListo(request, "desc");
  for (const [i, nombre] of ["Uno", "Dos", "Tres", "Cuatro"].entries()) {
    const r = await request.post(`${API}/wines`, {
      ...con(u.token),
      data: { name: `Malbec ${nombre}`, winery: `Bodega ${nombre}`, varietal: "Malbec", type: "red", region: "Mendoza", quantity: 1, rating: i % 2 ? 4 : 5 },
    });
    const id = (await r.json()).data._id;
    await request.patch(`${API}/wines/${id}/stock`, { ...con(u.token), data: { delta: -1, markTasted: true } });
  }
  return u;
};

test("la recomendación va sin motivos, porcentaje ni foto de otra persona, y se guarda y se saca de un toque", async ({ page, request }) => {
  const u = await prepararConHistorial(request);
  // Respuesta fija de la API: lo que se prueba es cómo se dibuja, no qué vino elige el servidor ese día.
  // Sólo se recomienda con foto confiable (la del catálogo, no la que subió una persona: eso lo marca el server).
  await page.route("https://res.cloudinary.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="30"/>',
    })
  );
  await page.route("**/api/catalog/featured", (route) =>
    route.fulfill({
      json: {
        data: [
          {
            id: "e2e-ajena",
            name: "Foto de Otra Persona",
            winery: "Bodega Ajena",
            varietal: "Malbec",
            type: "red",
            image: "https://res.cloudinary.com/x/image/upload/foto-ajena.jpg",
            fotoConfiable: false,
          },
          {
            id: "e2e-1",
            name: "Otro Loco Más",
            winery: "Mosquita Muerta Wines",
            varietal: "Malbec",
            type: "red",
            region: "Valle de Uco, Mendoza",
            image: "https://res.cloudinary.com/x/image/upload/foto-del-catalogo.jpg",
            fotoConfiable: true,
            motivo: {
              modo: "afinidad",
              coincidencia: 99,
              razones: ["Como tomaste Malbec, te recomiendo este vino"],
              motivos: ["Tomaste Malbec", "Región que tomás seguido: Mendoza"],
            },
          },
        ],
      },
    })
  );
  await entrar(page, u);
  await page.goto("/");
  const tarjeta = page.locator(".spotlight").first();
  await expect(tarjeta.locator(".spotlight__name")).toHaveText("Otro Loco Más");

  expect(await tarjeta.innerText(), "los motivos no se muestran").not.toMatch(/Tomaste|Como tomaste|Región que/);
  expect(await tarjeta.innerText(), "ningún porcentaje de coincidencia").not.toMatch(/[0-9]+ ?%/);
  await expect(tarjeta.locator(".spotlight__art img")).toHaveAttribute("src", /foto-del-catalogo/);
  await expect(page.locator('img[src*="foto-ajena"]'), "la foto ajena no se muestra").toHaveCount(0);
  await expect(page.getByText("Foto de Otra Persona"), "sin foto confiable no se recomienda").toHaveCount(0);

  await tarjeta.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(tarjeta.getByRole("button", { name: "Guardado" })).toBeVisible();
  await tarjeta.getByRole("button", { name: "Guardado" }).click();
  await expect(tarjeta.getByRole("button", { name: "Guardar", exact: true })).toBeVisible();
});

test("un arranque en frío pinta la tarjeta sin volver a pedirla a la API", async ({ page, request, context }) => {
  const u = await prepararConHistorial(request);
  // La API tarda: si el arranque en frío la esperara, la tarjeta no aparecería hasta pasados LENTA_MS.
  await context.route("**/api/catalog/featured", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, LENTA_MS));
    // Respuesta fija: en una base vacía (la del CI) no hay ninguna foto confiable y no habría qué recomendar.
    await route.fulfill({
      json: {
        data: [
          {
            id: "e2e-frio",
            name: "Vino en frío",
            winery: "E2E",
            varietal: "Malbec",
            type: "red",
            image: "https://res.cloudinary.com/x/image/upload/frio.jpg",
            fotoConfiable: true,
          },
        ],
      },
    });
  });
  await context.route("https://res.cloudinary.com/**", (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="10" height="20"/>',
    })
  );
  await entrar(page, u);

  // Primer arranque: pide el set a la API (lenta) y lo guarda en el dispositivo.
  await page.goto("/");
  await expect(page.locator(".spotlight .spotlight__name").first()).toBeVisible({ timeout: 20000 });
  await expect
    .poll(() => page.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("rincones_featured")).length))
    .toBe(1);

  // Arranque en frío de verdad: una página NUEVA del mismo contexto comparte el localStorage pero no la
  // sessionStorage ni la memoria, como abrir la app otra vez. (Un reload conserva la sessionStorage y no prueba esto.)
  const fria = await context.newPage();
  const pedidos = [];
  fria.on("request", (r) => r.url().includes("/api/catalog/featured") && pedidos.push(r.url()));
  await fria.goto("/");
  await expect(fria.locator(".spotlight .spotlight__name").first()).toBeVisible({ timeout: 20000 });
  expect(pedidos, "el arranque en frío no pidió el set a la API").toEqual([]);
  await expect(fria.locator(".spotlight--skeleton")).toHaveCount(0);
});
