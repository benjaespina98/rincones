import { fechaReciente, pasaBusqueda, terminosDe } from "./bodegaFiltros";

const botellasDe = (wine) => Math.max(0, Number(wine?.quantity) || 0);

/** Los vinos tuyos que el servidor reconoció en un resultado (todas las cosechas). */
const idsPropios = (r) => r.owned?.ids || (r.owned?.id ? [r.owned.id] : []);

/**
 * Los vinos propios que responden a una búsqueda de Descubrí: los mismos que encontraría el buscador de Mi Bodega, más
 * los que el servidor reconoció como tuyos entre los del catálogo (`owned`). Primero lo que hay en casa; después, lo
 * más reciente.
 */
export const vinosPropiosDe = (wines = [], query = "", resultados = []) => {
  const terms = terminosDe(query);
  if (terms.length === 0) return [];
  const reconocidos = new Set(resultados.flatMap(idsPropios));
  return wines
    .filter((w) => reconocidos.has(w._id) || pasaBusqueda(w, terms))
    .sort((a, b) => Number(botellasDe(b) > 0) - Number(botellasDe(a) > 0) || fechaReciente(b) - fechaReciente(a));
};

/** Los del catálogo sin los que ya se muestran como propios: el mismo vino no va dos veces. */
export const catalogoSinPropios = (resultados = [], propios = []) => {
  const ids = new Set(propios.map((w) => w._id));
  return resultados.filter((r) => !idsPropios(r).some((id) => ids.has(id)));
};

/** Si lo tenés en casa o si es algo que ya pasó: stock y tomado son dos datos distintos y se dicen los dos. */
export const estadoEnBodega = (wine) => {
  const botellas = botellasDe(wine);
  if (botellas > 0) return `${botellas} en stock${wine.tasted === true ? " · Ya lo tomaste" : ""}`;
  return wine?.tasted === true ? "Ya lo tomaste · Sin stock" : "Sin stock";
};
