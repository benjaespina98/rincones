import { Link } from "react-router-dom";
import WinePhoto from "./WinePhoto";
import { ALTO_FOTO, fotoUrl } from "../utils/fotoUrl";
import { wineDisplayName } from "../utils/wineIdentity";
import { tapHaptic } from "../utils/haptics";
import "./TarjetaVino.css";

/** Un vino tuyo en un carrusel: la foto 3:4, el nombre y un renglón de datos (`children`). Lleva a su ficha. */
export default function TarjetaVino({ wine, children }) {
  const nombre = wineDisplayName(wine);
  return (
    <Link className="tarjeta-vino" to={`/vino/${wine._id}`} state={{ wine }} onClick={() => tapHaptic()}>
      <span className="tarjeta-vino__foto">
        <WinePhoto src={fotoUrl(wine.image, ALTO_FOTO.rail)} type={wine.type} alt="" artSize={92} marca={wine.winery || wine.name} />
      </span>
      <span className="tarjeta-vino__nombre" title={nombre}>{nombre}</span>
      <span className="tarjeta-vino__datos">{children}</span>
    </Link>
  );
}
