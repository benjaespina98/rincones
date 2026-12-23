import CollapsibleSection from "./CollapsibleSection";
import Estrellas from "./Estrellas";
import ReemplazarOpinion from "./ReemplazarOpinion";

/** Las estrellas de arriba de la ficha, con cuándo lo tomaste al lado. `opinion` sale de `useOpinion`. */
export function OpinionEstrellas({ opinion, cuando = "" }) {
  const { rating, saving, rate, otraCosecha, mine } = opinion;
  return (
    <div className="opinion">
      <div className="opinion__fila">
        <Estrellas valor={rating} onElegir={rate} disabled={saving} />
        {cuando && <span className="opinion__cuando">{cuando}</span>}
      </div>
      {/* Depende de la reseña y no del puntaje: el que se cargó al agregar el vino es privado, y tocar otra estrella lo publica. */}
      {!mine && <p className="opinion__nota">Si puntuás, se publica con tu nombre.</p>}
      {otraCosecha && (
        <p className="opinion__nota">
          Es tu opinión de la cosecha {mine.vintage}. Si puntuás esta, la reemplaza.
        </p>
      )}
      <ReemplazarOpinion opinion={opinion} />
    </div>
  );
}

/** Tu reseña, como una fila más. Aparece con el vino puntuado: sin estrellas no hay nada que acompañar. */
export function OpinionResena({ opinion }) {
  const { mine, rating, saving, text, setText, writing, abrirEditor, cerrarEditor, saveText, rate } = opinion;
  if (!rating) return null;
  return (
    <CollapsibleSection
      id="tu-resena"
      title={mine?.text ? "Tu reseña" : "Escribir una reseña"}
      hint={mine ? "Pública" : "Se publica"}
      abierto={writing}
      onToggle={(abrir) => (abrir ? abrirEditor() : cerrarEditor())}
    >
      <textarea
        className="ficha-campo"
        placeholder="¿Qué te pareció?"
        aria-label="Tu reseña"
        value={text}
        onChange={(e) => setText(e.target.value)}
        maxLength={1000}
        rows={4}
        disabled={saving}
      />
      <div className="ficha-botones">
        <button type="button" className="ficha-enlace" onClick={() => rate(rating)} disabled={saving}>
          Quitar mi puntuación
        </button>
        <button type="button" className="btn btn--primary btn--md" onClick={saveText} disabled={saving}>
          {saving ? "Publicando…" : "Publicar"}
        </button>
      </div>
    </CollapsibleSection>
  );
}
