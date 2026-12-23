import { useCallback, useEffect, useRef, useState } from "react";
import Icon from "./Icon";
import Portal from "./Portal";
import EmptyState from "./EmptyState";
import ErrorState from "./ErrorState";
import LoadingSkeleton from "./LoadingSkeleton";
import ConfirmModal from "./ConfirmModal";
import { useSheet } from "../hooks/useSheet";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useToast } from "../context/ToastContext";
import { agruparPorFecha } from "../utils/chatsAgrupados";
import {
  listarConversaciones,
  borrarConversacion,
  borrarTodasLasConversaciones,
} from "../services/sommelierApi";
import "./SommelierChats.css";

/**
 * El historial del Sommelier. En el teléfono es un cajón que entra desde la derecha (modal: atrapa el foco, cierra con
 * Escape o tocando afuera, y va en un portal para quedar por encima de las barras). En escritorio es una columna fija.
 *
 * Se pide al mostrarse y se refresca en silencio cuando cambia `version`. Borrar siempre pregunta antes.
 */
const ESCRITORIO = "(min-width: 1024px)";

export default function SommelierChats({
  abierto,
  onClose,
  activoId,
  version,
  onAbrir,
  onNueva,
  onBorrada,
  onBorradasTodas,
  /* Sólo escritorio: la columna se puede esconder para leer a todo el ancho. */
  oculto = false,
  onOcultar,
}) {
  const escritorio = useMediaQuery(ESCRITORIO);
  const modal = !escritorio && abierto;
  const visible = escritorio || abierto;
  const panelRef = useSheet(onClose, { enabled: modal });
  const { showError } = useToast();

  const [conversaciones, setConversaciones] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [fallo, setFallo] = useState(false);
  const [menuId, setMenuId] = useState(null);
  const [aBorrar, setABorrar] = useState(null);
  const [confirmandoTodo, setConfirmandoTodo] = useState(false);
  const yaCargo = useRef(false);
  const botonesMas = useRef(new Map());
  const primerItemDelMenu = useRef(null);

  const cargar = useCallback(async () => {
    // El primer pedido muestra el esqueleto; los siguientes, no.
    if (!yaCargo.current) setCargando(true);
    setFallo(false);
    try {
      setConversaciones(await listarConversaciones());
      yaCargo.current = true;
    } catch {
      // Un refresco que falla no tira abajo una lista que ya se está viendo.
      if (!yaCargo.current) setFallo(true);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (visible) cargar();
  }, [visible, version, cargar]);

  /* ── El menú "⋯" ───────────────────────────────────────────────────────────
     Se cierra tocando afuera y con Escape. El Escape se atrapa en la fase de
     captura y se frena ahí: si no, llegaría también al cajón (useSheet escucha
     el mismo evento) y un solo Escape cerraría el menú Y el panel entero. */
  useEffect(() => {
    if (!menuId) return undefined;
    primerItemDelMenu.current?.focus();

    const afuera = (e) => {
      if (!e.target.closest?.(".schats__menu, .schats__mas")) setMenuId(null);
    };
    const tecla = (e) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      setMenuId(null);
      botonesMas.current.get(menuId)?.focus();
    };

    document.addEventListener("mousedown", afuera);
    document.addEventListener("touchstart", afuera);
    document.addEventListener("keydown", tecla, true);
    return () => {
      document.removeEventListener("mousedown", afuera);
      document.removeEventListener("touchstart", afuera);
      document.removeEventListener("keydown", tecla, true);
    };
  }, [menuId]);

  const confirmarBorrado = async () => {
    const charla = aBorrar;
    setABorrar(null);
    if (!charla) return;
    /* Se saca de la lista antes de que el servidor conteste: borrar algo propio
       casi nunca falla y esperar con la fila todavía ahí se siente como que el
       toque no anduvo. Si falla, se avisa y se vuelve a traer la verdad. */
    setConversaciones((prev) => prev.filter((c) => c.id !== charla.id));
    try {
      await borrarConversacion(charla.id);
      onBorrada?.(charla.id);
    } catch {
      showError("No pudimos borrar la conversación. Probá de nuevo.");
      cargar();
    }
  };

  /* Borrar todo, con la misma lógica que borrar una: se vacía la lista antes de
     que el servidor conteste y, si falla, se avisa y se vuelve a traer la verdad.
     `onBorradasTodas` avisa a la pantalla, que reinicia si la charla abierta era
     una de las borradas. */
  const confirmarBorradoTotal = async () => {
    setConfirmandoTodo(false);
    setConversaciones([]);
    try {
      await borrarTodasLasConversaciones();
      onBorradasTodas?.();
    } catch {
      showError("No pudimos borrar el historial. Probá de nuevo.");
      cargar();
    }
  };

  const grupos = agruparPorFecha(conversaciones);

  const panel = (
      <aside
        ref={panelRef}
        className="schats"
        aria-label="Tus conversaciones"
        role={modal ? "dialog" : undefined}
        aria-modal={modal ? "true" : undefined}
        tabIndex={-1}
      >
        <div className="schats__cabecera">
          <button
            type="button"
            className="schats__nueva"
            onClick={() => {
              onNueva?.();
              if (modal) onClose?.();
            }}
          >
            Nueva conversación
          </button>
          {modal ? (
            <button type="button" className="schats__cerrar" aria-label="Cerrar" onClick={onClose}>
              <Icon name="x" size={18} />
            </button>
          ) : (
            onOcultar && (
              <button type="button" className="schats__cerrar" aria-label="Ocultar conversaciones" title="Ocultar conversaciones" onClick={onOcultar}>
                <Icon name="x" size={18} />
              </button>
            )
          )}
        </div>

        <div className="schats__lista">
          {cargando ? (
            <LoadingSkeleton type="inline" count={4} />
          ) : fallo ? (
            <ErrorState
              title="No pudimos traer tus conversaciones"
              hint="Revisá tu conexión y probá de nuevo."
              onRetry={cargar}
              compact
            />
          ) : conversaciones.length === 0 ? (
            <EmptyState
              title="Todavía no hay conversaciones"
              compact
            />
          ) : (
            grupos.map((grupo) => (
              <section key={grupo.titulo} className="schats__grupo">
                <h3 className="schats__grupo-titulo">{grupo.titulo}</h3>
                <ul className="schats__items">
                  {grupo.items.map((c) => {
                    const activo = c.id === activoId;
                    return (
                      <li
                        key={c.id}
                        className={`schats__item${activo ? " schats__item--activo" : ""}${
                          menuId === c.id ? " schats__item--menu" : ""
                        }`}
                      >
                        <button
                          type="button"
                          className="schats__abrir"
                          aria-current={activo ? "true" : undefined}
                          onClick={() => onAbrir?.(c.id)}
                        >
                          <span className="schats__titulo">{c.title}</span>
                        </button>
                        <button
                          type="button"
                          className="schats__mas"
                          ref={(el) => {
                            if (el) botonesMas.current.set(c.id, el);
                            else botonesMas.current.delete(c.id);
                          }}
                          aria-label={`Opciones de la conversación "${c.title}"`}
                          aria-haspopup="menu"
                          aria-expanded={menuId === c.id}
                          onClick={() => setMenuId(menuId === c.id ? null : c.id)}
                        >
                          <Icon name="more" size={18} />
                        </button>
                        {menuId === c.id && (
                          <div className="schats__menu" role="menu" aria-label={`Opciones de "${c.title}"`}>
                            <button
                              type="button"
                              role="menuitem"
                              ref={primerItemDelMenu}
                              className="schats__menu-item schats__menu-item--peligro"
                              onClick={() => {
                                setMenuId(null);
                                setABorrar(c);
                              }}
                            >
                              <Icon name="trash" size={16} />
                              Borrar
                            </button>
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            ))
          )}
        </div>

        {conversaciones.length > 0 && (
          <button type="button" className="schats__borrar-todo" onClick={() => setConfirmandoTodo(true)}>
            Borrar todo el historial
          </button>
        )}
        <p className="schats__nota">Se borran solas a los 45 días sin usarse.</p>
      </aside>
  );

  return (
    <>
      {modal ? (
        <Portal>
          <div className="schats__velo" onMouseDown={onClose} aria-hidden="true" />
          {panel}
        </Portal>
      ) : (
        escritorio && !oculto && panel
      )}

      {/* Borrar una charla no se deshace, así que se pregunta. */}
      <ConfirmModal
        isOpen={Boolean(aBorrar)}
        title="¿Borrar esta conversación?"
        message={aBorrar ? `"${aBorrar.title}" se va de tu historial y no se puede recuperar.` : ""}
        confirmText="Borrar"
        cancelText="Cancelar"
        isDangerous
        onConfirm={confirmarBorrado}
        onCancel={() => setABorrar(null)}
      />

      <ConfirmModal
        isOpen={confirmandoTodo}
        title="¿Borrar todo el historial?"
        message={`Se van ${conversaciones.length} ${
          conversaciones.length === 1 ? "conversación" : "conversaciones"
        } del Sommelier y no se pueden recuperar.`}
        confirmText="Borrar todo"
        cancelText="Cancelar"
        isDangerous
        onConfirm={confirmarBorradoTotal}
        onCancel={() => setConfirmandoTodo(false)}
      />
    </>
  );
}
