import { useId, useState } from "react";
import Icon from "./Icon";
import ConceptTerm from "./ConceptTerm";
import WineStructure from "./WineStructure";
import LoadingSkeleton from "./LoadingSkeleton";
import ErrorState from "./ErrorState";

/**
 * "Sobre este vino": lo que la app sabe del vino, generado con IA.
 *
 * Estaba escrito dos veces —en la ficha de un vino propio y en la del catálogo—
 * y ya había empezado a separarse: un lado tenía un descargo al pie que el otro
 * no. Es la misma información y se ve igual en los dos lados.
 *
 * ── POR QUÉ MUESTRA MENOS DE LO QUE RECIBE ──────────────────────────────────
 * El modelo devuelve más de lo que conviene leer. Dos recortes:
 *
 * 1. El perfil en pastillas ("Cuerpo medio", "Taninos suaves", "Seco") son los
 *    mismos cuatro ejes que las barras, dichos otra vez sin el número —y a veces
 *    en desacuerdo con ellas—. Sólo salen si no hubo barras.
 * 2. Aromas y maridajes se cortan en cuatro. Los primeros son los que definen el
 *    vino; del quinto en adelante son variaciones que ya no lo distinguen de
 *    ningún otro, y la ficha se vuelve una pared de pastillas.
 *
 * ── QUÉ SE VE SIN ABRIR NADA ────────────────────────────────────────────────
 * Todo estaba plegado menos el resumen, y eso enterró justo lo que la ficha
 * tiene de mejor: las barras de perfil. Un párrafo de prosa se lee una vez; las
 * barras y los aromas se miran de un vistazo, se comparan entre botellas y son
 * la razón por la que alguien abre la ficha de un vino que ya conoce. Escondido
 * detrás de un botón, ese vistazo no existe.
 *
 * Arriba, siempre visible: el arranque del resumen, el perfil en barras, los aromas
 * y la graduación. Detrás de «Leer más», que se abre en el lugar: el resto del
 * resumen, el contexto y el «¿sabías que?».
 *
 * ── LO QUE NO SE DICE DOS VECES ─────────────────────────────────────────────
 * La temperatura y el aireado son del Plan, no de acá: ver `sinRepetirElPlan`.
 */

const MAX_CHIPS = 4;

/**
 * Lo que el Plan ya dice, dicho otra vez acá.
 *
 * El modelo escribe `body` como "cómo tomarlo", y ahí adentro entraban la
 * temperatura y el aireado — que son exactamente las dos frases que el Plan
 * pone arriba, en la misma pantalla y como instrucción. El resultado: "abrila
 * media hora antes" a la vista, y cuatro dedos más abajo, detrás de un botón,
 * "conviene decantarlo unos treinta minutos".
 *
 * El prompt ya no las pide (ver `wineAi.service.js`), pero las fichas generadas
 * antes siguen guardadas y se muestran tal cual vinieron: sin este filtro, la
 * repetición se arreglaba sólo para los vinos que se cargaran de acá en
 * adelante. Se corta por oración, así que de un párrafo de tres frases se
 * pierde la que repite y se conservan las otras dos.
 */
const LO_DICE_EL_PLAN =
  /(\d\s*°|grados|temperatura|decant|airea|aire|abrila|abrirla|media hora antes|heladera)/i;

const sinRepetirElPlan = (texto) => {
  const frases = String(texto || "").match(/[^.!?]+[.!?]*/g) || [];
  return frases
    .filter((f) => f.trim() && !LO_DICE_EL_PLAN.test(f))
    .join(" ")
    .trim();
};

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

export default function WineAbout({ loading, failed, info, onRetry, wine }) {
  const [abierto, setAbierto] = useState(false);
  const masId = useId();

  if (!loading && !failed && !info) return null;

  const [arranque, resto] = partirResumen(info?.summary);
  // Lo que queda del "cómo tomarlo" una vez sacado lo que el Plan ya dijo.
  const detalle = sinRepetirElPlan(info?.body);
  // Si no hay nada detrás de lo que ya se ve, no se ofrece abrir nada.
  const hayDetalle = Boolean(info && (resto || detalle || info.funFact));

  return (
    <section className="wine-about wine-group">
      <div className="wine-about__head">
        <h3 title="Descripción orientativa generada con IA">Sobre este vino</h3>
        {info && !info.known && (
          <span className="wine-about__tag" title="Del estilo, no de esta botella">
            Aproximado
          </span>
        )}
      </div>

      {loading && <LoadingSkeleton type="inline" count={3} />}

      {failed && !loading && (
        <ErrorState title="No se pudo generar la descripción" onRetry={onRetry} compact />
      )}

      {info && !loading && (
        <>
          {/* Texto común, que se puede leer y seleccionar; el control va aparte. */}
          {arranque && <p className="wine-about__summary">{arranque}</p>}

          {hayDetalle && (
            <div className="wine-about__disclosure">
              {/* Se abre en el lugar (grid 0fr → 1fr): el contenido queda montado para que haya alto que animar. */}
              <div id={masId} className="wine-about__more" aria-hidden={!abierto} inert={!abierto}>
                <div className="wine-about__more-inner">
                  <div className="wine-about__more-content">
                    {resto && <p className="wine-about__summary">{resto}</p>}
                    {detalle && <p className="wine-about__body">{detalle}</p>}
                    {info.funFact && <p className="wine-about__fact-fun">{info.funFact}</p>}
                  </div>
                </div>
              </div>
              <button
                type="button"
                className="wine-about__toggle"
                onClick={() => setAbierto((v) => !v)}
                aria-expanded={abierto}
                aria-controls={masId}
              >
                {abierto ? "Leer menos" : "Leer más"}
                <Icon name="chevron-down" size={16} />
              </button>
            </div>
          )}

          {/* El perfil en barras, sin nada que tocar: es lo que se mira de un
              vistazo y lo único de la ficha que se puede comparar entre dos
              botellas. `wine` sólo viaja para que los conceptos puedan decir
              "el tuyo es un tinto": la estructura se dibuja igual sin él. */}
          <WineStructure structure={info.structure} wine={wine} />

          {/* Sin barras, las pastillas dicen lo mismo en palabras. Nunca las dos
              cosas: son los mismos cuatro ejes y a veces no coinciden. */}
          {!info.structure && info.profile?.length > 0 && (
            <div className="wine-about__profile">
              {info.profile.map((p) => (
                <span key={p} className="wine-about__pill">{p}</span>
              ))}
            </div>
          )}

          {info.aromas?.length > 0 && (
            <div className="wine-about__block">
              {/* Los aromas a vainilla, coco o tostado no vienen de la uva
                  sino de la madera: el rótulo es el lugar exacto donde esa
                  pregunta aparece. */}
              <span className="wine-about__label">
                <ConceptTerm id="crianza" ctx={{ wine, info }}>Aromas</ConceptTerm>
              </span>
              <div className="wine-about__chips">
                {info.aromas.slice(0, MAX_CHIPS).map((a) => (
                  <span key={a} className="wine-about__chip">{a}</span>
                ))}
              </div>
            </div>
          )}

          {/* La graduación, a la vista: es un dato de una línea que mucha gente
              mira antes de decidir si abre la botella un martes, y estaba
              costando un toque. Al lado de los aromas no agrega scroll —
              comparte renglón con ellos— así que esconderlo no ahorraba nada.

              La temperatura NO se suma acá, aunque sea la otra mitad de la
              pregunta: la dice el Plan, más abajo en esta misma pantalla.
              Repetirla sería exactamente la clase de duplicación que se está
              sacando del resto de la app, y allá se dice mejor: "Servila a
              16-18 °C" es una instrucción, y viene con el aireado cuando el
              vino lo pide. */}
          {info.alcohol && (
            <div className="wine-about__facts">
              <span className="wine-about__fact">
                <strong>{info.alcohol}%</strong> alcohol
              </span>
            </div>
          )}

        </>
      )}
    </section>
  );
}
