import { useState } from "react";
import Icon from "./Icon";
import CollapsibleSection from "./CollapsibleSection";
import WineRecipeSheet from "./WineRecipeSheet";
import { NIGHT_PLANS } from "../data/playlists";
import { getWineRecipe } from "../services/wineSearchApi";
import "../styles/shared/SettingsSheet.css";
import "../styles/shared/WinePlan.css";

/**
 * Qué cocinar con este vino: se elige el plan y, si se pide, la receta. Sólo ahí se llama al servidor. La música de la
 * ficha sigue al plan elegido (`onPlanChange`).
 */
export default function WinePlan({ wine, info, onPlanChange }) {
  const [plan, setPlan] = useState(null);
  // Las recetas ya traídas, por plan: cambiar de plan y volver no vuelve a pedir.
  const [recipes, setRecipes] = useState({});
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  const receta = plan ? recipes[plan] : null;
  const elegirPlan = (value) => {
    setFailed(false);
    const siguiente = plan === value ? null : value;
    setPlan(siguiente);
    onPlanChange?.(siguiente);
  };

  const verReceta = async () => {
    if (!plan || loading) return;
    // Ya la teníamos: se abre y listo, sin volver a pedirla.
    if (recipes[plan]) {
      setSheetOpen(true);
      return;
    }

    setLoading(true);
    setFailed(false);
    try {
      const data = await getWineRecipe(wine, plan);
      if (data) {
        setRecipes((prev) => ({ ...prev, [plan]: data }));
        setSheetOpen(true);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  };

  return (
    <CollapsibleSection title="Qué cocinar" hint={receta?.dish}>
      <div className="wine-plan__chips" role="group" aria-label="Elegí el plan">
        {NIGHT_PLANS.map(({ value, label }) => (
          <button
            key={value}
            type="button"
            className={`wine-plan__chip ${plan === value ? "is-on" : ""}`}
            onClick={() => elegirPlan(value)}
            aria-pressed={plan === value}
          >
            {label}
            {plan === value && <Icon name="x" size={12} className="wine-plan__chip-x" />}
          </button>
        ))}
      </div>

      {plan && (
        <div className="wine-plan__body">
          <button
            type="button"
            className="wine-plan__cta"
            onClick={verReceta}
            disabled={loading}
          >
            {loading ? (
              <>
                <span className="wine-plan__spin" aria-hidden="true" />
                Pensando qué le va…
              </>
            ) : (
              <>
                <Icon name="utensils" size={15} />
                {receta ? receta.dish : failed ? "Reintentar la receta" : "Ver una receta"}
              </>
            )}
          </button>

          {failed && !loading && (
            <p className="wine-plan__failed">
              No se pudo armar la receta. Probá de nuevo.
            </p>
          )}
        </div>
      )}

      {sheetOpen && receta && (
        <WineRecipeSheet receta={receta} wine={wine} info={info} onClose={() => setSheetOpen(false)} />
      )}
    </CollapsibleSection>
  );
}
