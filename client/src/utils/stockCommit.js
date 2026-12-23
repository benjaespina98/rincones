/**
 * El «Deshacer» de stock y qué cuenta como métrica.
 *
 * ── LAS TRES INTENCIONES ────────────────────────────────────────────────────
 *   Tomé una botella  → consumo: baja el stock, marca el vino como probado y suma a «Tomado N veces» y a
 *                       «este mes». Es lo único que cuenta como consumo.
 *   Compré más        → una compra: suma botellas como un lote nuevo con fecha de hoy.
 *   Corregir el número → ajuste de inventario: deja el stock en el número real. NO cuenta como tomada ni toca
 *                       «este mes»; hacia arriba tampoco finge una compra distinta de las demás.
 *
 * ── CÓMO SE DESHACE ─────────────────────────────────────────────────────────
 * El cambio se aplica enseguida (así la fila se ve bien y no se pierde si cerrás la app) y el aviso trae
 * «Deshacer» durante `VENTANA_DESHACER_MS`. El servidor revierte exacto lo que movió: el lote, el contador de
 * tomas, la fecha de la última toma y el contador de «probados» del perfil (ver `adjustStock`).
 *
 * Lo único que no se puede «des-enviar» es la analítica de uso (`trackEvent`): por eso se manda recién cuando
 * la ventana se cierra sin que se deshaga. Un toque accidental deshecho no deja ni rastro, ni en tus métricas ni
 * en las del producto. (Se evaluó retener todo el cambio en el cliente hasta que cierre la ventana: se descartó
 * porque una pestaña cerrada o un teléfono bloqueado en esos segundos perdería un cambio que la persona ya vio.)
 */

/** Lo que dura el aviso con «Deshacer» (el aviso de abrir dura lo mismo). */
export const VENTANA_DESHACER_MS = 9000;

/**
 * Ejecuta `fn` cuando se cierra la ventana de deshacer. Devuelve cómo cancelarla (al deshacer).
 * Es un timer del módulo y no de un componente: tiene que sobrevivir a que la pantalla se desmonte, igual que
 * el aviso.
 */
export const diferirMetrica = (fn, ms = VENTANA_DESHACER_MS) => {
  const pendiente = () => {
    if (!pendientes.delete(pendiente)) return;
    clearTimeout(t);
    fn();
  };
  pendientes.add(pendiente);
  const t = setTimeout(pendiente, ms);
  return () => {
    pendientes.delete(pendiente);
    clearTimeout(t);
  };
};

/**
 * Si la pestaña se cierra antes de que venza la ventana, el timer no llega a correr y la métrica se perdía:
 * en `pagehide` se mandan ya las que no se deshicieron. Pasar a `hidden` (cambiar de app) NO las manda: la
 * persona puede volver y tocar «Deshacer», y quedaría contado algo que se deshizo. Costo aceptado: si el
 * sistema mata la app en segundo plano sin `pagehide`, esa métrica se pierde.
 *
 * Va en fase de captura para correr ANTES que el vaciado de la cola de analytics (services/analyticsApi.js),
 * que escucha el mismo evento: así entra en la tanda que sale con `sendBeacon`.
 */
const pendientes = new Set();
const vaciar = () => [...pendientes].forEach((p) => p());

if (typeof window !== "undefined") {
  window.addEventListener("pagehide", vaciar, true);
}

/** Cuánto hay que mover para dejar el stock en `total` (acotado a 0..999). */
export const deltaDeCorreccion = (stock, total) => {
  const actual = Math.max(0, Number(stock) || 0);
  const objetivo = Math.max(0, Math.min(999, Math.floor(Number(total) || 0)));
  return objetivo - actual;
};
