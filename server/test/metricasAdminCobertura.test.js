const test = require("node:test");
const assert = require("node:assert/strict");
const ChangeLog = require("../src/models/changeLog.model");
const User = require("../src/models/user.model");
const Wine = require("../src/models/wine.model");
const WineReview = require("../src/models/wineReview.model");
const Promotion = require("../src/models/promotion.model");
const PromotionStat = require("../src/models/promotionStat.model");
const adminController = require("../src/controllers/admin.controller");
const growthMetrics = require("../src/services/growthMetrics.service");
const promotionsService = require("../src/services/promotions.service");
const { sumarDias, diaDe } = require("../src/utils/dateRange");

growthMetrics.consultarCrecimiento = async () => ({ range: { days: 30 }, signups: { total: 0 } });

const responder = () => {
  const res = { statusCode: 0, body: null };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (b) => { res.body = b; return res; };
  return res;
};

/** Corre getSummary con los conteos que se le den y la política de exclusión de cuentas que se pida. */
const resumenConCuentas = async ({ total, excluidas, env }) => {
  const o = { u: User.countDocuments, l: ChangeLog.countDocuments, w: Wine.countDocuments, r: WineReview.countDocuments };
  const previos = {
    a: process.env.ANALYTICS_EXCLUIR_ADMINS,
    d: process.env.ANALYTICS_EXCLUIR_DOMINIOS,
  };
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  User.countDocuments = async (f) => (f?.$or ? excluidas : f?.role === "admin" ? 1 : total);
  ChangeLog.countDocuments = async () => 0;
  Wine.countDocuments = async () => 0;
  WineReview.countDocuments = async () => 0;
  try {
    const res = responder();
    await adminController.getSummary({ query: {} }, res, (e) => { throw e; });
    return res.body.data.accounts;
  } finally {
    User.countDocuments = o.u;
    ChangeLog.countDocuments = o.l;
    Wine.countDocuments = o.w;
    WineReview.countDocuments = o.r;
    for (const [k, v] of [["ANALYTICS_EXCLUIR_ADMINS", previos.a], ["ANALYTICS_EXCLUIR_DOMINIOS", previos.d]]) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

test("accounts: con las exclusiones apagadas, excluded es 0 y real == total (ni se consulta el conteo de excluidas)", async () => {
  const a = await resumenConCuentas({ total: 10, excluidas: 99, env: { ANALYTICS_EXCLUIR_ADMINS: "0", ANALYTICS_EXCLUIR_DOMINIOS: "" } });
  assert.deepEqual(a, { total: 10, excluded: 0, real: 10 });
});

test("accounts: con exclusiones, real = total − excluidas", async () => {
  const a = await resumenConCuentas({ total: 10, excluidas: 3, env: { ANALYTICS_EXCLUIR_ADMINS: "1", ANALYTICS_EXCLUIR_DOMINIOS: "" } });
  assert.deepEqual(a, { total: 10, excluded: 3, real: 7 });
});

test("accounts: si las excluidas superan al total (conteos desparejos), real nunca es negativo", async () => {
  const a = await resumenConCuentas({ total: 2, excluidas: 5, env: { ANALYTICS_EXCLUIR_ADMINS: "1", ANALYTICS_EXCLUIR_DOMINIOS: "" } });
  assert.equal(a.real, 0);
  assert.equal(a.total, 2);
});

// ─── informe de campaña: período anterior y enlace del anunciante ──────────────

const conCampania = async (promo, filasPorRango, fn) => {
  const o = { fb: Promotion.findById, fo: Promotion.findOne, sf: PromotionStat.find };
  const pedidos = [];
  Promotion.findById = () => ({ lean: async () => promo });
  Promotion.findOne = (f) => ({ lean: async () => (f?.reportToken === "t".repeat(24) ? promo : null) });
  PromotionStat.find = (f) => {
    pedidos.push(f.day);
    const filas = filasPorRango(f.day);
    return { sort: () => ({ lean: async () => filas }), lean: async () => filas };
  };
  try {
    return await fn(pedidos);
  } finally {
    Promotion.findById = o.fb;
    Promotion.findOne = o.fo;
    PromotionStat.find = o.sf;
  }
};

const hoy = diaDe();
const PROMO = {
  _id: "64b000000000000000000001",
  title: "Vinoteca Centro",
  summary: "Descuento",
  type: "wine",
  sponsored: true,
  createdAt: new Date(`${sumarDias(hoy, -400)}T15:00:00Z`),
  startsAt: null,
  endsAt: null,
  sponsor: { name: "Vinoteca" },
  impressions: 100,
  reach: 60,
  clicks: 10,
  clickReach: 6,
};

test("stats: trae el período anterior contiguo y del mismo largo, con sus totales y `complete`", async () => {
  const desde = sumarDias(hoy, -6);
  const filas = (rango) =>
    rango.$gte === desde
      ? [{ day: hoy, impressions: 20, reach: 10, clicks: 4, clickReach: 2 }]
      : [{ day: sumarDias(desde, -3), impressions: 10, reach: 5, clicks: 1, clickReach: 1 }];
  await conCampania(PROMO, filas, async (pedidos) => {
    const r = await promotionsService.stats(PROMO._id, { days: 7 });
    assert.deepEqual(r.range, { days: 7, from: desde, to: hoy });
    assert.equal(r.period.impressions, 20);
    assert.deepEqual(r.previous.range, { from: sumarDias(desde, -7), to: sumarDias(desde, -1) });
    assert.equal(r.previous.impressions, 10);
    assert.equal(r.previous.clicks, 1);
    assert.equal(r.previous.complete, true, "la campaña existía hace más de un período");
    assert.equal(pedidos.length, 2);
  });
});

test("stats: una campaña que arranca (startsAt) en el período actual no es comparable con el anterior", async () => {
  const nueva = { ...PROMO, startsAt: new Date(`${sumarDias(hoy, -2)}T15:00:00Z`) };
  await conCampania(nueva, () => [], async () => {
    const r = await promotionsService.stats(PROMO._id, { days: 7 });
    assert.equal(r.previous.complete, false);
  });
});

test("reportByToken: el informe público lleva `previous`, la campaña y el período; un token corto o desconocido es null", async () => {
  await conCampania(PROMO, () => [], async () => {
    const r = await promotionsService.reportByToken("t".repeat(24), { days: 7 });
    assert.equal(r.campaign.title, "Vinoteca Centro");
    assert.equal(r.campaign.sponsor, "Vinoteca");
    assert.equal(r.previous.complete, true);
    assert.equal(r.range.days, 7);
    assert.equal(typeof r.period.impressions, "number");
    assert.equal(await promotionsService.reportByToken("corto"), null);
    assert.equal(await promotionsService.reportByToken("x".repeat(24)), null);
  });
});
