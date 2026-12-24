/** Cuántos entran en la sección: un carrusel se recorre, no se archiva. */
const MAXIMO = 12;

const fecha = (wine) => new Date(wine.lastConsumedAt || 0).getTime() || 0;

/** Tus vinos tomados, con 4 estrellas o más y sin ninguna botella: lo que ya sabés que te gusta y no tenés.
 *  Primero el mejor puntuado; a igual puntaje, el que tomaste hace menos. */
export const vinosParaRepetir = (wines, maximo = MAXIMO) =>
  (Array.isArray(wines) ? wines : [])
    .filter((w) => w?.tasted === true && Number(w.rating) >= 4 && !(Number(w.quantity) > 0))
    .sort((a, b) => Number(b.rating) - Number(a.rating) || fecha(b) - fecha(a))
    .slice(0, maximo);
