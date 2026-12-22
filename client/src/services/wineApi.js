import api from "./api";
import { invalidarDestacados } from "./wineSearchApi";
import { compartir } from "../utils/pedidosCompartidos";

export const getWines = async () => {
  const { data } = await api.get("/wines");
  return data.data || [];
};

export const getWineById = async (id) => {
  const { data } = await api.get(`/wines/${id}`);
  return data.data;
};

/**
 * Crea un vino, o SUMA botellas a uno que ya tenías.
 *
 * Devuelve `{ wine, merged, added }` y no el vino pelado, porque `merged` es la
 * diferencia entre dos cosas que no se pueden tratar igual: si el server
 * reconoció el vino, no nació una fila nueva —le sumó botellas a la que ya
 * estaba— y quien tenga la lista en memoria tiene que REEMPLAZAR esa fila, no
 * agregar otra. Descartando el flag, la única salida era agregar siempre, y eso
 * mete el mismo `_id` dos veces en la lista.
 */
export const createWine = async (payload) => {
  const { data } = await api.post("/wines", payload);
  // La bodega cambió, así que las recomendaciones guardadas quedaron viejas: el
  // vino recién cargado no puede seguir apareciendo como sugerencia.
  invalidarDestacados();
  return { wine: data.data, merged: data.merged === true, added: data.added ?? 0, previo: data.previo };
};

export const updateWine = async (id, payload) => {
  const { data } = await api.put(`/wines/${id}`, payload);
  invalidarDestacados();
  return data.data;
};

export const deleteWine = async (id) => {
  const { data } = await api.delete(`/wines/${id}`);
  invalidarDestacados();
  return data;
};

export const adjustWineStock = async (id, delta, extra = {}) => {
  const { data } = await api.patch(`/wines/${id}/stock`, { delta, ...extra });
  // Sumar, abrir o deshacer cambia lo que tomaste y lo que tenés: los motivos de la tarjeta salen de ahí.
  invalidarDestacados();
  return data.data;
};

/**
 * Igual que `adjustWineStock`, pero devuelve también lo que el servidor dice que MOVIÓ (`stock`: antes, despues,
 * aplicado). La copia local del stock puede estar vieja (otro dispositivo): los avisos y el «Deshacer» de una
 * corrección se arman con estos números, no con los locales. `stock` es null con un servidor que no lo informa.
 */
export const adjustWineStockDetallado = async (id, delta, extra = {}) => {
  const { data } = await api.patch(`/wines/${id}/stock`, delta === undefined ? extra : { delta, ...extra });
  invalidarDestacados();
  return { wine: data.data, stock: data.stock ?? null };
};

/**
 * Abrir botellas: las descuenta del stock y deja el vino marcado como probado,
 * en una sola operación. Descontar con "−" a secas NO marca probado: también se
 * saca una botella para regalarla o para corregir un número.
 *
 * `cantidad` existe porque abrir tres botellas en un asado es normal y hasta
 * ahora había que tocar el botón tres veces, con sus tres avisos y sus tres
 * "Deshacer" —de los cuales sólo el último servía—. El servidor ya aceptaba
 * cualquier delta; lo único que faltaba era pedírselo.
 */
export const openBottle = async (id, cantidad = 1) => {
  const n = Math.max(1, Number.parseInt(cantidad, 10) || 1);
  return adjustWineStock(id, -n, { markTasted: true });
};

/**
 * Deshacer lo anterior. `wasTasted` es cómo estaba el vino ANTES de abrir: si ya
 * lo habías probado, deshacer no puede borrarte ese dato. `cantidad` tiene que
 * ser la misma que se abrió, para devolver exactamente lo que salió.
 */
export const undoOpenBottle = async (id, wasTasted, cantidad = 1, consumosAntes, ultimaAntes, ultimaDespues, desde = {}) => {
  const n = Math.max(1, Number.parseInt(cantidad, 10) || 1);
  const extra = { undoOpen: true, wasTasted: wasTasted === true };
  // Cuántos consumos tenía el vino ANTES de abrir. Con eso el servidor distingue «sigue probado
  // porque hubo otras aperturas» de «tenía consumos viejos pero no estaba marcado como probado».
  if (Number.isFinite(consumosAntes)) extra.consumosAntes = consumosAntes;
  // La fecha de la última toma ANTES de abrir (o null): deshacer tiene que devolver también lo que
  // cuentan «este mes» y «este año» del perfil, no sólo el contador.
  if (ultimaAntes !== undefined) extra.ultimaAntes = ultimaAntes;
  // La fecha que dejó ESTA toma: si hay una posterior (deshacer fuera de orden), el servidor no la pisa.
  if (ultimaDespues !== undefined && ultimaDespues !== null) extra.ultimaDespues = ultimaDespues;
  // Cómo quedó el vino con ESA apertura (stock y consumos): sólo se deshace si sigue así, así un reintento de red
  // no devuelve la botella dos veces.
  if (Number.isFinite(desde?.desdeStock)) extra.desdeStock = desde.desdeStock;
  if (Number.isFinite(desde?.desdeConsumos)) extra.desdeConsumos = desde.desdeConsumos;
  return adjustWineStock(id, n, extra);
};

/**
 * CORREGIR el stock: ajuste de inventario que NO cuenta como consumo.
 *
 * Es la otra mitad de «Tomé una botella»: quitar una que regalaste o que cargaste de más no es tomártela, y
 * sumar una que olvidaste cargar no es una compra nueva del día. Ni una ni otra toca `consumptionCount`,
 * `lastConsumedAt` ni `tasted` (lo que alimenta «Tomados» y «este mes»).
 *
 * Se manda el TOTAL deseado (`quantity`), no un delta calculado con el stock local: con otro dispositivo de por
 * medio el delta daba un número distinto al que la persona eligió. Devuelve `{ wine, stock }`; `stock.aplicado`
 * es lo que el servidor movió de verdad y es lo que tiene que usar `deshacerCorreccion`.
 */
export const corregirStock = async (id, total) => adjustWineStockDetallado(id, undefined, { quantity: total });

/**
 * Deshace una corrección con lo que el servidor APLICÓ (no con lo que el cliente pidió): quitaste 1 aunque
 * pedías 3, se devuelve 1. `desdeStock` es el stock que dejó la corrección: un reintento de red, o un cambio de
 * otro dispositivo, ya no lo encuentra y el servidor responde 409 en vez de sumar dos veces.
 * Con `aplicado` 0 no hubo nada que deshacer.
 */
export const deshacerCorreccion = async (id, aplicado, { desdeStock, lotes } = {}) => {
  const n = Math.abs(Number.parseInt(aplicado, 10)) || 0;
  if (n === 0) return null;
  if (aplicado < 0) {
    const extra = { undoQuit: true };
    if (Number.isFinite(desdeStock)) extra.desdeStock = desdeStock;
    // De qué lotes salieron las botellas: vuelven a ESOS lotes (un descuento FIFO sale del más viejo).
    if (Array.isArray(lotes) && lotes.length > 0) extra.lotes = lotes;
    return adjustWineStock(id, n, extra);
  }
  // Se había sumado: se saca del último lote, y sólo si el stock sigue como lo dejó la corrección.
  const extra = { undoRestock: true };
  if (Number.isFinite(desdeStock)) extra.desdeStock = desdeStock;
  return adjustWineStock(id, -n, extra);
};

export const getWineStats = async () => {
  const { data } = await api.get("/wines/stats/summary");
  return data.data;
};

export const getSpendingStats = async () => {
  const { data } = await api.get("/wines/stats/spending");
  return data.data;
};

export const getSuggestedWines = async (context = {}) => {
  const { data } = await api.post("/wines/suggest", context);
  return data.data || [];
};

/**
 * Los vinos TUYOS que están en su mejor momento: con botellas y dentro de su
 * ventana de guarda.
 *
 * El endpoint existía en el servidor desde hace tiempo y no lo llamaba nadie —
 * la respuesta a "¿qué abro hoy?" estaba calculada y sin usar—. Cada uno viene
 * con su `cellarStatus`, que es de dónde sale la ventana que se muestra.
 */
export const getCellarReady = () =>
  compartir("cellar-ready", async () => {
    const { data } = await api.get("/wines/cellar-ready");
    return data.data || [];
  });

export const getWineMoments = async (id) => {
  const { data } = await api.get(`/wines/${id}/moments`);
  return data.data || [];
};

/**
 * Tu diario completo: todos tus momentos, de todos tus vinos. Cada uno trae el
 * vino al que pertenece (o null, si lo borraste de la bodega).
 */
export const getAllMoments = async () => {
  const { data } = await api.get("/wines/moments");
  return data.data || [];
};

export const addWineMoment = async (id, payload) => {
  const { data } = await api.post(`/wines/${id}/moments`, payload);
  invalidarDestacados();
  return data.data;
};


export const updateWineMoment = async (momentId, payload) => {
  const { data } = await api.patch(`/wines/moments/${momentId}`, payload);
  invalidarDestacados();
  return data.data;
};

export const deleteWineMoment = async (momentId) => {
  await api.delete(`/wines/moments/${momentId}`);
  invalidarDestacados();
};

/**
 * Una acción sobre varios vinos, en una sola petición.
 *
 * `action`: "delete" | "tasted" | "untasted" | "favorite" | "unfavorite".
 * Devuelve `{ affected, ids, omitidos }`. `affected` es cuántos cambiaron de verdad, que no siempre es cuántos se mandaron:
 * alguno pudo estar ya como se pedía, o haberse borrado en otra pestaña.
 */
export const bulkWines = async (ids, action) => {
  const { data } = await api.post("/wines/bulk", { ids, action });
  invalidarDestacados();
  const r = data.data || {};
  // `ids`: los que el server de verdad procesó (tiene un tope por pedido). Un
  // server viejo no lo manda: ahí se asume que entraron todos.
  return {
    affected: r.affected ?? 0,
    ids: Array.isArray(r.ids) ? r.ids.map(String) : ids.map(String),
    omitidos: r.omitidos ?? 0,
  };
};
