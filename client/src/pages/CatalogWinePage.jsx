import { useCallback, useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "../components/Icon";
import EnLaBarra from "../components/EnLaBarra";
import WineDetailHero, { WineTitulo } from "../components/WineDetailHero";
import WinePrecio from "../components/WinePrecio";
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
import { describeWine } from "../services/wineSearchApi";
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
  const { addWish, removeWish, wishes = [] } = useWishlist();
  const { showSuccess, showError } = useToast();

  const wine = location.state?.wine || null;

  // El plan elegido en «Qué hacer con ella»: la música de «Para acompañar» lo sigue.
  const [planElegido, setPlanElegido] = useState(null);
  const [aiInfo, setAiInfo] = useState(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiFailed, setAiFailed] = useState(false);
  const [adding, setAdding] = useState(false);
  // Agregado a la bodega desde esta ficha (botellas), o null.
  const [enBodega, setEnBodega] = useState(null);
  const agregar = useAddToCellar({
    source: "ficha-catalogo",
    alAgregar: (_w, { quantity, deshecho }) => setEnBodega(deshecho ? null : { bottles: quantity }),
  });

  const wineName = wine?.name;
  const wineWinery = wine?.winery;
  // El nombre visible ya no trae la uva, pero la identidad compartida sí.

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
  const deseo = wishes.find((d) => esElMismoVino(d, wine));
  const enFavoritos = Boolean(deseo) || tuyo?.favorite === true;
  const estadoPropio = !propio
    ? ""
    : propio.bottles > 0
      ? `Ya está en tu bodega · ${propio.bottles} ${propio.bottles === 1 ? "botella" : "botellas"}`
      : propio.tasted
        ? "Ya lo tomaste"
        : "Ya está en tu bodega";

  // Queda en Favoritos, no en la bodega. Tocarlo de nuevo lo saca. El favorito de un vino tuyo se maneja en su ficha.
  const alternarFavorito = async () => {
    if (adding || (enFavoritos && !deseo)) return;
    try {
      setAdding(true);
      if (deseo) {
        await removeWish(deseo._id);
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
        vintage: wine.vintage,
        favorite: false,
        source: "search",
      });
      showSuccess(`"${wine.name}" ya está en Favoritos`);
    } catch {
      showError("No pudimos actualizar tus favoritos. Probá de nuevo.");
    } finally {
      setAdding(false);
    }
  };

  return (
    <div className="wine-detail-page">
      <EnLaBarra>
        <button
          type="button"
          className={`app-topbar__nav-btn ficha-corazon ${enFavoritos ? "is-on" : ""}`.trim()}
          onClick={alternarFavorito}
          disabled={adding || (enFavoritos && !deseo)}
          aria-pressed={enFavoritos}
          aria-label={enFavoritos ? "En favoritos" : "Favorito"}
        >
          <Icon name="heart" filled={enFavoritos} size={22} strokeWidth="1.75" />
        </button>
        <button
          type="button"
          className="app-topbar__nav-btn"
          onClick={async () => {
            const r = await shareWine(wine);
            if (r === "copied") showSuccess("Copiado al portapapeles");
          }}
          aria-label="Compartir vino"
        >
          <Icon name="share" size={22} strokeWidth="1.75" />
        </button>
      </EnLaBarra>
      <WineDetailHero wine={wine} />

      <div className="wine-detail-body">
        <WineTitulo wine={wine} />

        <div className="catalog-actions">
          {propio && !enBodega && (
            <p className="catalog-propio">
              {estadoPropio}
              {propio.id && (
                <button type="button" onClick={() => navigate(`/vino/${propio.id}`)}>
                  Ver mi ficha
                </button>
              )}
            </p>
          )}
          <button
            type="button"
            className="btn btn--primary btn--lg btn--block"
            onClick={() => agregar.abrir(wine)}
            disabled={Boolean(enBodega)}
          >
            {enBodega ? (
              enBodega.bottles > 0 ? "Agregado a tu bodega" : "Anotado como ya tomado"
            ) : (
              "Agregar a mi bodega"
            )}
          </button>
          <button type="button" className="ficha-enlace" onClick={() => navigate("/agregar")}>
            Escanear la etiqueta
          </button>
        </div>

        <WineAbout
          loading={aiLoading}
          failed={aiFailed}
          info={aiInfo}
          onRetry={loadDescription}
          wine={wine}
        />

        <div className="ficha-enlaces">
          <WineMusic wine={wine} info={aiInfo} plan={planElegido} />
          <WinePlan wine={wine} info={aiInfo} onPlanChange={setPlanElegido} />
          <WinePrecio wine={wine} />
          <WineReviews name={wine.name} winery={wine.winery} varietal={wine.varietal} />
        </div>

        <WineIdentity wine={wine} />

        <AddToCellarSheet wine={agregar.vino} saving={agregar.guardando} onConfirm={agregar.confirmar} onCancel={agregar.cerrar} />
      </div>
    </div>
  );
}
