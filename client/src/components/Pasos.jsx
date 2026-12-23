import Icon from "./Icon";

/** − n +: el contador de botellas de las hojas. Botones de 44px, sin caja. */
export default function Pasos({ valor, onChange, min = 0, max = 999, disabled = false }) {
  return (
    <span className="sheet-pasos">
      <button
        type="button"
        className="qty-btn"
        onClick={() => onChange(Math.max(min, valor - 1))}
        disabled={disabled || valor <= min}
        aria-label="Una botella menos"
      >
        <Icon name="minus" size={22} strokeWidth="1.75" />
      </button>
      <span className="sheet-pasos__n" aria-live="polite">
        {valor}
      </span>
      <button
        type="button"
        className="qty-btn"
        onClick={() => onChange(Math.min(max, valor + 1))}
        disabled={disabled || valor >= max}
        aria-label="Una botella más"
      >
        <Icon name="plus" size={22} strokeWidth="1.75" />
      </button>
    </span>
  );
}
