import { useCallback, useState } from "react";
import "./ImgSuave.css";

/**
 * Una imagen que se funde cuando termina de bajar, en vez de aparecer de golpe sobre su marco.
 *
 * Para las fotos que no son la botella (logos de comercios, fondos de tarjetas de contenido): el marco que la
 * contiene ya tiene tamaño fijo y color de fondo, así que no hay salto de layout; sólo faltaba que la foto
 * entrara con suavidad. Una imagen que ya estaba en caché aparece sin fundido (`is-cached`).
 * Con `prefers-reduced-motion` no hay transición.
 *
 * `onLoad` y `onError` de quien la usa se llaman ADEMÁS de los internos, nunca en su lugar.
 */
function ImgSuaveInner({ className = "", alt = "", priority = false, onLoad, onError, ...resto }) {
  const [cargada, setCargada] = useState(false);
  const [cache, setCache] = useState(false);
  const alMontar = useCallback((img) => {
    if (img && img.complete && img.naturalWidth > 0) {
      setCache(true);
      setCargada(true);
    }
  }, []);
  return (
    <img
      ref={alMontar}
      alt={alt}
      loading={priority ? "eager" : "lazy"}
      decoding="async"
      {...(priority ? { fetchPriority: "high" } : {})}
      {...resto}
      className={`img-suave ${cargada ? "is-loaded" : ""} ${cache ? "is-cached" : ""} ${className}`.replace(/\s+/g, " ").trim()}
      onLoad={(e) => {
        setCargada(true);
        onLoad?.(e);
      }}
      onError={(e) => {
        setCargada(false);
        onError?.(e);
      }}
    />
  );
}

/* Un estado por imagen: si cambia el `src` con el componente montado, la nueva arranca desde cero (invisible
   hasta que cargue) y no hereda el `is-loaded` ni el `is-cached` de la anterior. */
export default function ImgSuave(props) {
  return <ImgSuaveInner key={props.src || ""} {...props} />;
}
