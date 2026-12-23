import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../hooks/useAuth";
import { useToast } from "../context/ToastContext";
import { useWineStats } from "../hooks/useWineStats";
import { useSpendingStats } from "../hooks/useSpendingStats";
import { getProfile, updateProfile } from "../services/authApi";
import { initials, avatarColor } from "../utils/identity";
import { errorHaptic } from "../utils/haptics";
import Fila from "../components/Fila";
import Barras from "../components/Barras";
import { useWineCollection } from "../hooks/useWineCollection";
import { loMasTomado } from "../utils/loMasTomado";
import DeleteAccountModal from "../components/DeleteAccountModal";
import { exportarMisDatos, eliminarCuenta } from "../services/accountApi";
import { limpiarDatosLocales } from "../utils/limpiarDatosLocales";
import ProfileEditor from "../components/ProfileEditor";
import PreferencesEditor from "../components/PreferencesEditor";
import { decimal, queMostrarDeLaInversion } from "../utils/perfilDatos";
import PieDeLaApp from "../components/PieDeLaApp";

import ConfirmModal from "../components/ConfirmModal";
import "./ProfilePage.css";

export default function ProfilePage() {
  const navigate = useNavigate();
  const { user, isAdmin, logout, refreshUser } = useAuth();
  const { showSuccess, showError } = useToast();
  const { stats: wineStats, loading: statsLoading } = useWineStats();
  const { spending } = useSpendingStats();
  const { wines } = useWineCollection();
  const { uvas, regiones } = useMemo(() => loMasTomado(wines), [wines]);

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const [showDeleteAccount, setShowDeleteAccount] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [showPrefs, setShowPrefs] = useState(false);
  const [profileData, setProfileData] = useState({
    firstName: user?.firstName || "",
    lastName: user?.lastName || "",
    bio: "",
    city: "",
    country: "",
    birthDate: "",
    avatar: user?.avatar || "",
    avatarPhoto: "",
  });

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        setLoading(true);
        const profile = await getProfile();
        if (!mounted) return;
        if (profile) {
          setProfileData((prev) => ({ ...prev, ...profile }));
        }
      } catch (err) {
        showError?.("No se pudo cargar tu perfil");
        console.error(err);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    load();
    return () => {
      mounted = false;
    };
  }, [showError]);

  const handleLogout = async () => {
    try {
      await logout();
      navigate("/login");
    } catch {
      errorHaptic();
      showError?.("No se pudo cerrar la sesión");
    }
  };

  /**
   * Bajar el archivo con todo lo cargado.
   *
   * El estado `exportando` no es decorativo: el archivo se arma del lado del
   * servidor leyendo cinco colecciones, y con una bodega grande puede tardar
   * unos segundos sin que pase nada visible. Sin el aviso, el toque parece no
   * haber funcionado y la persona lo repite.
   */
  const exportarDatos = async () => {
    if (exportando) return;
    setExportando(true);
    try {
      const nombre = await exportarMisDatos();
      showSuccess?.(`Descargamos ${nombre}`);
    } catch {
      errorHaptic();
      showError?.("No pudimos preparar el archivo. Probá de nuevo.");
    } finally {
      setExportando(false);
    }
  };

  /**
   * La baja.
   *
   * No se atrapa el error acá: el modal lo muestra adentro, al lado de los
   * campos, que es donde la persona está mirando. Atraparlo acá y mostrar un
   * toast dejaría el formulario abierto como si no hubiera pasado nada.
   */
  const eliminarMiCuenta = async ({ confirmEmail, password }) => {
    await eliminarCuenta({ confirmEmail, password });
    // La sesión ya no vale: el server borró el usuario y limpió las cookies.
    limpiarDatosLocales();
    navigate("/login", { replace: true });
  };

  const handleSaveProfile = async (form) => {
    try {
      setSaving(true);
      const updated = { ...profileData, ...form };
      await updateProfile(updated);
      setProfileData(updated);
      setIsEditing(false);
      /**
       * El header vive de `user` (AuthContext), no de `profileData`.
       *
       * Son dos copias del mismo dato traídas de dos endpoints distintos
       * (`/auth/me` y `/users/me`), así que guardar acá dejaba la de arriba
       * vieja: cambiabas el nombre —o sacabas la foto de Google— y el header
       * seguía mostrando lo anterior hasta cerrar y volver a abrir la app.
       * Se notaba poco cuando el header sólo tenía iniciales; con la foto es
       * evidente.
       */
      await refreshUser?.();
      showSuccess?.("Perfil actualizado");
    } catch (err) {
      showError?.("No se pudo actualizar el perfil");
      console.error(err);
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="profile-page">
        <div className="page-loading">
          <span className="spinner" aria-hidden="true" />
          <span>Cargando tu perfil…</span>
        </div>
      </div>
    );
  }

  const totales = wineStats?.totals || {};
  const tomados = totales.consumed || 0;
  const sinVinos = !statsLoading && Boolean(wineStats) && !totales.total;
  const nombre = [profileData.firstName, profileData.lastName].filter(Boolean).join(" ");
  const lugar = [profileData.city, profileData.country].filter(Boolean).join(", ");
  const numeros = [
    [tomados, tomados === 1 ? "tomado" : "tomados"],
    [wineStats?.recientes?.esteAnio || 0, `en ${new Date().getFullYear()}`],
    ...(wineStats?.avgRating > 0 ? [[decimal(wineStats.avgRating), "promedio"]] : []),
  ];
  // Un total sobre pocos vinos con precio parecería el de toda la bodega (la regla está en utils/perfilDatos.js).
  const inversion =
    spending?.totalSpent > 0
      ? queMostrarDeLaInversion({
          winesWithPrice: spending.winesWithPrice,
          totalVinos: totales.total || 0,
          bestValueWine: spending.bestValueWine,
        })
      : null;

  return (
    <div className="profile-page">
      <header className="cuenta__cabeza">
        {profileData.avatarPhoto ? (
          <img className="cuenta__avatar" src={profileData.avatarPhoto} alt="" />
        ) : (
          <span className={`cuenta__avatar avatar-color--${avatarColor(profileData.avatar)}`} aria-hidden="true">
            {initials(user)}
          </span>
        )}
        <div className="cuenta__quien">
          {nombre ? (
            <h2>{nombre}</h2>
          ) : (
            <button type="button" className="cuenta__sin-nombre" onClick={() => setIsEditing(true)}>
              Poné tu nombre
            </button>
          )}
          {lugar && <p>{lugar}</p>}
        </div>
      </header>

      {sinVinos ? (
        <p className="cuenta__vacio">
          Tus números aparecen cuando cargues vinos.
          <button type="button" onClick={() => navigate("/agregar")}>Agregar un vino</button>
        </p>
      ) : (
        <dl className="cuenta__numeros" aria-busy={statsLoading}>
          {!statsLoading &&
            wineStats &&
            numeros.map(([n, rotulo]) => (
              <div key={rotulo}>
                <dd>{n}</dd>
                <dt>{rotulo}</dt>
              </div>
            ))}
        </dl>
      )}

      <div className="cuenta__cuerpo">
        <div>
          {uvas.length > 0 && (
            <section className="cuenta__mas">
              <h2 className="titulo-seccion">Lo que más tomás</h2>
              <Barras items={uvas} etiqueta="Uvas" />
              {regiones.length > 0 && (
                <>
                  <h3>Regiones</h3>
                  <Barras items={regiones} etiqueta="Regiones" />
                </>
              )}
            </section>
          )}

          <div className="cuenta__filas">
            <Fila titulo="Valoraciones" valor={wineStats?.ratedCount || undefined} to="/valoraciones" />
            <Fila titulo="Diario" to="/diario" />
            {totales.bottles > 0 && (
              <p className="cuenta__dato">
                Botellas en casa
                <span>{totales.bottles}</span>
              </p>
            )}
            {inversion?.mejorRelacion && (
              <p className="cuenta__dato">
                Mejor precio-calidad
                <span>{spending.bestValueWine.name}</span>
              </p>
            )}
            {inversion?.total && (
              <p className="cuenta__dato">
                Gastado
                <span>
                  ${spending.totalSpent.toLocaleString("es-AR", { maximumFractionDigits: 0 })} en {spending.winesWithPrice} vinos
                </span>
              </p>
            )}
          </div>
        </div>

        <section className="cuenta__ajustes">
          <h2 className="titulo-seccion">Ajustes</h2>
          <Fila titulo="Editar perfil" onClick={() => setIsEditing(true)} />
          <Fila titulo="Preferencias de gusto" onClick={() => setShowPrefs(true)} />
          {isAdmin && <Fila titulo="Panel de administración" to="/admin" />}
          <Fila titulo="Privacidad y términos" to="/privacidad" />
          <Fila
            titulo={exportando ? "Preparando el archivo…" : "Descargar mis datos"}
            onClick={exportarDatos}
            disabled={exportando}
          />
          <div className="cuenta__salidas">
            <button type="button" onClick={() => setShowLogoutConfirm(true)}>Cerrar sesión</button>
            <button type="button" className="is-peligro" onClick={() => setShowDeleteAccount(true)}>Eliminar cuenta</button>
          </div>
        </section>
      </div>

      {/* El final de la pantalla, a propósito: la letra chica de la app. */}
      <PieDeLaApp />

      <ConfirmModal
        isOpen={showLogoutConfirm}
        title="¿Cerrar sesión?"
        message="Vas a tener que volver a ingresar tus datos para entrar."
        confirmText="Cerrar sesión"
        cancelText="Cancelar"
        onConfirm={handleLogout}
        onCancel={() => setShowLogoutConfirm(false)}
      />

      {/* La baja de cuenta. El modal pide el email escrito a mano y la
          contraseña: existía desde hace rato pero no estaba montado en ninguna
          pantalla, así que `DELETE /api/users/me` sólo se podía alcanzar por
          API. O sea que la app ofrecía borrar tus datos a quien supiera usar
          curl. */}
      <DeleteAccountModal
        isOpen={showDeleteAccount}
        email={user?.email}
        onCancel={() => setShowDeleteAccount(false)}
        onConfirm={eliminarMiCuenta}
        onExport={exportarDatos}
        exporting={exportando}
      />

      {isEditing && (
        <ProfileEditor
          initialData={profileData}
          email={user?.email}
          saving={saving}
          onCancel={() => setIsEditing(false)}
          onSave={handleSaveProfile}
        />
      )}

      {showPrefs && (
        <PreferencesEditor
          initialTypes={profileData.preferences?.favoriteTypes || []}
          initialVarietals={profileData.preferences?.favoriteVarietals || []}
          onClose={() => setShowPrefs(false)}
          onSaved={(prefs) =>
            setProfileData((p) => ({ ...p, preferences: { ...p.preferences, ...prefs } }))
          }
        />
      )}
    </div>
  );
}
