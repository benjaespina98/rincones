import Icon from "./Icon";

/**
 * El panel que se abre debajo de una fila de Mi Bodega.
 *
 * De arriba abajo: la descripción del vino (si la ficha la tiene), una línea apagada con lo que sirve
 * para reconocer la botella y las acciones: marcar como tomado, guardar en Favoritos y eliminar, cada
 * una con su ícono y su texto.
 *
 * El stock NO se toca acá: vive en el stepper de la fila ("−" es "tomé una botella", "+" suma una).
 */
export default function WineRowPanel({
  wine,
  /** "Tomado 2 veces · hoy", cuando la fila no lo está diciendo ya. */
  tomado = "",
  isPending,
  nuncaFueTuyo,
  enCava,
  onToggleTasted,
  onToggleFavorite,
  onEliminar,
}) {
  // Salida de Gemini o texto de la persona: dato no confiable, va como texto plano.
  const descripcion = wine.description?.summary || wine.notes || "";
  const datos = [
    wine.varietal,
    wine.vintage,
    wine.region,
    wine.cellar?.location,
    wine.purchase?.price > 0 ? `$${Number(wine.purchase.price).toLocaleString("es-AR")}` : "",
  ].filter(Boolean);
  const linea = [nuncaFueTuyo && "Lo tomaste afuera", enCava && `En tu cava hace ${enCava}`, ...datos]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className="wine-row__expand">
      {descripcion && <p className="wine-row__descripcion">{descripcion}</p>}
      {linea && <p className="wine-row__resumen">{linea}</p>}
      {tomado && <p className="wine-row__resumen">{tomado}</p>}

      <div className="wine-row__acciones">
        <button type="button" className="wine-row__accion" onClick={() => onToggleTasted(wine)} disabled={isPending}>
          <Icon name={wine.tasted ? "refresh" : "check"} size={18} />
          <span>{wine.tasted ? "Sacar de tomados" : "Ya lo tomé"}</span>
        </button>

        <button
          type="button"
          className={`wine-row__accion ${wine.favorite ? "is-fav" : ""}`}
          onClick={() => onToggleFavorite(wine)}
          disabled={isPending}
          aria-pressed={!!wine.favorite}
        >
          <Icon name="heart" filled={wine.favorite} size={18} />
          <span>Guardar</span>
        </button>

        <button
          type="button"
          className="wine-row__accion wine-row__accion--peligro"
          onClick={() => onEliminar(wine._id)}
          disabled={isPending}
        >
          <Icon name="trash" size={18} />
          <span>Eliminar</span>
        </button>
      </div>
    </div>
  );
}
