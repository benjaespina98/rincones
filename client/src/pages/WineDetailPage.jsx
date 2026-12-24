import { leerCosecha } from "../utils/vintage";
import { mensajeDelServidor } from "../utils/mensajeDelServidor";
import { payloadParaRestaurar } from "../utils/restoreWine";
import { cuandoTomado, dondeQueda, mensajeConfirmarSacar, requiereConfirmarSacar } from "../utils/tomados";
import { alAnunciarVino, conservarFoto, limpiarCacheDeBodega, reemplazarVinoEnBodega, insertarVinoEnBodega } from "../utils/bodegaCache";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, useParams } from "react-router-dom";
import ConfirmModal from "../components/ConfirmModal";
import BottomSheet from "../components/BottomSheet";
import ComprarSheet from "../components/ComprarSheet";
import EnLaBarra from "../components/EnLaBarra";
import { HojaDeEstrellas } from "../components/PuntuarSheet";
import StockSheet from "../components/StockSheet";
import Icon from "../components/Icon";
import LoadingSkeleton from "../components/LoadingSkeleton";
import EmptyState from "../components/EmptyState";
import ErrorState from "../components/ErrorState";
import WineReviews from "../components/WineReviews";
import WineAbout from "../components/WineAbout";
import { OpinionEstrellas, OpinionResena } from "../components/WineOpinion";
import WinePrecio from "../components/WinePrecio";
import WineIdentity from "../components/WineIdentity";
import WinePlan from "../components/WinePlan";
import WineMusic from "../components/WineMusic";
import WineDetailHero, { WineTitulo } from "../components/WineDetailHero";
import WineMoments from "../components/WineMoments";
import WineDetailEditor from "../components/WineDetailEditor";
import { irHasta } from "../utils/scroll";
import { useToast } from "../context/ToastContext";
import { useOpinion } from "../hooks/useOpinion";
import { useStock } from "../hooks/useStock";
import { recompraConPrecio, ultimoPrecio } from "../utils/leerPrecio";
import {
  getWineById,
  updateWine,
  deleteWine,
  createWine,
  getWineMoments,
  addWineMoment,
  updateWineMoment,
  deleteWineMoment,
} from "../services/wineApi";
import { describeWine } from "../services/wineSearchApi";
import { wineDisplayName } from "../utils/wineIdentity";
import { nuncaEstuvoEnTuCava } from "../utils/cellarTime";
import { useShareCard } from "../hooks/useShareCard";
import { OCCASIONS, EMOTIONS } from "../data/momentOptions";
import PhotoLightbox from "../components/PhotoLightbox";
// El CSS de esta ficha se importa una sola vez, desde App.jsx: ver el
// comentario ahí sobre por qué (la comparte CatalogWinePage y Rollup la
// duplicaba entre los dos chunks lazy).

const EMPTY_MOMENT = {
  occasion: "",
  companions: "",
  place: "",
  emotion: "",
  foodPairing: "",
  notes: "",
  photos: [],
};

const fechaDeCompra = (wine) =>
  wine.purchase?.purchasedAt ? new Date(wine.purchase.purchasedAt).toISOString().split("T")[0] : "";

/** Una ficha por vino: al pasar de una a otra (otra cosecha recién comprada) no se arrastra nada de la anterior. */
export default function WineDetailPage() {
  const { id } = useParams();
  return <Ficha key={id} id={id} />;
}

function Ficha({ id }) {
  const navigate = useNavigate();
  const location = useLocation();
  /**
   * ¿Venís de guardar este vino recién?
   *
   * Se lee UNA vez al montar y se limpia del historial enseguida: si quedara en
   * el state, recargar la página o volver con el botón de atrás mostraría la
   * bienvenida de nuevo, y una sorpresa que se repite deja de serlo.
   */
  const [recienAgregado, setRecienAgregado] = useState(
    Boolean(location.state?.recienAgregado)
  );
  const { addToast, removeToast, showSuccess, showError } = useToast();
  const { sharing: sharingCard, shareCard } = useShareCard();

  /**
   * ── LA FICHA ARRANCA CON LO QUE LA LISTA YA SABÍA ──────────────────────────
   * Quien te trajo hasta acá —Mi Bodega, "Listos para abrir", el Sommelier, la
   * búsqueda— tenía el vino ENTERO en memoria y navegaba con la mano vacía. La
   * ficha se montaba sin nada, tapaba la pantalla con un esqueleto y volvía a
   * pedir por red un objeto que estaba a un puntero de distancia. La espera no
   * era de datos, era de ida y vuelta.
   *
   * Ahora el vino viaja en el state de navegación y la ficha pinta en el primer
   * frame: foto, nombre, bodega, uva, cosecha, stock. Lo que la lista NO trae es
   * `description` —la ficha de IA, que es lo más pesado que guarda un vino y por
   * eso se recorta del listado (ver FUERA_DE_LA_LISTA en el server)—, así que eso
   * y sólo eso sigue esperando, con su propio esqueleto y sin bloquear nada.
   *
   * Se compara el `_id` a propósito: el state de navegación sobrevive a un
   * refresh, y sembrar la ficha del vino A cuando la URL dice B sería mostrar
   * otra botella. Si no coinciden, se ignora y se carga como siempre.
   */
  const sembrado =
    location.state?.wine?._id === id ? location.state.wine : null;

  const [wine, setWine] = useState(sembrado);
  const [loading, setLoading] = useState(!sembrado);
  /**
   * ¿Llegó ya el vino COMPLETO del servidor?
   *
   * Lo sembrado alcanza para dibujar, pero no para decidir si hay que pedirle la
   * descripción al modelo: la lista recorta `description`, así que un vino que
   * SÍ tiene su ficha guardada parece no tenerla. Sin esta bandera, entrar desde
   * Mi Bodega disparaba una llamada a la IA por cada apertura para terminar
   * usando la que ya estaba en la base.
   */
  const [wineCompleto, setWineCompleto] = useState(false);
  /**
   * Espejo de `wine` para que `loadWine` pueda preguntar "¿ya hay algo en
   * pantalla?" sin depender del estado: ponerlo en las dependencias recrearía la
   * función en cada respuesta y el efecto volvería a pedir el vino en bucle.
   */
  const wineRef = useRef(sembrado);
  useEffect(() => {
    wineRef.current = wine;
  }, [wine]);
  const [notFound, setNotFound] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  // Foto abierta a pantalla completa: la del vino o la de un momento.
  const [lightbox, setLightbox] = useState(null);
  // El plan de la noche que se eligió más abajo: la música de «Para acompañar» lo sigue.
  const [planElegido, setPlanElegido] = useState(null);

  const [loadFailed, setLoadFailed] = useState(false);

  const [moments, setMoments] = useState([]);
  const [momentsLoading, setMomentsLoading] = useState(true);
  const [momentsFailed, setMomentsFailed] = useState(false);
  const [showMomentForm, setShowMomentForm] = useState(false);
  const [momentDraft, setMomentDraft] = useState(EMPTY_MOMENT);
  const [savingMoment, setSavingMoment] = useState(false);
  // La hoja abierta: "stock", "comprar", "puntuar" o "menu" (⋯).
  const [hoja, setHoja] = useState(null);
  const [confirmarSacar, setConfirmarSacar] = useState(false);
  const momentsRef = useRef(null);

  // Ficha generada por IA (descripción, aromas, maridaje) — estilo Vivino.
  const [aiInfo, setAiInfo] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);

  const loadWine = useCallback(async () => {
    /**
     * Con algo ya dibujado, esto es una REVALIDACIÓN y tiene que ser invisible.
     *
     * Encender `loading` acá borraría la ficha que la persona ya está mirando
     * para poner un esqueleto en su lugar — el parpadeo que justamente se vino a
     * sacar. Lo mismo con el error: si la revalidación falla pero tenemos datos
     * buenos en pantalla, no hay nada que avisar; se sigue mostrando lo que hay.
     */
    const revalidando = Boolean(wineRef.current);
    try {
      if (!revalidando) setLoading(true);
      setLoadFailed(false);
      const data = await getWineById(id);
      if (!data) {
        setNotFound(true);
      } else {
        setWine(data);
        setWineCompleto(true);
      }
    } catch (err) {
      // Un 404 sí es "no existe"; cualquier otra cosa (red caída, 500) es un
      // fallo de carga. Antes todo caía en "puede que ya lo hayas eliminado",
      // que es una atribución alarmante y falsa.
      // Un 404 sí importa aunque estemos revalidando: el vino se borró en otro
      // lado y seguir mostrándolo sería mentir.
      if (err?.response?.status === 404) setNotFound(true);
      else if (!revalidando) setLoadFailed(true);
    } finally {
      if (!revalidando) setLoading(false);
    }
  }, [id]);

  const loadMoments = useCallback(async () => {
    try {
      setMomentsLoading(true);
      setMomentsFailed(false);
      const data = await getWineMoments(id);
      setMoments(data);
    } catch {
      setMomentsFailed(true);
    } finally {
      setMomentsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadWine();
    loadMoments();
  }, [loadWine, loadMoments]);

  // Se borra del historial apenas se leyó (ver `recienAgregado`).
  useEffect(() => {
    if (location.state?.recienAgregado || location.state?.puntuar) {
      navigate(location.pathname, { replace: true, state: {} });
    }
    // `puntuar` puede llegar con la ficha ya abierta: es el aviso de una toma hecha en otra pantalla.
    if (location.state?.puntuar) setHoja("puntuar");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.state?.puntuar]);

  /**
   * Si el formulario de momentos se abre, se lo lleva a la vista.
   *
   * Es lo que hace que "Contá el momento" del aviso signifique algo: sin esto,
   * abrir el formulario dejaba a la persona arriba de la ficha con el campo
   * cinco secciones más abajo, y el botón que acaba de tocar parecía no haber
   * hecho nada. Vale para las dos entradas —el aviso y la navegación desde Mi
   * Bodega— porque las dos terminan encendiendo el mismo estado.
   */
  useEffect(() => {
    if (!showMomentForm) return;
    irHasta(momentsRef.current, { block: "start" });
  }, [showMomentForm]);

  // Traemos la ficha del vino (IA + cache) una vez que sabemos su nombre.
  const wineName = wine?.name;
  const wineWinery = wine?.winery;

  // Extraído a callback para poder reintentar desde la UI sin recargar la página.
  const loadDescription = useCallback((force = false) => {
    if (!wineName) return undefined;

    /**
     * Se espera al vino completo antes de decidir.
     *
     * La ficha puede estar dibujada con lo que trajo la lista, y la lista recorta
     * `description` para no arrastrar un kilobyte por botella. O sea que "no
     * tiene descripción" y "todavía no sabemos si la tiene" se ven exactamente
     * igual desde acá — y confundirlos costaba una llamada al modelo por cada
     * apertura, para terminar mostrando la que ya estaba guardada.
     *
     * Mientras tanto se deja el esqueleto encendido: es la parte de la ficha que
     * legítimamente tarda, y anunciarlo es justamente lo que le permite al resto
     * aparecer de una.
     */
    if (!force && !wineCompleto) {
      setAiLoading(true);
      return undefined;
    }

    // Si el vino ya trae la ficha persistida (se genera al crearlo), la usamos
    // y no gastamos una llamada por cada apertura del detalle.
    if (!force && wine?.description?.generatedAt) {
      setAiInfo(wine.description);
      setAiLoading(false);
      setAiFailed(false);
      return undefined;
    }

    let active = true;
    setAiLoading(true);
    setAiFailed(false);
    describeWine({
      name: wineName,
      winery: wineWinery,
      varietal: wine?.varietal,
      type: wine?.type,
      region: wine?.region,
      vintage: wine?.vintage,
    })
      .then((info) => {
        if (active) setAiInfo(info);
      })
      .catch(() => {
        if (active) setAiFailed(true);
      })
      .finally(() => {
        if (active) setAiLoading(false);
      });
    return () => {
      active = false;
    };
    // Sólo depende del vino (nombre+bodega) y de si ya llegó entero; el resto
    // son datos estables del mismo.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wineName, wineWinery, wineCompleto, wine?.description?.generatedAt]);

  useEffect(() => loadDescription(), [loadDescription]);

  // Tomar, corregir y comprar: la misma lógica (y los mismos «Deshacer») que Mi Bodega. Ver hooks/useStock.js.
  const stock = useStock({
    alConflicto: () => {
      limpiarCacheDeBodega();
      loadWine();
    },
    alPuntuar: () => setHoja("puntuar"),
    alVer: (nuevo) => navigate(`/vino/${nuevo._id}`, { state: { wine: nuevo } }),
  });
  // Con otra cosecha lo que cambia es OTRO vino: esta ficha no se toca.
  useEffect(
    () => alAnunciarVino((nuevo) => setWine((w) => (w && nuevo?._id === w._id ? conservarFoto(nuevo, w) : w))),
    []
  );
  // La hoja se cierra sólo si salió bien; si falló queda abierta, con lo elegido, para reintentar.
  const cerrarSi = async (promesa) => {
    if (await promesa) setHoja(null);
  };
  const pending = stock.ocupado === id;

  // Una sola opinión para toda la ficha: las estrellas de arriba, la reseña y la hoja «Puntuar» del aviso.
  const opinion = useOpinion({
    name: wine?.name,
    winery: wine?.winery,
    varietal: wine?.varietal,
    vintage: wine?.vintage,
    inicial: wine?.rating,
    onRated: (valor) => {
      setHoja((h) => (h === "puntuar" ? null : h));
      // Puntuar escribe en dos lados: la reseña pública (ya está) y el vino, de donde salen los filtros y el orden.
      // Si esto falla se vuelve al puntaje anterior y se avisa: los dos lados no pueden decir cosas distintas.
      const anterior = wine.rating;
      setWine((w) => ({ ...w, rating: valor }));
      updateWine(id, { rating: valor })
        .then((nuevo) => {
          if (!reemplazarVinoEnBodega(nuevo)) limpiarCacheDeBodega();
        })
        .catch(() => {
          setWine((w) => ({ ...w, rating: anterior }));
          showError("Publicamos tu puntuación, pero no se actualizó en tu bodega.");
        });
    },
  });

  /** Cambia un dato del vino (corazón, tomado) y lo refleja acá y en Mi Bodega. */
  const [guardando, setGuardando] = useState(false);
  const cambiar = async (cambio) => {
    const nuevo = await updateWine(id, cambio);
    if (!reemplazarVinoEnBodega(nuevo)) limpiarCacheDeBodega();
    setWine((w) => conservarFoto(nuevo, w));
  };

  const alternarFavorito = async () => {
    if (guardando) return;
    setGuardando(true);
    try {
      const quitando = wine.favorite === true;
      await cambiar({ favorite: !quitando });
      const sinLugar = quitando && !(Number(wine.quantity) > 0) && wine.tasted !== true;
      showSuccess(
        !quitando
          ? "Marcado como favorito"
          : sinLugar
            ? `Quitado de Favoritos · sigue en «${dondeQueda({ ...wine, favorite: false })}»`
            : "Quitado de Favoritos"
      );
    } catch {
      showError("No se pudo completar la acción. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  /** Dice si ya lo tomaste alguna vez. No toca el stock ni las tomas registradas. */
  const alternarTomado = async () => {
    if (guardando) return;
    setGuardando(true);
    const sacando = wine.tasted === true;
    try {
      await cambiar({ tasted: !sacando });
      if (!sacando) {
        showSuccess("Marcado como tomado");
        return;
      }
      const sinBotellas = !(Number(wine.quantity) > 0);
      const toastId = addToast(
        sinBotellas
          ? `Lo sacaste de Tomados · sigue en «${dondeQueda({ ...wine, tasted: false })}»`
          : "Lo sacaste de Tomados",
        "success",
        8000,
        {
          label: "Deshacer",
          onClick: async () => {
            removeToast(toastId);
            try {
              await cambiar({ tasted: true });
              showSuccess("Vuelve a estar en Tomados");
            } catch {
              showError("No se pudo deshacer");
            }
          },
        }
      );
    } catch {
      showError("No se pudo completar la acción. Probá de nuevo.");
    } finally {
      setGuardando(false);
    }
  };

  /** Una opción del menú ⋯: cierra la hoja y hace lo suyo. */
  const desdeMenu = (accion) => () => {
    setHoja(null);
    accion();
  };

  const startEditing = () => {
    setDraft({
      name: wine.name || "",
      winery: wine.winery || "",
      region: wine.region || "",
      varietal: wine.varietal || "",
      vintage: wine.vintage || "",
      type: wine.type || "unknown",
      notes: wine.notes || "",
      image: wine.image || "",
      cellarLocation: wine.cellar?.location || "",
      cellarShelf: wine.cellar?.shelf || "",
      drinkFrom: wine.cellar?.drinkFrom || "",
      drinkUntil: wine.cellar?.drinkUntil || "",
      price: ultimoPrecio(wine) || "",
      store: wine.purchase?.store || "",
      purchasedAt: fechaDeCompra(wine),
    });
    setEditing(true);
  };

  const updateDraftField = (field, value) => setDraft((prev) => ({ ...prev, [field]: value }));

  const handleSaveEdit = async () => {
    if (!draft.name.trim()) {
      showError("El nombre no puede estar vacío");
      return;
    }

    setSaving(true);
    try {
      const updated = await updateWine(id, {
        name: draft.name.trim(),
        winery: draft.winery.trim(),
        region: draft.region.trim(),
        varietal: draft.varietal.trim(),
        vintage: leerCosecha(draft),
        type: draft.type,
        notes: draft.notes.trim(),
        // La foto viaja siempre (aunque sea ""), porque el vacío también es una
        // decisión: es "sacale la que tiene". El server distingue "" de que el
        // campo no venga.
        image: draft.image || "",
        // Un campo vaciado viaja como "" y no como undefined: JSON.stringify omite el undefined, el servidor
        // entendía «no tocar» y la ficha decía «Cambios guardados» con el valor viejo todavía puesto.
        cellarLocation: draft.cellarLocation?.trim() || "",
        cellarShelf: draft.cellarShelf?.trim() || "",
        drinkFrom: draft.drinkFrom ? parseInt(draft.drinkFrom) : "",
        drinkUntil: draft.drinkUntil ? parseInt(draft.drinkUntil) : "",
        // Se corrige el precio que se ve: el de la última recompra, si lo hay, o el del vino.
        [recompraConPrecio(wine) ? "precioUltimaCompra" : "price"]: draft.price !== "" && draft.price !== undefined ? parseFloat(draft.price) : "",
        store: draft.store?.trim() || "",
        // Sólo si se tocó: una fecha vieja imposible (año 0202) no puede trabar la edición de otro campo.
        purchasedAt: draft.purchasedAt === fechaDeCompra(wine) ? undefined : draft.purchasedAt || "",
      });
      limpiarCacheDeBodega();
      setWine(updated);
      setEditing(false);
      showSuccess("Cambios guardados");
    } catch (err) {
      showError(mensajeDelServidor(err, "No se pudieron guardar los cambios"));
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    setShowDeleteConfirm(false);
    try {
      const borrado = wine;
      let restaurando = false;
      await deleteWine(id);
      limpiarCacheDeBodega();
      // Igual que al borrar desde la lista: unos segundos para arrepentirse.
      const toastId = addToast(
        `"${wineDisplayName(borrado)}" eliminado de ${nuncaEstuvoEnTuCava(borrado) ? "Tomados" : "tu bodega"}`,
        "success",
        8000,
        {
          label: "Deshacer",
          onClick: async () => {
            removeToast(toastId);
            // Un segundo toque sumaría las botellas otra vez.
            if (restaurando) return;
            restaurando = true;
            try {
              const { wine: vuelto } = await createWine(payloadParaRestaurar(borrado));
              if (!insertarVinoEnBodega(vuelto)) limpiarCacheDeBodega();
              showSuccess(`"${wineDisplayName(borrado)}" restaurado`);
            } catch {
              showError("No se pudo restaurar el vino");
            }
          },
        }
      );
      navigate("/bodega");
    } catch {
      showError("No se pudo eliminar el vino");
    }
  };

  const nuevoMomento = () => {
    // Si había quedado una edición a medias, el formulario nuevo no la hereda.
    setMomentDraft((d) => (d._id ? EMPTY_MOMENT : d));
    setShowMomentForm(true);
  };

  const editarMomento = (moment) => {
    const campos = Object.keys(EMPTY_MOMENT).map((campo) => [campo, moment[campo] || EMPTY_MOMENT[campo]]);
    setMomentDraft({ ...Object.fromEntries(campos), _id: moment._id });
    setShowMomentForm(true);
    irHasta(momentsRef.current, { block: "start" });
  };

  const cerrarMomento = () => {
    setMomentDraft((d) => (d._id ? EMPTY_MOMENT : d));
    setShowMomentForm(false);
  };

  const handleSaveMoment = async (event) => {
    event.preventDefault();
    // Un momento vacío no cuenta nada: se pide al menos un dato o una foto.
    const algo = ["occasion", "companions", "place", "emotion", "foodPairing", "notes"].some(
      (campo) => String(momentDraft[campo] || "").trim() !== ""
    );
    if (!algo && !(momentDraft.photos || []).length) {
      showError("Contanos algo del momento: con quién, dónde o qué sentiste");
      return;
    }
    setSavingMoment(true);
    try {
      const { _id: editando, ...campos } = momentDraft;
      if (editando) await updateWineMoment(editando, campos);
      else await addWineMoment(id, campos);
      limpiarCacheDeBodega();
      showSuccess(editando ? "Cambios guardados" : "Momento agregado");
      setMomentDraft(EMPTY_MOMENT);
      setShowMomentForm(false);
      await Promise.all([loadWine(), loadMoments()]);
    } catch (err) {
      showError(mensajeDelServidor(err, "No se pudo guardar el momento"));
    } finally {
      setSavingMoment(false);
    }
  };

  const borrarMomento = async (moment) => {
    try {
      await deleteWineMoment(moment._id);
      limpiarCacheDeBodega();
      if (momentDraft._id === moment._id) cerrarMomento();
      setMoments((lista) => lista.filter((m) => m._id !== moment._id));
      showSuccess("Momento borrado");
      // Borrarlo puede devolver una toma o el «probado»: la ficha se vuelve a leer.
      await loadWine();
    } catch (err) {
      showError(mensajeDelServidor(err, "No se pudo borrar el momento"));
    }
  };

  /**
   * Un solo camino para las dos puertas de entrada a esto: el botón del
   * encabezado (comparte el vino solo) y el de cada cata (le suma esa cata en
   * particular). El toast de "Generando…" es el mismo acá arriba y no en el
   * hook porque el hook no sabe de toasts —esa decisión es de la pantalla— y
   * los dos botones la necesitan igual: dibujar la ficha espera la imagen de
   * la botella y la tipografía, así que nunca es instantáneo.
   */
  const shareAsCard = async (moment = null) => {
    const toastId = addToast("Generando imagen…", "info", 20000);
    try {
      const resultado = await shareCard(wine, moment);
      removeToast(toastId);
      if (resultado === "downloaded") showSuccess("Imagen descargada");
      else if (resultado === "error") showError("No se pudo generar la imagen para compartir");
    } catch {
      removeToast(toastId);
      showError("No se pudo generar la imagen para compartir");
    }
  };


  if (loading) {
    return (
      <div className="wine-detail-page">
        <LoadingSkeleton type="detail" />
      </div>
    );
  }

  // Fallo de carga ≠ vino inexistente: acá ofrecemos reintentar.
  if (loadFailed) {
    return (
      <div className="wine-detail-page">
        <ErrorState
          title="No se pudo cargar el vino"
          hint="Puede ser tu conexión. El vino sigue en tu bodega."
          onRetry={loadWine}
        />
      </div>
    );
  }

  if (notFound || !wine) {
    return (
      <div className="wine-detail-page">
        <EmptyState
          illustration="cava"
          title="Este vino ya no está en tu bodega"
          hint="Puede que ya lo hayas eliminado de tu bodega."
          actionLabel="Volver a mi bodega"
          onAction={() => navigate("/bodega")}
        />
      </div>
    );
  }

  // Lo tomaste afuera: nunca hubo una botella en tu casa, así que nada puede hablar de "volver" a comprarlo.
  const noEsTuyo = nuncaEstuvoEnTuCava(wine);

  const cantidad = Number(wine.quantity) || 0;

  return (
    <div className="wine-detail-page">
      {!editing && (
        <EnLaBarra>
          <button
            type="button"
            className={`app-topbar__nav-btn ficha-corazon ${wine.favorite ? "is-on" : ""}`.trim()}
            onClick={alternarFavorito}
            aria-pressed={wine.favorite === true}
            aria-label={wine.favorite ? "Quitar de favoritos" : "Marcar como favorito"}
          >
            <Icon name="heart" filled={wine.favorite === true} size={22} strokeWidth="1.75" />
          </button>
          <button
            type="button"
            className="app-topbar__nav-btn"
            onClick={() => shareAsCard()}
            disabled={sharingCard}
            aria-label="Compartir vino como imagen"
          >
            <Icon name="share" size={22} strokeWidth="1.75" />
          </button>
          <button
            type="button"
            className="app-topbar__nav-btn"
            onClick={() => setHoja("menu")}
            aria-haspopup="dialog"
            aria-label="Más acciones"
          >
            <Icon name="more" size={22} strokeWidth="1.75" />
          </button>
        </EnLaBarra>
      )}

      <WineDetailHero wine={wine} onAmpliar={setLightbox} />

      <div className="wine-detail-body">
        {editing ? (
          <WineDetailEditor
            draft={draft}
            updateDraftField={updateDraftField}
            saving={saving}
            handleSaveEdit={handleSaveEdit}
            setEditing={setEditing}
          />
        ) : (
          <>
            <WineTitulo wine={wine} />
            <OpinionEstrellas opinion={opinion} cuando={cuandoTomado(wine)} />

            {/* Una acción primaria, según haya o no botellas. La cantidad abre la misma hoja que en Mi Bodega. */}
            <div className="ficha-accion">
              {cantidad > 0 ? (
                <>
                  <button type="button" className="btn btn--primary btn--lg" disabled={pending} onClick={() => stock.tomar(wine)}>
                    Tomé una
                  </button>
                  <button
                    type="button"
                    className="ficha-cantidad"
                    disabled={pending}
                    onClick={() => setHoja("stock")}
                    aria-haspopup="dialog"
                    aria-label={`${cantidad === 1 ? "1 botella" : `${cantidad} botellas`}: corregir cantidad`}
                  >
                    {cantidad}
                  </button>
                </>
              ) : (
                <button type="button" className="btn btn--primary btn--lg" disabled={pending} onClick={() => setHoja("comprar")}>
                  {noEsTuyo ? "Lo compré" : "Volví a comprarlo"}
                </button>
              )}
            </div>

            {/* El dato curioso del vino recién guardado: una sola vez, y sólo si la IA tenía uno. */}
            {recienAgregado && aiInfo?.funFact && (
              <div className="ficha-dato">
                <p className="ficha-texto">{aiInfo.funFact}</p>
                <button type="button" className="app-topbar__nav-btn" onClick={() => setRecienAgregado(false)} aria-label="Cerrar">
                  <Icon name="x" size={18} />
                </button>
              </div>
            )}

            <WineAbout
              loading={aiLoading}
              failed={aiFailed}
              info={aiInfo}
              onRetry={() => loadDescription(true)}
              wine={wine}
            />

            <div className="ficha-enlaces">
              <WineMoments
                ref={momentsRef}
                moments={moments}
                momentsLoading={momentsLoading}
                momentsFailed={momentsFailed}
                loadMoments={loadMoments}
                showMomentForm={showMomentForm}
                onNew={nuevoMomento}
                onCancel={cerrarMomento}
                onEdit={editarMomento}
                onDelete={borrarMomento}
                momentDraft={momentDraft}
                setMomentDraft={setMomentDraft}
                handleSaveMoment={handleSaveMoment}
                savingMoment={savingMoment}
                shareAsCard={shareAsCard}
                sharingCard={sharingCard}
                setLightbox={setLightbox}
                showError={showError}
              />
              <OpinionResena opinion={opinion} />
              <WineMusic wine={wine} info={aiInfo} plan={planElegido} />
              <WinePlan wine={wine} info={aiInfo} onPlanChange={setPlanElegido} />
              <WinePrecio wine={wine} pagaste={ultimoPrecio(wine)} />
              <WineReviews name={wine.name} winery={wine.winery} varietal={wine.varietal} />
            </div>

            <WineIdentity
              wine={wine}
              onEdit={startEditing}
              extra={[
                { rotulo: "Lugar", valor: [wine.cellar?.location, wine.cellar?.shelf].filter(Boolean).join(" · ") },
                { rotulo: "Pagaste", valor: ultimoPrecio(wine) > 0 ? `$${ultimoPrecio(wine).toLocaleString("es-AR")}` : "" },
                { rotulo: "Tienda", valor: wine.purchase?.store },
                { rotulo: "Notas", valor: wine.notes },
              ]}
            />
          </>
        )}
      </div>

      {lightbox && (
        <PhotoLightbox
          src={lightbox.src}
          alt={lightbox.alt}
          caption={lightbox.caption}
          onClose={() => setLightbox(null)}
        />
      )}

      <ConfirmModal
        isOpen={showDeleteConfirm}
        title="¿Eliminar vino?"
        // De dónde se va y qué se queda, con los momentos contados.
        message={
          moments.length > 0
            ? `Se quita "${wineDisplayName(wine)}" de ${noEsTuyo ? "Tomados" : "tu bodega"}. ${
                moments.length === 1
                  ? "El momento que escribiste queda"
                  : `Los ${moments.length} momentos que escribiste quedan`
              } en tu diario, y el vino sigue existiendo en el catálogo de Rincones.`
            : `Se quita "${wineDisplayName(wine)}" de ${
                noEsTuyo ? "Tomados" : "tu bodega"
              }. El vino sigue existiendo en el catálogo de Rincones.`
        }
        confirmText="Eliminar"
        cancelText="Cancelar"
        isDangerous
        onConfirm={handleDelete}
        onCancel={() => setShowDeleteConfirm(false)}
      />

      <ConfirmModal
        isOpen={confirmarSacar}
        title="¿Sacarlo de Tomados?"
        message={mensajeConfirmarSacar(wine)}
        confirmText="Sacarlo"
        cancelText="Dejarlo"
        // El foco arranca en «Dejarlo»: un Enter reflejo no puede sacar el vino.
        isDangerous
        onConfirm={() => {
          setConfirmarSacar(false);
          alternarTomado();
        }}
        onCancel={() => setConfirmarSacar(false)}
      />

      {hoja === "stock" && (
        <StockSheet
          key={wine.quantity}
          wine={wine}
          guardando={pending}
          onTomar={() => cerrarSi(stock.tomar(wine))}
          onCorregir={(total) => cerrarSi(stock.corregir(wine, total))}
          onClose={() => setHoja(null)}
        />
      )}
      {hoja === "comprar" && (
        <ComprarSheet
          wine={wine}
          guardando={pending}
          onComprar={(compra) => cerrarSi(stock.comprar(wine, compra))}
          onClose={() => setHoja(null)}
        />
      )}
      {hoja === "puntuar" && <HojaDeEstrellas wine={wine} opinion={opinion} onClose={() => setHoja(null)} />}
      {hoja === "menu" && (
        <BottomSheet isOpen corta onClose={() => setHoja(null)} title={wineDisplayName(wine)}>
          <button type="button" className="sheet-accion" onClick={desdeMenu(startEditing)}>
            Editar
          </button>
          {cantidad > 0 && (
            <button type="button" className="sheet-accion" onClick={() => setHoja("comprar")}>
              Compré más
            </button>
          )}
          <button
            type="button"
            className="sheet-accion"
            onClick={desdeMenu(() => (requiereConfirmarSacar(wine) ? setConfirmarSacar(true) : alternarTomado()))}
          >
            {wine.tasted ? "Sacar de Tomados" : "Marcar como tomado"}
          </button>
          <button
            type="button"
            className="sheet-accion sheet-accion--peligro"
            onClick={desdeMenu(() => setShowDeleteConfirm(true))}
          >
            Eliminar
          </button>
        </BottomSheet>
      )}
    </div>
  );
}
