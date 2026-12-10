const test = require("node:test");
const assert = require("node:assert/strict");
const router = require("../src/routes/catalog.routes");
const { publicSearch } = require("../src/controllers/catalog.controller");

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

test("sólo la ruta pública queda sin sesión", () => {
  const sinSesion = router.stack
    .filter((c) => c.route && !c.route.stack.some((s) => s.handle.name === "authenticate"))
    .map((c) => c.route.path);
  assert.deepEqual(sinSesion, ["/public/search"]);
});
