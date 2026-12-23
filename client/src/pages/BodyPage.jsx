import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import ConfirmModal from "../components/ConfirmModal";
import AddStockSheet from "../components/AddStockSheet";
import Icon from "../components/Icon";
import BodegaFilters from "../components/BodegaFilters";
import Segmented from "../components/Segmented";
import LoadingSkeleton from "../components/LoadingSkeleton";
import EmptyState from "../components/EmptyState";
import ErrorState from "../components/ErrorState";
import WishlistPanel from "../components/WishlistPanel";
import BodegaResumen from "../components/BodegaResumen";
import WineRow from "../components/WineRow";
import { cierraEsteAnio } from "../utils/cellarStatus";
import Chip from "../components/Chip";
import { useToast } from "../context/ToastContext";
import { useWineCollection } from "../hooks/useWineCollection";
import { mensajeDelServidor } from "../utils/mensajeDelServidor";
import { useWishlist } from "../hooks/useWishlist";
import { useEstadoDeEntrada } from "../hooks/useRestaurarScroll";
// Buscar, filtrar y ordenar salieron de acá a un módulo propio: son funciones
// puras con reglas que nacieron de bugs reportados, y adentro de este archivo
// no se podían testear ni leer. Ver utils/bodegaFiltros.js.
import {
  terminosDe,
  pasaBusqueda as pasaBusquedaDe,
  pasaFiltros as pasaFiltrosDe,
  opcionesDe,
  ordenarVinos,
  resultadosDe,
  deseosQueCoinciden,
} from "../utils/bodegaFiltros";
import { WINE_TYPE_LABELS } from "../data/wineReference";
import { normalizarVista, pasaVista, VISTA_DESEOS, VISTA_SIN_STOCK } from "../utils/cellarViews";
import { wineDisplayName } from "../utils/wineIdentity";
import { payloadParaRestaurar } from "../utils/restoreWine";
import {
  requiereConfirmarSacar,
  mensajeConfirmarSacar,
  mensajeSumar,
  mensajeAbrir,
  mensajeCorregir,
  mensajeConfirmarUltima,
  dondeQueda,
} from "../utils/tomados";
import { diferirMetrica, deltaDeCorreccion, VENTANA_DESHACER_MS } from "../utils/stockCommit";
import { trackEvent } from "../services/analyticsApi";
import { tapHaptic } from "../utils/haptics";
import { conTransicion } from "../utils/viewTransition";
import "./BodyPage.css";

/**
 * ── POR QUÉ LOS FILTROS SE SEPARARON EN EJES ────────────────────────────────
 * Había UN solo estado (`filterType`) que mezclaba cinco preguntas distintas:
 * si tenés el vino, si lo probaste, si es favorito, de
 * qué tipo es y si está listo para abrir. Al ser uno solo, elegir "Tinto"
 * apagaba "En stock", así que "los tintos que tengo en casa" —la consulta más
 * obvia de una bodega— era imposible. No es un detalle: es la razón por la que
 * la pantalla se vuelve tediosa cuando hay muchos vinos, porque cada filtro
 * cancela al anterior en vez de acumularse.
 *
 * Ahora hay un eje PRINCIPAL (qué parte de la colección estás mirando) y
 * filtros que se combinan libremente encima.
 */

/** Los tipos de vino, para validar lo que llega por la URL. */
const TIPOS = ["red", "white", "rosé", "sparkling", "fortified"];

/** Cómo se llama cada tipo en plural en los chips de filtro rápido. */

/** El nombre de cada vista, para decir "en Favoritos no hay ninguno" y no
 *  un id técnico. Vive acá y no en el segmentado de más abajo porque este
 *  uso es al revés: ahí se arma la lista de opciones, acá se busca UNA por
 *  su id. */
const VISTA_LABEL = { instock: "En stock", probados: "Ya tomados", [VISTA_DESEOS]: "Favoritos", [VISTA_SIN_STOCK]: "Sin stock" };

// Los filtros sobreviven a la sesión, igual que lista/grilla. Una sola clave con
// todo adentro: son una configuración, no ocho preferencias sueltas.
const FILTROS_KEY = "rincones_bodega_filtros";
// El aviso de los dos botones de la fila se muestra hasta que lo cerrás.
const AYUDA_KEY = "rincones_bodega_ayuda_vista";

const yaVioLaAyuda = () => {
  try {
    return localStorage.getItem(AYUDA_KEY) === "1";
  } catch {
    return false;
  }
};

const leerFiltrosGuardados = () => {
  try {
    const raw = localStorage.getItem(FILTROS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    // Cualquier cosa que no sea un objeto (una versión vieja, algo tocado a
    // mano) se ignora en silencio: no vale romper la bodega por un filtro.
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

export default function BodyPage({ initialFilter = "instock" }) {
  const navigate = useNavigate();
  const { addToast, removeToast, showSuccess, showError } = useToast();
  const {
    wines,
    loading,
    error,
    addWine,
    deleteWine,
    toggleFavorite,
    updateWineTasted,
    openBottle,
    undoOpenBottle,
    adjustStock,
    corregirStock,
    deshacerCorreccion,
    bulkAction,
    recargar,
  } = useWineCollection();

  /**
   * La lista de "Quiero probar" (los vinos que NO tenés).
   *
   * Se carga junto con la bodega y no recién al abrir su vista, por el
   * segmentado: el número que va adentro del botón dice de antemano qué vas a
   * encontrar del otro lado, y eso es lo que evita el viaje de tocar para
   * averiguar si hay algo. El costo real es cero después de la primera vez —el
   * hook cachea en el módulo, igual que la colección (ver useWishlist).
   */
  const wishlist = useWishlist();

  // El filtro inicial puede venir por prop o por query. `?vista=` es el nombre
  // nuevo (a donde redirige la ruta vieja /guardados) y `?filter=` el que ya
  // usaba /favoritos; se aceptan los dos para no romper enlaces guardados.
  const initialFromQuery =
    typeof window !== "undefined"
      ? new URLSearchParams(window.location.search).get("vista") ||
        new URLSearchParams(window.location.search).get("filter")
      : null;
  const inicial = initialFromQuery || initialFilter;

  /**
   * Qué parte de la colección estás mirando. Arranca en "en stock" porque la
   * pregunta con la que uno abre la bodega es "¿qué tengo para tomar?", no
   * "¿qué tuve alguna vez?".
   */
  /**
   * Los filtros guardados de la última visita.
   *
   * Se lee UNA vez, al montar. Quien filtró por Malbec de Valle de Uco espera
   * encontrarlo así al volver: rehacer la misma selección en cada entrada es
   * pedirle al usuario que repita una decisión que ya tomó.
   *
   * Lo que NO se guarda: la búsqueda escrita (es del momento, no una
   * preferencia) y la vista, que la decide de dónde entraste.
   *
   * Una navegación explícita gana siempre: si venís de "Favoritos" o de un tipo
   * desde otra pantalla, manda eso y no lo guardado.
   */
  const [guardados] = useState(leerFiltrosGuardados);
  const [ayudaCerrada, setAyudaCerrada] = useState(yaVioLaAyuda);
  const cerrarAyuda = () => {
    setAyudaCerrada(true);
    try {
      localStorage.setItem(AYUDA_KEY, "1");
    } catch {
      // Sin almacenamiento: queda cerrada hasta salir de la pantalla.
    }
    // El botón desaparece con el aviso: el foco pasa a la pestaña elegida, sin mover la pantalla.
    paginaRef.current?.querySelector('.bodega-vista [aria-pressed="true"]')?.focus({ preventScroll: true });
  };

  // Al volver de una ficha: la misma pestaña, la misma búsqueda y las mismas filas dibujadas. Gana sobre la URL.
  const [recordado, recordar] = useEstadoDeEntrada();
  const paginaRef = useRef(null);

  // "favorites" (el viejo `?filter=`, de /favoritos) apuntaba a un filtro
  // aparte que ya no existe: ahora "Favoritos" ES una vista propia —la misma
  // VISTA_DESEOS que unificó el corazón de un vino tuyo con la wishlist—, así
  // que el enlace viejo aterriza ahí directo.
  const [vista, setVista] = useState(
    () => recordado?.vista || (inicial === "favorites" ? VISTA_DESEOS : normalizarVista(inicial) || "instock")
  );
  /**
   * "Favoritos" mezcla dos fuentes —tus vinos con el corazón puesto y tu
   * wishlist— así que el cuerpo de la pantalla dibuja las DOS listas, una
   * abajo de la otra: `sortedWines` ya trae la primera sola (`pasaVista` la
   * filtra, ver cellarViews.js) y acá se agrega la wishlist debajo. El resto
   * de los controles —buscar, ordenar, agrupar— siguen andando igual porque
   * la mitad que sale de la colección sigue siendo una vista más.
   */
  const enFavoritos = vista === VISTA_DESEOS;
  // Sin vista pedida (URL, prop o la recordada al volver) se puede elegir por los datos, una sola vez.
  const vistaLibre = useRef(!recordado?.vista && !initialFromQuery && initialFilter === "instock");
  const [searchTerm, setSearchTerm] = useState(() => recordado?.searchTerm || "");
  const [sortBy, setSortBy] = useState(() => guardados.sortBy || "recent");
  const [soloListos, setSoloListos] = useState(Boolean(guardados.soloListos));
  // «Cierran este año»: se pide desde el aviso de arriba de la lista, no persiste entre visitas.
  const [cierraAnio, setCierraAnio] = useState(false);
  // null = no filtra por probado; true = sólo probados; false = sólo pendientes.
  const [probado, setProbado] = useState(
    guardados.probado === true || guardados.probado === false ? guardados.probado : null
  );
  const [tipoFilter, setTipoFilter] = useState(
    TIPOS.includes(inicial) ? inicial : guardados.tipoFilter || "all"
  );
  const [varietalFilter, setVarietalFilter] = useState(guardados.varietalFilter || "all");
  const [regionFilter, setRegionFilter] = useState(guardados.regionFilter || "all");
  const [vintageFilter, setVintageFilter] = useState(guardados.vintageFilter || "all");
  const [wineryFilter, setWineryFilter] = useState(guardados.wineryFilter || "all");
  const [puntajeMin, setPuntajeMin] = useState(["3", "4", "5"].includes(guardados.puntajeMin) ? guardados.puntajeMin : "all");
  /**
   * Selección múltiple.
   *
   * Existe porque una bodega crece y "Probados" es la parte que más crece: con
   * ochenta vinos, arreglar una tanda mal cargada de a uno son ochenta idas y
   * vueltas a la ficha. Se entra a mano —no con una pulsación larga, que no se
   * descubre sola— y mientras dura, tocar una fila la elige en vez de abrirla:
   * un modo con dos comportamientos distintos para el mismo gesto es confuso
   * sólo si no se ve en qué modo estás, y acá se ve.
   */
  const [seleccion, setSeleccion] = useState(() => new Set());
  const [modoSeleccion, setModoSeleccion] = useState(false);
  const [enLote, setEnLote] = useState(false);
  const [confirmarLote, setConfirmarLote] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(null);
  // El vino al que se le están sumando botellas (hoja "¿Cuántas botellas sumás?").
  const [sumando, setSumando] = useState(null);
  const [pendingActionId, setPendingActionId] = useState(null);
  const [expandedId, setExpandedId] = useState(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  /**
   * Lista o grilla. Se recuerda entre visitas.
   *
   * Es una preferencia y no una acción: quien elige grilla la elige una vez y
   * espera encontrarla así la próxima. Volver a lista en cada recarga obliga a
   * repetir la misma decisión para siempre, y hace parecer que el control no
   * funcionó.
   */
  const [viewMode, setViewMode] = useState(() => {
    try {
      return localStorage.getItem("rincones_bodega_vista") === "grid" ? "grid" : "list";
    } catch {
      // Modo privado o almacenamiento bloqueado: se sigue con el valor por defecto.
      return "list";
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem("rincones_bodega_vista", viewMode);
    } catch {
      // Si no se puede guardar, la app funciona igual: sólo no se recuerda.
    }
  }, [viewMode]);

  // Se guardan en cada cambio: no hay un "aplicar" que sirva de momento único.
  useEffect(() => {
    try {
      localStorage.setItem(
        FILTROS_KEY,
        JSON.stringify({
          sortBy,
          soloListos,
          probado,
          tipoFilter,
          varietalFilter,
          regionFilter,
          vintageFilter,
          wineryFilter,
          puntajeMin,
        })
      );
    } catch {
      // Igual que arriba: si no se puede guardar, sólo no se recuerda.
    }
  }, [
    sortBy,
    soloListos,
    probado,
    tipoFilter,
    varietalFilter,
    regionFilter,
    vintageFilter,
    wineryFilter,
    puntajeMin,
  ]);
  /**
   * La agrupación ya no es un control: agrupa sola por tipo cuando la lista deja
   * de recorrerse de un vistazo.
   *
   * Era un desplegable con seis opciones (tipo, bodega, región, varietal, letra,
   * ninguna) en una pantalla que ya tenía demasiadas. Agrupar es una decisión que
   * casi nadie toma a mano: se abre la bodega para buscar un vino, no para
   * reorganizarla. Y para lo primero están la búsqueda y los filtros, que son más
   * rápidos. El automático hace lo correcto sin preguntar nada.
   */
  const groupBy = "auto";
  const [collapsed, setCollapsed] = useState(() => new Set());
  const undoTimerRef = useRef(null);
  const pendingDeleteToastRef = useRef("");

  /**
   * ── EL PRIMER RENDER YA DECIDIÓ LA VISTA; ESTE EFECTO NO PUEDE PISARLA ────
   *
   * Este efecto existe para un caso puntual: que la prop `initialFilter` cambie
   * con la pantalla ya montada. Pero también corría al montar, y ahí hacía
   * daño, porque la prop tiene un valor por defecto ("instock") que gana contra
   * lo que hubiera decidido el estado inicial.
   *
   * Se vio al mudar Guardados adentro de Mi Bodega: /guardados redirige a
   * /bodega?vista=quiero-probar, el estado inicial leía bien el parámetro… y un
   * frame después este efecto lo devolvía a "En stock". El enlace viejo
   * aterrizaba en la pantalla correcta y en la vista equivocada, que es peor
   * que no redirigir. Con `?filter=favorites` pasaba lo mismo desde antes.
   *
   * La corrección: el efecto sólo actúa si la prop CAMBIÓ de valor. Al montar
   * manda `useState`, que ya mira la prop Y la query; después manda la prop,
   * que es lo único que puede cambiar sin remontar.
   *
   * Se guarda el valor anterior y no un "ya monté", que fue el primer intento y
   * no alcanza: en desarrollo, StrictMode monta, desmonta y vuelve a montar
   * cada efecto a propósito, así que la segunda corrida encontraba la bandera
   * ya encendida y pisaba la vista igual. El síntoma era desconcertante —andaba
   * en producción y no en desarrollo—; comparar valores no depende de cuántas
   * veces corra.
   */
  const filtroPrevio = useRef(initialFilter);
  useEffect(() => {
    if (filtroPrevio.current === initialFilter) return;
    filtroPrevio.current = initialFilter;
    if (initialFilter === "favorites") {
      // Mismo destino que el estado inicial de más arriba: "favorites" apunta
      // a la vista unificada de Favoritos, no a "Todos" (que ya no existe).
      setVista(VISTA_DESEOS);
      return;
    }
    const v = normalizarVista(initialFilter);
    if (v) setVista(v);
  }, [initialFilter]);

  // Sin botellas pero con vinos ya tomados, «En stock» abre vacía: se entra por «Ya tomados».
  useEffect(() => {
    if (!vistaLibre.current || loading || error || wines.length === 0) return;
    vistaLibre.current = false;
    if (!wines.some((w) => Number(w.quantity) > 0) && wines.some((w) => w.tasted === true)) setVista("probados");
  }, [loading, error, wines]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  /**
   * Cambiar de vista cierra la selección.
   *
   * Un vino elegido en "Probados" que sigue elegido —invisible— cuando ya estás
   * mirando "En stock" es una bomba de tiempo: el contador dice 5, ves 2 tildados
   * y "Eliminar" se lleva tres que no estabas mirando.
   */
  useEffect(() => {
    setModoSeleccion(false);
    setSeleccion(new Set());
    // Una fila desplegada en la vitrina no tiene ni sentido ni forma de
    // cerrarse si la vista cambia y esa misma fila pasa a dibujarse como
    // archivo (una sola línea, sin el chevron que abre y cierra el panel).
    setExpandedId(null);
  }, [vista]);

  // El error de carga se muestra en la pantalla (con reintento), no en un toast
  // que se va solo: si no, un fallo de red se confunde con "tu bodega está vacía".

  // Las tres listas de opciones salen de una sola pasada. Ver `opcionesDe`.
  const opciones = useMemo(() => opcionesDe(wines), [wines]);
  const varietalOptions = opciones.varietales;
  const regionOptions = opciones.regiones;
  const vintageOptions = opciones.cosechas;
  const wineryOptions = opciones.bodegas;

  /**
   * Un filtro guardado que ya no existe se descarta solo.
   *
   * Si la última vez filtraste por "Tannat" y desde entonces te tomaste el único
   * que tenías, al volver la bodega aparecería vacía por un filtro imposible —y
   * el combo ni lo mostraría, porque esa uva ya no está entre las opciones—. Se
   * espera a que haya vinos cargados: con la lista vacía, todo filtro parecería
   * inválido y se limpiarían todos al entrar.
   */
  useEffect(() => {
    if (wines.length === 0) return;
    if (varietalFilter !== "all" && !varietalOptions.includes(varietalFilter)) setVarietalFilter("all");
    if (regionFilter !== "all" && !regionOptions.includes(regionFilter)) setRegionFilter("all");
    if (vintageFilter !== "all" && !vintageOptions.includes(vintageFilter)) setVintageFilter("all");
    if (wineryFilter !== "all" && !wineryOptions.includes(wineryFilter)) setWineryFilter("all");
  }, [
    wines.length,
    varietalOptions,
    regionOptions,
    vintageOptions,
    wineryOptions,
    varietalFilter,
    regionFilter,
    vintageFilter,
    wineryFilter,
  ]);

  /**
   * Los términos de búsqueda, normalizados UNA vez por tecla y no una vez por
   * vino. Estaban adentro del filtro, así que con 300 vinos se normalizaba y
   * partía el mismo string 300 veces en cada pulsación.
   */
  const terms = useMemo(() => terminosDe(searchTerm), [searchTerm]);

  /** Búsqueda y facetas (tipo, varietal, región, cosecha). Ver bodegaFiltros.js. */
  const pasaBusqueda = useCallback(
    (wine) =>
      pasaBusquedaDe(wine, terms, {
        tipo: tipoFilter,
        varietal: varietalFilter,
        region: regionFilter,
        vintage: vintageFilter,
        winery: wineryFilter,
        puntajeMin,
      }),
    [terms, tipoFilter, varietalFilter, regionFilter, vintageFilter, wineryFilter, puntajeMin]
  );

  /**
   * La vista y los filtros que se le acumulan encima.
   *
   * Un vino SIN STOCK no aparece en la vista principal, y punto. Antes se quedaba
   * en pantalla un rato después de vaciarlo —para que el "+" no se fuera en el
   * mismo gesto— y el efecto era el contrario del buscado: la lista de "lo que
   * tengo" mostraba cosas que ya no tengo, que es exactamente lo que uno no
   * quiere ver ahí. La red de seguridad para el toque equivocado es el "Deshacer"
   * del aviso, que dura ocho segundos y devuelve la botella a su lote.
   */
  const enLaVista = useCallback((wine) => pasaVista(vista, wine), [vista]);

  const pasaFiltros = useCallback(
    (wine) => pasaFiltrosDe(wine, { probado, soloListos }) && (!cierraAnio || cierraEsteAnio(wine)),
    [probado, soloListos, cierraAnio]
  );

  /**
   * ── BUSCAR MIRA TODA TU BODEGA, NO LA PESTAÑA QUE TENÉS ABIERTA ──────────
   *
   * Reportado desde la app: cargás un Piatelli, escribís "piatelli" y la
   * búsqueda no lo trae. El vino estaba y el texto coincidía; lo que pasaba es
   * que la pestaña abierta era "En stock" y ese vino no tenía botellas. La
   * búsqueda quedaba encerrada adentro de la vista, así que buscar un vino
   * exigía adivinar antes en qué pestaña estaba — que es exactamente lo que uno
   * viene a averiguar.
   *
   * La regla nueva: si estás buscando y en esta vista no hay nada, pero en tu
   * bodega sí, se muestran ésos y se dice que se amplió (ver el aviso arriba de
   * la lista). Nunca en silencio: cambiar lo que muestra una pantalla sin
   * avisar es la otra forma de que la lista mienta.
   *
   * Los filtros no se amplían: un filtro puesto es una decisión explícita y
   * visible —tiene su ficha con la × al lado— y pasarlo por alto sería
   * desobedecer. La vista, en cambio, casi siempre es la que quedó de antes.
   */
  const resultados = useMemo(
    () =>
      resultadosDe(wines, {
        terms,
        enLaVista,
        pasa: (w) => pasaFiltros(w) && pasaBusqueda(w),
      }),
    [wines, enLaVista, pasaFiltros, pasaBusqueda, terms]
  );

  const filteredWines = resultados.lista;

  /**
   * Agrupación: el eje con el que se corta la lista.
   *
   * Antes salía del orden elegido, que mezclaba dos decisiones distintas: no se
   * podía ver "por bodega, ordenado por puntaje". Ahora es un control propio.
   *
   * Con pocos vinos agrupar sólo agrega ruido, así que el modo automático no
   * agrupa hasta que la lista deja de recorrerse de un vistazo.
   */
  const AUTO_GROUP_FROM = 25;

  const effectiveGroupBy = useMemo(() => {
    if (groupBy !== "auto") return groupBy;
    // Con el orden por defecto (lo más reciente primero) no se agrupa: cortar la lista por tipo
    // mezclaba el orden por fecha. Sólo se agrupa si la persona eligió otro orden y la lista es larga.
    return sortBy !== "recent" && filteredWines.length >= AUTO_GROUP_FROM ? "type" : "none";
  }, [groupBy, sortBy, filteredWines.length]);

  const groupOf = useCallback(
    (wine) => {
      switch (effectiveGroupBy) {
        case "type":
          return WINE_TYPE_LABELS[wine.type] || WINE_TYPE_LABELS.unknown;
        case "winery":
          return wine.winery || "Sin bodega";
        case "region":
          return wine.region || "Sin región";
        case "varietal":
          return wine.varietal || "Sin varietal";
        case "letter":
          return (wineDisplayName(wine)?.[0] || "#").toUpperCase();
        default:
          return null;
      }
    },
    [effectiveGroupBy]
  );

  /**
   * El orden vive en bodegaFiltros.js: el stock manda sobre el orden elegido, y
   * el grupo sobre los dos. Las dos reglas y su porque estan alla, con tests.
   */
  const sortedWines = useMemo(
    () =>
      ordenarVinos(filteredWines, {
        sortBy,
        groupOf: effectiveGroupBy === "none" ? null : groupOf,
      }),
    [filteredWines, sortBy, effectiveGroupBy, groupOf]
  );

  // Buscar o filtrar saca de la selección lo que deja de verse: «Eliminar N» no puede llevarse vinos ocultos.
  useEffect(() => {
    setSeleccion((previa) => {
      if (previa.size === 0) return previa;
      const aLaVista = new Set(sortedWines.map((w) => w._id));
      const queda = [...previa].filter((id) => aLaVista.has(id));
      return queda.length === previa.size ? previa : new Set(queda);
    });
  }, [sortedWines]);

  // Cuántos vinos tiene cada grupo, para poder mostrarlo en el encabezado
  // incluso cuando la sección está plegada. Se cuenta sobre el total del filtro,
  // no sobre lo que está dibujado: el encabezado tiene que decir cuántos hay en
  // la sección, no cuántos entraron en la primera tanda.
  const groupCounts = useMemo(() => {
    const acc = {};
    for (const w of sortedWines) {
      const g = groupOf(w);
      if (g) acc[g] = (acc[g] || 0) + 1;
    }
    return acc;
  }, [sortedWines, groupOf]);

  /**
   * Cuántas filas se dibujan de una.
   *
   * Con 300 vinos la lista montaba 300 filas —cada una con su foto, sus chips y
   * sus botones—, y eso se siente: el scroll se traba y entrar a la pantalla
   * tarda. Nadie recorre 300 filas a mano; para llegar a un vino puntual están la
   * búsqueda y los filtros, que son más rápidos que cualquier scroll.
   *
   * No es scroll infinito: es un corte explícito con un botón que dice cuántos
   * faltan. La diferencia importa —con scroll infinito nunca sabés cuánto queda,
   * y el pie de la lista se vuelve inalcanzable.
   */
  const TANDA = 30;
  const [visibles, setVisibles] = useState(() => recordado?.visibles || TANDA);

  // Cualquier cambio de recorte vuelve a empezar por arriba: si no, al filtrar
  // sobre una lista ya expandida se arrastraría un "ver más" que no corresponde.
  // Se comparan los valores (y no «ya monté») para no pisar al montar lo recordado, tampoco con StrictMode.
  const recorte = JSON.stringify([
    vista,
    searchTerm,
    soloListos,
    probado,
    tipoFilter,
    varietalFilter,
    regionFilter,
    vintageFilter,
    wineryFilter,
    puntajeMin,
    sortBy,
    effectiveGroupBy,
  ]);
  const recortePrevio = useRef(recorte);
  useEffect(() => {
    if (recortePrevio.current === recorte) return;
    recortePrevio.current = recorte;
    setVisibles(TANDA);
  }, [recorte]);

  useEffect(() => {
    recordar({ vista, searchTerm, visibles });
  }, [recordar, vista, searchTerm, visibles]);

  const visibleWines = useMemo(() => sortedWines.slice(0, visibles), [sortedWines, visibles]);
  const restantes = sortedWines.length - visibleWines.length;

  const toggleGroup = (name) =>
    setCollapsed((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });

  // Cambiar de eje de agrupación con secciones cerradas dejaría plegado algo
  // que el usuario nunca cerró.
  useEffect(() => setCollapsed(new Set()), [effectiveGroupBy]);

  /**
   * Qué colección estás mirando ahora mismo: "18 en stock", "8 Malbec en
   * stock", "6 de Catena Zapata". Se arma con los filtros realmente aplicados.
   */
  /**
   * Cuántos vinos hay en cada vista, respetando TODO lo demás que esté aplicado.
   *
   * Va adentro de los botones de la vista, y con eso se van dos bloques enteros de
   * la pantalla: la tira de "Tu colección" y la línea de "51 vinos en stock". Los
   * tres decían números de lo mismo en tres lugares distintos.
   *
   * Que el número respete los otros filtros es lo que lo vuelve útil de verdad:
   * con "Favoritos" puesto, ver "En stock 5 · Historial 2" te dice de antemano qué
   * vas a encontrar del otro lado, en vez de obligarte a tocar para descubrirlo.
   */
  const conteoPorVista = useMemo(() => {
    const base = wines.filter((w) => pasaFiltros(w) && pasaBusqueda(w));
    return {
      instock: base.filter((w) => pasaVista("instock", w)).length,
      probados: base.filter((w) => pasaVista("probados", w)).length,
      // La mitad de "Favoritos" que sale de la colección — la otra mitad
      // (la wishlist) se suma aparte, en el número del segmentado, porque
      // vive en otra colección y no pasa por `pasaFiltros`/`pasaBusqueda`.
      favoritos: base.filter((w) => pasaVista(VISTA_DESEOS, w)).length,
      sinStock: base.filter((w) => pasaVista(VISTA_SIN_STOCK, w)).length,
      // Sin filtros ni búsqueda: decide si la pestaña «Sin stock» existe. Con el conteo filtrado aparecía y
      // desaparecía mientras se escribía en el buscador, y las pestañas se reacomodaban bajo el dedo.
      sinStockTotal: wines.filter((w) => pasaVista(VISTA_SIN_STOCK, w)).length,
    };
  }, [wines, pasaFiltros, pasaBusqueda]);

  const cantidadDeseos = useMemo(() => deseosQueCoinciden(wishlist.wishes, terms).length, [wishlist.wishes, terms]);
  // Memorizadas: si no, el segmentado se vuelve a medir en cada render de la pantalla.
  const opcionesDeVista = useMemo(
    () => [
      { id: "instock", label: "En stock", title: "Los que tenés en casa ahora", count: conteoPorVista.instock },
      { id: "probados", label: "Ya tomados", title: "Los que ya tomaste, los tengas todavía en tu bodega o no", count: conteoPorVista.probados },
      // Lo que tenés marcado con el corazón, lo tengas o no. Era "Quiero
      // probar" y sólo miraba la wishlist — un vino que ya tenías y te
      // gustaba no entraba ahí, y "quiero probar" tampoco era cierto de
      // él (ya lo probaste). Unifica los dos "favorito" que tenía la app
      // en uno (ver el comentario grande de VISTA_DESEOS en
      // cellarViews.js).
      {
        id: VISTA_DESEOS,
        label: "Favoritos",
        title: "Lo que te gusta: lo tengas o lo estés buscando",
        count: conteoPorVista.favoritos + cantidadDeseos,
      },
      // Sólo aparece cuando hay vinos sin otro lugar donde estar (ver VISTA_SIN_STOCK). Si es la vista
      // abierta se queda aunque se vacíe, para que el segmentado no cambie debajo del dedo.
      ...(conteoPorVista.sinStockTotal > 0 || vista === VISTA_SIN_STOCK
        ? [
            {
              id: VISTA_SIN_STOCK,
              label: "Sin stock",
              title: "Los que no te quedan y todavía no tomaste",
              count: conteoPorVista.sinStock,
            },
          ]
        : []),
    ],
    [conteoPorVista, cantidadDeseos, vista]
  );

  /**
   * Los filtros puestos, como fichas que se pueden sacar de a una.
   *
   * Un filtro activo que no se ve es la forma más común de que alguien crea que
   * "faltan vinos": el panel está cerrado, la lista está recortada y no hay nada
   * en pantalla que lo explique. Acá cada filtro aplicado tiene su ficha, y la
   * ficha es el botón para quitarlo.
   */
  const cierranEsteAnio = useMemo(() => wines.filter(cierraEsteAnio).length, [wines]);

  const filtrosActivos = useMemo(() => {
    const fichas = [];
    if (probado === false) fichas.push({ id: "prob", label: "Sin tomar", quitar: () => setProbado(null) });
    if (probado === true) fichas.push({ id: "prob", label: "Ya tomados", quitar: () => setProbado(null) });
    if (soloListos) fichas.push({ id: "listos", label: "Listos para abrir", quitar: () => setSoloListos(false) });
    if (cierraAnio) fichas.push({ id: "cierra", label: "Cierran este año", quitar: () => setCierraAnio(false) });
    if (tipoFilter !== "all") {
      fichas.push({
        id: "tipo",
        label: WINE_TYPE_LABELS[tipoFilter] || tipoFilter,
        quitar: () => setTipoFilter("all"),
      });
    }
    if (varietalFilter !== "all") fichas.push({ id: "uva", label: varietalFilter, quitar: () => setVarietalFilter("all") });
    if (regionFilter !== "all") fichas.push({ id: "region", label: regionFilter, quitar: () => setRegionFilter("all") });
    if (wineryFilter !== "all") fichas.push({ id: "bodega", label: wineryFilter, quitar: () => setWineryFilter("all") });
    if (puntajeMin !== "all") {
      fichas.push({
        id: "puntaje",
        label: puntajeMin === "5" ? "5 estrellas" : `${puntajeMin} o más estrellas`,
        quitar: () => setPuntajeMin("all"),
      });
    }
    // "2019" solo no se entiende entre las demás fichas (¿precio? ¿cantidad?).
    if (vintageFilter !== "all") {
      fichas.push({ id: "cosecha", label: `Cosecha ${vintageFilter}`, quitar: () => setVintageFilter("all") });
    }
    return fichas;
  }, [probado, soloListos, cierraAnio, tipoFilter, varietalFilter, regionFilter, vintageFilter, wineryFilter, puntajeMin]);

  /**
   * Qué decir cuando no hay nada que mostrar.
   *
   * Con algún filtro o búsqueda puesta, el vacío lo causaste vos y la salida es
   * sacarlos. Sin nada puesto, el vacío es un estado real de tu bodega y mandarte
   * a "limpiar los filtros" es mandarte a arreglar algo que no está roto.
   */
  const vacio = useMemo(() => {
    const hayRecorte = Boolean(searchTerm.trim()) || filtrosActivos.length > 0;
    if (hayRecorte) {
      return {
        illustration: "busqueda",
        title: "Sin resultados",
        hint: "Probá limpiando la búsqueda o cambiando los filtros.",
        actionLabel: "Limpiar filtros",
        onAction: () => {
          setSearchTerm("");
          clearAllFilters();
        },
      };
    }
    if (vista === "probados") {
      return {
        illustration: "copa",
        title: "Sin vinos tomados",
        hint: "Acá aparecen los que abras o marques como tomados.",
        actionLabel: "Ver lo que tenés",
        onAction: () => setVista("instock"),
      };
    }
    if (vista === VISTA_SIN_STOCK) {
      return {
        illustration: "cava",
        title: "No hay vinos sin stock",
        hint: "Los que no te quedan y todavía no tomaste. No se pierde ninguno.",
        actionLabel: "Ver lo que tenés",
        onAction: () => setVista("instock"),
      };
    }
    if (vista === "instock") {
      return {
        illustration: "cava",
        title: "No te queda ninguna botella",
        // Lo que tomaste no se perdió: está en Probados. Decirlo acá es lo que
        // evita pensar que la app borró algo, y ahora además se puede ir de un
        // toque en vez de tener que descubrir la pestaña.
        hint: "Los vinos que tomaste siguen en «Ya tomados».",
        actionLabel: "Escanear una etiqueta",
        onAction: () => navigate("/agregar"),
        secondaryLabel: conteoPorVista.probados > 0 ? "Ver los que ya tomaste" : "",
        onSecondary: () => setVista("probados"),
      };
    }
    // Sólo queda "Favoritos": es la única de las tres vistas que no tiene su
    // propio caso arriba (antes había un cuarto, genérico, para "Todos" — ver
    // el comentario grande sobre por qué esa vista se sacó, en
    // cellarViews.js). "Nada para mostrar en esta vista" hubiera sido
    // engañoso acá igual: esta pantalla SIGUE mostrando algo debajo (la
    // wishlist, que tiene su propio vacío si también está vacía) — lo único
    // que no hay es un vino tuyo con el corazón puesto.
    return {
      illustration: "favoritos",
      title: "Sin favoritos",
      hint: "Tocá el corazón de un vino y queda acá.",
      actionLabel: "Ver lo que tenés",
      onAction: () => setVista("instock"),
    };
  }, [searchTerm, filtrosActivos, vista, navigate, conteoPorVista.probados]);

  // ── Selección múltiple ─────────────────────────────────────────────────────

  // Las acciones de la fila van envueltas en useCallback porque WineRow está
  // memoizada: una función nueva en cada render la haría re-renderizar igual,
  // y la memoización dejaría de existir sin que nada avise.
  const alternarSeleccion = useCallback((id) => {
    setSeleccion((prev) => {
      const siguiente = new Set(prev);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }, []);

  // Mantener apretado una fila entra en el modo selección con ese vino ya elegido.
  const entrarEnSeleccion = useCallback((id) => {
    setModoSeleccion(true);
    setSeleccion(new Set([id]));
    try {
      navigator.vibrate?.(12);
    } catch {
      // Sin vibración: la selección se ve igual.
    }
  }, []);

  const salirDeSeleccion = () => {
    setModoSeleccion(false);
    setSeleccion(new Set());
  };

  /**
   * "Todos" son los que están A LA VISTA, no los que existen.
   *
   * Es la diferencia entre una herramienta y una trampa: con un filtro puesto y
   * doce vinos en pantalla, "seleccionar todo" tiene que elegir esos doce. Si
   * eligiera los trescientos de la colección, el siguiente toque —que puede ser
   * "Eliminar"— haría algo que nadie vio venir.
   */
  const todosALaVista = visibleWines.map((w) => w._id);
  const todosElegidos = todosALaVista.length > 0 && todosALaVista.every((id) => seleccion.has(id));

  const alternarTodos = () =>
    setSeleccion(todosElegidos ? new Set() : new Set(todosALaVista));

  const ACCIONES_EN_LOTE = {
    tasted: (n) => `${n === 1 ? "1 vino marcado" : `${n} vinos marcados`} como ya tomado`,
    untasted: (n) => `${n === 1 ? "1 vino" : `${n} vinos`} sin marcar como tomado`,
    favorite: (n) => `${n === 1 ? "1 vino" : `${n} vinos`} en favoritos`,
    unfavorite: (n) => `${n === 1 ? "1 vino" : `${n} vinos`} fuera de favoritos`,
    delete: (n) => `${n === 1 ? "1 vino eliminado" : `${n} vinos eliminados`}`,
  };

  const aplicarEnLote = async (accion) => {
    const ids = [...seleccion];
    if (ids.length === 0 || enLote) return;
    setEnLote(true);
    try {
      const { affected, ids: procesados, omitidos } = await bulkAction(ids, accion);
      // Se informa lo que CAMBIÓ, no lo que se mandó: si de diez seleccionados
      // seis ya estaban marcados, decir "10 marcados" es contarle al usuario un
      // trabajo que no se hizo.
      // Si no se tocó ninguno por el tope, sólo corresponde el aviso de error: un
      // "0 vinos marcados" de éxito al lado sería contradictorio.
      if (!(affected === 0 && omitidos > 0)) showSuccess(ACCIONES_EN_LOTE[accion](affected));
      if (omitidos > 0) {
        // El server procesa un máximo por vez: los que quedaron afuera siguen
        // seleccionados para repetir la acción, y se avisa.
        const hechos = new Set(procesados);
        setSeleccion(new Set(ids.filter((id) => !hechos.has(String(id)))));
        showError(
          omitidos === 1
            ? "Quedó 1 vino sin tocar: eran demasiados de una vez. Seguí con el que sigue elegido."
            : `Quedaron ${omitidos} vinos sin tocar: son demasiados de una vez. Seguí con los que siguen elegidos.`
        );
      } else {
        salirDeSeleccion();
      }
    } catch {
      showError("No se pudo aplicar el cambio");
    } finally {
      setEnLote(false);
      setConfirmarLote(false);
    }
  };

  const clearAllFilters = () => {
    setSoloListos(false);
    setCierraAnio(false);
    setProbado(null);
    setTipoFilter("all");
    setVarietalFilter("all");
    setRegionFilter("all");
    setVintageFilter("all");
    setWineryFilter("all");
    setPuntajeMin("all");
  };

  // Qué filas tienen una petición en vuelo. Es un ref y no el estado: dos toques
  // seguidos salen antes de que React repinte, y los dos verían la fila libre
  // (dos botellas abiertas con un solo gesto). Bloquea por fila: otra fila sigue andando.
  const enVueloRef = useRef(new Set());

  // El aviso con «Deshacer» vigente de cada vino. Un segundo movimiento del MISMO vino retira el aviso anterior:
  // su «Deshacer» llevaba un estado de antes (consumosAntes, fechas, stock) que ya no vale, y aplicado fuera de
  // orden pisaba lo nuevo. Cada «Deshacer» deshace lo último que pasó con ese vino, no cualquier cosa.
  const avisosPorVinoRef = useRef(new Map());
  const avisoDeVino = (vinoId, ...args) => {
    const previo = avisosPorVinoRef.current.get(vinoId);
    if (previo) removeToast(previo);
    const id = addToast(...args);
    avisosPorVinoRef.current.set(vinoId, id);
    return id;
  };
  const avisoCerrado = (vinoId, id) => {
    removeToast(id);
    if (avisosPorVinoRef.current.get(vinoId) === id) avisosPorVinoRef.current.delete(vinoId);
  };

  // Devuelve si la acción TERMINÓ bien: la hoja de stock sólo se cierra con un sí; con un no queda abierta, con el
  // número elegido y el aviso del error, para reintentar sin volver a empezar.
  const withPendingAction = useCallback(async (id, action) => {
    if (enVueloRef.current.has(id)) return false;
    enVueloRef.current.add(id);
    setPendingActionId(id);
    try {
      await action();
      return true;
    } catch (err) {
      // Un 409 dice por qué no se puede (otro dispositivo ya cambió el stock) y la fila que se ve
      // quedó vieja: se muestra el mensaje del servidor y se recarga, para que reintentar no falle igual.
      const conflicto = err?.response?.status === 409;
      showError(conflicto ? mensajeDelServidor(err, "Esto ya cambió") : "No se pudo completar la acción. Probá de nuevo.");
      if (conflicto) recargar();
      return false;
    } finally {
      enVueloRef.current.delete(id);
      setPendingActionId((actual) => (actual === id ? null : actual));
    }
  }, [showError, recargar]);

  /**
   * Abrir la ficha del vino.
   *
   * El vino viaja con la navegación: la ficha lo tiene entero en memoria y
   * puede pintar en el primer frame, en vez de tapar la pantalla con un
   * esqueleto para volver a pedir lo que esta lista ya bajó (ver
   * WineDetailPage).
   */
  const abrirFicha = useCallback(
    (wine) => navigate(`/vino/${wine._id}`, { state: { wine } }),
    [navigate]
  );

  /**
   * Lista o grilla.
   *
   * Va adentro de una transición para que las tarjetas se REACOMODEN en vez de
   * parpadear: cada fila lleva su propio `view-transition-name` (ver WineRow),
   * así que el navegador reconoce la misma fila en las dos formas y la lleva de
   * donde estaba a donde queda. Es la animación de layout que el plan reservaba
   * para una librería si CSS no alcanzaba — no hizo falta ninguna.
   */
  const cambiarModo = useCallback(() => {
    tapHaptic();
    conTransicion(() => setViewMode((m) => (m === "grid" ? "list" : "grid")));
  }, []);

  const handleToggleFavorite = useCallback(
    (wine) =>
      withPendingAction(wine._id, async () => {
        await toggleFavorite(wine._id, !wine.favorite);
        // Sacar el corazón de un vino sin botellas y sin probar lo deja en «Sin stock»: se dice dónde está.
        const sinLugar = wine.favorite && !(Number(wine.quantity) > 0) && wine.tasted !== true;
        showSuccess(
          wine.favorite
            ? sinLugar
              ? `Quitado de Favoritos · sigue en «${dondeQueda({ ...wine, favorite: false })}»`
              : "Quitado de Favoritos"
            : "Marcado como favorito"
        );
      }),
    [withPendingAction, toggleFavorite, showSuccess]
  );

  /**
   * Toggle puro: dice si ya lo tomaste alguna vez y no toca el stock. Sirve para
   * un vino que probaste en otro lado, o para corregir el dato.
   *
   * Desmarcarlo lleva deshacer porque, estando en la vista "Probados", la fila
   * desaparece en el mismo gesto: sin la salida en el aviso habría que cambiar de
   * vista y buscar el vino para arreglar un toque equivocado.
   */
  const aplicarToggleTasted = useCallback(
    (wine) =>
      withPendingAction(wine._id, async () => {
        const desmarcando = wine.tasted === true;
        await updateWineTasted(wine._id, !wine.tasted);

        if (!desmarcando) {
          showSuccess("Vino marcado como ya tomado");
          return;
        }

        // Sin botellas y sin corazón, el vino no queda en ninguna de las otras pestañas: se dice dónde está.
        const sinBotellas = !(Number(wine.quantity) > 0);
        const aviso = sinBotellas
          ? `Lo sacaste de Ya tomados · sigue en «${dondeQueda({ ...wine, tasted: false })}»`
          : "Lo sacaste de Ya tomados";
        const toastId = addToast(aviso, "success", 8000, {
          label: "Deshacer",
          onClick: async () => {
            removeToast(toastId);
            try {
              await updateWineTasted(wine._id, true);
              showSuccess("Vuelve a estar entre los ya tomados");
            } catch {
              showError("No se pudo deshacer");
            }
          },
        });
      }),
    [withPendingAction, updateWineTasted, showSuccess, showError, addToast, removeToast]
  );

  /**
   * Sacar un vino de "Ya tomados" tiene que ser un gesto deliberado cuando ya lo
   * abriste de verdad. Era un toque en un chip de la fila: con un dedo de más el
   * vino desaparecía de la pestaña, justo lo que NO debe pasar al sumarle o
   * restarle botellas. Marcarlo como tomado sigue siendo inmediato.
   */
  const [confirmarSacarTomado, setConfirmarSacarTomado] = useState(null);
  const handleToggleTasted = useCallback(
    (wine) => {
      if (requiereConfirmarSacar(wine)) {
        setConfirmarSacarTomado(wine);
        return undefined;
      }
      return aplicarToggleTasted(wine);
    },
    [aplicarToggleTasted]
  );

  /**
   * Abrir botellas (el "−" de la fila, de a una): descuenta y deja el vino como probado.
   *
   * Es la acción de la fila porque es lo que uno hace de verdad con un vino que
   * tiene en casa. "Probado" es un hecho aparte del stock y por eso conviven sin
   * pisarse: podés haberlo tomado y que igual te queden dos botellas, y podés
   * reponerlo sin dejar de haberlo tomado.
   *
   * Abrir varias de una se hace desde la ficha (`OpenBottleSheet`). Acá queda lo que pasa DESPUÉS, que son las dos salidas
   * que la acción tiene que ofrecer:
   *
   *   Deshacer      — cuesta botellas de tu cava y se dispara con un toque.
   *   Contá el momento — abrir una botella es el único instante en que hay algo
   *                   para contar, y hasta ahora el recorrido moría en un aviso.
   *                   El diario es el diferencial del producto y su puerta de
   *                   entrada estaba en otra pantalla, más abajo, sin conexión
   *                   con el momento en que uno acaba de servir la copa.
   */
  /**
   * Sumar botellas a un vino que ya está en la bodega (por ejemplo, uno que ya tomaste y volviste a
   * comprar). Conserva todo su historial; sólo cambia el stock. Con "Deshacer".
   */
  const handleAddStock = (wine, cantidad = 1) => {
    const n = Math.max(1, Math.min(999, Number(cantidad) || 1));
    return withPendingAction(wine._id, async () => {
      const actualizado = await adjustStock(wine._id, n);
      // La analítica de uso espera a que cierre la ventana de «Deshacer»: un toque deshecho no deja rastro.
      const cancelarMetrica = diferirMetrica(() =>
        trackEvent("stock_added", { cantidad: n, eraSinStock: Number(wine.quantity) <= 0 })
      );
      // El stock que dejó esta reposición: el «Deshacer» sólo saca si sigue así (un reintento no saca dos veces).
      const dejado = Number(actualizado?.quantity);
      // Si ya lo habías tomado, el aviso aclara que SIGUE entre los tomados: sumar
      // stock es otra cosa que tomar, y no se tocan entre sí.
      const toastId = avisoDeVino(
        wine._id,
        mensajeSumar(wine, n, wineDisplayName(wine)),
        "success",
        VENTANA_DESHACER_MS,
        {
          label: "Deshacer",
          onClick: async () => {
            avisoCerrado(wine._id, toastId);
            cancelarMetrica();
            try {
              // Deshacer una reposición saca del lote que se acaba de agregar. Un «−» común es FIFO: vaciaba
              // el lote más viejo e inventaba una botella tomada.
              await adjustStock(wine._id, -n, Number.isFinite(dejado) ? { undoRestock: true, desdeStock: dejado } : { undoRestock: true });
              showSuccess("Listo, volvió a como estaba");
            } catch (err) {
              showError(mensajeDelServidor(err, "No se pudo deshacer"));
              recargar();
            }
          },
        }
      );
    });
  };

  /**
   * CORREGIR el número: el inventario no coincide con lo que tenés. No cuenta como tomada (no toca «Ya tomados»,
   * ni «Tomado N veces», ni «este mes») y no es una compra: sólo deja el stock en el número real.
   * Con «Deshacer», que devuelve cada botella al lote del que salió (o saca la que se sumó).
   */
  const handleCorregir = (wine, total) => {
    const delta = deltaDeCorreccion(wine.quantity, total);
    if (delta === 0) return Promise.resolve(true);
    // Se manda el TOTAL elegido, no un delta contra el stock local: con otro dispositivo de por medio el delta
    // dejaba un número distinto. El aviso y el «Deshacer» usan lo que el servidor dice que movió.
    const objetivo = Math.max(0, Number(wine.quantity) + delta);
    return withPendingAction(wine._id, async () => {
      const { stock } = await corregirStock(wine._id, objetivo);
      // Un servidor que no informa (versión vieja): se cae a la cuenta local, como antes.
      const aplicado = Number.isFinite(stock?.aplicado) ? stock.aplicado : delta;
      const despues = Number.isFinite(stock?.despues) ? stock.despues : objetivo;
      if (aplicado === 0) {
        showSuccess(`Ya tenías ${despues === 1 ? "1 botella" : `${despues} botellas`}: no hizo falta cambiar nada`);
        return;
      }
      const cancelarMetrica = diferirMetrica(() => trackEvent("stock_corrected", { delta: aplicado }));
      const toastId = avisoDeVino(
        wine._id,
        mensajeCorregir({ wine, despues, nombre: wineDisplayName(wine) }),
        "success",
        VENTANA_DESHACER_MS,
        {
          label: "Deshacer",
          onClick: async () => {
            avisoCerrado(wine._id, toastId);
            cancelarMetrica();
            try {
              // El stock que dejó la corrección y de QUÉ lotes salieron las botellas: se devuelven a esos lotes.
              await deshacerCorreccion(wine._id, aplicado, { desdeStock: despues, lotes: stock?.lotes });
              showSuccess("Listo, volvió a como estaba");
            } catch (err) {
              showError(mensajeDelServidor(err, "No se pudo deshacer"));
              recargar();
            }
          },
        }
      );
    });
  };

  // Para el stock de cada fila: funciones ESTABLES (WineRow está memoizada; una función nueva en
  // cada render la haría re-renderizar entera) que siempre llaman a la versión actual.
  const accionesRef = useRef({});
  useEffect(() => {
    accionesRef.current = { abrir: (w) => pedirTomarUna(w) };
  });
  const abrirUna = useCallback((w) => accionesRef.current.abrir?.(w), []);

  /**
   * «Tomé una botella» desde la fila. Con la ÚLTIMA botella se pide un toque más: el vino se va de «En stock» y
   * es el error más caro de esta fila. Con más de una basta el toque y el «Deshacer» del aviso.
   */
  const [confirmarUltima, setConfirmarUltima] = useState(null);
  const pedirTomarUna = (wine) => {
    if (Number(wine.quantity) <= 0) return;
    if (Number(wine.quantity) === 1) {
      // Se guarda el vino que se mostró; al confirmar se resuelve el ACTUAL (otro dispositivo, o un Deshacer en
      // el medio, pudo cambiarle el stock mientras el modal estaba abierto).
      setConfirmarUltima(wine);
      return;
    }
    handleOpenBottle(wine, 1);
  };

  const handleOpenBottle = (wine, cantidad = 1) => {
    if (Number(wine.quantity) <= 0) return;
    const eraProbado = wine.tasted === true;
    const consumosAntes = Number(wine.consumptionCount) || 0;
    // Qué fecha de última toma había: «Deshacer» la devuelve, y con ella lo que cuentan «este mes» y «este año».
    const ultimaAntes = wine.lastConsumedAt ?? null;
    const n = Math.max(1, Math.min(Number(wine.quantity), cantidad));

    return withPendingAction(wine._id, async () => {
      const actualizado = await openBottle(wine._id, n);
      const veces = Number(actualizado?.consumptionCount) || 0;
      // Cuántas quedan lo dice el servidor (otro dispositivo pudo cambiar el stock); la cuenta local es el respaldo.
      const quedan = Number.isFinite(actualizado?.quantity) ? actualizado.quantity : Math.max(0, Number(wine.quantity) - n);
      // La fecha que dejó ESTA toma: «Deshacer» no pisa la de una toma posterior.
      const ultimaDespues = actualizado?.lastConsumedAt;
      // Abrir una botella es el uso real de la bodega: es lo que distingue una
      // colección que se vive de una lista que se cargó una vez y quedó ahí.
      const cancelarMetrica = diferirMetrica(() => trackEvent("bottle_opened", { emptied: quedan === 0, cantidad: n }));

      // Cada apertura suma una vez a «Tomado N veces»: el aviso lo dice para que
      // se vea que este vino cuenta como tomado de nuevo.
      const mensaje = mensajeAbrir({ cantidad: n, quedan, veces, nombre: wineDisplayName(wine) });

      // «Deshacer» es la acción principal: cuesta botellas de tu cava y entra en tus métricas, y es lo que
      // hace falta ante un toque equivocado. Contar el momento queda debajo.
      const toastId = avisoDeVino(wine._id, mensaje, "success", VENTANA_DESHACER_MS, {
        label: "Deshacer",
        onClick: async () => {
          avisoCerrado(wine._id, toastId);
          cancelarMetrica();
          try {
            await undoOpenBottle(wine._id, eraProbado, n, consumosAntes, ultimaAntes, ultimaDespues, {
              desdeStock: Number.isFinite(actualizado?.quantity) ? actualizado.quantity : undefined,
              desdeConsumos: Number.isFinite(actualizado?.consumptionCount) ? actualizado.consumptionCount : undefined,
            });
            showSuccess(n === 1 ? "Botella devuelta a tu bodega" : `${n} botellas devueltas`);
          } catch (err) {
            // Un 409 es «ya no se puede deshacer» (otro dispositivo cambió el stock): se dice
            // y se recarga, para que la fila no siga mostrando lo que ya no es.
            showError(mensajeDelServidor(err, "No se pudo deshacer"));
            recargar();
          }
        },
        secondary: {
          label: "Contá el momento",
          onClick: () => {
            removeToast(toastId);
            // A la ficha, con el formulario de momentos ya abierto: el momento
            // pertenece al vino y ahí es donde vive su historia.
            navigate(`/vino/${wine._id}`, { state: { abrirMomento: true, wine } });
          },
        },
      });
    });
  };

  const restaurandoRef = useRef(false);
  const restoreDeletedWine = async (wineToRestore, toastId) => {
    if (!wineToRestore) return;
    // Un segundo toque mientras se restaura sumaría las botellas otra vez.
    if (restaurandoRef.current) return;
    restaurandoRef.current = true;

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }

    if (toastId) removeToast(toastId);

    try {
      await addWine(payloadParaRestaurar(wineToRestore));
      showSuccess(`"${wineDisplayName(wineToRestore)}" restaurado`);
    } catch {
      showError("No se pudo restaurar el vino");
    } finally {
      restaurandoRef.current = false;
    }
  };

  const handleDeleteWine = async (id) => {
    const wineToDelete = wines.find((wine) => wine._id === id);
    setShowDeleteConfirm(null);
    if (!wineToDelete) return;

    try {
      await deleteWine(id);
    } catch {
      showError("No se pudo eliminar el vino");
      return;
    }

    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    if (pendingDeleteToastRef.current) {
      removeToast(pendingDeleteToastRef.current);
      pendingDeleteToastRef.current = "";
    }

    const toastId = addToast(`"${wineDisplayName(wineToDelete)}" eliminado`, "success", 8000, {
      label: "Deshacer",
      onClick: () => restoreDeletedWine(wineToDelete, toastId),
    });

    pendingDeleteToastRef.current = toastId;
    undoTimerRef.current = setTimeout(() => {
      undoTimerRef.current = null;
      pendingDeleteToastRef.current = "";
    }, 8000);
  };

  return (
    <div className="body-page" ref={paginaRef}>
      {/* La barra y el segmentado aparecen si hay ALGO que mirar, en cualquiera
          de las cuatro vistas. Antes la condición miraba sólo la colección, y
          desde que "Favoritos" también vive de la wishlist eso dejaba
          encerrado a quien todavía no cargó vinos pero sí guardó alguno: sin
          segmentado no había forma de llegar a su lista ni de volver. */}
      {(loading || wines.length > 0 || wishlist.wishes.length > 0) && (
        <>
      {/* ── Buscador y filtros, en UNA fila ──────────────────────────────────
          Antes de llegar al primer vino había cuatrocientos cincuenta píxeles de
          controles en una pantalla de ochocientos: la tira de la colección, el
          buscador, la vista, la fila de filtros y la línea de conteo. Más de media
          pantalla de herramientas para mirar una lista de vinos.

          La protagonista es la colección. Todo lo que no es un vino se apretó en
          dos filas: ésta y la de la vista, que además lleva los números adentro. */}
      {/* En escritorio la vista (En stock / Ya tomados / Favoritos) y el buscador comparten renglón; en el celular
          el contenedor no existe (display: contents) y todo se apila como siempre. */}
      <div className="bodega-cabecera">
      <div className="bodega-bar">
        <div className="search-container">
          <span className="search-icon" aria-hidden="true"><Icon name="search" size={18} /></span>
          <input
            type="text"
            placeholder="Buscá un vino…"
            value={searchTerm}
            onChange={(event) => setSearchTerm(event.target.value)}
            className="search-input"
            aria-label="Buscar por nombre, bodega, varietal o notas"
          />

          {searchTerm && (
            <button
              className="search-clear"
              onClick={() => setSearchTerm("")}
              type="button"
              aria-label="Limpiar búsqueda"
            >
              <Icon name="x" size={16} />
            </button>
          )}
        </div>

        {/* ── LISTA / GRILLA, A LA VISTA ─────────────────────────────────────
            Vivía al fondo del panel de filtros, y no es un filtro: no recorta
            nada. Es cómo querés mirar tu colección —las etiquetas o los
            nombres— y se cambia mucho más seguido que cualquier faceta. Ahí
            adentro costaba cuatro toques y el estado actual no se veía sin
            abrir el panel.

            Un solo botón que alterna, no dos: son dos modos y el ícono muestra
            a cuál vas a ir, igual que el botón de silencio de cualquier
            reproductor. Dos chips ocuparían el ancho que necesita el buscador. */}
        {/* Grilla/lista y filtros siguen andando en "Favoritos": la mitad de
            esa vista sale de tu colección real (los que tenés con el corazón
            puesto) y esos vinos SÍ tienen stock, guarda y cosecha propia — la
            wishlist, que no, simplemente no los usa y sigue mostrándose
            debajo, sin romper nada. */}
        <button
          type="button"
          className="bodega-modo"
          onClick={cambiarModo}
          aria-label={viewMode === "grid" ? "Ver como lista" : "Ver como grilla"}
          title={viewMode === "grid" ? "Ver como lista" : "Ver como grilla"}
        >
          <Icon name={viewMode === "grid" ? "list" : "grid"} size={17} />
        </button>

        {/* Un embudo, no un engranaje: el engranaje significa "configuración" en
            todas las apps del mundo, así que como botón de filtros no se lee —hay
            que probarlo para saber qué hace—. */}
        <button
          type="button"
          className={`bodega-filtros ${advancedOpen ? "is-open" : ""} ${
            filtrosActivos.length > 0 ? "has-active" : ""
          }`}
          onClick={() => setAdvancedOpen(true)}
          aria-haspopup="dialog"
          aria-label={
            filtrosActivos.length > 0
              ? `Filtros y orden (${filtrosActivos.length} aplicados)`
              : "Filtros y orden"
          }
          title="Filtros y orden"
        >
          <Icon name="filter" size={17} />
          {filtrosActivos.length > 0 && (
            <span className="bodega-filtros__n">{filtrosActivos.length}</span>
          )}
        </button>
      </div>

      {/* La vista, con su número adentro. Los tres números que antes vivían en
          tres bloques distintos (la tira de la colección, la línea de conteo y
          estos botones) son uno solo, y acá dice de antemano qué vas a encontrar
          del otro lado sin tener que tocar para averiguarlo.

          "Todos" se sacó de acá: mirando qué vino entraba EXCLUSIVAMENTE en esa
          vista (ni en stock, ni probado, ni favorito, ni en la wishlist), la
          respuesta era casi nada — y ese caso raro sigue siendo encontrable con
          el buscador, que ya amplía a toda la bodega solo (ver el comentario
          grande en cellarViews.js). Quedan tres pestañas, cada una contestando
          una pregunta concreta, en vez de una cuarta que no contestaba ninguna
          que las otras tres no contestaran ya. */}
      <Segmented
        className="bodega-vista"
        ariaLabel="Qué parte de tu bodega ver"
        value={vista}
        // Si ya eligió pestaña mientras cargaba, no se la cambiamos por «Ya tomados».
        onChange={(v) => {
          vistaLibre.current = false;
          setVista(v);
        }}
        options={opcionesDeVista}
      />
      </div>

      {/* Las fichas de lo que está filtrando. Cada una es el botón para sacarla. */}
      {filtrosActivos.length > 0 && (
        <div className="bodega-fichas" role="group" aria-label="Filtros aplicados">
          {/* La ficha entera saca el filtro, y no sólo la ✕: acá la pastilla
              tiene UNA acción —quitar esto— y partirla en dos controles daría
              un blanco de 18px para lo único que se puede hacer. Por eso usa
              `onClick` y no `onRemove` (ver Chip.jsx, que separa los dos casos),
              con la ✕ adentro como señal de qué va a pasar y el aria-label
              diciéndolo con todas las letras. */}
          {filtrosActivos.map((f) => (
            <Chip
              key={f.id}
              active
              className="bodega-ficha"
              onClick={f.quitar}
              aria-label={`Quitar el filtro ${f.label}`}
            >
              {f.label}
              <Icon name="x" size={12} />
            </Chip>
          ))}
          {filtrosActivos.length > 1 && (
            <Chip className="bodega-ficha--clear" onClick={clearAllFilters}>
              Limpiar todo
            </Chip>
          )}
        </div>
      )}

      {/* La entrada a la selección múltiple.
          Es un botón de texto y no un ícono: "seleccionar varios" no tiene un
          dibujo que se entienda sin probarlo, y esconderlo detrás de una pulsación
          larga —el patrón del sistema— lo vuelve invisible para quien no sabe que
          existe. Aparece recién con tres vinos: con dos, tocarlos de a uno es más
          rápido que entrar y salir de un modo. */}
      {/* La línea de resumen ("3 botellas · 2 uvas") comparte renglón con el botón: antes era
          una tarjeta de números grandes que se llevaba media pantalla. Va DESPUÉS de las
          fichas de filtro a propósito: describe el resultado del segmentado y de los filtros,
          así que se lee como consecuencia de lo de arriba y no como un encabezado suelto. */}
      {!loading && !error && (
        <div className="bodega-seleccion-entrada">
          {modoSeleccion ? (
            // Mientras elegís, la misma línea que resumía la bodega cuenta lo elegido: nada se agrega a
            // la pantalla, sólo cambia lo que dice esta fila (como en Fotos de iOS o Gmail).
            <>
              <strong className="bodega-seleccion__n" aria-live="polite">
                {seleccion.size === 0
                  ? "Elegí vinos"
                  : `${seleccion.size} ${seleccion.size === 1 ? "elegido" : "elegidos"}`}
              </strong>
              <span className="bodega-seleccion__acciones">
                <button type="button" className="bodega-seleccion__texto" onClick={alternarTodos} aria-pressed={todosElegidos}>
                  {todosElegidos ? "Ninguno" : "Todos"}
                </button>
                <button type="button" className="bodega-seleccion__texto bodega-seleccion__texto--fuerte" onClick={salirDeSeleccion}>
                  Listo
                </button>
              </span>
            </>
          ) : (
            <BodegaResumen wines={filteredWines} vista={vista} />
          )}
          {!modoSeleccion && sortedWines.length >= 3 && (
            <button type="button" className="bodega-seleccionar" onClick={() => setModoSeleccion(true)}>
              Seleccionar
            </button>
          )}
        </div>
      )}

      {/* «Esta noche»: lleva al Sommelier con la pregunta ya hecha (él ve tu bodega y elige). Sólo en «En stock» y con botellas:
          sin nada en la cava no hay qué sugerir. No depende de los filtros. */}
      {!loading && !error && !modoSeleccion && vista === "instock" && wines.some((w) => w.quantity > 0) && (
        <button type="button" className="esta-noche-entrada" onClick={() => navigate("/sommelier", { state: { pregunta: "¿Qué abro esta noche?" } })}>
          <Icon name="wine-glass" filled size={18} />
          ¿Qué abro esta noche?
          <Icon name="chevron-right" size={16} className="esta-noche-entrada__sub" />
        </button>
      )}

      {/* «Se vencen este año»: lo que está en el último año de su ventana. Un renglón que filtra la lista; si no hay
          ninguno, no se dibuja. */}
      {!loading && !error && !modoSeleccion && vista === "instock" && !cierraAnio && cierranEsteAnio > 0 && (
        <button type="button" className="cierran-aviso" onClick={() => setCierraAnio(true)}>
          {cierranEsteAnio === 1 ? "1 vino cierra" : `${cierranEsteAnio} vinos cierran`} su mejor momento este año
          <span className="cierran-aviso__ver">Verlos</span>
        </button>
      )}

        </>
      )}

      {/* ── EL CUERPO: LA COLECCIÓN, Y —EN FAVORITOS— TAMBIÉN LA WISHLIST ────
          Las cuatro vistas dibujan ahora la misma fila con el mismo recorte:
          `pasaVista` ya decide qué entra en cada una (ver cellarViews.js), así
          que este bloque no necesita saber que "Favoritos" es distinta. Lo
          único propio de esa vista es lo que se agrega DESPUÉS: la wishlist,
          que sale de otra colección y se dibuja con otra fila —un vino que no
          tenés no ofrece abrir una botella, ofrece decir "ya lo tengo". */}
      {loading && <LoadingSkeleton type="list" count={4} />}

      {!loading && error && (
        <ErrorState
          title="No se pudo cargar tu bodega"
          hint="Tus vinos están guardados. Revisá tu conexión y probá de nuevo."
          onRetry={recargar}
        />
      )}

      {/* Se amplió la búsqueda a toda la bodega: se dice. Sin este renglón, la
          lista mostraría vinos sin stock bajo la pestaña "En stock" y
          parecería un error de la app. Ya no ofrece "Ver en Todos" —esa vista
          se sacó (ver el comentario grande en cellarViews.js)— porque no
          hace falta: lo que amplió la búsqueda ya está ahí, en la lista de
          abajo. El rótulo del medio cubre las tres vistas, no dos: antes se
          armaba con un ternario de dos ramas y "Favoritos" —que también
          puede ampliarse— quedaba diciendo "Probados" por descarte. */}
      {!loading && !error && resultados.ampliada && (
        <p className="wines-widened">
          <Icon name="search" size={14} />
          <span>
            Nada en <strong>{VISTA_LABEL[vista] || vista}</strong>. Esto es lo que
            encontramos en toda tu bodega.
          </span>
        </p>
      )}

      {/* Sólo en Favoritos, y sólo si además hay wishlist: sin la wishlist
          abajo, esta lista ya se explica sola (es exactamente lo que las
          otras tres vistas hacen sin rótulo). El rótulo existe para separar
          DOS listas cuando las dos están a la vista, no para anunciar una. */}
      {enFavoritos && sortedWines.length > 0 && wishlist.wishes.length > 0 && (
        <p className="bodega-rotulo">En tu bodega</p>
      )}

      {/* La primera vez: qué hace cada uno de los dos controles de la fila. Sólo en lista, que es donde están. */}
      {!ayudaCerrada && !loading && !error && !modoSeleccion && vista === "instock" && viewMode !== "grid" &&
        sortedWines.some((w) => w.quantity > 0) && (
          <div className="bodega-ayuda" role="note">
            <p>
              <Icon name="wine-glass" size={16} /> <strong>Tomé una botella</strong>: baja el stock y cuenta como tomada.
            </p>
            <p>
              <span className="bodega-ayuda__n" aria-hidden="true">3</span> <strong>Sumar o corregir el número</strong>: tocá
              la cantidad. No cuenta como tomada.
            </p>
            <button type="button" className="bodega-ayuda__ok" onClick={cerrarAyuda}>
              Entendido
            </button>
          </div>
        )}

      {!loading && !error && sortedWines.length > 0 && (
        <div
          key={`${vista}-${viewMode}`}
          className={`wines-list wines-list--${viewMode} ${
            vista === "instock" ? "wines-list--protagonista" : "wines-list--archivo"
          } ${modoSeleccion ? "is-selecting" : ""}`}
        >
          {visibleWines.map((wine, i) => {
            // Corte de grupo: sólo cuando cambia respecto del vino anterior.
            const group = groupOf(wine);
            const showGroup = group && (i === 0 || groupOf(visibleWines[i - 1]) !== group);
            // Plegar una sección la saca de la pantalla entera: con 300 vinos,
            // poder cerrar "Tinto" y quedarte con los blancos es la diferencia
            // entre navegar y scrollear.
            if (group && collapsed.has(group) && !showGroup) return null;
            const sinAbrir = group && collapsed.has(group);
            return (
              <Fragment key={wine._id}>
              {showGroup && (
                <button
                  type="button"
                  className={`wines-group ${sinAbrir ? "is-collapsed" : ""}`}
                  onClick={() => toggleGroup(group)}
                  aria-expanded={!sinAbrir}
                >
                  <Icon name="chevron-down" size={15} className="wines-group__caret" />
                  <span className="wines-group__name">{group}</span>
                  <span className="wines-group__count">{groupCounts[group]}</span>
                </button>
              )}
              {sinAbrir ? null : (
              <WineRow
                wine={wine}
                vista={vista}
                esGrilla={viewMode === "grid"}
                enFavoritos={enFavoritos}
                modoSeleccion={modoSeleccion}
                elegido={seleccion.has(wine._id)}
                expanded={expandedId === wine._id}
                isPending={pendingActionId === wine._id}
                onAbrirFicha={abrirFicha}
                onSeleccionar={alternarSeleccion}
                onToggleTasted={handleToggleTasted}
                onToggleFavorite={handleToggleFavorite}
                onExpandir={setExpandedId}
                onSumarStock={setSumando}
                onAbrirUna={abrirUna}
                onMantener={entrarEnSeleccion}
                onEliminar={setShowDeleteConfirm}
              />
              )}
              </Fragment>
            );
          })}
        </div>
      )}

      {/* El corte de la lista, dicho de frente: cuántos faltan y un toque para
          traerlos. Con la búsqueda al lado, casi nunca hace falta usarlo —y ésa
          es la idea: llegar a un vino buscándolo, no scrolleando. */}
      {!loading && !error && restantes > 0 && (
        <div className="wines-more">
          <button type="button" className="wines-more__btn" onClick={() => setVisibles((n) => n + TANDA)}>
            Ver más
            <span className="wines-more__n">{restantes} sin mostrar</span>
          </button>
          {/* Acá iba "O buscá por nombre, bodega o uva para ir directo": el
              buscador está arriba, con su lupa y su placeholder. */}
        </div>
      )}

      {/* La primera pantalla que ve alguien que se acaba de registrar. Dos
          puertas, porque no todo el mundo llega con la botella en la mano.
          No en Favoritos: si no cargaste ningún vino pero SÍ guardaste algo
          en la wishlist (que se dibuja debajo), esta pantalla ya no está
          vacía de verdad — el vacío de la wishlist, si también está vacía,
          se explica solo ahí. */}
      {!loading && !error && wines.length === 0 && !enFavoritos && (
        <EmptyState
          illustration="cava"
          title="Todavía no cargaste ningún vino"
          hint="Escaneá la etiqueta y completamos los datos."
          actionLabel="Escanear una etiqueta"
          onAction={() => navigate("/agregar")}
          secondaryLabel="Explorar vinos"
          onSecondary={() => navigate("/")}
        />
      )}

      {/* El vacío dice POR QUÉ está vacío. "Sin resultados · probá limpiando los
          filtros" sobre una vista sin ningún filtro puesto manda a buscar un
          problema que no existe: lo que pasa es que todavía no tomaste ninguno, o
          que te quedaste sin botellas, y cada caso tiene su salida distinta. */}
      {/* En Favoritos, con deseos que mostrar (o cargando) la pestaña no está vacía. */}
      {!loading && !error && wines.length > 0 && sortedWines.length === 0 && !(enFavoritos && (wishlist.loading || cantidadDeseos > 0)) && (
        <EmptyState {...vacio} />
      )}

      {/* ── LA WISHLIST, DEBAJO ────────────────────────────────────────────
          La otra mitad de "Favoritos": lo que todavía no tenés. Va después
          de tu colección real y no antes, porque lo que SÍ tenés es lo que
          podés abrir hoy — la misma jerarquía que ya usa el Sommelier entre
          "De tu bodega" y "Para descubrir" (ver SuggestionsPage.jsx).

          ── POR QUÉ NO SE DIBUJA SIEMPRE ──────────────────────────────────
          Antes esto entraba con sólo `enFavoritos`, así que su propio vacío
          ("Todavía no guardaste ningún vino") se dibujaba SIEMPRE que la
          wishlist estuviera vacía — aunque arriba ya hubiera un vino tuyo
          con el corazón puesto. Reportado así, con una cuenta real: la
          pestaña mostraba "Favoritos · 1" y la tarjeta del vino, y DEBAJO
          decía "Todavía no guardaste ningún vino", contradiciéndose sola en
          la misma pantalla.

          El panel sólo tiene algo que decir cuando: está cargando o falló
          (hay que avisar, tenga o no tenga nada más la pestaña), tiene
          vinos de verdad para listar, o es la ÚNICA explicación posible de
          por qué la pestaña entera está vacía —eso último sólo pasa cuando
          la persona no cargó ni un vino en su vida (`wines.length === 0`):
          ahí su vacío es el único cartel de toda la pantalla (ver el
          comentario de la puerta de entrada, unas líneas más arriba). En
          cualquier otro caso —ya se explicó el vacío arriba con `vacio`, o
          ya hay contenido real que mostrar— este panel no agrega nada y
          sale entero de en medio. */}
      {enFavoritos &&
        (wishlist.loading || wishlist.error || cantidadDeseos > 0 || wines.length === 0) && (
          <>
            {sortedWines.length > 0 && cantidadDeseos > 0 && (
              <p className="bodega-rotulo">Para conseguir</p>
            )}
            <WishlistPanel
              {...wishlist}
              terms={terms}
              onLimpiarBusqueda={() => setSearchTerm("")}
              onVerBodega={() => setVista("instock")}
            />
          </>
        )}

      <BodegaFilters
        abierto={advancedOpen}
        onClose={() => setAdvancedOpen(false)}
        resultados={sortedWines.length}
        sortBy={sortBy}
        setSortBy={setSortBy}
        probado={probado}
        setProbado={setProbado}
        vista={vista}
        soloListos={soloListos}
        setSoloListos={setSoloListos}
        tipoFilter={tipoFilter}
        setTipoFilter={setTipoFilter}
        varietalFilter={varietalFilter}
        setVarietalFilter={setVarietalFilter}
        varietalOptions={varietalOptions}
        regionFilter={regionFilter}
        setRegionFilter={setRegionFilter}
        regionOptions={regionOptions}
        vintageFilter={vintageFilter}
        setVintageFilter={setVintageFilter}
        vintageOptions={vintageOptions}
        wineryFilter={wineryFilter}
        setWineryFilter={setWineryFilter}
        wineryOptions={wineryOptions}
        puntajeMin={puntajeMin}
        setPuntajeMin={setPuntajeMin}
        hayFiltros={filtrosActivos.length > 0}
        onLimpiar={clearAllFilters}
      />

      {/* La barra de selección: fija abajo, encima de la navegación.
          Va al pie y no arriba porque es donde llega el pulgar, y porque las
          acciones tienen que estar cerca de las filas que se están tocando. La
          destructiva vive separada del resto y pide confirmación; las otras tres
          son reversibles con el mismo botón que las aplicó. */}
      {modoSeleccion && (
        <div className="bodega-barra" role="group" aria-label="Acciones sobre lo seleccionado">
          {/* Una sola acción: eliminar. Favorito, sumar o editar son cosas de cada vino y se hacen de a
              uno; lo que tiene sentido hacer sobre varios es borrar. */}
          <button
            type="button"
            className="bodega-barra__accion bodega-barra__accion--peligro"
            disabled={seleccion.size === 0 || enLote}
            onClick={() => setConfirmarLote(true)}
          >
            <Icon name="trash" size={18} />
            <span>{seleccion.size > 1 ? `Eliminar ${seleccion.size}` : "Eliminar"}</span>
          </button>
        </div>
      )}

      <ConfirmModal
        isOpen={confirmarLote}
        title={seleccion.size === 1 ? "¿Eliminar el vino?" : `¿Eliminar ${seleccion.size} vinos?`}
        // Sin deshacer, a diferencia del borrado de a uno: recuperar una tanda
        // entera es otra operación, y prometerlo sin tenerlo sería peor. Por eso
        // acá el aviso es explícito.
        // Ya no dice "con sus notas y momentos", porque no es cierto: los
        // momentos son tu diario y se conservan, con el nombre del vino guardado
        // adentro de cada uno. Lo que se va es el vino de la bodega.
        message="Se van de tu bodega. Los momentos que hayas escrito quedan en tu diario. Esto no se puede deshacer."
        confirmText={enLote ? "Eliminando…" : "Eliminar"}
        cancelText="Cancelar"
        isDangerous
        onConfirm={() => aplicarEnLote("delete")}
        onCancel={() => setConfirmarLote(false)}
      />

      <ConfirmModal
        isOpen={confirmarSacarTomado !== null}
        title="¿Sacarlo de Ya tomados?"
        message={mensajeConfirmarSacar(confirmarSacarTomado)}
        confirmText="Sacarlo"
        cancelText="Dejarlo"
        // El foco arranca en «Dejarlo»: un Enter reflejo no puede sacar el vino.
        isDangerous
        onConfirm={() => {
          const vino = confirmarSacarTomado;
          setConfirmarSacarTomado(null);
          if (vino) aplicarToggleTasted(vino);
        }}
        onCancel={() => setConfirmarSacarTomado(null)}
      />

      <ConfirmModal
        isOpen={showDeleteConfirm !== null}
        title="¿Eliminar vino?"
        // Qué se va y qué se queda, en ese orden. La versión anterior sólo decía
        // lo primero, y la duda que dejaba —"¿pierdo lo que escribí?"— es
        // justamente la que frena a alguien en una acción que es reversible.
        message={`Se quita "${wines.find((wine) => wine._id === showDeleteConfirm)?.name || "este vino"}" de tu bodega. Tus momentos quedan en el diario.`}
        confirmText="Eliminar"
        cancelText="Cancelar"
        isDangerous
        onConfirm={() => handleDeleteWine(showDeleteConfirm)}
        onCancel={() => setShowDeleteConfirm(null)}
      />

      <ConfirmModal
        isOpen={confirmarUltima !== null}
        title="¿Tomaste la última botella?"
        message={mensajeConfirmarUltima(confirmarUltima ? wineDisplayName(confirmarUltima) : "este vino")}
        confirmText="Sí, la tomé"
        cancelText="Todavía no"
        // El foco arranca en «Todavía no»: un Enter reflejo no puede vaciar la cava. No es destructivo (tiene Deshacer), así que no usa el rojo de peligro.
        cancelFirst
        onConfirm={() => {
          const mostrado = confirmarUltima;
          setConfirmarUltima(null);
          if (!mostrado) return;
          const actual = wines.find((w) => w._id === mostrado._id);
          // Ya no existe: nada que tomar. Si dejó de ser «la última» el aviso de arriba ya no es cierto: se
          // vuelve a decidir con el stock actual (confirmar otra vez si es la última, tomar una si hay más).
          if (!actual) return;
          if (Number(actual.quantity) === 1) handleOpenBottle(actual, 1);
          else pedirTomarUna(actual);
        }}
        onCancel={() => setConfirmarUltima(null)}
      />

      {sumando && (
        <AddStockSheet
          wine={sumando}
          saving={pendingActionId === sumando._id}
          onCancel={() => setSumando(null)}
          // La hoja se cierra recién cuando el pedido terminó bien: si falla queda abierta, con el número
          // elegido y el error a la vista, para reintentar sin volver a empezar.
          onConfirm={async (cantidad) => {
            const wine = sumando;
            if (await handleAddStock(wine, cantidad)) setSumando(null);
          }}
          onCorregir={async (total) => {
            const wine = sumando;
            if (await handleCorregir(wine, total)) setSumando(null);
          }}
        />
      )}
    </div>
  );
}
