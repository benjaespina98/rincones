import { useState } from "react";
import BottomSheet from "./BottomSheet";
import Button from "./Button";
import Pasos from "./Pasos";
import { renglonDe } from "../utils/renglonVino";
import { wineDisplayName } from "../utils/wineIdentity";

/**
 * La hoja de la cantidad, la misma en Mi Bodega y en la ficha. Dos cosas y nada más:
 *
 *   «Tomé una»           cuenta como tomada. Un toque, también con la última: la salida es «Deshacer» en el aviso.
 *   «Corregir cantidad»  arregla el número. No cuenta como tomada.
 *
 * Mover − o + no guarda nada: el botón pasa a decir en cuánto queda y recién ahí se confirma. Así bajar a 0 sigue
 * siendo posible sin que un toque de más vacíe la bodega.
 */
export default function StockSheet({ wine, guardando = false, onTomar, onCorregir, onClose }) {
  const stock = Math.max(0, Number(wine.quantity) || 0);
  const [total, setTotal] = useState(stock);
  const corrigiendo = total !== stock;

  return (
    <BottomSheet isOpen corta onClose={onClose} title={wineDisplayName(wine)} description={renglonDe(wine) || undefined}>
      <Button
        variant="primary"
        size="lg"
        className="btn--block"
        disabled={guardando || (!corrigiendo && stock === 0)}
        onClick={() => (corrigiendo ? onCorregir(total) : onTomar())}
      >
        {corrigiendo ? `Dejar en ${total}` : "Tomé una"}
      </Button>
      <div className="sheet-fila" role="group" aria-label="Corregir cantidad">
        <span>Corregir cantidad</span>
        <Pasos valor={total} onChange={setTotal} disabled={guardando} />
      </div>
    </BottomSheet>
  );
}
