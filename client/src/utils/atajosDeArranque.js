import { estacionDe } from "./sugerenciasBusqueda";

/**
 * Las sugerencias con las que arranca el Sommelier. Las comidas se sortean con peso por momento del día, día y estación.
 * Función pura: la hora y la semilla se pasan, así se prueba sin relojes ni sorteos reales.
 */

/** Platos que la pantalla reconoce (ver FOOD_PAIRINGS en data/wineReference.js). */
const COMIDAS = [
  { label: "Asado", pregunta: "¿Qué tomo con un asado?", momentos: ["noche", "mediodia"], finde: 2, clima: "todo" },
  { label: "Pasta", pregunta: "¿Qué tomo con pasta?", momentos: ["noche", "mediodia"], finde: 0.5, clima: "frio" },
  { label: "Pizza", pregunta: "¿Qué tomo con pizza?", momentos: ["noche"], finde: 1, clima: "todo" },
  { label: "Milanesas", pregunta: "¿Qué tomo con milanesas?", momentos: ["mediodia", "noche"], finde: 0, clima: "todo" },
  { label: "Pollo", pregunta: "¿Qué tomo con pollo?", momentos: ["mediodia", "noche"], finde: 0, clima: "todo" },
  { label: "Pescado", pregunta: "¿Qué tomo con pescado?", momentos: ["mediodia", "noche"], finde: 0.5, clima: "calor" },
  { label: "Ensalada", pregunta: "¿Qué tomo con una ensalada?", momentos: ["mediodia"], finde: 0, clima: "calor" },
  { label: "Mariscos", pregunta: "¿Qué tomo con mariscos?", momentos: ["noche"], finde: 1, clima: "calor" },
  { label: "Picada", pregunta: "¿Qué tomo con una picada?", momentos: ["tarde", "noche"], finde: 2, clima: "todo" },
  { label: "Quesos", pregunta: "¿Qué tomo con quesos?", momentos: ["tarde"], finde: 1, clima: "todo" },
  { label: "Postre", pregunta: "¿Qué tomo con un postre?", momentos: ["noche"], finde: 0.5, clima: "todo" },
];

/** La cuarta sugerencia, siempre. Sin botellas va primera: es lo que esa persona necesita. */
const COMPRAR = { label: "¿Qué me recomendás comprar?", pregunta: "¿Qué me recomendás comprar?" };

/** Azar repetible a partir de una semilla (mulberry32): la lista no cambia mientras se mira. */
const azarConSemilla = (semilla) => {
  let a = Math.floor(semilla * 2 ** 31) | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

/** "mediodia" (11–15), "tarde" (15–19), "noche" (19–5) o "manana" (5–11). */
export const momentoDelDia = (hora) => {
  if (hora >= 11 && hora < 15) return "mediodia";
  if (hora >= 15 && hora < 19) return "tarde";
  if (hora >= 19 || hora < 5) return "noche";
  return "manana";
};

/** Sábado, domingo y el viernes a la noche (donde ya empieza el fin de semana). */
export const esFinde = (ahora) => {
  const dia = ahora.getDay();
  return dia === 0 || dia === 6 || (dia === 5 && ahora.getHours() >= 18);
};

/**
 * Sorteo ponderado SIN repetición: lo que encaja pesa más pero nada queda
 * descartado de antemano, así que dos visitas seguidas no dan lo mismo.
 */
const muestrear = (items, peso, cantidad, azar) => {
  const restantes = [...items];
  const elegidos = [];
  while (elegidos.length < cantidad && restantes.length > 0) {
    const total = restantes.reduce((suma, e) => suma + Math.max(peso(e), 0.1), 0);
    let tiro = azar() * total;
    let elegido = restantes[restantes.length - 1];
    for (const e of restantes) {
      tiro -= Math.max(peso(e), 0.1);
      if (tiro <= 0) {
        elegido = e;
        break;
      }
    }
    elegidos.push(elegido);
    restantes.splice(restantes.indexOf(elegido), 1);
  }
  return elegidos;
};

/** Cuánto encaja un plato con este momento: la hora, el día y la estación. */
const pesoDeComida = (c, { momento, finde, estacion }) => {
  let p = 1;
  if (c.momentos.includes(momento)) p += 1.5;
  if (finde) p += c.finde;
  if (estacion !== "todo" && c.clima === estacion) p += 1.2;
  // Un plato de la otra estación pesa menos, no cero: una ensalada en invierno
  // no está mal, sólo es menos probable.
  if (estacion !== "todo" && c.clima !== "todo" && c.clima !== estacion) p -= 0.5;
  return p;
};

const contexto = (ahora) => ({
  momento: momentoDelDia(ahora.getHours()),
  finde: esFinde(ahora),
  estacion: estacionDe(ahora.getMonth()),
});

/** Las cuatro sugerencias del Sommelier: tres comidas de este momento y qué comprar. */
export const sugerenciasDeArranque = ({ ahora = new Date(), sinStock = false, semilla = Math.random() } = {}) => {
  const ctx = contexto(ahora);
  const comidas = muestrear(COMIDAS, (c) => pesoDeComida(c, ctx), 3, azarConSemilla(semilla)).map(
    ({ label, pregunta }) => ({ label, pregunta })
  );
  return sinStock ? [COMPRAR, ...comidas] : [...comidas, COMPRAR];
};
