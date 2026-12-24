import { forwardRef, useState } from "react";
import Icon from "./Icon";
import CollapsibleSection from "./CollapsibleSection";
import Dropdown from "./Dropdown";
import ErrorState from "./ErrorState";
import StarRating from "./StarRating";
import BottomSheet from "./BottomSheet";
import ConfirmModal from "./ConfirmModal";
import { OCCASIONS, EMOTIONS } from "../data/momentOptions";
import { toUploadableDataUrl } from "../utils/image";

/**
 * El diario de una botella: con quién la tomaste, dónde y qué te pareció.
 *
 * ── POR QUÉ SALIÓ DE WineDetailPage ─────────────────────────────────────────
 * Son 200 líneas —lista, formulario, estados de carga y de error, fotos— dentro
 * de un archivo de 1460. Es la parte más autocontenida de la ficha: no comparte
 * nada con el resto de la pantalla salvo el vino, y adentro del archivo grande
 * no se podía leer entera de una sentada.
 *
 * El cuerpo se movió tal cual, sin renombrar una sola variable: un refactor que
 * mueve Y reescribe al mismo tiempo no se puede revisar, porque cualquier
 * diferencia se confunde con el traslado. Por eso las props se llaman como se
 * llamaban adentro de la página.
 *
 * ── LOS MOMENTOS SON PRIVADOS, Y ESO SE DICE ────────────────────────────────
 * Con todas las letras, y no por prolijidad: en la misma pantalla, la opinión
 * SÍ se publica. Sin el cartel, alguien que acaba de leer "Se publica" arriba
 * tiene motivos para dudar de dónde termina lo que escribe acá — y con quién
 * comió, dónde y qué sintió es lo más personal que guarda la app.
 *
 * El `ref` va al <section> porque la ficha scrollea hasta acá cuando se llega
 * pidiendo registrar un momento.
 */
const WineMoments = forwardRef(function WineMoments(
  {
    moments,
    momentsLoading,
    momentsFailed,
    loadMoments,
    showMomentForm,
    onNew,
    onCancel,
    onEdit,
    onDelete,
    momentDraft,
    setMomentDraft,
    handleSaveMoment,
    savingMoment,
    shareAsCard,
    sharingCard,
    setLightbox,
    showError,
  },
  momentsRef
) {
  const occasionLabel = (value) => OCCASIONS.find((o) => o.value === value)?.label || value;
  const emotionLabel = (value) => EMOTIONS.find((e) => e.value === value)?.label || value;
  const fecha = (m) => new Date(m.consumedAt).toLocaleDateString("es-AR");
  // El momento cuyas opciones están abiertas, y el que espera la confirmación de borrado.
  const [opciones, setOpciones] = useState(null);
  const [aBorrar, setABorrar] = useState(null);

  return (
    <div className="wine-moments" ref={momentsRef}>
      <CollapsibleSection
        id="momento"
        title={momentDraft._id ? "Editar el momento" : "Contar un momento"}
        hint="Sólo vos"
        abierto={showMomentForm}
        onToggle={(abrir) => (abrir ? onNew() : onCancel())}
      >
      {showMomentForm && (
        <form className="moment-form" onSubmit={handleSaveMoment}>
          <Dropdown
            ariaLabel="Ocasión"
            value={momentDraft.occasion}
            onChange={(v) => setMomentDraft((p) => ({ ...p, occasion: v }))}
            options={[
              { value: "", label: "Ocasión…" },
              ...OCCASIONS.map((o) => ({ value: o.value, label: o.label })),
            ]}
          />
          <Dropdown
            ariaLabel="Cómo te sentiste"
            value={momentDraft.emotion}
            onChange={(v) => setMomentDraft((p) => ({ ...p, emotion: v }))}
            options={[
              { value: "", label: "¿Cómo te sentiste?" },
              ...EMOTIONS.map((e) => ({ value: e.value, label: e.label })),
            ]}
          />
          <input
            type="text"
            placeholder="¿Con quién?"
            value={momentDraft.companions}
            onChange={(e) => setMomentDraft((p) => ({ ...p, companions: e.target.value }))}
          />
          <input
            type="text"
            placeholder="Lugar"
            aria-label="Lugar"
            value={momentDraft.place}
            onChange={(e) => setMomentDraft((p) => ({ ...p, place: e.target.value }))}
          />
          <input
            type="text"
            placeholder="Maridaje (qué comiste)"
            aria-label="Maridaje: qué comiste"
            value={momentDraft.foodPairing}
            onChange={(e) => setMomentDraft((p) => ({ ...p, foodPairing: e.target.value }))}
          />
          <textarea
            placeholder="Notas del momento"
            aria-label="Notas del momento"
            value={momentDraft.notes}
            onChange={(e) => setMomentDraft((p) => ({ ...p, notes: e.target.value }))}
          />

          {/* El tope de 2 lo impone la grilla: cuando llegás, el botón de
              agregar desaparece. No hace falta anunciarlo por escrito. */}
          <div className="moment-photos">
            <span className="moment-photos__label">Fotos</span>
            <div className="moment-photos__grid">
              {momentDraft.photos.map((src, i) => (
                <div key={i} className="moment-photos__item">
                  <img src={src} alt={`Foto ${i + 1}`} />
                  <button
                    type="button"
                    className="moment-photos__remove"
                    onClick={() => setMomentDraft((p) => ({ ...p, photos: p.photos.filter((_, j) => j !== i) }))}
                    aria-label="Quitar foto"
                  >
                    <Icon name="x" size={14} />
                  </button>
                </div>
              ))}
              {momentDraft.photos.length < 2 && (
                <label className="moment-photos__add">
                  <Icon name="camera" size={20} />
                  <span>Agregar</span>
                  <input
                    type="file"
                    accept="image/*"
                    hidden
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = "";
                      if (!file) return;
                      try {
                        const url = await toUploadableDataUrl(file);
                        setMomentDraft((p) => ({ ...p, photos: [...p.photos, url].slice(0, 2) }));
                      } catch {
                        showError("No se pudo cargar la foto");
                      }
                    }}
                  />
                </label>
              )}
            </div>
          </div>

          {/* Sin estrellas acá: se puntúa en un solo lugar, arriba de la ficha. */}
          <div className="ficha-botones">
            <button type="button" className="ficha-enlace" onClick={onCancel} disabled={savingMoment}>
              Cancelar
            </button>
            <button type="submit" className="btn btn--primary btn--md" disabled={savingMoment}>
              {savingMoment ? "Guardando…" : momentDraft._id ? "Guardar cambios" : "Guardar momento"}
            </button>
          </div>
        </form>
      )}
      </CollapsibleSection>

      {/* Los que ya contaste, a la vista. */}
      {momentsFailed ? (
        <ErrorState title="No se pudieron cargar tus momentos" onRetry={loadMoments} compact />
      ) : momentsLoading || moments.length === 0 ? null : (
        <ul className="moment-list">
          {moments.map((moment) => (
            <li key={moment._id} className="moment-item">
              <div className="moment-item__head">
                <strong>{moment.occasion ? occasionLabel(moment.occasion) : "Momento"}</strong>
                <span className="moment-item__head-right">
                  {fecha(moment)}
                  <button
                    type="button"
                    className="moment-item__more"
                    onClick={() => setOpciones(moment)}
                    aria-label={`Opciones del momento del ${fecha(moment)}`}
                  >
                    <Icon name="more" size={18} />
                  </button>
                </span>
              </div>
              {!!moment.rating && <StarRating value={moment.rating} size="sm" />}
              <div className="moment-item__meta">
                {moment.place && <span><Icon name="map-pin" size={12} /> {moment.place}</span>}
                {moment.companions && <span><Icon name="users" size={12} /> {moment.companions}</span>}
                {moment.emotion && <span>{emotionLabel(moment.emotion)}</span>}
              </div>
              {moment.notes && <p className="moment-item__notes">{moment.notes}</p>}
              {moment.photos?.length > 0 && (
                <div className="moment-item__photos">
                  {moment.photos.map((src, i) => (
                    <button
                      key={i}
                      type="button"
                      onClick={() =>
                        setLightbox({
                          src,
                          alt: `Foto ${i + 1} del momento`,
                          caption: new Date(moment.consumedAt).toLocaleDateString("es-AR"),
                        })
                      }
                      aria-label={`Ampliar la foto ${i + 1} del momento`}
                    >
                      <img src={src} alt={`Foto ${i + 1}`} loading="lazy" />
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      <BottomSheet isOpen={Boolean(opciones)} corta onClose={() => setOpciones(null)} title="Momento">
        <div>
          <button type="button" className="sheet-accion" onClick={() => { onEdit(opciones); setOpciones(null); }}>
            Editar
          </button>
          <button type="button" className="sheet-accion" disabled={sharingCard} onClick={() => { shareAsCard(opciones); setOpciones(null); }}>
            Compartir como imagen
          </button>
          <button type="button" className="sheet-accion sheet-accion--peligro" onClick={() => { setABorrar(opciones); setOpciones(null); }}>
            Borrar
          </button>
        </div>
      </BottomSheet>

      <ConfirmModal
        isOpen={Boolean(aBorrar)}
        title="¿Borrar este momento?"
        message="Se borra lo que escribiste y sus fotos. No se puede deshacer."
        confirmText="Borrar"
        cancelText="Cancelar"
        isDangerous
        onConfirm={() => { onDelete(aBorrar); setABorrar(null); }}
        onCancel={() => setABorrar(null)}
      />
    </div>
  );
});

export default WineMoments;
