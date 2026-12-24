import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import ConfirmModal from "../components/ConfirmModal";
import EnLaBarra from "../components/EnLaBarra";
import ComprarSheet from "../components/ComprarSheet";
import PuntuarSheet from "../components/PuntuarSheet";
import StockSheet from "../components/StockSheet";
import Icon from "../components/Icon";
import BodegaFilters from "../components/BodegaFilters";
import Segmented from "../components/Segmented";
import LoadingSkeleton from "../components/LoadingSkeleton";
import EmptyState from "../components/EmptyState";
import ErrorState from "../components/ErrorState";
import WishlistPanel from "../components/WishlistPanel";
import WineRow from "../components/WineRow";
import { cierraEsteAnio } from "../utils/cellarStatus";
import Chip from "../components/Chip";
import { useToast } from "../context/ToastContext";
import { useStock } from "../hooks/useStock";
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
  deseosSinRepetir,
} from "../utils/bodegaFiltros";
import { WINE_TYPE_LABELS } from "../data/wineReference";
import { normalizarVista, pasaVista, VISTA_DESEOS, VISTA_SIN_STOCK } from "../utils/cellarViews";
import { wineDisplayName } from "../utils/wineIdentity";
import { payloadParaRestaurar } from "../utils/restoreWine";
import { guardarModo, leerModos, modoDe } from "../utils/modoDeVista";
import { dondeQueda } from "../utils/tomados";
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

/** El nombre de cada vista, para decir "en Favoritos no hay ninguno" y no
 *  un id técnico. Vive acá y no en el segmentado de más abajo porque este
 *  uso es al revés: ahí se arma la lista de opciones, acá se busca UNA por
 *  su id. */
const VISTA_LABEL = { instock: "En stock", probados: "Tomados", [VISTA_DESEOS]: "Favoritos", [VISTA_SIN_STOCK]: "Sin stock" };

// Los filtros sobreviven a la sesión, igual que lista/fotos. Una sola clave con
// todo adentro: son una configuración, no ocho preferencias sueltas.
const FILTROS_KEY = "rincones_bodega_filtros";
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
    updateWineRating,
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
  // Al volver de una ficha: la misma pestaña, la misma búsqueda y las mismas filas dibujadas. Gana sobre la URL.
  const [recordado, recordar] = useEstadoDeEntrada();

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
  // La hoja abierta sobre un vino: "stock" (tomar o corregir), "comprar" o "puntuar".
  const [hoja, setHoja] = useState(null);
  const [pendingActionId, setPendingActionId] = useState(null);
  const [advancedOpen, setAdvancedOpen] = useState(false);
  // Lista o fotos, por pestaña. Se guarda sólo cuando la persona lo cambia (ver utils/modoDeVista.js).
  const [modos, setModos] = useState(leerModos);
  const viewMode = modoDe(modos, vista);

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

  // Sin botellas pero con vinos ya tomados, «En stock» abre vacía: se entra por «Tomados».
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

  // Una sola lista para el contador de la pestaña y para lo que se dibuja: así no pueden decir números distintos.
  const deseos = useMemo(() => deseosSinRepetir(wishlist.wishes, wines), [wishlist.wishes, wines]);
  const cantidadDeseos = useMemo(() => deseosQueCoinciden(deseos, terms).length, [deseos, terms]);
  // Memorizadas: si no, el segmentado se vuelve a medir en cada render de la pantalla.
  const opcionesDeVista = useMemo(
    () => [
      { id: "instock", label: "En stock", title: "Los que tenés en casa ahora", count: conteoPorVista.instock },
      { id: "probados", label: "Tomados", title: "Los que ya tomaste, los tengas todavía en tu bodega o no", count: conteoPorVista.probados },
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
    if (probado === true) fichas.push({ id: "prob", label: "Tomados", quitar: () => setProbado(null) });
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
        hint: "Los vinos que tomaste siguen en «Tomados».",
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

  /** Lista o fotos: dentro de una transición, para que cada vino vaya de un lugar al otro en vez de parpadear. */
  const cambiarModo = () => {
    tapHaptic();
    conTransicion(() => setModos((m) => guardarModo(m, vista, viewMode === "grid" ? "list" : "grid")));
  };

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

  // Tomar, corregir y comprar: la misma lógica (y los mismos «Deshacer») que la ficha. Ver hooks/useStock.js.
  const stock = useStock({
    alConflicto: recargar,
    alPuntuar: (wine) => setHoja({ tipo: "puntuar", wine }),
    alVer: (wine) => navigate(`/vino/${wine._id}`, { state: { wine } }),
  });
  const abrirStock = useCallback(
    (wine) => setHoja({ tipo: Number(wine.quantity) > 0 ? "stock" : "comprar", wine }),
    []
  );
  // El vino de la hoja se busca en la lista: si otro dispositivo le cambió el stock, la hoja muestra el actual.
  const vinoDeHoja = hoja && (wines.find((w) => w._id === hoja.wine._id) || hoja.wine);
  // La hoja se cierra sólo si salió bien; si falló queda abierta, con lo elegido, para reintentar.
  const cerrarSi = async (promesa) => {
    if (await promesa) setHoja(null);
  };

  const guardarPuntaje = (wine, valor) =>
    updateWineRating(wine._id, valor).catch(() =>
      showError("Publicamos tu puntuación, pero no se actualizó en tu bodega.")
    );

  // ── Buscar ─────────────────────────────────────────────────────────────────
  // En el celular el campo está plegado detrás de la lupa; en escritorio, siempre a la vista (lo decide el CSS).
  const [buscando, setBuscando] = useState(false);
  const campoRef = useRef(null);
  const lupaRef = useRef(null);
  const abrirBusqueda = () => {
    // El foco va en el mismo toque: si espera al próximo render, iOS no levanta el teclado.
    flushSync(() => setBuscando(true));
    campoRef.current?.focus();
  };
  const cerrarBusqueda = () => {
    flushSync(() => {
      setSearchTerm("");
      setBuscando(false);
    });
    lupaRef.current?.focus();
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

  const hayAlgo = loading || wines.length > 0 || wishlist.wishes.length > 0;
  const campoAbierto = buscando || Boolean(searchTerm);

  // Buscar, lista o fotos, y filtros: van en la fila del título (por portal). Sin barra, quedan en el lugar.
  const controles = (
    <>
      <div className={`bodega-buscar ${campoAbierto ? "is-open" : ""}`.trim()} role="search">
        <Icon name="search" size={20} strokeWidth="1.75" />
        <input
          ref={campoRef}
          type="text"
          enterKeyHint="search"
          autoComplete="off"
          placeholder="Vino, bodega o uva"
          value={searchTerm}
          onChange={(event) => setSearchTerm(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") cerrarBusqueda();
            // Buscar en el teclado del teléfono: la lista ya está filtrada, lo que falta es verla.
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          aria-label="Buscar por nombre, bodega, varietal o notas"
        />
        <button type="button" className="bodega-buscar__cerrar" onClick={cerrarBusqueda} aria-label="Cerrar la búsqueda">
          <Icon name="x" size={18} />
        </button>
      </div>
      <button
        ref={lupaRef}
        type="button"
        className="app-topbar__nav-btn bodega-lupa"
        onClick={abrirBusqueda}
        aria-label="Buscar en tu bodega"
      >
        <Icon name="search" size={22} strokeWidth="1.75" />
      </button>
      <button
        type="button"
        className="app-topbar__nav-btn bodega-modo"
        onClick={cambiarModo}
        aria-label={viewMode === "grid" ? "Ver como lista" : "Ver como fotos"}
        title={viewMode === "grid" ? "Ver como lista" : "Ver como fotos"}
      >
        <Icon name={viewMode === "grid" ? "list" : "grid"} size={22} strokeWidth="1.75" />
      </button>
      <button
        type="button"
        className={`app-topbar__nav-btn bodega-filtros ${filtrosActivos.length > 0 ? "has-active" : ""}`.trim()}
        onClick={() => setAdvancedOpen(true)}
        aria-haspopup="dialog"
        aria-label={
          filtrosActivos.length > 0 ? `Filtros y orden (${filtrosActivos.length} aplicados)` : "Filtros y orden"
        }
        title="Filtros y orden"
      >
        <Icon name="filter" size={22} strokeWidth="1.75" />
      </button>
    </>
  );

  return (
    <div className="body-page">
      {hayAlgo && <EnLaBarra>{controles}</EnLaBarra>}
      {/* Las pestañas aparecen si hay ALGO que mirar: vinos o deseos guardados. */}
      {hayAlgo && (
        <>
          <Segmented
            className="bodega-vista"
            ariaLabel="Qué parte de tu bodega ver"
            conteoOculto
            value={vista}
            // Si ya eligió pestaña mientras cargaba, no se la cambiamos por «Tomados».
            onChange={(v) => {
              vistaLibre.current = false;
              setVista(v);
            }}
            options={opcionesDeVista}
          />

      {/* Las fichas de lo que está filtrando. Cada una es el botón para sacarla. */}
      {filtrosActivos.length > 0 && (
        <div className="bodega-fichas" role="group" aria-label="Filtros aplicados">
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

      {/* Mientras elegís: cuántos van, todos o ninguno, y salir. */}
      {modoSeleccion && (
        <div className="bodega-seleccion">
          <strong className="bodega-seleccion__n" aria-live="polite">
            {seleccion.size === 0
              ? "Elegí vinos"
              : `${seleccion.size} ${seleccion.size === 1 ? "elegido" : "elegidos"}`}
          </strong>
          <button type="button" className="bodega-seleccion__texto" onClick={alternarTodos} aria-pressed={todosElegidos}>
            {todosElegidos ? "Ninguno" : "Todos"}
          </button>
          <button type="button" className="bodega-seleccion__texto bodega-seleccion__texto--fuerte" onClick={salirDeSeleccion}>
            Listo
          </button>
        </div>
      )}
        </>
      )}

      {/* Las cuatro vistas dibujan la misma fila (`pasaVista` decide qué entra). En Favoritos se agrega la wishlist. */}
      {loading && <LoadingSkeleton type="list" count={4} />}

      {!loading && error && (
        <ErrorState
          title="No se pudo cargar tu bodega"
          hint="Tus vinos están guardados. Revisá tu conexión y probá de nuevo."
          onRetry={recargar}
        />
      )}

      {/* Se amplió la búsqueda a toda la bodega: se dice, o parecería un error de la pestaña. */}
      {!loading && !error && resultados.ampliada && (
        <p className="wines-widened">
          Nada en {VISTA_LABEL[vista] || vista}. Esto hay en el resto de tu bodega.
        </p>
      )}

      {/* Los rótulos separan DOS listas: con una sola no hacen falta. */}
      {enFavoritos && sortedWines.length > 0 && cantidadDeseos > 0 && (
        <p className="bodega-rotulo">En tu bodega</p>
      )}

      {!loading && !error && sortedWines.length > 0 && (
        <div
          key={`${vista}-${viewMode}`}
          className={`wines-list wines-list--${viewMode}`}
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
                modoSeleccion={modoSeleccion}
                elegido={seleccion.has(wine._id)}
                isPending={pendingActionId === wine._id || stock.ocupado === wine._id}
                onAbrirFicha={abrirFicha}
                onSeleccionar={alternarSeleccion}
                onToggleFavorite={handleToggleFavorite}
                onStock={abrirStock}
                onMantener={entrarEnSeleccion}
                onEliminar={setShowDeleteConfirm}
              />
              )}
              </Fragment>
            );
          })}
        </div>
      )}

      {/* El corte de la lista: cuántos faltan y un toque para traerlos. */}
      {!loading && !error && restantes > 0 && (
        <div className="wines-more">
          <button type="button" className="wines-more__btn" onClick={() => setVisibles((n) => n + TANDA)}>
            Ver más
            <span className="wines-more__n">{restantes} sin mostrar</span>
          </button>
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

      {/* La wishlist, debajo de los tuyos. Sólo cuando tiene algo que decir: carga, falla, hay deseos, o es la única
          explicación de por qué la pestaña está vacía (nunca cargaste un vino). Si no, su «Todavía no tenés favoritos»
          se contradecía con un vino con corazón en la misma pantalla. */}
      {enFavoritos &&
        (wishlist.loading || wishlist.error || cantidadDeseos > 0 || wines.length === 0) && (
          <>
            {sortedWines.length > 0 && cantidadDeseos > 0 && (
              <p className="bodega-rotulo">Para conseguir</p>
            )}
            <WishlistPanel
              {...wishlist}
              wishes={deseos}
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
        cierraAnio={cierraAnio}
        setCierraAnio={setCierraAnio}
        cierranEsteAnio={cierranEsteAnio}
        // El Sommelier ve tu bodega y elige: sin botellas no hay qué sugerir.
        onEstaNoche={
          wines.some((w) => w.quantity > 0)
            ? () => navigate("/sommelier", { state: { pregunta: "¿Qué abro esta noche?" } })
            : undefined
        }
        onElegirVarios={
          sortedWines.length > 1
            ? () => {
                setAdvancedOpen(false);
                setModoSeleccion(true);
              }
            : undefined
        }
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

      {hoja?.tipo === "stock" && (
        <StockSheet
          // Si el stock cambia con la hoja abierta (otro dispositivo), el contador arranca del número nuevo.
          key={vinoDeHoja.quantity}
          wine={vinoDeHoja}
          guardando={stock.ocupado === vinoDeHoja._id}
          onTomar={() => cerrarSi(stock.tomar(vinoDeHoja))}
          onCorregir={(total) => cerrarSi(stock.corregir(vinoDeHoja, total))}
          onClose={() => setHoja(null)}
        />
      )}
      {hoja?.tipo === "comprar" && (
        <ComprarSheet
          wine={vinoDeHoja}
          guardando={stock.ocupado === vinoDeHoja._id}
          onComprar={(compra) => cerrarSi(stock.comprar(vinoDeHoja, compra))}
          onClose={() => setHoja(null)}
        />
      )}
      {hoja?.tipo === "puntuar" && (
        <PuntuarSheet wine={vinoDeHoja} onRated={guardarPuntaje} onClose={() => setHoja(null)} />
      )}
    </div>
  );
}
