import "./Barras.css";

/** Un ranking corto: nombre, barra proporcional al primero y número. */
export default function Barras({ items, etiqueta }) {
  const max = Math.max(...items.map((i) => i.n), 1);
  return (
    <ul className="barras" aria-label={etiqueta}>
      {items.map(({ nombre, n }) => (
        <li key={nombre}>
          <span className="barras__nombre" title={nombre}>{nombre}</span>
          <span className="barras__riel" aria-hidden="true">
            <span style={{ width: `${(n / max) * 100}%` }} />
          </span>
          <span className="barras__n">{n}</span>
        </li>
      ))}
    </ul>
  );
}
