import BottomSheet from "./BottomSheet";
import Estrellas from "./Estrellas";
import ReemplazarOpinion from "./ReemplazarOpinion";
import { useOpinion } from "../hooks/useOpinion";
import { renglonDe } from "../utils/renglonVino";
import { wineDisplayName } from "../utils/wineIdentity";

/** La salida «Puntuar» del aviso de «Tomé una»: cinco estrellas y nada más. */
export function HojaDeEstrellas({ wine, opinion, onClose }) {
  return (
    <BottomSheet isOpen corta onClose={onClose} title={wineDisplayName(wine)} description={renglonDe(wine) || undefined}>
      <Estrellas
        className="estrellas--hoja"
        size={36}
        valor={opinion.rating}
        disabled={opinion.saving}
        // Tocar la que ya estaba es confirmar, no borrar (eso se hace desde la ficha). Se cierra sin publicar sólo si ya
        // está publicada para ESTE vino: la reseña es de la etiqueta y puede venir de otra cosecha.
        onElegir={(v) =>
          opinion.mine?.rating === v && !opinion.otraCosecha && Number(wine.rating) === v ? onClose() : opinion.confirmar(v)
        }
      />
      <p className="estrellas__nota">Se publica con tu nombre.</p>
    </BottomSheet>
  );
}

/** La misma hoja con su propia opinión, para donde no hay ficha (Mi Bodega). Se cierra al quedar publicada. */
export default function PuntuarSheet({ wine, onRated, onClose }) {
  const opinion = useOpinion({
    name: wine.name,
    winery: wine.winery,
    varietal: wine.varietal,
    vintage: wine.vintage,
    inicial: wine.rating,
    onRated: (valor) => {
      onRated(wine, valor);
      onClose();
    },
  });
  return (
    <>
      <HojaDeEstrellas wine={wine} opinion={opinion} onClose={onClose} />
      <ReemplazarOpinion opinion={opinion} />
    </>
  );
}
