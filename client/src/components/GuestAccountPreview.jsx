import Icon from "./Icon";
import WineArtwork from "./WineArtwork";

const RENGLONES = [
  ["red", "Catena", "2"],
  ["white", "Colomé", "1"],
  ["rosé", "Zuccardi", "3"],
];

/** Qué se gana con una cuenta, mostrado con tres maquetas chicas de la app. Son dibujos: nada se toca. */
export default function GuestAccountPreview() {
  return (
    <section className="guest__seccion" aria-labelledby="guest-cuenta">
      <h2 id="guest-cuenta">Con tu cuenta</h2>
      <ul className="guest__carrusel">
        <li className="guest__maqueta">
          <div className="guest__pantalla" aria-hidden="true">
            {RENGLONES.map(([tipo, bodega, cantidad]) => (
              <span key={bodega} className="guest__renglon">
                <span className="guest__renglon-foto">
                  <WineArtwork type={tipo} marca={bodega} size={34} />
                </span>
                <span>{bodega}</span>
                <b>{cantidad}</b>
              </span>
            ))}
          </div>
          <h3>Tu bodega al día</h3>
        </li>
        <li className="guest__maqueta">
          <div className="guest__pantalla guest__pantalla--camara" aria-hidden="true">
            <span className="guest__visor">
              <WineArtwork type="red" marca="Rutini" size={84} />
            </span>
            <span className="guest__disparador">
              <Icon name="camera" size={18} />
            </span>
          </div>
          <h3>Cargá un vino con una foto</h3>
        </li>
        <li className="guest__maqueta">
          <div className="guest__pantalla" aria-hidden="true">
            <span className="guest__globo guest__globo--propio">¿Qué abro con un asado?</span>
            <span className="guest__globo">El Malbec que tenés guardado.</span>
          </div>
          <h3>Un Sommelier que conoce tus botellas</h3>
        </li>
      </ul>
    </section>
  );
}
