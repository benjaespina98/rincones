import Icon from "./Icon";
import "./RespuestaAcciones.css";

/**
 * El pulgar (sólo si la respuesta quedó guardada: apunta al mensaje por su id; tocarlo de nuevo lo quita) y "Otra
 * opción", que reemplaza en su lugar la última respuesta.
 */
export default function RespuestaAcciones({ mensaje, esUltima, ocupado, onPulgar, onOtra }) {
  const puedeOpinar = Boolean(mensaje.mensajeId);
  // Las respuestas calculadas con la bodega (p. ej. «el último que tomé») repetirían lo mismo.
  const puedeOtra = esUltima && !mensaje.sinAlternativa;
  if (!puedeOpinar && !puedeOtra) return null;

  return (
    <div className="resp-acciones">
      {puedeOpinar && (
        <>
          <button
            type="button"
            className={`resp-acciones__pulgar${mensaje.feedback === "up" ? " is-on" : ""}`}
            aria-pressed={mensaje.feedback === "up"}
            aria-label="Me sirvió"
            onClick={() => onPulgar(mensaje, "up")}
          >
            <Icon name="thumb-up" size={16} />
          </button>
          <button
            type="button"
            className={`resp-acciones__pulgar${mensaje.feedback === "down" ? " is-on is-down" : ""}`}
            aria-pressed={mensaje.feedback === "down"}
            aria-label="No me sirvió"
            onClick={() => onPulgar(mensaje, "down")}
          >
            <Icon name="thumb-down" size={16} />
          </button>
        </>
      )}
      {puedeOtra && (
        <button type="button" className="resp-acciones__otra" disabled={ocupado} onClick={onOtra}>
          Otra opción
        </button>
      )}
    </div>
  );
}
