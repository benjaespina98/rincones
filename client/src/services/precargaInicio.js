import { getWishes } from "./wishApi";
import { getUserWineStats } from "./wineStatsApi";
import { getPromotions } from "./promotionsApi";

/**
 * Lo que la pantalla de entrada pide al montarse, pedido apenas hay sesión (junto a los destacados). La
 * pantalla se engancha al mismo pedido (ver utils/pedidosCompartidos.js). Un fallo acá no se avisa: lo
 * vuelve a pedir y lo muestra quien lo necesite.
 *
 * Sólo lo que la ruta abierta va a usar: Descubrí las tres cosas, Mi Bodega la wishlist. En el resto no se
 * adelanta nada, y tampoco si el navegador pide ahorrar datos.
 */
export const precargarInicio = (userId, ruta = window.location.pathname) => {
  if (!userId || navigator.connection?.saveData) return;
  const opciones = { adelantado: true };
  const deseos = () => getWishes(opciones);
  const porRuta = {
    "/": [deseos, () => getUserWineStats(userId, opciones), () => getPromotions(opciones)],
    "/bodega": [deseos],
  };
  for (const pedir of porRuta[ruta] || []) {
    Promise.resolve()
      .then(pedir)
      .catch(() => {});
  }
};
