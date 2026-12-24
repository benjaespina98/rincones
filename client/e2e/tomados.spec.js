import { test, expect } from "@playwright/test";
import { API, con, crearUsuarioListo, entrar } from "./helpers";

const crearVinoTomado = async (request, u, nombre) => {
  const id = (
    await (
      await request.post(`${API}/wines`, {
        ...con(u.token),
        data: { name: nombre, winery: "E2E", varietal: "Malbec", quantity: 1 },
      })
    ).json()
  ).data._id;
  await request.patch(`${API}/wines/${id}/stock`, { ...con(u.token), data: { delta: -1, markTasted: true } });
  return id;
};

const leer = async (request, u, id) => (await (await request.get(`${API}/wines/${id}`, con(u.token))).json()).data;

test("un vino tomado que volvés a comprar y tomás sigue en Tomados y cuenta dos veces", async ({ page, request }) => {
  const u = await crearUsuarioListo(request, "tom");
  const id = await crearVinoTomado(request, u, "Tomado Uno");
  await entrar(page, u);
  await page.goto("/bodega?vista=probados");
  const enTomados = page.locator(".wine-row__main", { hasText: "Tomado Uno" }).first();
  await enTomados.click();

  // Punto de partida: tomado una vez y sin botellas.
  await expect(page.locator(".opinion__cuando")).toHaveText("hoy");
  await page.getByRole("button", { name: "Volví a comprarlo" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Agregar" }).click();
  await expect(page.getByText("Sumaste una botella")).toBeVisible();
  await expect.poll(async () => (await leer(request, u, id)).quantity).toBe(1);

  // Comprar no lo saca de Tomados.
  await page.goto("/bodega?vista=probados");
  await expect(enTomados).toBeVisible();

  // La última botella: un toque, sin segundo diálogo. El aviso dice a dónde pasa y ofrece Puntuar y Deshacer.
  await page.goto("/bodega?vista=instock");
  await page.getByRole("button", { name: /^1 botella de/ }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Tomé una" }).click();
  await expect(page.getByText("Tomaste la última. Está en Tomados.")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Puntuar" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Deshacer" })).toBeVisible();

  await page.goto(`/vino/${id}`);
  await expect(page.locator(".opinion__cuando")).toHaveText("2 veces · hoy");
  const w = await leer(request, u, id);
  expect(w.tasted).toBe(true);
  expect(w.consumptionCount).toBe(2);
  expect(w.quantity).toBe(0);
  expect(w.lots).toHaveLength(2);
});

test("sacar de Tomados un vino que abriste pide confirmación; dejarlo no cambia nada", async ({ page, request }) => {
  const u = await crearUsuarioListo(request, "chip");
  const id = await crearVinoTomado(request, u, "Chip Uno");
  await request.patch(`${API}/wines/${id}/stock`, { ...con(u.token), data: { delta: 2 } });
  await entrar(page, u);
  await page.goto(`/vino/${id}`);
  const sacar = async () => {
    await page.getByRole("button", { name: "Más acciones" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "Sacar de Tomados" }).click();
  };

  await sacar();
  const modal = page.getByRole("dialog");
  await expect(modal).toContainText("¿Sacarlo de Tomados?");
  await expect(modal).toContainText("Lo abriste 1 vez");
  await modal.getByRole("button", { name: "Dejarlo" }).click();
  expect((await leer(request, u, id)).tasted).toBe(true);

  await sacar();
  await page.getByRole("dialog").getByRole("button", { name: "Sacarlo" }).click();
  await expect.poll(async () => (await leer(request, u, id)).tasted).toBe(false);
});

test("en la ficha «Tomé una» cuenta como tomada; corregir la cantidad es otra acción", async ({ page, request }) => {
  const u = await crearUsuarioListo(request, "fic");
  const id = (
    await (
      await request.post(`${API}/wines`, {
        ...con(u.token),
        data: { name: "Ficha Uno", winery: "E2E", varietal: "Malbec", quantity: 3 },
      })
    ).json()
  ).data._id;
  await entrar(page, u);
  await page.goto(`/vino/${id}`);

  await page.getByRole("button", { name: "Tomé una" }).click();
  await expect(page.getByText("Tomaste una · te quedan 2")).toBeVisible();
  await expect(page.locator(".opinion__cuando")).toHaveText("hoy");
  let w = await leer(request, u, id);
  expect([w.tasted, w.consumptionCount, w.quantity]).toEqual([true, 1, 2]);

  await page.getByRole("button", { name: "2 botellas: corregir cantidad" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Una botella menos" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Dejar en 1" }).click();
  await expect.poll(async () => (await leer(request, u, id)).quantity).toBe(1);
  w = await leer(request, u, id);
  expect(w.consumptionCount, "corregir no suma una toma").toBe(1);

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Tomé una" }).click();
  await expect(page.locator(".opinion__cuando")).toHaveText("2 veces · hoy");
  w = await leer(request, u, id);
  expect([w.tasted, w.consumptionCount, w.quantity]).toEqual([true, 2, 0]);
});

test("contar el momento de la botella que abriste no la cuenta como otra toma", async ({ request }) => {
  const u = await crearUsuarioListo(request, "mom");
  const id = (
    await (
      await request.post(`${API}/wines`, {
        ...con(u.token),
        data: { name: "Momento Uno", winery: "E2E", varietal: "Malbec", quantity: 2 },
      })
    ).json()
  ).data._id;
  await request.patch(`${API}/wines/${id}/stock`, { ...con(u.token), data: { delta: -1, markTasted: true } });
  await request.post(`${API}/wines/${id}/moments`, { ...con(u.token), data: { notes: "cena con amigos" } });
  expect((await leer(request, u, id)).consumptionCount).toBe(1);
});

test("volver a comprar con precio suma al mismo vino aunque se llame como su uva, y Deshacer lo devuelve", async ({ page, request }) => {
  const u = await crearUsuarioListo(request, "pre");
  // «Malbec» a secas: por el alta el servidor no lo reconocía y nacía un vino repetido.
  const id = await crearVinoTomado(request, u, "Malbec");
  await entrar(page, u);
  await page.goto(`/vino/${id}`);
  await page.getByRole("button", { name: "Volví a comprarlo" }).click();
  await page.getByRole("textbox", { name: "Precio" }).fill("12500.50");
  await page.getByRole("dialog").getByRole("button", { name: "Agregar" }).click();
  await expect(page.getByText("Sumaste una botella")).toBeVisible();
  await expect(page.getByText("$12.500,5", { exact: true })).toBeVisible();

  const w = await leer(request, u, id);
  expect(w.quantity).toBe(1);
  expect(w.lots.at(-1).price).toBe(12500.5);
  const todos = (await (await request.get(`${API}/wines`, con(u.token))).json()).data;
  expect(todos).toHaveLength(1);

  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect.poll(async () => (await leer(request, u, id)).quantity).toBe(0);
});

test("el precio mal cargado de una recompra se corrige desde Editar, sin tocar el de la primera compra", async ({ page, request }) => {
  const u = await crearUsuarioListo(request, "cor");
  const id = (
    await (
      await request.post(`${API}/wines`, {
        ...con(u.token),
        data: { name: "Precio Uno", winery: "E2E", varietal: "Malbec", quantity: 1, price: 9000 },
      })
    ).json()
  ).data._id;
  await request.patch(`${API}/wines/${id}/stock`, { ...con(u.token), data: { delta: 1, price: 125000 } });
  await entrar(page, u);
  await page.goto(`/vino/${id}`);
  await expect(page.getByText("$125.000", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Más acciones" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Editar" }).click();
  await page.getByLabel("Precio pagado").fill("12500");
  await page.getByRole("button", { name: /^Guardar/ }).click();
  await expect(page.getByText("$12.500", { exact: true })).toBeVisible();
  const w = await leer(request, u, id);
  expect(w.lots.at(-1).price).toBe(12500);
  expect(w.purchase.price).toBe(9000);
  expect(w.quantity).toBe(2);
});
