/** Las reglas fijas de "qué como" y "descubrí tu vino" para invitados. Sin IA ni red: filtran los vinos ya traídos. */
import { FOOD_PAIRINGS, FOOD_LABELS } from "../data/wineReference";
import { claveDeVino } from "./guestFavoritos";
import { normalizeSearchText } from "./text";

export const PLATOS = Object.keys(FOOD_PAIRINGS)
  .filter((id) => id !== "solo")
  .map((id) => ({ id, label: FOOD_LABELS[id], uvas: FOOD_PAIRINGS[id].varietals }));

export const unirVinos = (secciones) => [
  ...new Map(secciones.flatMap((s) => s.vinos).map((v) => [claveDeVino(v), v])).values(),
];

const conUva = (vinos, uvas) => {
  const buscadas = new Set(uvas.map(normalizeSearchText));
  return vinos.filter((v) => buscadas.has(normalizeSearchText(v.varietal)));
};

/** Primero los de las uvas que van con el plato; si son pocos, se completa con los del mismo tipo. */
export const vinosPara = (plato, vinos, tope = 8) => {
  const { types, varietals } = FOOD_PAIRINGS[plato];
  const porUva = conUva(vinos, varietals).filter((v) => types.includes(v.type));
  const resto = porUva.length >= 4 ? [] : vinos.filter((v) => types.includes(v.type) && !porUva.includes(v));
  // Una uva distinta por vuelta: que no salgan ocho Malbec seguidos.
  const porVarietal = new Map();
  for (const v of porUva) porVarietal.set(v.varietal, [...(porVarietal.get(v.varietal) || []), v]);
  const colas = [...porVarietal.values()];
  const mezclados = [];
  for (let i = 0; colas.some((c) => c[i]); i += 1) for (const c of colas) if (c[i]) mezclados.push(c[i]);
  return [...mezclados, ...resto].slice(0, tope);
};

const ESTILOS = {
  red: [
    { id: "suave", label: "Suave y fácil", uvas: ["Pinot Noir", "Merlot", "Bonarda", "Sangiovese"] },
    { id: "cuerpo", label: "Con cuerpo", uvas: ["Malbec", "Cabernet Sauvignon", "Cabernet Franc", "Syrah", "Tannat"] },
  ],
  white: [
    { id: "aroma", label: "Fresco y perfumado", uvas: ["Torrontés", "Sauvignon Blanc"] },
    { id: "volumen", label: "Con más peso", uvas: ["Chardonnay", "Semillón", "Viognier"] },
  ],
};

const COLOR = {
  id: "tipo",
  titulo: "¿Qué tenés ganas de tomar?",
  opciones: [
    { id: "red", label: "Tinto" },
    { id: "white", label: "Blanco" },
    { id: "rosé", label: "Rosado" },
    { id: "sparkling", label: "Burbujas" },
  ],
};

const ZONA = {
  id: "zona",
  titulo: "¿De dónde?",
  opciones: [
    { id: "mendoza", label: "Mendoza", patron: /mendoza/i },
    { id: "extremos", label: "Salta o Patagonia", patron: /salta|patagonia/i },
    { id: "igual", label: "Me da igual" },
  ],
};

/** Las preguntas que tocan según lo ya contestado: tinto y blanco tienen una más. */
export const preguntas = ({ tipo } = {}) => [
  COLOR,
  ...(ESTILOS[tipo] ? [{ id: "estilo", titulo: "¿Cómo te gusta?", opciones: ESTILOS[tipo] }] : []),
  ZONA,
];

/** Los candidatos, de lo más ajustado a lo pedido. Una respuesta que deja la lista vacía se ignora. */
export const candidatos = (vinos, { tipo, estilo, zona }) => {
  let lista = vinos.filter((v) => v.type === tipo);
  const aplicar = (filtrada) => {
    if (filtrada.length) lista = filtrada;
  };
  const uvas = ESTILOS[tipo]?.find((e) => e.id === estilo)?.uvas;
  if (uvas) aplicar(conUva(lista, uvas));
  const patron = ZONA.opciones.find((o) => o.id === zona)?.patron;
  if (patron) aplicar(lista.filter((v) => patron.test(v.region)));
  return lista;
};
