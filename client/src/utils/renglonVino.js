import { normalizeSearchText } from "./text";
import { wineDisplayName } from "./wineIdentity";

/**
 * El segundo renglón de un vino: "Catena Zapata · Malbec · 2025". Uno solo para la lista, las fotos, la ficha y las hojas.
 *
 * No repite lo que el nombre ya dice: mucha gente carga "Trapiche Chardonnay 2018" y la fila mostraba los mismos tres
 * datos dos veces. Con `bodega: false` van sólo la uva y el año (debajo de una foto, donde la bodega no entra).
 */
export const renglonDe = (wine, { bodega = true } = {}) => {
  const nombre = ` ${normalizeSearchText(wineDisplayName(wine))} `;
  const yaLoDice = (valor) => nombre.includes(` ${normalizeSearchText(String(valor))} `);
  return [bodega ? wine?.winery : "", wine?.varietal, wine?.vintage]
    .map((v) => String(v ?? "").trim())
    .filter((v) => v && v !== "0" && !yaLoDice(v))
    .join(" · ");
};

/** "4,5": el puntaje como se escribe acá, siempre con un decimal. */
export const puntajeDe = (rating) => Number(rating).toFixed(1).replace(".", ",");
