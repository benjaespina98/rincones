import { Link } from "react-router-dom";
import Icon from "./Icon";
import "./Fila.css";

/**
 * Una fila de lista: título, dato de apoyo y un chevron, con un divisor abajo. Sin caja.
 *
 * `to` la hace un enlace, `onClick` un botón. `valor` va a la derecha, antes del chevron.
 */
export default function Fila({ titulo, sub, valor, to, state, className = "", ...resto }) {
  const contenido = (
    <>
      <span className="fila__texto">
        <span className="fila__titulo">{titulo}</span>
        {sub && <span className="fila__sub">{sub}</span>}
      </span>
      <span className="fila__final">
        {valor !== undefined && valor !== null && <span className="fila__valor">{valor}</span>}
        <Icon name="chevron-right" size={18} />
      </span>
    </>
  );
  const clases = `fila ${className}`.trim();
  return to ? (
    <Link to={to} state={state} className={clases} {...resto}>
      {contenido}
    </Link>
  ) : (
    <button type="button" className={clases} {...resto}>
      {contenido}
    </button>
  );
}
