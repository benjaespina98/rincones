/** La hora del día, en cinco franjas. */
export const dayPart = (h = new Date().getHours()) => {
  if (h < 6) return "madrugada";
  if (h < 12) return "mañana";
  if (h < 15) return "mediodia";
  if (h < 20) return "tarde";
  return "noche";
};
