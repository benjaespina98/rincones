import { useEffect, useMemo, useRef } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { useWineCollection } from "../hooks/useWineCollection";
import { catalogoSinPropios, estadoEnBodega, vinosPropiosDe } from "../utils/busquedaPropia";
import { ALTO_FOTO, fotoUrl } from "../utils/fotoUrl";
import { tipoYUva } from "../utils/tipoYUva";
import { wineDisplayName } from "../utils/wineIdentity";
import EmptyState from "./EmptyState";
import ErrorState from "./ErrorState";
import Icon from "./Icon";
import LoadingSkeleton from "./LoadingSkeleton";
import Puntaje from "./Puntaje";
import WinePhoto from "./WinePhoto";
import "./Fila.css";
import "./ResultadosBusqueda.css";

/* Cuántos vinos propios se ven de entrada: con «malbec» pueden ser cuarenta y taparían el catálogo. */
const PROPIOS_A_LA_VISTA = 3;

/** Qué relación tenés ya con un resultado del catálogo, en dos o tres palabras. */
const estadoPropio = (owned, agregado) => {
  if (agregado) {
    return agregado.bottles > 0 ? `${agregado.bottles} agregada${agregado.bottles === 1 ? "" : "s"}` : "Anotado como tomado";
  }
  return estadoEnBodega({ quantity: owned.bottles, tasted: owned.tasted });
};

/** Una fila: foto, nombre y dos renglones de datos. `children` es el último renglón; `acciones` va a la derecha. */
function Fila({ vino, nombre, tipo, etiqueta, onAbrir, acciones, children }) {
  return (
    <li className="wine-result-card">
      <button type="button" className="wine-result-card__open" onClick={onAbrir} aria-label={etiqueta}>
        <span className="wine-result-card__media">
          <WinePhoto src={fotoUrl(vino.image, ALTO_FOTO.fila)} type={vino.type} alt="" artSize={56} fit="auto" marca={vino.winery || vino.name} />
        </span>
        <span className="wine-result-card__body">
          <span className="wine-result-card__name" title={nombre}>{nombre}</span>
          <span className="wine-result-card__datos">{[vino.winery, vino.region].filter(Boolean).join(" · ")}</span>
          <span className="wine-result-card__datos">{tipo}</span>
          {children}
        </span>
      </button>
      {acciones}
    </li>
  );
}

/**
 * Lo que encuentra el buscador de Descubrí: primero tus vinos, después el catálogo. Se monta sólo al buscar, así la
 * bodega no se baja al abrir la app.
 */
export default function ResultadosBusqueda({
  query,
  /** La búsqueda en el catálogo: `{ resultados, cargando, lista, fallo, reintentar }`. */
  catalogo,
  /** Los que se sumaron recién desde acá, por id del catálogo: `{ bottles, nuevoId }`. */
  agregados,
  /** La búsqueda para la que se pidió ver todos los propios. */
  todosPara,
  onVerTodos,
  onAgregar,
  esFavorito,
  onFavorito,
  guardandoId,
}) {
  const navigate = useNavigate();
  const { wines, loading, error, recargar } = useWineCollection();

  // Agregar o deshacer desde acá no pasa por la lista de la bodega: se vuelve a pedir, en silencio.
  const agregadosPrevios = useRef(agregados);
  useEffect(() => {
    if (agregadosPrevios.current === agregados) return;
    agregadosPrevios.current = agregados;
    recargar();
  }, [agregados, recargar]);

  const resultados = useMemo(
    () => (catalogo.cargando || catalogo.fallo ? [] : catalogo.resultados),
    [catalogo.cargando, catalogo.fallo, catalogo.resultados]
  );
  const propios = useMemo(() => {
    // El que acabás de agregar sigue en su fila del catálogo: que saltara de lugar bajo el dedo confundiría.
    const recien = new Set(resultados.filter((r) => !r.owned).map((r) => agregados[r.id]?.nuevoId).filter(Boolean));
    return vinosPropiosDe(wines, query, resultados).filter((w) => !recien.has(w._id));
  }, [wines, query, resultados, agregados]);
  const delCatalogo = useMemo(() => catalogoSinPropios(resultados, propios), [resultados, propios]);

  const texto = query.trim();
  // «Ver los N» desaparece al tocarlo: el foco pasa al primer vino que se sumó, y no vuelve al principio de la página.
  const listaRef = useRef(null);
  const verTodos = () => {
    flushSync(() => onVerTodos(texto));
    listaRef.current?.children[PROPIOS_A_LA_VISTA]?.querySelector("button")?.focus();
  };
  const visibles = todosPara === texto ? propios : propios.slice(0, PROPIOS_A_LA_VISTA);
  // Se espera a la bodega antes de mostrar el catálogo: si no, tus vinos aparecerían después y lo empujarían.
  const cargando = loading || catalogo.cargando;
  const listo = !cargando && catalogo.lista;
  const nadaPropio = !loading && propios.length === 0;

  if (listo && catalogo.fallo && error) {
    return (
      <section className="wine-search" aria-label="Resultados">
        <ErrorState
          title="No se pudo completar la búsqueda"
          hint="Revisá tu conexión y probá de nuevo."
          onRetry={() => {
            recargar();
            catalogo.reintentar();
          }}
          compact
        />
      </section>
    );
  }

  return (
    <section className="wine-search" aria-label="Resultados">
      <p className="sr-only" role="status">
        {cargando
          ? "Buscando"
          : listo && !catalogo.fallo && !error
            ? `${propios.length} en tu bodega, ${delCatalogo.length} en el catálogo`
            : ""}
      </p>

      {!loading && error && (
        <div className="wine-search__grupo">
          <h2 className="titulo-seccion">En tu bodega</h2>
          <ErrorState
            title="No se pudo revisar tu bodega"
            hint="Tus vinos están guardados. Probá de nuevo."
            onRetry={recargar}
            compact
          />
        </div>
      )}

      {!loading && propios.length > 0 && (
        <div className="wine-search__grupo">
          <h2 className="titulo-seccion">En tu bodega</h2>
          <ul className="wine-search__results" ref={listaRef}>
            {visibles.map((w) => {
              const nombre = wineDisplayName(w);
              return (
                <Fila
                  key={w._id}
                  vino={w}
                  nombre={nombre}
                  tipo={tipoYUva(w, w.vintage)}
                  etiqueta={`Ver ${nombre} en mi bodega: ${estadoEnBodega(w)}`}
                  onAbrir={() => navigate(`/vino/${w._id}`, { state: { wine: w } })}
                >
                  <span className={`wine-result-card__owned ${Number(w.quantity) > 0 ? "" : "is-sin-stock"}`.trim()}>
                    {estadoEnBodega(w)}
                  </span>
                </Fila>
              );
            })}
          </ul>
          {visibles.length < propios.length && (
            <button type="button" className="wine-search__mas" onClick={verTodos}>
              Ver los {propios.length} de tu bodega
            </button>
          )}
        </div>
      )}

      {cargando && (
        <div className="wine-search__grupo">
          {!loading && propios.length > 0 && <h2 className="titulo-seccion">En el catálogo</h2>}
          <LoadingSkeleton type="list" count={3} />
        </div>
      )}

      {listo && catalogo.fallo && (
        <div className="wine-search__grupo">
          <h2 className="titulo-seccion">En el catálogo</h2>
          <ErrorState
            title="No se pudo buscar en el catálogo"
            hint="Revisá tu conexión y probá de nuevo."
            onRetry={catalogo.reintentar}
            compact
          />
        </div>
      )}

      {listo && !catalogo.fallo && delCatalogo.length === 0 && nadaPropio && (
        <EmptyState
          illustration="busqueda"
          title={`Sin resultados para “${texto}”`}
          hint={
            error
              ? "Probá con el nombre de la bodega."
              : "No está en tu bodega ni en el catálogo. Probá con el nombre de la bodega."
          }
          actionLabel="Escanear etiqueta"
          onAction={() => navigate("/agregar")}
          secondaryLabel="Preguntale al Sommelier"
          onSecondary={() => navigate("/sommelier", { state: { pregunta: texto } })}
          compact
        />
      )}

      {listo && delCatalogo.length > 0 && (
        <div className="wine-search__grupo">
          <h2 className="titulo-seccion">En el catálogo</h2>
          <ul className="wine-search__results">
            {delCatalogo.map((r) => {
              const deseado = esFavorito(r);
              const mio = r.owned || agregados[r.id];
              return (
                <Fila
                  key={r.id}
                  vino={r}
                  nombre={r.name}
                  tipo={tipoYUva(r, ...(r.owned?.vintages?.length > 0 ? r.owned.vintages : [r.vintage]))}
                  etiqueta={r.owned ? `Ver ${r.name} en mi bodega` : `Ver detalle de ${r.name}`}
                  // Un vino que ya es tuyo abre TU ficha; uno del catálogo, la del catálogo.
                  onAbrir={() =>
                    r.owned ? navigate(`/vino/${r.owned.id}`) : navigate("/descubrir/vino", { state: { wine: r } })
                  }
                  acciones={
                    !mio && (
                      <div className="wine-result-card__actions">
                        <button type="button" className="wine-result-card__add" onClick={() => onAgregar(r)}>
                          Agregar
                        </button>
                        <button
                          type="button"
                          className="wine-result-card__want"
                          onClick={() => onFavorito(r)}
                          disabled={guardandoId === r.id}
                          aria-label={deseado ? `Quitar de Favoritos: ${r.name}` : `Guardar en Favoritos: ${r.name}`}
                        >
                          <Icon name="heart" size={20} filled={deseado} />
                        </button>
                      </div>
                    )
                  }
                >
                  {mio ? (
                    <span className="wine-result-card__owned">{estadoPropio(r.owned, agregados[r.id])}</span>
                  ) : (
                    r.rating > 0 && (
                      <span className="wine-result-card__rating">
                        <Puntaje valor={r.rating} />
                        {r.reviewCount > 0 && `(${r.reviewCount})`}
                      </span>
                    )
                  )}
                </Fila>
              );
            })}
          </ul>
        </div>
      )}
    </section>
  );
}
