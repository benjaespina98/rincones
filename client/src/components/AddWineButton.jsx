import { useLocation, useNavigate } from "react-router-dom";
import Icon from "./Icon";
import { tapHaptic } from "../utils/haptics";
import { ADD_PATH } from "../data/navigation";
import "./AddWineButton.css";

/**
 * ── AGREGAR: LA ACCIÓN PRINCIPAL, EN EL CENTRO DE LA BARRA ────────────────
 *
 * Un círculo de acento con un "+", sin texto visible (el nombre lo da el aria-label; en el sidebar de
 * escritorio sí se escribe "Agregar"). Es un lugar más de la fila, entre Sommelier y Mi Bodega, y no flota
 * sobre el contenido: sobresale unos píxeles de la barra (ver --nav-fab-rise en index.css, que despeja lo que
 * va pegado arriba).
 *
 * Toca y la cámara se abre: si tenés la botella en la mano querés la cámara, no un menú.
 * Importar una foto que ya tenías está adentro del escáner, al lado del disparador.
 */
export default function AddWineButton() {
  const navigate = useNavigate();
  const location = useLocation();
  const enEscaner = location.pathname === ADD_PATH;

  return (
    <button
      type="button"
      className={`add-fab ${enEscaner ? "active" : ""}`}
      aria-current={enEscaner ? "page" : undefined}
      onClick={() => {
        tapHaptic();
        // `modo: "camara"` salta la pantalla de las dos puertas y abre el escáner directo. Viaja
        // por el estado de la navegación y no por la URL: es cómo se entró esta vez, no un lugar
        // al que volver. `replace` estando ya en la carga: si no, cada toque apila una entrada.
        navigate(ADD_PATH, {
          state: { modo: "camara", intento: Date.now() },
          replace: enEscaner,
        });
      }}
      aria-label="Agregar un vino"
      title="Agregar un vino: escaneá la etiqueta, buscalo o cargalo a mano"
    >
      <span className="add-fab__icono" aria-hidden="true">
        <Icon name="plus" size={26} />
      </span>
      {/* Sólo se ve en el sidebar de escritorio; en el teléfono el nombre lo da el aria-label. */}
      <span className="add-fab__texto" aria-hidden="true">Agregar</span>
    </button>
  );
}
