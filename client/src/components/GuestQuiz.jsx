import { useState } from "react";
import BottomSheet from "./BottomSheet";
import Icon from "./Icon";
import WineArtwork from "./WineArtwork";
import { grapeTrait } from "../data/wineConcepts";
import { candidatos, preguntas } from "../utils/guestElegir";
import { claveDeVino } from "../utils/guestFavoritos";
import { tapHaptic } from "../utils/haptics";

/** "Descubrí tu vino": preguntas de un toque que terminan en una botella del catálogo. */
export default function GuestQuiz({ isOpen, onClose, vinos, favoritos, onAlternar }) {
  const [respuestas, setRespuestas] = useState({});
  const [vuelta, setVuelta] = useState(0);
  const pendiente = preguntas(respuestas).find((p) => !respuestas[p.id]);
  const lista = pendiente ? [] : candidatos(vinos, respuestas);
  const vino = lista.length ? lista[vuelta % lista.length] : null;
  const guardado = vino && favoritos.some((f) => claveDeVino(f) === claveDeVino(vino));
  const rasgo = vino ? grapeTrait(vino.varietal) : "";

  const empezarDeNuevo = () => {
    setRespuestas({});
    setVuelta(0);
  };

  return (
    <BottomSheet isOpen={isOpen} onClose={onClose} title={pendiente ? pendiente.titulo : "Probá este"}>
      <div key={pendiente?.id || claveDeVino(vino || {})} className="guest__ficha guest__aparece">
        {pendiente &&
          pendiente.opciones.map((o) => (
            <button
              key={o.id}
              type="button"
              className="guest__opcion"
              onClick={() => {
                tapHaptic();
                setRespuestas((r) => ({ ...r, [pendiente.id]: o.id }));
              }}
            >
              {o.label}
            </button>
          ))}
        {!pendiente && !vino && <p className="guest__estado">No tenemos un vino así para mostrar.</p>}
        {vino && (
          <>
            <span className="guest__botella">
              <WineArtwork type={vino.type} marca={vino.winery} size={156} />
            </span>
            <div className="guest__resultado">
              <h3>{vino.name}</h3>
              <p>{[vino.winery, vino.varietal, vino.region].filter(Boolean).join(" · ")}</p>
              {rasgo && <p>Esperá {rasgo}.</p>}
            </div>
            <button type="button" className="guest__principal" onClick={() => onAlternar(vino)}>
              <Icon name="heart" size={18} filled={guardado} /> {guardado ? "Guardado en Favoritos" : "Guardar"}
            </button>
            {lista.length > 1 && (
              <button type="button" className="guest__opcion" onClick={() => setVuelta((n) => n + 1)}>
                Otra opción
              </button>
            )}
          </>
        )}
        {!pendiente && (
          <button type="button" className="guest__reintentar" onClick={empezarDeNuevo}>
            Empezar de nuevo
          </button>
        )}
      </div>
    </BottomSheet>
  );
}
