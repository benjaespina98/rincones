import { useCallback, useEffect, useState, useRef } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { getShowcaseGuest, searchWinesGuest } from "../services/wineSearchApi";
import { CONCEPTS } from "../data/wineConcepts";
import BottomSheet from "../components/BottomSheet";
import GuestAccountPreview from "../components/GuestAccountPreview";
import GuestMaridar from "../components/GuestMaridar";
import GuestQuiz from "../components/GuestQuiz";
import GuestWineList from "../components/GuestWineList";
import GuestWineSheet from "../components/GuestWineSheet";
import Icon from "../components/Icon";
import Logo from "../components/Logo";
import WineArtwork from "../components/WineArtwork";
import { tapHaptic } from "../utils/haptics";
import { unirVinos } from "../utils/guestElegir";
import { alternarFavorito, claveDeVino, escribirFavoritos, leerFavoritos } from "../utils/guestFavoritos";
import "./GuestPage.css";

/** Conceptos que se entienden sin tener bodega: rotan por día. */
const CONCEPTOS_DEL_DIA = [
  "etiqueta", "taninos", "acidez", "temperatura", "maridaje", "cuerpo",
  "anada", "corte", "reserva", "decantar", "terroir",
];

const PESTANAS = [
  { id: "explorar", label: "Explorar", icon: "compass" },
  { id: "maridar", label: "Maridar", icon: "utensils" },
  { id: "favoritos", label: "Favoritos", icon: "heart" },
];

/**
 * Entrar sin cuenta: mirar, elegir, maridar y guardar favoritos en el navegador. Es la puerta de la app para quien no la conoce.
 *
 * Es una pantalla aparte y no la app con botones apagados: sin sesión no hay bodega, historial ni Sommelier (cada
 * consulta cuesta IA). Todo lo que se ve sale del catálogo curado y de textos fijos.
 */
export default function GuestPage() {
  useDocumentTitle("Invitado");
  const { user } = useAuth();
  const [texto, setTexto] = useState("");
  const [respuesta, setRespuesta] = useState({ q: "", vinos: [], error: "" });
  const [vidriera, setVidriera] = useState({ estado: "cargando", secciones: [] });
  const [intento, setIntento] = useState(0);
  const [vino, setVino] = useState(null);
  const [concepto, setConcepto] = useState(false);
  const [quiz, setQuiz] = useState(false);
  const [pestana, setPestana] = useState("explorar");
  const [favoritos, setFavoritos] = useState(leerFavoritos);
  const [sinGuardado, setSinGuardado] = useState(false);
  const [conceptoId] = useState(
    () => CONCEPTOS_DEL_DIA[Math.floor(Date.now() / 86_400_000) % CONCEPTOS_DEL_DIA.length]
  );
  const q = texto.trim();
  const conSesion = Boolean(user);

  useEffect(() => {
    if (conSesion) return undefined;
    let vigente = true;
    getShowcaseGuest()
      .then((secciones) => vigente && setVidriera({ estado: "lista", secciones }))
      .catch(() => vigente && setVidriera({ estado: "error", secciones: [] }));
    return () => {
      vigente = false;
    };
  }, [conSesion, intento]);

  useEffect(() => {
    if (q.length < 2) return undefined;
    let vigente = true;
    const espera = setTimeout(() => {
      searchWinesGuest(q)
        .then((vinos) => vigente && setRespuesta({ q, vinos, error: "" }))
        .catch(
          (e) =>
            vigente &&
            setRespuesta({ q, vinos: [], error: e?.response?.data?.message || "No pudimos buscar. Probá de nuevo." })
        );
    }, 300);
    return () => {
      vigente = false;
      clearTimeout(espera);
    };
  }, [q]);

  const buscadorRef = useRef(null);

  // Estables: `useSheet` vuelve a mover el foco si el cierre cambia de identidad.
  const cerrarVino = useCallback(() => setVino(null), []);
  const cerrarConcepto = useCallback(() => setConcepto(false), []);

  const cerrarQuiz = useCallback(() => setQuiz(false), []);

  // El botón de borrar desaparece al usarlo: el foco vuelve al buscador.
  const borrarBusqueda = () => {
    setTexto("");
    buscadorRef.current?.focus();
  };

  if (user) return <Navigate to="/" replace />;

  const hayBusqueda = q.length >= 2;
  const buscando = hayBusqueda && respuesta.q !== q;
  const listo = hayBusqueda && respuesta.q === q;
  const delDia = CONCEPTS[conceptoId];
  const abrir = (v) => {
    tapHaptic();
    setVino(v);
  };
  const alternar = (v) => {
    tapHaptic();
    const nueva = alternarFavorito(favoritos, v);
    setFavoritos(nueva);
    setSinGuardado(!escribirFavoritos(nueva));
  };
  const ir = (id) => {
    tapHaptic();
    setPestana(id);
    document.documentElement.scrollTop = 0;
  };
  const lista = { favoritos, onAbrir: abrir, onAlternar: alternar };
  const vinos = unirVinos(vidriera.secciones);
  const esperando =
    vidriera.estado === "cargando" ? (
      <div className="guest__esqueleto" role="status" aria-label="Cargando vinos">
        <span />
        <span />
        <span />
      </div>
    ) : vidriera.estado === "error" ? (
      <div className="guest__estado">
        <p>No pudimos traer los vinos.</p>
        <button
          type="button"
          className="guest__reintentar"
          onClick={() => {
            setVidriera({ estado: "cargando", secciones: [] });
            setIntento((n) => n + 1);
          }}
        >
          Probar de nuevo
        </button>
      </div>
    ) : null;

  return (
    <main className="guest">
      <header className="guest__barra">
        <span className="guest__marca">
          <Logo size={28} aria-hidden="true" /> Rincones
        </span>
        <span className="guest__acciones">
          <Link to="/login" className="guest__ingresar">Ingresar</Link>
          <Link to="/register" className="guest__alta">Crear cuenta</Link>
        </span>
      </header>

      {sinGuardado && (
        <p className="guest__estado" role="alert">
          Este navegador no deja guardar: los favoritos se pierden al cerrar.
        </p>
      )}

      {pestana === "explorar" && (
      <>
      <div>
        <h1 className="guest__titulo">Encontrá tu próximo vino</h1>
        <p className="guest__promesa">Elegí, maridá y marcá tus favoritos.</p>
      </div>

      <button
        type="button"
        className="guest__quiz"
        disabled={vidriera.estado !== "lista"}
        onClick={() => {
          tapHaptic();
          setQuiz(true);
        }}
      >
        <span className="guest__fila-texto">
          <strong>Descubrí tu vino</strong>
          <span>Tres toques y te mostramos uno.</span>
        </span>
        <Icon name="chevron-right" size={18} />
      </button>

      <form role="search" onSubmit={(e) => e.preventDefault()} className="guest__buscador">
        <Icon name="search" size={18} />
        <input
          ref={buscadorRef}
          type="search"
          value={texto}
          maxLength={60}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Bodega, vino o uva"
          aria-label="Buscar un vino por bodega, nombre o uva"
          autoComplete="off"
          enterKeyHint="search"
        />
        {texto && (
          <button type="button" className="guest__limpiar" onClick={borrarBusqueda} aria-label="Borrar la búsqueda">
            <span>
              <Icon name="x" size={12} />
            </span>
          </button>
        )}
      </form>

      <div aria-live="polite" className="guest__resultados">
        {buscando && <p className="guest__estado">Buscando…</p>}
        {listo && respuesta.error && <p className="guest__estado">{respuesta.error}</p>}
        {listo && !respuesta.error && respuesta.vinos.length === 0 && (
          <div className="guest__estado">
            <p>No encontramos ese vino.</p>
            <button type="button" className="guest__reintentar" onClick={borrarBusqueda}>
              Borrar la búsqueda
            </button>
          </div>
        )}
        {listo && respuesta.vinos.length > 0 && <GuestWineList vinos={respuesta.vinos} {...lista} />}
      </div>

      {!hayBusqueda && (
        <>
          {esperando}
          {vidriera.secciones.map((s) => (
            <section key={s.id} className="guest__seccion" aria-labelledby={`guest-${s.id}`}>
              <h2 id={`guest-${s.id}`}>{s.titulo}</h2>
              <ul className="guest__carrusel">
                {s.vinos.map((v) => (
                  <li key={claveDeVino(v)}>
                    <button type="button" className="guest__tarjeta" onClick={() => abrir(v)}>
                      <span className="guest__foto">
                        <WineArtwork type={v.type} marca={v.winery} size={128} />
                      </span>
                      <strong>{v.name}</strong>
                      <span>{v.varietal}</span>
                      <span>{v.winery}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}

          <section className="guest__seccion" aria-labelledby="guest-concepto">
            <h2 id="guest-concepto">El concepto del día</h2>
            <button
              type="button"
              className="guest__grupo guest__concepto"
              onClick={() => {
                tapHaptic();
                setConcepto(true);
              }}
            >
              <span className="guest__fila-texto">
                <strong>{delDia.title}</strong>
                <span>{delDia.body[0]}</span>
              </span>
              <Icon name="chevron-right" size={16} />
            </button>
          </section>

          <GuestAccountPreview />
        </>
      )}

      </>
      )}

      {pestana === "maridar" && (
        <>
          {esperando}
          {vidriera.estado === "lista" && <GuestMaridar vinos={vinos} {...lista} />}
        </>
      )}

      {pestana === "favoritos" && (
        <>
          <h1 className="guest__titulo">Favoritos</h1>
          {favoritos.length === 0 ? (
            <div className="guest__estado">
              <p>Tocá el corazón de un vino y aparece acá.</p>
              <button type="button" className="guest__reintentar" onClick={() => ir("explorar")}>
                Mirar vinos
              </button>
            </div>
          ) : (
            <>
              <GuestWineList vinos={favoritos} {...lista} />
              <div className="guest__estado">
                <p>Quedan sólo en este navegador.</p>
                <Link to="/register" className="guest__principal">
                  Creá tu cuenta y llevalos
                </Link>
              </div>
            </>
          )}
        </>
      )}

      <footer className="guest__pie">
        <p>Contenido para mayores de 18.</p>
        <p>
          <Link to="/terminos">Términos</Link>
          <Link to="/privacidad">Privacidad</Link>
        </p>
      </footer>

      <nav className="guest__tabs" aria-label="Secciones">
        {PESTANAS.map((p) => (
          <button
            key={p.id}
            type="button"
            aria-current={pestana === p.id ? "page" : undefined}
            onClick={() => ir(p.id)}
          >
            <Icon name={p.icon} size={22} filled={pestana === p.id} />
            {p.label}
          </button>
        ))}
      </nav>

      <GuestQuiz isOpen={quiz} onClose={cerrarQuiz} vinos={vinos} favoritos={favoritos} onAlternar={alternar} />
      <GuestWineSheet vino={vino} onClose={cerrarVino} favoritos={favoritos} onAlternar={alternar} />
      <BottomSheet isOpen={concepto} onClose={cerrarConcepto} title={delDia.title}>
        <div className="guest__lectura">
          {delDia.body.map((p) => (
            <p key={p}>{p}</p>
          ))}
        </div>
      </BottomSheet>
    </main>
  );
}
