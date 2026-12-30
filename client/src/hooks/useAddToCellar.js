import { useCallback, useState } from "react";
import { createWine, deleteWine, updateWine, adjustWineStock, getWineById } from "../services/wineApi";
import { getWishes, deleteWish, createWish } from "../services/wishApi";
import { limpiarCacheDeDeseos } from "./useWishlist";
import { catalogWineToPayload, esElMismoVino } from "../utils/catalogWine";
import { mensajeDelServidor } from "../utils/mensajeDelServidor";
import { successHaptic } from "../utils/haptics";
import { trackEvent } from "../services/analyticsApi";
import { useToast } from "../context/ToastContext";
import { diferirMetrica } from "../utils/stockCommit";

/**
 * Si lo habías guardado para probar, ya no: tenerlo en las dos listas dice a la vez "lo quiero" y "lo tengo".
 * Es un detalle, no el alta: si falla no se avisa.
 */
export const quitarDeGuardados = async (wine) => {
  try {
    const deseos = await getWishes();
    const iguales = deseos.filter((d) => esElMismoVino(d, wine));
    if (iguales.length === 0) return null;
    await Promise.all(iguales.map((d) => deleteWish(d._id)));
    limpiarCacheDeDeseos();
    // Lo que el deseo tenía y el vino tiene que heredar: el corazón y las notas.
    return {
      favorite: iguales.some((d) => d.favorite === true),
      notes: iguales.map((d) => String(d.notes || "").trim()).find(Boolean) || "",
      // Los deseos tal cual estaban: si se deshace el alta hay que devolverlos.
      borrados: iguales,
    };
  } catch {
    /* la lista queda como estaba */
    return null;
  }
};

/**
 * «Deshacer» de un alta que se FUNDIÓ con un vino que ya tenías (el servidor lo reconoce y no crea otro).
 * Borrarlo sería perder su historial; lo que se deshace es sólo lo que esta alta movió:
 *   · botellas que se sumaron (un lote nuevo) → se sacan del último lote;
 *   · «lo tomé afuera» (cero botellas) → baja la toma que se contó, vuelve la fecha de la última y `tasted`.
 * Sin esto, un toque de más en «Agregar» o en «lo tomé afuera» sumaba botellas o una toma a tus métricas, sin salida.
 */
export const deshacerFusion = async (wine, { added, previo }) => {
  const n = Number(added) || 0;
  if (n > 0) {
    // Además de las botellas, lo que esa reposición movió: la fecha de «repuesto» y el aporte de precio al
    // promedio comunitario (`previo` lo trae sólo si hubo). Sin `previo` (servidor viejo) sólo se sacan las botellas.
    const extra = { undoRestock: true };
    if (previo && "restockedAt" in previo) extra.restockedAntes = previo.restockedAt ?? null;
    if (previo && "precioAntes" in previo) extra.precioAntes = previo.precioAntes ?? null;
    // El stock que dejó el alta: sólo se saca si sigue así (un reintento de red no saca dos veces).
    if (Number.isFinite(wine.quantity)) extra.desdeStock = wine.quantity;
    return adjustWineStock(wine._id, -n, extra);
  }
  if (!previo) return null;
  const extra = {
    undoOpen: true,
    wasTasted: previo.tasted === true,
    consumosAntes: Number(previo.consumptionCount) || 0,
    ultimaAntes: previo.lastConsumedAt ?? null,
  };
  // La toma que dejó esta alta: si hay una posterior, deshacer no le pisa la fecha. Y sólo se deshace si el vino
  // sigue con los consumos que dejó (un reintento no resta otro).
  if (wine.lastConsumedAt) extra.ultimaDespues = wine.lastConsumedAt;
  if (Number.isFinite(wine.consumptionCount)) extra.desdeConsumos = wine.consumptionCount;
  return adjustWineStock(wine._id, 0, extra);
};

/**
 * Lo que el alta le dio al vino a partir del deseo que quitó (el corazón y las notas): `cambios` es lo que se
 * escribió, `heredado` los deseos tal cual estaban. Hacerlo y deshacerlo son simétricos: sin esto, deshacer una
 * fusión dejaba el corazón puesto y el deseo borrado. Si la escritura falla no se devuelve nada: no hay nada que
 * revertir después.
 */
export const aplicarHerencia = async (vino, heredado, { notasExtra = "" } = {}) => {
  const cambios = {};
  if (heredado?.favorite && vino.favorite !== true) cambios.favorite = true;
  const notas = heredado?.notes || notasExtra || "";
  if (notas && !String(vino.notes || "").trim()) cambios.notes = notas;
  if (Object.keys(cambios).length === 0) return cambios;
  try {
    await updateWine(vino._id, cambios);
    return cambios;
  } catch {
    return {};
  }
};

/**
 * Deshace `aplicarHerencia` sobre un vino que se conserva (fusión): vuelven el corazón y las notas, y los deseos.
 * Sólo se revierte lo que SIGUE valiendo lo que dejó la herencia: si cambiaste el corazón o las notas después, no
 * se te pisa. Devuelve qué no se pudo devolver (`fallos`), para que el aviso diga el estado real.
 */
export const deshacerHerencia = async (vino, { heredado, cambios } = {}) => {
  const fallos = [];
  const revertir = {};
  if (cambios?.favorite || (cambios && "notes" in cambios)) {
    let actual = null;
    try {
      actual = await getWineById(vino._id);
    } catch {
      actual = null;
    }
    // Sin poder leer cómo está ahora no se pisa nada.
    if (actual) {
      if (cambios.favorite && actual.favorite === true) revertir.favorite = vino.favorite === true;
      if ("notes" in cambios && String(actual.notes || "") === String(cambios.notes || "")) revertir.notes = vino.notes || "";
    }
  }
  if (Object.keys(revertir).length > 0) {
    try {
      await updateWine(vino._id, revertir);
    } catch {
      fallos.push("corazon-notas");
    }
  }
  const deseos = heredado?.borrados || [];
  const falloDeseos = await devolverDeseos(heredado);
  if (deseos.length > 0 && falloDeseos > 0) fallos.push("deseos");
  return { fallos };
};

/** Vuelve a crear los deseos que el alta había quitado. Es un detalle: si falla no rompe el deshacer. */
export const devolverDeseos = async (heredado) => {
  const deseos = heredado?.borrados || [];
  let fallaron = 0;
  await Promise.all(
    deseos.map((d) =>
      createWish({
        name: d.name,
        winery: d.winery,
        type: d.type,
        region: d.region,
        varietal: d.varietal,
        vintage: d.vintage,
        notes: d.notes,
        image: d.image,
        favorite: d.favorite,
        source: d.source,
        priority: d.priority,
      }).catch(() => {
        fallaron += 1;
      })
    )
  );
  if (deseos.length > 0) limpiarCacheDeDeseos();
  return fallaron;
};

/**
 * Agregar a la bodega un vino que salió de buscar, sin pasar por la cámara ni por la pantalla de
 * revisión. Maneja la hoja (qué vino está abierto), el alta y los avisos, con el mismo "Deshacer"
 * que tiene el escáner: recién se creó, así que deshacer es borrarlo.
 *
 * `alAgregar(wine, { quantity, merged, deshecho })` deja a la pantalla marcar ese vino como suyo.
 */
export function useAddToCellar({ alAgregar, source = "busqueda" } = {}) {
  const { addToast, removeToast, showSuccess, showError } = useToast();
  const [vino, setVino] = useState(null);
  const [guardando, setGuardando] = useState(false);

  const abrir = useCallback((wine) => setVino(wine), []);
  const cerrar = useCallback(() => setVino(null), []);

  const confirmar = useCallback(
    async (cantidad, puntaje = 0) => {
      if (!vino || guardando) return;
      const elegido = vino;
      setGuardando(true);
      try {
        const { wine: creado, merged, added, previo } = await createWine({
          ...catalogWineToPayload(elegido, cantidad),
          ...(puntaje > 0 ? { rating: puntaje } : {}),
        });
        // Si ya lo tenías, el alta sólo suma y no toca tu puntaje: el que acabás de poner se guarda aparte.
        const puntajeAntes = Number(creado.rating) || 0;
        let cambioPuntaje = false;
        if (merged && puntaje > 0 && puntaje !== puntajeAntes) {
          try {
            await updateWine(creado._id, { rating: puntaje });
            cambioPuntaje = true;
          } catch {
            showError("El vino se guardó, pero no el puntaje. Ponelo desde la ficha.");
          }
        }
        successHaptic();
        // La analítica espera a que cierre la ventana de «Deshacer»: un alta deshecha no deja rastro.
        const cancelarMetrica = diferirMetrica(() =>
          trackEvent("wine_added", { source, destino: cantidad === 0 ? "afuera" : "bodega" })
        );
        setVino(null);
        alAgregar?.(elegido, { quantity: cantidad, merged, wineId: creado._id });
        // Fuera de la espera del alta, y sin que un fallo la afecte: el corazón y las notas del deseo pasan al vino.
        const deseosQuitados = quitarDeGuardados(elegido);
        // Lo que se heredó queda a mano para poder deshacerlo.
        const herencia = deseosQuitados.then(async (heredado) => {
          if (!heredado || (!heredado.favorite && !heredado.notes)) return { heredado, cambios: {} };
          return { heredado, cambios: await aplicarHerencia(creado, heredado) };
        });

        if (merged) {
          const n = Number(added) || 0;
          const deshacible = n > 0 || Boolean(previo);
          const idFusion = addToast(
            n > 0
              ? `Ya tenías "${creado.name}": sumamos ${n === 1 ? "1 botella" : `${n} botellas`}`
              : previo
                ? `Ya tenías "${creado.name}": sumamos que lo tomaste`
                : `Ya tenías "${creado.name}": quedó como estaba`,
            "success",
            8000,
            // Nunca borrar el vino (tiene historial): se devuelve sólo lo que esta alta movió.
            deshacible
              ? {
                  label: "Deshacer",
                  onClick: async () => {
                    removeToast(idFusion);
                    cancelarMetrica();
                    try {
                      // Primero la toma: si ya no se puede deshacer, el puntaje queda como está y no a medias.
                      await deshacerFusion(creado, { added: n, previo });
                      if (cambioPuntaje) await updateWine(creado._id, { rating: puntajeAntes });
                      alAgregar?.(elegido, { quantity: 0, merged: true, deshecho: true });
                    } catch (err) {
                      showError(mensajeDelServidor(err, "No se pudo deshacer"));
                      return;
                    }
                    // El deseo borrado, el corazón y las notas que heredó el vino vuelven a como estaban. Las
                    // botellas ya volvieron: si esto falla se dice, para no mostrar «volvió a como estaba» de más.
                    try {
                      const { fallos } = await deshacerHerencia(creado, await herencia);
                      if (fallos.length > 0) {
                        showError("Volvieron las botellas, pero no pudimos devolver el corazón, las notas o el favorito. Revisalo a mano.");
                      } else {
                        showSuccess("Listo, volvió a como estaba");
                      }
                    } catch (err) {
                      showError(mensajeDelServidor(err, "No se pudo deshacer"));
                    }
                  },
                }
              : null
          );
          return;
        }
        const id = addToast(
          cantidad === 0 ? `"${creado.name}" anotado como ya tomado` : `"${creado.name}" agregado a tu bodega`,
          "success",
          8000,
          {
            label: "Deshacer",
            onClick: async () => {
              removeToast(id);
              cancelarMetrica();
              try {
                await deleteWine(creado._id);
                // Si el vino salió de un deseo, deshacer el alta tiene que devolver el deseo:
                // si no, el toque equivocado borra las DOS cosas (vino y deseo).
                await devolverDeseos(await deseosQuitados);
                alAgregar?.(elegido, { quantity: 0, merged: false, deshecho: true });
                showSuccess(`"${creado.name}" ya no está en tu bodega`);
              } catch {
                showError("No se pudo deshacer");
              }
            },
          }
        );
      } catch (err) {
        showError(mensajeDelServidor(err, "No se pudo agregar el vino. Probá de nuevo."));
      } finally {
        setGuardando(false);
      }
    },
    [vino, guardando, alAgregar, source, addToast, removeToast, showSuccess, showError]
  );

  return { vino, guardando, abrir, cerrar, confirmar };
}
