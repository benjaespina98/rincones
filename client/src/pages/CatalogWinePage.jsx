import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/Icon";
import WineDetailHero from "../components/WineDetailHero";
import EmptyState from "../components/EmptyState";
import WineReviews from "../components/WineReviews";
import WineAbout from "../components/WineAbout";
import WineIdentity from "../components/WineIdentity";
import WinePlan from "../components/WinePlan";
import WineMusic from "../components/WineMusic";
import { useToast } from "../context/ToastContext";
import { useWishlist } from "../hooks/useWishlist";
import { useAddToCellar } from "../hooks/useAddToCellar";
import AddToCellarSheet from "../components/AddToCellarSheet";
import { describeWine, getWinePrice, mercadoLibreUrl } from "../services/wineSearchApi";
import { shareWine } from "../utils/share";
import { leerCacheDeBodega } from "../utils/bodegaCache";
import { esElMismoVino } from "../utils/catalogWine";
// El CSS de esta ficha (compartido con WineDetailPage) se importa una sola vez,
// desde App.jsx — ver el comentario ahí.

// Detalle de un vino del CATÁLOGO (recomendados / descubrir) que todavía no está
// en la bodega del usuario. Reusa la ficha de WineDetailPage (descripción IA,
// precio, MercadoLibre) en modo lectura + un CTA grande para sumarlo a la bodega.
// El vino llega por router state (location.state.wine); si no hay, volvemos.
export default function CatalogWinePage() {
  const location = useLocation();
  const navigate = useNavigate();
  const { addWish, wishes = [] } = useWishlist();
  const { showSuccess, showError } = useToast();

  const wine = location.state?.wine || null;

  // El plan elegido en «Qué hacer con ella»: la música de «Para acompañar» lo sigue.
  const [planElegido, setPlanElegido] = useState(null);
  const [aiInfo, setAiInfo] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);
  const [communityPrice, setCommunityPrice] = useState(null);
  const [priceLoading, setPriceLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(false);
  // Agregado a la bodega desde esta ficha (botellas), o null.
  const [enBodega, setEnBodega] = useState(null);
  const agregar = useAddToCellar({
    source: "ficha-catalogo",
    alAgregar: (_w, { quantity, deshecho }) => setEnBodega(deshecho ? null : { bottles: quantity }),
  });

  const wineName = wine?.name;
  const wineWinery = wine?.winery;
  // El nombre visible ya no trae la uva, pero la identidad compartida sí.
  const wineVarietal = wine?.varietal;

  // Callback (no inline) para poder reintentar desde la UI.
  const loadDescription = useCallback(() => {
    if (!wineName) return undefined;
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
      .then((info) => { if (active) setAiInfo(info); })
      .catch(() => { if (active) setAiFailed(true); })
      .finally(() => { if (active) setAiLoading(false); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wineName, wineWinery]);

  useEffect(() => loadDescription(), [loadDescription]);

  useEffect(() => {
    if (!wineName) return undefined;
    let active = true;
    setPriceLoading(true);
    getWinePrice(wineName, wineWinery, wineVarietal)
      .then((p) => { if (active) setCommunityPrice(p); })
      .catch(() => { if (active) setCommunityPrice(null); })
      .finally(() => { if (active) setPriceLoading(false); });
    return () => { active = false; };
  }, [wineName, wineWinery, wineVarietal]);

  if (!wine) {
    return (
      <div className="wine-detail-page">
        <EmptyState
          illustration="cava"
          title="Este vino no está disponible"
          hint="Volvé a la lista y elegí uno para ver su ficha."
          actionLabel="Volver"
          onAction={() => navigate(-1)}
        />
      </div>
    );
  }

  // Lo que ya sabemos de este vino: si está en tu bodega o anotado en Favoritos.
  const tuyo = leerCacheDeBodega()?.find((w) => esElMismoVino(w, wine));
  const propio = tuyo ? { id: tuyo._id, bottles: Number(tuyo.quantity) || 0, tasted: tuyo.tasted } : wine.owned;
  const enFavoritos = added || tuyo?.favorite === true || wishes.some((d) => esElMismoVino(d, wine));
  const estadoPropio = !propio
    ? ""
    : propio.bottles > 0
      ? `Ya está en tu bodega · ${propio.bottles} ${propio.bottles === 1 ? "botella" : "botellas"}`
      : propio.tasted
        ? "Ya lo tomaste"
        : "Ya está en tu bodega";

  // «Guardar»: queda en Favoritos, no en la bodega (la bodega es sólo lo que tenés o tomaste).
  const handleSave = async () => {
    if (adding || enFavoritos) return;
    try {
      setAdding(true);
      await addWish({
        name: wine.name,
        winery: wine.winery || "",
        region: wine.region || "",
        varietal: wine.varietal || "",
        type: wine.type || "unknown",
        image: wine.image || "",
        vintage: wine.vintage,
        favorite: false,
        source: "search",
      });
      setAdded(true);
      showSuccess(`"${wine.name}" ya está en Favoritos`);
    } catch {
      showError("No se pudo guardar el vino. Probá de nuevo.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="wine-detail-page">
      {/* El mismo encabezado que la ficha del vino propio, y ahora también el
          mismo componente: acá era una copia recortada que se fue quedando
          atrás —sin fondo ambiental, sin el color del tipo— porque nada decía
          que eran lo mismo. Lo único propio de esta pantalla es que la foto no
          se amplía (el catálogo no tiene lightbox) y que la única acción es
          compartir: un vino del catálogo no se edita. */}
      <WineDetailHero
        wine={wine}
        acciones={
          <button
            type="button"
            className="wine-detail-hero__icon-btn"
            onClick={async () => {
              const r = await shareWine(wine);
              if (r === "copied") showSuccess("Copiado al portapapeles");
            }}
            aria-label="Compartir vino"
            title="Compartir"
          >
            <Icon name="share" size={16} />
          </button>
        }
      />

      <div className="wine-detail-body">
        {/* La misma ficha de datos que la del vino propio: la bodega con su rótulo
            en vez de una tira de pastillas de colores. Acá no hay "Completar":
            un vino del catálogo no se edita, se agrega a la bodega. */}
        <WineIdentity wine={wine} />

        {/* Un primario y un secundario, arriba: es lo que se viene a decidir. */}
        <div className="catalog-actions">
          {propio && !enBodega && (
            <p className="catalog-propio">
              <Icon name="check" size={16} /> {estadoPropio}
              {propio.id && (
                <button type="button" onClick={() => navigate(`/vino/${propio.id}`)}>
                  Ver mi ficha
                </button>
              )}
            </p>
          )}
          <button
            type="button"
            className={`catalog-add-cta ${enBodega ? "is-added" : ""}`}
            onClick={() => agregar.abrir(wine)}
            disabled={Boolean(enBodega)}
          >
            {enBodega ? (
              <><Icon name="check" size={18} /> {enBodega.bottles > 0 ? "Agregado a tu bodega" : "Anotado como ya tomado"}</>
            ) : (
              <><Icon name="plus" size={18} /> Agregar a mi bodega</>
            )}
          </button>
          <button type="button" className="catalog-have-btn" onClick={handleSave} disabled={adding || enFavoritos}>
            {enFavoritos ? (
              <><Icon name="check" size={16} /> En favoritos</>
            ) : adding ? (
              "Guardando…"
            ) : (
              <><Icon name="heart" size={16} /> Favorito</>
            )}
          </button>
          <button type="button" className="catalog-scan-link" onClick={() => navigate("/agregar")}>
            <Icon name="camera" size={16} /> Prefiero escanear la etiqueta
          </button>
        </div>

        {/* Ficha del vino (estilo Vivino): descripción, aromas, maridaje.
            Antes del plan, igual que en la ficha de un vino tuyo: primero qué es
            este vino, después qué hacer con él. Las dos pantallas muestran los
            mismos dos bloques y no puede ser que los muestren en orden distinto
            —es la misma pregunta y se contesta igual, tengas la botella o no. */}
        <WineAbout
          loading={aiLoading}
          failed={aiFailed}
          info={aiInfo}
          onRetry={loadDescription}
          wine={wine}
        />

        {/* El plan también acá, y esto NO es un extra: para un vino que todavía
            no comprás, saber qué se cocina con él y con qué suena es justamente
            lo que ayuda a decidir si lo querés. La botella no hace falta tenerla
            para planear la noche en que la vas a abrir. */}
        <WineMusic wine={wine} info={aiInfo} plan={planElegido} />
        <WinePlan wine={wine} info={aiInfo} onPlanChange={setPlanElegido} />

        {/* Reseñas de la comunidad: el motivo principal por el que alguien mira
            la ficha de un vino que todavía no tiene. */}
        <WineReviews name={wine.name} winery={wine.winery} varietal={wine.varietal} />

        {/* Precio: comunitario (promedio) + link a MercadoLibre (siempre actual).
            Sin CollapsibleSection acá (a diferencia de la ficha propia) porque
            no hay nada más arriba que ya diga "Precio": el título va en un
            encabezado real, igual que "Sobre este vino" y las reseñas, en vez
            de una leyenda chica que repetía lo que el número ya dice. */}
        <div className="wine-group wine-price">
          <h3 className="wine-price__heading">Precio</h3>
          <div className="wine-price__row">
            <div className="wine-price__info">
              {priceLoading ? (
                <span className="wine-price__empty">Buscando precios…</span>
              ) : communityPrice ? (
                <span className="wine-price__value">
                  ${communityPrice.avg.toLocaleString("es-AR")} {communityPrice.currency}
                  <em> · promedio de {communityPrice.count} {communityPrice.count === 1 ? "persona" : "personas"}</em>
                </span>
              ) : (
                <span className="wine-price__empty">Sin datos todavía</span>
              )}
            </div>
          </div>
          <a
            className="wine-price__meli"
            href={mercadoLibreUrl(wine.name, wine.winery, wine.varietal)}
            target="_blank"
            rel="noopener noreferrer"
          >
            Ver precios en MercadoLibre <Icon name="arrow-right" size={15} />
          </a>
        </div>

        <AddToCellarSheet wine={agregar.vino} saving={agregar.guardando} onConfirm={agregar.confirmar} onCancel={agregar.cerrar} />
      </div>
    </div>
  );
}
