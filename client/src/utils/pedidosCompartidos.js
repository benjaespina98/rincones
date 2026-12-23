/**
 * Pedidos GET compartidos: el que ya está en vuelo se reusa, y lo que se adelantó al abrir sesión sigue
 * sirviendo unos segundos a la pantalla que llega a buscarlo.
 *
 * Nada de esto es un caché de datos: un pedido normal se olvida apenas contesta, lo adelantado vence a los
 * VIGENCIA_MS, y CUALQUIER escritura (ver el interceptor de services/api.js) tira todo, así que después de
 * una mutación se vuelve a preguntar al server. Las claves llevan la persona.
 */
export const VIGENCIA_MS = 10000;

const pedidos = new Map();
let persona = "";

export const invalidarPedidos = () => pedidos.clear();

/** Quién está usando la app. Si cambia, lo pedido para otro no le sirve a nadie. */
export const fijarPersona = (id) => {
  const nueva = id ? String(id) : "";
  if (nueva !== persona) pedidos.clear();
  persona = nueva;
};

export function compartir(clave, pedir, { adelantado = false } = {}) {
  const k = `${persona}|${clave}`;
  const previo = pedidos.get(k);
  if (previo && (previo.vence === 0 || Date.now() < previo.vence)) return previo.promesa;

  // `vence` 0 = en vuelo.
  const entrada = { vence: 0, promesa: null };
  entrada.promesa = new Promise((resolve) => resolve(pedir()));
  pedidos.set(k, entrada);
  const soltar = () => {
    if (pedidos.get(k) === entrada) pedidos.delete(k);
  };
  entrada.promesa.then(() => {
    if (adelantado) entrada.vence = Date.now() + VIGENCIA_MS;
    else soltar();
  }, soltar);
  return entrada.promesa;
}
