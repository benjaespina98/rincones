import Icon from "./Icon";
import { decimal } from "../utils/perfilDatos";
import "./Puntaje.css";

/** Una estrella y el número. Para una lista, donde cinco estrellas por renglón son ruido. */
export default function Puntaje({ valor }) {
  return (
    <span className="puntaje" role="img" aria-label={`${decimal(valor)} de 5`}>
      <Icon name="star" size={13} filled />
      {decimal(valor)}
    </span>
  );
}
