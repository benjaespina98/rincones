import { useCallback, useEffect, useLayoutEffect, useState } from "react";
import { useLocation, useNavigationType } from "react-router-dom";

/**
 * Volver (de una ficha, o con "atrás") deja la pantalla donde estaba.
 *
 * El navegador no lo hace solo: en el celular no scrollea el documento sino `.app-content`, y además se
 * remonta en cada ruta. La posición se guarda por entrada del historial (`location.key`), así que una
 * visita nueva a la misma pantalla arranca arriba. En memoria del módulo: cada ruta monta su propio
 * AppLayout, y tras recargar no hay nada que recordar.
 */
const posiciones = new Map();
const estados = new Map();

/** Al cerrar sesión: la búsqueda de una cuenta no puede reaparecer en la siguiente. */
export function olvidarNavegacion() {
  posiciones.clear();
  estados.clear();
}

/**
 * Lo que la pantalla tiene que recordar para que la posición guardada vuelva a caer sobre lo mismo (la pestaña,
 * la búsqueda). Misma regla que el scroll: sólo al volver (POP) a la misma entrada del historial.
 * Devuelve lo recordado al montar (o `undefined`) y cómo guardar lo actual.
 */
export function useEstadoDeEntrada() {
  const { key } = useLocation();
  const tipo = useNavigationType();
  const [previo] = useState(() => (tipo === "POP" ? estados.get(key) : undefined));
  const guardar = useCallback((estado) => estados.set(key, estado), [key]);
  return [previo, guardar];
}

/** Cuánto se espera a que el contenido (que puede llegar de la red) sea lo bastante alto. */
const TOPE_MS = 2000;

export function useRestaurarScroll(ref) {
  const { key } = useLocation();
  const tipo = useNavigationType();

  useEffect(() => {
    const guardar = (e) => {
      const el = ref.current;
      if (!el) return;
      // Scrollea el contenido (celular) o el documento; otros scrolls (carruseles, hojas) no cuentan.
      if (e.target !== el && e.target !== document) return;
      posiciones.set(key, el.scrollTop || window.scrollY || 0);
    };
    document.addEventListener("scroll", guardar, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", guardar, { capture: true });
  }, [key, ref]);

  useLayoutEffect(() => {
    const destino = posiciones.get(key);
    const el = ref.current;
    if (tipo !== "POP" || !destino || !el) return undefined;

    let cuadro = 0;
    const desde = Date.now();
    const soltar = () => {
      cancelAnimationFrame(cuadro);
      window.removeEventListener("touchstart", soltar);
      window.removeEventListener("wheel", soltar);
    };
    const intentar = () => {
      const enContenido = el.scrollHeight > el.clientHeight;
      if (enContenido) el.scrollTop = destino;
      else window.scrollTo?.(0, destino);
      const llego = Math.abs((enContenido ? el.scrollTop : window.scrollY) - destino) < 2;
      if (llego || Date.now() - desde > TOPE_MS) soltar();
      else cuadro = requestAnimationFrame(intentar);
    };
    // Si la persona toca la pantalla mientras carga, manda ella.
    window.addEventListener("touchstart", soltar, { passive: true });
    window.addEventListener("wheel", soltar, { passive: true });
    intentar();
    return soltar;
  }, [key, tipo, ref]);
}
