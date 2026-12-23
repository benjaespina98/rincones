import Pasos from "./Pasos";
import Estrellas from "./Estrellas";
import "./BottomSheet.css";
import "./TengoOTome.css";

const CAJAS = [6, 12];

/**
 * "Lo tengo" / "Ya lo tomé" y lo que cada respuesta pregunta: cuántas botellas, o tu puntaje.
 *
 * Es la misma pregunta al escanear (ScanReview) y al agregar desde la búsqueda (AddToCellarSheet), así que vive en un
 * solo lugar. El estado es de quien lo usa: volver a «Lo tengo» recupera la cantidad que ya habías elegido.
 */
export default function TengoOTome({ destino, onDestino, cantidad, onCantidad, puntaje, onPuntaje, disabled = false }) {
  return (
    <div className="destino">
      <div className="destino__opciones" role="group" aria-label="¿La tenés o ya la tomaste?">
        {[
          ["tengo", "Lo tengo"],
          ["tomado", "Ya lo tomé"],
        ].map(([id, texto]) => (
          <button key={id} type="button" aria-pressed={destino === id} onClick={() => onDestino(id)} disabled={disabled}>
            {texto}
          </button>
        ))}
      </div>

      {destino === "tengo" ? (
        <>
          <div className="sheet-fila" role="group" aria-label="Botellas">
            <span>Botellas</span>
            <Pasos valor={cantidad} onChange={onCantidad} min={1} disabled={disabled} />
          </div>
          <div className="destino__cajas">
            {CAJAS.map((n) => (
              <button key={n} type="button" onClick={() => onCantidad(n)} disabled={disabled}>
                Caja de {n}
              </button>
            ))}
          </div>
        </>
      ) : (
        <div className="sheet-fila">
          <span>
            Tu puntaje
            <small className="destino__nota">Sólo lo ves vos</small>
          </span>
          {/* Tocar la misma estrella saca el puntaje. */}
          <Estrellas
            className="destino__estrellas"
            ariaLabel="Tu puntaje"
            valor={puntaje}
            onElegir={(n) => onPuntaje(n === puntaje ? 0 : n)}
            disabled={disabled}
          />
        </div>
      )}
    </div>
  );
}
