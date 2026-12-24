import { useState } from "react";
import BottomSheet from "./BottomSheet";
import Button from "./Button";
import Pasos from "./Pasos";
import { leerPrecio } from "../utils/leerPrecio";
import { leerCosecha } from "../utils/vintage";
import { wineDisplayName } from "../utils/wineIdentity";

/**
 * «Volví a comprarlo»: cosecha, botellas y precio. Con la misma cosecha se suma a este vino; con otra es otro vino, y
 * la hoja lo dice antes de guardar.
 */
export default function ComprarSheet({ wine, guardando = false, onComprar, onClose }) {
  const propia = leerCosecha(wine);
  const [cosecha, setCosecha] = useState(propia ? String(propia) : "");
  const [botellas, setBotellas] = useState(1);
  const [precio, setPrecio] = useState("");

  const anio = leerCosecha({ vintage: cosecha });
  const valor = leerPrecio(precio);
  const cosechaMala = cosecha.trim() !== "" && anio === null;
  const precioMalo = valor !== null && !(valor >= 0 && valor <= 100000000);
  const otra = !cosechaMala && anio !== propia;

  const aviso = cosechaMala
    ? "La cosecha es un año de 4 cifras."
    : precioMalo
      ? "El precio va en números."
      : otra
        ? `Se guarda como otro vino, ${anio ? `cosecha ${anio}` : "sin cosecha"}.`
        : "";

  const enviar = (e) => {
    e.preventDefault();
    if (guardando || cosechaMala || precioMalo) return;
    onComprar({ cosecha: anio, botellas, precio: valor });
  };

  return (
    <BottomSheet isOpen corta onClose={onClose} title={wineDisplayName(wine)}>
      <form className="comprar" onSubmit={enviar} noValidate>
        <label className="sheet-fila">
          <span>Cosecha</span>
          <input
            className="sheet-fila__input"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            placeholder="Sin dato"
            value={cosecha}
            onChange={(e) => setCosecha(e.target.value)}
            aria-invalid={cosechaMala}
            aria-describedby="comprar-aviso"
          />
        </label>
        <div className="sheet-fila" role="group" aria-label="Botellas">
          <span>Botellas</span>
          <Pasos valor={botellas} onChange={setBotellas} min={1} disabled={guardando} />
        </div>
        <label className="sheet-fila">
          <span>Precio</span>
          <input
            className="sheet-fila__input"
            inputMode="decimal"
            autoComplete="off"
            maxLength={12}
            placeholder="Opcional"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
            aria-invalid={precioMalo}
            aria-describedby="comprar-aviso"
          />
        </label>
        <p id="comprar-aviso" className="comprar__aviso" role="status">
          {aviso}
        </p>
        <Button type="submit" variant="primary" size="lg" className="btn--block" disabled={guardando || cosechaMala || precioMalo}>
          Agregar
        </Button>
      </form>
    </BottomSheet>
  );
}
