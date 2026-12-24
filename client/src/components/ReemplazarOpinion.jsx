import ConfirmModal from "./ConfirmModal";

/** La opinión es una por vino, no por cosecha: puntuar otra añada pisa la anterior, y antes se pregunta. */
export default function ReemplazarOpinion({ opinion }) {
  const { mine, pendiente, vintage, confirmarReemplazo, cancelarReemplazo } = opinion;
  return (
    <ConfirmModal
      isOpen={pendiente !== null}
      title="¿Reemplazar tu valoración?"
      message={
        mine
          ? `Ya la valoraste (cosecha ${mine.vintage}) con ${mine.rating}★${
              mine.text ? ", con reseña" : ""
            }. Si seguís, la reemplazás por ${pendiente}★ de la cosecha ${vintage}.`
          : ""
      }
      confirmText="Reemplazar"
      cancelText="Cancelar"
      isDangerous
      onConfirm={confirmarReemplazo}
      onCancel={cancelarReemplazo}
    />
  );
}
