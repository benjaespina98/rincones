/**
 * Validación de lo que llega al crear o editar un vino.
 *
 * Antes no había: cosecha 1899, precio negativo o un nombre de 100.000 caracteres entraban a la
 * base o reventaban en un 500 genérico ("Algo falló de nuestro lado"), sin decir qué corregir. Acá
 * se devuelve el PRIMER problema como un mensaje para mostrar tal cual, o `null` si está todo bien.
 *
 * Es validación de forma y rango, no de contenido: el texto raro (comillas, "<script>") no se
 * rechaza porque la UI siempre escapa; sólo se acota el largo.
 */
const MAX = { name: 120, line: 120, winery: 120, region: 120, varietal: 80, notes: 4000, currency: 10, text: 120, rawText: 8000, type: 40 };
// El cliente manda la foto reducida (1280 px, mucho menos de 1 MB), pero si el navegador no puede
// decodificarla cae al archivo original, de hasta 7 MB (~9,8 M en base64).
const MAX_FOTO = 10_000_000;
const MAX_URL = 2048;

const vacio = (v) => v === undefined || v === null || v === "";

const entero = (v) => Number.isInteger(Number(v));

const validarVino = (body = {}, { parcial = false, ahora = new Date() } = {}) => {
  const b = body && typeof body === "object" ? body : {};
  const anioMax = ahora.getFullYear() + 1;

  if (!parcial || b.name !== undefined) {
    if (typeof b.name !== "string" && !(parcial && vacio(b.name))) return "El nombre del vino es obligatorio";
    if (typeof b.name === "string" && b.name.trim() === "") return "El nombre del vino es obligatorio";
  }

  // Un campo de texto que llega como objeto o lista (`{"$gt":""}`, `["a"]`) no es un texto con un
  // error: es otra cosa. Se rechaza antes de que `String()` lo convierta en "[object Object]" o
  // un Mongoose lo castee de maneras raras.
  for (const campo of ["name", "line", "winery", "region", "varietal", "notes", "cellarLocation", "store", "type", "image", "rawText", "currency", "cellarShelf"]) {
    const v = b[campo];
    if (v !== undefined && v !== null && typeof v !== "string") return "Hay un dato que no es un texto válido";
  }

  for (const [campo, etiqueta, largoDe] of [
    ["name", "El nombre", "largo"],
    ["line", "La línea", "larga"],
    ["winery", "La bodega", "larga"],
    ["region", "La región", "larga"],
    ["varietal", "La uva", "larga"],
    ["notes", "Las notas", "largas"],
    ["cellarLocation", "La ubicación", "larga"],
    ["store", "El lugar de compra", "largo"],
    ["cellarShelf", "La posición", "larga"],
    ["currency", "La moneda", "larga"],
  ]) {
    const limite = MAX[campo] || MAX.text;
    if (typeof b[campo] === "string" && b[campo].length > limite) {
      return `${etiqueta} ${etiqueta.startsWith("Las") ? "son" : "es"} demasiado ${largoDe} (máximo ${limite} caracteres)`;
    }
  }

  if (typeof b.rawText === "string" && b.rawText.length > MAX.rawText) return "El texto de la etiqueta es demasiado largo";
  if (typeof b.type === "string" && b.type.length > MAX.type) return "El tipo de vino no es válido";
  if (typeof b.image === "string" && b.image.length > (b.image.startsWith("data:") ? MAX_FOTO : MAX_URL)) {
    return "La foto es demasiado pesada";
  }

  if (!vacio(b.vintage) && b.vintage !== 0) {
    const n = Number(b.vintage);
    if (!entero(b.vintage) || n < 1900 || n > anioMax) return `La cosecha tiene que ser un año entre 1900 y ${anioMax}`;
  }

  if (!vacio(b.rating)) {
    const n = Number(b.rating);
    if (!Number.isFinite(n) || n < 0 || n > 5) return "El puntaje tiene que estar entre 0 y 5";
  }

  for (const precio of [b.price, b.precioUltimaCompra]) {
    if (vacio(precio)) continue;
    const n = typeof precio === "object" ? Number.NaN : Number(precio);
    if (!Number.isFinite(n) || n < 0 || n > 100000000) return "El precio tiene que ser un número positivo";
  }

  if (!vacio(b.quantity)) {
    const n = Number(b.quantity);
    if (!Number.isFinite(n) || n < 0 || n > 100000) return "La cantidad tiene que estar entre 0 y 100.000";
  }

  if (!vacio(b.consumptionCount)) {
    const n = Number(b.consumptionCount);
    if (!entero(b.consumptionCount) || n < 0 || n > 100000) return "Las veces que lo tomaste tienen que estar entre 0 y 100.000";
  }

  for (const [campo, etiqueta] of [["lastConsumedAt", "de la última toma"], ["purchasedAt", "de compra"]]) {
    const v = b[campo];
    if (vacio(v)) continue;
    const d = typeof v === "string" || typeof v === "number" ? new Date(v) : null;
    // `NaN` no cumple ninguna comparación: una fecha ilegible cae acá también.
    if (!d || !(d.getUTCFullYear() >= 1900 && d.getUTCFullYear() <= anioMax)) return `La fecha ${etiqueta} no es válida`;
  }

  if (!vacio(b.status) && !["stock", "tasted", "archived"].includes(String(b.status).trim())) {
    return "El estado del vino no es válido";
  }

  const desde = vacio(b.drinkFrom) ? null : Number(b.drinkFrom);
  const hasta = vacio(b.drinkUntil) ? null : Number(b.drinkUntil);
  for (const [n, etiqueta] of [[desde, "Beber desde"], [hasta, "Beber hasta"]]) {
    if (n !== null && (!entero(n) || n < 1900 || n > 2200)) return `${etiqueta} tiene que ser un año válido`;
  }
  if (desde !== null && hasta !== null && desde > hasta) return "\"Beber desde\" no puede ser posterior a \"Beber hasta\"";

  return null;
};

const CAMPOS_DE_TEXTO = ["name", "line", "winery", "region", "varietal", "notes", "cellarLocation", "cellarShelf", "store", "currency", "type", "image", "rawText"];
const CAMPOS_SUELTOS = [...CAMPOS_DE_TEXTO, "vintage", "rating", "price", "quantity", "consumptionCount", "lastConsumedAt", "purchasedAt", "status", "drinkFrom", "drinkUntil"];

/**
 * Restaurar un vino borrado ("Deshacer") reenvía datos que ya estaban guardados, algunos de antes de que se
 * validaran. Rechazarlos perdería el vino para siempre: acá el campo que no pasa `validarVino` se acota o se
 * descarta. `restauraDe` lo manda el cliente, así que esto nunca deja pasar un valor: sólo recorta o quita, y el
 * resultado se vuelve a validar igual que cualquier alta. Sin un `restauraDe` con forma de id, no toca nada.
 */
const sanearRestauracion = (body, opciones) => {
  if (typeof body?.restauraDe !== "string" || !/^[0-9a-fA-F]{24}$/.test(body.restauraDe)) return body;
  const b = { ...body };
  const falla = (datos) => validarVino(datos, { ...opciones, parcial: true }) !== null;

  for (const campo of CAMPOS_SUELTOS) {
    const v = b[campo];
    if (v === undefined || !falla({ [campo]: v })) continue;
    // Los textos largos se recortan; una moneda recortada ya no es una moneda, así que ésa se descarta.
    if (typeof v === "string" && CAMPOS_DE_TEXTO.includes(campo) && !["currency", "image", "type"].includes(campo)) b[campo] = v.slice(0, MAX[campo] || MAX.text);
    // Las cuentas se acotan: descartar `quantity` la dejaría en el 1 por defecto, una botella inventada.
    else if (campo === "quantity" || campo === "consumptionCount") b[campo] = Math.floor(Math.min(Math.max(Number(v) || 0, 0), 100000));
    // Sin nombre no hay vino que restaurar: un nombre que no es texto se sigue rechazando.
    else if (campo !== "name") delete b[campo];
  }

  // Cada año puede ser válido y el par no (desde > hasta).
  if (falla({ drinkFrom: b.drinkFrom, drinkUntil: b.drinkUntil })) {
    delete b.drinkFrom;
    delete b.drinkUntil;
  }
  return b;
};

module.exports = { validarVino, sanearRestauracion, MAX };
