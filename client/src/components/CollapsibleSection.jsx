import { useId, useState } from "react";
import Icon from "./Icon";
import "./CollapsibleSection.css";

/**
 * Una fila que se abre en el lugar: título, un dato (`hint`) que dice qué hay adentro sin abrirla, y un chevron.
 * Con `abierto` y `onToggle` la maneja quien la usa.
 */
export default function CollapsibleSection({ title, hint, children, defaultOpen = false, id, abierto, onToggle }) {
  const [propio, setPropio] = useState(defaultOpen);
  const estaAbierto = abierto ?? propio;
  const auto = useId();
  const panelId = `${id || auto}-panel`;

  return (
    <section className={`collapsible ${estaAbierto ? "is-open" : ""}`} id={id}>
      <button
        type="button"
        className="collapsible__head"
        onClick={() => (onToggle ? onToggle(!estaAbierto) : setPropio(!estaAbierto))}
        aria-expanded={estaAbierto}
        aria-controls={panelId}
      >
        <span className="collapsible__title">{title}</span>
        {hint && <span className="collapsible__hint">{hint}</span>}
        <Icon name="chevron-right" size={18} strokeWidth="1.75" className="collapsible__caret" />
      </button>

      {/* El alto se anima con grid (0fr a 1fr). Lo que se encoge es `__panel`, sin relleno: el relleno va en
          `__panel-inner`, o asoma con la fila cerrada. `inert`: cerrada, lo de adentro no recibe el foco. */}
      <div className="collapsible__panel-wrap" aria-hidden={!estaAbierto} inert={!estaAbierto}>
        <div className="collapsible__panel" id={panelId}>
          <div className="collapsible__panel-inner">{children}</div>
        </div>
      </div>
    </section>
  );
}
