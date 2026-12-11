import { useState } from "react";
import GuestWineList from "./GuestWineList";
import { PLATOS, vinosPara } from "../utils/guestElegir";
import { tapHaptic } from "../utils/haptics";

/** "¿Qué vas a comer?": un toque en el plato y salen las uvas y los vinos que van. */
export default function GuestMaridar({ vinos, ...lista }) {
  const [plato, setPlato] = useState("");
  const elegido = PLATOS.find((p) => p.id === plato);
  const sugeridos = elegido ? vinosPara(elegido.id, vinos) : [];

  return (
    <>
      <h1 className="guest__titulo">¿Qué vas a comer?</h1>
      <div className="guest__opciones" role="group" aria-label="Platos">
        {PLATOS.map((p) => (
          <button
            key={p.id}
            type="button"
            className="guest__opcion"
            aria-pressed={plato === p.id}
            onClick={() => {
              tapHaptic();
              setPlato(p.id);
            }}
          >
            {p.label}
          </button>
        ))}
      </div>
      {elegido && (
        <section key={elegido.id} className="guest__seccion guest__aparece" aria-live="polite">
          <h2>Buscá {elegido.uvas.slice(0, 3).join(", ")}</h2>
          <GuestWineList vinos={sugeridos} {...lista} />
        </section>
      )}
    </>
  );
}
