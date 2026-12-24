import WinePhoto from "./WinePhoto";
import { renglonDe } from "../utils/renglonVino";
import { wineDisplayName } from "../utils/wineIdentity";
import { INSTAGRAM_RINCONES_USUARIO } from "../data/contacto";

/**
 * El crédito de la foto, en el visor a pantalla completa. Las que no subió quien tiene el vino son de las bodegas o de
 * otras personas: se dice de dónde vienen y a quién escribirle para pedir que se retiren.
 */
const creditoDeFoto = (wine) =>
  wine?.imageSource === "pool" || wine?.imageSource === "community"
    ? `Foto de la bodega o de la comunidad. Para pedir que se retire: Instagram ${INSTAGRAM_RINCONES_USUARIO}`
    : "";

/** La foto de una ficha, de borde a borde. Con `onAmpliar` se toca para verla entera. Sin foto, la botella dibujada. */
export default function WineDetailHero({ wine, onAmpliar }) {
  const nombre = wineDisplayName(wine);
  const foto = (
    <WinePhoto
      src={wine.image}
      type={wine.type}
      alt={nombre}
      artSize={168}
      // Llena el ancho; la botella recortada del catálogo, muy angosta, se muestra entera: si no, sólo se ve el cuello.
      fit="auto"
      marca={wine.winery || wine.name}
      priority
    />
  );

  if (!wine.image) return <div className="ficha-foto ficha-foto--sin">{foto}</div>;
  if (!onAmpliar) return <div className="ficha-foto">{foto}</div>;
  return (
    <button
      type="button"
      className="ficha-foto"
      onClick={() => onAmpliar({ src: wine.image, alt: nombre, caption: creditoDeFoto(wine) })}
      aria-label="Ampliar la foto del vino"
    >
      {foto}
    </button>
  );
}

/**
 * Nombre, "bodega · uva · año" y región. Va como h2: la barra ya pone el h1 de la pantalla.
 */
export function WineTitulo({ wine }) {
  const renglon = renglonDe(wine);
  return (
    <header className="ficha-titulo">
      <h2>{wineDisplayName(wine)}</h2>
      {renglon && <p>{renglon}</p>}
      {wine.region && <p>{wine.region}</p>}
    </header>
  );
}
