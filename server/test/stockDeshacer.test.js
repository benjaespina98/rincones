const test = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
mongoose.set("bufferCommands", false); // sin base: lo no stubeado falla en el acto
const Wine = require("../src/models/wine.model");
const User = require("../src/models/user.model");
const ChangeLog = require("../src/models/changeLog.model");
const WineMoment = require("../src/models/wineMoment.model");
const communityWines = require("../src/services/communityWines.service");
const wineImages = require("../src/services/wineImages.service");
const winePrices = require("../src/services/winePrices.service");
const winesService = require("../src/services/wines.service");
const controller = require("../src/controllers/wines.controller");

ChangeLog.create = async () => ({});
WineMoment.updateMany = async () => ({ modifiedCount: 0 });
communityWines.contribute = async () => {};
wineImages.getImage = async () => "";
wineImages.contribute = async () => {};

/**
 * ── UN MINI-EVALUADOR DE PIPELINES ──────────────────────────────────────────
 * No hay Mongo en la suite, y el «Deshacer» vive en un pipeline: mirar su JSON no prueba que devuelva lo
 * correcto. Esto ejecuta el subconjunto de operadores que usan los movimientos de stock sobre un documento
 * de juguete, con las mismas reglas de Mongo para lo que importa acá (campo faltante = null, `$$NOW`, etc.).
 */
const NOW = new Date("2026-12-01T12:00:00.000Z");
const faltante = (v) => v === undefined || v === null;
const igual = (a, b) => (a instanceof Date && b instanceof Date ? a.getTime() === b.getTime() : a === b);

const comparar = (a, b) => {
  if (faltante(a) && faltante(b)) return 0;
  if (faltante(a)) return -1;
  if (faltante(b)) return 1;
  return a < b ? -1 : a > b ? 1 : 0;
};

const evalE = (e, doc, vars = {}) => {
  if (typeof e === "string") {
    if (e.startsWith("$$")) {
      const [nombre, ...resto] = e.slice(2).split(".");
      let v = nombre === "NOW" ? NOW : vars[nombre];
      for (const k of resto) v = v?.[k];
      return v;
    }
    if (e.startsWith("$")) {
      let v = doc;
      for (const k of e.slice(1).split(".")) v = v?.[k];
      return v;
    }
    return e;
  }
  if (Array.isArray(e)) return e.map((x) => evalE(x, doc, vars));
  if (e === null || e instanceof Date || typeof e !== "object") return e;
  const claves = Object.keys(e);
  if (claves.length === 1 && claves[0].startsWith("$")) return operar(claves[0], e[claves[0]], doc, vars);
  return Object.fromEntries(claves.map((k) => [k, evalE(e[k], doc, vars)]));
};

const operar = (op, arg, doc, vars) => {
  const ev = (x, v = vars) => evalE(x, doc, v);
  switch (op) {
    case "$literal": return arg;
    case "$let": {
      const nuevas = { ...vars };
      for (const [k, v] of Object.entries(arg.vars)) nuevas[k] = ev(v);
      return ev(arg.in, nuevas);
    }
    case "$reduce": {
      let acumulado = ev(arg.initialValue);
      for (const item of ev(arg.input) || []) acumulado = ev(arg.in, { ...vars, value: acumulado, this: item });
      return acumulado;
    }
    case "$map": {
      const nombre = arg.as || "this";
      return (ev(arg.input) || []).map((item) => ev(arg.in, { ...vars, [nombre]: item }));
    }
    case "$filter": {
      const nombre = arg.as || "this";
      return (ev(arg.input) || []).filter((item) => ev(arg.cond, { ...vars, [nombre]: item }));
    }
    case "$reverseArray": return [...(ev(arg) || [])].reverse();
    case "$sortArray": return [...ev(arg.input)].sort((a, b) => a.addedAt - b.addedAt);
    case "$range": { const [a, b] = ev(arg); return Array.from({ length: Math.max(0, b - a) }, (_, i) => a + i); }
    case "$arrayElemAt": { const [arr, i] = ev(arg); return arr[i]; }
    case "$size": return ev(arg).length;
    case "$sum": { const v = ev(arg); return (Array.isArray(v) ? v : [v]).reduce((s, x) => s + (Number(x) || 0), 0); }
    // Aritmética de Mongo: un operando null o faltante da null (no NaN ni 0).
    case "$add": { const v = ev(arg); return v.some(faltante) ? null : v.reduce((s, x) => s + x, 0); }
    case "$subtract": { const [a, b] = ev(arg); return faltante(a) || faltante(b) ? null : a - b; }
    // $min/$max ignoran null y faltantes; si no queda nada, null.
    case "$min": { const v = ev(arg).filter((x) => !faltante(x)); return v.length ? Math.min(...v) : null; }
    case "$max": { const v = ev(arg).filter((x) => !faltante(x)); return v.length ? Math.max(...v) : null; }
    case "$ifNull": { const [a, b] = ev(arg); return faltante(a) ? b : a; }
    case "$cond": {
      const [c, si, no] = Array.isArray(arg) ? arg : [arg.if, arg.then, arg.else];
      return ev(c) ? ev(si) : ev(no);
    }
    // Orden BSON: null y faltante son MENORES que cualquier número (JS los coerciona a 0).
    case "$gt": { const [a, b] = ev(arg); return comparar(a, b) > 0; }
    case "$gte": { const [a, b] = ev(arg); return comparar(a, b) >= 0; }
    case "$lt": { const [a, b] = ev(arg); return comparar(a, b) < 0; }
    case "$lte": { const [a, b] = ev(arg); return comparar(a, b) <= 0; }
    case "$eq": { const [a, b] = ev(arg); return igual(a, b); }
    case "$ne": { const [a, b] = ev(arg); return !igual(a, b); }
    case "$and": return ev(arg).every(Boolean);
    case "$or": return ev(arg).some(Boolean);
    case "$mergeObjects": return Object.assign({}, ...ev(arg));
    case "$concatArrays": return [].concat(...ev(arg));
    case "$unsetField": { const o = { ...ev(arg.input) }; delete o[arg.field]; return o; }
    default: throw new Error(`El mini-evaluador no conoce ${op}`);
  }
};

const aplicarPipeline = (etapas, doc) => {
  let actual = structuredClone(doc);
  for (const etapa of etapas) {
    if (etapa.$set) {
      const nuevo = { ...actual };
      for (const [k, v] of Object.entries(etapa.$set)) nuevo[k] = evalE(v, actual);
      actual = nuevo;
    } else if (etapa.$unset) {
      actual = { ...actual };
      for (const k of [].concat(etapa.$unset)) delete actual[k];
    } else throw new Error("etapa desconocida");
  }
  return actual;
};

/** ¿Pasa el documento el filtro del update? (sólo las formas que usa adjustStock). */
function cumple(filtro, doc) {
  return cumpleFiltro(filtro, doc);
}
const cumpleFiltro = (filtro, doc) =>
  Object.entries(filtro).every(([k, cond]) => {
    if (k === "_id" || k === "userId") return true;
    if (k === "$expr") return Boolean(evalE(cond, doc));
    if (k === "$and") return cond.every((c) => cumple(c, doc));
    const v = doc[k];
    if (cond && typeof cond === "object" && "$gte" in cond) return v >= cond.$gte;
    return v === cond;
  });

const lote = (quantity, remaining, extra = {}) => ({ addedAt: new Date(`20${extra.anio || 19}-01-01`), quantity, remaining, ...extra, anio: undefined });
const suma = (lots) => lots.reduce((s, l) => s + l.remaining, 0);

/** Corre adjustStock contra un documento de juguete. Devuelve filtro, documento resultante y el out-param. */
const correr = async (doc, body, { userStats, hidratado } = {}) => {
  const originales = { foau: Wine.findOneAndUpdate, findOne: Wine.findOne, exists: Wine.exists, ufind: User.findById, uupd: User.updateOne };
  const salida = {};
  const out = { statsLlamadas: [], usuarioGuardado: false };
  let resultado = null;
  User.findById = async () => ({ stats: userStats || { tastedWines: 5 }, save: async () => { out.usuarioGuardado = true; } });
  User.updateOne = async (f, p) => { out.statsLlamadas.push(p); return {}; };
  // `hidratado`: lo que Mongoose devuelve al leer (con los defaults del schema), distinto de lo guardado en la base.
  Wine.findOne = () => ({ select: async () => structuredClone(hidratado || doc) });
  // El vino existe; las consultas con una precondición se evalúan contra el documento (de ahí sale el mensaje del 409).
  Wine.exists = async (f) => (cumple(f, doc) ? { _id: "w1" } : null);
  Wine.findOneAndUpdate = async (f, stages) => {
    out.filtro = f;
    out.etapas = stages;
    if (!cumple(f, doc)) return null;
    resultado = aplicarPipeline(stages, doc);
    return resultado;
  };
  try {
    out.wine = await winesService.adjustStock("u1", "w1", body, salida);
  } catch (e) {
    out.error = e;
  } finally {
    Wine.findOneAndUpdate = originales.foau;
    Wine.findOne = originales.findOne;
    Wine.exists = originales.exists;
    User.findById = originales.ufind;
    User.updateOne = originales.uupd;
  }
  out.salida = salida;
  return out;
};

const vino = (lots, extra = {}) => ({ _id: "w1", lots, quantity: suma(lots), tasted: false, consumptionCount: 0, ...extra });

// ─── 1. undoQuit no inventa botellas ───────────────────────────────────────────

test("1. undoQuit con un lote de hueco 1 y n=3 NO devuelve de más: 409 en vez de inflar la cantidad del lote", async () => {
  // El cliente creyó que había quitado 3 («corregir hacia abajo»), pero el stock real era menor y sólo salió 1.
  const doc = vino([lote(3, 2)]);
  const r = await correr(doc, { delta: 3, undoQuit: true, desdeStock: 2 });
  assert.ok(r.error && r.error.codigo === "CONFLICTO_DE_STOCK", "no hay hueco para devolver 3: conflicto");
  assert.equal(r.wine, undefined, "el update no matcheó: no se escribió nada");
});

test("1. el 409 dice que no hay lugar cuando el stock es el esperado, y que cambió cuando no", async () => {
  const sinLugar = await correr(vino([lote(3, 2)]), { delta: 3, undoQuit: true, desdeStock: 2 });
  assert.equal(sinLugar.error?.codigo, "CONFLICTO_DE_STOCK");
  assert.equal(sinLugar.error.message, "Ya no se puede deshacer: no hay lugar para devolver esas botellas.");
  const cambio = await correr(vino([lote(9, 2)]), { delta: 3, undoQuit: true, desdeStock: 4 });
  assert.equal(cambio.error?.message, "Ya no se puede deshacer: el stock cambió desde entonces.");
});

test("1. undoQuit devuelve sólo hasta lo que cada lote tiene de hueco y no toca la cantidad (inmutable) de ninguno", async () => {
  const doc = vino([lote(3, 1), lote(2, 0, { anio: 24 }), lote(4, 4, { anio: 25 })]);
  // Hueco total 2 + 2 = 4: devolver 3 va primero al ÚLTIMO lote del que se sacó (el de 2024) y el resto al más viejo.
  const r = await correr(doc, { delta: 3, undoQuit: true, desdeStock: 5 });
  assert.equal(r.error, undefined);
  const lots = r.wine.lots;
  assert.deepEqual(lots.map((l) => l.quantity), [3, 2, 4], "ninguna cantidad de lote se infla");
  assert.deepEqual(lots.map((l) => l.remaining), [2, 2, 4]);
  assert.equal(r.wine.quantity, suma(lots), "quantity == suma(remaining)");
});

test("1. undoQuit: un lote agotado que recupera botellas pierde la marca depletedAt", async () => {
  const doc = vino([lote(2, 0, { depletedAt: new Date("2026-11-01") })]);
  const r = await correr(doc, { delta: 1, undoQuit: true, desdeStock: 0 });
  assert.equal(r.wine.lots[0].remaining, 1);
  assert.equal("depletedAt" in r.wine.lots[0], false);
});

test("1. undoQuit con `desdeStock` es idempotente: un reintento de red ya no encuentra ese stock y no suma dos veces", async () => {
  // Hueco de sobra (lote 5, quedan 1): si la guarda de desdeStock no existiera, el reintento sumaría otra vez.
  const doc = vino([lote(5, 1)]);
  // El stock real es 1 pero el cliente deshace «desde 3»: otro dispositivo cambió el stock → conflicto, y no se toca nada.
  const otroStock = await correr(doc, { delta: 2, undoQuit: true, desdeStock: 3 });
  assert.ok(otroStock.error && otroStock.error.codigo === "CONFLICTO_DE_STOCK");
  assert.equal(otroStock.wine, undefined, "el update no matcheó: no se escribió nada");

  const primero = await correr(doc, { delta: 2, undoQuit: true, desdeStock: 1 });
  assert.equal(primero.error, undefined);
  assert.equal(primero.wine.quantity, 3);
  // El reintento llega con el mismo desdeStock (1), pero el stock ya es 3: no suma (aunque quede hueco).
  const reintento = await correr(primero.wine, { delta: 2, undoQuit: true, desdeStock: 1 });
  assert.ok(reintento.error && reintento.error.codigo === "CONFLICTO_DE_STOCK");
  assert.equal(primero.wine.lots[0].remaining, 3);
});

test("B. undoQuit EXIGE `desdeStock` (entero >= 0): sin él, negativo o basura es 400 (PARAMETROS_INVALIDOS), no un undo ciego", async () => {
  const doc = vino([lote(5, 1)]);
  for (const malo of [undefined, -1, "abc", 1.5, null, {}]) {
    const r = await correr(doc, { delta: 1, undoQuit: true, desdeStock: malo });
    assert.ok(r.error && r.error.codigo === "PARAMETROS_INVALIDOS", `desdeStock ${JSON.stringify(malo)}`);
  }
  const ok = await correr(doc, { delta: 1, undoQuit: true, desdeStock: "1" });
  assert.equal(ok.error, undefined, "un entero como string de dígitos es válido");
});

test("B. `markTasted` combinado con undoOpen/undoQuit/undoRestock se rechaza (400) antes de tocar nada", async () => {
  const doc = vino([lote(3, 3)]);
  for (const extra of [{ undoOpen: true }, { undoQuit: true, desdeStock: 3 }, { undoRestock: true }]) {
    const r = await correr(doc, { delta: -1, markTasted: true, ...extra });
    assert.ok(r.error && r.error.codigo === "PARAMETROS_INVALIDOS", JSON.stringify(extra));
    assert.equal(r.etapas, undefined, "no llegó a escribir");
  }
});

test("B/D. undoOpen y undoRestock con `desdeStock`/`desdeConsumos`: sólo aplican si el vino sigue como lo dejó la acción", async () => {
  // Deshacer una apertura: stock 2 y 3 consumos son lo que dejó la apertura.
  const abierto = vino([lote(3, 2)], { tasted: true, consumptionCount: 3 });
  const bien = await correr(abierto, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, desdeStock: 2, desdeConsumos: 3 });
  assert.equal(bien.error, undefined);
  assert.equal(bien.wine.quantity, 3);
  assert.equal(bien.wine.consumptionCount, 2);
  const reintento = await correr(bien.wine, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, desdeStock: 2, desdeConsumos: 3 });
  assert.ok(reintento.error && reintento.error.codigo === "CONFLICTO_DE_STOCK", "el reintento no resta otro consumo ni suma otra botella");
  const otraApertura = await correr({ ...abierto, consumptionCount: 4 }, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, desdeConsumos: 3 });
  assert.ok(otraApertura.error && otraApertura.error.codigo === "CONFLICTO_DE_STOCK");

  // Deshacer una reposición con desdeStock: el stock tiene que ser exactamente el que dejó la reposición (3).
  const repuesto = vino([lote(2, 2), { addedAt: new Date("2026-12-01"), quantity: 1, remaining: 1 }]);
  const r1 = await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 3 });
  assert.equal(r1.error, undefined);
  assert.equal(r1.wine.quantity, 2);
  const r2 = await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 9 });
  assert.ok(r2.error && r2.error.codigo === "CONFLICTO_DE_STOCK");
  const r3 = await correr(r1.wine, { delta: -1, undoRestock: true, desdeStock: 3 });
  assert.ok(r3.error && r3.error.codigo === "CONFLICTO_DE_STOCK", "el reintento no saca otra botella");
});

// ─── T. el deshacer restituye los lotes de los que salió ──────────────────────

test("T. «dejar en 7» sobre A 6/6 y B 4/6 descuenta FIFO y deshacer devuelve a A y B EXACTOS (no sólo al más nuevo)", async () => {
  const A = lote(6, 6, { anio: 19 });
  const B = lote(6, 4, { anio: 24 });
  const doc = vino([A, B]); // 10
  const fijado = await correr(doc, { quantity: 7 });
  assert.equal(fijado.wine.quantity, 7);
  assert.deepEqual(fijado.wine.lots.map((l) => l.remaining), [3, 4], "FIFO: salieron 3 del lote más viejo");
  assert.deepEqual(fijado.salida.lotes, [{ addedAt: A.addedAt.toISOString(), n: 3 }]);
  assert.equal(fijado.salida.aplicado, -3);

  const deshecho = await correr(fijado.wine, { delta: 3, undoQuit: true, desdeStock: 7, lotes: fijado.salida.lotes });
  assert.equal(deshecho.error, undefined);
  assert.deepEqual(deshecho.wine.lots.map((l) => l.remaining), [6, 4], "vuelve a ser A 6/6 y B 4/6");
  assert.equal(deshecho.wine.quantity, 10);
  // Sin el detalle (cliente viejo) cae al tope: primero al último lote con hueco.
  const sinDetalle = await correr(fijado.wine, { delta: 3, undoQuit: true, desdeStock: 7 });
  assert.deepEqual(sinDetalle.wine.lots.map((l) => l.remaining), [4, 6], "el respaldo no restituye el origen: por eso se manda el detalle");
});

test("T. `lotes` inválidos (fechas raras, n no entero, demasiados) se ignoran y cae al tope; un lote sin hueco no recibe de más", async () => {
  const fijado = vino([lote(6, 3, { anio: 19 }), lote(6, 4, { anio: 24 })]);
  const malos = [[{ addedAt: "basura", n: 3 }], [{ addedAt: "2019-01-01", n: 1.5 }], [{ addedAt: "2019-01-01", n: -2 }], "x", [], Array.from({ length: 51 }, () => ({ addedAt: "2019-01-01", n: 1 }))];
  for (const lotes of malos) {
    const r = await correr(fijado, { delta: 2, undoQuit: true, desdeStock: 7, lotes });
    assert.equal(r.error, undefined, JSON.stringify(lotes).slice(0, 40));
    assert.deepEqual(r.wine.lots.map((l) => l.remaining), [3, 6], "respaldo: al último lote con hueco");
  }
  // Un lote pide 10 pero sólo tiene hueco 3: no se pasa de lo que entró.
  const r = await correr(fijado, { delta: 3, undoQuit: true, desdeStock: 7, lotes: [{ addedAt: fijado.lots[0].addedAt.toISOString(), n: 3 }] });
  assert.deepEqual(r.wine.lots.map((l) => l.quantity), [6, 6]);
  assert.equal(r.wine.lots[0].remaining, 6);
});

// ─── 1 y 2. el servidor dice lo que HIZO ───────────────────────────────────────

test("1/2. adjustStock informa cuánto movió DE VERDAD (antes, despues, aplicado) cuando el descuento recorta", async () => {
  // El cliente pidió −3 pero sólo había 1: recorta. El `aplicado` es −1, no −3.
  const doc = vino([lote(1, 1)]);
  const r = await correr(doc, { delta: -3 });
  assert.deepEqual({ ...r.salida, lotes: undefined }, { antes: 1, despues: 0, aplicado: -1, lotes: undefined });
  assert.equal(r.salida.lotes.length, 1, "y de qué lote salió");
});

test("2. «Dejar en N» se manda como total (`quantity`) y el servidor responde el delta REAL contra el stock REAL", async () => {
  // El cliente veía 5 y pidió «dejar en 2» (−3 con stock local); otro dispositivo ya había dejado 3.
  const doc = vino([lote(3, 3)]);
  const r = await correr(doc, { quantity: 2 });
  assert.equal(r.wine.quantity, 2, "el resultado es N, no stockReal + delta local");
  assert.deepEqual({ ...r.salida, lotes: undefined }, { antes: 3, despues: 2, aplicado: -1, lotes: undefined });
});

test("2. el controlador devuelve `stock` junto al vino (y sigue devolviendo `data`)", async () => {
  const original = winesService.adjustStock;
  winesService.adjustStock = async (_u, _i, _b, salida) => {
    Object.assign(salida, { antes: 3, despues: 2, aplicado: -1 });
    return { _id: "w1", quantity: 2 };
  };
  let cuerpo;
  const res = { json: (c) => { cuerpo = c; return res; }, status() { return res; } };
  try {
    await controller.adjustStock({ user: { id: "u1" }, params: { id: "w1" }, body: { quantity: 2 } }, res);
  } finally {
    winesService.adjustStock = original;
  }
  assert.equal(cuerpo.success, true);
  assert.equal(cuerpo.data.quantity, 2);
  assert.deepEqual(cuerpo.stock, { antes: 3, despues: 2, aplicado: -1 });
});

// ─── 4. deshacer fuera de orden no pisa lastConsumedAt ─────────────────────────

const T1 = "2026-11-01T20:00:00.000Z"; // la toma de antes
const T2 = "2026-11-20T20:00:00.000Z"; // la toma que se deshace
const T3 = "2026-11-25T20:00:00.000Z"; // otra toma posterior

test("4. deshacer restaura `ultimaAntes` sólo si `lastConsumedAt` sigue siendo la de ESA toma", async () => {
  const base = vino([lote(3, 1)], { tasted: true, consumptionCount: 3 });
  const enOrden = await correr({ ...base, lastConsumedAt: new Date(T2) }, {
    delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes: T1, ultimaDespues: T2,
  });
  assert.equal(enOrden.wine.lastConsumedAt.toISOString(), T1, "nadie tomó después: vuelve la de antes");

  // Abriste A (T2) y B (T3) y deshacés A: la última toma real es la de B.
  const fueraDeOrden = await correr({ ...base, lastConsumedAt: new Date(T3) }, {
    delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes: T1, ultimaDespues: T2,
  });
  assert.equal(fueraDeOrden.wine.lastConsumedAt.toISOString(), T3, "no se pisa la fecha de la toma posterior");
});

// ─── 5. tasted no queda true con 0 consumos ────────────────────────────────────

test("5. deshacer dos tomas en orden inverso: sin consumos el vino NO queda probado", async () => {
  // Vino nuevo: abriste A (antes 0, wasTasted false) y B (antes 1, wasTasted true). Deshacés A y después B.
  const base = vino([lote(3, 1)], { tasted: true, consumptionCount: 2, lastConsumedAt: new Date(T3) });
  const a = await correr(base, { delta: 1, undoOpen: true, wasTasted: false, consumosAntes: 0, ultimaAntes: null });
  assert.equal(a.wine.consumptionCount, 1);
  assert.equal(a.wine.tasted, true, "queda la toma de B");
  const b = await correr(a.wine, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 1, ultimaAntes: T1 });
  assert.equal(b.wine.consumptionCount, 0);
  assert.equal(b.wine.tasted, false, "0 consumos: no puede seguir probado por un wasTasted que ya no es cierto");
});

test("5. un vino que YA estaba probado (a mano, con o sin consumos) sigue probado tras abrir y deshacer", async () => {
  const conConsumos = vino([lote(3, 2)], { tasted: true, consumptionCount: 4 });
  const r1 = await correr(conConsumos, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 3 });
  assert.equal(r1.wine.tasted, true);
  const aMano = vino([lote(3, 2)], { tasted: true, consumptionCount: 1 });
  const r2 = await correr(aMano, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 0 });
  assert.equal(r2.wine.consumptionCount, 0);
  assert.equal(r2.wine.tasted, true, "marcado a mano antes de abrir: se queda");
});

// ─── 7. contador de probados atómico ───────────────────────────────────────────

test("7. el contador de probados del perfil se mueve con un update atómico, no con leer y guardar", async () => {
  const doc = vino([lote(2, 2)], { tasted: false });
  const r = await correr(doc, { delta: -1, markTasted: true });
  assert.equal(r.usuarioGuardado, false, "no se hace user.save()");
  assert.equal(r.statsLlamadas.length, 1);
  const delta = r.statsLlamadas[0][0].$set["stats.tastedWines"].$max[1].$add[1];
  assert.equal(delta, 1);
});

// ─── deshacer una reposición fusionada ─────────────────────────────────────────

test("3. deshacer una reposición restaura `restockedAt` y el aporte de precio que había antes", async () => {
  const llamadas = [];
  const o = { c: winePrices.contribute, r: winePrices.retract };
  winePrices.contribute = async (a) => { llamadas.push(["contribute", a]); };
  winePrices.retract = async (a) => { llamadas.push(["retract", a]); };
  try {
    const doc = vino([lote(2, 2), { addedAt: new Date("2026-12-01"), quantity: 1, remaining: 1 }], {
      name: "Malbec", winery: "Catena", varietal: "Malbec", restockedAt: NOW,
    });
    const r = await correr(doc, { delta: -1, undoRestock: true, restockedAntes: "2026-05-01T10:00:00.000Z", precioAntes: 15000 });
    assert.equal(r.error, undefined);
    assert.equal(r.wine.restockedAt.toISOString(), "2026-05-01T10:00:00.000Z");
    assert.equal(llamadas[0][0], "contribute");
    assert.equal(llamadas[0][1].price, 15000);

    llamadas.length = 0;
    const r2 = await correr(doc, { delta: -1, undoRestock: true, restockedAntes: null, precioAntes: null });
    assert.equal(r2.wine.restockedAt, null);
    assert.equal(llamadas[0][0], "retract", "sin precio previo, el aporte de esta compra se retira");

    llamadas.length = 0;
    await correr(doc, { delta: -1, undoRestock: true });
    assert.deepEqual(llamadas, [], "sin esos datos (cliente viejo o reposición sin precio) no toca nada");
  } finally {
    winePrices.contribute = o.c;
    winePrices.retract = o.r;
  }
});

test("3. la fusión por reposición devuelve en `previo` lo que hace falta para deshacerla", async () => {
  const o = { find: Wine.find, foau: Wine.findOneAndUpdate, uf: User.findById, ucon: winePrices.contribute };
  const antes = new Date("2026-05-01T10:00:00.000Z");
  const existente = {
    _id: "w1", name: "Catena Alta Malbec", winery: "Catena Zapata", varietal: "Malbec", vintage: 2019,
    quantity: 1, tasted: true, restockedAt: antes, purchase: { price: 15000 },
  };
  let seleccion = "";
  Wine.find = () => ({ select: async (campos) => { seleccion = campos; return [existente]; } });
  Wine.findOneAndUpdate = async () => ({ ...existente, quantity: 3 });
  User.findById = async () => ({ stats: {}, save: async () => {} });
  winePrices.contribute = async () => {};
  try {
    const r = await winesService.createWine("user-1", {
      name: "Catena Alta Malbec", winery: "Catena Zapata", varietal: "Malbec", vintage: "2019", quantity: 2, price: 18000,
    });
    assert.equal(r.merged, true);
    assert.equal(r.added, 2);
    assert.deepEqual(r.previo, { restockedAt: antes, precioAntes: 15000 });

    const sinPrecio = await winesService.createWine("user-1", {
      name: "Catena Alta Malbec", winery: "Catena Zapata", varietal: "Malbec", vintage: "2019", quantity: 1,
    });
    for (const campo of ["tasted", "consumptionCount", "lastConsumedAt", "restockedAt", "purchase.price"]) {
      assert.ok(seleccion.split(/\s+/).includes(campo), `findSameWine tiene que traer ${campo}: sin eso \`previo\` salía vacío en producción`);
    }
    assert.equal(sinPrecio.previo.precioAntes, undefined, "no hubo aporte de precio: no hay nada que revertir");
    assert.equal(sinPrecio.previo.restockedAt, antes);
  } finally {
    Wine.find = o.find;
    Wine.findOneAndUpdate = o.foau;
    User.findById = o.uf;
    winePrices.contribute = o.ucon;
  }
});

// ─── seguridad: las fechas que manda el cliente ────────────────────────────────

test("las fechas `ultimaAntes`/`ultimaDespues`/`restockedAntes` se validan: futuras, anteriores al 2000 o basura se ignoran", async () => {
  const base = vino([lote(3, 1)], { tasted: true, consumptionCount: 3, lastConsumedAt: new Date(T2) });
  const futura = new Date(Date.now() + 3600 * 1000).toISOString();
  const casos = [futura, "1999-12-31T00:00:00.000Z", "no-es-fecha", { $gt: "" }, [], true];
  for (const mala of casos) {
    const r = await correr(base, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes: mala });
    assert.equal(r.wine.lastConsumedAt.toISOString(), T2, `se ignora ${JSON.stringify(mala)} y queda la fecha que tenía`);
  }
  // Número (ms epoch) válido: se acepta.
  const ms = new Date(T1).getTime();
  const ok = await correr(base, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes: ms });
  assert.equal(ok.wine.lastConsumedAt.toISOString(), T1);
  // `ultimaDespues` inválida se ignora: es como si no viniera (restaura sin chequear).
  const sinChequeo = await correr(base, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes: T1, ultimaDespues: "basura" });
  assert.equal(sinChequeo.wine.lastConsumedAt.toISOString(), T1);
  // `restockedAntes` inválida: no se escribe.
  const rep = vino([lote(2, 2), { addedAt: new Date("2026-12-01"), quantity: 1, remaining: 1 }], { restockedAt: NOW });
  const r3 = await correr(rep, { delta: -1, undoRestock: true, restockedAntes: futura });
  assert.equal(r3.wine.restockedAt.toISOString(), NOW.toISOString());
});

// ─── bordes de adjustStock (huecos de cobertura) ──────────────────────────────

test("delta 0 + undoOpen (deshacer «lo tomé afuera»): exige un consumo, no mueve botellas y 409 sin consumos", async () => {
  const conConsumo = vino([lote(2, 2)], { tasted: true, consumptionCount: 2, lastConsumedAt: new Date(T2) });
  const r = await correr(conConsumo, { delta: 0, undoOpen: true, wasTasted: true, consumosAntes: 1, ultimaAntes: T1 });
  assert.equal(r.error, undefined);
  assert.deepEqual(r.filtro.consumptionCount, { $gte: 1 });
  assert.equal(r.wine.consumptionCount, 1);
  assert.equal(r.wine.quantity, 2, "no se devuelve ni se saca ninguna botella");
  assert.deepEqual(r.wine.lots, conConsumo.lots, "los lotes quedan idénticos: ninguna botella se mueve");
  assert.equal(r.wine.lastConsumedAt.toISOString(), T1);

  const sinConsumos = vino([lote(2, 2)], { consumptionCount: 0 });
  const r2 = await correr(sinConsumos, { delta: 0, undoOpen: true, wasTasted: false, consumosAntes: 0 });
  assert.ok(r2.error && r2.error.codigo === "CONFLICTO_DE_STOCK");
});

test("undoQuit con delta NEGATIVO no es una devolución: es un descuento común (sin tope de hueco)", async () => {
  const doc = vino([lote(3, 3)]);
  const r = await correr(doc, { delta: -2, undoQuit: true, desdeStock: 3 });
  assert.equal(r.error, undefined);
  assert.equal(r.filtro.$expr, undefined);
  assert.equal(r.wine.quantity, 1);
});

test("undoQuit con un delta ENORME se acota a MAX_STOCK (100000) y, sin hueco para tanto, es 409", async () => {
  const r = await correr(vino([lote(3, 1)]), { delta: 9999999999, undoQuit: true, desdeStock: 1 });
  assert.ok(r.error && r.error.codigo === "CONFLICTO_DE_STOCK");
  // El tope es EXACTAMENTE MAX_STOCK: con hueco 100000 pasa la precondición, con 99999 no.
  assert.equal(evalE(r.filtro.$expr, { lots: [lote(100000, 0)] }), true);
  assert.equal(evalE(r.filtro.$expr, { lots: [lote(99999, 0)] }), false);
});

test("undoQuit como string «true» NO cuenta: sólo el booleano activa la devolución con tope", async () => {
  const r = await correr(vino([lote(3, 3)]), { delta: 1, undoQuit: "true" });
  assert.equal(r.filtro.$expr, undefined, "sin las precondiciones de devolver");
  assert.equal(r.wine.lots.length, 2, "es una reposición común: abre un lote nuevo");
});

test("`ultimaAntes` numérico se acepta; futuro, ISO inválido y anterior al 2000 se ignoran", async () => {
  const base = vino([lote(3, 1)], { tasted: true, consumptionCount: 3, lastConsumedAt: new Date(T2) });
  const pedir = (ultimaAntes) => correr(base, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2, ultimaAntes });
  assert.equal((await pedir(new Date(T1).getTime())).wine.lastConsumedAt.toISOString(), T1);
  assert.equal((await pedir(new Date(Date.now() + 3600e3).toISOString())).wine.lastConsumedAt.toISOString(), T2);
  assert.equal((await pedir("2026-13-45")).wine.lastConsumedAt.toISOString(), T2);
  assert.equal((await pedir(946684799999)).wine.lastConsumedAt.toISOString(), T2, "31/12/1999");
});

// ─── stock_corrected no es consumo ─────────────────────────────────────────────

test("stock_corrected es un tipo conocido: no cae a «otro» aunque el día esté lleno, y no suma a bottle_opened ni a vistas", () => {
  const analytics = require("../src/services/analytics.service");
  assert.ok(analytics.TIPOS_CONOCIDOS.has("stock_corrected"));
  const llenas = Object.fromEntries(Array.from({ length: analytics.MAX_CLAVES_TYPE }, (_, i) => [`raro_${i}`, 1]));
  const inc = analytics.armarIncrementos({
    documentos: [{ type: "stock_corrected" }],
    device: "mobile",
    existentes: { byType: llenas },
    hora: 12,
  });
  assert.equal(inc["byType.stock_corrected"], 1);
  assert.equal(inc["byType.otro"], undefined);
  assert.equal(inc["byType.bottle_opened"], undefined, "una corrección no cuenta como botella abierta");
  assert.equal(inc.views, undefined);
});

// ─── el controlador de alta ────────────────────────────────────────────────────

test("create: merged:true responde 200 con `previo`; merged:false responde 201 sin la clave `previo`", async () => {
  const original = winesService.createWine;
  const llamar = async (resultado) => {
    winesService.createWine = async () => resultado;
    let estado = 200;
    let cuerpo;
    const res = { status(c) { estado = c; return res; }, json(c) { cuerpo = c; return res; } };
    await controller.create({ user: { id: "u1" }, body: { name: "Malbec Alamos", quantity: 1 } }, res);
    return { estado, cuerpo };
  };
  try {
    const fusion = await llamar({ wine: { _id: "w1" }, merged: true, added: 2, previo: { restockedAt: null } });
    assert.equal(fusion.estado, 200);
    assert.deepEqual(fusion.cuerpo.previo, { restockedAt: null });
    assert.equal(fusion.cuerpo.merged, true);

    const nuevo = await llamar({ wine: { _id: "w2" }, merged: false, added: 1 });
    assert.equal(nuevo.estado, 201);
    assert.equal("previo" in nuevo.cuerpo, false);
  } finally {
    winesService.createWine = original;
  }
});

// ─── contador de probados: el delta es el de ESTE update ───────────────────────

const deltaProbados = (r) => r.statsLlamadas.reduce((n, p) => n + (p[0].$set["stats.tastedWines"]?.$max[1].$add[1] || 0), 0);

test("7. deshacer una apertura que había marcado probado (true → false) resta 1 al contador", async () => {
  const abierto = vino([lote(3, 2)], { tasted: true, consumptionCount: 1, lastConsumedAt: new Date(T2) });
  const r = await correr(abierto, { delta: 1, undoOpen: true, wasTasted: false, consumosAntes: 0, ultimaAntes: null });
  assert.equal(r.wine.tasted, false);
  assert.equal(deltaProbados(r), -1);
});

test("7. si `tasted` no cambia NO se toca el contador (abrir un vino que ya estaba probado, deshacer con más consumos)", async () => {
  const probado = vino([lote(3, 3)], { tasted: true, consumptionCount: 2 });
  const abrir = await correr(probado, { delta: -1, markTasted: true });
  assert.equal(abrir.statsLlamadas.length, 0);
  const deshacer = await correr({ ...probado, consumptionCount: 3 }, { delta: 1, undoOpen: true, wasTasted: true, consumosAntes: 2 });
  assert.equal(deshacer.statsLlamadas.length, 0);
  const sinAbrir = await correr(probado, { delta: -1 });
  assert.equal(sinAbrir.statsLlamadas.length, 0, "un descuento común nunca toca el contador");
});

test("A. carrera: si otro pedido cambió `tasted` entre la lectura y el update, se vuelve a leer y el delta es el de ESTE update", async () => {
  const o = { foau: Wine.findOneAndUpdate, findOne: Wine.findOne, uupd: User.updateOne };
  const stats = [];
  const filtros = [];
  const lecturas = [
    { tasted: false, quantity: 3, consumptionCount: 0, lots: [] }, // lo que se leyó primero
    { tasted: true, quantity: 2, consumptionCount: 1, lots: [] }, // lo que dejó el pedido que se coló
  ];
  let k = 0;
  Wine.findOne = () => ({ select: async () => lecturas[Math.min(k++, lecturas.length - 1)] });
  Wine.findOneAndUpdate = async (f) => {
    filtros.push(f);
    // Con la lectura vieja (tasted:false) el update no matchea: el vino ya era probado.
    return filtros.length === 1 ? null : { tasted: true, quantity: 1, consumptionCount: 2 };
  };
  User.updateOne = async (_f, p) => { stats.push(p); return {}; };
  try {
    const salida = {};
    await winesService.adjustStock("u1", "w1", { delta: -1, markTasted: true }, salida);
    assert.equal(filtros.length, 2, "reintenta una vez");
    assert.deepEqual(filtros[0].$and[0].$expr.$and[0], { $eq: [{ $ifNull: ["$tasted", false] }, false] }, "el primer intento exige tasted:false");
    assert.deepEqual(filtros[1].$and[0].$expr.$and[0], { $eq: [{ $ifNull: ["$tasted", false] }, true] }, "el segundo, el estado nuevo");
    assert.equal(stats.length, 0, "ya estaba probado cuando ESTE update corrió: no suma otro +1");
    assert.equal(salida.antes, 2);
    assert.equal(salida.aplicado, -1);
  } finally {
    Wine.findOneAndUpdate = o.foau;
    Wine.findOne = o.findOne;
    User.updateOne = o.uupd;
  }
});

test("C. el aporte de precio se revierte sólo si este pedido SACÓ botellas: en conflicto o sin matchear no se toca", async () => {
  const llamadas = [];
  const o = { c: winePrices.contribute, r: winePrices.retract };
  winePrices.contribute = async (a) => { llamadas.push(["contribute", a.price]); };
  winePrices.retract = async () => { llamadas.push(["retract"]); };
  try {
    const repuesto = vino([lote(2, 2), { addedAt: new Date("2026-12-01"), quantity: 1, remaining: 1 }], { name: "Malbec", winery: "Catena", varietal: "Malbec" });
    // desdeStock equivocado: el filtro no matchea → 409, sin tocar precios.
    const conflicto = await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 99, precioAntes: 100 });
    assert.ok(conflicto.error);
    assert.deepEqual(llamadas, []);
    // Un precio inválido (negativo, NaN, por encima del tope del validador de vinos) no se escribe.
    for (const malo of [-5, 0, Number.NaN, 100000001, "100", 1e12]) {
      await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 3, precioAntes: malo });
    }
    assert.deepEqual(llamadas, []);
    // Un precio válido en el tope se acepta.
    await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 3, precioAntes: 100000000 });
    assert.deepEqual(llamadas, [["contribute", 100000000]]);
  } finally {
    winePrices.contribute = o.c;
    winePrices.retract = o.r;
  }
});

// ─── createWine «lo tomé afuera» ────────────────────────────────────────────────

const conFusionAfuera = async (existente, previoDelUpdate, fn) => {
  const o = { find: Wine.find, foau: Wine.findOneAndUpdate, uupd: User.updateOne };
  const stats = [];
  let busquedas = 0;
  Wine.find = () => ({ select: async () => { busquedas += 1; return [existente]; } });
  Wine.findOneAndUpdate = async () => previoDelUpdate;
  User.updateOne = async (_f, p) => { stats.push(p); return {}; };
  try {
    return await fn({ stats, busquedas: () => busquedas });
  } finally {
    Wine.find = o.find;
    Wine.findOneAndUpdate = o.foau;
    User.updateOne = o.uupd;
  }
};
const MALBEC = { name: "Catena Alta Malbec", winery: "Catena Zapata", varietal: "Malbec", vintage: "2019", quantity: 0 };
const existenteMalbec = { _id: "w1", name: "Catena Alta Malbec", winery: "Catena Zapata", varietal: "Malbec", vintage: 2019, quantity: 1 };

test("A. «lo tomé afuera» de un vino sin probar suma +1 probado; de uno ya probado, no suma", async () => {
  await conFusionAfuera(existenteMalbec, { ...existenteMalbec, tasted: false, consumptionCount: 0 }, async ({ stats }) => {
    await winesService.createWine("user-1", MALBEC);
    assert.equal(stats.length, 1);
    assert.equal(stats[0][0].$set["stats.tastedWines"].$max[1].$add[1], 1);
  });
  await conFusionAfuera(existenteMalbec, { ...existenteMalbec, tasted: true, consumptionCount: 2 }, async ({ stats }) => {
    await winesService.createWine("user-1", MALBEC);
    assert.equal(stats.length, 0);
  });
});

test("A. `previo` y el delta salen del estado que el UPDATE cambió, no de la lectura vieja (otro pedido se coló)", async () => {
  // La búsqueda vio «sin probar», pero cuando corrió el update otro pedido ya lo había marcado: previo.tasted es true.
  const lectura = { ...existenteMalbec, tasted: false, consumptionCount: 0 };
  const previoReal = { ...existenteMalbec, tasted: true, consumptionCount: 1, lastConsumedAt: new Date(T2) };
  await conFusionAfuera(lectura, previoReal, async ({ stats }) => {
    const r = await winesService.createWine("user-1", MALBEC);
    assert.deepEqual(r.previo, { tasted: true, consumptionCount: 1, lastConsumedAt: new Date(T2) });
    assert.equal(r.wine.consumptionCount, 2);
    assert.equal(stats.length, 0, "no cuenta un probado que ya estaba");
  });
});

test("A. si el vino se borró entre la búsqueda y el update no hay 500 por `full` null: se reintenta y, si sigue, es un 409", async () => {
  await conFusionAfuera(existenteMalbec, null, async ({ busquedas }) => {
    await assert.rejects(
      () => winesService.createWine("user-1", MALBEC),
      (e) => e.codigo === "CONFLICTO_DE_STOCK"
    );
    assert.equal(busquedas(), 2, "volvió a decidir una vez");
  });
  // Lo mismo con la reposición con botellas.
  await conFusionAfuera(existenteMalbec, null, async () => {
    await assert.rejects(() => winesService.createWine("user-1", { ...MALBEC, quantity: 2 }), (e) => e.codigo === "CONFLICTO_DE_STOCK");
  });
});

// ─── el evaluador contra la doc de Mongo (null y faltantes) y vinos viejos ─────

test("evaluador: los null y faltantes se portan como en Mongo (aritmética null, null < número, $min/$max ignoran null)", () => {
  assert.equal(evalE({ $subtract: [null, 1] }, {}), null);
  assert.equal(evalE({ $subtract: ["$falta", 1] }, {}), null);
  assert.equal(evalE({ $add: [1, "$falta"] }, {}), null);
  assert.equal(evalE({ $gt: [null, 0] }, {}), false, "en BSON null < 0 (JS decía null > -1)");
  assert.equal(evalE({ $gt: [1, "$falta"] }, {}), true);
  assert.equal(evalE({ $lt: ["$falta", 0] }, {}), true);
  assert.equal(evalE({ $min: [null, "$falta"] }, {}), null);
  assert.equal(evalE({ $max: [null, 3] }, {}), 3);
  assert.equal(evalE({ $ifNull: ["$falta", 5] }, {}), 5);
  assert.equal(evalE({ $sum: [null, 2, 3] }, {}), 5, "$sum ignora lo no numérico");
});

test("vino viejo SIN `lots`: se normaliza a un lote con su quantity y se opera sobre él", async () => {
  const viejo = { _id: "w1", quantity: 3, tasted: false, createdAt: new Date("2020-01-01") };
  const r = await correr(viejo, { delta: -1 });
  assert.equal(r.wine.quantity, 2);
  assert.equal(r.wine.lots.length, 1);
  assert.deepEqual([r.wine.lots[0].quantity, r.wine.lots[0].remaining], [3, 2]);
  assert.equal(r.salida.aplicado, -1);
});

test("lote SIN `remaining` (anterior a la separación): se lo toma como completo y no tiene hueco para devolver", async () => {
  const sinRemaining = { _id: "w1", quantity: 4, tasted: false, lots: [{ addedAt: new Date("2019-01-01"), quantity: 4 }] };
  const consumido = await correr(sinRemaining, { delta: -1 });
  assert.equal(consumido.wine.lots[0].remaining, 3);
  assert.equal(consumido.wine.quantity, 3);
  // Sin `remaining` el hueco es 0 (misma regla en el filtro y en el pipeline): devolver es conflicto, no un lote inflado.
  const devolver = await correr(sinRemaining, { delta: 1, undoQuit: true, desdeStock: 4 });
  assert.ok(devolver.error && devolver.error.codigo === "CONFLICTO_DE_STOCK");
  // Y la expresión de devolver con tope, ejecutada sola sobre ese lote, no cambia nada (misma regla que el hueco).
  const { buildStockStages } = require("../src/utils/lots");
  const solo = aplicarPipeline(buildStockStages("returnCapped", { $literal: 2 }), { quantity: 4, lots: [{ addedAt: new Date("2019-01-01"), quantity: 4 }] });
  assert.equal(solo.lots[0].remaining, 4);
  assert.equal(solo.quantity, 4);
});

// ─── tercera tanda: bordes del CAS ──────────────────────────────────────────────

test("CAS: un vino legacy SIN el campo `quantity` en la base (Mongoose hidrata el default 1) igual matchea y se ajusta", async () => {
  // En la base: sólo lotes (4 botellas) y ningún `quantity`. Mongoose, al leer, inventa quantity = 1 por el default.
  const enBase = { _id: "w1", lots: [{ addedAt: new Date("2019-01-01"), quantity: 4, remaining: 4 }], tasted: false, consumptionCount: 0 };
  const hidratado = { ...enBase, quantity: 1 };
  const r = await correr(enBase, { delta: -1 }, { hidratado });
  assert.equal(r.error, undefined);
  assert.ok(r.wine, "el filtro CAS matcheó (no es un 404/409 falso)");
  assert.equal(r.wine.quantity, 3);
  assert.equal(r.salida.antes, 4, "el stock de antes sale de los lotes, no del default del schema");
  assert.equal(r.salida.aplicado, -1);
});

test("CAS: un vino legacy sin lotes ni `quantity` usa el default del schema (1) en la lectura y en el filtro", async () => {
  const enBase = { _id: "w1", tasted: false };
  const r = await correr(enBase, { delta: 1 }, { hidratado: { ...enBase, quantity: 1, lots: [] } });
  assert.equal(r.error, undefined);
  assert.ok(r.wine);
});

test("CAS: un lote sin `remaining` cuenta como completo en el filtro (misma regla que el pipeline)", async () => {
  const enBase = { _id: "w1", lots: [{ addedAt: new Date("2019-01-01"), quantity: 4 }], quantity: 4, tasted: false };
  const r = await correr(enBase, { delta: -1 });
  assert.ok(r.wine);
  assert.equal(r.salida.antes, 4);
});

test("2. si el update no matchea y al releer el vino está IGUAL (ABA), se reintenta: nunca un 404 falso para un vino que existe", async () => {
  const o = { foau: Wine.findOneAndUpdate, findOne: Wine.findOne };
  const filtros = [];
  const estado = { tasted: false, quantity: 3, consumptionCount: 0, lots: [] };
  Wine.findOne = () => ({ select: async () => estado });
  Wine.findOneAndUpdate = async (f) => {
    filtros.push(f);
    // Con la condición de estado (CAS) no matchea (otro pedido lo cambió y lo devolvió: ABA); sin ella, sí.
    return f.$and ? null : { _id: "w1", tasted: false, quantity: 2 };
  };
  try {
    const wine = await winesService.adjustStock("u1", "w1", { delta: -1 });
    assert.ok(wine, "no es null (404)");
    assert.equal(filtros.length, 3, "dos intentos con CAS y el último sin condición");
    assert.equal(filtros.at(-1).$and, undefined);
  } finally {
    Wine.findOneAndUpdate = o.foau;
    Wine.findOne = o.findOne;
  }
});

test("3. returnToLots: si la suma de `lotes[].n` no es la cantidad pedida se descartan los `lotes` y se usa el tope general", async () => {
  const A = lote(6, 3, { anio: 19 });
  const B = lote(6, 4, { anio: 24 }); // hueco A 3, B 2
  const doc = vino([A, B]); // 7
  // Pide devolver 1 pero los lotes suman 3: no se puede dejar que `lotes` devuelva más que `delta`.
  const r = await correr(doc, { delta: 1, undoQuit: true, desdeStock: 7, lotes: [{ addedAt: A.addedAt.toISOString(), n: 3 }] });
  assert.equal(r.error, undefined);
  assert.equal(r.wine.quantity, 8, "sólo se devolvió 1");
  assert.deepEqual(r.wine.lots.map((l) => l.remaining), [3, 5], "al último lote con hueco, por el respaldo");
  // Si la suma coincide, se usan.
  const ok = await correr(doc, { delta: 2, undoQuit: true, desdeStock: 7, lotes: [{ addedAt: A.addedAt.toISOString(), n: 2 }] });
  assert.deepEqual(ok.wine.lots.map((l) => l.remaining), [5, 4]);
});

test("4. `restockedAntes` sólo se aplica cuando la op fue «unrestock»: un restock con undoRestock:true no pisa restockedAt", async () => {
  const doc = vino([lote(2, 2)], { restockedAt: NOW });
  const reponer = await correr(doc, { delta: 1, undoRestock: true, restockedAntes: "2026-05-01T10:00:00.000Z" });
  assert.equal(reponer.wine.restockedAt.toISOString(), NOW.toISOString(), "es una reposición común: restockedAt no se toca");
  const deshacer = await correr(doc, { delta: -1, undoRestock: true, restockedAntes: "2026-05-01T10:00:00.000Z" });
  assert.equal(deshacer.wine.restockedAt.toISOString(), "2026-05-01T10:00:00.000Z");
  const fijar = await correr(doc, { quantity: 1, undoRestock: true, restockedAntes: "2026-05-01T10:00:00.000Z" });
  assert.equal(fijar.wine.restockedAt.toISOString(), NOW.toISOString());
});

test("6. lotesQuitados: un lote sin `remaining` cuenta como completo (misma regla que el hueco)", async () => {
  // Antes del update el lote no tenía `remaining` (= 4); el pipeline lo normaliza y consume 1 → quedan 3.
  const enBase = { _id: "w1", lots: [{ addedAt: new Date("2019-01-01"), quantity: 4 }], quantity: 4, tasted: false };
  const r = await correr(enBase, { quantity: 3 });
  assert.deepEqual(r.salida.lotes, [{ addedAt: new Date("2019-01-01").toISOString(), n: 1 }]);
});

// ─── cuarta tanda: las precondiciones de stock con un vino SIN `quantity` guardado ─

/** Un vino viejo: en la base sólo hay lotes (o nada), ningún campo `quantity`. */
const sinQuantity = (lots, extra = {}) => ({ _id: "w1", lots, tasted: false, consumptionCount: 0, ...extra });

test("1. abrir una botella de un vino SIN `quantity` guardado no da un 409 falso: el stock sale de los lotes", async () => {
  const doc = sinQuantity([{ addedAt: new Date("2019-01-01"), quantity: 4, remaining: 4 }]);
  const r = await correr(doc, { delta: -1, markTasted: true }, { hidratado: { ...doc, quantity: 1 } });
  assert.equal(r.error, undefined);
  assert.equal(r.wine.quantity, 3);
  assert.equal(r.wine.consumptionCount, 1);
  // Y abrir MÁS de lo que hay sigue siendo conflicto (la precondición existe y compara contra los lotes).
  const demasiadas = await correr(doc, { delta: -5, markTasted: true });
  assert.ok(demasiadas.error && demasiadas.error.codigo === "CONFLICTO_DE_STOCK");
});

test("1. un vino viejo sin lotes ni `quantity` vale 1 botella (default del schema): abrir 1 anda, abrir 2 es conflicto", async () => {
  const doc = sinQuantity([]);
  const una = await correr(doc, { delta: -1, markTasted: true }, { hidratado: { ...doc, quantity: 1, lots: [] } });
  assert.equal(una.error, undefined);
  const dos = await correr(doc, { delta: -2, markTasted: true }, { hidratado: { ...doc, quantity: 1, lots: [] } });
  assert.ok(dos.error && dos.error.codigo === "CONFLICTO_DE_STOCK");
});

test("1. undoRestock y undoQuit con `desdeStock` sobre un vino SIN `quantity` guardado comparan contra los lotes", async () => {
  const repuesto = sinQuantity([
    { addedAt: new Date("2019-01-01"), quantity: 2, remaining: 2 },
    { addedAt: new Date("2026-12-01"), quantity: 1, remaining: 1 },
  ]);
  const ok = await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 3 });
  assert.equal(ok.error, undefined);
  assert.equal(ok.wine.quantity, 2);
  const otro = await correr(repuesto, { delta: -1, undoRestock: true, desdeStock: 9 });
  assert.ok(otro.error && otro.error.codigo === "CONFLICTO_DE_STOCK");
  // Sin desdeStock: alcanza con que haya las botellas para quitar.
  const sin = await correr(repuesto, { delta: -1, undoRestock: true });
  assert.equal(sin.error, undefined);

  const corregido = sinQuantity([{ addedAt: new Date("2019-01-01"), quantity: 5, remaining: 1 }]);
  const quit = await correr(corregido, { delta: 2, undoQuit: true, desdeStock: 1 });
  assert.equal(quit.error, undefined);
  assert.equal(quit.wine.quantity, 3);
  const quitMal = await correr(corregido, { delta: 2, undoQuit: true, desdeStock: 4 });
  assert.ok(quitMal.error && quitMal.error.codigo === "CONFLICTO_DE_STOCK");
});

test("1. las precondiciones de stock conviven con el CAS y distinguen 404 de 409 (hay más claves que `_id` y `userId`)", async () => {
  const doc = sinQuantity([{ addedAt: new Date("2019-01-01"), quantity: 4, remaining: 4 }]);
  const r = await correr(doc, { delta: -1, markTasted: true });
  assert.ok(Object.keys(r.filtro).length > 2);
  assert.ok(Array.isArray(r.filtro.$and) && r.filtro.$and.length >= 2, "CAS + la precondición, juntos en `$and`");
  assert.equal(r.filtro.quantity, undefined, "no queda ninguna comparación contra el campo `quantity`");
});

// ─── 6. tope de largo de `lots` al reponer ─────────────────────────────────────

test("6. reponer no deja crecer `lots` sin límite: con el tope de lotes lleno, es un conflicto y no se escribe", async () => {
  const { MAX_LOTES } = require("../src/utils/lots");
  assert.equal(MAX_LOTES, 200);
  const lleno = vino(Array.from({ length: MAX_LOTES }, (_, i) => ({ addedAt: new Date(2000 + (i % 25), 0, 1 + Math.floor(i / 25)), quantity: 1, remaining: 1 })));
  const r = await correr(lleno, { delta: 1 });
  assert.ok(r.error && r.error.codigo === "CONFLICTO_DE_STOCK", "no se agrega el lote 201");
  assert.equal(r.wine, undefined);
  // «Dejar en N» hacia arriba también agrega un lote.
  const fijar = await correr(lleno, { quantity: MAX_LOTES + 5 });
  assert.ok(fijar.error && fijar.error.codigo === "CONFLICTO_DE_STOCK");
  // Con un lugar libre sí anda; y consumir o deshacer con el tope lleno no se bloquea.
  const casiLleno = vino(lleno.lots.slice(1));
  const ok = await correr(casiLleno, { delta: 1 });
  assert.equal(ok.error, undefined);
  assert.equal(ok.wine.lots.length, MAX_LOTES);
  const consumir = await correr(lleno, { delta: -1 });
  assert.equal(consumir.error, undefined);
});

test("reponer con precio: queda en el lote nuevo de ESE vino, aporta al promedio y dice el precio de antes", async () => {
  const llamadas = [];
  const original = winePrices.contribute;
  winePrices.contribute = async (a) => { llamadas.push(a); };
  try {
    const doc = vino([lote(1, 0)], { name: "Nicasia", winery: "Catena", varietal: "Blend", purchase: { price: 9000 } });
    const r = await correr(doc, { delta: 2, price: 12500 });
    assert.equal(r.error, undefined);
    assert.equal(r.wine.quantity, 2);
    assert.equal(r.wine.lots.length, 2);
    assert.equal(r.wine.lots[1].price, 12500);
    assert.equal(r.salida.precioAntes, 9000);
    assert.equal(llamadas.length, 1);
    assert.equal(llamadas[0].price, 12500);
    assert.equal(llamadas[0].userId, "u1");

    llamadas.length = 0;
    const sinPrecio = await correr(doc, { delta: 1 });
    assert.equal("precioAntes" in sinPrecio.salida, false);
    assert.equal(llamadas.length, 0);
  } finally {
    winePrices.contribute = original;
  }
});

test("el precio de antes es el de la última recompra, no sólo el cargado en el vino", async () => {
  const original = winePrices.contribute;
  winePrices.contribute = async () => {};
  try {
    const doc = vino([lote(1, 0), lote(1, 1, { anio: 24, price: 100 })], { name: "Nicasia", winery: "Catena", varietal: "Blend" });
    const r = await correr(doc, { delta: 1, price: 200 });
    assert.equal(r.salida.precioAntes, 100, "deshacer vuelve a la muestra de 100 en vez de retirarla");
  } finally {
    winePrices.contribute = original;
  }
});

test("borrar un vino retira del promedio también el precio que vino en una recompra", async () => {
  const o = { f: Wine.findOne, d: Wine.deleteOne, uf: User.findById, uu: User.updateOne, r: winePrices.retract };
  const retirados = [];
  winePrices.retract = async (a) => { retirados.push(a); };
  User.findById = async () => ({ _id: "u1", email: "a@example.test", role: "user" });
  User.updateOne = async () => ({});
  Wine.deleteOne = async () => ({ deletedCount: 1 });
  try {
    for (const [lots, veces] of [[[lote(1, 0), lote(1, 1, { anio: 24, price: 100 })], 1], [[lote(1, 1)], 0]]) {
      retirados.length = 0;
      Wine.findOne = async () => vino(lots, { name: "Nicasia", winery: "Catena", varietal: "Blend" });
      assert.equal(await winesService.deleteWine("u1", "w1"), true);
      assert.equal(retirados.length, veces);
    }
  } finally {
    Wine.findOne = o.f;
    Wine.deleteOne = o.d;
    User.findById = o.uf;
    User.updateOne = o.uu;
    winePrices.retract = o.r;
  }
});

test("reponer con un precio que no es creíble es 400 y no escribe nada", async () => {
  for (const price of [0, -5, "12500", Number.NaN, Number.POSITIVE_INFINITY, 100000001, { $gt: 0 }]) {
    const r = await correr(vino([lote(1, 1)]), { delta: 1, price });
    assert.equal(r.error?.codigo, "PARAMETROS_INVALIDOS", String(price));
    assert.equal(r.etapas, undefined);
  }
});
