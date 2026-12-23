import BottomSheet from "./BottomSheet";
import Button from "./Button";
import Chip from "./Chip";
import Dropdown from "./Dropdown";
import "./BodegaFilters.css";

/**
 * Filtros y orden de Mi Bodega, en una hoja. El botón de abajo dice cuántos vinos quedan. Al final, las dos cosas que se
 * piden de vez en cuando y no merecen un lugar fijo en la lista: preguntarle al Sommelier qué abrir y seleccionar varios.
 */

const ORDENES = [
  { value: "recent", label: "Recientes" },
  { value: "name", label: "A → Z" },
  { value: "rating", label: "Mejor puntuados" },
  { value: "year", label: "Cosecha nueva" },
  { value: "price", label: "Precio" },
];

const NOMBRE_FACETA = { uva: "uva", region: "región", cosecha: "cosecha", bodega: "bodega", puntaje: "puntaje" };

/**
 * El rótulo de la sección, armado con las facetas que se están mostrando:
 * "Uva", "Uva y cosecha", "Uva, región y cosecha". Prometer un filtro que no
 * está abajo es peor que no tener la sección.
 */
const rotuloFacetas = (facetas) => {
  const nombres = facetas.map((f) => NOMBRE_FACETA[f]);
  const texto =
    nombres.length === 1 ? nombres[0] : `${nombres.slice(0, -1).join(", ")} y ${nombres[nombres.length - 1]}`;
  return texto.charAt(0).toUpperCase() + texto.slice(1);
};

const TIPOS = [
  { value: "all", label: "Todos" },
  { value: "red", label: "Tintos" },
  { value: "white", label: "Blancos" },
  { value: "rosé", label: "Rosados" },
  { value: "sparkling", label: "Espumantes" },
  { value: "fortified", label: "Fortificados" },
];

export default function BodegaFilters({
  abierto,
  onClose,
  resultados,
  sortBy,
  setSortBy,
  probado,
  vista,
  setProbado,
  soloListos,
  setSoloListos,
  tipoFilter,
  setTipoFilter,
  varietalFilter,
  setVarietalFilter,
  varietalOptions,
  regionFilter,
  setRegionFilter,
  regionOptions,
  vintageFilter,
  setVintageFilter,
  vintageOptions,
  wineryFilter = "all",
  setWineryFilter,
  wineryOptions = [],
  puntajeMin = "all",
  setPuntajeMin,
  hayFiltros,
  onLimpiar,
  cierraAnio = false,
  setCierraAnio,
  cierranEsteAnio = 0,
  /** Sin esto, la acción no se ofrece. */
  onEstaNoche,
  onElegirVarios,
}) {
  // Qué facetas tienen algo para elegir en ESTA bodega.
  const facetas = [
    varietalOptions.length > 1 && "uva",
    regionOptions.length > 1 && "region",
    vintageOptions.length > 1 && "cosecha",
    wineryOptions.length > 1 && "bodega",
    "puntaje",
  ].filter(Boolean);

  return (
    <BottomSheet
      isOpen={abierto}
      onClose={onClose}
      title="Filtros y orden"
      className="bfilters"
      footer={
        <>
          <Button variant="ghost" size="lg" onClick={onLimpiar} disabled={!hayFiltros}>
            Limpiar
          </Button>
          {/* El número contesta "¿me va a quedar algo?" antes de cerrar. */}
          <Button variant="primary" size="lg" className="bfilters__ver" onClick={onClose}>
            Ver {resultados} {resultados === 1 ? "vino" : "vinos"}
          </Button>
        </>
      }
    >
      <section className="bfilters__group">
        <span className="bfilters__label">Ordenar por</span>
        <div className="bfilters__chips">
          {ORDENES.map((o) => (
            <Chip key={o.value} active={sortBy === o.value} onClick={() => setSortBy(o.value)}>
              {o.label}
            </Chip>
          ))}
        </div>
      </section>

      <section className="bfilters__group">
        <span className="bfilters__label">Mostrar sólo</span>
        <div className="bfilters__chips">
          {/* Favoritos y Tomados no están acá: son pestañas. «Sin tomar» no tiene sentido adentro de Tomados. */}
          {vista !== "probados" && (
            <Chip
              active={probado === false}
              onClick={() => setProbado(probado === false ? null : false)}
            >
              Sin tomar
            </Chip>
          )}
          <Chip active={soloListos} onClick={() => setSoloListos((v) => !v)}>
            Listos para abrir
          </Chip>
          {(cierranEsteAnio > 0 || cierraAnio) && (
            <Chip active={cierraAnio} onClick={() => setCierraAnio((v) => !v)}>
              Cierran este año
            </Chip>
          )}
        </div>
      </section>

      <section className="bfilters__group">
        <span className="bfilters__label">Tipo</span>
        <div className="bfilters__chips">
          {TIPOS.map((t) => (
            <Chip
              key={t.value}
              /* El chip del tipo toma el color del tipo cuando está elegido: en
                 una fila de filtros por tipo, el color ES la información. */
              type={t.value === "all" ? undefined : t.value}
              active={tipoFilter === t.value}
              onClick={() => setTipoFilter(t.value)}
            >
              {t.label}
            </Chip>
          ))}
        </div>
      </section>

      {/* Cada faceta aparece sólo si hay más de un valor, y el rótulo nombra las que están. */}
      {facetas.length > 0 && (
        <section className="bfilters__group">
          <span className="bfilters__label">{rotuloFacetas(facetas)}</span>
          <div className="bfilters__combos">
            {facetas.includes("uva") && (
              <Dropdown
                ariaLabel="Filtrar por uva"
                value={varietalFilter}
                onChange={setVarietalFilter}
                options={[
                  { value: "all", label: "Todas las uvas" },
                  ...varietalOptions.map((v) => ({ value: v, label: v })),
                ]}
              />
            )}
            {facetas.includes("region") && (
              <Dropdown
                ariaLabel="Filtrar por región"
                value={regionFilter}
                onChange={setRegionFilter}
                options={[
                  { value: "all", label: "Todas las regiones" },
                  ...regionOptions.map((r) => ({ value: r, label: r })),
                ]}
              />
            )}
            {facetas.includes("bodega") && (
              <Dropdown
                ariaLabel="Filtrar por bodega"
                value={wineryFilter}
                onChange={setWineryFilter}
                options={[
                  { value: "all", label: "Todas las bodegas" },
                  ...wineryOptions.map((b) => ({ value: b, label: b })),
                ]}
              />
            )}
            {facetas.includes("puntaje") && (
              <Dropdown
                ariaLabel="Filtrar por puntaje mínimo"
                value={puntajeMin}
                onChange={setPuntajeMin}
                options={[
                  { value: "all", label: "Cualquier puntaje" },
                  { value: "5", label: "5 estrellas" },
                  { value: "4", label: "4 o más" },
                  { value: "3", label: "3 o más" },
                ]}
              />
            )}
            {facetas.includes("cosecha") && (
              <Dropdown
                ariaLabel="Filtrar por cosecha"
                value={vintageFilter}
                onChange={setVintageFilter}
                options={[
                  { value: "all", label: "Todas las cosechas" },
                  ...vintageOptions.map((v) => ({ value: v, label: v })),
                ]}
              />
            )}
          </div>
        </section>
      )}

      {(onEstaNoche || onElegirVarios) && (
        <div className="bfilters__acciones">
          {onEstaNoche && (
            <button type="button" className="sheet-accion" onClick={onEstaNoche}>
              ¿Qué abro esta noche?
            </button>
          )}
          {onElegirVarios && (
            <button type="button" className="sheet-accion" onClick={onElegirVarios}>
              Seleccionar vinos
            </button>
          )}
        </div>
      )}
    </BottomSheet>
  );
}
