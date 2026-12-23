import { distribucionPorUva } from "./distribucionPorUva";
import { agrupar, conRepeticion, limpiarRegion } from "./perfilDatos";

/** "Lo que más tomás": cuenta sólo vinos tomados (las estadísticas del server suman toda la bodega).
 *  Las regiones van si hay dos que se repiten: con una sola no hay nada que comparar. */
export const loMasTomado = (wines) => {
  const tomados = (Array.isArray(wines) ? wines : []).filter((w) => w?.tasted === true);
  const uvas = distribucionPorUva(tomados, { porBotellas: false, maximo: 4 })
    .filter((g) => !g.otras)
    .map((g) => ({ nombre: g.uva, n: g.n }));
  const regiones = conRepeticion(
    agrupar(tomados.map((w) => ({ region: w.region, count: 1 })), "region", limpiarRegion)
  )
    .slice(0, 3)
    .map((r) => ({ nombre: r.region, n: r.count }));
  return { uvas, regiones: regiones.length >= 2 ? regiones : [] };
};
