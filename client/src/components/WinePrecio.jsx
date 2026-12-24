import { useEffect, useState } from "react";
import CollapsibleSection from "./CollapsibleSection";
import Icon from "./Icon";
import { getWinePrice, mercadoLibreUrl } from "../services/wineSearchApi";

const pesos = (n) => `$${Number(n).toLocaleString("es-AR")}`;

/** "15% por debajo del promedio". Con una banda del 10%: cien pesos de diferencia no son un hallazgo. */
const comparar = (tuyo, promedio) => {
  const brecha = (tuyo - promedio) / promedio;
  if (Math.abs(brecha) < 0.1) return "en línea con lo que paga el resto";
  return `${Math.round(Math.abs(brecha) * 100)}% por ${brecha < 0 ? "debajo" : "encima"} del promedio`;
};

/**
 * El precio de mercado. Con promedio de la comunidad es una fila que se abre (y compara con lo que pagaste); sin
 * promedio, la fila es el link a MercadoLibre. Mientras se busca no se dibuja nada: cambiarla después haría saltar la
 * ficha.
 */
export default function WinePrecio({ wine, pagaste = 0 }) {
  const { name, winery, varietal } = wine;
  const clave = [name, winery, varietal].join("|");
  // El precio va con el vino del que es: si cambia el nombre, lo anterior no vale.
  const [leido, setLeido] = useState({ clave: null, precio: null });

  useEffect(() => {
    if (!name) return undefined;
    let activo = true;
    getWinePrice(name, winery, varietal)
      .catch(() => null)
      .then((precio) => activo && setLeido({ clave, precio }));
    return () => {
      activo = false;
    };
  }, [name, winery, varietal, clave]);

  if (leido.clave !== clave) return null;
  const { precio } = leido;

  const enlace = { href: mercadoLibreUrl(name, winery, varietal), target: "_blank", rel: "noopener noreferrer" };
  if (!precio) {
    return (
      <a className="ficha-fila-enlace" {...enlace} aria-label="Ver precios en MercadoLibre (se abre en otra ventana)">
        <span>Ver precios</span>
        <Icon name="chevron-right" size={18} strokeWidth="1.75" />
      </a>
    );
  }

  return (
    <CollapsibleSection id="wine-price" title="Precios" hint={`~${pesos(precio.avg)}`}>
      <p className="ficha-texto">
        {pesos(precio.avg)} {precio.currency}, promedio de {precio.count} {precio.count === 1 ? "persona" : "personas"}.
        {pagaste > 0 && ` Vos pagaste ${pesos(pagaste)}: ${comparar(Number(pagaste), precio.avg)}.`}
      </p>
      <a className="ficha-enlace" {...enlace}>
        Ver precios en MercadoLibre
      </a>
    </CollapsibleSection>
  );
}
