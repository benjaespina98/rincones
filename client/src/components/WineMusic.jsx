import CollapsibleSection from "./CollapsibleSection";
import { musicaDelVino, playlistUrl, youtubeUrl } from "../data/playlists";
import "../styles/shared/WineMusic.css";

/** Una frase y una playlist para tomar este vino. Links a Spotify y a YouTube: no se reproduce nada acá adentro. */
export default function WineMusic({ wine, info, plan = null }) {
  const { playlist, frase } = musicaDelVino(wine?.type, info?.structure, plan);

  return (
    <CollapsibleSection title="Música para acompañar">
      <p className="wine-music__frase" aria-live="polite">{frase}</p>
      <div className="wine-music__acciones">
        <a className="wine-music__lista" href={playlistUrl(playlist)} target="_blank" rel="noopener noreferrer" aria-label={`${playlist.name}, en Spotify (se abre en otra ventana)`}>
          <span className="wine-music__texto">
            <strong>{playlist.name}</strong>
            <em>{playlist.mood}</em>
          </span>
          <span className="wine-music__ir">Spotify</span>
        </a>
        <a className="wine-music__yt" href={youtubeUrl(playlist)} target="_blank" rel="noopener noreferrer" aria-label={`Buscar ${playlist.name} en YouTube (se abre en otra ventana)`}>
          YouTube
        </a>
      </div>
    </CollapsibleSection>
  );
}
