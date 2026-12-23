import { useEffect, useMemo, useState } from "react";
import Icon from "../components/Icon";
import MetricDelta from "../components/MetricDelta";
import { getAnalyticsSummary } from "../services/analyticsApi";
import { diaCorto as fechaCorta, NUM } from "../utils/format";
import { etiquetaEvento, etiquetaPantalla } from "../utils/metricLabels";
import AdminGrowthSection from "./AdminGrowthSection";
import "./AdminAnalyticsPage.css";

/**
 * El tablero de uso: cuánta gente entra a Rincones y qué mira.
 *
 * ── LA DISTINCIÓN QUE ORDENA TODA LA PANTALLA ───────────────────────────────
 * "Visitantes" son PERSONAS y "Visitas" son PANTALLAS ABIERTAS. Es la misma
 * confusión que había en Mi Bodega entre botellas y etiquetas, y acá importa más
 * todavía: son los dos números que un tablero mal hecho mezcla para reportar
 * diez veces el tamaño real. Cada tarjeta dice explícitamente qué cuenta.
 *
 * Y el más engañoso: los visitantes del período NO son la suma de los diarios
 * —la misma persona entrando lunes y martes es una—. Ese número lo resuelve el
 * server contando hashes distintos sobre todo el rango; acá sólo se muestra.
 *
 * ── POR QUÉ EL GRÁFICO ES UN SVG A MANO ─────────────────────────────────────
 * Es una serie de una sola métrica. Traer una librería de gráficos para esto
 * sumaría peso al bundle de todos los usuarios de la app por una pantalla que
 * sólo vos vas a abrir.
 */

/**
 * Los períodos que se pueden mirar.
 *
 * Llega hasta un año porque los cuadros salen del resumen diario, que no caduca.
 * Antes salían de los eventos crudos —que viven 180 días— y ofrecer un rango más
 * largo habría devuelto listas recortadas sin decir que lo estaban: se leería
 * como "no llegó nadie de ningún lado" cuando en realidad el dato caducó.
 */
const RANGOS = [
  { days: 7, label: "7 días" },
  { days: 30, label: "30 días" },
  { days: 90, label: "90 días" },
  { days: 365, label: "1 año" },
];

/** Las horas, agrupadas como se las mira: no hay que leer 24 números. */
const FRANJAS = [
  { desde: 6, hasta: 11, label: "Mañana" },
  { desde: 12, hasta: 13, label: "Mediodía" },
  { desde: 14, hasta: 19, label: "Tarde" },
  { desde: 20, hasta: 23, label: "Noche" },
  { desde: 0, hasta: 5, label: "Madrugada" },
];

const franjaDe = (hora) =>
  FRANJAS.find((f) => (f.desde <= f.hasta ? hora >= f.desde && hora <= f.hasta : hora >= f.desde || hora <= f.hasta));

/** "2026-07-29" → "29/7". Etiqueta corta para el eje. */
const diaCorto = (day) => {
  const [, m, d] = String(day).split("-");
  return `${Number(d)}/${Number(m)}`;
};

/**
 * El gráfico de la evolución.
 *
 * Es un área con línea, no barras: lo que se quiere leer es la TENDENCIA (¿esto
 * crece?), y con 90 días las barras quedan de un píxel de ancho.
 */
function Grafico({ serie, metrica }) {
  const { path, area, max } = useMemo(() => {
    const valores = serie.map((d) => d[metrica] || 0);
    const techo = Math.max(...valores, 1);
    const ancho = 100;
    const alto = 100;
    const paso = valores.length > 1 ? ancho / (valores.length - 1) : 0;

    const puntos = valores.map((v, i) => {
      const x = valores.length > 1 ? i * paso : ancho / 2;
      const y = alto - (v / techo) * alto;
      return `${x.toFixed(2)},${y.toFixed(2)}`;
    });

    return {
      path: `M ${puntos.join(" L ")}`,
      area: `M 0,${alto} L ${puntos.join(" L ")} L ${ancho},${alto} Z`,
      max: techo,
    };
  }, [serie, metrica]);

  if (serie.length === 0) return null;

  return (
    <div className="an-chart">
      <svg
        viewBox="0 0 100 100"
        preserveAspectRatio="none"
        className="an-chart__svg"
        role="img"
        aria-label={`Evolución diaria de ${metrica === "visitors" ? "personas que entraron" : "pantallas abiertas"}. Máximo en un día: ${max}.`}
      >
        <defs>
          <linearGradient id="anFill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--accent)" stopOpacity="0.42" />
            <stop offset="100%" stopColor="var(--accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#anFill)" />
        {/* vector-effect mantiene el grosor de la línea con el viewBox estirado:
            sin él, `preserveAspectRatio="none"` la deforma. */}
        <path
          d={path}
          fill="none"
          stroke="var(--accent)"
          strokeWidth="2"
          vectorEffect="non-scaling-stroke"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      </svg>

      <div className="an-chart__axis">
        <span>{diaCorto(serie[0].day)}</span>
        <span className="an-chart__max">máx. {max}</span>
        <span>{diaCorto(serie[serie.length - 1].day)}</span>
      </div>
    </div>
  );
}

export default function AdminAnalyticsPage() {
  const [days, setDays] = useState(30);
  // Período elegido a mano. Mientras estén los dos, mandan sobre `days`.
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [metrica, setMetrica] = useState("visitors");

  // Cambia al tocar "Reintentar" y vuelve a disparar la carga sin tener que
  // fingir un cambio de período.
  const [reloadToken, setReloadToken] = useState(0);

  /**
   * El efecto SÓLO sincroniza con el servidor: no toca el estado antes de pedir.
   *
   * Poner `setLoading(true)` acá adentro dispara un render en cascada (y el
   * linter lo marca, con razón). El "estoy cargando" lo enciende quien provoca la
   * carga —el botón de período o el de reintentar—, que es donde de verdad
   * empieza la intención del usuario. El efecto sólo lo apaga cuando llega la
   * respuesta.
   */
  useEffect(() => {
    let active = true;
    getAnalyticsSummary(desde && hasta ? { from: desde, to: hasta } : { days })
      .then((d) => {
        if (!active) return;
        setData(d);
        setFailed(false);
      })
      .catch(() => active && setFailed(true))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [days, desde, hasta, reloadToken]);

  /** Cambiar de período: el spinner se enciende acá, no en el efecto. */
  const cambiarRango = (n) => {
    setLoading(true);
    setFailed(false);
    setDays(n);
    // Elegir un preset limpia las fechas a mano: si no, el botón se marcaría
    // como activo y los números serían de otro período.
    setDesde("");
    setHasta("");
  };

  /**
   * Las fechas a mano piden sólo cuando están las dos: con una sola, el rango
   * sería medio inventado y además dispararía una consulta por cada tecla del
   * calendario.
   */
  const cambiarFecha = (cual, valor) => {
    const d = cual === "desde" ? valor : desde;
    const h = cual === "hasta" ? valor : hasta;
    if (cual === "desde") setDesde(valor);
    else setHasta(valor);
    if (d && h) {
      setLoading(true);
      setFailed(false);
    }
  };

  const aMano = Boolean(desde && hasta);

  const reintentar = () => {
    setLoading(true);
    setFailed(false);
    setReloadToken((t) => t + 1);
  };

  if (loading && !data && !failed) return <p className="admin-empty-state">Cargando métricas…</p>;

  const t = data?.totals || {};
  const serie = data?.daily || [];
  const sinDatos = (t.views || 0) === 0;
  const rango = data?.range;
  const prev = data?.previous;
  // Se compara sólo si el período anterior ya se medía entero: si no, el "crecimiento" es un artefacto.
  const comparable = Boolean(prev?.complete);
  // El período incluye hoy, que no terminó: la variación compara un tramo a medias contra uno entero.
  const parcial = comparable && Boolean(prev?.partial);
  const empiezaDespues = data?.dataSince && rango && data.dataSince > rango.from;

  /**
   * La hora pico y su franja.
   *
   * Se resume en palabras además del gráfico porque nadie se lleva "las 21" de un
   * gráfico de 24 barras: se lleva "a la noche". El número exacto queda en el
   * `title` de cada barra para quien lo quiera.
   */
  const horas = data?.byHour || [];
  const maxHora = Math.max(0, ...horas.map((h) => h.count));
  const picoHorario = (() => {
    if (!maxHora) return null;
    const pico = horas.find((h) => h.count === maxHora);
    const franja = franjaDe(pico.hour);
    return {
      hora: pico.hour,
      label: `${franja?.label || ""} · ${String(pico.hour).padStart(2, "0")}h`.trim(),
    };
  })();

  return (
    <div className="an">
      <div className="an__barra">
        <div className="an__rangos" role="group" aria-label="Período">
          {RANGOS.map((r) => (
            <button
              key={r.days}
              type="button"
              className={`an__rango ${!aMano && days === r.days ? "is-active" : ""}`}
              aria-pressed={!aMano && days === r.days}
              onClick={() => cambiarRango(r.days)}
            >
              {r.label}
            </button>
          ))}

          {/* Fechas a mano, al lado de los atajos y no escondidas detrás de un
              "personalizado": es lo que hace falta para informar un mes cerrado,
              y esconderlo lo vuelve una función que existe pero no se usa. */}
          <label className="an__fecha">
            <span className="sr-only">Desde</span>
            <input
              type="date"
              value={desde}
              max={hasta || undefined}
              onChange={(e) => cambiarFecha("desde", e.target.value)}
            />
          </label>
          <span className="an__fecha-sep" aria-hidden="true">→</span>
          <label className="an__fecha">
            <span className="sr-only">Hasta</span>
            <input
              type="date"
              value={hasta}
              min={desde || undefined}
              onChange={(e) => cambiarFecha("hasta", e.target.value)}
            />
          </label>

          {aMano && (
            <button
              type="button"
              className="an__rango an__rango--limpiar"
              onClick={() => cambiarRango(30)}
            >
              Volver a los atajos
            </button>
          )}
        </div>
        {/* Al cambiar de período los números de abajo siguen siendo los anteriores
            hasta que llegue la respuesta: mostrarlos sin avisar haría creer que ya
            se actualizaron. Se mantienen a la vista (mejor que un spinner que
            vacía la pantalla) pero con el aviso al lado. */}
        {loading && <span className="an__cargando" role="status">Actualizando…</span>}
      </div>

      {/* El período que se está mirando, dicho con fechas: "30 días" no dice si
          termina hoy ni cuándo empieza, y el día cuenta en hora de Argentina. */}
      {rango && !failed && (
        <p className="an__periodo">
          Del <strong>{fechaCorta(rango.from)}</strong> al <strong>{fechaCorta(rango.to)}</strong>
          {" "}({NUM.format(rango.days)} {rango.days === 1 ? "día" : "días"}, hora de Argentina)
          {comparable && prev?.range && (
            <>
              . Se compara con el período anterior, del {fechaCorta(prev.range.from)} al{" "}
              {fechaCorta(prev.range.to)}.
            </>
          )}
        </p>
      )}

      {failed ? (
        /* Un error NO se muestra como ceros: acá no hay ningún número, y se dice por qué. */
        <div className="admin-empty-state" role="alert">
          <p><strong>No se pudieron cargar las métricas.</strong></p>
          <p>No es que no haya entrado nadie: no llegó la respuesta del servidor.</p>
          <button className="button" type="button" onClick={reintentar}>Reintentar</button>
        </div>
      ) : sinDatos ? (
        /* El vacío se explica en vez de mostrar cuatro ceros: con cuatro ceros no
           se sabe si nadie entró o si la medición no está funcionando. */
        <div className="admin-empty-state">
          <p><strong>Todavía no hay visitas registradas en este período.</strong></p>
          <p>
            {data?.dataSince
              ? `La medición empezó el ${fechaCorta(data.dataSince)}${empiezaDespues ? ", después del comienzo de este período" : ""}: antes de esa fecha no hay datos, no es que no haya entrado nadie.`
              : "Todavía no se registró ninguna visita: la medición se activa sola cuando alguien abre la app."}
          </p>
          <p>Las visitas de administradores, cuentas de prueba y bots no se cuentan.</p>
        </div>
      ) : (
        <>
          {empiezaDespues && (
            <p className="an__aviso" role="note">
              Los datos empiezan el {fechaCorta(data.dataSince)}: lo anterior de este período no se
              medía, así que los totales son de menos días de los que dice el rango.
            </p>
          )}

          {/* Cada tarjeta aclara si cuenta PERSONAS o PANTALLAS: es la
              distinción que hace que los números signifiquen algo. */}
          <div className="an__cards">
            <article className="an__card is-primary">
              <span className="an__card-label">Personas que entraron</span>
              <strong className="an__card-n">{NUM.format(t.visitors ?? 0)}</strong>
              <small>
                {t.visitorsExact === false
                  ? "Distintas. Los eventos se guardan 180 días: en este período el número queda corto"
                  : "Distintas, sin repetir entre días"}
              </small>
              {t.visitorsExact !== false && (
                <MetricDelta actual={t.visitors} anterior={prev?.totals?.visitors} completo={comparable} parcial={parcial} />
              )}
            </article>
            <article className="an__card">
              <span className="an__card-label">Hoy</span>
              <strong className="an__card-n">{NUM.format(t.today ?? 0)}</strong>
              <small>Personas distintas hoy, sin importar el período elegido</small>
            </article>
            <article className="an__card">
              <span className="an__card-label">Pantallas abiertas</span>
              <strong className="an__card-n">{NUM.format(t.views ?? 0)}</strong>
              <small>Todas las veces: la misma persona suma varias</small>
              <MetricDelta actual={t.views} anterior={prev?.totals?.views} completo={comparable} parcial={parcial} />
            </article>
            {/* No es "sesiones" en el sentido de "de tal hora a tal hora": el
                reloj se parte en bloques de media hora y se cuenta en cuántos
                hubo actividad. El rótulo dice eso y no promete una precisión que
                el dato no tiene. Ver SESION_MS en analytics.service.js. */}
            <article className="an__card">
              <span className="an__card-label">Ratos de uso</span>
              <strong className="an__card-n">{NUM.format(t.sessions ?? 0)}</strong>
              <small title="Bloques de media hora con actividad">Medias horas con actividad</small>
              <MetricDelta actual={t.sessions} anterior={prev?.totals?.sessions} completo={comparable} parcial={parcial} />
            </article>
          </div>
          {parcial && (
            <p className="an__none">
              Comparación parcial: este período incluye hoy, que todavía no terminó, y el anterior está completo.
            </p>
          )}
          {!comparable && (
            <p className="an__none">
              Sin comparación con el período anterior: todavía no hay datos de ese tramo completo.
            </p>
          )}

          <div className="an__block">
            <div className="an__block-head">
              <h3>Evolución</h3>
              <div className="an__toggle" role="group" aria-label="Métrica del gráfico">
                {[
                  { id: "visitors", label: "Personas" },
                  { id: "views", label: "Pantallas abiertas" },
                ].map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`an__toggle-btn ${metrica === m.id ? "is-active" : ""}`}
                    aria-pressed={metrica === m.id}
                    onClick={() => setMetrica(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>
            <Grafico serie={serie} metrica={metrica} />
          </div>

          {/* ── A QUÉ HORA ESTÁ LA GENTE ──────────────────────────────────
              Es la pregunta que contestan las herramientas de Meta con su "mejor
              momento para publicar", y sirve para dos decisiones concretas:
              cuándo mandar una notificación o publicar una campaña, y a qué hora
              NO desplegar.

              Van las 24 horas siempre, incluidas las que están en cero: un
              gráfico al que le faltan las horas sin actividad miente sobre la
              forma del día. Y arriba, en palabras, la franja donde se concentra
              —que es lo único que uno se lleva de acá—. */}
          {picoHorario && (
            <div className="an__block">
              <div className="an__block-head">
                <h3>A qué hora entran</h3>
                <span className="an__pico">
                  Más actividad: <strong>{picoHorario.label}</strong>
                </span>
              </div>

              <div className="an__horas" role="img" aria-label={`Actividad por hora. Pico a las ${picoHorario.hora} horas.`}>
                {data.byHour.map((h) => (
                  <div
                    key={h.hour}
                    className={`an__hora ${h.hour === picoHorario.hora ? "is-pico" : ""}`}
                    title={`${String(h.hour).padStart(2, "0")}:00 · ${h.count} eventos`}
                  >
                    <div
                      className="an__hora-barra"
                      style={{ height: `${maxHora ? (h.count / maxHora) * 100 : 0}%` }}
                    />
                  </div>
                ))}
              </div>

              <div className="an__horas-eje" aria-hidden="true">
                <span>00</span>
                <span>06</span>
                <span>12</span>
                <span>18</span>
                <span>23</span>
              </div>
            </div>
          )}

          <div className="an__cols">
            <div className="an__block">
              <div className="an__block-head"><h3>Pantallas más vistas</h3></div>
              {data.topPaths?.length ? (
                <ul className="an__list">
                  {data.topPaths.map((p) => (
                    <li key={p.path}>
                      <span className="an__list-key" title={p.path}>{etiquetaPantalla(p.path)}</span>
                      <span className="an__list-n">{NUM.format(p.views)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="an__none">Sin datos todavía.</p>
              )}
            </div>

            <div className="an__block">
              <div className="an__block-head"><h3>Qué hace la gente</h3></div>
              {data.byType?.length ? (
                <ul className="an__list">
                  {data.byType.map((e) => (
                    <li key={e.type}>
                      <span className="an__list-key" title={e.type}>{etiquetaEvento(e.type)}</span>
                      <span className="an__list-n">{NUM.format(e.count)}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="an__none">Sin datos todavía.</p>
              )}
            </div>

            <div className="an__block">
              <div className="an__block-head"><h3>Desde qué dispositivo</h3></div>
              <ul className="an__list">
                <li>
                  <span className="an__list-key"><Icon name="bottle" size={13} /> Celular</span>
                  <span className="an__list-n">{data.devices?.mobile ?? 0}</span>
                </li>
                <li>
                  <span className="an__list-key"><Icon name="grid" size={13} /> Escritorio</span>
                  <span className="an__list-n">{data.devices?.desktop ?? 0}</span>
                </li>
              </ul>
            </div>

            <div className="an__block">
              <div className="an__block-head"><h3>De dónde llegan</h3></div>
              {data.referrers?.length ? (
                <ul className="an__list">
                  {data.referrers.map((r) => (
                    <li key={r.host}>
                      <span className="an__list-key">{r.host}</span>
                      <span className="an__list-n">{r.count}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="an__none">
                  Nadie llegó desde otro sitio todavía (o entraron escribiendo la dirección).
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {/* Crecimiento de cuentas: independiente del tablero de uso. Va fuera del
          `sinDatos` porque se puede haber sumado gente sin que haya visitas
          medidas, y pide su propio dato: si falla, lo de arriba sigue. */}
      <AdminGrowthSection days={days} desde={desde} hasta={hasta} />

      {/* Cómo se cuenta cada número, dicho de frente y sin ocupar la pantalla.
          Un tablero que no explica su método invita a tomar decisiones sobre
          números que no significan lo que uno cree, y la pregunta "¿esto es
          real?" vuelve cada vez que se abre el panel. Cerrado es un renglón. */}
      <details className="an__metodo">
        <summary>
          <Icon name="info" size={13} /> Cómo se cuenta cada número
        </summary>

        <dl className="an__metodo-lista">
          <div>
            <dt>Personas que entraron</dt>
            <dd>
              Códigos anónimos distintos en todo el período. No es la suma de los
              días: quien entra el lunes y el martes cuenta una vez.
            </dd>
          </div>
          <div>
            <dt>Hoy</dt>
            <dd>
              Los mismos códigos, contados sólo dentro del día de hoy. No cambia con el
              período que elijas.
            </dd>
          </div>
          <div>
            <dt>Pantallas abiertas</dt>
            <dd>Cada vez que se abre una pantalla. La misma persona suma varias.</dd>
          </div>
          <div>
            <dt>Comparación con el período anterior</dt>
            <dd>
              Se compara contra un período del mismo largo, justo antes. No se muestra
              cuando ese tramo es anterior al inicio de la medición, para no inventar
              un crecimiento.
            </dd>
          </div>
          <div>
            <dt>Qué no se cuenta</dt>
            <dd>
              Administradores, cuentas de prueba, bots y rastreadores, y quienes
              activan &quot;no me rastrees&quot; en el navegador.
            </dd>
          </div>
          <div>
            <dt>Ratos de uso</dt>
            <dd>
              El reloj se parte en bloques de media hora y se cuenta en cuántos
              hubo actividad. No es la duración de una visita.
            </dd>
          </div>
          <div>
            <dt>Pantallas, orígenes y horarios</dt>
            <dd>
              Salen del resumen diario, que no caduca: se pueden mirar años hacia
              atrás. Sólo el conteo de personas distintas del período necesita los
              eventos, que viven 180 días; pasado ese rango el panel lo aclara en
              vez de mostrar un número corto como si fuera exacto.
            </dd>
          </div>
          <div>
            <dt>A qué hora entran</dt>
            <dd>
              En hora de Argentina, sumando todos los días del período. Sirve para
              elegir cuándo publicar algo y cuándo no desplegar.
            </dd>
          </div>
          <div>
            <dt>Crecimiento: altas y porcentajes</dt>
            <dd>
              Cuentas creadas dentro del período, sin admins ni cuentas de prueba.
              &quot;Google&quot; es toda cuenta con Google vinculado, aunque se haya creado con
              contraseña. Cuando no hay base para el porcentaje (por ejemplo, ningún alta
              cumplió todavía las 24 h) se muestra &quot;Sin datos&quot;, no 0 %.
            </dd>
          </div>
          <div>
            <dt>Cargaron un vino en 24 h / 7 días</dt>
            <dd>
              De las altas a las que ya les pasó ese plazo, cuántas cargaron al menos un
              vino dentro de él.
            </dd>
          </div>
          <div>
            <dt>Activos hoy, en 7 y en 30 días</dt>
            <dd>
              Personas con sesión abierta que usaron la app, sin admins ni pruebas. Incluyen
              hoy, y &quot;hoy&quot; es un día en curso, no uno cerrado. La frecuencia de uso es
              activos de hoy sobre activos de 30 días.
            </dd>
          </div>
          <div>
            <dt>Botellas abiertas</dt>
            <dd>
              Cuenta las veces que se tocó &quot;abrir&quot;, no las botellas: una acción puede
              abrir varias, y un bloqueador de rastreo hace que se cuenten de menos.
            </dd>
          </div>
          <div>
            <dt>Bajas</dt>
            <dd>
              Cuentas eliminadas, separadas entre las que se borró la propia persona y las
              que dio de baja un admin. Las bajas de cuentas de prueba no se cuentan.
            </dd>
          </div>
        </dl>

        <p className="an__nota">
          <Icon name="eye" size={13} /> Sin cookies y sin datos personales: el
          código sale de la conexión y no se puede volver atrás. Dos personas en
          la misma red y con el mismo teléfono cuentan como una, y quien entra por
          wifi y por datos cuenta como dos. Se respeta la señal de "no me
          rastrees" del navegador.
        </p>
      </details>
    </div>
  );
}
