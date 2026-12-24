import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useWishlist } from "../hooks/useWishlist";
import { useToast } from "../context/ToastContext";
import { searchWines, getWineRecipe } from "../services/wineSearchApi";
import { getSuggestedWines } from "../services/wineApi";
import {
  preguntarAlSommelier,
  mensajeDeError,
  traerConversacion,
  enviarFeedback,
} from "../services/sommelierApi";
import { resolveFood } from "../data/foodSynonyms";
import { wineKey } from "../utils/text";
import Icon from "../components/Icon";
import { recorteDeVinos } from "../utils/recorteDeVinos";
import SommelierChats from "../components/SommelierChats";
import RespuestaAcciones from "../components/RespuestaAcciones";
import { TopbarContext } from "../context/TopbarContext";
import { useWineStats } from "../hooks/useWineStats";
import { ALTO_FOTO, fotoUrl } from "../utils/fotoUrl";
import { sugerenciasDeArranque } from "../utils/atajosDeArranque";
import { useMediaQuery } from "../hooks/useMediaQuery";
import Fila from "../components/Fila";
import Puntaje from "../components/Puntaje";
import { preguntarEnVivo, SinStreaming } from "../services/sommelierStream";
import { leerSesion, guardarSesion } from "../utils/sesionSommelier";
import { irHasta } from "../utils/scroll";
import { vinosMostrados } from "../utils/turnosSommelier";
import WinePhoto from "../components/WinePhoto";
import WineRecipeSheet from "../components/WineRecipeSheet";
import { FOOD_PAIRINGS } from "../data/wineReference";
import { tapHaptic } from "../utils/haptics";
import { lineaDeServicio } from "../utils/servicio";
import { dayPart } from "../utils/momentCopy";
import { trackEvent } from "../services/analyticsApi";
import "./SuggestionsPage.css";

/**
 * El Sommelier: una conversación. La respuesta va como texto de la app y sólo lo que escribe la persona lleva globo.
 *
 * El texto y los vinos de tu bodega los elige el modelo en el server (services/sommelier.service.js). "Recomendados"
 * sale del catálogo, buscado acá con la comida que reconoce la tabla local: no gasta cuota.
 */

/** El renglón de apoyo de un vino: bodega, uva y cosecha. */
const renglonDeVino = (w) => [w.winery, w.varietal, w.vintage].filter(Boolean).join(" · ");

let contador = 0;
const nuevoId = () => `m${(contador += 1)}`;

/** Alto máximo del campo antes de que scrollee adentro — unas 5-6 líneas. Sin
 * tope, escribir un párrafo entero empujaría el compositor (y con él, media
 * conversación) fuera de la pantalla. */
const ALTO_MAX_INPUT = 120;

/** Cuánto tarda en dejar de creerse "rápido" y empezar a necesitar una
 * segunda frase que diga "seguís ahí". Ver el comentario grande sobre
 * TIMEOUT_MS/BUDGET_MS en sommelier.service.js: el modelo puede tardar hasta
 * ~10s en el peor caso (dos intentos completos), y "Buscando…" quieto todo
 * ese tiempo empieza a leerse como colgado antes de que en verdad lo esté. */
const PENSANDO_LARGO_MS = 4000;

/**
 * ── LA CONVERSACIÓN SOBREVIVE A CAMBIAR DE PESTAÑA ───────────────────────────
 *
 * Antes vivía sólo en memoria del componente: tocar "Mi Bodega" para mirar
 * algo y volver a Sommelier —React desmonta la pantalla al salir— dejaba la
 * charla en cero, como si nunca hubiera pasado. Ningún chat de verdad hace
 * eso (ver el comentario grande de más arriba sobre por qué ésta se pensó
 * para sentirse como uno), así que era un hueco, no una decisión.
 *
 * `sessionStorage` y no `localStorage`: dura mientras la PESTAÑA sigue
 * abierta, no para siempre. Volver dentro de la sesión encuentra la charla
 * donde quedó; cerrar el navegador y volver otro día encuentra la pantalla
 * de arranque de siempre, no una conversación de hace una semana.
 *
 * Por usuario (la clave incluye el id): en una compu compartida, la sesión
 * de una persona no puede heredar la charla de la anterior.
 */
/* Qué se guarda y cómo se lee vive en utils/sesionSommelier.js. Se guardan los
   mensajes Y el id de la conversación del historial, juntos: sin el id, volver a
   la pantalla restauraba el hilo y la pregunta siguiente abría una conversación
   nueva. */

export default function SuggestionsPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const { addWish } = useWishlist();
  const { showError, showSuccess } = useToast();
  // Las acciones de la charla viven en la barra superior (ver context/TopbarContext.js).
  const { izquierda: barraIzq, derecha: barraDer } = useContext(TopbarContext);

  const [mensajes, setMensajes] = useState(() => {
    const previos = leerSesion(user?.id).mensajes;
    // El contador de ids es del módulo, no del componente (sobrevive a
    // remontar la pantalla dentro de la misma pestaña). Si se restauran
    // mensajes con ids "m7", el próximo tiene que seguir en "m8", no volver
    // a "m1" y chocar con uno que ya existe en la lista restaurada.
    const maxId = previos.reduce((max, m) => {
      const n = Number(String(m.id || "").replace(/^m/, ""));
      return Number.isFinite(n) ? Math.max(max, n) : max;
    }, 0);
    contador = Math.max(contador, maxId);
    return previos;
  });
  const [texto, setTexto] = useState("");

  // Se sortean una vez por visita. "Comprar" va primero si no hay botellas: por eso se espera a saberlo.
  const { stats, loading: statsCargando } = useWineStats();
  const [azarDeLaVisita] = useState(() => Math.random());
  const sinStock = Boolean(stats) && !(stats.totals?.bottles > 0);
  const sugerencias = useMemo(
    () => sugerenciasDeArranque({ sinStock, semilla: azarDeLaVisita }),
    [sinStock, azarDeLaVisita]
  );
  const escritorio = useMediaQuery("(min-width: 1024px)");
  const tituloDeHoy = (() => {
    const parte = dayPart();
    if (parte === "mediodia") return "¿Qué hay para almorzar?";
    if (parte === "noche" || parte === "madrugada") return "¿Qué hay para cenar?";
    return "¿Qué vas a comer?";
  })();
  /* La columna de conversaciones de escritorio se puede esconder (en el teléfono es un cajón y ya se cierra). Se
     recuerda entre visitas: quien la esconde no quiere volver a esconderla cada vez. */
  const [chatsOcultos, setChatsOcultos] = useState(() => {
    try {
      return window.localStorage.getItem("rincones:somm-chats-ocultos") === "1";
    } catch {
      return false;
    }
  });
  const alternarChats = (ocultar) => {
    setChatsOcultos(ocultar);
    try {
      window.localStorage.setItem("rincones:somm-chats-ocultos", ocultar ? "1" : "0");
    } catch {
      /* Sin almacenamiento sólo se pierde el recuerdo. */
    }
  };
  const [pensando, setPensando] = useState(false);
  /* El archivo de charlas: la hoja abierta o cerrada, y a qué conversación
     guardada pertenece la de ahora. `null` significa "todavía no se guardó
     ninguna": la crea el server con la primera pregunta y devuelve su id. */
  const [historialAbierto, setHistorialAbierto] = useState(false);
  // El id vuelve junto con los mensajes (ver utils/sesionSommelier.js).
  const [conversacionId, setConversacionId] = useState(() => leerSesion(user?.id).conversacionId);
  // Segunda frase de "pensando", sólo si de verdad se hace largo. Ver
  // PENSANDO_LARGO_MS.
  const [pensandoLargo, setPensandoLargo] = useState(false);
  const [addingId, setAddingId] = useState(null);
  const [addedIds, setAddedIds] = useState(() => new Set());
  // Respuestas cuyas listas de vinos se abrieron completas (ver `recorteDeVinos`).
  const [verTodos, setVerTodos] = useState(() => new Set());

  // La receta: qué mensaje la está pidiendo, cuál falló, y cuál tiene la
  // hoja abierta. Un vino por vez (como en WinePlan) — no hace falta más:
  // nadie pide dos recetas a la vez en la misma conversación.
  const [recetaLoadingId, setRecetaLoadingId] = useState(null);
  const [recetaFailedId, setRecetaFailedId] = useState(null);
  const [recetaAbiertaId, setRecetaAbiertaId] = useState(null);

  const finRef = useRef(null);
  const raizRef = useRef(null);
  // Cancela la respuesta en vivo si la persona se va de la pantalla: se corta la llamada a
  // Gemini en vez de seguir pagando una respuesta que nadie va a leer.
  const cancelarRef = useRef(null);
  const pieRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    if (!pensando) {
      setPensandoLargo(false);
      return undefined;
    }
    const t = setTimeout(() => setPensandoLargo(true), PENSANDO_LARGO_MS);
    return () => clearTimeout(t);
  }, [pensando]);

  /**
   * El campo crece con lo que escribís, hasta ALTO_MAX_INPUT.
   *
   * Antes era un `<input>` de una sola línea: una pregunta de más de un
   * renglón (habituales — "qué maridaje le pongo a un asado de tira con
   * chimichurri picante") se escribía scrolleando horizontalmente ADENTRO
   * del campo, invisible hasta que la releías. Ningún chat de verdad hace
   * eso. Se recalcula en cada cambio de `texto` (no sólo al tipear): así
   * también se achica solo cuando `preguntar` limpia el campo después de
   * enviar, sin tener que llamar esto a mano desde dos lugares distintos.
   */
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    if (!texto) {
      // Sin texto no hace falta medir nada: que la caja vuelva a su alto
      // natural de una sola línea, el que ya pone el CSS solo.
      //
      // Esto además esquiva una carrera real: al montar la pantalla, este
      // efecto corre ANTES de que el navegador termine de aplicar el CSS de
      // esta ruta (es un chunk lazy — ver el comentario sobre AdminLayout.css
      // en otra pantalla, mismo tipo de problema). Medir en ese instante
      // devuelve el alto de respaldo global (120px, `textarea` en App.css) en
      // vez del real, y como el efecto sólo vuelve a correr cuando CAMBIA el
      // texto, ese 120 de más quedaba pegado para siempre en un campo vacío.
      // Reproducido en vivo: recién cargada la pantalla, el campo nacía alto
      // como si tuviera cuatro renglones adentro sin una letra escrita.
      el.style.height = "";
      return;
    }
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, ALTO_MAX_INPUT)}px`;
  }, [texto]);

  /**
   * La conversación se sigue sola hacia abajo.
   *
   * Sin esto, la respuesta aparece fuera de la pantalla y hay que scrollear
   * para descubrir que llegó: la app parece no haber hecho nada. `end` y no
   * `center` para no dejar la última línea flotando en el medio.
   */
  useEffect(() => {
    irHasta(finRef.current, { block: "end" });
  }, [mensajes, pensando]);

  // Se guarda en cada cambio, no sólo al salir: si se cierra la pestaña de
  // golpe (o el navegador se cae), la conversación que se guardó es la que
  // había hasta el último mensaje, no la de la última vez que alguien
  // recordó guardarla.
  useEffect(() => {
    // Un mensaje a medio escribir no se guarda: al volver se vería una respuesta cortada.
    guardarSesion(user?.id, { mensajes: mensajes.filter((m) => !m.escribiendo), conversacionId });
  }, [mensajes, conversacionId, user?.id]);

  /* El alto REAL del compositor, para reservar ese lugar al final de la lista. El
     compositor es fijo y crece: con la fila de repreguntas mide ~135px y sin ella
     ~83. Un margen fijo alcanzaba para uno y dejaba el último mensaje tapado en
     el otro. Se mide y se publica como `--somm-pie`; el CSS hace la cuenta. */
  useEffect(() => {
    const pie = pieRef.current;
    const raiz = raizRef.current;
    if (!pie || !raiz || typeof ResizeObserver === "undefined") return undefined;
    const medir = () => raiz.style.setProperty("--somm-pie", `${pie.offsetHeight}px`);
    medir();
    const observador = new ResizeObserver(medir);
    observador.observe(pie);
    return () => observador.disconnect();
  }, []);

  useEffect(() => () => cancelarRef.current?.abort(), []);

  const openCatalog = (wine) => navigate("/descubrir/vino", { state: { wine } });

  /**
   * Los vinos del catálogo que pegan con la comida de la pregunta.
   *
   * Es la parte que NO cuesta cuota: la comida la reconoce una tabla local y la
   * búsqueda pega contra el catálogo curado. Sirve para lo que el modelo no
   * puede resolver —recomendarte algo que no tenés— y para que la respuesta no
   * se quede en tres frases cuando tu bodega no tiene nada que vaya.
   */
  const buscarParaDescubrir = useCallback(async (food) => {
    const varietals = [...new Set(FOOD_PAIRINGS[food]?.varietals || [])].slice(0, 3);
    if (varietals.length === 0) return [];

    const batches = await Promise.all(varietals.map((q) => searchWines(q).catch(() => [])));

    // El mismo veto de tipo que aplica el server sobre tu bodega: si la comida
    // define tipos, el vino tiene que ser de alguno. Sin esto, buscar "Malbec"
    // para un asado devuelve también los Malbec BLANCOS. Los de tipo
    // desconocido pasan: no sabemos que estén mal.
    const tiposOk = FOOD_PAIRINGS[food]?.types || [];
    // Para descubrir es lo que no tenés: fuera todo lo que ya está en tu bodega (`owned` lo marca el servidor).
    const sirve = (w) =>
      !w.owned && (tiposOk.length === 0 || !w.type || w.type === "unknown" || tiposOk.includes(w.type));

    const vistos = new Set();
    const mezcla = [];
    // Se intercalan los varietales para no llenar la lista con uno solo, y se
    // recorre más hondo que los 4 que se muestran porque el veto descarta.
    for (let i = 0; i < 6; i += 1) {
      for (const batch of batches) {
        const wine = batch[i];
        if (!wine || vistos.has(wine.id) || !sirve(wine)) continue;
        vistos.add(wine.id);
        mezcla.push(wine);
      }
    }
    // Se devuelve de más: quién queda afuera por "esto ya lo tenés" se decide
    // recién cuando se sabe qué eligió el modelo de tu bodega, y eso pasa
    // después — esta búsqueda arranca en paralelo, antes de saberlo.
    return mezcla.slice(0, 10);
  }, []);

  const preguntar = useCallback(
    async (pregunta, opciones = {}) => {
      const limpia = pregunta.trim();
      if (limpia.length < 3 || pensando) return;

      /* "Otra opción": en vez de agregar un turno, REEMPLAZA la última respuesta en su
         lugar. La pregunta no se repite en pantalla y el modelo recibe la respuesta
         anterior para no volver a darla. Forma: { evitar, reemplazaId, reemplazaMensajeId }. */
      const regenerar = opciones.regenerar || null;

      tapHaptic();
      setTexto("");
      setPensando(true);

      // El historial que viaja son los mensajes que YA estaban: el nuevo va
      // aparte, como la pregunta. Se arma antes de tocar el estado para no
      // depender de que React haya aplicado el `set` de arriba.
      const iReemplazo = regenerar ? mensajes.findIndex((m) => m.id === regenerar.reemplazaId) : -1;
      const base = iReemplazo > 0 ? mensajes.slice(0, iReemplazo - 1) : mensajes;
      const previos = base
        .filter((m) => !m.error)
        .map((m) => {
          // Las tarjetas viajan con el turno: «¿cómo lo tomo?» se refiere a ellas, y el texto a veces no las nombra.
          const vinos = m.role === "user" ? [] : vinosMostrados(m);
          const turno = { role: m.role === "user" ? "user" : "assistant", text: m.text };
          return vinos.length ? { ...turno, wines: vinos } : turno;
        });

      if (regenerar) {
        // La respuesta vieja queda a la vista, atenuada, hasta que llegue la nueva.
        setMensajes((prev) =>
          prev.map((m) => (m.id === regenerar.reemplazaId ? { ...m, regenerando: true } : m))
        );
      } else {
        setMensajes((prev) => [
          ...prev,
          {
            id: nuevoId(),
            role: "user",
            text: limpia,
          },
        ]);
      }

      /**
       * ── LAS TRES CONSULTAS ARRANCAN JUNTAS ────────────────────────────────
       *
       * La comida la reconoce una tabla local, así que se sabe ANTES de hablar
       * con nadie si esta pregunta es de maridaje. Y si lo es, las búsquedas de
       * vinos no dependen de lo que conteste el modelo: dependen del plato.
       *
       * Encadenadas —esperar la respuesta y recién ahí buscar— la pantalla
       * tardaba lo que tardan las dos cosas sumadas. Lanzadas juntas tarda lo
       * que tarda la más lenta, que es siempre el modelo.
       */
      const comida = resolveFood(limpia);
      const pDescubrir = comida ? buscarParaDescubrir(comida.food).catch(() => []) : null;
      /**
       * El recomendador de siempre, como red.
       *
       * Ordena TU bodega para esa comida sin gastar cuota y sin depender de
       * nadie: la regla está escrita (ver recommendations.service.js) y anda
       * igual con Gemini caído o sin cupo. Se usa sólo si el modelo no eligió
       * ninguna botella, así el texto y las tarjetas nunca se contradicen.
       */
      const pBodega = comida ? getSuggestedWines({ food: comida.food }).catch(() => []) : null;

      /* ── LA RESPUESTA ESCRIBIÉNDOSE ───────────────────────────────────────────
         Una pregunta común se transmite: el texto aparece a medida que se genera, en un
         mensaje provisorio (`escribiendo`) que al llegar el final se reemplaza por el
         mensaje completo, con los vinos y las repreguntas. Si el streaming no se puede
         (el navegador, la red, un intermediario, la sesión vencida), se vuelve a la vía
         de siempre sin que la persona lo note. La foto y "otra opción" no se transmiten. */
      let idEnVivo = null;
      const consultarEnVivo = async () => {
        cancelarRef.current?.abort();
        const cancelar = new AbortController();
        cancelarRef.current = cancelar;
        try {
          return await preguntarEnVivo(limpia, previos, conversacionId, {
            signal: cancelar.signal,
            onTexto: (delta) => {
              if (!idEnVivo) {
                idEnVivo = nuevoId();
                const id = idEnVivo;
                setMensajes((prev) => [
                  ...prev,
                  { id, role: "guia", text: delta, escribiendo: true, wines: [], descubrir: [], followups: [] },
                ]);
              } else {
                const id = idEnVivo;
                setMensajes((prev) => prev.map((m) => (m.id === id ? { ...m, text: m.text + delta } : m)));
              }
            },
          });
        } catch (error) {
          if (!(error instanceof SinStreaming)) throw error;
          // Se saca lo provisorio (si lo hubo) y se repite por la vía normal.
          if (idEnVivo) {
            const id = idEnVivo;
            idEnVivo = null;
            setMensajes((prev) => prev.filter((m) => m.id !== id));
          }
          return preguntarAlSommelier(limpia, previos, conversacionId);
        }
      };

      try {
        const data = regenerar
          ? await preguntarAlSommelier(limpia, previos, conversacionId, {
              regenerar: true,
              evitar: regenerar.evitar,
              reemplazaMensajeId: regenerar.reemplazaMensajeId,
            })
          : await consultarEnVivo();
        if (!data) throw new Error("sin respuesta");
        /* La primera pregunta crea la conversación del lado del server y su id
           vuelve acá, para que la siguiente se agregue a la misma en vez de
           abrir otra. Si el guardado falló, viene null y la charla sigue
           andando igual: el historial es lo accesorio. */
        if (data.conversationId) setConversacionId(data.conversationId);

        /**
         * El texto se pinta APENAS LLEGA, sin esperar a los vinos.
         *
         * Es lo que más cambia la sensación de velocidad: la respuesta es lo
         * que la persona vino a leer, y hacerla esperar a dos búsquedas de
         * catálogo que van abajo del texto es cobrarle a lo importante el
         * tiempo de lo accesorio. Las tarjetas aparecen solas un momento
         * después, debajo de algo que ya se está leyendo.
         */
        const id = idEnVivo || nuevoId();
        const nueva = {
            id,
            role: "guia",
            // El id del mensaje en el historial y el pulgar de la persona (ver
            // RespuestaAcciones.jsx). Sin historial guardado no hay a qué apuntar.
            mensajeId: data.mensajeId || null,
            feedback: null,
            text: data.answer,
            wines: data.wines || [],
            descubrir: [],
            // Reserva el lugar del cargando sólo si de verdad va a haber algo.
            buscandoVinos: Boolean(comida) && !data.offTopic,
            // Las repreguntas que el modelo propone para ESTA respuesta. Se
            // guardan en el mensaje (no aparte) para que sigan siendo las
            // correctas si se restaura la charla desde sessionStorage.
            followups: data.followups || [],
            sinAlternativa: Boolean(data.sinAlternativa),
            // A qué vino/estilo referirle la receta, si el modelo detectó que
            // la persona busca un plato concreto (ver "recipeFor" en
            // sommelier.service.js). La receta en sí NO viaja acá — se pide
            // aparte, sólo si se toca el botón (ver pedirReceta más abajo).
            recipeWine: data.recipeWine || null,
        };
        setMensajes((prev) => {
          if (regenerar) return prev.map((m) => (m.id === regenerar.reemplazaId ? nueva : m));
          // Si se venía escribiendo, el mensaje completo ocupa ese mismo lugar.
          if (idEnVivo) return prev.map((m) => (m.id === idEnVivo ? nueva : m));
          return [...prev, nueva];
        });
        // Se apaga acá y no al final: con el texto en pantalla ya no hay nada
        // que esperar para volver a preguntar, y dejar el campo bloqueado
        // mientras cargan unas tarjetas de abajo sería cobrarle a la persona el
        // tiempo de algo que ni siquiera está mirando.
        setPensando(false);
        trackEvent("sommelier_ask", { conVinos: (data.wines || []).length > 0 });

        if (comida && !data.offTopic) {
          const [catalogo, respaldo] = await Promise.all([pDescubrir, pBodega]);
          const deTuBodega = (data.wines || []).length > 0 ? data.wines : respaldo;
          // "Para descubrir" es justamente lo que NO tenés: repetir acá un vino
          // que ya está arriba es decir dos veces lo mismo. Recién ahora se
          // sabe cuáles son, porque la búsqueda salió antes que la respuesta.
          const mios = new Set(deTuBodega.map(wineKey));
          // Sólo con foto: una sugerencia sin foto de botella no se muestra.
          const descubrir = catalogo
            .filter((w) => !mios.has(wineKey(w)) && typeof w.image === "string" && w.image.trim() !== "" && !w.image.startsWith("data:"))
            .slice(0, 4);

          setMensajes((prev) =>
            prev.map((m) =>
              m.id === id ? { ...m, wines: deTuBodega, descubrir, buscandoVinos: false } : m
            )
          );
        }
      } catch (error) {
        // La persona se fue de la pantalla: no hay nada que mostrar.
        if (error?.name === "AbortError") return;
        // Si se venía escribiendo, el texto a medias se saca: o hay respuesta o hay error.
        if (idEnVivo) {
          const id = idEnVivo;
          setMensajes((prev) => prev.filter((m) => m.id !== id));
        }
        // El error va COMO MENSAJE y no como un aviso que se va solo: es la
        // respuesta a lo que la persona acaba de preguntar, y tiene que quedar
        // en el lugar donde quedó la pregunta. Un toast dejaría la
        // conversación con una pregunta sin nada abajo.
        //
        // Guarda la pregunta original (`retry`) para que el botón de abajo
        // pueda reintentarla sin que la persona tenga que escribirla de
        // nuevo — perder lo que ya escribiste es el doble de trabajo por el
        // mismo error, y encima el más probable de todos (Gemini colgado un
        // instante, no un problema de la persona).
        //
        // EXCEPTO cuando el error es "llegaste al límite" (429): ahí
        // reintentar no cambia nada — el límite sigue puesto, así que el
        // botón fallaría otra vez en el acto. Ofrecerlo igual sería prometer
        // una salida que no existe.
        if (regenerar) {
          // La respuesta anterior sigue valiendo: se la restaura y se avisa aparte.
          setMensajes((prev) =>
            prev.map((m) => (m.id === regenerar.reemplazaId ? { ...m, regenerando: false } : m))
          );
          showError(mensajeDeError(error));
          return;
        }
        const esLimite = error?.response?.status === 429;
        setMensajes((prev) => [
          ...prev,
          {
            id: nuevoId(),
            role: "guia",
            text: mensajeDeError(error),
            error: true,
            retry: esLimite ? undefined : limpia,
          },
        ]);
      } finally {
        setPensando(false);
      }
    },
    [mensajes, pensando, buscarParaDescubrir, conversacionId, showError]
  );

  /**
   * ── LA PREGUNTA LLEGA DESDE OTRA PANTALLA ───────────────────────────────
   *
   * "Descubrí" tiene su propio buscador, y son dos cosas parecidas pero no
   * iguales: ahí buscás un vino puntual por nombre, bodega o uva contra el
   * catálogo; acá le preguntás algo a alguien. El problema real no es tener
   * los dos —cada uno contesta lo suyo—, es el callejón sin salida: escribir
   * "¿qué tomo con asado?" en el buscador de Descubrí no encuentra ningún
   * vino que se llame así, y hasta ahora ahí se terminaba, sin decir que la
   * misma pregunta SÍ tiene respuesta acá (ver el botón "Preguntale al
   * Sommelier" en el vacío de la búsqueda, en DiscoverPage.jsx).
   *
   * Se dispara sola y no deja el texto esperando en el campo: quien tocó ese
   * botón ya decidió preguntar eso, así que pedirle un segundo toque para
   * enviar lo que ya escribió una vez sería cobrarle el mismo trabajo dos
   * veces. Se limpia el state de navegación enseguida (mismo patrón que
   * `recienAgregado` en WineDetailPage) para que volver con "atrás" o
   * refrescar la pantalla no la reenvíe sola.
   *
   * `yaEnviada` es lo que evita mandarla DOS veces en desarrollo: React
   * StrictMode corre cada efecto de montaje dos veces a propósito, y acá eso
   * no es gratis como en el resto de la app — `navigate` de sobra no hace
   * nada, pero `preguntar` de sobra es una segunda pregunta real, con su
   * propio gasto de cuota. Reproducido en vivo: la misma pregunta llegaba
   * duplicada, con dos respuestas (o dos errores) apiladas.
   */
  const preguntaEnviada = useRef(false);
  useEffect(() => {
    const pregunta = location.state?.pregunta;
    if (!pregunta || preguntaEnviada.current) return;
    preguntaEnviada.current = true;
    navigate(location.pathname, { replace: true, state: {} });
    preguntar(pregunta);
    // Sólo al montar: `preguntar` cambia en cada tecla que se escribe después
    // (depende de `mensajes`), y no hay que volver a correr esto por eso.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * La receta del vino que el modelo detectó en esta respuesta.
   *
   * No se pide sola: generarla es OTRA llamada entera a Gemini (hasta 22s de
   * presupuesto propio — ver suggestRecipe en wineAi.service.js), y meterla
   * adentro del pedido del Sommelier le rompería el suyo (10s, pensado para
   * que la guía se sienta rápida). Se pide aparte, con el mismo endpoint que
   * ya usa la ficha del vino (`/api/catalog/recipe`, ya cacheado por vino +
   * plan), y sólo cuando la persona toca el botón — igual que en `WinePlan`.
   *
   * Un plan fijo ("cena") porque acá no hay selector de plan como en la
   * ficha: es el más neutro de los seis (ver PLANS en wineAi.service.js).
   */
  const pedirReceta = async (m) => {
    if (!m.recipeWine || recetaLoadingId) return;
    if (m.receta) {
      setRecetaAbiertaId(m.id);
      return;
    }

    setRecetaLoadingId(m.id);
    setRecetaFailedId(null);
    try {
      const data = await getWineRecipe(m.recipeWine, "cena");
      if (data) {
        setMensajes((prev) => prev.map((x) => (x.id === m.id ? { ...x, receta: data } : x)));
        setRecetaAbiertaId(m.id);
        trackEvent("sommelier_recipe");
      } else {
        setRecetaFailedId(m.id);
      }
    } catch {
      setRecetaFailedId(m.id);
    } finally {
      setRecetaLoadingId(null);
    }
  };

  /**
   * Las repreguntas de la ÚLTIMA respuesta, no de todas.
   *
   * El modelo las propone en cada turno (ver RESPONSE_SCHEMA en
   * sommelier.service.js), pero antes se descartaban del todo: mostrar la
   * fila que proponía CADA respuesta, una abajo de la otra, era justo lo que
   * se sacó en una vuelta anterior de esta pantalla ("una fila de pastillas
   * nueva debajo de otra que ya se acababa de leer, turno tras turno" — ver
   * el comentario grande más abajo). Acá se resuelve distinto: se muestra
   * SÓLO la fila de la respuesta más reciente, reemplazando a la anterior en
   * el mismo lugar fijo del compositor, no acumulando. Con eso el problema
   * que motivó sacarlas (el amontonamiento) no existe, y lo que costó
   * generar deja de tirarse: el modelo ya las pensaba en cada respuesta, sólo
   * que el cliente las ignoraba.
   */
  const repreguntas = useMemo(() => {
    for (let i = mensajes.length - 1; i >= 0; i -= 1) {
      const m = mensajes[i];
      if (m.role === "guia" && m.followups?.length > 0) return m.followups;
      // Si el último turno fue una pregunta de la persona o un error, no hay
      // repreguntas vigentes todavía (o el error ya tiene su propia acción,
      // "Reintentar") — no hace falta seguir mirando turnos más viejos.
      if (m.role === "user" || m.error) return null;
    }
    return null;
  }, [mensajes]);

  // La última respuesta de la guía (no un error): la única a la que se le pide "otra opción".
  const idUltimaRespuesta = [...mensajes].reverse().find((m) => m.role !== "user" && !m.error)?.id;

  /**
   * Volver a empezar. Antes no hacía falta un botón para esto: salir de la
   * pantalla YA borraba la charla (era memoria del componente, nada más). Con
   * la conversación persistida en sessionStorage (ver más arriba) eso dejó de
   * pasar, así que ahora hace falta una forma explícita de decir "quiero
   * arrancar de cero" — sin ella, alguien que quiere cambiar de tema del todo
   * quedaría empujando la charla vieja para abajo para siempre.
   */
  const nuevaConversacion = () => {
    trackEvent("sommelier_reset");
    setMensajes([]);
    setConversacionId(null);
    setTexto("");
    setHistorialAbierto(false);
    inputRef.current?.focus();
  };

  /**
   * "Otra opción" para la última respuesta: la misma pregunta, otra respuesta, en su
   * lugar. Ver RespuestaAcciones.jsx.
   */
  const otraOpcion = () => {
    const iUltima = mensajes.map((m) => m.role !== "user" && !m.error).lastIndexOf(true);
    if (iUltima < 1 || pensando) return;
    const ultima = mensajes[iUltima];
    const pregunta = mensajes[iUltima - 1];
    if (pregunta?.role !== "user" || pregunta.esFoto) return;
    trackEvent("sommelier_otra_opcion");
    preguntar(pregunta.text, {
      regenerar: {
        evitar: ultima.text,
        reemplazaId: ultima.id,
        reemplazaMensajeId: ultima.mensajeId,
      },
    });
  };

  /**
   * El pulgar. Se actualiza en pantalla de inmediato y se avisa al servidor; si falla,
   * vuelve a como estaba. Tocar el mismo pulgar dos veces lo quita.
   */
  const darPulgar = async (mensaje, valor) => {
    if (!conversacionId || !mensaje.mensajeId) return;
    const anterior = mensaje.feedback || null;
    const nuevo = anterior === valor ? null : valor;
    const poner = (v) =>
      setMensajes((prev) => prev.map((m) => (m.id === mensaje.id ? { ...m, feedback: v } : m)));
    poner(nuevo);
    trackEvent("sommelier_feedback", { valor: nuevo || "quitado" });
    try {
      await enviarFeedback(conversacionId, mensaje.mensajeId, nuevo);
    } catch {
      poner(anterior);
      showError("No pudimos guardar tu opinión. Probá de nuevo.");
    }
  };

  /**
   * Se borró una conversación del panel. Si era la que estaba abierta, la
   * pantalla vuelve a empezar: dejarla ahí mostraría una charla que ya no existe
   * y la próxima pregunta abriría una nueva sin que se note el cambio. No se
   * enfoca el campo: quien borra está mirando el panel, no escribiendo.
   */
  const alBorrarTodas = () => {
    // Se borró TODO el historial: si había una charla abierta con id, era una de ellas.
    if (!conversacionId) return;
    setMensajes([]);
    setConversacionId(null);
    setTexto("");
  };

  const alBorrarConversacion = (id) => {
    if (id !== conversacionId) return;
    setMensajes([]);
    setConversacionId(null);
    setTexto("");
  };

  /**
   * Abrir una charla del archivo.
   *
   * Los mensajes vuelven con la forma con que se guardaron (ver el modelo
   * `SommelierConversation`), que no es la del estado de esta pantalla: hay que
   * traducir. Los vinos guardados son un resumen —id, nombre, bodega, tipo,
   * foto— y eso es a propósito: el stock y el puntaje de hace un mes mostrados
   * como actuales serían peor que no mostrarlos. La tarjeta lleva a la ficha,
   * que tiene la verdad de hoy.
   */
  const abrirConversacion = async (id) => {
    setHistorialAbierto(false);
    try {
      const charla = await traerConversacion(id);
      if (!charla) return;
      setMensajes(
        charla.messages.map((m, i) => ({
          id: `${id}-${i}`,
          // La pantalla llama "guia" a la respuesta; el historial, "assistant". Sin
          // traducir, las repreguntas de una charla restaurada no se encontraban.
          role: m.role === "user" ? "user" : "guia",
          text: m.text,
          wines: m.deTuBodega || [],
          descubrir: m.paraDescubrir || [],
          followups: m.repreguntas || [],
          sinAlternativa: Boolean(m.sinAlternativa),
          mensajeId: m._id ? String(m._id) : null,
          feedback: m.feedback || null,
        }))
      );
      setConversacionId(id);
      trackEvent("sommelier_historial_abrir");
    } catch {
      showError("No pudimos abrir esa consulta. Probá de nuevo.");
    }
  };

  const handleWant = async (wine) => {
    if (addingId || addedIds.has(wine.id)) return;
    try {
      setAddingId(wine.id);
      await addWish({
        name: wine.name,
        winery: wine.winery || "",
        region: wine.region || "",
        varietal: wine.varietal || "",
        type: wine.type || "unknown",
        image: wine.image || "",
        // "recomendación" y no "sommelier": el enum del modelo tiene cuatro
        // valores (manual, ocr, recomendación, search) y uno inventado hace
        // fallar la validación entera — el vino no se guardaría y la persona
        // vería un error sobre algo que la app hizo mal.
        source: "recomendación",
      });
      setAddedIds((prev) => new Set(prev).add(wine.id));
      showSuccess(`"${wine.name}" ya está en Favoritos`);
    } catch {
      showError("No se pudo guardar el vino. Probá de nuevo.");
    } finally {
      setAddingId(null);
    }
  };

  return (
    <div className="somm" ref={raizRef} data-chats={chatsOcultos ? "ocultos" : undefined}>
      {/* `aria-live`: un lector de pantalla anuncia la respuesta apenas llega. */}
      <div className="somm__feed" aria-live="polite">
        {mensajes.length === 0 && (
          <div className="somm__intro">
            <h2>{tituloDeHoy}</h2>
            {!statsCargando && (
              <div className="somm__sugerencias">
                {sugerencias.map((a) => (
                  <Fila key={a.label} titulo={a.label} onClick={() => preguntar(a.pregunta)} />
                ))}
              </div>
            )}
          </div>
        )}

        {mensajes.map((m) =>
          m.role === "user" ? (
            <p key={m.id} className="somm__vos">
              {m.text}
            </p>
          ) : (
            <div
              key={m.id}
              className={`somm__resp ${m.error ? "is-error" : ""} ${m.regenerando ? "is-regenerando" : ""}`}
              // Mientras se escribe, un lector de pantalla espera a que termine en vez de leer cada
              // pedazo.
              aria-busy={m.escribiendo ? "true" : undefined}
            >
              <p className={`somm__texto${m.escribiendo ? " is-escribiendo" : ""}`}>{m.text}</p>

              {!m.error && !m.escribiendo && (
                <RespuestaAcciones
                  mensaje={m}
                  esUltima={m.id === idUltimaRespuesta}
                  ocupado={pensando}
                  onPulgar={darPulgar}
                  onOtra={otraOpcion}
                />
              )}

              {/* Sólo en la burbuja de error, y sólo si hay algo para
                  reintentar: vuelve a mandar la MISMA pregunta, no reabre el
                  campo para que la escribas de nuevo. */}
              {m.error && m.retry && (
                <button
                  type="button"
                  className="somm__reintentar"
                  onClick={() => {
                    trackEvent("sommelier_retry");
                    preguntar(m.retry);
                  }}
                  disabled={pensando}
                >
                  Reintentar
                </button>
              )}

              {/* El sommelier hace mérito al nombre: si detectó que la
                  persona quiere un PLATO concreto (no sólo una categoría de
                  comida), acá está el botón para pedirlo — la receta en sí
                  llega recién si se toca, nunca sola (ver pedirReceta). */}
              {m.recipeWine && (
                <button
                  type="button"
                  className="somm__receta"
                  onClick={() => pedirReceta(m)}
                  disabled={recetaLoadingId === m.id}
                >
                  {recetaLoadingId === m.id ? (
                    <>
                      <span className="somm__spin" aria-hidden="true" />
                      Pensando qué plato le va…
                    </>
                  ) : (
                    <>
                      {m.receta
                        ? m.receta.dish
                        : recetaFailedId === m.id
                          ? "Reintentar la receta"
                          : "Qué cocinar para acompañarla"}
                      <Icon name="chevron-right" size={16} />
                    </>
                  )}
                </button>
              )}
              {recetaFailedId === m.id && recetaLoadingId !== m.id && (
                <p className="somm__receta-error">No se pudo armar la receta ahora.</p>
              )}

              {recorteDeVinos(m, verTodos.has(m.id)).bodega.length > 0 && (
                <>
                  <p className="somm__rotulo">En tu bodega</p>
                  <ul className="somm__lista">
                    {recorteDeVinos(m, verTodos.has(m.id)).bodega.map((wine) => (
                      <li key={wine._id} className="somm-vino">
                        <button
                          type="button"
                          className="somm-vino__abrir"
                          onClick={() => navigate(`/vino/${wine._id}`, { state: { wine } })}
                        >
                          <span className="somm-vino__foto">
                            <WinePhoto src={fotoUrl(wine.image, ALTO_FOTO.fila)} type={wine.type} alt="" artSize={56} fit="auto" marca={wine.winery || wine.name} />
                          </span>
                          <span className="somm-vino__texto">
                            <span className="somm-vino__nombre">{wine.name}</span>
                            <span className="somm-vino__sub">{renglonDeVino(wine)}</span>
                            {lineaDeServicio(wine) && <span className="somm-vino__sub">{lineaDeServicio(wine)}</span>}
                          </span>
                          {wine.rating > 0 && <Puntaje valor={wine.rating} />}
                          {wine.quantity > 0 && <span className="somm-vino__stock">×{wine.quantity}</span>}
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {/* Los vinos llegan después del texto: se les guarda el lugar para que no empujen lo que se está leyendo. */}
              {m.buscandoVinos && (
                <div className="somm__vinos-cargando" aria-hidden="true">
                  <span />
                  <span />
                </div>
              )}

              {recorteDeVinos(m, verTodos.has(m.id)).nuevos.length > 0 && (
                <>
                  <p className="somm__rotulo">Recomendados</p>
                  <ul className="somm__lista">
                    {recorteDeVinos(m, verTodos.has(m.id)).nuevos.map((wine) => (
                      <li key={wine.id} className="somm-vino">
                        <button type="button" className="somm-vino__abrir" onClick={() => openCatalog(wine)}>
                          <span className="somm-vino__foto">
                            <WinePhoto src={fotoUrl(wine.image, ALTO_FOTO.fila)} type={wine.type} alt="" artSize={56} fit="auto" marca={wine.winery || wine.name} />
                          </span>
                          <span className="somm-vino__texto">
                            <span className="somm-vino__nombre">{wine.name}</span>
                            <span className="somm-vino__sub">{renglonDeVino(wine)}</span>
                          </span>
                        </button>
                        <button
                          type="button"
                          className={`somm-vino__fav${addedIds.has(wine.id) ? " is-added" : ""}`}
                          onClick={() => handleWant(wine)}
                          disabled={addingId === wine.id || addedIds.has(wine.id)}
                          aria-label={`Marcar ${wine.name} como favorito`}
                          title="Marcar como favorito"
                        >
                          <Icon name="heart" size={20} filled={addedIds.has(wine.id)} />
                        </button>
                      </li>
                    ))}
                  </ul>
                </>
              )}

              {recorteDeVinos(m, verTodos.has(m.id)).ocultos > 0 && (
                <button
                  type="button"
                  className="somm__ver-mas"
                  onClick={() => setVerTodos((prev) => new Set(prev).add(m.id))}
                >
                  Ver {recorteDeVinos(m, false).ocultos} más
                  <Icon name="chevron-down" size={16} />
                </button>
              )}
            </div>
          )
        )}

        {/* Pasados PENSANDO_LARGO_MS cambia la frase: quieta tanto tiempo se lee como colgada. */}
        {pensando && !mensajes.some((m) => m.escribiendo) && (
          <p className="somm__pensando" role="status">
            {pensandoLargo ? "Armando la recomendación…" : "Buscando…"}
          </p>
        )}

        {/* Sólo las de la última respuesta. */}
        {!pensando && repreguntas?.length > 0 && (
          <div className="somm__sugerencias">
            {repreguntas.map((r) => (
              <Fila
                key={r}
                titulo={r}
                onClick={() => {
                  trackEvent("sommelier_followup_click");
                  preguntar(r);
                }}
              />
            ))}
          </div>
        )}

        <div ref={finRef} aria-hidden="true" />
      </div>

      {/* Sin <form> a propósito: Safari en iOS le agrega arriba del teclado su barra de formulario. Enter manda y
          Shift+Enter baja de renglón. */}
      <div className="somm__pie" ref={pieRef}>
        <div className="somm__campo">
          <textarea
            ref={inputRef}
            className="somm__input"
            rows={1}
            placeholder="Preguntá"
            aria-label="Tu consulta"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                preguntar(texto);
              }
            }}
            enterKeyHint="send"
            maxLength={300}
            autoComplete="off"
          />
          <button
            type="button"
            className="somm__enviar"
            onClick={() => preguntar(texto)}
            disabled={texto.trim().length < 3 || pensando}
            aria-label="Enviar consulta"
          >
            {pensando ? (
              <span className="somm__spin" aria-hidden="true" />
            ) : (
              <Icon name="arrow-right" size={22} />
            )}
          </button>
        </div>
      </div>

      {/* La misma hoja que usa la ficha del vino (WinePlan): que una receta
          se vea igual la pida el Sommelier o la ficha es lo que hace que las
          dos se sientan la misma app y no dos features que no se hablan. */}
      {recetaAbiertaId &&
        (() => {
          const m = mensajes.find((x) => x.id === recetaAbiertaId);
          return m?.receta ? (
            <WineRecipeSheet
              receta={m.receta}
              wine={m.recipeWine}
              onClose={() => setRecetaAbiertaId(null)}
            />
          ) : null;
        })()}

      {/* En la barra superior: las conversaciones y, con una empezada, "nueva". En escritorio la columna de
          conversaciones ya tiene las dos; el ícono queda para volver a mostrarla. */}
      {barraDer &&
        (!escritorio || chatsOcultos) &&
        createPortal(
          <>
            {mensajes.length > 0 && (
              <button type="button" className="somm-icono" aria-label="Nueva conversación" onClick={nuevaConversacion}>
                <Icon name="compose" size={21} />
              </button>
            )}
            <button
              type="button"
              className="somm-icono"
              aria-label={escritorio ? "Mostrar conversaciones" : "Ver conversaciones"}
              onClick={() => (escritorio ? alternarChats(false) : setHistorialAbierto(true))}
            >
              <Icon name="menu" size={22} />
            </button>
          </>,
          barraDer
        )}
      {/* Con la charla empezada la barra ocupa su renglón: transparente, el texto pasaría por detrás de los íconos. */}
      {barraIzq && !escritorio && mensajes.length > 0 && createPortal(<span aria-hidden="true" />, barraIzq)}

      <SommelierChats
        oculto={chatsOcultos}
        onOcultar={() => alternarChats(true)}
        abierto={historialAbierto}
        onClose={() => setHistorialAbierto(false)}
        activoId={conversacionId}
        // Cada respuesta nueva cambia la charla activa o su largo: el panel se refresca.
        version={`${conversacionId}:${mensajes.length}`}
        onAbrir={abrirConversacion}
        onNueva={nuevaConversacion}
        onBorrada={alBorrarConversacion}
        onBorradasTodas={alBorrarTodas}
      />
    </div>
  );
}
