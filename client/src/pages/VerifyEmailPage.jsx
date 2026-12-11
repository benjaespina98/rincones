import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { verifyEmail } from "../services/authApi";
import { useAuth } from "../hooks/useAuth";
import Icon from "../components/Icon";
import PasswordInput from "../components/PasswordInput";
import "./Auth.css";

// Estados de la confirmación. `clave` aparece sólo si este navegador no tiene la
// sesión de la cuenta: entonces el link no alcanza y se pide la contraseña.
const ESTADOS = { cargando: "cargando", clave: "clave", ok: "ok", error: "error" };

const pideContrasena = (err) => err.response?.data?.code === "FALTA_CONTRASENA";

export default function VerifyEmailPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  // El token se lee una vez y se saca de la URL: no queda en el historial ni en los reportes de error.
  const [{ token, email }] = useState(() => ({
    token: searchParams.get("token") || "",
    email: searchParams.get("email") || "",
  }));
  const { user, refreshUser } = useAuth();

  const [estado, setEstado] = useState(ESTADOS.cargando);
  const [mensaje, setMensaje] = useState("");
  const [password, setPassword] = useState("");
  const [enviando, setEnviando] = useState(false);
  // El link puede llegar sin datos (se copió mal, o alguien lo abrió a mano) o
  // el pedido puede llegar dos veces en desarrollo (StrictMode monta dos
  // veces): que se dispare una sola vez por token.
  const yaPedido = useRef(false);

  const confirmado = () => {
    setEstado(ESTADOS.ok);
    /**
     * ── EL BUG: "TENGO QUE ACTUALIZAR PARA QUE ME RECONOZCA" ──────────────
     *
     * Acá decía `if (user) refreshUser()`, y `user` es el de la primera
     * pintada: el efecto que confirma corre una sola vez (a propósito) y
     * `user` queda congelado en lo que valía en ese instante.
     *
     * El caso que rompía es el más común de todos: tocar el link desde la
     * app de mail casi siempre abre una pestaña NUEVA, y en una pestaña
     * nueva `AuthContext` arranca sin sesión todavía —está a mitad de
     * preguntarle al server quién sos— así que `user` es `null` en esa
     * primera pintada. La cuenta SÍ quedaba confirmada (`verifyEmail` ya
     * había contestado bien, por eso esta pantalla decía "¡Email
     * confirmado!"), pero nadie volvía a avisarle al resto de la app: la
     * hidratación propia de `AuthContext` podía terminar de correr ANTES de
     * que el servidor supiera de la verificación, y ahí quedaba trabada con
     * el estado viejo hasta un F5.
     *
     * `refreshUser` no tiene ese problema —es `hydrateUser`, la misma
     * función siempre (ver el `useCallback` en AuthContext.jsx)— así que
     * llamarla sin la condición es seguro pase lo que pase: con sesión en
     * este navegador, se entera de la confirmación; sin sesión (alguien
     * abrió el link sin estar logueado en esta pestaña), no hace nada malo.
     */
    refreshUser();
  };

  const fallo = (err) => {
    setEstado(ESTADOS.error);
    setMensaje(err.response?.data?.message || "El enlace es inválido o expiró.");
  };

  const confirmar = async () => {
    try {
      await verifyEmail({ token, email });
      return confirmado();
    } catch (err) {
      if (!pideContrasena(err)) return fallo(err);
    }
    // Puede haber sesión con el acceso vencido: se renueva y se prueba una vez más antes de pedir nada.
    const me = await refreshUser({ silencioso: true });
    if (me?.email === email.trim().toLowerCase()) {
      try {
        await verifyEmail({ token, email });
        return confirmado();
      } catch (err) {
        if (!pideContrasena(err)) return fallo(err);
      }
    }
    setEstado(ESTADOS.clave);
  };

  useEffect(() => {
    setSearchParams({}, { replace: true });
    if (!token || !email) {
      setEstado(ESTADOS.error);
      setMensaje("El enlace es inválido o está incompleto. Abrilo de nuevo desde el mail o pedí uno nuevo.");
      return;
    }
    if (yaPedido.current) return;
    yaPedido.current = true;

    confirmar();
    // Sólo debe correr una vez, con el token/email que traía la URL.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const enviarContrasena = async (e) => {
    e.preventDefault();
    if (!password) {
      setMensaje("Escribí tu contraseña.");
      return;
    }
    try {
      setEnviando(true);
      setMensaje("");
      await verifyEmail({ token, email, password });
      confirmado();
    } catch (err) {
      // Contraseña mal o demasiados intentos: se queda el formulario con el motivo.
      if ([403, 429].includes(err.response?.status)) setMensaje(err.response.data?.message || "No pudimos confirmarlo.");
      else fallo(err);
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-brand">
          <span className="auth-brand__mark" aria-hidden="true">
            <Icon name={estado === ESTADOS.ok ? "check" : "mail"} size={26} />
          </span>
          <h1 className="auth-brand__title">
            {estado === ESTADOS.cargando && "Confirmando tu email…"}
            {estado === ESTADOS.clave && "Confirmá que es tu cuenta"}
            {estado === ESTADOS.ok && "Email confirmado"}
            {estado === ESTADOS.error && "No pudimos confirmarlo"}
          </h1>
          {estado === ESTADOS.ok && (
            <p className="auth-brand__subtitle">Cuenta activa.</p>
          )}
          {estado === ESTADOS.clave && (
            <p className="auth-brand__subtitle">
              Escribí la contraseña de {email}. Si no creaste esta cuenta, cerrá esta página.
            </p>
          )}
        </div>

        {estado === ESTADOS.cargando && <span className="auth-spinner" aria-hidden="true" />}

        {estado === ESTADOS.error && (
          <div className="auth-error" role="alert">
            <Icon name="alert-triangle" size={16} />
            {mensaje}
          </div>
        )}

        {estado === ESTADOS.clave && (
          <>
            {mensaje && (
              <div className="auth-error" role="alert">
                <Icon name="alert-triangle" size={16} />
                {mensaje}
              </div>
            )}
            <form onSubmit={enviarContrasena} className="auth-form" noValidate>
              <div className="auth-field">
                <label className="auth-field__label" htmlFor="password">Contraseña</label>
                <PasswordInput
                  id="password"
                  value={password}
                  onChange={(e) => { setMensaje(""); setPassword(e.target.value); }}
                  disabled={enviando}
                />
              </div>
              <button type="submit" className="auth-submit" disabled={enviando}>
                {enviando ? <span className="auth-spinner" aria-hidden="true" /> : <>Confirmar email <Icon name="check" size={18} /></>}
              </button>
              <Link to="/forgot-password" className="auth-link">Olvidé mi contraseña</Link>
            </form>
          </>
        )}

        <div className="auth-footer">
          <Link to={user ? "/perfil" : "/login"} className="auth-link">
            {user ? "Ir a mi perfil" : "← Volver al inicio de sesión"}
          </Link>
        </div>
      </div>
    </div>
  );
}
