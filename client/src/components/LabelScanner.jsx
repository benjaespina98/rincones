import { useCallback, useEffect, useRef, useState } from "react";
import api from "../services/api";
import Icon from "./Icon";
import Portal from "./Portal";
import { fileToDataUrl, resizeImage } from "../utils/image";
import { tapHaptic } from "../utils/haptics";
import "./LabelScanner.css";

/* ── DOS TAMAÑOS, DOS TRABAJOS ──────────────────────────────────────────────
   La misma foto se usaba para dos cosas con necesidades opuestas, y se hacía una
   sola vez con los valores de la más chica: 1280px y calidad 0.85.

   Para GUARDAR (la foto de la ficha y del banco compartido) 1280 está perfecto:
   se muestra a 150px y de más pesaría de más.

   Para LEER, no. En una foto de botella entera la etiqueta ocupa como mucho la
   mitad del alto, así que a 1280px el texto útil queda en ~500px de ancho: el
   varietal, la cosecha y la bodega —que son la letra chica— entran justo en el
   rango donde el modelo deja de leer y empieza a completar. Estábamos tirando la
   mitad de la evidencia antes de mirarla.

   2000px y 0.92 sobre una foto de celular son ~700 KB: bien por debajo del tope
   de 8 MB de multer, y el escaneo es una sola petición cada vez. */
const SCAN_MAX_DIM = 2000;
const SCAN_QUALITY = 0.92;
const STORE_MAX_DIM = 1280;
const STORE_QUALITY = 0.85;

// El server rechaza por encima de 8 MB (multer); avisamos antes de subir.
const MAX_UPLOAD_BYTES = 7 * 1024 * 1024;

/**
 * La captura, a pantalla completa. Si el navegador lo permite (`getUserMedia`) la cámara vive adentro de la app; con
 * el permiso denegado, un navegador viejo o sin TLS se elige una foto de la galería (que en el teléfono también ofrece
 * sacarla). "A mano" está siempre a un toque.
 */
const puedeUsarCamaraEnVivo = () =>
  typeof navigator !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

const LabelScanner = ({ onCapture, onCancel, onManual }) => {
  const galleryInputRef = useRef(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);

  const [preview, setPreview] = useState(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analyzeError, setAnalyzeError] = useState("");

  // "viva": la cámara está prendida y mostrando el video. "eligiendo": todavía
  // no se decidió (se está pidiendo el permiso). "archivo": se cayó al viejo
  // selector, por elección o porque el permiso no se pudo conseguir.
  const [modo, setModo] = useState(puedeUsarCamaraEnVivo() ? "eligiendo" : "archivo");

  // Hasta que el video tiene un cuadro no hay nada que sacar: el obturador espera.
  const [conImagen, setConImagen] = useState(false);

  const detenerCamara = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  // Se apaga la cámara al desmontar o al pasar a cualquier otro modo: una
  // cámara prendida de fondo es batería que se gasta y una luz que queda
  // encendida sin que la persona sepa por qué.
  useEffect(() => detenerCamara, [detenerCamara]);

  useEffect(() => {
    if (modo !== "eligiendo") return undefined;
    let cancelado = false;

    navigator.mediaDevices
      .getUserMedia({
        video: {
          // La trasera: es la que apunta a la botella. `exact` en vez de un
          // simple hint porque en un teléfono con dos cámaras traseras
          // (macro/normal) queremos la que el sistema entrega por defecto, no
          // dejarlo a discreción del navegador entre selfie y trasera.
          facingMode: { ideal: "environment" },
          width: { ideal: 1920 },
          height: { ideal: 1920 },
        },
        audio: false,
      })
      .then((stream) => {
        if (cancelado) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setModo("viva");
      })
      .catch(() => {
        // Permiso denegado, sin cámara, o cualquier otro motivo: se cae al
        // selector de archivos sin mostrar un error — es un camino tan válido
        // como el otro, no una falla.
        if (!cancelado) setModo("archivo");
      });

    return () => {
      cancelado = true;
    };
  }, [modo]);

  // El stream ya existe (llegó por el efecto de arriba); lo único que falta es
  // conectarlo al <video> apenas éste se monta, porque en "eligiendo" el
  // elemento todavía no está en el DOM.
  useEffect(() => {
    if (modo === "viva" && videoRef.current && streamRef.current) {
      videoRef.current.srcObject = streamRef.current;
    }
  }, [modo]);

  /**
   * Procesa un blob de imagen (venga de la cámara viva o del selector de
   * archivos): lo redimensiona en las dos versiones, lo sube y arma la
   * lectura. Es el mismo pipeline que antes vivía sólo en `handleFile`.
   */
  const procesarImagen = async (file) => {
    setAnalyzeError("");
    detenerCamara();

    let uploadBlob = file;
    let dataUrl;
    try {
      // Las dos reducciones son independientes —cada una parte de `file`, no
      // una de la otra— y antes se esperaban una atrás de la otra. En un
      // celular mid-range, redimensionar una foto de 12MP a 2000px no es
      // gratis, y hacerlo dos veces en fila sumaba ese trabajo dos veces al
      // camino crítico del escaneo antes de que la foto siquiera saliera a la
      // red. `Promise.all` los corre a la vez.
      const [paraLeer, paraGuardar] = await Promise.all([
        resizeImage(file, SCAN_MAX_DIM, SCAN_QUALITY),
        resizeImage(file, STORE_MAX_DIM, STORE_QUALITY),
      ]);
      uploadBlob = paraLeer.blob;
      dataUrl = paraGuardar.dataUrl;
    } catch {
      try {
        const bitmap = await createImageBitmap(file);
        const dibujar = (maxDim) => {
          const canvas = document.createElement("canvas");
          const scale = Math.min(1, maxDim / Math.max(bitmap.width, bitmap.height));
          canvas.width = Math.round(bitmap.width * scale);
          canvas.height = Math.round(bitmap.height * scale);
          canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          return canvas;
        };
        const grande = dibujar(SCAN_MAX_DIM);
        uploadBlob = await new Promise((r) => grande.toBlob(r, "image/jpeg", SCAN_QUALITY));
        dataUrl = dibujar(STORE_MAX_DIM).toDataURL("image/jpeg", STORE_QUALITY);
      } catch {
        if (file.size > MAX_UPLOAD_BYTES) {
          setAnalyzeError("Esa foto es muy pesada y no la pudimos procesar. Probá sacarla de nuevo con la cámara.");
          return;
        }
        dataUrl = await fileToDataUrl(file);
      }
    }

    setPreview(dataUrl);
    setAnalyzing(true);

    try {
      const form = new FormData();
      form.append("file", uploadBlob, "etiqueta.jpg");
      const { data: body } = await api.post("/labels/analyze", form, { timeout: 30000 });
      const analysis = body.data || {};

      // No es una etiqueta: no hay vino que revisar. Misma salida que un error: otra foto o a mano.
      if (analysis.isWineLabel === false) {
        setAnalyzeError("Esta foto no parece una etiqueta de vino.");
        return;
      }

      onCapture({
        preview: dataUrl,
        winery: analysis.winery || "",
        line: analysis.line || "",
        properName: analysis.properName || "",
        varietal: analysis.varietal || "",
        vintage: analysis.vintage || analysis.estimatedVintage || "",
        region: analysis.region || "",
        type: analysis.type || "unknown",
        confidence: analysis.confidence || {},
        composition: analysis.composition || "",
        aging: analysis.aging || "",
        alcohol: analysis.alcohol || 0,
        issues: Array.isArray(analysis.issues) ? analysis.issues : [],
        verification: analysis.verification || null,
        source: analysis.source || "",
        rawText: analysis.rawText || "",
      });
    } catch (err) {
      // NO llamamos a onCapture: si lo hacíamos, el padre desmontaba el escáner
      // y este mensaje nunca llegaba a verse. Ahora el usuario decide.
      // Si el servidor rechazó la FOTO (no es una imagen, muy chica, muy grande), su mensaje dice
      // qué hacer; lo demás cae al genérico.
      const delServidor = err?.response?.data;
      const porLaFoto = String(delServidor?.code || "").startsWith("imagen_") && typeof delServidor?.message === "string";
      setAnalyzeError(
        porLaFoto ? delServidor.message : "No se pudo leer la etiqueta. Probá con otra foto o cargá los datos a mano."
      );
    } finally {
      setAnalyzing(false);
    }
  };

  const handleInputChange = (event) => {
    const file = event.target.files && event.target.files[0];
    event.target.value = "";
    if (file) procesarImagen(file);
  };

  /** El disparador: saca el frame actual del video y lo manda al mismo pipeline. */
  const disparar = () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth) return;
    tapHaptic();

    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    canvas.getContext("2d").drawImage(video, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (blob) procesarImagen(blob);
      },
      "image/jpeg",
      0.95
    );
  };

  const reintentar = () => {
    setPreview(null);
    setAnalyzeError("");
    setConImagen(false);
    setModo(puedeUsarCamaraEnVivo() ? "eligiendo" : "archivo");
  };

  // Escape cierra, como en cualquier pantalla que tapa todo.
  useEffect(() => {
    const alTeclear = (e) => e.key === "Escape" && onCancel?.();
    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [onCancel]);

  const abrirGaleria = () => galleryInputRef.current?.click();
  const cargarAMano = () => {
    detenerCamara();
    onManual?.();
  };

  const aMano = onManual && (
    <button type="button" className="label-scanner__texto" onClick={cargarAMano} aria-label="Cargar a mano">
      A mano
    </button>
  );

  return (
    <Portal>
      <section className="label-scanner" aria-label="Agregar vino">
        <input ref={galleryInputRef} type="file" accept="image/*" onChange={handleInputChange} className="label-scanner__input" />

        <div className="label-scanner__visor">
          {preview ? (
            <img src={preview} alt="Etiqueta seleccionada" />
          ) : (
            modo === "viva" && <video ref={videoRef} autoPlay playsInline muted onLoadedData={() => setConImagen(true)} />
          )}
          {!preview && modo === "eligiendo" && (
            <p className="label-scanner__aviso" role="status">Abriendo la cámara…</p>
          )}
          {!preview && modo === "archivo" && !analyzeError && (
            <p className="label-scanner__aviso" role="status">No pudimos abrir la cámara.</p>
          )}
        </div>

        {onCancel && (
          <button
            type="button"
            className="label-scanner__cerrar"
            onClick={() => {
              detenerCamara();
              onCancel();
            }}
            aria-label="Cerrar"
          >
            <Icon name="x" size={20} />
          </button>
        )}

        {analyzeError ? (
          <div className="label-scanner__pie label-scanner__pie--columna" role="alert">
            <p className="label-scanner__error">{analyzeError}</p>
            <button type="button" className="label-scanner__primario" onClick={reintentar}>
              Sacar otra foto
            </button>
            {aMano}
          </div>
        ) : analyzing ? (
          <div className="label-scanner__pie label-scanner__pie--columna" role="status">
            <span className="label-scanner__spinner" aria-hidden="true" />
            <p className="label-scanner__leyendo">Leyendo la etiqueta…</p>
          </div>
        ) : modo === "archivo" ? (
          <div className="label-scanner__pie label-scanner__pie--columna">
            <button type="button" className="label-scanner__primario" onClick={abrirGaleria}>
              Elegir de la galería
            </button>
            {aMano}
          </div>
        ) : (
          <div className="label-scanner__pie">
            <button type="button" className="label-scanner__texto" onClick={abrirGaleria} aria-label="Elegir de la galería">
              Galería
            </button>
            <button
              type="button"
              className="label-scanner__shutter"
              onClick={disparar}
              disabled={modo !== "viva" || !conImagen}
              aria-label="Sacar foto"
            />
            {aMano}
          </div>
        )}
      </section>
    </Portal>
  );
};

export default LabelScanner;
