import { useCallback, useEffect, useState } from "react";
import CollapsibleSection from "./CollapsibleSection";
import StarRating from "./StarRating";
import ErrorState from "./ErrorState";
import { getWineReviews } from "../services/reviewApi";
import { avatarColor } from "../utils/identity";
import { puntajeDe } from "../utils/renglonVino";
import "./WineReviews.css";

/**
 * La inicial de quien firma.
 *
 * No usa `initials()` de utils/identity porque acá no hay un usuario: la reseña
 * viaja con el nombre de pila y nada más (el server nunca expone apellido ni
 * mail — ver `publishReview`). Una sola letra, entonces, y no dos.
 */
const inicialDe = (nombre) => String(nombre || "?").trim().charAt(0).toUpperCase() || "?";

/** Las opiniones de los demás, con el promedio en la fila (la tuya cuenta). La tuya se maneja en WineOpinion. */
/** Desde cuántas opiniones el desglose por estrella dice algo. */
const MINIMO_PARA_DESGLOSE = 3;

export default function WineReviews({ name, winery = "", varietal = "" }) {

  const [state, setState] = useState({ summary: null, mine: null, reviews: [] });
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    if (!name) return;
    try {
      setLoading(true);
      setFailed(false);
      const data = await getWineReviews(name, winery, varietal);
      setState(data);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [name, winery, varietal]);

  useEffect(() => { load(); }, [load]);

  const fmtDate = (d) =>
    d ? new Date(d).toLocaleDateString("es-AR", { month: "short", year: "numeric" }) : "";

  if (loading) return null;
  if (failed) {
    return (
      <ErrorState title="No se pudieron cargar las opiniones" hint="Probá de nuevo en un momento." onRetry={load} compact />
    );
  }

  // Sin opiniones de otra gente no hay fila: abrir una lista vacía es una promesa incumplida.
  const { summary, reviews } = state;
  if (!summary || reviews.length === 0) return null;

  return (
    <CollapsibleSection
      title="Opiniones"
      hint={`${puntajeDe(summary.avg)} · ${summary.count} ${summary.count === 1 ? "opinión" : "opiniones"}`}
    >
      {/* Con menos de tres, el reparto no dice nada que el promedio no diga. */}
      {summary.dist && summary.count >= MINIMO_PARA_DESGLOSE && (
        <ul className="wine-score__bars">
          {[5, 4, 3, 2, 1].map((estrellas) => {
            const n = summary.dist[estrellas - 1] || 0;
            return (
              <li key={estrellas}>
                <span className="wine-score__star">{estrellas}★</span>
                <span className="wine-score__bar" aria-hidden="true">
                  <span style={{ width: `${Math.round((n / summary.count) * 100)}%` }} />
                </span>
                <span className="wine-score__n">{n}</span>
              </li>
            );
          })}
        </ul>
      )}
      <ul className="review-list">
        {reviews.map((r) => (
          <li key={r._id} className="review-card">
            <div className="review-card__head">
              <span className="review-card__author">
                <span className={`review-card__avatar avatar-color--${avatarColor(r.authorAvatar)}`} aria-hidden="true">
                  {inicialDe(r.authorName)}
                </span>
                {r.authorName || "Alguien"}
              </span>
              {/* La cosecha que tomó esa persona: no parte el promedio, pero un 2019 y un 2024 no son la misma botella. */}
              <span className="review-card__date">
                {[r.vintage && `cosecha ${r.vintage}`, fmtDate(r.createdAt)].filter(Boolean).join(" · ")}
              </span>
            </div>
            <StarRating value={r.rating} size="sm" />
            {r.text && <p className="review-card__text">{r.text}</p>}
          </li>
        ))}
      </ul>
    </CollapsibleSection>
  );
}
