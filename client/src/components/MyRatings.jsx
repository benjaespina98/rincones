import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Puntaje from "./Puntaje";
import LoadingSkeleton from "./LoadingSkeleton";
import ErrorState from "./ErrorState";
import EmptyState from "./EmptyState";
import { getMyReviews } from "../services/reviewApi";
import "./MyRatings.css";

/** Lo que puntuaste y publicaste. A diferencia del diario, esto es público. */
export default function MyRatings() {
  const navigate = useNavigate();
  const [reviews, setReviews] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setFailed(false);
      setReviews(await getMyReviews());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  /* Si el vino sigue en tu bodega, tu ficha; si no, la del catálogo, armada con los datos que trae la reseña. */
  const abrirVino = (r) => {
    if (r.wineId) return navigate(`/vino/${r.wineId}`);
    return navigate("/descubrir/vino", {
      state: { wine: { name: r.name, winery: r.winery, varietal: r.varietal, vintage: r.vintage } },
    });
  };

  if (loading) return <LoadingSkeleton type="inline" count={4} />;

  if (failed) {
    return <ErrorState title="No se pudieron cargar tus valoraciones" onRetry={load} compact />;
  }

  if (reviews.length === 0) {
    return (
      <EmptyState
        illustration="resenas"
        title="Todavía no puntuaste ningún vino"
        hint="Las estrellas están en la ficha de cada botella, arriba de tus momentos."
        actionLabel="Elegir un vino para puntuar"
        onAction={() => navigate("/bodega")}
      />
    );
  }

  return (
    <>
      <p className="myrat__nota">Son públicas: las ve, con tu nombre, quien busque el vino.</p>
      <ul className="myrat" aria-label="Tus valoraciones">
        {reviews.map((r) => {
          const sub = [r.winery, r.vintage].filter(Boolean).join(" · ");
          return (
            <li key={r._id}>
              <button type="button" className="myrat__fila" onClick={() => abrirVino(r)} aria-label={`Ver ${r.name}`}>
                <span className="myrat__arriba">
                  <span className="myrat__nombre">{r.name}</span>
                  <Puntaje valor={r.rating} />
                </span>
                {sub && <span className="myrat__sub">{sub}</span>}
                {r.text && <span className="myrat__texto">{r.text}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
