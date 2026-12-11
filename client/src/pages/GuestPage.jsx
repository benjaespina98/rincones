import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useDocumentTitle } from "../hooks/useDocumentTitle";
import { searchWinesGuest } from "../services/wineSearchApi";
import { WINE_TYPE_LABELS } from "../data/wineReference";
import DailyLesson from "../components/DailyLesson";
import Icon from "../components/Icon";
import Logo from "../components/Logo";
import "./GuestPage.css";

/**
 * Entrar sin cuenta: consultar, nada más.
 *
 * Es una pantalla aparte y no la app con botones apagados: sin sesión no hay bodega, historial ni Sommelier (cada
 * consulta cuesta IA), así que no se muestran pestañas que terminan en "creá una cuenta".
 */
export default function GuestPage() {
  useDocumentTitle("Invitado");
  const { user } = useAuth();
  const [texto, setTexto] = useState("");
  const [respuesta, setRespuesta] = useState({ q: "", vinos: [], error: "" });
  const q = texto.trim();
  const [dia] = useState(() => Math.floor(Date.now() / 86_400_000));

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

  if (user) return <Navigate to="/" replace />;

  const buscando = q.length >= 2 && respuesta.q !== q;
  const listo = q.length >= 2 && respuesta.q === q;

  return (
    <main className="guest">
      <header className="guest__barra">
        <span className="guest__marca">
          <Logo size={28} aria-hidden="true" /> Rincones
        </span>
        <Link to="/login" className="guest__ingresar">Ingresar</Link>
      </header>

      <h1 className="guest__titulo">Buscá un vino</h1>
      <form role="search" onSubmit={(e) => e.preventDefault()} className="guest__buscador">
        <Icon name="search" size={18} />
        <input
          type="search"
          value={texto}
          maxLength={60}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Bodega, vino o uva"
          aria-label="Buscar un vino por bodega, nombre o uva"
          autoComplete="off"
        />
      </form>

      <div aria-live="polite">
        {buscando && <p className="guest__estado">Buscando…</p>}
        {listo && respuesta.error && <p className="guest__estado">{respuesta.error}</p>}
        {listo && !respuesta.error && respuesta.vinos.length === 0 && (
          <p className="guest__estado">No encontramos ese vino.</p>
        )}
        {listo && respuesta.vinos.length > 0 && (
          <ul className="guest__lista">
            {respuesta.vinos.map((v) => (
              <li key={`${v.winery}|${v.name}|${v.varietal}`} className="guest__vino" data-wine-type={v.type}>
                <strong>{v.name}</strong>
                <span>{[v.winery, v.varietal].filter(Boolean).join(" · ")}</span>
                <span>{[WINE_TYPE_LABELS[v.type], v.region].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {q.length < 2 && <DailyLesson seed={dia} />}

      <footer className="guest__pie">
        <p>Con una cuenta guardás tu bodega, escaneás etiquetas y le preguntás al Sommelier.</p>
        <p>Contenido para mayores de 18.</p>
        <Link to="/register" className="guest__crear">Crear cuenta</Link>
      </footer>
    </main>
  );
}
