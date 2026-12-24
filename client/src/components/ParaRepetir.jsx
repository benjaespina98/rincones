import { useMemo } from "react";
import { useWineCollection } from "../hooks/useWineCollection";
import { vinosParaRepetir } from "../utils/paraRepetir";
import TarjetaVino from "./TarjetaVino";
import Puntaje from "./Puntaje";
import "./Fila.css";

/** "Para repetir". Se monta sólo si hay algo tomado y puntuado: usa la bodega que la app ya tiene en memoria. */
export default function ParaRepetir() {
  const { wines } = useWineCollection();
  const lista = useMemo(() => vinosParaRepetir(wines), [wines]);

  if (lista.length === 0) return null;

  return (
    <section className="para-repetir" aria-labelledby="para-repetir-titulo">
      <h2 id="para-repetir-titulo" className="titulo-seccion">Para repetir</h2>
      <ul className="carrusel-vinos">
        {lista.map((wine) => (
          <li key={wine._id}>
            <TarjetaVino wine={wine}>
              <span className="para-repetir__uva">
                {wine.varietal || wine.winery}
                {wine.vintage && <span className="para-repetir__cosecha"> · {wine.vintage}</span>}
              </span>
              <Puntaje valor={wine.rating} />
            </TarjetaVino>
          </li>
        ))}
      </ul>
    </section>
  );
}
