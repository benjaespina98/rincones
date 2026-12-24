/**
 * Lista o fotos, por pestaña de Mi Bodega. Tomados arranca en fotos (se reconoce la etiqueta) y las demás en lista
 * (se lee la cantidad). Manda lo que la persona eligió en cada pestaña.
 *
 * Antes era una sola preferencia para todas y se escribía sola al entrar: un "list" viejo no dice que alguien lo haya
 * elegido y se ignora; un "grid" sólo podía salir de tocar el botón, así que vale para todas.
 */
const CLAVE = "rincones_bodega_vista";
const MODOS = ["grid", "list"];

export const modoPorDefecto = (vista) => (vista === "probados" ? "grid" : "list");

export const leerModos = () => {
  try {
    const crudo = localStorage.getItem(CLAVE);
    if (crudo === "grid") return { todas: "grid" };
    const guardado = JSON.parse(crudo);
    return guardado && typeof guardado === "object" && !Array.isArray(guardado) ? guardado : {};
  } catch {
    return {};
  }
};

export const modoDe = (modos, vista) =>
  [modos[vista], modos.todas].find((m) => MODOS.includes(m)) || modoPorDefecto(vista);

export const guardarModo = (modos, vista, modo) => {
  const nuevos = { ...modos, [vista]: modo };
  try {
    localStorage.setItem(CLAVE, JSON.stringify(nuevos));
  } catch {
    // Sin almacenamiento la app funciona igual: sólo no se recuerda.
  }
  return nuevos;
};
