/**
 * Los favoritos de quien todavía no tiene cuenta: viven sólo en este navegador (localStorage).
 *
 * Guardan identidad del vino, nada de la persona. No van en `CLAVES_POR_PERSONA`: se juntan antes de que exista una
 * sesión y tienen que sobrevivir al registro para poder pasarlos a la cuenta.
 */
export const CLAVE_FAVORITOS = "rincones_invitado_favoritos";
export const CLAVE_OFRECIDOS = "rincones_invitado_favoritos_ofrecido";
export const TOPE_FAVORITOS = 50;

export const claveDeVino = (v) => `${v.winery}|${v.name}|${v.varietal}`;

const CAMPOS = ["name", "winery", "varietal", "region", "type"];

// Lo guardado lo puede haber tocado cualquiera: sólo entran textos, recortados.
const limpiar = (v) => Object.fromEntries(CAMPOS.map((c) => [c, typeof v?.[c] === "string" ? v[c].slice(0, 120) : ""]));

export const leerFavoritos = () => {
  try {
    const lista = JSON.parse(localStorage.getItem(CLAVE_FAVORITOS) || "[]");
    return Array.isArray(lista) ? lista.map(limpiar).filter((v) => v.name).slice(0, TOPE_FAVORITOS) : [];
  } catch {
    return [];
  }
};

/** Devuelve false si el navegador no deja guardar (modo privado, cuota llena). */
export const escribirFavoritos = (lista) => {
  try {
    if (lista.length) localStorage.setItem(CLAVE_FAVORITOS, JSON.stringify(lista.map(limpiar)));
    else localStorage.removeItem(CLAVE_FAVORITOS);
    return true;
  } catch {
    return false;
  }
};

/** Pone o saca un vino. El más nuevo queda primero; pasado el tope se cae el más viejo. */
export const alternarFavorito = (lista, vino) => {
  const clave = claveDeVino(vino);
  const estaba = lista.some((v) => claveDeVino(v) === clave);
  if (estaba) return lista.filter((v) => claveDeVino(v) !== clave);
  // Un favorito nuevo vuelve a habilitar la oferta de pasarlos a la cuenta.
  try {
    localStorage.removeItem(CLAVE_OFRECIDOS);
  } catch {
    // Sin storage no hay oferta que rehabilitar.
  }
  return [limpiar(vino), ...lista].slice(0, TOPE_FAVORITOS);
};

export const yaSeOfrecieron = () => {
  try {
    return localStorage.getItem(CLAVE_OFRECIDOS) === "1";
  } catch {
    return true;
  }
};

export const marcarOfrecidos = () => {
  try {
    localStorage.setItem(CLAVE_OFRECIDOS, "1");
  } catch {
    // Sin storage tampoco hay favoritos que ofrecer.
  }
};
