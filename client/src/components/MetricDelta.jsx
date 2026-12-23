import { variacion } from "../utils/metricLabels";
import "./MetricDelta.css";

/**
 * La variación de una métrica contra el período anterior, en palabras.
 *
 * No depende sólo del color: lleva flecha y texto ("subió 12 %"), y el lector de pantalla
 * recibe la frase completa. Cuando no hay con qué comparar no muestra un 0 ni un "+∞":
 * dice por qué no compara (`motivo`), o no dice nada si no se le pasa uno.
 *
 * `completo` en false quiere decir que el período anterior empieza antes de que hubiera datos:
 * comparar contra un tramo que no se medía mostraría un crecimiento que es un artefacto.
 */
export default function MetricDelta({ actual, anterior, completo = true, motivo = "", parcial = false }) {
  const v = completo ? variacion(actual, anterior) : { tipo: "sin-base", pct: null };

  if (v.tipo === "sin-base") {
    return motivo ? <span className="mdelta mdelta--none">{motivo}</span> : null;
  }

  const pct = String(v.pct).replace(".", ",");
  const texto =
    v.tipo === "igual" ? "Igual que el período anterior" : `${v.tipo === "sube" ? "Subió" : "Bajó"} ${pct} % vs. el período anterior`;
  const flecha = v.tipo === "sube" ? "▲" : v.tipo === "baja" ? "▼" : "=";

  return (
    <span className={`mdelta mdelta--${v.tipo}`}>
      <span aria-hidden="true">{flecha} {v.tipo === "igual" ? "igual" : `${pct} %`}{parcial ? " · parcial" : ""}</span>
      <span className="sr-only">{texto}{parcial ? " (comparación parcial: hoy todavía no terminó)" : ""}</span>
    </span>
  );
}
