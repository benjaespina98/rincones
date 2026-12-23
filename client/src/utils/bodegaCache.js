/**
 * Caché de la bodega, en un módulo propio y SIN importar `wineApi`.
 *
 * Vivía dentro de `useWineCollection`, que importa toda la API de vinos; como el cierre de sesión (AuthContext, que
 * va en el bundle de entrada) necesita tirar el caché, arrastraba `wineApi` a la carga inicial (+2,7 kB gzip). Acá
 * no hay nada de red: sólo el estado del módulo y sus escrituras.
 */

/**
 * ── LA BODEGA QUE YA SE BAJÓ NO SE VUELVE A ESPERAR ─────────────────────────
 * Este hook pedía la colección entera en CADA montaje. Y Mi Bodega se monta
 * cada vez que se entra a la pestaña: mirabas un vino, volvías con el botón de
 * atrás, y la lista que acababas de ver se borraba para mostrar un esqueleto
 * mientras la red traía exactamente lo mismo. La espera no era de datos —ya los
 * teníamos hace diez segundos—, era de ida y vuelta.
 *
 * El caché vive en el módulo y no en un estado de React a propósito: tiene que
 * sobrevivir al desmontaje del componente, que es justamente el momento que
 * queremos que deje de costar. Se sigue revalidando SIEMPRE al montar —lo
 * guardado se muestra, no se cree— así que un cambio hecho en otra pestaña
 * aparece igual; lo que cambia es que la lista vieja se queda en pantalla
 * mientras tanto en lugar de dejar el hueco.
 *
 * `null` significa "nunca se cargó" y es distinto de `[]`, que es una bodega
 * vacía de verdad: sin esa distinción, quien todavía no cargó ningún vino vería
 * el mensaje de bodega vacía antes de que llegara la respuesta.
 */
let cacheDeBodega = null;

/** Lo que hay cargado (o `null`: nunca se cargó). */
export const leerCacheDeBodega = () => cacheDeBodega;

/** Guarda la lista que acaba de traer la red o que dejó una escritura local. */
export const guardarCacheDeBodega = (lista) => {
  cacheDeBodega = lista;
};

/**
 * Tira el caché. La llama el cierre de sesión: los vinos son de una persona, y
 * si el siguiente que entra en este mismo navegador viera la lista del anterior
 * —aunque fuera medio segundo, hasta que la revalidación la reemplace— sería una
 * filtración de datos privados, no un problema de rendimiento.
 */
export const limpiarCacheDeBodega = () => {
  cacheDeBodega = null;
};

/**
 * Quiénes están mirando la bodega ahora. El caché es del módulo, pero cada
 * montaje del hook tiene su propia copia en estado: sin avisarles, una escritura
 * hecha por OTRO lado —el «Deshacer» de un aviso que sobrevive a la pantalla que
 * lo creó, otra instancia montada— cambiaba el caché y dejaba la lista montada
 * mostrando el valor de antes hasta la próxima revalidación.
 */
export const oyentes = new Set();

/**
 * Aplica un cambio sobre el caché y avisa a las listas montadas. Funciona aunque
 * la pantalla que lo disparó ya se haya desmontado (el aviso con «Deshacer» dura
 * ocho segundos y puede sobrevivirla): un setState sobre un componente desmontado
 * no hace nada, y el caché se quedaba con el valor viejo.
 */
/**
 * Cuántas escrituras se aplicaron desde que arrancó el módulo. Una carga que
 * salió ANTES de una escritura y vuelve DESPUÉS trae la bodega de antes: si se
 * aplicara tal cual, tocar «−» y ver volver la cantidad anterior. Cada carga
 * anota el número con el que salió y se descarta si cambió.
 */
let escrituras = 0;

/** Cuántas escrituras van (para descartar una carga que salió antes de una). */
export const leerEscrituras = () => escrituras;

/** Cuenta una escritura que se hizo por el camino local (sin caché todavía). */
export const contarEscritura = () => {
  escrituras += 1;
};

/** Sólo para tests: el contador es del módulo y sobrevive entre casos. */
export const reiniciarEscrituras = () => {
  escrituras = 0;
};

export const aplicarACache = (actualizar) => {
  if (cacheDeBodega === null) return false;
  escrituras += 1;
  cacheDeBodega = actualizar(cacheDeBodega);
  oyentes.forEach((avisar) => avisar(cacheDeBodega));
  return true;
};

/**
 * La respuesta de una escritura no trae la foto del banco compartido (sólo la del vino): sin esto, tomar una botella
 * dejaba la tarjeta sin foto hasta la próxima carga.
 */
export const conservarFoto = (nuevo, anterior) =>
  nuevo?.image || !anterior?.image ? nuevo : { ...nuevo, image: anterior.image, imageSource: anterior.imageSource };

/** Reemplaza un vino ya cargado por su versión nueva, en el caché y en las listas montadas. */
export const reemplazarVinoEnBodega = (wine) =>
  aplicarACache((prev) => prev.map((w) => (w._id === wine?._id ? conservarFoto(wine, w) : w)));

/**
 * Devuelve a las listas montadas un vino que acaba de volver (el "Deshacer" de un borrado). Si todavía no hay caché
 * no hace nada: la próxima carga lo trae.
 */
export const insertarVinoEnBodega = (wine) =>
  Boolean(wine?._id) && aplicarACache((prev) => [wine, ...prev.filter((w) => w._id !== wine._id)]);

/** La ficha abierta tiene su propia copia del vino: se entera acá de lo que otra pantalla (o un aviso) le cambió. */
const fichas = new Set();
export const alAnunciarVino = (avisar) => {
  fichas.add(avisar);
  return () => {
    fichas.delete(avisar);
  };
};
export const anunciarVino = (wine) => fichas.forEach((avisar) => avisar(wine));
