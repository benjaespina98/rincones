/**
 * Un precio como lo escribe cualquiera acá: "12.500", "12500,50", "$ 12.500,50" o "12500.50" (el punto que da el teclado
 * del teléfono). El punto separa miles sólo si agrupa de a tres; si no, es la coma decimal.
 * Vacío es `null`; lo que no es un precio, `NaN`.
 */
export const leerPrecio = (texto) => {
  const t = String(texto ?? "").replace(/[$\s]/g, "");
  if (t === "") return null;
  if (/^\d{1,3}(\.\d{3})+(,\d+)?$/.test(t)) return Number(t.replace(/\./g, "").replace(",", "."));
  return /^\d+([.,]\d+)?$/.test(t) ? Number(t.replace(",", ".")) : Number.NaN;
};

/** La recompra más nueva con precio, o `null`. Misma regla que `loteDeLaUltimaCompra` del servidor. */
export const recompraConPrecio = (wine) => {
  const lotes = [...(wine?.lots || [])].sort((a, b) => new Date(a.addedAt) - new Date(b.addedAt));
  // El primer lote es la compra que describe `purchase`, que además se puede editar: manda ésa.
  const recompras = Number(wine?.purchase?.price) > 0 ? lotes.slice(1) : lotes;
  return recompras.filter((l) => Number(l.price) > 0).at(-1) || null;
};

/** Lo último que pagaste: el de la última recompra, o el precio cargado en el vino. */
export const ultimoPrecio = (wine) => Number(recompraConPrecio(wine)?.price) || Number(wine?.purchase?.price) || 0;
