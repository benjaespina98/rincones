const test = require("node:test");
const assert = require("node:assert/strict");
const AnalyticsEvent = require("../src/models/analyticsEvent.model");
const AnalyticsDaily = require("../src/models/analyticsDaily.model");
const analytics = require("../src/services/analytics.service");
const { sumarDias } = require("../src/utils/dateRange");

/**
 * getSummary de punta a punta con los modelos stubeados: el período anterior (contiguo y comparable), desde
 * cuándo hay datos, y qué pasa cuando los eventos crudos ya caducaron (180 días). Son los números que el
 * panel muestra con flechas de variación: si fallan, dicen otra cosa sin avisar.
 */
const conModelos = async ({ filas = [], primerDia = null, unicos = 0 }, fn) => {
  const o = { find: AnalyticsDaily.find, findOne: AnalyticsDaily.findOne, agg: AnalyticsEvent.aggregate };
  const consultas = { find: [], agg: [] };
  const filtrar = (filtro) => filas.filter((f) => f.day >= filtro?.day?.$gte && f.day <= filtro?.day?.$lte);
  AnalyticsDaily.find = (filtro) => {
    consultas.find.push(filtro);
    const r = filtrar(filtro);
    return { sort: () => ({ lean: async () => r }), lean: async () => r };
  };
  AnalyticsDaily.findOne = (filtro) => ({
    sort: () => ({ select: () => ({ lean: async () => (primerDia ? { day: primerDia } : null) }) }),
    lean: async () => filas.find((f) => f.day === filtro?.day) || null,
  });
  AnalyticsEvent.aggregate = async (etapas) => {
    const rango = etapas[0].$match.day;
    consultas.agg.push(rango);
    const total = typeof unicos === "function" ? unicos(rango) : unicos;
    return total === null ? [] : [{ total }];
  };
  try {
    return await fn(consultas);
  } finally {
    AnalyticsDaily.find = o.find;
    AnalyticsDaily.findOne = o.findOne;
    AnalyticsEvent.aggregate = o.agg;
  }
};

test("getSummary: el período anterior es contiguo (termina el día antes) y del mismo largo; complete si había datos", async () => {
  const hoy = analytics.hoy();
  const desde = sumarDias(hoy, -6);
  const filas = [
    { day: sumarDias(hoy, -3), views: 10, visitorCount: 4, sessions: 5 },
    { day: sumarDias(hoy, -10), views: 7, visitorCount: 6, sessions: 6 }, // dentro del anterior (hoy-13 .. hoy-7)
  ];
  // Totales DISTINTOS por rango: así se nota si cada número sale del aggregate que corresponde.
  const unicos = (rango) => (rango.$gte === desde ? 9 : 3);
  await conModelos({ filas, primerDia: sumarDias(hoy, -400), unicos }, async (consultas) => {
    const r = await analytics.getSummary({ days: 7 });
    assert.deepEqual(r.range, { days: 7, from: desde, to: hoy });
    assert.deepEqual(r.previous.range, { from: sumarDias(desde, -7), to: sumarDias(desde, -1) });
    assert.equal(r.previous.complete, true);
    assert.equal(r.previous.totals.views, 7);
    assert.equal(r.previous.totals.visitors, 6, "el mejor día (6) pesa más que los únicos contados (3)");
    assert.equal(r.totals.views, 10);
    assert.equal(consultas.agg.length, 2, "únicos del período y del anterior (los eventos lo cubren)");
    assert.deepEqual(consultas.agg[0], { $gte: desde, $lte: hoy }, "el primero cuenta el período actual");
    assert.deepEqual(consultas.agg[1], { $gte: sumarDias(desde, -7), $lte: sumarDias(desde, -1) }, "el segundo, el anterior");
    assert.equal(r.totals.visitors, 9, "los únicos del período actual (9) y no los del anterior (3)");
  });
});

test("getSummary: sin ningún día en AnalyticsDaily, dataSince es null y el anterior no es comparable", async () => {
  await conModelos({ filas: [], primerDia: null, unicos: 0 }, async () => {
    const r = await analytics.getSummary({ days: 7 });
    assert.equal(r.dataSince, null);
    assert.equal(r.previous.complete, false);
    assert.equal(r.totals.views, 0);
    assert.equal(r.totals.today, 0);
  });
});

test("getSummary: si los eventos del período anterior ya caducaron, visitors es null y no se agrega ese tramo", async () => {
  const hoy = analytics.hoy();
  // Empieza justo dentro de la retención (hoy-170) pero el tramo anterior (hoy-181...) ya no está cubierto.
  const from = sumarDias(hoy, -(analytics.DIAS_DE_EVENTOS - 10));
  const to = sumarDias(hoy, -(analytics.DIAS_DE_EVENTOS - 19));
  await conModelos({ filas: [], primerDia: sumarDias(hoy, -500), unicos: 5 }, async (consultas) => {
    const r = await analytics.getSummary({ from, to });
    assert.equal(r.totals.visitorsExact, true, "el rango actual sí empieza dentro de la retención");
    assert.equal(r.previous.totals.visitors, null, "no se inventa un número corto: se declara desconocido");
    assert.equal(consultas.agg.length, 1, "no se consulta el aggregate del tramo anterior");
    assert.equal(r.previous.complete, true);
  });
});

test("getSummary: un rango viejo y corto NO es exacto aunque dure pocos días", async () => {
  const hoy = analytics.hoy();
  const from = sumarDias(hoy, -300);
  const to = sumarDias(hoy, -290);
  await conModelos({ filas: [], primerDia: sumarDias(hoy, -500), unicos: 0 }, async () => {
    const r = await analytics.getSummary({ from, to });
    assert.equal(r.range.days, 11);
    assert.equal(r.totals.visitorsExact, false, "los eventos de ese rango ya caducaron: el número sale corto");
  });
});

test("getSummary: previous.partial es true si el rango llega hasta hoy y false si terminó ayer", async () => {
  const hoy = analytics.hoy();
  await conModelos({}, async () => {
    const enCurso = await analytics.getSummary({ from: sumarDias(hoy, -6), to: hoy });
    assert.equal(enCurso.previous.partial, true);
    const cerrado = await analytics.getSummary({ from: sumarDias(hoy, -7), to: sumarDias(hoy, -1) });
    assert.equal(cerrado.range.to, sumarDias(hoy, -1));
    assert.equal(cerrado.previous.partial, false);
  });
});
