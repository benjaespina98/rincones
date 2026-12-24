import { memo } from "react";
import Icon from "./Icon";
import WinePhoto from "./WinePhoto";
import { ALTO_FOTO, fotoUrl } from "../utils/fotoUrl";
import { useLongPress } from "../hooks/useLongPress";
import { useSwipeAcciones } from "../hooks/useSwipeAcciones";
import { getCellarStatus } from "../utils/cellarStatus";
import { puntajeDe, renglonDe } from "../utils/renglonVino";
import { cuandoTomado } from "../utils/tomados";
import { nombreDeFila } from "../utils/viewTransition";
import { wineDisplayName } from "../utils/wineIdentity";

const conMayuscula = (t) => (t ? t[0].toUpperCase() + t.slice(1) : "");

/** Lo que importa de un vino que tenés en casa: dónde está y hasta cuándo conviene tomarlo. */
const datoDeCava = (wine) => {
  const guarda = getCellarStatus(wine);
  return [
    wine.cellar?.location,
    wine.cellar?.shelf,
    guarda?.status === "peak" ? (guarda.yearsLeft > 0 ? `Tomalo hasta ${guarda.until}` : "Tomalo este año") : "",
  ]
    .filter(Boolean)
    .join(" · ");
};

/**
 * Un vino de Mi Bodega, en lista o en fotos. Tocarlo abre la ficha; mantenerlo apretado lo selecciona; en lista,
 * deslizarlo descubre favorito y eliminar.
 *
 * A la derecha va un solo dato, el de la pestaña: la cantidad en «En stock» y «Sin stock» (un botón que abre la hoja
 * de stock), el puntaje en las demás.
 *
 * Está memoizada: los handlers que recibe tienen que ser ESTABLES y reciben el vino. Su CSS vive en
 * `pages/BodyPage.css`, con el de la lista que la contiene.
 */
function WineRow({
  wine,
  /** La pestaña abierta: decide qué dato va a la derecha. */
  vista,
  esGrilla,
  modoSeleccion,
  elegido,
  /** Hay una acción en vuelo sobre ESTE vino: los controles se apagan. */
  isPending,
  onAbrirFicha,
  onSeleccionar,
  onToggleFavorite,
  onStock,
  onMantener,
  onEliminar,
}) {
  const nombre = wineDisplayName(wine);
  const stock = Math.max(0, Number(wine.quantity) || 0);
  const conCantidad = (vista === "instock" || vista === "sin-stock") && !modoSeleccion;
  const puntaje = !conCantidad && Number(wine.rating) > 0 ? puntajeDe(wine.rating) : "";
  const sub = renglonDe(wine, { bodega: !esGrilla });
  const dato = esGrilla ? "" : conCantidad ? datoDeCava(wine) : conMayuscula(cuandoTomado(wine));

  const mantener = useLongPress(() => onMantener?.(wine._id), { habilitado: Boolean(onMantener) && !modoSeleccion });
  // Sólo en lista: una foto de media pantalla que se corre descoloca a las vecinas.
  const swipe = useSwipeAcciones({ habilitado: !esGrilla && !modoSeleccion && !isPending });

  const estrella = puntaje && (
    <span className="wine-row__puntaje" role="img" aria-label={`${puntaje} de 5`}>
      <Icon name="star" filled size={esGrilla ? 13 : 14} /> {puntaje}
    </span>
  );

  return (
    <article
      className={`wine-row ${isPending ? "is-pending" : ""} ${elegido ? "is-selected" : ""}`.replace(/\s+/g, " ").trim()}
      // El navegador reconoce la misma fila al pasar de lista a fotos y la lleva de una forma a la otra.
      style={{ viewTransitionName: nombreDeFila(wine._id) }}
    >
      {!esGrilla && (
        <div
          className="wine-row__swipe"
          // Se descubre exactamente lo que corrió el dedo. `inert` cerrada: si no, el Tab encuentra dos botones ocultos.
          style={{ "--revelado": `${-swipe.desplazamiento}px` }}
          inert={!swipe.abierta}
        >
          <button
            type="button"
            className={`wine-row__swipe-btn ${wine.favorite ? "is-fav" : ""}`}
            onClick={() => {
              onToggleFavorite(wine);
              swipe.cerrar();
            }}
            aria-label={wine.favorite ? `Quitar ${nombre} de favoritos` : `Marcar ${nombre} como favorito`}
          >
            <Icon name="heart" filled={wine.favorite} size={20} />
          </button>
          <button
            type="button"
            className="wine-row__swipe-btn wine-row__swipe-btn--danger"
            onClick={() => {
              onEliminar(wine._id);
              swipe.cerrar();
            }}
            aria-label={`Eliminar ${nombre}`}
          >
            <Icon name="trash" size={20} />
          </button>
        </div>
      )}

      <div
        className="wine-row__head"
        style={swipe.desplazamiento ? { transform: `translateX(${swipe.desplazamiento}px)` } : undefined}
        data-arrastrando={swipe.arrastrando ? "" : undefined}
        {...swipe.manejadores}
      >
        <button
          type="button"
          className={`wine-row__main ${conCantidad ? "wine-row__main--con-cantidad" : ""}`.trim()}
          {...mantener.handlers}
          onClick={() => {
            // Mantener apretado entra en la selección: el toque que viene al soltar no abre la ficha.
            if (mantener.fueLarga()) return undefined;
            // Con las acciones a la vista, el primer toque las guarda.
            if (swipe.abierta) return swipe.cerrar();
            if (modoSeleccion) return onSeleccionar(wine._id);
            return onAbrirFicha(wine);
          }}
          aria-pressed={modoSeleccion ? elegido : undefined}
        >
          <span className="wine-row__thumb">
            <WinePhoto
              src={fotoUrl(wine.image, esGrilla ? ALTO_FOTO.grilla : ALTO_FOTO.fila)}
              type={wine.type}
              alt=""
              marca={wine.winery || wine.name}
              artSize={esGrilla ? 132 : 52}
              fit="cover"
            />
            {modoSeleccion && (
              <span className={`wine-row__tick ${elegido ? "is-on" : ""}`} aria-hidden="true">
                {elegido && <Icon name="check" size={16} />}
              </span>
            )}
          </span>

          <span className="wine-row__info">
            <span className="wine-row__name">{nombre}</span>
            {(sub || (esGrilla && estrella)) && (
              <span className="wine-row__sub">
                <span className="wine-row__datos">{sub}</span>
                {esGrilla && estrella}
              </span>
            )}
            {dato && <span className="wine-row__dato">{dato}</span>}
          </span>
          {!esGrilla && estrella}
        </button>

        {/* Hermano del botón de la fila y no hijo: un botón adentro de otro no es HTML válido. */}
        {conCantidad && (
          <button
            type="button"
            className="wine-row__qty"
            onClick={() => onStock(wine)}
            disabled={isPending}
            aria-haspopup="dialog"
            aria-label={
              stock > 0 ? `${stock === 1 ? "1 botella" : `${stock} botellas`} de ${nombre}` : `Volví a comprar ${nombre}`
            }
          >
            {stock > 0 ? stock : <Icon name="plus" size={20} strokeWidth="1.75" />}
          </button>
        )}
      </div>
    </article>
  );
}

export default memo(WineRow);
