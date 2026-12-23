/**
 * Pide la foto al tamaño en que se va a ver.
 *
 * El server guarda las fotos de Cloudinary con un ancho de 800 (ver imageStorage.service.js). En una fila de
 * Mi Bodega eso son decenas de KB de más por botella. Acá se cambia SÓLO ese tramo exacto, y sólo al
 * renderizar o precargar: la URL que se guarda es siempre la original. Cualquier otra cosa (data:, otro
 * origen, otra transformación) pasa igual.
 *
 * Lo que se precarga y lo que se pinta tienen que ser la MISMA URL: por eso los dos pasan por acá.
 */
const GUARDADA = "/upload/f_auto,q_auto,w_800,c_limit/";
const CLOUDINARY = /^https:\/\/res\.cloudinary\.com\//;

export const ALTO_FOTO = { spotlight: 700, rail: 400, grilla: 480, fila: 240 };

export function fotoUrl(url, alto) {
  if (typeof url !== "string" || !alto || !CLOUDINARY.test(url) || !url.includes(GUARDADA)) return url;
  return url.replace(GUARDADA, `/upload/f_auto,q_auto,h_${alto},c_limit/`);
}
