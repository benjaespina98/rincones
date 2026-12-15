import { useEffect, useRef, useState } from "react";
import Portal from "./Portal";
import Icon from "./Icon";
import { useSheet } from "../hooks/useSheet";
import { wineDisplayName } from "../utils/wineIdentity";
import "./OpenBottleSheet.css";

/**
 * La puerta del stock de un vino: el único lugar donde se SUMA o se CORRIGE.
 *
 * Son dos intenciones distintas y la hoja las separa para que nunca se confundan:
 *
 *   «Compré más»          → sumás botellas que entran como una compra nueva (un lote con fecha de hoy).
 *   «Corregir el número»  → el inventario no coincide con lo que tenés: lo dejás en el número real. NO cuenta
 *                           como tomada (no toca «Ya tomados» ni «este mes») y no es una compra.
 *
 * «Tomé una botella» no está acá: es el botón de la fila (copa), porque es lo único que cuenta como consumo.
 *
 * Todo pasa por una hoja con su botón de confirmar: un toque suelto en la fila no cambia el stock. Es el
 * espejo de `OpenBottleSheet` y comparte su aspecto a propósito: la app se detiene a preguntar y a decir qué
 * va a pasar antes de tocar tus datos. El vino conserva todo su historial (puntaje, notas, momentos, que ya
 * lo tomaste): sólo cambian las botellas.
 */
const ATAJOS = [1, 3, 6, 12];
const MAX = 999;

export default function AddStockSheet({ wine, saving = false, onConfirm, onCorregir, onCancel }) {
  const stock = Math.max(0, Number(wine?.quantity) || 0);
  // Corregir sólo tiene sentido si hay algo que corregir y quien llama sabe hacerlo.
  const puedeCorregir = stock > 0 && typeof onCorregir === "function";

  const [modo, setModo] = useState("sumar");
  const [cantidad, setCantidad] = useState(1);
  const [total, setTotal] = useState(stock);
  const confirmRef = useRef(null);

  const corrigiendo = puedeCorregir && modo === "corregir";
  const quedaran = stock + cantidad;
  const diferencia = total - stock;

  const panelRef = useSheet(onCancel, { enabled: Boolean(wine) });

  useEffect(() => {
    if (wine) confirmRef.current?.focus();
  }, [wine]);

  if (!wine) return null;

  const titulo = corrigiendo ? "¿Cuántas botellas tenés?" : "¿Cuántas botellas sumás?";

  return (
    <Portal>
      <div
        className="open-sheet-overlay"
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-stock-title"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onCancel?.();
        }}
      >
        <div className="open-sheet" ref={panelRef} tabIndex={-1}>
          <h2 className="open-sheet__title" id="add-stock-title">
            {titulo}
          </h2>
          <p className="open-sheet__wine">{wineDisplayName(wine)}</p>

          {puedeCorregir && (
            <div className="open-sheet__modos" role="group" aria-label="Qué querés hacer con el stock">
              <button
                type="button"
                className={`open-sheet__modo ${!corrigiendo ? "is-active" : ""}`}
                onClick={() => setModo("sumar")}
                aria-pressed={!corrigiendo}
                disabled={saving}
              >
                Compré más
              </button>
              <button
                type="button"
                className={`open-sheet__modo ${corrigiendo ? "is-active" : ""}`}
                onClick={() => setModo("corregir")}
                aria-pressed={corrigiendo}
                disabled={saving}
              >
                Corregir el número
              </button>
            </div>
          )}

          <div className="open-sheet__picker">
            <button
              type="button"
              className="qty-btn qty-btn--grande"
              onClick={() =>
                corrigiendo ? setTotal((n) => Math.max(0, n - 1)) : setCantidad((n) => Math.max(1, n - 1))
              }
              disabled={saving || (corrigiendo ? total <= 0 : cantidad <= 1)}
              aria-label="Una botella menos"
            >
              <Icon name="minus" size={17} />
            </button>
            <span className="open-sheet__n" aria-live="polite">
              {corrigiendo ? total : cantidad}
            </span>
            <button
              type="button"
              className="qty-btn qty-btn--grande"
              onClick={() =>
                corrigiendo ? setTotal((n) => Math.min(MAX, n + 1)) : setCantidad((n) => Math.min(MAX, n + 1))
              }
              disabled={saving || (corrigiendo ? total >= MAX : cantidad >= MAX)}
              aria-label="Una botella más"
            >
              <Icon name="plus" size={17} />
            </button>
          </div>

          {!corrigiendo && (
            <div className="open-sheet__presets">
              {ATAJOS.map((n) => (
                <button
                  key={n}
                  type="button"
                  className={`open-sheet__preset ${cantidad === n ? "is-active" : ""}`}
                  onClick={() => setCantidad(n)}
                  disabled={saving}
                  aria-pressed={cantidad === n}
                >
                  {n}
                </button>
              ))}
            </div>
          )}

          <ul className="open-sheet__effects">
            {corrigiendo ? (
              <>
                <li>
                  <Icon name="bottle" size={14} />
                  <span>
                    {diferencia === 0 ? (
                      <>Tenés <strong>{stock}</strong> y el número no cambia</>
                    ) : diferencia < 0 ? (
                      <>
                        Se {diferencia === -1 ? "quita 1" : `quitan ${-diferencia}`} ·{" "}
                        <strong>{total === 0 ? "te quedás sin botellas" : `vas a tener ${total}`}</strong>
                      </>
                    ) : (
                      <>
                        Se {diferencia === 1 ? "suma 1" : `suman ${diferencia}`} · <strong>vas a tener {total}</strong>
                      </>
                    )}
                  </span>
                </li>
                <li>
                  <Icon name="check" size={14} />
                  <span>No cuenta como tomada ni suma a «este mes»: sólo arregla el número</span>
                </li>
              </>
            ) : (
              <>
                <li>
                  <Icon name="bottle" size={14} />
                  <span>
                    Se {cantidad === 1 ? "suma" : "suman"} a tu stock ·{" "}
                    <strong>{quedaran === 1 ? "vas a tener 1" : `vas a tener ${quedaran}`}</strong>
                  </span>
                </li>
                <li>
                  <Icon name="check" size={14} />
                  <span>
                    {wine.tasted
                      ? "Sigue figurando como ya tomado, con todo su historial"
                      : "Conserva su puntaje y sus notas"}
                  </span>
                </li>
              </>
            )}
          </ul>

          <div className="open-sheet__actions">
            <button
              ref={confirmRef}
              type="button"
              className="open-sheet__confirm"
              onClick={() => (corrigiendo ? onCorregir?.(total) : onConfirm?.(cantidad))}
              disabled={saving || (corrigiendo && diferencia === 0)}
            >
              {corrigiendo
                ? saving
                  ? "Guardando…"
                  : `Dejar en ${total}`
                : saving
                  ? "Sumando…"
                  : cantidad === 1
                    ? "Sumar una botella"
                    : `Sumar ${cantidad} botellas`}
            </button>
            <button type="button" className="open-sheet__cancel" onClick={onCancel} disabled={saving}>
              Cancelar
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
