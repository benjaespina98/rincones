import { useContext } from "react";
import { createPortal } from "react-dom";
import { TopbarContext } from "../context/TopbarContext";

/** Las acciones propias de una pantalla, a la derecha de la barra de arriba. Sin barra (tests), quedan en el lugar. */
export default function EnLaBarra({ children }) {
  const { derecha } = useContext(TopbarContext);
  return derecha ? createPortal(children, derecha) : children;
}
