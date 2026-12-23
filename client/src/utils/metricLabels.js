/**
 * Lenguaje llano para los paneles de métricas.
 *
 * Los contadores del server guardan claves técnicas (`wine_added`, `/descubri`). Mostrarlas
 * tal cual obliga a quien mira el panel a traducirlas de memoria, y a quien le muestra el panel
 * a un anunciante a explicarlas. Acá se traducen; lo que no se conoce se muestra como llega
 * (mejor una clave cruda que inventar un nombre).
 */

const EVENTOS = {
  pageview: "Pantallas abiertas",
  wine_added: "Vinos cargados",
  stock_added: "Veces que sumaste botellas",
  stock_corrected: "Correcciones de cantidad (no son consumo)",
  bottle_opened: "Botellas abiertas",
  wish_added: "Vinos marcados como favoritos",
  scan_consult: "Etiquetas escaneadas",
  sommelier_ask: "Preguntas al Sommelier",
  sommelier_feedback: "Valoraciones del Sommelier",
  sommelier_followup_click: "Sugerencias del Sommelier tocadas",
  sommelier_historial_abrir: "Charlas anteriores abiertas",
  sommelier_otra_opcion: "Pedidos de otra opción",
  sommelier_recipe: "Recetas pedidas",
  sommelier_reset: "Charlas nuevas empezadas",
  sommelier_retry: "Reintentos con el Sommelier",
  promo_click: "Toques en publicidades y destacados",
  cafecito_click: "Toques en Cafecito",
  otro: "Otros eventos",
};

const PANTALLAS = {
  // La portada de la app es Descubrí.
  "/": "Descubrí (portada)",
  "/bodega": "Mi Bodega",
  "/sommelier": "Sommelier",
  "/agregar": "Agregar vino",
  "/perfil": "Cuenta",
  "/valoraciones": "Valoraciones",
  "/vino/:id": "Ficha de un vino de tu bodega",
  "/descubrir/vino": "Ficha de un vino del catálogo",
  "/invitado": "Entrada como invitado",
  "/login": "Ingresar",
  "/register": "Crear cuenta",
  "/onboarding": "Primeros pasos",
  "/informe/:token": "Informe de anunciante",
  "/privacidad": "Privacidad",
  "/terminos": "Términos",
  "/otro": "Otras pantallas",
};

/** "wine_added" a "Vinos cargados". Lo desconocido vuelve igual: no se inventa un nombre. */
export const etiquetaEvento = (tipo) => EVENTOS[tipo] || String(tipo ?? "");

/** "/descubri" a "Descubrí". La ruta técnica se conserva aparte para el tooltip. */
export const etiquetaPantalla = (ruta) => PANTALLAS[ruta] || String(ruta ?? "");

/**
 * Cuánto cambió `actual` respecto de `anterior`.
 *
 * Devuelve `{ tipo, pct }` y NUNCA un número suelto, porque cada caso se lee distinto:
 *  - "sin-base": no hay período anterior comparable (null/undefined) o es 0 con algo ahora:
 *    un porcentaje sería infinito o inventado.
 *  - "igual": no cambió (incluye 0 contra 0).
 *  - "sube" / "baja": con el porcentaje redondeado a un decimal.
 */
export const variacion = (actual, anterior) => {
  // Un NaN (o un texto que no es número) no es un dato: sin base, nunca «NaN %».
  if (!Number.isFinite(actual) || !Number.isFinite(anterior)) {
    return { tipo: "sin-base", pct: null };
  }
  if (anterior === 0) return actual === 0 ? { tipo: "igual", pct: 0 } : { tipo: "sin-base", pct: null };
  const pct = Math.round(((actual - anterior) / anterior) * 1000) / 10;
  if (pct === 0) return { tipo: "igual", pct: 0 };
  return { tipo: pct > 0 ? "sube" : "baja", pct: Math.abs(pct) };
};
