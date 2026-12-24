import { useId, useState } from "react";
import ConceptTerm from "./ConceptTerm";
import LoadingSkeleton from "./LoadingSkeleton";
import ErrorState from "./ErrorState";
import { TEMPERATURAS } from "../utils/servicio";

/** Del quinto en adelante, un aroma o un plato ya no distingue a este vino de otro. */
const MAX = 4;

/** La escala de 1 a 5, en palabras. Un 3 es el medio, no el extremo alto. */
const PALABRAS = {
  body: ["Liviano", "Liviano", "Medio", "Corpulento", "Corpulento"],
  tannin: ["taninos sedosos", "taninos sedosos", "taninos medios", "taninos firmes", "taninos firmes"],
  acidity: ["Suave", "Suave", "Media", "Fresca", "Fresca"],
  sweetness: ["Seco", "Seco", "Semiseco", "Dulce", "Dulce"],
};
const palabra = (eje, valor) =>
  Number.isFinite(valor) ? PALABRAS[eje][Math.min(Math.max(Math.round(valor), 1), 5) - 1] : "";

/** Lo que ya dice la fila «Servir» no se repite en el texto. */
const LO_DICE_SERVIR =
  /(\d\s*°|grados|temperatura|decant|airea|aire|abrila|abrirla|media hora antes|heladera)/i;

const sinRepetir = (texto) =>
  (String(texto || "").match(/[^.!?]+[.!?]*/g) || [])
    .filter((f) => f.trim() && !LO_DICE_SERVIR.test(f))
    .join(" ")
    .trim();

/** Lo que se ve sin abrir: el resumen entero si es corto; si es largo, sus primeras oraciones. */
const partirResumen = (texto) => {
  const entero = String(texto || "").trim();
  if (entero.length <= 150) return [entero, ""];
  // Se corta sólo en un punto seguido de espacio: «13.5%» no es el fin de una oración.
  const oraciones = entero.match(/[\s\S]+?(?:[.!?](?=\s|$)|$)/g) || [entero];
  let visible = "";
  let i = 0;
  while (i < oraciones.length && visible.length < 60) visible += oraciones[i++];
  return [visible.trim(), oraciones.slice(i).join("").trim()];
};

/** "Ciruela, cereza, vainilla". */
const enLinea = (lista) => {
  const t = (Array.isArray(lista) ? lista : []).slice(0, MAX).join(", ");
  return t ? t[0].toUpperCase() + t.slice(1) : "";
};

function Filas({ filas }) {
  const conValor = filas.filter((f) => f.valor);
  if (conValor.length === 0) return null;
  return (
    <dl className="ficha-filas">
      {conValor.map(({ rotulo, valor, concepto, ctx }) => (
        <div key={rotulo}>
          <dt>
            {concepto ? (
              <ConceptTerm id={concepto} ctx={ctx}>
                {rotulo}
              </ConceptTerm>
            ) : (
              rotulo
            )}
          </dt>
          <dd>{valor}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * «El vino»: cómo es, en dos renglones y cuatro filas (cuerpo, aromas, servir, va con). El resto se abre con «Leer más».
 * La genera la IA; si es del estilo y no de esta botella, se dice «Aproximado».
 */
export default function WineAbout({ loading, failed, info, onRetry, wine }) {
  const [abierto, setAbierto] = useState(false);
  const masId = useId();

  if (!loading && !failed && !info) return null;

  const [arranque, resto] = partirResumen(info?.summary);
  const detalle = sinRepetir(info?.body);
  const e = info?.structure;
  const ctx = { wine, info };

  // Los blancos y espumantes vienen con taninos en 1: ahí el dato no dice nada.
  const taninos = Number(e?.tannin) > 1 ? palabra("tannin", e.tannin) : "";
  const cuerpo = [palabra("body", e?.body), taninos].filter(Boolean).join(", ");
  const temperatura = info?.serve || TEMPERATURAS[wine?.type] || "";
  const airear = wine?.type === "red" && Number(e?.tannin) >= 4;

  const principales = [
    { rotulo: "Cuerpo", valor: cuerpo, concepto: "cuerpo", ctx },
    // Sin estructura, el perfil dice lo mismo en palabras. Nunca los dos: a veces no coinciden.
    { rotulo: "Perfil", valor: e ? "" : enLinea(info?.profile) },
    { rotulo: "Aromas", valor: enLinea(info?.aromas), concepto: "crianza", ctx },
    {
      rotulo: "Servir",
      valor: temperatura && `${temperatura}${airear ? ", abierto 30 min antes" : ""}`,
      concepto: "temperatura",
      ctx: { ...ctx, serve: temperatura },
    },
    { rotulo: "Va con", valor: enLinea(info?.foodPairing) },
  ];
  const secundarias = [
    { rotulo: "Acidez", valor: palabra("acidity", e?.acidity), concepto: "acidez", ctx },
    { rotulo: "Dulzor", valor: palabra("sweetness", e?.sweetness) },
    { rotulo: "Alcohol", valor: info?.alcohol ? `${info.alcohol}%` : "" },
  ];
  const hayMas = Boolean(info && (resto || detalle || info.funFact || secundarias.some((f) => f.valor)));

  return (
    <section className="ficha-seccion wine-about">
      <h3 title="Descripción orientativa generada con IA">
        El vino
        {info && !info.known && <span className="wine-about__tag">Aproximado</span>}
      </h3>

      {loading && <LoadingSkeleton type="inline" count={3} />}
      {failed && !loading && <ErrorState title="No se pudo generar la descripción" onRetry={onRetry} compact />}

      {info && !loading && (
        <>
          {arranque && <p className="wine-about__summary">{arranque}</p>}
          <Filas filas={principales} />
          {hayMas && (
            <>
              <div id={masId} className="wine-about__more" aria-hidden={!abierto} inert={!abierto}>
                <div className="wine-about__more-inner">
                  <Filas filas={secundarias} />
                  {[resto, detalle, info.funFact].filter(Boolean).map((t) => (
                    <p key={t} className="wine-about__summary">
                      {t}
                    </p>
                  ))}
                </div>
              </div>
              <button
                type="button"
                className="ficha-enlace"
                onClick={() => setAbierto((v) => !v)}
                aria-expanded={abierto}
                aria-controls={masId}
              >
                {abierto ? "Leer menos" : "Leer más"}
              </button>
            </>
          )}
        </>
      )}
    </section>
  );
}
