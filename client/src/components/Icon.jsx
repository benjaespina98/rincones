// Lightweight SVG icon set (Lucide-style, stroke = currentColor).
// Keeps the UI consistent across platforms instead of relying on emoji/unicode.

const PATHS = {
  "arrow-left": <path d="M19 12H5M12 19l-7-7 7-7" />,
  home: <path d="M3 10.5 12 3l9 7.5M5 9.5V21h14V9.5" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m21 21-4.3-4.3" />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  // Bajar un archivo: flecha a una base.
  download: <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />,
  minus: <path d="M5 12h14" />,
  // Menú de conversaciones (tres renglones, el de abajo más corto) y "nueva" (un
  // cuadrado con lápiz): los dos gestos que cualquier chat de IA pone en su barra.
  menu: <path d="M4 6h16M4 12h16M4 18h10" />,
  compose: (
    <>
      <path d="M12 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-6" />
      <path d="m18.4 2.6 3 3L12 15l-4 1 1-4Z" />
    </>
  ),
  // Pulgares (me sirvió / no me sirvió): trazados al estilo del resto del set.
  "thumb-up": (
    <>
      <path d="M7 10v11" />
      <path d="M15 5.9 14 10h5.8a2 2 0 0 1 1.9 2.6l-2.3 8a2 2 0 0 1-1.9 1.4H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.8a2 2 0 0 0 1.8-1.1L12 2a3.1 3.1 0 0 1 3 3.9Z" />
    </>
  ),
  "thumb-down": (
    <>
      <path d="M17 14V3" />
      <path d="M9 18.1 10 14H4.2a2 2 0 0 1-1.9-2.6l2.3-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.8a2 2 0 0 0-1.8 1.1L12 22a3.1 3.1 0 0 1-3-3.9Z" />
    </>
  ),
  // Tres puntos: el menú de acciones de un elemento ("más opciones"). Con trazo de 2 y
  // radio 1 salen puntos de 4px, del mismo peso que el resto del set.
  more: (
    <>
      <circle cx="5" cy="12" r="1" />
      <circle cx="12" cy="12" r="1" />
      <circle cx="19" cy="12" r="1" />
    </>
  ),
  check: <path d="M20 6 9 17l-5-5" />,
  circle: <circle cx="12" cy="12" r="8" />,
  x: <path d="M18 6 6 18M6 6l12 12" />,
  trash: <path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14" />,
  pencil: <path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />,
  "log-out": <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" />,
  sparkles: (
    <path d="M12 3l1.9 4.6L18.5 9.5 13.9 11.4 12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3ZM19 14l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8.8-2Z" />
  ),
  "map-pin": (
    <>
      <path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z" />
      <circle cx="12" cy="10" r="3" />
    </>
  ),
  "arrow-right": <path d="M5 12h14M13 5l7 7-7 7" />,
  "chevron-down": <path d="m6 9 6 6 6-6" />,
  "chevron-up": <path d="m6 15 6-6 6 6" />,
  // El chevron que apunta a la derecha: "esto abre otra pantalla".
  //
  // No existía, y en su lugar había DOS suplentes que dicen otra cosa. Uno era
  // `chevron-down` girado -90° con CSS (las filas del perfil): un ícono
  // dibujado para abrir un acordeón, rotado a mano en una hoja de estilos. El
  // otro era `arrow-right`, que es la flecha de "ir/enviar" y pesa mucho más
  // en pantalla — una lista de diez filas terminadas en flecha grita diez
  // veces lo mismo. El chevron fino es la convención de iOS y Android para
  // "hay más adentro", y ahora es una sola forma para toda la app.
  "chevron-right": <path d="m9 6 6 6-6 6" />,
  "chevron-left": <path d="m15 6-6 6 6 6" />,
  // Avión de papel: "mandar". Lo usa el campo del Sommelier.
  send: <path d="M21 3 10.5 13.5M21 3l-6.8 18-3.7-7.5L3 9.8 21 3Z" />,
  // El embudo: el ícono de filtrar que entiende todo el mundo. Antes se usaba el
  // engranaje, que significa "configuración" —otra cosa— y por eso no se leía.
  filter: <path d="M3 5h18l-7 8v5.5l-4 2V13L3 5Z" />,
  compass: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="m15.5 8.5-2.2 5.3-5.3 2.2 2.2-5.3 5.3-2.2Z" />
    </>
  ),
  // Dos flechas en círculo: "traeme otro". Es el ícono que todas las apps usan
  // para pedir el siguiente resultado. Antes acá iba la brújula, que promete
  // explorar —otra cosa— y por eso no se leía como lo que el botón hace.
  refresh: (
    <>
      <path d="M20 11a8 8 0 0 0-13.7-5.2L3.5 8.5" />
      <path d="M4 13a8 8 0 0 0 13.7 5.2l2.8-2.7" />
      <path d="M3.5 4v4.5H8M20.5 20v-4.5H16" />
    </>
  ),
  play: <path d="M7 5v14l11-7-11-7Z" />,
  // Nota musical. Las playlists podrían usar `play`, pero es el mismo ícono que
  // los videos: en una lista donde los dos grupos conviven, el color no alcanza
  // para distinguir un tema de un video.
  music: (
    <>
      <path d="M9 18V5l10-2v13" />
      <circle cx="6" cy="18" r="3" />
      <circle cx="16" cy="16" r="3" />
    </>
  ),
  graduation: (
    <>
      <path d="M12 4 2 9l10 5 10-5-10-5Z" />
      <path d="M6 11v5c0 1 2.7 2.5 6 2.5s6-1.5 6-2.5v-5" />
    </>
  ),
  chat: <path d="M4 5h16v11H8l-4 4V5Z" />,
  share: (
    <>
      <circle cx="18" cy="5" r="3" />
      <circle cx="6" cy="12" r="3" />
      <circle cx="18" cy="19" r="3" />
      <path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4" />
    </>
  ),
  calendar: (
    <>
      <rect x="3" y="4" width="18" height="17" rx="2" />
      <path d="M3 9h18M8 3v3M16 3v3" />
    </>
  ),
  cake: (
    <>
      <path d="M4 20h16M5 20v-7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v7" />
      <path d="M4 15c1.2 0 1.2 1 2.4 1s1.2-1 2.4-1 1.2 1 2.4 1 1.2-1 2.4-1 1.2 1 2.4 1 1.2-1 2.4-1" />
      <path d="M12 8V6M12 4v.01" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9v.1a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5" width="18" height="14" rx="2" />
      <path d="m3 7 9 6 9-6" />
    </>
  ),
  lock: (
    <>
      <rect x="4" y="11" width="16" height="10" rx="2" />
      <path d="M8 11V8a4 4 0 0 1 8 0v3" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4 21c0-4 4-6 8-6s8 2 8 6" />
    </>
  ),
  eye: (
    <>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "eye-off": (
    <>
      <path d="M9.9 5.2A9.6 9.6 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3 3.6M6 6.5A17 17 0 0 0 2 12s3.6 7 10 7a9.5 9.5 0 0 0 4-.9" />
      <path d="M3 3l18 18M9.9 9.9a3 3 0 0 0 4.2 4.2" />
    </>
  ),
  camera: (
    <>
      <path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1Z" />
      <circle cx="12" cy="13" r="3.2" />
    </>
  ),
  // Marco de escaneo: cuatro esquinas y una línea. Dice «leer una etiqueta» sin ser una cámara (el botón de
  // Escanear de la barra era una cámara en una píldora y no gustaba).
  scan: (
    <>
      <path d="M4 8V6a2 2 0 0 1 2-2h2" />
      <path d="M16 4h2a2 2 0 0 1 2 2v2" />
      <path d="M20 16v2a2 2 0 0 1-2 2h-2" />
      <path d="M8 20H6a2 2 0 0 1-2-2v-2" />
      <path d="M4 12h16" />
    </>
  ),
  tag: (
    <>
      <path d="M3 12V4a1 1 0 0 1 1-1h8l9 9-9 9-9-9Z" />
      <circle cx="7.5" cy="7.5" r="1.4" />
    </>
  ),
  store: (
    <>
      <path d="M3.5 9h17l-1.2-4.2a1.5 1.5 0 0 0-1.4-1.1H6.1a1.5 1.5 0 0 0-1.4 1.1L3.5 9Z" />
      <path d="M5 9v10.5a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9" />
      <path d="M10 20.5V14h4v6.5" />
    </>
  ),
  utensils: (
    <>
      <path d="M6 3v7a2 2 0 0 0 4 0V3" />
      <path d="M8 10v11" />
      <path d="M17.5 3c-1.7 1.2-2.5 3-2.5 5.2 0 1.6.7 2.7 2 3.3V21" />
    </>
  ),
  users: (
    <>
      <circle cx="9" cy="8" r="3.2" />
      <path d="M3.5 20a5.5 5.5 0 0 1 11 0" />
      <path d="M16 5.3a3.2 3.2 0 0 1 0 5.4M17.5 20a5.5 5.5 0 0 0-2.2-4.4" />
    </>
  ),
  grid: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.6" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.6" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.6" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.6" />
    </>
  ),
  book: <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />,
  list: (
    <>
      <path d="M8 6h13M8 12h13M8 18h13" />
      <circle cx="3.8" cy="6" r="1.1" />
      <circle cx="3.8" cy="12" r="1.1" />
      <circle cx="3.8" cy="18" r="1.1" />
    </>
  ),
  image: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="8.5" cy="9.5" r="1.6" />
      <path d="m4 18 5-5 4 4 3-3 4 4" />
    </>
  ),
  star: <path d="M12 3.3l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.4 9.4l5.8-.8L12 3.3Z" />,
  "alert-triangle": (
    <>
      <path d="M12 3 2 20h20L12 3Z" />
      <path d="M12 10v4M12 17.5v.5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 7.5v.5" />
    </>
  ),
  // Una taza con vapor: "invitame un café". Trazo fino como el resto, no el emoji, que se
  // dibuja a color y rompía con la app.
  coffee: (
    <>
      <path d="M4 9h12v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5V9Z" />
      <path d="M16 11h1.5a2.5 2.5 0 0 1 0 5H16" />
      <path d="M8 3.5v2M12 3.5v2" />
    </>
  ),
  // Cuatro esquinas abriéndose: "esto se ve más grande". Va sobre las fotos que
  // abren el visor a pantalla completa.
  expand: <path d="M9 3H3v6M21 9V3h-6M15 21h6v-6M3 15v6h6" />,
};

// Variantes sólidas. Además de heart/star, acá viven los íconos de la barra de
// navegación y la marca, que antes estaban duplicados dentro de
// BottomTabNavigation como un set de SVG paralelo.
const FILLED = {
  // Corazón simétrico y prolijo (el anterior se veía torcido a tamaño chico).
  heart:
    "M12 21.35 3.6 12.9a5.5 5.5 0 0 1 7.8-7.77l.6.6.6-.6a5.5 5.5 0 0 1 7.8 7.77L12 21.35Z",
  star: "M12 3.3l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8L3.4 9.4l5.8-.8L12 3.3Z",
  // Copa: la usa el Sommelier. Cáliz ancho, tallo fino y base: sin las tres partes se leía
  // como un tubo o una botella.
  "wine-glass":
    "M6 2h12l-.3 5.2a5.7 5.7 0 0 1-4.7 5.5V20h3a1 1 0 0 1 0 2H8a1 1 0 0 1 0-2h3v-7.3a5.7 5.7 0 0 1-4.7-5.5L6 2Z",
  // Brújula: Descubrí. La aguja gira al revés que el círculo, así queda calada.
  compass:
    "M12 2a10 10 0 1 1 0 20 10 10 0 0 1 0-20Zm4.2 5.8-6.1 2.3-2.3 6.1 6.1-2.3 2.3-6.1Z",
  // Botella: representa la bodega/colección.
  bottle:
    "M10.4 2h3.2v2.4c0 .5.1 1 .4 1.5l.9 1.6c.4.7.6 1.5.6 2.3V20a2 2 0 0 1-2 2h-2.6a2 2 0 0 1-2-2V9.8c0-.8.2-1.6.6-2.3l.9-1.6c.3-.5.4-1 .4-1.5V2Z",
  sparkle: "m12 3 2.2 5.3L19.5 10l-5.3 2.2L12 17.5l-2.2-5.3L4.5 10l5.3-1.7L12 3Z",
  "user-solid":
    "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm0 2c-4 0-7 2.2-7 5v1h14v-1c0-2.8-3-5-7-5Z",
  "plus-solid": "M11 5h2v6h6v2h-6v6h-2v-6H5v-2h6V5Z",
};

const HEART_OUTLINE =
  "M12 21.35 3.6 12.9a5.5 5.5 0 0 1 7.8-7.77l.6.6.6-.6a5.5 5.5 0 0 1 7.8 7.77L12 21.35Z";

export default function Icon({ name, filled = false, size = 20, className = "", ...rest }) {
  // Filled variants (heart/star) render a solid shape.
  if (filled && FILLED[name]) {
    return (
      <svg
        className={`icon ${className}`}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        stroke="none"
        aria-hidden="true"
        {...rest}
      >
        <path d={FILLED[name]} />
      </svg>
    );
  }

  const content = name === "heart" ? <path d={HEART_OUTLINE} /> : PATHS[name];

  // Algunos íconos (copa, botella, destello) existen SÓLO como forma sólida:
  // no tienen versión de contorno porque no tendría sentido dibujarlos así.
  // Sin este fallback, pedirlos sin `filled` devolvía null y NO SE DIBUJABA NADA
  // —el estado vacío del Sommelier mostraba un círculo hueco, y la barra de
  // navegación dependía de que cada llamada se acordara de pasar `filled`.
  if (!content && FILLED[name]) {
    return (
      <svg
        className={`icon ${className}`}
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="currentColor"
        stroke="none"
        aria-hidden="true"
        {...rest}
      >
        <path d={FILLED[name]} />
      </svg>
    );
  }

  if (!content) return null;

  return (
    <svg
      className={`icon ${className}`}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      {...rest}
    >
      {content}
    </svg>
  );
}
