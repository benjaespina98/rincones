/**
 * Precarga de fotos para que una tarjeta aparezca ENTERA.
 *
 * Antes la tarjeta de Descubrí llegaba con el texto y la foto se sumaba después (hasta varios segundos con
 * mala señal): el texto se leía, la botella "popeaba" y se sentía roto. Ahora la pantalla mantiene el
 * esqueleto (con la misma forma que la tarjeta) hasta que la foto está bajada y decodificada, con un tope:
 * si la foto no llega a tiempo la tarjeta sale igual con la silueta de la botella y la foto se funde encima
 * sin mover nada (ver WinePhoto).
 */

import { ALTO_FOTO, fotoUrl } from "./fotoUrl";

const yaPedidas = new Set();

/** Pide la foto al navegador (queda en su caché HTTP). Devuelve una promesa que resuelve true si cargó, false si falló. */
export function precargarFoto(url) {
  if (typeof url !== "string" || !url || url.startsWith("data:") || typeof Image === "undefined") {
    return Promise.resolve(false);
  }
  return new Promise((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      yaPedidas.add(url);
      // `decode()` deja la imagen lista para pintar sin parpadeo; si no existe o falla, alcanza con que haya cargado.
      if (typeof img.decode === "function") img.decode().then(() => resolve(true), () => resolve(true));
      else resolve(true);
    };
    img.onerror = () => resolve(false);
    img.src = url;
  });
}

/** Espera la foto, pero nunca más que `tope` ms: resuelve true (llegó) o false (falló o se acabó el tiempo). */
export function esperarFoto(url, tope = 1500) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(false), tope);
    precargarFoto(url).then((ok) => {
      clearTimeout(timer);
      resolve(ok);
    });
  });
}

/** Calienta las fotos de las próximas recomendaciones (las que aparecen con "Recomendame otro"), de a pocas. */
export function precargarSiguientes(vinos, { desde = 0, cantidad = 3 } = {}) {
  const urls = (vinos || [])
    .filter((w) => w && w.fotoConfiable === true)
    // La misma URL que pinta la tarjeta destacada: otra distinta sería bajar la foto dos veces.
    .map((w) => fotoUrl(w.image, ALTO_FOTO.spotlight))
    .filter((u) => typeof u === "string" && u && !yaPedidas.has(u));
  urls.slice(desde, desde + cantidad).forEach((u) => {
    yaPedidas.add(u);
    precargarFoto(u);
  });
}
