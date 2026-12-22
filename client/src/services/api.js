import axios from "axios";
import { captureError } from "./errorMonitoring";
import { CLAVE_USUARIO } from "../utils/claveUsuario";
import { invalidarPedidos } from "../utils/pedidosCompartidos";

const devApiUrl = "http://localhost:4000/api";

const normalizeApiUrl = (value) => String(value || "").trim().replace(/\/$/, "");

const configuredApiUrl = normalizeApiUrl(import.meta.env.VITE_API_URL);

/**
 * ── "SE ME CIERRA LA SESIÓN SOLA DESPUÉS DE UN RATO" ────────────────────────
 *
 * Ésta era la causa, y estaba acá: en producción la app le pegaba a
 * `https://rincones-api.vercel.app/api` en vez de a `/api`.
 *
 * Verificado en el bundle publicado: `VITE_API_URL` está cargada en Vercel con
 * la URL absoluta de la API, y la condición vieja la aceptaba con sólo no ser
 * localhost. O sea que el rewrite de `client/vercel.json` —que existe
 * exactamente para que las llamadas salgan por el MISMO origen— quedaba sin
 * usar, y una variable de entorno bien intencionada desactivaba en silencio la
 * única razón por la que ese rewrite estaba puesto.
 *
 * Por qué eso mata la sesión: `rincones.vercel.app` y `rincones-api.vercel.app`
 * NO son dos subdominios del mismo sitio. `vercel.app` está en la Public Suffix
 * List, así que para el navegador son dos sitios distintos, y las cookies de
 * sesión (`authToken`, `refreshToken`, `SameSite=None; Secure`) pasan a ser
 * cookies de terceros. Safari/iOS las bloquea siempre; Chrome en incógnito y
 * bajo las restricciones nuevas; Firefox las aisla por sitio.
 *
 * Y el síntoma es exactamente el que se reportó, porque entonces el token de
 * acceso no viajaba en cookie sino en el header, desde localStorage:
 *
 *   entrás           → anda, el token nuevo está en localStorage
 *   15 minutos       → el token vence
 *   se abre la app   → 401 → se pide `/auth/refresh` → la cookie de refresh no
 *                      se manda (es de terceros) → 401 → al login
 *
 * De ahí que "reinstalar la PWA lo arregla temporalmente": no arregla nada,
 * te hace loguear de nuevo y volvés a tener 15 minutos de token fresco. Y de
 * ahí que pase igual en navegador y en PWA: no es del service worker (no hay),
 * es de dónde vive la cookie.
 *
 * ── LA REGLA, AHORA ─────────────────────────────────────────────────────────
 *
 * En producción sólo se acepta una URL configurada si es del MISMO origen que
 * la página. Cualquier otra cosa cae a `/api`, que es el rewrite. No es que la
 * variable esté prohibida: es que una URL cross-origin rompe la sesión de una
 * forma que no se nota hasta 15 minutos después, y eso no puede depender de que
 * nadie la cargue en el panel de Vercel. La condición vieja miraba lo que no
 * importaba (si parecía local); lo que importa es si es el mismo origen.
 */
export const resolverBaseUrl = ({ configurada, origen, produccion }) => {
  if (!produccion) return configurada || devApiUrl;
  if (!configurada) return "/api";
  // Relativa: ya es del mismo origen por definición.
  if (configurada.startsWith("/")) return configurada;
  try {
    return new URL(configurada).origin === origen ? configurada : "/api";
  } catch {
    return "/api";
  }
};

const baseURL = resolverBaseUrl({
  configurada: configuredApiUrl,
  origen: typeof window !== "undefined" ? window.location.origin : "",
  produccion: import.meta.env.PROD,
});

/** La cabecera que el server exige para escribir usando las cookies (protección CSRF). */
export const CABECERA_PROPIA = { "X-Requested-With": "rincones" };

const api = axios.create({
  baseURL,
  timeout: 12000,
  withCredentials: true, // La sesión viaja sólo en cookies httpOnly
  headers: { ...CABECERA_PROPIA },
});

/**
 * La sesión vive en cookies httpOnly que ningún script puede leer. Acá sólo se guarda CUÁNDO vence la
 * de acceso (no es secreto), para renovarla antes de mandar un pedido que ya daría 401.
 */
export const CLAVE_EXPIRA = "rincones_expira";

export const guardarExpiracion = (expiraEn) => {
  try {
    if (expiraEn) localStorage.setItem(CLAVE_EXPIRA, String(expiraEn));
    else localStorage.removeItem(CLAVE_EXPIRA);
  } catch {
    // Sin almacenamiento la app anda igual: renueva recién con el 401.
  }
};

// El token que guardaban las versiones anteriores ya no se usa: se borra.
try {
  localStorage.removeItem("rincones_token");
} catch {
  // Nada que borrar.
}

/** ¿La sesión de acceso ya venció (o vence en segundos)? Sin dato no se asume nada: manda el server. */
export const sesionVencida = (ahora = Date.now()) => {
  try {
    const expira = Number(localStorage.getItem(CLAVE_EXPIRA));
    return expira > 0 && expira - 5000 <= ahora;
  } catch {
    return false;
  }
};

/**
 * ¿Este pedido tiene que esperar a que se renueve la sesión antes de salir?
 * Los de /auth/ no (login, registro, el propio refresh), salvo /auth/me, que usa el token como cualquier otro.
 */
const esperaRenovacion = (url = "") => !url.includes("/auth/") || url.includes("/auth/me");

// Las métricas y la renovación de sesión no cambian datos de nadie.
const NO_CAMBIA_DATOS = ["/analytics/collect", "/promotions/events", "/auth/refresh"];

export const esEscritura = ({ method = "get", url = "" } = {}) =>
  !["get", "head", "options"].includes(String(method).toLowerCase()) && !NO_CAMBIA_DATOS.some((r) => url.includes(r));

// Una escritura deja viejo lo que se haya adelantado o esté en vuelo: al salir y al volver (haya ido bien o no).
const tirarSiEscribe = (config) => {
  if (config && esEscritura(config)) invalidarPedidos();
};

api.interceptors.request.use(async (config) => {
  tirarSiEscribe(config);
  /**
   * Al reabrir la app pasados los 15 minutos del token, cada pedido salía con el vencido, volvía con 401, esperaba la
   * renovación y se repetía: tres viajes en fila antes de ver nada. Ahora, si ya se sabe que venció, se renueva ANTES
   * (una sola vez, compartida entre todos los pedidos en vuelo) y el pedido sale con el token nuevo.
   */
  if (sesionVencida() && esperaRenovacion(config.url)) {
    try {
      await renovarSesion();
    } catch (error) {
      // Si renovar no se pudo, el pedido sale igual y el 401 (o el corte de red) lo resuelve quien llama. Se anota el
      // porqué para NO volver a renovar en la respuesta: dos esperas de hasta 25 s seguidas castigaban justo el
      // arranque en frío.
      config._falloDeRenovacion = error;
    }
  }
  return config;
});

// Manejo de expiración de sesión: si un endpoint protegido responde 401,
// limpiamos el token y volvemos al login (salvo que ya estemos en una pantalla
// de auth o consultando /auth/me, que se usa para hidratar la sesión al iniciar).
const AUTH_PATHS = ["/login", "/register", "/forgot-password", "/reset-password", "/admin"];

/**
 * Renovación de sesión.
 *
 * El token de acceso dura 15 minutos, así que un 401 casi siempre significa
 * "venció", no "no tenés permiso". En vez de mandar al login —que sería sacar a
 * la gente de la app cada cuarto de hora— se canjea el refresh y se reintenta la
 * llamada original. El usuario no se entera de nada.
 *
 * Una sola renovación a la vez: si vencen cinco llamadas juntas, las cinco
 * esperan la MISMA promesa. Sin esto se dispararían cinco refresh en paralelo y,
 * como el servidor rota el token en cada uso, cuatro llegarían con uno ya
 * consumido y cerrarían la sesión.
 */
let renovacionEnCurso = null;

/**
 * El refresh tiene su propio timeout, más largo que los 12s del resto.
 *
 * No es un número al azar: renovar la sesión puede caer justo en un arranque en
 * frío del server (levantar el proceso + conectar a Mongo), y ahí 12 segundos se
 * pasan. Cuando eso ocurría, axios abortaba pero el server había rotado igual:
 * el token viejo quedaba consumido, el nuevo nunca llegaba y la sesión moría.
 * O sea que el timeout corto no protegía de nada y además rompía sesiones.
 *
 * El server ahora sobrevive a esa carrera (ver `rotateRefreshToken`), así que
 * esto es el cinturón además del airbag: la mayoría de las veces ya no hace
 * falta llegar a reintentar.
 */
const REFRESH_TIMEOUT_MS = 25000;

/**
 * ¿Este 401 merece que se intente renovar la sesión?
 *
 * Está afuera del interceptor para poder testearla: la regla es corta y su error
 * más probable —dejar afuera una ruta que sí tenía que renovar— no se nota en el
 * momento sino como "la app me saca la sesión", que es lo que efectivamente pasó
 * con `/auth/me` y tardó en encontrarse.
 *
 * Renuevan TODAS las llamadas protegidas, incluido `/auth/me` (es la que hidrata la
 * sesión al arrancar y usa el token de acceso como cualquier otra). No renuevan
 * login, registro, logout, recuperación de contraseña ni el refresh mismo: ninguna
 * necesita un token válido, así que un 401 ahí significa otra cosa.
 */
export const debeRenovarSesion = ({ status, url = "", yaReintentado = false }) => {
  if (status !== 401 || yaReintentado) return false;
  if (url.includes("/auth/me")) return true;
  return !url.includes("/auth/");
};

const renovarSesion = async () => {
  if (!renovacionEnCurso) {
    renovacionEnCurso = api
      .post("/auth/refresh", null, { timeout: REFRESH_TIMEOUT_MS })
      .then(() => true)
      .catch((error) => {
        // El server contestó que no hay sesión: no tiene sentido volver a intentarlo en cada pedido.
        const status = error?.response?.status;
        if (status === 401 || status === 403) guardarExpiracion(null);
        throw error;
      })
      .finally(() => {
        renovacionEnCurso = null;
      });
  }
  return renovacionEnCurso;
};

api.interceptors.response.use(
  (response) => {
    tirarSiEscribe(response?.config);
    // Login, registro, Google, reset y refresh avisan cuánto dura la sesión que acaban de abrir.
    const duraMs = response?.data?.data?.duraMs;
    if (duraMs) guardarExpiracion(Date.now() + duraMs);
    return response;
  },
  async (error) => {
    tirarSiEscribe(error?.config);
    const status = error?.response?.status;
    const original = error?.config;
    const url = original?.url || "";
    const isMeCheck = url.includes("/auth/me");
    const isAuthCall = url.includes("/auth/");

    // Sólo 5xx: un 401 acá es la expiración normal de la sesión (ver arriba) y
    // un 4xx es una respuesta esperada (validación, permisos). Reportar esos
    // sería ruido, no una falla real. Nunca se manda el body de la request: sólo
    // a dónde y qué método, que alcanza para reconocer el endpoint que falló.
    if (status >= 500) {
      captureError(error, { url, method: original?.method, status });
    }

    // `_reintentado` evita el bucle: si la llamada ya se rehizo con un token
    // nuevo y vuelve a dar 401, el problema no es la expiración.
    // La renovación ya se intentó (y falló) antes de salir el pedido: no se repite. Si falló por red o por el server, eso
    // es lo que se informa (no «no hay sesión»); si el refresh contestó 401/403, la sesión terminó de verdad y se sigue.
    const falloPrevio = original?._falloDeRenovacion;
    if (falloPrevio && status === 401) {
      const estadoRefresh = falloPrevio?.response?.status;
      if (estadoRefresh === undefined || estadoRefresh >= 500) return Promise.reject(falloPrevio);
    }

    if (original && debeRenovarSesion({ status, url, yaReintentado: original._reintentado || Boolean(falloPrevio) })) {
      original._reintentado = true;
      try {
        await renovarSesion();
        return api(original);
      } catch (refreshError) {
        const refreshStatus = refreshError?.response?.status;
        // El refresh mismo no pudo contestar (timeout, sin red, arranque en frío
        // del server: exactamente lo esperable al reabrir la PWA después de un
        // rato). Eso NO dice que la sesión terminó, sólo que no se pudo preguntar
        // — y sin embargo, si seguíamos de largo, lo que llegaba a quien llamó
        // (AuthContext) era el 401 ORIGINAL de `/auth/me`, que sí mira como
        // definitivo. Ahí es donde la app deslogueaba con una sesión viva: el
        // fallo de red del refresh se disfrazaba de "no hay sesión". Propagar el
        // error del refresh (sin status, o 5xx) en vez del 401 original deja que
        // `esFalloDeRed` en el cliente lo reconozca como lo que es.
        if (refreshStatus === undefined || refreshStatus >= 500) {
          return Promise.reject(refreshError);
        }
        // El refresh sí contestó (401/403): la sesión terminó de verdad. Seguimos
        // abajo con el 401 original, que cierra sesión como corresponde.
      }
    }

    // Al login sólo se manda cuando la renovación ya falló. `/auth/me` no redirige:
    // es la consulta con la que la app averigua si hay sesión, y su respuesta
    // negativa la maneja quien la llamó.
    if (status === 401 && !isMeCheck && !isAuthCall && typeof window !== "undefined") {
      guardarExpiracion(null);
      try {
        // El usuario guardado se va con la sesión: no queda dato personal de una sesión que ya no existe.
        localStorage.removeItem(CLAVE_USUARIO);
      } catch {
        // Sin almacenamiento no hay nada que borrar.
      }
      const onAuthScreen = AUTH_PATHS.some((p) => window.location.pathname.startsWith(p));
      if (!onAuthScreen) {
        window.location.assign("/login");
      }
    }

    return Promise.reject(error);
  }
);

export default api;
