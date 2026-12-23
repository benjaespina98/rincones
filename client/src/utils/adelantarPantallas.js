/**
 * Adelanta el chunk de las pantallas mientras la app hace otra cosa (ver App.jsx).
 *
 * Va con `requestIdleCallback` para que ni siquiera compita con el primer pintado: primero se ve algo, después
 * se adelanta trabajo. Devuelve cómo cancelarlo.
 */
const cuandoEsteLibre = (traer) => {
  if (typeof window === "undefined") return undefined;
  if (typeof window.requestIdleCallback === "function") {
    const id = window.requestIdleCallback(traer, { timeout: 1500 });
    return () => window.cancelIdleCallback?.(id);
  }
  // Safari todavía no tiene requestIdleCallback.
  const id = setTimeout(traer, 200);
  return () => clearTimeout(id);
};

/** Las tres puertas de entrada: la home, Mi Bodega y el login (adonde va quien no tenga sesión). */
export const adelantarPuertas = () =>
  cuandoEsteLibre(() => {
    import("../pages/DiscoverPage");
    import("../pages/BodyPage");
    import("../pages/LoginPage");
  });

/**
 * Lo que se toca enseguida, sólo con sesión (en el login, el modo invitado o el informe de un anunciante no se va
 * a usar) y salvo que el navegador pida ahorrar datos. El resto no: le pelearía ancho de banda a lo que hace falta.
 */
export const adelantarConSesion = () =>
  cuandoEsteLibre(() => {
    if (navigator.connection?.saveData) return;
    import("../pages/SuggestionsPage");
    import("../pages/ProfilePage");
    import("../pages/WineDetailPage");
  });
