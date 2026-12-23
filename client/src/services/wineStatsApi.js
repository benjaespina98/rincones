import api from "./api";
import { compartir } from "../utils/pedidosCompartidos";

/** La respuesta entera de `/users/:id/wine-stats` (quien llama mira `success`). */
export const getUserWineStats = (userId, { adelantado = false } = {}) =>
  compartir(`wine-stats:${userId}`, () => api.get(`/users/${userId}/wine-stats`), { adelantado });
