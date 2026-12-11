import { Link } from "react-router-dom";
import BottomSheet from "./BottomSheet";
import Icon from "./Icon";
import WineArtwork from "./WineArtwork";
import { CONCEPTS, grapeConceptId } from "../data/wineConcepts";
import { WINE_TYPE_LABELS } from "../data/wineReference";
import { claveDeVino } from "../utils/guestFavoritos";

/** La hoja de un vino para quien no tiene cuenta: sus datos y qué esperar de la uva. Todo es texto fijo. */
export default function GuestWineSheet({ vino, onClose, favoritos, onAlternar }) {
  const guardado = Boolean(vino) && favoritos.some((f) => claveDeVino(f) === claveDeVino(vino));
  const id = vino ? grapeConceptId(vino.varietal) : "";
  // El repaso general de uvas no habla de ESTE vino: si no reconocemos la uva, no se explica nada.
  const uva = id.startsWith("uva:") || id === "corte" ? CONCEPTS[id] : null;
  const datos = vino
    ? [
        ["Uva", vino.varietal],
        ["Tipo", WINE_TYPE_LABELS[vino.type]],
        ["Región", vino.region],
      ].filter(([, valor]) => valor)
    : [];

  return (
    <BottomSheet
      isOpen={Boolean(vino)}
      onClose={onClose}
      title={vino?.name}
      description={vino?.winery}
      footer={
        vino && (
          <div className="guest__ficha">
            <button type="button" className="guest__principal" onClick={() => onAlternar(vino)}>
              <Icon name="heart" size={18} filled={guardado} /> {guardado ? "Guardado en Favoritos" : "Guardar"}
            </button>
            {guardado && (
              <Link to="/register" className="guest__ingresar">
                Creá tu cuenta para no perderlo
              </Link>
            )}
          </div>
        )
      }
    >
      {vino && (
        <div className="guest__ficha">
          <span className="guest__botella">
            <WineArtwork type={vino.type} marca={vino.winery} size={156} />
          </span>
          <dl className="guest__datos">
            {datos.map(([rotulo, valor]) => (
              <div key={rotulo}>
                <dt>{rotulo}</dt>
                <dd>{valor}</dd>
              </div>
            ))}
          </dl>
          {uva && (
            <div className="guest__lectura">
              <h3>{uva.title}</h3>
              {uva.body.map((p) => (
                <p key={p}>{p}</p>
              ))}
              {uva.copa && <p>{uva.copa}</p>}
            </div>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
