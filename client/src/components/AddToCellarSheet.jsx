import { useState } from "react";
import BottomSheet from "./BottomSheet";
import Button from "./Button";
import TengoOTome from "./TengoOTome";
import { wineDisplayName } from "../utils/wineIdentity";

function Hoja({ wine, saving, onConfirm, onCancel }) {
  const [destino, setDestino] = useState("tengo");
  const [cantidad, setCantidad] = useState(1);
  const [puntaje, setPuntaje] = useState(0);
  const tomado = destino === "tomado";

  return (
    <BottomSheet isOpen corta onClose={onCancel} title={wineDisplayName(wine)}>
      <TengoOTome
        destino={destino}
        onDestino={setDestino}
        cantidad={cantidad}
        onCantidad={setCantidad}
        puntaje={puntaje}
        onPuntaje={setPuntaje}
        disabled={saving}
      />
      <Button
        variant="primary"
        size="lg"
        className="btn--block agregar-hoja__guardar"
        onClick={() => onConfirm?.(tomado ? 0 : cantidad, tomado ? puntaje : 0)}
        disabled={saving}
      >
        {saving ? "Guardando…" : "Guardar"}
      </Button>
    </BottomSheet>
  );
}

/**
 * Agregar a tu bodega un vino que encontraste buscando, sin sacar ninguna foto. La misma pregunta que al escanear.
 * Cada vino abre la hoja de cero; si guardar falla queda abierta, con lo elegido.
 */
export default function AddToCellarSheet({ wine, saving = false, onConfirm, onCancel }) {
  if (!wine) return null;
  return <Hoja wine={wine} saving={saving} onConfirm={onConfirm} onCancel={onCancel} />;
}
