const test = require("node:test");
const assert = require("node:assert/strict");
const router = require("../src/routes/catalog.routes");
const { publicSearch, publicShowcase } = require("../src/controllers/catalog.controller");

const pedir = (q) => {
  let cuerpo;
  const res = { status() { return this; }, json(b) { cuerpo = b; return this; } };
  publicSearch({ query: { q } }, res);
  return cuerpo.data;
};

test("la búsqueda de invitado devuelve sólo identidad del vino y con tope", () => {
  const data = pedir("malbec");
  assert.ok(data.length > 0 && data.length <= 20);
  assert.deepEqual(Object.keys(data[0]).sort(), ["name", "region", "type", "varietal", "winery"]);
});

test("un texto corto o algo que no es texto no busca nada", () => {
  assert.deepEqual(pedir("m"), []);
  assert.deepEqual(pedir(["malbec"]), []);
  assert.deepEqual(pedir({ $ne: "" }), []);
});

test("la vidriera trae secciones del catálogo, con identidad del vino y con tope", () => {
  let data;
  publicShowcase({}, { status() { return this; }, json(b) { data = b.data; return this; } });
  assert.ok(data.length >= 4);
  for (const s of data) {
    assert.ok(s.titulo && s.vinos.length > 0 && s.vinos.length <= 12, s.id);
    for (const v of s.vinos) {
      assert.deepEqual(Object.keys(v).sort(), ["name", "region", "type", "varietal", "winery"]);
    }
  }
  assert.ok(new Set(data[0].vinos.map((v) => v.winery)).size >= 6, "un carrusel no puede ser una sola bodega");
});

test("sólo las rutas públicas quedan sin sesión", () => {
  const sinSesion = router.stack
    .filter((c) => c.route && !c.route.stack.some((s) => s.handle.name === "authenticate"))
    .map((c) => c.route.path);
  assert.deepEqual(sinSesion, ["/public/search", "/public/showcase"]);
});
