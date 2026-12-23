import { useCallback, useState } from "react";
import BottomSheet from "./BottomSheet";
import { useAuth } from "../hooks/useAuth";
import { createWish } from "../services/wishApi";
import { resolveAuthGate } from "../utils/authGate";
import {
  claveDeVino,
  escribirFavoritos,
  leerFavoritos,
  marcarOfrecidos,
  yaSeOfrecieron,
} from "../utils/guestFavoritos";
import "./GuestFavoritesImport.css";

/**
 * Al entrar con la cuenta completa, ofrece pasar a ella los favoritos juntados como invitado. Se pregunta una sola
 * vez, y del navegador se borran sólo los que la API confirmó (reintentar no duplica: el server no repite deseos).
 */
function Oferta() {
  const [pendientes, setPendientes] = useState(() => (yaSeOfrecieron() ? [] : leerFavoritos()));
  const [estado, setEstado] = useState("preguntar");

  const cerrar = useCallback(() => {
    marcarOfrecidos();
    setPendientes([]);
  }, []);

  const pasar = async () => {
    setEstado("pasando");
    const guardados = new Set();
    for (const v of pendientes) {
      try {
        await createWish({ ...v, type: v.type || "unknown", favorite: true, source: "search" });
        guardados.add(claveDeVino(v));
      } catch {
        // Queda en el navegador para el próximo intento.
      }
    }
    const quedan = leerFavoritos().filter((v) => !guardados.has(claveDeVino(v)));
    escribirFavoritos(quedan);
    if (quedan.length) {
      setPendientes(quedan);
      setEstado("error");
    } else {
      setEstado("listo");
    }
  };

  const n = pendientes.length;

  return (
    <BottomSheet
      isOpen={n > 0}
      onClose={cerrar}
      title={estado === "listo" ? "Ya están en tu cuenta" : "Tus favoritos"}
    >
      <div className="guest-pasar">
        {estado !== "listo" && (
          <>
            <p>
              {n === 1 ? "Marcaste 1 favorito" : `Marcaste ${n} favoritos`} antes de entrar. ¿Los sumamos a tu cuenta?
            </p>
            <ul>
              {pendientes.slice(0, 4).map((v) => (
                <li key={claveDeVino(v)}>{[v.name, v.varietal].filter(Boolean).join(" · ")}</li>
              ))}
            </ul>
          </>
        )}
        {estado === "error" && <p role="alert">No pudimos guardar todos. Probá de nuevo.</p>}
        {estado === "listo" ? (
          <button type="button" className="guest-pasar__si" onClick={cerrar}>
            Listo
          </button>
        ) : (
          <>
            <button type="button" className="guest-pasar__si" onClick={pasar} disabled={estado === "pasando"}>
              {estado === "pasando" ? "Guardando…" : "Sumarlos a mi cuenta"}
            </button>
            <button type="button" className="guest-pasar__no" onClick={cerrar}>
              Ahora no
            </button>
          </>
        )}
      </div>
    </BottomSheet>
  );
}

export default function GuestFavoritesImport() {
  const { user } = useAuth();
  // La `key` hace que otra cuenta en la misma pestaña vuelva a leer el navegador.
  return user && !resolveAuthGate(user) ? <Oferta key={user.id || user._id || ""} /> : null;
}
