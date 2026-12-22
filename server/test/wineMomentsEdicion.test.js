const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
mongoose.set("bufferCommands", false);
const Wine = require("../src/models/wine.model");
const WineMoment = require("../src/models/wineMoment.model");
const User = require("../src/models/user.model");
const imageStorage = require("../src/services/imageStorage.service");
const winesService = require("../src/services/wines.service");
const controller = require("../src/controllers/wines.controller");

/**
 * Editar y borrar momentos: son lo más privado que guarda la app, así que el filtro por dueño va primero; y borrar
 * uno tiene que devolverle al vino exactamente lo que ese momento le había puesto, ni más.
 */

const DUENO = "507f1f77bcf86cd799439011";
const MOMENTO = "507f1f77bcf86cd799439022";
const OTRO = "507f1f77bcf86cd799439033";
const NOCHE = new Date("2026-10-01T22:00:00Z");

const momento = (extra = {}) => {
  const m = { _id: MOMENTO, wineId: "w1", consumedAt: NOCHE, notes: "Con asado", photos: [], ...extra };
  m.guardado = 0;
  m.save = async () => { m.guardado += 1; };
  return m;
};

const stub = ({ moment = null, wine = null, otros = [] } = {}) => {
  const metodos = [
    [WineMoment, "findOne"], [WineMoment, "findOneAndDelete"], [WineMoment, "find"], [WineMoment, "updateOne"],
    [WineMoment, "exists"], [Wine, "findOne"], [User, "updateOne"],
    [imageStorage, "store"], [imageStorage, "eliminarImagenes"],
  ].map(([obj, k]) => [obj, k, obj[k]]);
  const reg = { filtros: [], heredados: [], stats: [], subidas: [], borradas: [] };
  const pedido = (f) => { reg.filtros.push(f); return String(f.userId) === DUENO ? moment : null; };
  WineMoment.findOne = async (f) => pedido(f);
  WineMoment.findOneAndDelete = async (f) => pedido(f);
  WineMoment.find = () => ({ sort: async () => otros });
  WineMoment.updateOne = async (f, c) => { reg.heredados.push({ f, c }); };
  WineMoment.exists = async () => null;
  Wine.findOne = async (f) => { reg.filtros.push(f); return wine; };
  User.updateOne = async (f, c) => { reg.stats.push(c); };
  imageStorage.store = async (v) => { reg.subidas.push(v); return "https://res.cloudinary.com/x/image/upload/v1/rincones/moments/nueva.jpg"; };
  imageStorage.eliminarImagenes = async (urls) => { reg.borradas.push(...urls); };
  return { reg, restore: () => metodos.forEach(([obj, k, v]) => { obj[k] = v; }) };
};

const vino = (extra = {}) => {
  const w = { _id: "w1", tasted: true, consumptionCount: 1, lastConsumedAt: NOCHE, ...extra };
  w.guardado = 0;
  w.save = async () => { w.guardado += 1; };
  w.unmarkModified = () => {};
  return w;
};

const conStub = async (opciones, fn) => {
  const env = stub(opciones);
  try { await fn(env.reg); } finally { env.restore(); }
};

const respuesta = () => {
  const res = { codigo: 200, status(c) { this.codigo = c; return this; }, json(b) { this.cuerpo = b; return this; } };
  return res;
};

test("un momento ajeno no se edita: filtra por dueño y no guarda nada", async () => {
  const m = momento();
  await conStub({ moment: m }, async (reg) => {
    assert.equal(await winesService.updateMoment("507f1f77bcf86cd799439099", MOMENTO, { notes: "robado" }), null);
    assert.equal(String(reg.filtros[0].userId), "507f1f77bcf86cd799439099");
  });
  assert.equal(m.guardado, 0);
  assert.equal(m.notes, "Con asado");
});

test("un momento ajeno no se borra ni toca ningún vino", async () => {
  const wine = vino();
  await conStub({ moment: momento({ sumoToma: true }), wine }, async (reg) => {
    assert.equal(await winesService.deleteMoment("507f1f77bcf86cd799439099", MOMENTO), null);
    assert.equal(reg.filtros.length, 1);
    assert.equal(String(reg.filtros[0].userId), "507f1f77bcf86cd799439099");
  });
  assert.equal(wine.guardado, 0);
});

test("el controlador responde 404 a un momento ajeno o a un id que no es un id", async () => {
  await conStub({ moment: momento() }, async () => {
    for (const accion of [controller.updateMoment, controller.removeMoment]) {
      for (const [user, id] of [["507f1f77bcf86cd799439099", MOMENTO], [DUENO, "no-es-un-id"]]) {
        const res = respuesta();
        await accion({ user: { id: user }, params: { momentId: id }, body: { notes: "x" } }, res);
        assert.equal(res.codigo, 404);
      }
    }
  });
});

test("editar recorta el texto y no toca lo que no vino", async () => {
  const m = momento({ place: "Casa", sumoToma: true });
  await conStub({ moment: m }, async () => {
    await winesService.updateMoment(DUENO, MOMENTO, { notes: "  Mejor con empanadas  ", sumoToma: false, userId: "otro" });
  });
  assert.equal(m.notes, "Mejor con empanadas");
  assert.equal(m.place, "Casa");
  assert.equal(m.sumoToma, true, "lo que no es del formulario no se pisa");
  assert.equal(m.userId, undefined);
});

test("no se puede dejar un momento vacío", async () => {
  const m = momento();
  await conStub({ moment: m }, async () => {
    const res = respuesta();
    await controller.updateMoment({ user: { id: DUENO }, params: { momentId: MOMENTO }, body: { notes: " " } }, res);
    assert.equal(res.codigo, 400);
  });
  assert.equal(m.guardado, 0);
});

test("al cambiar una foto se conserva la que sigue, se sube la nueva y se borra la que salió", async () => {
  const base = "https://res.cloudinary.com/x/image/upload/v1/rincones/moments/";
  const m = momento({ photos: [`${base}a.jpg`, `${base}b.jpg`] });
  await conStub({ moment: m }, async (reg) => {
    await winesService.updateMoment(DUENO, MOMENTO, { photos: [`${base}a.jpg`, "data:image/png;base64,AAAA"] });
    assert.deepEqual(reg.subidas, ["data:image/png;base64,AAAA"]);
    assert.deepEqual(reg.borradas, [`${base}b.jpg`]);
  });
  assert.deepEqual(m.photos, [`${base}a.jpg`, `${base}nueva.jpg`]);
});

test("borrar el momento que contó la toma la devuelve y desmarca «probado» si lo había marcado", async () => {
  const wine = vino();
  await conStub({ moment: momento({ sumoToma: true, marcoProbado: true }), wine }, async (reg) => {
    assert.equal(await winesService.deleteMoment(DUENO, MOMENTO), true);
    assert.equal(reg.stats.length, 1, "el contador de probados del perfil baja");
  });
  assert.equal(wine.consumptionCount, 0);
  assert.equal(wine.tasted, false);
  assert.equal(wine.lastConsumedAt, null);
});

test("si ya estaba probado antes, borrar el momento no lo desmarca", async () => {
  const wine = vino({ consumptionCount: 3 });
  await conStub({ moment: momento({ sumoToma: true, marcoProbado: false }), wine }, async (reg) => {
    await winesService.deleteMoment(DUENO, MOMENTO);
    assert.equal(reg.stats.length, 0);
  });
  assert.equal(wine.consumptionCount, 2);
  assert.equal(wine.tasted, true);
});

test("un momento que no contó (o anterior a este campo) no resta ninguna toma", async () => {
  const wine = vino();
  await conStub({ moment: momento(), wine }, async () => {
    assert.equal(await winesService.deleteMoment(DUENO, MOMENTO), true);
  });
  assert.equal(wine.consumptionCount, 1);
  assert.equal(wine.guardado, 0);
});

test("si queda otro momento de la misma noche, la toma sigue contada y pasa a ser de él", async () => {
  const wine = vino();
  const otro = { _id: OTRO, consumedAt: new Date(NOCHE.getTime() + 3600e3), sumoToma: false };
  await conStub({ moment: momento({ sumoToma: true, marcoProbado: true }), wine, otros: [otro] }, async (reg) => {
    await winesService.deleteMoment(DUENO, MOMENTO);
    assert.equal(reg.heredados.length, 1);
    assert.equal(String(reg.heredados[0].f.userId), DUENO);
    assert.deepEqual(reg.heredados[0].c.$set, { sumoToma: true, marcoProbado: true });
  });
  assert.equal(wine.consumptionCount, 1);
  assert.equal(wine.tasted, true);
});

test("el momento nuevo guarda qué le puso al vino", async () => {
  const originalCreate = WineMoment.create;
  const originalFindById = User.findById;
  const creados = [];
  WineMoment.create = async (d) => { creados.push(d); return d; };
  const originalUpdateOne = Wine.updateOne;
  Wine.updateOne = async () => ({ modifiedCount: 0 });
  User.findById = async () => ({ stats: {}, save: async () => {} });
  try {
    await conStub({ wine: vino({ tasted: false, consumptionCount: 0, lastConsumedAt: null }) }, async () => {
      await winesService.addMoment(DUENO, "w1", { notes: "primera" });
    });
    await conStub({ wine: vino({ lastConsumedAt: new Date() }) }, async () => {
      await winesService.addMoment(DUENO, "w1", { notes: "misma noche" });
    });
  } finally {
    WineMoment.create = originalCreate;
    User.findById = originalFindById;
    Wine.updateOne = originalUpdateOne;
  }
  assert.deepEqual(creados.map((c) => [c.sumoToma, c.marcoProbado]), [[true, true], [false, false]]);
});
