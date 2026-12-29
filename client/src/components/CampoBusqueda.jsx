import { useRef } from "react";
import Icon from "./Icon";
import "./CampoBusqueda.css";

/** El buscador de Descubrí y de Mi Bodega: siempre a la vista, con borde. La ✕ aparece cuando hay algo que borrar. */
export default function CampoBusqueda({ value, onChange, placeholder, ariaLabel, onFocus, onBlur }) {
  const campoRef = useRef(null);

  const limpiar = () => {
    onChange("");
    // La ✕ desaparece al borrar: sin esto el foco se perdería, y en el celular se cerraría el teclado.
    campoRef.current?.focus();
  };

  return (
    <form
      className="campo-busqueda"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        // Los resultados ya están a la vista: "Buscar" en el teclado sólo tiene que correrlo.
        campoRef.current?.blur();
      }}
    >
      <Icon name="search" size={20} className="campo-busqueda__icono" />
      <input
        ref={campoRef}
        type="search"
        className="campo-busqueda__input"
        placeholder={placeholder}
        aria-label={ariaLabel}
        autoComplete="off"
        enterKeyHint="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) limpiar();
        }}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      {value && (
        <button type="button" className="campo-busqueda__limpiar" onClick={limpiar} aria-label="Limpiar búsqueda">
          <Icon name="x" size={18} />
        </button>
      )}
    </form>
  );
}
