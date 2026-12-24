import { useEffect, useState } from "react";
import TarjetaVino from "./TarjetaVino";
import { getCellarReady } from "../services/wineApi";
import { getCellarStatus } from "../utils/cellarStatus";
import "./Fila.css";
import "./TarjetaVino.css";

/** El servidor ya los manda ordenados por urgencia: los primeros son los que conviene abrir antes. */
const MAX = 3;

/**
 * "Listos para abrir": tus vinos con stock que están en su punto.
 *
 * Sin botellas (`enabled`) no pide nada, y si el pedido falla o viene vacío la sección no existe: es una de más
 * sobre una pantalla que ya funciona.
 */
export default function CellarReady({ enabled = true }) {
  const [wines, setWines] = useState([]);

  useEffect(() => {
    if (!enabled) return undefined;
    let vigente = true;
    getCellarReady()
      .then((data) => {
        if (vigente) setWines(Array.isArray(data) ? data : []);
      })
      .catch(() => {
        if (vigente) setWines([]);
      });
    return () => {
      vigente = false;
    };
  }, [enabled]);

  if (!enabled || wines.length === 0) return null;

  return (
    <section className="cellar-ready" aria-labelledby="cellar-ready-title">
      <h2 id="cellar-ready-title" className="titulo-seccion">Listos para abrir</h2>
      <ul className="carrusel-vinos">
        {wines.slice(0, MAX).map((wine) => {
          // La ventana sale del cliente y no del servidor, que la redacta distinto: así dice lo mismo que la ficha.
          const guarda = getCellarStatus(wine);
          return (
            <li key={wine._id}>
              <TarjetaVino wine={wine}>
                {guarda.detail && <span>{guarda.detail}</span>}
                <span>{Number(wine.quantity) === 1 ? "última botella" : `${wine.quantity} botellas`}</span>
              </TarjetaVino>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
