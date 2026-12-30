const test = require("node:test");
const assert = require("node:assert/strict");

const sommelier = require("../src/services/sommelier.service");
const historialSvc = require("../src/services/sommelierHistory.service");
const SommelierAnswer = require("../src/models/sommelierAnswer.model");
const Wine = require("../src/models/wine.model");
const WineWish = require("../src/models/wineWish.model");
const User = require("../src/models/user.model");
const { ask, askStream, ofreceSinStock } = require("../src/controllers/sommelier.controller");
const { esPreguntaDeInventario, usaTuBodega, contextoDePregunta } = require("../src/data/sommelierDomain");

/**
 * ── EL BUG REAL: "¿QUÉ VINOS TENGO?" → VINOS TOMADOS Y YA SIN STOCK ─────────
 *
 * La forma exacta se contestaba desde la base, pero otras formas de preguntar lo
 * mismo («¿qué vinos me quedan?», «mostrame mis vinos») iban al modelo, que recibía
 * los nombres de los tomados bajo el título «SU BODEGA» y sin decir que estaban en
 * cero. Y «¿tengo algún otro Malbec?» iba sin bodega y se guardaba en la caché.
 */
const EN_CASA = { _id: "a", name: "Finca Prueba Malbec", winery: "Finca Prueba", varietal: "Malbec", type: "red", quantity: 2 };
const TOMADO = {
  _id: "b", name: "Quebrada Inventada", winery: "Bodega Inventada", varietal: "Syrah", type: "red",
  quantity: 0, tasted: true, rating: 5, lastConsumedAt: new Date("2026-12-01T15:00:00Z"),
};

const cadena = (valor) => () => {
  const c = { select: () => c, sort: () => c, limit: () => c, lean: async () => valor };
  return c;
};

/** `ask` entero, con la base y el modelo simulados. Devuelve lo que salió y lo que recibió el modelo. */
const preguntar = async (question, wines, { history = [], respuesta = "Del modelo.", wishes = [], body = {}, wineFind } = {}) => {
  const restaurar = [];
  const parchar = (objeto, clave, valor) => {
    const original = objeto[clave];
    objeto[clave] = valor;
    restaurar.push(() => { objeto[clave] = original; });
  };
  let args = null;
  let usoCache = false;
  let guardado = null;
  parchar(Wine, "find", wineFind || cadena(wines));
  parchar(WineWish, "find", cadena(wishes));
  parchar(User, "findById", cadena(null));
  parchar(SommelierAnswer, "findOne", () => { usoCache = true; return { lean: async () => null }; });
  parchar(SommelierAnswer, "updateOne", async () => { usoCache = true; });
  parchar(historialSvc, "guardarTurnoDetallado", async (a) => { guardado = a; return { id: "c", mensajeId: "m" }; });
  parchar(sommelier, "preguntar", async (a) => {
    args = a;
    return { answer: respuesta, picks: [], followups: [], offTopic: false, recipeFor: "" };
  });
  const res = { status(s) { this.statusCode = s; return this; }, json(b) { this.body = b; return this; } };
  try {
    await ask({ user: { id: "u1" }, body: { question, history, ...body } }, res, (e) => { throw e; });
  } finally {
    restaurar.forEach((r) => r());
  }
  return { data: res.body.data, status: res.statusCode, args, usoCache, guardado };
};

/** El prompt que hubiera recibido Gemini con esos argumentos. */
const promptDe = (args) =>
  sommelier.armarPrompt({
    question: args.question,
    history: args.history,
    cellar: sommelier.resumirBodega(args.wines, new Date("2026-12-20T15:00:00Z"), args),
    conBodega: args.bodegaCargada,
    conTomados: args.conTomados,
    wines: args.wines,
  });

const VARIANTES = [
  "¿Qué vinos tengo?", "¿Qué vinos me quedan?", "¿Qué botellas me quedan?", "¿Qué vinos tengo para tomar?",
  "¿Qué vinos tengo para abrir hoy?", "¿Cuáles tengo?", "¿Cuáles son mis vinos?", "Mostrame mis vinos",
  "¿Qué vinos hay en mi bodega?", "¿Qué hay en la bodega?", "¿Qué hay en stock?", "¿Qué tenemos en casa?",
  "Mi bodega", "Hola, ¿qué vinos tengo?", "¿Cuántos vinos tengo?", "¿Tengo algún vino?",
];

test("cada forma de preguntar qué tengo se contesta sólo con stock, sin pasar por el modelo ni por la caché", async () => {
  for (const q of VARIANTES) {
    const { data, args, usoCache } = await preguntar(q, [TOMADO, EN_CASA]);
    assert.equal(args, null, `fue al modelo: ${q}`);
    assert.equal(usoCache, false, `tocó la caché: ${q}`);
    assert.match(data.answer, /Finca Prueba Malbec/, q);
    assert.doesNotMatch(JSON.stringify(data), /Quebrada Inventada/, q);
    assert.deepEqual(data.wines.map((w) => w._id), ["a"], q);
  }
});

test("sin stock lo dice, aunque haya vinos tomados", async () => {
  for (const q of VARIANTES) {
    const { data } = await preguntar(q, [TOMADO]);
    assert.match(data.answer, /No tenés nada en stock ahora/, q);
    assert.deepEqual(data.wines, [], q);
  }
});

test("lo que no pide la lista del stock no se contesta con la lista", () => {
  for (const q of [
    "¿Qué tengo que tener en cuenta para guardar un vino?", "¿Qué vino tengo que comprar?", "Tengo una cena con pescado",
    "Tengo un Malbec, ¿con qué va?", "¿Qué va bien con lo que tengo?", "¿Qué vinos ya tomé?", "¿Qué vinos tomados tengo?",
    "Tengo un vino abierto hace dos días", "¿Cuáles son mis vinos favoritos?", "¿Qué vinos ya no tengo?", "¿Qué tintos y blancos tengo?",
    "¿Qué vinos tengo de la bodega Catena?", "¿Qué vinos de Mendoza tengo?", "¿Qué vinos tengo de Mendoza?", "¿Qué vinos tengo y cuáles me recomendás?",
  ]) {
    assert.equal(esPreguntaDeInventario(q), false, q);
  }
  assert.equal(esPreguntaDeInventario("¿Qué vinos tengo de la bodega?"), true);
});

test("toda pregunta de inventario carga la bodega: si no, contesta el modelo a ciegas", () => {
  for (const q of [...VARIANTES, "¿Tengo algún otro Malbec?", "¿Qué vinos de Mendoza tengo?", "¿Cuáles vinos tengo?", "¿Qué vinos quedan?", "¿Cuántas botellas hay en casa?", "¿Cuántos tintos y blancos tengo?", "¿Tengo Rutini?", "¿Cuántos vinos tomé?", "¿Qué vinos me gustaron?"]) assert.equal(usaTuBodega(q), true, q);
});

test("si la pregunta no es sobre lo tomado, el modelo no recibe el nombre de ningún vino en cero", async () => {
  const { args } = await preguntar("¿Cuál abro hoy?", [TOMADO, EN_CASA]);
  const prompt = promptDe(args);
  assert.match(prompt, /Finca Prueba Malbec/);
  assert.doesNotMatch(prompt, /Quebrada Inventada/);
  // El gusto sigue viajando: uvas y bodegas, no botellas.
  assert.match(prompt, /GUSTO SEGÚN LO QUE TOMÓ[^\n]*Syrah[^\n]*Bodega Inventada/);
});

test("si pregunta por lo que tomó, viajan los nombres y cada uno dice si le quedan", async () => {
  const { args } = await preguntar("¿Qué vinos ya tomé?", [TOMADO, { ...EN_CASA, tasted: true }]);
  const prompt = promptDe(args);
  assert.match(prompt, /Quebrada Inventada \(5\/5\)[^\n]*sin stock/);
  assert.match(prompt, /Finca Prueba Malbec · [^\n]*quedan 2/);
});

test("con el stock en cero, el contexto lo dice explícito", async () => {
  const { args } = await preguntar("¿Cuál abro hoy?", [TOMADO]);
  assert.match(promptDe(args), /SU BODEGA\nEN CASA AHORA: ninguna botella/);
});

test("una repregunta corta sobre la bodega vuelve a mirar el stock de hoy, no lo que quedó dicho", async () => {
  const history = [
    { role: "user", text: "¿Qué vinos tengo?" },
    { role: "assistant", text: "Tenés Quebrada Inventada.", wines: [{ name: "Quebrada Inventada" }] },
  ];
  const { args } = await preguntar("¿y cuál es mejor?", [TOMADO, EN_CASA], { history });
  assert.equal(args.bodegaCargada, true);
  const prompt = promptDe(args);
  assert.match(prompt, /- Quebrada Inventada · hoy sin stock/);
  assert.match(prompt, /el stock pudo cambiar/);
});

test("la charla decide si van los tomados sólo cuando la pregunta no dice nada por sí misma", () => {
  const history = [{ role: "user", text: "¿Qué vinos ya tomé?" }];
  assert.deepEqual(contextoDePregunta("¿y el anterior?", history), { personal: true, conTomados: true });
  assert.deepEqual(contextoDePregunta("¿cuál abro hoy?", history), { personal: true, conTomados: false });
  assert.deepEqual(contextoDePregunta("¿Qué es un Malbec?"), { personal: false, conTomados: false });
});

test("si el modelo igual ofrece un vino en cero, sale el stock real en su lugar", async () => {
  const { data, guardado } = await preguntar("¿Cuál abro hoy?", [TOMADO, EN_CASA], { respuesta: "Tenés un gran Quebrada Inventada para esta noche." });
  assert.doesNotMatch(data.answer, /Quebrada/);
  assert.match(data.answer, /Finca Prueba Malbec/);
  assert.match(data.answer, /Me corrijo/);
  assert.deepEqual(data.wines.map((w) => w._id), ["a"]);
  assert.equal(data.followups.includes("¿Cuál abro hoy?"), false);
  assert.equal(guardado.data.answer, data.answer);
});

test("ofreceSinStock no confunde hablar de un vino con decir que lo tiene", () => {
  const wines = [TOMADO, EN_CASA];
  assert.equal(ofreceSinStock("Abrí el Quebrada Inventada.", wines), true);
  // Encontrado en la app corriendo: un «sin» o un «no» cualquiera no aclaran nada.
  assert.equal(ofreceSinStock("Tenés un gran Quebrada Inventada para esta noche, abrilo sin dudar.", wines), true);
  assert.equal(ofreceSinStock("En tu bodega está Quebrada Inventada, no te lo pierdas.", wines), true);
  assert.equal(ofreceSinStock("Tenés el Vino Deseado.", wines, [{ name: "Vino Deseado" }]), true);
  for (const a of [
    "Lo último que tomaste fue Quebrada Inventada.",
    "Ya no tenés Quebrada Inventada, pero te queda Finca Prueba Malbec.",
    "Tenés Finca Prueba Malbec. Quebrada Inventada fue tu mejor puntuado.",
    "Si querés comprar algo para tener en casa, Quebrada Inventada es buena opción.",
  ]) assert.equal(ofreceSinStock(a, wines), false, a);
  for (const a of [
    "En tu bodega no figura Quebrada Inventada.",
    "De lo que tenés en casa, el Finca Prueba Malbec va mejor que el Quebrada Inventada.",
    "Abrí el Quebrada Inventada media hora antes.",
    "Quebrada Inventada ya se te terminó, pero en casa te espera el Finca Prueba Malbec.",
  ]) assert.equal(ofreceSinStock(a, wines), false, a);
  const deseos = [{ name: "Vino Deseado" }];
  for (const a of ["El Vino Deseado que tenés anotado va perfecto.", "Tenés el Vino Deseado anotado para conseguir.", "Si tenés ganas de algo nuevo, buscá el Vino Deseado."]) {
    assert.equal(ofreceSinStock(a, wines, deseos), false, a);
  }
  for (const a of ["Tenés Finca Prueba Malbec y Quebrada Inventada.", "Tenés el Quebrada Inventada, que ya probaste y te encantó."]) assert.equal(ofreceSinStock(a, wines), true, a);
  assert.equal(ofreceSinStock("Tenés estos vinos:\n- Quebrada Inventada\n- Finca Prueba Malbec", wines), true);
  assert.equal(ofreceSinStock("En tu lista de deseos tenés Vino Deseado.", wines, deseos), false);
  assert.equal(ofreceSinStock("Como te gustó Quebrada Inventada, abrí el Finca Prueba Malbec.", wines), false);
  // Un punto adentro del nombre no lo esconde, y si la persona preguntó por ese vino no se la corrige.
  assert.equal(ofreceSinStock("Tenés el D.V. Inventado.", [{ name: "D.V. Inventado", quantity: 0 }]), true);
  assert.equal(ofreceSinStock("Abrí el Quebrada Inventada.", wines, [], "¿cómo sirvo el Quebrada Inventada?"), false);
  // Otra cosecha del mismo vino sigue en stock.
  assert.equal(ofreceSinStock("Abrí el Finca Prueba Malbec.", [EN_CASA, { ...EN_CASA, _id: "z", quantity: 0 }]), false);
});

test("un guardado para conseguir tampoco se ofrece como propio", async () => {
  const { data } = await preguntar("¿Cuál abro hoy?", [EN_CASA], { respuesta: "Tenés el Vino Deseado.", wishes: [{ name: "Vino Deseado" }] });
  assert.match(data.answer, /Me corrijo/);
});

test("«otra opción» que ofrece un vino en cero no pisa la respuesta anterior", async () => {
  const { status, guardado } = await preguntar("¿Cuál abro hoy?", [TOMADO, EN_CASA], {
    respuesta: "Tenés el Quebrada Inventada.",
    body: { regenerar: true, evitar: "x", reemplazaMensajeId: "m1" },
  });
  assert.equal(status, 503);
  assert.equal(guardado, null);
});

test("si no se pudo leer el stock, no se afirma que no tiene nada", async () => {
  const wineFind = (filtro) => {
    const c = { select: () => c, sort: () => c, limit: () => c, lean: async () => { if (!filtro.tasted) throw new Error("Mongo caído"); return [TOMADO]; } };
    return c;
  };
  for (const q of ["¿Cuál abro hoy?", "¿Qué vinos tengo?"]) {
    const { data } = await preguntar(q, [], { wineFind, respuesta: "Tenés el Quebrada Inventada." });
    assert.doesNotMatch(data.answer, /en stock|ninguna botella/, q);
  }
});

test("«¿tengo más tintos?» y «¿tengo algún otro Malbec?» filtran el stock, sin modelo ni caché", async () => {
  const blanco = { _id: "w", name: "Blanco de Prueba", varietal: "Torrontés", type: "white", quantity: 1 };
  for (const q of ["¿Tengo algún otro Malbec?", "¿Tengo más tintos?"]) {
    const { data, args, usoCache } = await preguntar(q, [EN_CASA, blanco, TOMADO]);
    assert.equal(args, null, q);
    assert.equal(usoCache, false, q);
    assert.deepEqual(data.wines.map((w) => w._id), ["a"], q);
  }
});

test("las preguntas por puntaje o favoritos llevan los tomados", () => {
  for (const q of ["¿Cuál de mis vinos tiene más puntaje?", "¿Cuál fue mi favorito?", "¿Cuáles son mis mejores vinos?", "¿Cuál fue mi último vino?", "¿Qué vinos se me terminaron?"]) {
    assert.deepEqual(contextoDePregunta(q), { personal: true, conTomados: true }, q);
  }
});

test("«¿qué abrimos hoy?» pide una botella: no lleva los tomados", () => {
  for (const q of ["¿Qué abrimos hoy?", "¿Qué tomamos con el asado?"]) assert.equal(contextoDePregunta(q).conTomados, false, q);
  assert.equal(contextoDePregunta("¿Cuál fue el último que tomamos?").conTomados, true);
});

test("un historial gigante no traba el servidor", () => {
  const [turno] = sommelier.recortarHistorial([{ role: "user", text: "hay mas ".repeat(25000) }]);
  assert.equal(turno.text.length, 300);
});

// ── Con el servicio de verdad y la red simulada: lo que de verdad le llega a Gemini ─────
const conGemini = async (respuesta, correr) => {
  const antes = { fetch: globalThis.fetch, clave: process.env.GEMINI_API_KEY };
  const prompts = [];
  process.env.GEMINI_API_KEY = "simulada";
  globalThis.fetch = async (url, opciones) => {
    prompts.push(JSON.parse(opciones.body).contents[0].parts[0].text);
    const cuerpo = { candidates: [{ content: { parts: [{ text: JSON.stringify({ answer: respuesta, picks: [], followups: [] }) }] }, finishReason: "STOP" }] };
    return String(url).includes("stream")
      ? new Response(`data: ${JSON.stringify(cuerpo)}\n\n`, { headers: { "content-type": "text/event-stream" } })
      : Response.json(cuerpo);
  };
  try {
    return { resultado: await correr(), prompts };
  } finally {
    globalThis.fetch = antes.fetch;
    if (antes.clave === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = antes.clave;
  }
};

test("el servicio respeta conTomados en las dos vías, entera y en vivo", async () => {
  for (const via of ["preguntar", "preguntarEnVivo"]) {
    const base = { question: "¿Cuál abro hoy?", wines: [TOMADO, EN_CASA], bodegaCargada: true };
    const sin = await conGemini("Un Malbec.", () => sommelier[via]({ ...base, conTomados: false }));
    assert.match(sin.prompts[0], /EN CASA AHORA \(1\)/, via);
    assert.doesNotMatch(sin.prompts[0], /Quebrada Inventada/, via);
    const con = await conGemini("Un Malbec.", () => sommelier[via]({ ...base, conTomados: true }));
    assert.match(con.prompts[0], /Quebrada Inventada[^\n]*sin stock/, via);
  }
});

test("en vivo, el cierre corrige una oferta falsa y eso es lo que se guarda", async () => {
  const original = { find: Wine.find, wish: WineWish.find, user: User.findById, guardar: historialSvc.guardarTurnoDetallado };
  let guardado = null;
  Wine.find = cadena([TOMADO, EN_CASA]);
  WineWish.find = cadena([]);
  User.findById = cadena(null);
  historialSvc.guardarTurnoDetallado = async (a) => { guardado = a; return { id: "c", mensajeId: "m" }; };
  let salida = "";
  const res = { writeHead() {}, on() {}, write: (t) => { salida += t; }, end() {} };
  try {
    await conGemini("Tenés un gran Quebrada Inventada para esta noche.", () =>
      askStream({ user: { id: "u1" }, body: { question: "¿Cuál abro hoy?" } }, res, (e) => { throw e; }));
  } finally {
    Wine.find = original.find; WineWish.find = original.wish; User.findById = original.user; historialSvc.guardarTurnoDetallado = original.guardar;
  }
  const final = JSON.parse(/event: final\ndata: (.+)/.exec(salida)[1]);
  assert.match(final.data.answer, /Me corrijo.*Finca Prueba Malbec/);
  assert.doesNotMatch(final.data.answer, /Quebrada/);
  assert.equal(guardado.data.answer, final.data.answer);
});

// ── No negar un vino que sí está ────────────────────────────────────────────
const ZAPATA = { _id: "z1", name: "Angélica Zapata", quantity: 2 };
const CATENA = { _id: "z2", name: "Catena", quantity: 0, tasted: true };
const RUTINI = { _id: "r1", name: "Rutini", quantity: 1 };

test("nombrar la bodega o la uva de un vino en stock no es ofrecer otro que está en cero", () => {
  for (const a of [
    "Abrí el Angélica Zapata de Catena.",
    "Tenés el Angélica Zapata 2018 de Catena, ideal para hoy.",
    "Tenés el Angélica Zapata, un tinto intenso y elegante de Catena.",
    "Abrí el Catena Angélica Zapata.",
  ]) assert.equal(ofreceSinStock(a, [ZAPATA, CATENA]), false, a);
  for (const a of [
    "Tenés el Rutini, un Malbec con mucho cuerpo.",
    "Tenés el Rutini, un gran Malbec de Mendoza.",
    "Abrí el Rutini (Malbec).",
    "Abrí un Malbec: el Rutini.",
  ]) {
    assert.equal(ofreceSinStock(a, [RUTINI, { name: "Malbec", quantity: 0 }]), false, a);
    assert.equal(ofreceSinStock(a, [RUTINI], [{ name: "Malbec" }]), false, a);
  }
  // Sin nombrar cuál: «un Malbec» es cierto si alguno de los que están es Malbec.
  for (const uva of ["Malbec", "Pinot Noir"]) {
    assert.equal(ofreceSinStock(`Tenés un ${uva} bárbaro para hoy.`, [{ ...RUTINI, varietal: uva }], [{ name: uva }]), false, uva);
  }
  const deCatena = [{ ...ZAPATA, winery: "Catena Zapata", varietal: "Malbec" }, CATENA, RUTINI, { name: "Malbec", quantity: 0 }, { name: "Cabernet Franc", quantity: 0 }];
  for (const a of [
    "Abrí el Angélica Zapata, un Catena elegante.",
    "Abrí el Angélica Zapata, el Malbec de Catena.",
    "Abrí el Angélica Zapata (Catena).",
    "Tenés el Rutini y el Angélica Zapata de Catena.",
    "Tenés el Rutini, un corte de Malbec y Cabernet Franc.",
    "Tenés un **Malbec** bárbaro: el **Rutini**.",
  ]) assert.equal(ofreceSinStock(a, deCatena), false, a);
  assert.equal(ofreceSinStock("Tenés un Malbec bárbaro para hoy.", [{ ...RUTINI, varietal: "Merlot" }], [{ name: "Malbec" }]), true);
});

test("un vino en stock en la misma oración no tapa a otro que está en cero", () => {
  const wines = [ZAPATA, CATENA, RUTINI, TOMADO];
  for (const a of [
    "Tenés el Angélica Zapata y el Catena.",
    "Tenés Angélica Zapata, Quebrada Inventada y Rutini.",
    "Tenés el Rutini, el Quebrada Inventada y el Angélica Zapata.",
    "Tenés el Quebrada Inventada y el Rutini.",
    "Tenés el Quebrada Inventada de Rutini.",
    "Además del Rutini, tenés el Quebrada Inventada.",
    "Tenés el Rutini y también una botella de Quebrada Inventada.",
    "Tenés el Rutini, además del Quebrada Inventada.",
    "Abrí el Rutini o abrí el Quebrada Inventada.",
    "Tenés el Angélica Zapata de Catena y el Quebrada Inventada.",
    "Tenés estos vinos:\n- Rutini\n- Quebrada Inventada",
  ]) assert.equal(ofreceSinStock(a, wines), true, a);
  // Encontrado al revisar: que la oración nombre uno en stock no alcanza para dejar pasar el otro.
  const deCatena = [{ ...ZAPATA, winery: "Catena Zapata" }, CATENA, RUTINI, TOMADO, { name: "Malbec", quantity: 0 }];
  for (const a of [
    "Tenés el Rutini para el asado y para el postre el Quebrada Inventada.",
    "Tenés el Rutini para el asado, o bien Quebrada Inventada si querés algo más liviano.",
    "Abrí el Rutini con la carne, seguido del Quebrada Inventada.",
    "Abrí el Rutini antes del Quebrada Inventada.",
    "Tenés el Rutini, como alternativa el Quebrada Inventada.",
    "Tenés **Rutini**, **Quebrada Inventada** y **Angélica Zapata**.",
    "Tenés el Rutini, 2 Quebrada Inventada y 1 Angélica Zapata.",
    "Tenés el Rutini, 2 botellas de Quebrada Inventada y nada más.",
    "Tenés el Rutini + el Quebrada Inventada.",
    "Tenés el Angélica Zapata, Catena y Rutini.",
    "Abrí el Catena antes del Angélica Zapata.",
    "Abrí el Catena con el Angélica Zapata.",
    "Abrí el Malbec con el Rutini.",
  ]) assert.equal(ofreceSinStock(a, deCatena), true, a);
  // El que está en cero lleva adentro el nombre del que está: sigue siendo otro vino.
  assert.equal(ofreceSinStock("Abrí el Rutini Reserva.", [RUTINI, { name: "Rutini Reserva", quantity: 0 }]), true);
  assert.equal(ofreceSinStock("Tenés el Rutini y el Malbec.", [RUTINI], [{ name: "Malbec" }]), true);
});

test("decir que está guardado en la bodega es ofrecerlo; guardado en la lista, no", () => {
  const wines = [TOMADO, EN_CASA];
  for (const a of ["Tenés el Quebrada Inventada guardado en tu bodega.", "Tenés el Quebrada Inventada guardado en casa."]) {
    assert.equal(ofreceSinStock(a, wines), true, a);
  }
  for (const a of ["Tenés el Vino Deseado guardado para comprar.", "Tenés el Vino Deseado guardado en tu lista.", "Tenés el Vino Deseado guardado."]) {
    assert.equal(ofreceSinStock(a, wines, [{ name: "Vino Deseado" }]), false, a);
  }
});

test("la respuesta entera: el vino en stock no se corrige", async () => {
  const respuesta = "Abrí el Angélica Zapata de Catena.";
  const { data } = await preguntar("¿Cuál abro hoy?", [ZAPATA, CATENA], { respuesta });
  assert.equal(data.answer, respuesta);
});

test("listos para tomar o sin probar es un recorte del stock: lo contesta el modelo, con la bodega", async () => {
  const probado = { ...EN_CASA, _id: "p", name: "Ya Abierto", tasted: true };
  for (const q of [
    "¿Qué vinos tengo listos para tomar?", "¿Qué vinos me quedan por probar?", "¿Qué vinos me quedan sin probar?",
    "¿Qué vinos tengo sin probar?", "¿Qué vinos tengo en su punto?", "¿Cuántas botellas tengo listas para abrir?", "¿Qué me queda sin probar?",
    "¿Tengo algún Malbec listo para tomar?",
  ]) {
    const { data, args, usoCache } = await preguntar(q, [EN_CASA, probado, TOMADO]);
    assert.ok(args, `no fue al modelo: ${q}`);
    assert.equal(data.answer, "Del modelo.", q);
    assert.equal(args.bodegaCargada, true, q);
    assert.equal(usoCache, false, `tocó la caché: ${q}`);
    const prompt = promptDe(args);
    // Sin este dato el modelo tendría que adivinar cuáles faltan probar.
    assert.match(prompt, /\nYa Abierto [^\n]*ya lo probó/, q);
    assert.doesNotMatch(prompt, /\nFinca Prueba Malbec [^\n]*ya lo probó/, q);
    assert.doesNotMatch(prompt, /Quebrada Inventada/, q);
  }
});

test("para lo que falta probar el modelo recibe todo el stock, no sólo las primeras botellas", async () => {
  const wines = Array.from({ length: 20 }, (_, i) => ({ _id: String(i), name: `Vino Número ${i + 1}`, quantity: 30 - i, tasted: i < 19 }));
  for (const via of ["preguntar", "preguntarEnVivo"]) {
    const base = { wines, bodegaCargada: true, conTomados: false };
    const { prompts } = await conGemini("El último.", () => sommelier[via]({ ...base, question: "¿Qué vinos me quedan sin probar?" }));
    assert.match(prompts[0], /EN CASA AHORA \(20; la que no dice «ya lo probó», no la probó\)/, via);
    assert.match(prompts[0], /\nVino Número 20 · x11\n/, via);
    const otra = await conGemini("Uno.", () => sommelier[via]({ ...base, question: "¿Cuál abro hoy?" }));
    assert.doesNotMatch(otra.prompts[0], /Vino Número 20/, via);
  }
});
