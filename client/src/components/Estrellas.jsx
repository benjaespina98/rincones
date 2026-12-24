import { useState } from "react";
import Icon from "./Icon";
import "./Estrellas.css";

/** Cinco estrellas para tocar. `size` es la estrella; el lugar donde responde es de 44px o más. */
export default function Estrellas({ valor = 0, onElegir, size = 26, disabled = false, className = "", ariaLabel = "Puntuar este vino" }) {
  const [encima, setEncima] = useState(0);
  const mostrado = encima || valor;
  return (
    <div className={`estrellas ${className}`.trim()} role="group" aria-label={ariaLabel} onMouseLeave={() => setEncima(0)}>
      {[1, 2, 3, 4, 5].map((v) => (
        <button
          key={v}
          type="button"
          className={`estrellas__btn ${v <= mostrado ? "is-on" : ""}`}
          onClick={() => {
            setEncima(0);
            onElegir(v);
          }}
          // Sólo con mouse: en táctil el «hover» queda pegado y mostraba una estrella que ya no está.
          onPointerEnter={(e) => e.pointerType === "mouse" && setEncima(v)}
          disabled={disabled}
          aria-label={`${v} ${v === 1 ? "estrella" : "estrellas"}`}
          aria-pressed={v <= valor}
        >
          <Icon name="star" filled size={size} />
        </button>
      ))}
    </div>
  );
}
