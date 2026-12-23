import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useWineStats } from "../hooks/useWineStats";
import { useWishlist } from "../hooks/useWishlist";
import { useAddToCellar } from "../hooks/useAddToCellar";
import AddToCellarSheet from "../components/AddToCellarSheet";
import { useToast } from "../context/ToastContext";
import { getFeaturedWines, searchWines } from "../services/wineSearchApi";
import { visibleContent, mergeIntoGroups } from "../data/discoverContent";
import { fromPromotion, deservesHero } from "../data/contentTypes";
import { WINE_TYPE_LABELS } from "../data/wineReference";
import WineShops from "../components/WineShops";
import CellarReady from "../components/CellarReady";
import ParaRepetir from "../components/ParaRepetir";
import FeaturedEvent from "../components/FeaturedEvent";
import ExploreFeed from "../components/ExploreFeed";
import Puntaje from "../components/Puntaje";
import { successHaptic, tapHaptic } from "../utils/haptics";
import { elegirOtroDistinto, soloConFoto, topDeEntrada, elegirEntrada, leerUltimoVisto, guardarUltimoVisto } from "../utils/discovery";
import { esElMismoVino } from "../utils/catalogWine";
import { sugerenciasDeBusqueda } from "../utils/sugerenciasBusqueda";
import Icon from "../components/Icon";
import Chip from "../components/Chip";
import WinePhoto from "../components/WinePhoto";
import LoadingSkeleton from "../components/LoadingSkeleton";
import EmptyState from "../components/EmptyState";
import ErrorState from "../components/ErrorState";
import { getPromotions } from "../services/promotionsApi";
import { trackEvent } from "../services/analyticsApi";
import { esperarFoto, precargarSiguientes } from "../utils/precargaFoto";
import { ALTO_FOTO, fotoUrl } from "../utils/fotoUrl";
import "./DiscoverPage.css";

/* Cuánto se espera la foto de la recomendación antes de mostrarla sin ella. Aparece ENTERA (texto y botella
   juntos) y, si la foto no llega en este tiempo, sale igual con la silueta y la foto se funde encima. */
const TOPE_FOTO_MS = 1500;

const CANTIDAD_DE_ATAJOS = 6;

/** La bodega y la región, sin repetir la bodega si el nombre ya la trae ("Navarro Correas Alegoría"). */
const metaDelVino = ({ name = "", winery = "", region = "" }) => {
  const yaLaTrae = winery && name.toLowerCase().includes(winery.toLowerCase());
  return [yaLaTrae ? "" : winery, region].filter(Boolean).join(" · ");
};

const tipoYUva = ({ type, varietal }, ...resto) =>
  [type === "unknown" ? "" : WINE_TYPE_LABELS[type], varietal, ...resto].filter(Boolean).join(" · ");

/** Qué relación tenés ya con un resultado de búsqueda, en dos o tres palabras. */
const estadoPropio = (owned, agregado) => {
  if (agregado) {
    return agregado.bottles > 0 ? `${agregado.bottles} agregada${agregado.bottles === 1 ? "" : "s"}` : "Anotado como tomado";
  }
  if (owned.bottles > 0) return `${owned.bottles} en tu bodega`;
  return owned.tasted ? "Ya lo tomaste" : "Ya está en tu bodega";
};

export default function DiscoverPage() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const userId = user?.id || "";
  const { wishes = [], addWish, removeWish } = useWishlist();
  const { stats } = useWineStats();
  const { showError, showSuccess } = useToast();

  const [featured, setFeatured] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [guardandoId, setGuardandoId] = useState(null);
  // Eventos y publicidades vigentes. Arranca vacío: si no hay nada cargado, la pantalla no deja un hueco.
  const [promos, setPromos] = useState([]);

  const [searchParams] = useSearchParams();
  const [query, setQuery] = useState(() => searchParams.get("q") || "");
  const [searchResults, setSearchResults] = useState([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  // Cambia al tocar "Reintentar" y vuelve a disparar la búsqueda sin tener que tocar el texto.
  const [retryToken, setRetryToken] = useState(0);
  // Atajos por uva: aparecen al enfocar el buscador vacío y se eligen en ese momento (estación y lo que ya tomás).
  const [atajos, setAtajos] = useState(null);

  // Los que se sumaron a la bodega desde los resultados, con cuántas botellas.
  const [agregados, setAgregados] = useState({});
  const agregar = useAddToCellar({
    alAgregar: (wine, { quantity, deshecho }) =>
      setAgregados((prev) => {
        const next = { ...prev };
        if (deshecho) delete next[wine.id];
        else next[wine.id] = { bottles: quantity };
        return next;
      }),
  });
  // El vino que se ve, por id (no por posición): si se descarta uno, la posición se corre sola.
  const [spotlightElegido, setSpotlightElegido] = useState(null);

  // Semilla de la sesión: elige el concepto del día. Una vez al montar, para que no cambie mientras se lee.
  const [seed] = useState(() => Math.floor(Math.random() * 997));

  /* La recomendación que se vio la vez anterior, leída UNA sola vez al entrar: leída dentro de la carga, un segundo
     disparo encontraría ya guardada la que se acaba de elegir y evitaría esa en vez de la de la visita pasada. */
  const [ultimoAlEntrar] = useState(leerUltimoVisto);

  const loadFeatured = useCallback(() => {
    let active = true;
    setLoading(true);
    setLoadFailed(false);
    getFeaturedWines(userId)
      .then(async (todos) => {
        if (!active) return;
        const w = soloConFoto(todos);
        const elegido = w[elegirEntrada(w, ultimoAlEntrar, { top: topDeEntrada(w) })];
        if (elegido?.image) await esperarFoto(fotoUrl(elegido.image, ALTO_FOTO.spotlight), TOPE_FOTO_MS);
        if (!active) return;
        setFeatured(w);
        setSpotlightElegido(elegido?.id ?? null);
        // Las próximas, para que "Ver otro" no espere la red.
        precargarSiguientes(w.filter((x) => x.id !== elegido?.id));
      })
      .catch(() => active && setLoadFailed(true))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [ultimoAlEntrar, userId]);

  useEffect(() => loadFeatured(), [loadFeatured]);

  useEffect(() => {
    let active = true;
    getPromotions().then((p) => active && setPromos(p));
    return () => {
      active = false;
    };
  }, []);

  // Búsqueda debounced.
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setSearchResults([]);
      setSearched(false);
      setSearchFailed(false);
      setSearchLoading(false);
      return;
    }
    setSearchLoading(true);
    const timer = setTimeout(async () => {
      try {
        const results = await searchWines(q);
        setSearchResults(results);
        setSearchFailed(false);
      } catch {
        // Una falla de red no es "no hay resultados": se dicen distinto.
        setSearchResults([]);
        setSearchFailed(true);
      } finally {
        setSearched(true);
        setSearchLoading(false);
      }
    }, 400);
    return () => clearTimeout(timer);
  }, [query, retryToken]);

  /* El contenido del panel llega junto y se reparte según su `type`: una vinoteca en "Dónde conseguirlo", un evento
     con imagen y fecha en "Eventos", y el resto en "Aprender". Lo pagado se distingue por su rótulo. */
  const contenidoPanel = useMemo(() => promos.map(fromPromotion), [promos]);
  const shops = useMemo(() => contenidoPanel.filter((p) => p.type === "wineShop"), [contenidoPanel]);
  // Los promos ya vienen por prioridad: el primero que puede sostener la foto grande es el que se pactó.
  const heroEvent = useMemo(() => contenidoPanel.find(deservesHero) || null, [contenidoPanel]);
  const feedGroups = useMemo(() => {
    const resto = contenidoPanel.filter((p) => p.type !== "wineShop" && p.id !== heroEvent?.id);
    return mergeIntoGroups(visibleContent(new Date()), resto);
  }, [contenidoPanel, heroEvent]);

  // Con una búsqueda activa, los resultados se quedan con la pantalla.
  const buscando = query.trim().length >= 2;

  // Si el elegido ya no está (se descartó), se muestra el primero que quede.
  const spotlightIdx = Math.max(0, featured.findIndex((w) => w.id === spotlightElegido));
  const spotlight = featured[spotlightIdx] || null;

  // Lo último que se mostró, para que la próxima entrada no sea la misma.
  const spotlightId = spotlight?.id;
  useEffect(() => {
    guardarUltimoVisto(spotlightId);
  }, [spotlightId]);

  const mostrarOtra = () => {
    const proximo = elegirOtroDistinto(featured, spotlightIdx);
    if (proximo === null) return;
    tapHaptic();
    setSpotlightElegido(featured[proximo].id);
  };

  const deseoDe = (wine) => wishes.find((d) => esElMismoVino(d, wine));

  /** Guarda en Favoritos (no en la bodega) o lo saca si ya estaba. */
  const alternarGuardado = async (wine, source = "recomendación") => {
    if (guardandoId) return;
    const deseo = deseoDe(wine);
    setGuardandoId(wine.id);
    try {
      if (deseo) {
        await removeWish(deseo._id);
        tapHaptic();
        showSuccess(`"${wine.name}" ya no está en Favoritos`);
        return;
      }
      await addWish({
        name: wine.name,
        winery: wine.winery || "",
        region: wine.region || "",
        varietal: wine.varietal || "",
        type: wine.type || "unknown",
        image: wine.image || "",
        source,
      });
      successHaptic();
      showSuccess(`"${wine.name}" ya está en Favoritos`);
      trackEvent("wish_added", { source });
    } catch {
      showError(deseo ? "No se pudo quitar el vino. Probá de nuevo." : "No se pudo guardar el vino. Probá de nuevo.");
    } finally {
      setGuardandoId(null);
    }
  };

  const mostrarAtajos = () => {
    const uvasFrecuentes = (stats?.topVarietals || []).map((v) => v.varietal).filter(Boolean);
    setAtajos(sugerenciasDeBusqueda({ cantidad: CANTIDAD_DE_ATAJOS, uvasFrecuentes }));
  };

  const guardado = spotlight ? Boolean(deseoDe(spotlight)) : false;

  return (
    <div className="discover-page">
      <div className="discover-top">
        <form
          className="discover-search"
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            // Con los resultados ya a la vista, "Buscar" en el teclado sólo tiene que correrlo.
            document.activeElement?.blur?.();
          }}
        >
          <Icon name="search" size={20} className="discover-search__icon" />
          <input
            type="search"
            className="discover-search__input"
            placeholder="Vino, bodega o uva"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onFocus={mostrarAtajos}
            onBlur={() => setAtajos(null)}
            aria-label="Buscar un vino"
            enterKeyHint="search"
          />
          {query && (
            <button type="button" className="discover-search__go" onClick={() => setQuery("")} aria-label="Limpiar búsqueda">
              <Icon name="x" size={18} />
            </button>
          )}
        </form>

        {atajos && !query && (
          // Sin este preventDefault, tocar un atajo saca el foco del campo y la fila se va antes del toque.
          <div className="discover-atajos" role="group" aria-label="Buscar por uva" onMouseDown={(e) => e.preventDefault()}>
            {atajos.map((label) => (
              <Chip
                key={label}
                onClick={() => {
                  tapHaptic();
                  setQuery(label);
                }}
              >
                {label}
              </Chip>
            ))}
          </div>
        )}
      </div>

      <AddToCellarSheet wine={agregar.vino} saving={agregar.guardando} onConfirm={agregar.confirmar} onCancel={agregar.cerrar} />

      {buscando && (
        <section className="wine-search" aria-label="Resultados">
          {searchLoading && <LoadingSkeleton type="list" count={3} />}

          {!searchLoading && searched && searchFailed && (
            <ErrorState
              title="No se pudo completar la búsqueda"
              hint="Revisá tu conexión y probá de nuevo."
              onRetry={() => setRetryToken((t) => t + 1)}
              compact
            />
          )}

          {!searchLoading && searched && !searchFailed && searchResults.length === 0 && (
            <EmptyState
              illustration="busqueda"
              title={`Sin resultados para “${query.trim()}”`}
              hint="Probá con el nombre de la bodega."
              actionLabel="Escanear etiqueta"
              onAction={() => navigate("/agregar")}
              secondaryLabel="Preguntale al Sommelier"
              onSecondary={() => navigate("/sommelier", { state: { pregunta: query.trim() } })}
              compact
            />
          )}

          {searchResults.length > 0 && (
            <ul className="wine-search__results">
              {searchResults.map((r) => {
                const deseado = Boolean(deseoDe(r));
                const mio = r.owned || agregados[r.id];
                return (
                  <li key={r.id} className={`wine-result-card ${r.owned ? "is-owned" : ""}`}>
                    <button
                      type="button"
                      className="wine-result-card__open"
                      // Un vino que ya es tuyo abre TU ficha; uno del catálogo, la del catálogo.
                      onClick={() =>
                        r.owned ? navigate(`/vino/${r.owned.id}`) : navigate("/descubrir/vino", { state: { wine: r } })
                      }
                      aria-label={r.owned ? `Ver ${r.name} en mi bodega` : `Ver detalle de ${r.name}`}
                    >
                      <span className="wine-result-card__media">
                        <WinePhoto src={fotoUrl(r.image, ALTO_FOTO.fila)} type={r.type} alt="" artSize={56} fit="auto" marca={r.winery || r.name} />
                      </span>
                      <span className="wine-result-card__body">
                        <span className="wine-result-card__name" title={r.name}>{r.name}</span>
                        <span className="wine-result-card__datos">{[r.winery, r.region].filter(Boolean).join(" · ")}</span>
                        <span className="wine-result-card__datos">
                          {tipoYUva(r, ...(r.owned?.vintages?.length > 0 ? r.owned.vintages : [r.vintage]))}
                        </span>
                        {mio ? (
                          <span className="wine-result-card__owned">{estadoPropio(r.owned, agregados[r.id])}</span>
                        ) : (
                          r.rating > 0 && (
                            <span className="wine-result-card__rating">
                              <Puntaje valor={r.rating} />
                              {r.reviewCount > 0 && `(${r.reviewCount})`}
                            </span>
                          )
                        )}
                      </span>
                    </button>

                    {!mio && (
                      <div className="wine-result-card__actions">
                        <button type="button" className="wine-result-card__add" onClick={() => agregar.abrir(r)}>
                          Agregar
                        </button>
                        <button
                          type="button"
                          className="wine-result-card__want"
                          onClick={() => alternarGuardado(r, "search")}
                          disabled={guardandoId === r.id}
                          aria-label={deseado ? `Quitar de Favoritos: ${r.name}` : `Guardar en Favoritos: ${r.name}`}
                        >
                          <Icon name="heart" size={20} filled={deseado} />
                        </button>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* La espera reserva el lugar y dibuja la forma de la recomendación. */}
      {!buscando && loading && (
        <div className="spotlight spotlight--skeleton" role="status" aria-label="Cargando la recomendación">
          <span className="spotlight__silueta skeleton" />
          <div className="spotlight__texto">
            <span className="skeleton sk-line sk-line--meta" />
            <span className="skeleton sk-line sk-line--title" />
            <span className="skeleton sk-line sk-line--meta" />
            <span className="skeleton sk-btn" />
          </div>
        </div>
      )}

      {!buscando && !loading && loadFailed && (
        <ErrorState
          title="No se pudo traer la recomendación"
          hint="Puede ser tu conexión. Probá de nuevo en un momento."
          onRetry={loadFeatured}
          compact
        />
      )}

      {!buscando && !loading && !loadFailed && !spotlight && (
        stats?.totals?.total === 0 ? (
          <EmptyState
            illustration="cava"
            title="Todavía no cargaste ningún vino"
            hint="Con los primeros, las recomendaciones se ajustan a lo que tomás."
            actionLabel="Escanear una etiqueta"
            onAction={() => navigate("/agregar")}
            compact
          />
        ) : (
          <EmptyState illustration="busqueda" title="No hay recomendaciones ahora" hint="Probá buscando un vino." compact />
        )
      )}

      {/* `key`: al cambiar de vino se vuelve a montar y entra con un fundido corto. */}
      {!buscando && !loading && spotlight && (
        <section className="spotlight" key={spotlight.id} aria-label="Recomendación">
          <button
            type="button"
            className="spotlight__open"
            onClick={() => navigate("/descubrir/vino", { state: { wine: spotlight } })}
            aria-label={`Ver detalle de ${spotlight.name}`}
          >
            <WinePhoto
              className="spotlight__art"
              src={fotoUrl(spotlight.image, ALTO_FOTO.spotlight)}
              type={spotlight.type}
              alt=""
              artSize={112}
              fit="auto"
              priority
              marca={spotlight.winery || spotlight.name}
            />
          </button>
          <div className="spotlight__texto">
            <p className="spotlight__meta">{metaDelVino(spotlight)}</p>
            <h2 className="spotlight__name">{spotlight.name}</h2>
            <p className="spotlight__meta">{tipoYUva(spotlight)}</p>
            <div className="spotlight__actions">
              <button
                type="button"
                className={`spotlight__add ${guardado ? "is-added" : ""}`}
                onClick={() => alternarGuardado(spotlight)}
                disabled={guardandoId === spotlight.id}
                aria-pressed={guardado}
              >
                {guardado ? "Guardado" : "Guardar"}
              </button>
              {featured.length > 1 && (
                <button type="button" className="spotlight__surprise" onClick={mostrarOtra}>
                  Ver otro
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {!buscando && (
        <>
          {(stats?.totals?.consumed || 0) > 0 && (stats?.ratedInCellar ?? stats?.ratedCount ?? 0) > 0 && <ParaRepetir />}
          <CellarReady enabled={(stats?.totals?.stock || 0) > 0} />
          <ExploreFeed groups={feedGroups} stats={stats} seed={seed} />
          <WineShops shops={shops} />
          <FeaturedEvent event={heroEvent} />
        </>
      )}
    </div>
  );
}
