import { useCallback, useEffect, useRef, useState } from "react";
import { useToast } from "../context/ToastContext";
import { getWineReviews, publishWineReview, deleteWineReview } from "../services/reviewApi";

/**
 * Tu opinión sobre un vino: estrellas y, si querés, unas palabras. Puntuar ES tu opinión pública: hay una sola
 * calificación. La comparten las estrellas de arriba de la ficha, la reseña de más abajo y la hoja «Puntuar» del aviso.
 */
/** Qué quiere decir cada estrella: fija la escala y confirma que el toque entró. */
export const VEREDICTOS = [
  "No es para mí",
  "Flojo",
  "Está bien",
  "Muy bueno",
  "De los que se recuerdan",
];

export function useOpinion({ name, winery = "", varietal = "", vintage, inicial = 0, onRated }) {
  const { showSuccess, showError } = useToast();

  const [mine, setMine] = useState(null);
  // `null` es «todavía no sabemos de una reseña»: se ve el puntaje que el vino ya tiene en tu bodega.
  const [elegido, setRating] = useState(null);
  const rating = elegido ?? (Number(inicial) || 0);
  const [text, setText] = useState("");
  const [writing, setWriting] = useState(false);
  const [saving, setSaving] = useState(false);
  // La estrella que se tocó y todavía espera el "sí, reemplazala" del modal de
  // abajo. `null` = no hay nada pendiente; nunca vale 0, porque borrar la
  // puntuación no pasa por acá (ver `rate`).
  const [pendienteReemplazo, setPendienteReemplazo] = useState(null);

  /**
   * ── LA MISMA ETIQUETA, OTRA COSECHA ────────────────────────────────────────
   *
   * La reseña se guarda por vino —nombre + bodega + uva— y no por añada (ver el
   * comentario largo en `server/wineReviews.service.js`): con el volumen de
   * opiniones que tiene esta app, separarlas por cosecha dejaría cada balde con
   * una sola voz y el promedio dejaría de decir algo.
   *
   * El costo de esa decisión es este: si escaneás el mismo vino un año después
   * —otra añada, mismo nombre— esta caja carga la opinión VIEJA con las
   * estrellas ya puestas, porque para el servidor es la misma reseña. Sirve
   * para dos cosas: mostrar el aviso de arriba, y frenar con una confirmación
   * antes de que tocar una estrella la reemplace sin querer (ver `rate`).
   */
  const otraCosecha =
    Boolean(mine) && Number(mine.vintage) > 0 && Number(vintage) > 0 && Number(mine.vintage) !== Number(vintage);

  /**
   * ── LA CARGA INICIAL NO PUEDE PISAR LO QUE YA TOCASTE ──────────────────────
   * Este efecto trae tu reseña previa y escribe `rating`. Si la respuesta llega
   * DESPUÉS de que tocaste una estrella —una red lenta, o un toque rápido apenas
   * abre la ficha— la sobreescribe con lo que había antes: normalmente 0.
   *
   * El resultado era la peor versión posible del problema que se reportó: la
   * reseña quedaba publicada en el servidor y la pantalla mostraba cero
   * estrellas. O sea, puntuabas, se guardaba, y la app te decía que no.
   *
   * `tocado` corta eso: a partir del primer toque, la respuesta de la carga
   * inicial ya no manda sobre lo que hizo la persona.
   */
  const tocado = useRef(false);
  const leida = useRef(false);

  const load = useCallback(async () => {
    if (!name) return;
    try {
      const data = await getWineReviews(name, winery, varietal);
      if (tocado.current) return;
      leida.current = true;
      setMine(data?.mine || null);
      setRating(data?.mine?.rating || null);
      setText(data?.mine?.text || "");
    } catch {
      // Sin reseña previa: se puntúa desde cero.
    }
  }, [name, winery, varietal]);

  useEffect(() => { load(); }, [load]);

  /**
   * Tocar una estrella publica al instante, sin botón de guardar, y siempre con acuse: en silencio parecía que no.
   * Lo que de verdad guarda: borra en cero, publica en cualquier otro valor.
   * Separado de `rate` para que un mismo guardado sirva a dos caminos —tocar
   * una estrella directo, o tocarla y primero contestar el modal de "otra
   * cosecha"— sin repetir la llamada a la API en los dos lugares.
   */
  const aplicarRating = async (next) => {
    setRating(next);

    if (next === 0) {
      try {
        // Un puntaje viejo puede estar sólo en tu bodega, sin reseña publicada. Si la reseña no llegó a cargar no se
        // sabe: se pide borrarla igual, y que no exista (404) no es un error.
        if (mine || !leida.current) {
          await deleteWineReview(name, winery, varietal).catch((err) => {
            if (err?.response?.status !== 404) throw err;
          });
        }
        setMine(null);
        setText("");
        onRated?.(0);
        showSuccess("Quitamos tu puntuación");
      } catch {
        showError("No se pudo quitar tu puntuación");
        // El estado local tiene que volver a lo que de verdad quedó guardado: si
        // no, la estrella queda apagada sobre una reseña que sigue publicada.
        setRating(mine?.rating ?? null);
      }
      return;
    }

    try {
      setSaving(true);
      // Sin `text`: si la reseña todavía no cargó (o falló) iría "" y borraría lo escrito. El server lo conserva.
      const saved = await publishWineReview({ name, winery, varietal, vintage, rating: next });
      setMine(saved);
      onRated?.(next);
      // El acuse que faltaba. Nombra la escala en vez de decir "guardado" a
      // secas, así confirma DOS cosas de una: que se publicó y qué se publicó.
      showSuccess(`Publicaste tu puntuación: ${VEREDICTOS[next - 1]}`);
    } catch {
      showError("No se pudo guardar tu puntuación");
      setRating(mine?.rating ?? null);
    } finally {
      setSaving(false);
    }
  };

  const elegir = (value, next) => {
    // Desde acá, lo que decidió la persona manda sobre la carga en vuelo.
    tocado.current = true;

    /**
     * Publicar sobre una opinión de OTRA cosecha la reemplaza, y hasta acá
     * eso pasaba apenas tocabas la estrella: un toque, sin vuelta atrás, contra
     * una reseña que quizás escribiste con ganas hace un año. Borrar (next
     * === 0) no entra en esta frenada — sigue siendo un toque, como siempre
     * fue — porque ahí no hay nada de otra cosecha que estés por pisar.
     */
    if (next > 0 && otraCosecha) {
      setPendienteReemplazo(value);
      return;
    }

    aplicarRating(next);
  };

  /** Las estrellas de la ficha alternan: tocar la misma la quita. */
  const rate = (value) => elegir(value, rating === value ? 0 : value);
  /** La hoja «Puntuar» publica siempre lo que se toca, aunque ya estuviera marcado. */
  const confirmar = (value) => elegir(value, value);

  /** El modal de "otra cosecha" dijo que sí: recién ahí se publica. */
  const confirmarReemplazo = () => {
    const value = pendienteReemplazo;
    setPendienteReemplazo(null);
    if (value) aplicarRating(value);
  };

  // El editor arranca con lo publicado: si tocaste una estrella antes de que cargara, `text` quedó vacío.
  const abrirEditor = () => {
    setText(mine?.text || "");
    setWriting(true);
  };

  const saveText = async () => {
    try {
      setSaving(true);
      const saved = await publishWineReview({ name, winery, varietal, vintage, rating, text });
      setMine(saved);
      setWriting(false);
      showSuccess(text.trim() ? "Reseña publicada" : "Puntuación guardada");
    } catch {
      showError("No se pudo publicar la reseña");
    } finally {
      setSaving(false);
    }
  };

  return {
    mine,
    rating,
    saving,
    rate,
    confirmar,
    vintage,
    otraCosecha,
    pendiente: pendienteReemplazo,
    confirmarReemplazo,
    cancelarReemplazo: () => setPendienteReemplazo(null),
    text,
    setText,
    writing,
    abrirEditor,
    cerrarEditor: () => {
      setWriting(false);
      setText(mine?.text || "");
    },
    saveText,
  };
}
