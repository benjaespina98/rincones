import Icon from "./Icon";
import WineArtwork from "./WineArtwork";
import { claveDeVino } from "../utils/guestFavoritos";

/** Lista agrupada de vinos: tocar la fila abre la hoja, el corazón guarda. */
export default function GuestWineList({ vinos, favoritos, onAbrir, onAlternar }) {
  const guardados = new Set(favoritos.map(claveDeVino));
  return (
    <ul className="guest__grupo">
      {vinos.map((v) => {
        const guardado = guardados.has(claveDeVino(v));
        return (
          <li key={claveDeVino(v)}>
            <button type="button" className="guest__fila" onClick={() => onAbrir(v)}>
              <span className="guest__mini">
                <WineArtwork type={v.type} marca={v.winery} size={52} />
              </span>
              <span className="guest__fila-texto">
                <strong>{v.name}</strong>
                <span>{[v.winery, v.varietal].filter(Boolean).join(" · ")}</span>
              </span>
            </button>
            <button
              type="button"
              className="guest__corazon"
              data-activo={guardado || undefined}
              onClick={() => onAlternar(v)}
              aria-label={guardado ? `Quitar ${v.name} de Favoritos` : `Guardar ${v.name} en Favoritos`}
            >
              <Icon name="heart" size={20} filled={guardado} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
