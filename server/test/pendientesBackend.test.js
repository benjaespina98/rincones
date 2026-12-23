const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
mongoose.set("bufferCommands", false); // sin base: lo no stubeado falla en el acto

const Wine = require("../src/models/wine.model");
const WineMoment = require("../src/models/wineMoment.model");
const ChangeLog = require("../src/models/changeLog.model");
const User = require("../src/models/user.model");
const communityWines = require("../src/services/communityWines.service");
const wineImages = require("../src/services/wineImages.service");
const winePrices = require("../src/services/winePrices.service");
const winesService = require("../src/services/wines.service");
const { validarVino } = require("../src/utils/validarVino");
const { armarPeriodoAnterior } = require("../src/services/analytics.service");

ChangeLog.create = async () => ({});
communityWines.contribute = async () => {};
communityWines.retract = async () => {};
wineImages.getImage = async () => "";
wineImages.getImageConfiable = async () => "";
wineImages.contribute = async () => {};
winePrices.contribute = async () => {};
winePrices.retract = async () => {};

const USER_ID = new mongoose.Types.ObjectId();

const deltas = [];
User.updateOne = async (_f, pipeline) => {
  deltas.push(pipeline?.[0]?.$set?.["stats.tastedWines"]?.$max?.[1]?.$add?.[1] ?? 0);
  return { modifiedCount: 1 };
};
User.findById = async () => ({
  _id: USER_ID,
  stats: { tastedWines: 0 },
  save: async () => assert.fail("el contador no puede salir de un user.save()"),
});

const vinoGuardado = (extra = {}) =>
  Wine.hydrate({
    _id: new mongoose.Types.ObjectId(),
    userId: USER_ID,
    name: "Cabernet",
    quantity: 1,
    tasted: false,
    lots: [{ quantity: 1, remaining: 1, addedAt: new Date("2024-01-01") }],
    ...extra,
  });

const conStubs = async (objetos, fn) => {
  const originales = objetos.map(([o, k]) => [o, k, o[k]]);
  for (const [o, k, v] of objetos) o[k] = v;
  try {
    return await fn();
  } finally {
    for (const [o, k, v] of originales) o[k] = v;
  }
};

/** La base: guarda `tasted` y sólo escribe si el filtro lo matchea (sin condición, escribe siempre). */
const baseConTasted = (registro, inicial) => {
  let actual = inicial;
  return async (filtro, cambio) => {
    registro.push({ filtro, cambio });
    const c = filtro.tasted;
    const matchea = c === undefined || (typeof c === "object" ? actual !== c.$ne : actual === c);
    if (!matchea) return { modifiedCount: 0 };
    actual = cambio.$set.tasted;
    return { modifiedCount: 1 };
  };
};

for (const { accion, pedir, antes, delta, condicion } of [
  { accion: "updateWine al marcar", antes: false, delta: 1, condicion: { $ne: true }, pedir: (id) => winesService.updateWine(USER_ID, id, { tasted: true }) },
  { accion: "updateWine al desmarcar", antes: true, delta: -1, condicion: true, pedir: (id) => winesService.updateWine(USER_ID, id, { tasted: false }) },
  { accion: "addMoment", antes: false, delta: 1, condicion: { $ne: true }, pedir: (id) => winesService.addMoment(USER_ID, id, { notes: "cena" }) },
]) {
  test(`${accion}: dos pedidos en paralelo sobre la misma lectura mueven el contador UNA vez`, async () => {
    const id = new mongoose.Types.ObjectId();
    const escrituras = [];
    const guardado = [];
    deltas.length = 0;
    await conStubs(
      [
        [Wine, "findOne", async () => vinoGuardado({ _id: id, tasted: antes })],
        [Wine, "updateOne", baseConTasted(escrituras, antes)],
        [Wine.prototype, "save", async function save() { guardado.push(this.modifiedPaths()); return this; }],
        [WineMoment, "create", async (d) => d],
      ],
      async () => {
        await Promise.all([pedir(id), pedir(id)]);
      }
    );
    assert.deepEqual(deltas.filter(Boolean), [delta]);
    assert.ok(guardado.every((rutas) => !rutas.includes("tasted")), "`tasted` no viaja en el save()");
    assert.equal(escrituras.length, 2);
    for (const { filtro, cambio } of escrituras) {
      assert.deepStrictEqual(Object.keys(filtro).sort(), ["_id", "tasted", "userId"]);
      assert.equal(String(filtro._id), String(id));
      assert.equal(String(filtro.userId), String(USER_ID));
      assert.deepStrictEqual(filtro.tasted, condicion);
      assert.deepStrictEqual(cambio, { $set: { tasted: !antes } });
    }
  });
}

test("restauraDe de un vino que todavía existe no se lleva sus momentos", async () => {
  let movidos = 0;
  const vivo = String(new mongoose.Types.ObjectId());
  const borrado = String(new mongoose.Types.ObjectId());
  await conStubs(
    [
      [Wine, "exists", async (f) => (String(f._id) === vivo && String(f.userId) === String(USER_ID) ? { _id: vivo } : null)],
      [Wine.prototype, "save", async function save() { return this; }],
      [WineMoment, "updateMany", async () => { movidos += 1; }],
    ],
    async () => {
      await winesService.createWine(USER_ID, { name: "Malbec", restauraDe: vivo, image: "" });
      assert.equal(movidos, 0);
      await winesService.createWine(USER_ID, { name: "Malbec", restauraDe: borrado });
      assert.equal(movidos, 1);
    }
  );
});

test("409: el mensaje es el de la precondición que falla, no el de la primera", async () => {
  const sinStock = (f) => !JSON.stringify(f).includes('"$gte"');
  await conStubs(
    [
      [Wine, "findOne", () => ({ select: async () => ({ tasted: false }) })],
      [Wine, "findOneAndUpdate", async () => null],
      // El vino existe y hay lugar para otra compra; lo que no hay son botellas.
      [Wine, "exists", async (f) => (sinStock(f) ? { _id: "w1" } : null)],
    ],
    async () => {
      await assert.rejects(
        () => winesService.adjustStock(USER_ID, "w1", { quantity: 3, markTasted: true }),
        (e) => e.codigo === "CONFLICTO_DE_STOCK" && /botellas para abrir/.test(e.message)
      );
    }
  );
});

test("validarVino rechaza los campos del alta que no se validaban", () => {
  const base = { name: "Malbec" };
  for (const malo of [
    { consumptionCount: -1 },
    { consumptionCount: 1.5 },
    { consumptionCount: 1e9 },
    { lastConsumedAt: "ayer" },
    { lastConsumedAt: { $gt: "" } },
    { purchasedAt: "no es fecha" },
    { purchasedAt: "0001-01-01" },
    { status: "cualquiera" },
    { currency: "x".repeat(11) },
    { cellarShelf: "x".repeat(121) },
  ]) {
    assert.ok(validarVino({ ...base, ...malo }), JSON.stringify(malo));
    assert.ok(validarVino(malo, { parcial: true }), JSON.stringify(malo));
  }
  assert.equal(
    validarVino({
      ...base,
      consumptionCount: 3,
      lastConsumedAt: "2025-05-01T10:00:00.000Z",
      purchasedAt: "2024-02-10",
      status: "archived",
      currency: "ARS",
      cellarShelf: "Estante 3",
    }),
    null
  );
  assert.equal(validarVino({ ...base, lastConsumedAt: null, purchasedAt: "", status: "" }), null);
});

test("métricas: el período anterior avisa si el actual todavía está en curso", () => {
  const datos = { desde: "2026-01-01", hasta: "2026-01-01", primerDia: "2025-01-01" };
  assert.equal(armarPeriodoAnterior({ ...datos, parcial: true }).partial, true);
  assert.equal(armarPeriodoAnterior(datos).partial, false);
});
