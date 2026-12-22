/**
 * Lo que el Sommelier contesta cuando el modelo no puede: nunca un "error".
 *
 * Si Gemini no tiene cuota, está caído o tardó demasiado, la persona igual se lleva algo útil. No es una
 * respuesta a medida —no puede serlo sin el modelo— pero es honesta, corta y accionable: algo de lo que ya
 * tiene en casa, o una uva que casi nunca falla para lo que preguntó. Todo local: cero llamadas, cero costo.
 *
 * También sirve para "fuera de tema": una frase amable y distinta cada vez, en vez de la misma de siempre.
 */

const { esPreguntaDeUltimoTomado, pideVariosUltimos } = require("../data/sommelierDomain");

/** Un número estable a partir de un texto, para elegir una variante sin azar (misma pregunta, misma respuesta). */
const hashDe = (texto) => {
  let h = 17;
  for (let i = 0; i < texto.length; i += 1) h = (h * 31 + texto.charCodeAt(i)) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x45d9f3b);
  h ^= h >>> 16;
  return h >>> 0;
};

const elegir = (opciones, texto) => opciones[hashDe(String(texto || "")) % opciones.length];

const sinTildes = (t) =>
  String(t || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Qué uva o estilo suele andar bien con lo que preguntó, según palabras clave. Sin nada reconocible: un Malbec. */
const SUGERENCIAS = [
  { claves: ["asado", "parrilla", "carne", "bife", "costilla", "cordero", "chorizo", "milanesa"], sugerencia: "un Malbec o un Cabernet Sauvignon" },
  { claves: ["pescado", "marisco", "ceviche", "sushi", "ensalada", "camaron", "langostino", "salmon"], sugerencia: "un Sauvignon Blanc o un Chardonnay bien fresco" },
  { claves: ["pizza", "pasta", "fideos", "ravioles", "lasagna", "empanada"], sugerencia: "un Bonarda o un Sangiovese" },
  { claves: ["queso", "picada", "fiambre", "tabla"], sugerencia: "un Malbec joven o un espumante brut" },
  { claves: ["postre", "dulce", "chocolate", "helado", "torta"], sugerencia: "un espumante dulce o un cosecha tardía" },
  { claves: ["regalo", "regalar", "cumple", "aniversario"], sugerencia: "un Malbec de buena bodega, que queda bien siempre" },
  { claves: ["aperitivo", "brindis", "festejo", "celebrar"], sugerencia: "un espumante brut nature" },
];

const sugerenciaPara = (pregunta) => {
  const texto = sinTildes(pregunta);
  const hallada = SUGERENCIAS.find(({ claves }) => claves.some((c) => texto.includes(c)));
  return hallada?.sugerencia || "un Malbec de Mendoza, que va bien con casi todo";
};

const REPREGUNTAS = ["¿Qué abro hoy?", "¿Con qué lo acompaño?", "Malbec vs Cabernet"];

/**
 * ¿Pregunta cómo servirlo? Temperatura, aireado, decantado. Con palabras enteras: «reserva», «Buenos
 * Aires» o «¿qué me servís con asado?» no son preguntas de servicio.
 */
const PREGUNTA_DE_SERVICIO =
  /\b(temperatura|airear\w*|aireal[oa]|aireado|aireacion|aire[oa]|decant\w*|respir\w*|enfri\w*|servirl[oa]|servil[oa]|se sirve|(lo|la) (sirvo|servis|sirve))\b|\bcomo\b.{0,30}\b(tomarl[oa]|se toma|(lo|la) tomo)\b/;

/** Cómo servir según el tipo (mismas temperaturas que la tarjeta: client/src/utils/servicio.js). */
const SERVICIO_POR_TIPO = {
  red: "a 16-18 °C. Si es joven, abrilo unos 30 minutos antes para que respire",
  white: "bien fresco, a 8-10 °C, sin airear",
  "rosé": "fresco, a 8-10 °C, sin airear",
  sparkling: "bien frío, a 6-8 °C, sin agitarlo ni airearlo",
  fortified: "apenas fresco, a 12-14 °C, en copa chica",
};

/** El tipo guardado manda; la uva sólo decide si falta. Sin pistas no se afirma nada (`null`). */
const tipoDeContexto = (vino) => {
  const tipo = sinTildes(vino?.type);
  if (tipo === "rose") return "rosé";
  if (Object.hasOwn(SERVICIO_POR_TIPO, tipo)) return tipo;
  const uva = sinTildes(vino?.varietal);
  if (/espumant|brut|champ/.test(uva)) return "sparkling";
  if (/rosad|rose/.test(uva)) return "rosé";
  if (/oporto|jerez|generoso/.test(uva)) return "fortified";
  if (/blanc|chardonnay|torrontes|semillon|viognier|riesling|chenin|pinot gri/.test(uva)) return "white";
  if (/malbec|cabernet|merlot|syrah|bonarda|tannat|pinot noir|tempranillo|sangiovese|petit verdot/.test(uva)) return "red";
  return null;
};

/** Uvas y estilos que, si aparecen en la pregunta, dicen de qué vino se está preguntando. */
const OTROS_VINOS = /\b(malbec|cabernet|merlot|syrah|bonarda|tannat|pinot|tempranillo|sangiovese|chardonnay|torrontes|sauvignon|semillon|viognier|riesling|chenin|tinto|blanco|rosado|espumante|champagne)\b/g;
const NOMBRE_DEL_TIPO = { red: "tinto", white: "blanco", "rosé": "rosado", sparkling: "espumante champagne" };

/** ¿La pregunta nombra una uva o estilo que no es el del vino de la charla? */
const nombraOtroVino = (pregunta, vino, tipo) => {
  const propio = sinTildes(`${vino.name} ${vino.varietal || ""} ${NOMBRE_DEL_TIPO[tipo] || ""}`);
  return (pregunta.match(OTROS_VINOS) || []).some((palabra) => !propio.includes(palabra));
};

/** Si se pregunta cómo servir un vino del que se venía hablando, se contesta sin el modelo. */
const respuestaDeServicio = (question, contexto) => {
  const vino = contexto?.[0];
  const pregunta = sinTildes(question);
  if (!vino?.name || !PREGUNTA_DE_SERVICIO.test(pregunta)) return null;
  const tipo = tipoDeContexto(vino);
  if (!tipo || nombraOtroVino(pregunta, vino, tipo)) return null;
  return {
    answer: `El ${vino.name} servilo ${SERVICIO_POR_TIPO[tipo]}.`,
    picks: [],
    followups: ["¿Con qué lo acompaño?", "¿Cuánto lo guardo?"],
  };
};

const ZONA = "America/Argentina/Buenos_Aires";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

/** Año, mes y día de una fecha en hora argentina (la de quien toma, no la del server). */
const partesDeFecha = (fecha) => {
  const [anio, mes, dia] = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(fecha)
    .split("-")
    .map(Number);
  return { anio, mes, dia };
};

/** "10 de diciembre" (con el año si no es el actual). */
const fechaLegible = (fecha, hoy = new Date()) => {
  const f = partesDeFecha(fecha);
  const base = `${f.dia} de ${MESES[f.mes - 1]}`;
  return f.anio === partesDeFecha(hoy).anio ? base : `${base} de ${f.anio}`;
};

const tiempoDe = (w) => {
  const t = w?.lastConsumedAt ? new Date(w.lastConsumedAt).getTime() : NaN;
  return Number.isFinite(t) ? t : null;
};

/** Los vinos tomados, del más reciente al más viejo; los que no tienen fecha, al final. */
const ordenarTomados = (wines = []) =>
  wines
    .filter((w) => w?.name && w.tasted)
    .map((w, i) => ({ w, i, t: tiempoDe(w) }))
    .sort((a, b) => (b.t ?? -Infinity) - (a.t ?? -Infinity) || a.i - b.i)
    .map(({ w }) => w);

const detalleDeToma = (w, hoy) => {
  const bodega = w.winery ? ` de ${w.winery}` : "";
  const fecha = tiempoDe(w) ? `, el ${fechaLegible(new Date(w.lastConsumedAt), hoy)}` : "";
  const puntaje = w.rating > 0 ? ` (lo puntuaste ${w.rating}/5)` : "";
  return `${w.name}${bodega}${fecha}${puntaje}`;
};

const REPREGUNTAS_HISTORIAL = ["¿Cuál fue el mejor puntuado?", "¿Qué tomé este mes?", "¿Cuál abro hoy?"];

/**
 * "¿Cuál fue el último vino que tomé?" contestado con la bodega, sin modelo.
 * Devuelve también `vinos` (los documentos citados) para que el controlador dibuje las tarjetas.
 */
const respuestaDeUltimoTomado = (wines = [], question = "", hoy = new Date(), varios = pideVariosUltimos(question)) => {
  const tomados = ordenarTomados(wines);
  if (!tomados.length) {
    return { answer: "Todavía no tenés ningún vino marcado como tomado. Cuando abras uno, queda anotado acá.", vinos: [], followups: ["¿Qué abro hoy?", "¿Qué tengo?"] };
  }
  const conFecha = tomados.filter((w) => tiempoDe(w));
  if (!conFecha.length) {
    const nombres = tomados.slice(0, 3).map((w) => w.name).join(", ");
    return {
      answer: `Tenés vinos tomados, pero ninguno con fecha anotada, así que no puedo decirte cuál fue el último. Entre los que ya probaste están ${nombres}.`,
      vinos: tomados.slice(0, 3),
      followups: REPREGUNTAS_HISTORIAL,
    };
  }
  if (varios && conFecha.length > 1) {
    const ultimos = conFecha.slice(0, 3);
    return {
      answer: `${tomados.length > conFecha.length ? "Los últimos con fecha anotada" : "Lo último que tomaste"}, del más reciente al más viejo: ${ultimos.map((w) => detalleDeToma(w, hoy)).join("; ")}.${tomados.length > conFecha.length ? " Hay otros tomados sin fecha." : ""}`,
      vinos: ultimos,
      followups: REPREGUNTAS_HISTORIAL,
    };
  }
  // Hay tomados sin fecha: pueden ser más recientes que el último CON fecha, así que no se afirma "el último" a secas.
  const sinFecha = tomados.length > conFecha.length;
  const ultimo = conFecha[0];
  return {
    answer: sinFecha
      ? `El último con fecha anotada es ${detalleDeToma(ultimo, hoy)}. Tenés otros tomados sin fecha, así que no puedo asegurar que sea el más reciente.`
      : `Lo último que tomaste fue ${detalleDeToma(ultimo, hoy)}.`,
    vinos: [ultimo],
    followups: REPREGUNTAS_HISTORIAL,
  };
};

/**
 * @param {{question?: string, wines?: Array<{name?: string, quantity?: number, rating?: number}>}} entrada
 * @returns {{answer: string, picks: string[], followups: string[]}} la misma forma que devuelve el modelo.
 */
const respuestaDeRespaldo = ({ question = "", wines = [], contexto = [], bodegaCargada = false } = {}) => {
  // Primero lo que venían hablando: a «¿a qué temperatura lo tomo?» no se le contesta con otra botella.
  const deServicio = respuestaDeServicio(question, contexto);
  if (deServicio) return deServicio;

  // «¿Cuál fue el último que tomé?» se contesta con el historial, no con una botella al azar.
  // Sólo si la bodega se cargó: sin ella no se puede afirmar que no hay tomados.
  if (bodegaCargada && esPreguntaDeUltimoTomado(question)) {
    const { answer, followups } = respuestaDeUltimoTomado(wines, question);
    return { answer, picks: [], followups };
  }

  // Lo mejor de lo que tiene en casa: con stock, y lo mejor puntuado primero.
  const enCasa = [...wines]
    .filter((w) => w?.name && Number(w.quantity) > 0)
    .sort((a, b) => (Number(b.rating) || 0) - (Number(a.rating) || 0))
    .slice(0, 2);

  if (enCasa.length > 0) {
    const nombres = enCasa.map((w) => w.name);
    const lista = nombres.length === 2 ? `${nombres[0]} o ${nombres[1]}` : nombres[0];
    const answer = elegir(
      [
        `Se me complicó pensar algo a medida, pero no te dejo con las manos vacías: de lo que tenés en casa, lo que mejor puntuaste es ${lista}. Si te copa, probalo y contame cómo te fue.`,
        `Ahora estoy un poco lento, así que voy sobre seguro: de tu bodega, lo que más te gustó es ${lista}. Preguntame de nuevo en un ratito y lo afinamos con lo que querés comer.`,
        `No llegué a darte una respuesta fina, pero de lo que tenés, ${lista} es lo que más disfrutaste. Después lo seguimos conversando.`,
      ],
      question
    );
    return { answer, picks: nombres, followups: REPREGUNTAS };
  }

  const sugerencia = sugerenciaPara(question);
  const answer = elegir(
    [
      `Se me complicó pensar algo a medida, pero te tiro una que casi nunca falla: ${sugerencia}. Preguntame de nuevo en un ratito y lo afinamos.`,
      `Ahora estoy un poco lento, así que voy sobre seguro: te recomiendo ${sugerencia}. Después lo seguimos conversando.`,
      `No llegué a darte una respuesta fina, pero con eso que contás te sugiero ${sugerencia}. Probá y contame qué tal.`,
    ],
    question
  );
  return { answer, picks: [], followups: REPREGUNTAS };
};

const FUERA_DE_TEMA_FRASES = [
  "Eso se me escapa: yo soy tu sommelier y de vino sí que sé. Preguntame qué abrir con lo que vas a comer, en qué se diferencian dos uvas o cuál de los tuyos te conviene tomar hoy.",
  "De eso no te puedo ayudar, mi lado fuerte es el vino. Si querés, contame qué vas a comer y te recomiendo qué descorchar.",
  "Ahí me quedo corto: lo mío es el vino y la comida que lo acompaña. Probá preguntándome por una uva, una bodega o qué abrir hoy.",
  "Eso queda fuera de mi copa, pero con el vino te doy una mano: qué tomar con tu plato, qué guardar, qué comprar. Tirame lo que quieras.",
];

/** La respuesta a algo que no es del mundo del vino: amable, distinta según la pregunta, y con por dónde seguir. */
const fueraDeTemaPara = (question = "") => ({
  answer: elegir(FUERA_DE_TEMA_FRASES, question),
  wines: [],
  followups: ["¿Qué tomo con asado?", "¿Cuál abro hoy?", "Malbec vs Cabernet"],
  offTopic: true,
});

module.exports = { respuestaDeRespaldo, respuestaDeUltimoTomado, REPREGUNTAS_HISTORIAL, fueraDeTemaPara, FUERA_DE_TEMA_FRASES };
