import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  adjustWineStock,
  adjustWineStockDetallado,
  corregirStock,
  createWine,
  deleteWine,
  deshacerCorreccion,
  openBottle,
  undoOpenBottle,
} from "../services/wineApi";
import { trackEvent } from "../services/analyticsApi";
import { useToast } from "../context/ToastContext";
import { deshacerFusion } from "./useAddToCellar";
import { anunciarVino, insertarVinoEnBodega, limpiarCacheDeBodega, reemplazarVinoEnBodega, aplicarACache } from "../utils/bodegaCache";
import { catalogWineToPayload } from "../utils/catalogWine";
import { mensajeDelServidor } from "../utils/mensajeDelServidor";
import { deltaDeCorreccion, diferirMetrica, VENTANA_DESHACER_MS } from "../utils/stockCommit";
import { mensajeCorregir, mensajeSumar, mensajeTomar } from "../utils/tomados";
import { leerCosecha } from "../utils/vintage";

/**
 * Todo lo que mueve el stock de un vino, igual desde Mi Bodega y desde la ficha. Son tres intenciones y no se mezclan:
 *
 *   tomar     consumo: descuenta una, lo marca como tomado y cuenta en «este mes».
 *   corregir  inventario: deja el número real. No cuenta como tomado ni como compra.
 *   comprar   compra: un lote nuevo. Con la misma cosecha se suma a este vino; con otra es otro vino.
 *
 * Cada una ofrece «Deshacer», que devuelve exactamente lo que se movió. Las tres devuelven `true` si salieron bien: la
 * hoja que las pidió se cierra sólo con un sí.
 *
 * El vino nuevo se anuncia (`anunciarVino`): la ficha tiene su propia copia. `alConflicto()` pide recargar cuando otro
 * dispositivo cambió el stock; `alPuntuar(wine)` abre las estrellas desde el aviso; `alVer(wine)` abre otra ficha.
 */
export function useStock(opciones = {}) {
  const { addToast, removeToast, showSuccess, showError } = useToast();
  const navigate = useNavigate();
  const [ocupado, setOcupado] = useState(null);

  // Las funciones de la pantalla cambian en cada render; los avisos viven más que uno: siempre se llama a la actual.
  const op = useRef(opciones);
  useEffect(() => {
    op.current = opciones;
  });

  // El aviso sobrevive a la navegación: si la pantalla que lo mostró ya no está, «Puntuar» se abre en la ficha.
  const montada = useRef(true);
  useEffect(() => {
    montada.current = true;
    return () => {
      montada.current = false;
    };
  }, []);
  const puntuar = useCallback(
    (wine) => {
      if (montada.current) op.current.alPuntuar?.(wine);
      else navigate(`/vino/${wine._id}`, { state: { wine, puntuar: true } });
    },
    [navigate]
  );

  const guardar = useCallback((wine) => {
    // La lista ya cargada se actualiza en el lugar; si no hay, la próxima entrada la pide.
    if (!reemplazarVinoEnBodega(wine)) limpiarCacheDeBodega();
    // La ficha abierta puede no ser la pantalla que movió el stock («Deshacer» desde un aviso de Mi Bodega).
    anunciarVino(wine);
  }, []);

  // Qué vinos tienen un pedido en vuelo. Es un ref y no estado: dos toques seguidos salen antes de que React repinte
  // y los dos verían el vino libre (dos botellas con un solo gesto). Bloquea por vino.
  const enVuelo = useRef(new Set());
  const hacer = useCallback(
    async (id, accion) => {
      if (enVuelo.current.has(id)) return false;
      enVuelo.current.add(id);
      setOcupado(id);
      try {
        await accion();
        return true;
      } catch (err) {
        // Un 409 dice por qué no se puede y lo que se ve quedó viejo: se muestra y se recarga.
        const conflicto = err?.response?.status === 409;
        showError(conflicto ? mensajeDelServidor(err, "Esto ya cambió") : "No se pudo completar la acción. Probá de nuevo.");
        if (conflicto) op.current.alConflicto?.();
        return false;
      } finally {
        enVuelo.current.delete(id);
        setOcupado((actual) => (actual === id ? null : actual));
      }
    },
    [showError]
  );

  /**
   * El aviso con «Deshacer». Un movimiento nuevo del MISMO vino retira el aviso anterior: su «Deshacer» llevaba un
   * estado que ya no vale. La analítica espera a que cierre la ventana: lo deshecho no deja rastro.
   */
  const avisos = useRef(new Map());
  const avisar = useCallback(
    (vinoId, mensaje, { metrica, deshacer, listo = "Listo, volvió a como estaba", secundaria }) => {
      const previo = avisos.current.get(vinoId);
      if (previo) removeToast(previo);
      const cancelarMetrica = diferirMetrica(() => trackEvent(...metrica));
      const cerrar = () => {
        removeToast(id);
        if (avisos.current.get(vinoId) === id) avisos.current.delete(vinoId);
      };
      const id = addToast(mensaje, "success", VENTANA_DESHACER_MS, {
        label: "Deshacer",
        onClick: async () => {
          cerrar();
          cancelarMetrica();
          try {
            await deshacer();
            showSuccess(listo);
          } catch (err) {
            showError(mensajeDelServidor(err, "No se pudo deshacer"));
            op.current.alConflicto?.();
          }
        },
        ...(secundaria
          ? {
              secondary: {
                label: secundaria.label,
                onClick: () => {
                  cerrar();
                  secundaria.onClick();
                },
              },
            }
          : {}),
      });
      avisos.current.set(vinoId, id);
    },
    [addToast, removeToast, showSuccess, showError]
  );

  const tomar = useCallback(
    (wine) => {
      if (!(Number(wine?.quantity) > 0)) return Promise.resolve(false);
      return hacer(wine._id, async () => {
        const despues = await openBottle(wine._id, 1);
        guardar(despues);
        // Cuántas quedan lo dice el servidor (otro dispositivo pudo cambiar el stock); la cuenta local es el respaldo.
        const quedan = Number.isFinite(despues?.quantity) ? despues.quantity : Math.max(0, Number(wine.quantity) - 1);
        avisar(wine._id, mensajeTomar(quedan), {
          metrica: ["bottle_opened", { emptied: quedan === 0, cantidad: 1 }],
          listo: "Botella devuelta a tu bodega",
          // «Deshacer» devuelve la botella a su lote y lo que las métricas contaron, pero sólo si el vino sigue como
          // lo dejó ESTA toma: por eso viajan el antes, la fecha y el stock que dejó.
          deshacer: async () =>
            guardar(
              await undoOpenBottle(
                wine._id,
                wine.tasted === true,
                1,
                Number(wine.consumptionCount) || 0,
                wine.lastConsumedAt ?? null,
                despues?.lastConsumedAt,
                {
                  desdeStock: Number.isFinite(despues?.quantity) ? despues.quantity : undefined,
                  desdeConsumos: Number.isFinite(despues?.consumptionCount) ? despues.consumptionCount : undefined,
                }
              )
            ),
          secundaria: op.current.alPuntuar ? { label: "Puntuar", onClick: () => puntuar(despues) } : null,
        });
      });
    },
    [avisar, guardar, hacer, puntuar]
  );

  const corregir = useCallback(
    (wine, total) => {
      const delta = deltaDeCorreccion(wine.quantity, total);
      if (delta === 0) return Promise.resolve(true);
      // Se manda el TOTAL elegido, no un delta contra el stock local: con otro dispositivo de por medio daba otro
      // número. El aviso y el «Deshacer» usan lo que el servidor dice que movió.
      const objetivo = Math.max(0, Number(wine.quantity) + delta);
      return hacer(wine._id, async () => {
        const { wine: despues, stock } = await corregirStock(wine._id, objetivo);
        guardar(despues);
        const aplicado = Number.isFinite(stock?.aplicado) ? stock.aplicado : delta;
        const total2 = Number.isFinite(stock?.despues) ? stock.despues : objetivo;
        if (aplicado === 0) {
          showSuccess(`Ya tenías ${total2 === 1 ? "1 botella" : `${total2} botellas`}`);
          return;
        }
        avisar(wine._id, mensajeCorregir({ wine, despues: total2 }), {
          metrica: ["stock_corrected", { delta: aplicado }],
          deshacer: async () =>
            guardar(await deshacerCorreccion(wine._id, aplicado, { desdeStock: total2, lotes: stock?.lotes })),
        });
      });
    },
    [avisar, guardar, hacer, showSuccess]
  );

  /**
   * «Volví a comprarlo». Con la misma cosecha se suma a ESTE vino, por su id, y el precio queda en el lote nuevo. Por el
   * alta no: busca el vino por su nombre, y a uno que se llama como su uva no lo encuentra (nacía repetido).
   */
  const comprar = useCallback(
    (wine, { cosecha = null, botellas = 1, precio = null } = {}) => {
      const n = Math.max(1, Math.min(999, Number(botellas) || 1));
      const misma = (leerCosecha(wine) ?? null) === (cosecha ?? null);
      return hacer(wine._id, async () => {
        if (misma) {
          const { wine: despues, stock } = await adjustWineStockDetallado(wine._id, n, precio > 0 ? { price: precio } : {});
          guardar(despues);
          const dejado = Number(despues?.quantity);
          avisar(wine._id, mensajeSumar(n), {
            metrica: ["stock_added", { cantidad: n, eraSinStock: !(Number(wine.quantity) > 0) }],
            // Saca del lote que se acaba de agregar: un «−» común es FIFO y vaciaba el más viejo.
            deshacer: async () =>
              guardar(
                await adjustWineStock(wine._id, -n, {
                  undoRestock: true,
                  ...(Number.isFinite(dejado) ? { desdeStock: dejado } : {}),
                  ...(stock && "precioAntes" in stock ? { precioAntes: stock.precioAntes } : {}),
                })
              ),
          });
          return;
        }

        const r = await createWine({
          ...catalogWineToPayload({ ...wine, vintage: cosecha || "" }, n),
          // La línea tal cual: el servidor reconoce el vino por ella.
          line: wine.line || "",
          ...(precio > 0 ? { price: precio } : {}),
        });
        const esOtro = r.wine._id !== wine._id;
        const metrica = r.merged
          ? ["stock_added", { cantidad: n, eraSinStock: Number(r.wine.quantity) === n }]
          : ["wine_added", { source: "otra-cosecha", destino: "bodega" }];
        if (r.merged) guardar(r.wine);
        else if (!insertarVinoEnBodega(r.wine)) limpiarCacheDeBodega();
        const mensaje = !esOtro
          ? mensajeSumar(n)
          : `${mensajeSumar(n)} · ${cosecha ? `cosecha ${cosecha}` : "sin cosecha"}`;
        avisar(wine._id, mensaje, {
          metrica,
          deshacer: async () => {
            if (r.merged) {
              guardar(await deshacerFusion(r.wine, { added: r.added, previo: r.previo }));
              return;
            }
            // Recién nació: deshacer es borrarlo. No toca al vino del que salió.
            await deleteWine(r.wine._id);
            if (!aplicarACache((prev) => prev.filter((w) => w._id !== r.wine._id))) limpiarCacheDeBodega();
          },
          secundaria: esOtro && op.current.alVer ? { label: "Ver", onClick: () => op.current.alVer?.(r.wine) } : null,
        });
      });
    },
    [avisar, guardar, hacer]
  );

  return { ocupado, tomar, corregir, comprar };
}
