import { WINE_TYPE_LABELS } from "../data/wineReference";

/** "Tinto · Malbec", con lo que se le sume al final (la cosecha). */
export const tipoYUva = ({ type, varietal }, ...resto) =>
  [type === "unknown" ? "" : WINE_TYPE_LABELS[type], varietal, ...resto].filter(Boolean).join(" · ");
