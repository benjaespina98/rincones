import { test, expect } from "@playwright/test";
import { API, con, crearUsuarioListo, entrar } from "./helpers";

// Agregar en el teléfono: la captura tapa toda la pantalla y la revisión deja Guardar a mano sin tapar los campos.
test.use({ viewport: { width: 393, height: 740 }, hasTouch: true, isMobile: true });

test("a mano, «Ya lo tomé» con puntaje: se guarda sin botellas y con sus estrellas", async ({ page, request }) => {
  const u = await crearUsuarioListo(request, "agr");
  await entrar(page, u);
  await page.goto("/agregar");
  const captura = page.locator(".label-scanner");
  await expect(captura).toBeVisible();
  expect(await captura.evaluate((e) => [e.offsetWidth, e.offsetHeight])).toEqual([393, 740]);
  await page.getByRole("button", { name: "Cargar a mano" }).tap();

  await page.getByPlaceholder("Lo que dice grande").fill("Malbec E2E");
  await page.getByRole("button", { name: "Ya lo tomé" }).tap();
  await page.getByRole("button", { name: "4 estrellas" }).tap();

  // La barra de Guardar está a la vista, y al llegar al final del todo no tapa la última acción.
  const guardar = page.getByRole("button", { name: "Guardar", exact: true });
  await expect(guardar).toBeInViewport({ ratio: 1 });
  const ultima = page.getByRole("button", { name: "Cancelar" });
  await ultima.scrollIntoViewIfNeeded();
  await page.locator(".app-content").evaluate((e) => e.scrollTo(0, e.scrollHeight));
  const [a, b] = await Promise.all([ultima.boundingBox(), page.locator(".scan-review__bar").boundingBox()]);
  expect(a.y + a.height).toBeLessThanOrEqual(b.y + 1);

  await guardar.tap();
  await expect(page.getByText(/anotado como ya tomado/)).toBeVisible();
  const vinos = (await (await request.get(`${API}/wines`, con(u.token))).json()).data;
  const guardado = (vinos.wines || vinos).find((w) => w.name === "Malbec E2E");
  expect(guardado).toMatchObject({ quantity: 0, tasted: true, rating: 4 });
});
