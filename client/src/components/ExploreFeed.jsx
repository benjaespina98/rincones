import { useState } from "react";
import TrackedCard from "./TrackedCard";
import DailyLesson from "./DailyLesson";
import "./Fila.css";
import "../styles/shared/DiscoverSections.css";

/* El rótulo de tipo por fila sólo aporta si el grupo mezcla tipos. */
const Items = ({ grupo }) => {
  const mixto = new Set(grupo.items.map((i) => i.type)).size > 1;
  return grupo.items.map((item) => <TrackedCard key={item.id} item={item} variant="row" showType={mixto} />);
};

/**
 * "Aprender": una lista. Arriba el concepto del día y el primer grupo con contenido (las lecturas); videos,
 * cursos y música aparecen con "Ver todo", cada grupo con su nombre.
 */
export default function ExploreFeed({ groups = [], stats, seed = 0 }) {
  const [abierto, setAbierto] = useState(false);
  const [primero, ...otros] = groups.filter((g) => g.items.length > 0);
  // Lo pagado no queda escondido detrás de "Ver todo".
  const pagados = otros.flatMap((g) => g.items.filter((i) => i.sponsored));
  const resto = otros
    .map((g) => ({ ...g, items: g.items.filter((i) => !i.sponsored) }))
    .filter((g) => g.items.length > 0);

  return (
    <section className="explore" aria-labelledby="explore-titulo">
      <h2 id="explore-titulo" className="titulo-seccion">Aprender</h2>
      <div className="explore__lista">
        <DailyLesson stats={stats} seed={seed} />
        {primero && <Items grupo={primero} />}
        {pagados.map((item) => (
          <TrackedCard key={item.id} item={item} variant="row" />
        ))}
      </div>

      {abierto &&
        resto.map((g) => (
          <div className="explore__grupo" key={g.id}>
            <h3 className="explore__rotulo">{g.label}</h3>
            <Items grupo={g} />
          </div>
        ))}

      {resto.length > 0 && (
        <button type="button" className="explore__todo" aria-expanded={abierto} onClick={() => setAbierto((v) => !v)}>
          {abierto ? "Ver menos" : "Ver todo"}
        </button>
      )}
    </section>
  );
}
