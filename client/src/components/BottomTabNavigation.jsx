import { Fragment } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import Icon from "./Icon";
import Logo from "./Logo";
import AddWineButton from "./AddWineButton";
import { tapHaptic } from "../utils/haptics";
import { useAuth } from "../hooks/useAuth";
import { isAdminUser } from "../utils/identity";
import { TABS, tabForPath } from "../data/navigation";
import "./BottomTabNavigation.css";

export default function BottomTabNavigation() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();

  // La lista de pestañas y la regla de "qué pestaña corresponde a esta URL"
  // viven en data/navigation.js, compartidas con AppLayout.
  const activeTab = tabForPath(location.pathname);

  const handleTabClick = (path) => {
    if (path === location.pathname) return;
    tapHaptic();
    navigate(path);
  };

  return (
    <nav className="bottom-tabs-container" aria-label="Navegación principal">
      <div className="bottom-tabs">
        <div className="sidebar-brand" aria-hidden="true">
          <Logo size={26} className="sidebar-brand__mark" />
          <span className="sidebar-brand__name">Rincones</span>
        </div>

        {TABS.map((tab, i) => {
          const activo = activeTab === tab.id;
          return (
            <Fragment key={tab.id}>
              {/* Escanear va entre Sommelier y Mi Bodega: la acción principal en medio de la fila. */}
              {i === 2 && <AddWineButton />}
              <button
                className={`tab-button ${activo ? "active" : ""}`}
                onClick={() => handleTabClick(tab.path)}
                aria-label={tab.label}
                aria-current={activo ? "page" : undefined}
                type="button"
              >
                <span className="tab-icon">
                  <Icon name={tab.icon} filled size={23} />
                  {tab.id === "cuenta" && isAdminUser(user) && (
                    <span className="tab-avatar__admin" role="img" aria-label="Cuenta de administrador" />
                  )}
                </span>
                <span className="tab-label">{tab.label}</span>
              </button>
            </Fragment>
          );
        })}
      </div>
    </nav>
  );
}
