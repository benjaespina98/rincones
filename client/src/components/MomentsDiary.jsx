import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import EmptyState from "./EmptyState";
import Puntaje from "./Puntaje";
import WinePhoto from "./WinePhoto";
import LoadingSkeleton from "./LoadingSkeleton";
import ErrorState from "./ErrorState";
import { getAllMoments } from "../services/wineApi";
import { OCCASION_LABELS, EMOTION_LABELS } from "../data/momentOptions";
import "./MomentsDiary.css";

/** Tu diario: los momentos de todos tus vinos, en orden. Es privado, y lo dice. */

const MAX_VISIBLES = 20;

/** Desde cuántos momentos vale la pena sacar conclusiones. */
const MINIMO_PARA_RESUMIR = 3;

/**
 * Las tres preguntas que uno le hace a un diario, contestadas con lo que ya está
 * en pantalla: cuántas noches van este año, cuál es el vino que más repetiste y
 * con quién solés tomar.
 *
 * Sale de los momentos ya cargados, así que no cuesta ninguna consulta. Cada
 * dato aparece SÓLO si es cierto: sin compañías anotadas no se inventa una, y un
 * vino que aparece una sola vez no es "el que más repetís".
 */
const resumirMomentos = (moments) => {
  if (moments.length < MINIMO_PARA_RESUMIR) return "";

  const añoActual = new Date().getFullYear();
  const esteAño = moments.filter(
    (m) => new Date(m.consumedAt).getFullYear() === añoActual
  ).length;

  const masFrecuente = (valores) => {
    const cuenta = new Map();
    for (const v of valores.filter(Boolean)) cuenta.set(v, (cuenta.get(v) || 0) + 1);
    let top = null;
    for (const [valor, n] of cuenta) if (!top || n > top.n) top = { valor, n };
    return top && top.n > 1 ? top : null;
  };

  const vino = masFrecuente(moments.map((m) => m.wine?.name || m.wineSnapshot?.name));
  const compañía = masFrecuente(moments.map((m) => (m.companions || "").trim()));

  const partes = [
    esteAño > 0 &&
      `${esteAño} ${esteAño === 1 ? "noche anotada" : "noches anotadas"} en ${añoActual}`,
    vino && `el que más repetiste es ${vino.valor}`,
    compañía && `casi siempre con ${compañía.valor}`,
  ].filter(Boolean);

  if (partes.length === 0) return "";
  // Mayúscula al principio y punto al final: es una frase, no una lista de datos.
  const frase = partes.join(" · ");
  return frase.charAt(0).toUpperCase() + frase.slice(1) + ".";
};

const fecha = (d) =>
  d
    ? new Date(d).toLocaleDateString("es-AR", { day: "numeric", month: "long", year: "numeric" })
    : "";

export default function MomentsDiary() {
  const navigate = useNavigate();
  const [moments, setMoments] = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [verTodos, setVerTodos] = useState(false);

  const load = useCallback(async () => {
    try {
      setLoading(true);
      setFailed(false);
      setMoments(await getAllMoments());
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (loading) return <LoadingSkeleton type="inline" count={4} />;
  if (failed) return <ErrorState title="No se pudo cargar tu diario" onRetry={load} compact />;
  if (moments.length === 0) {
    return (
      <EmptyState
        illustration="diario"
        title="Todavía no anotaste ninguna noche"
        hint="En la ficha de un vino podés anotar con quién lo tomaste, dónde y con qué. Sólo lo ves vos."
        actionLabel="Ver los que ya tomaste"
        onAction={() => navigate("/bodega?filter=probados")}
      />
    );
  }

  const visibles = verTodos ? moments : moments.slice(0, MAX_VISIBLES);
  const resumen = resumirMomentos(moments);

  return (
    <section className="diary" aria-label="Tu diario de momentos">
      <p className="diary__private">Sólo lo ves vos.</p>
      {resumen && <p className="diary__resumen">{resumen}</p>}

      <ul className="diary__list">
        {visibles.map((m) => {
          const dato = [
            OCCASION_LABELS[m.occasion] || m.occasion,
            m.companions,
            m.place,
            EMOTION_LABELS[m.emotion] || m.emotion,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <li key={m._id}>
              {/* Si el vino ya no está en la bodega el momento se lee igual (el nombre viene guardado): sólo no
                  tiene ficha adonde ir. */}
              <button
                type="button"
                className="diary-entry"
                onClick={() => navigate(`/vino/${m.wine._id}`)}
                disabled={!m.enBodega || !m.wine?._id}
              >
                <span className="diary-entry__foto">
                  <WinePhoto
                    src={m.wine?.image}
                    type={m.wine?.type || "unknown"}
                    alt=""
                    artSize={48}
                    marca={m.wine?.winery || m.wine?.name}
                  />
                </span>
                <span className="diary-entry__texto">
                  <span className="diary-entry__nombre">{m.wine?.name || "Vino sin nombre"}</span>
                  <span className="diary-entry__dato">
                    {fecha(m.consumedAt)}
                    {!m.enBodega && " · ya no está en tu bodega"}
                  </span>
                  {dato && <span className="diary-entry__dato">{dato}</span>}
                  {m.notes && <span className="diary-entry__notas">{m.notes}</span>}
                </span>
                {m.rating > 0 && <Puntaje valor={m.rating} />}
              </button>
            </li>
          );
        })}
      </ul>

      {moments.length > MAX_VISIBLES && (
        <button type="button" className="diary__mas" onClick={() => setVerTodos((v) => !v)} aria-expanded={verTodos}>
          {verTodos ? "Ver menos" : `Ver los ${moments.length}`}
        </button>
      )}
    </section>
  );
}
