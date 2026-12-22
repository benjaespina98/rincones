import { getWishes } from "./wishApi";
import { getUserWineStats } from "./wineStatsApi";
import { getPromotions } from "./promotionsApi";

/**
 * Lo que Descubrí y Mi Bodega piden al montarse, pedido apenas hay sesión (junto a los destacados). La
 * pantalla se engancha al mismo pedido (ver utils/pedidosCompartidos.js). Un fallo acá no se avisa: lo
 * vuelve a pedir y lo muestra quien lo necesite.
 */
export const precargarInicio = (userId) => {
  if (!userId) return;
  const opciones = { adelantado: true };
  for (const pedir of [() => getWishes(opciones), () => getUserWineStats(userId, opciones), () => getPromotions(opciones)]) {
    Promise.resolve()
      .then(pedir)
      .catch(() => {});
  }
};
