import { useNavigate } from "react-router-dom";
import WinePhoto from "./WinePhoto";
import { ALTO_FOTO, fotoUrl } from "../utils/fotoUrl";
import { renglonDe } from "../utils/renglonVino";
import LoadingSkeleton from "./LoadingSkeleton";
import EmptyState from "./EmptyState";
import ErrorState from "./ErrorState";
import { useToast } from "../context/ToastContext";
import { deseosQueCoinciden } from "../utils/bodegaFiltros";
import "./WishlistPanel.css";

/**
 * La mitad de «Favoritos» que sale de la wishlist: los que te gustan y todavía no tenés. La misma fila que tu bodega,
 * sin cantidad: un deseo no tiene stock. «Lo tengo» lleva a cargar la botella con los datos que ya están.
 */
export default function WishlistPanel({
  wishes,
  loading,
  error,
  reload,
  addWish,
  removeWish,
  /** Términos ya normalizados del buscador de Mi Bodega. */
  terms = [],
  /** Se llama cuando el vacío ofrece irse a otra vista de la bodega. */
  onVerBodega,
  /** Qué texto buscar, para poder ofrecer limpiarlo desde el vacío. */
  onLimpiarBusqueda,
}) {
  const navigate = useNavigate();
  const { addToast, removeToast, showSuccess, showError } = useToast();

  const buscando = terms.length > 0;
  const visible = deseosQueCoinciden(wishes, terms);

  const openDetail = (wish) =>
    navigate("/descubrir/vino", {
      state: {
        wine: {
          name: wish.name,
          winery: wish.winery,
          region: wish.region,
          varietal: wish.varietal,
          type: wish.type,
          image: wish.image,
          vintage: wish.vintage,
        },
      },
    });

  /** Quitar de la lista, con «Deshacer». */
  const handleRemove = async (wish) => {
    try {
      await removeWish(wish._id);
    } catch {
      showError("No se pudo quitar el vino");
      return;
    }

    const toastId = addToast(`"${wish.name}" quitado de Favoritos`, "success", 8000, {
      label: "Deshacer",
      onClick: async () => {
        removeToast(toastId);
        try {
          await addWish({
            name: wish.name,
            winery: wish.winery || "",
            region: wish.region || "",
            varietal: wish.varietal || "",
            vintage: wish.vintage || undefined,
            type: wish.type || "unknown",
            image: wish.image || "",
            source: wish.source || "",
            // Lo que ya tenía el deseo: sin esto «Deshacer» devolvía un deseo sin corazón (y desaparecía de
            // Favoritos), sin notas y sin prioridad.
            favorite: wish.favorite === true,
            notes: wish.notes || "",
            priority: wish.priority,
          });
          showSuccess(`"${wish.name}" vuelve a Favoritos`);
        } catch {
          showError("No se pudo deshacer");
        }
      },
    });
  };

  if (loading) return <LoadingSkeleton type="list" count={4} />;

  if (error) {
    return (
      <ErrorState
        title="No se pudieron cargar tus favoritos"
        hint="Tus vinos siguen ahí. Revisá tu conexión y probá de nuevo."
        onRetry={reload}
      />
    );
  }

  if (visible.length === 0) {
    // El vacío dice por qué está vacío: no es lo mismo no haber guardado nada
    // que haber buscado algo que no está en la lista.
    return buscando ? (
      <EmptyState
        illustration="busqueda"
        title="Ningún favorito coincide"
        actionLabel="Limpiar búsqueda"
        onAction={onLimpiarBusqueda}
      />
    ) : (
      <EmptyState
        illustration="favoritos"
        title="Todavía no tenés favoritos"
        hint="Marcá con el corazón los que quieras probar y quedan acá."
        actionLabel="Descubrir vinos"
        onAction={() => navigate("/")}
        // La otra puerta: quien ya tiene la botella en la mano no viene a
        // anotarla, viene a cargarla.
        secondaryLabel="Ver lo que ya tengo"
        onSecondary={onVerBodega}
      />
    );
  }

  return (
    <ul className="wines-list wines-list--list wishlist">
      {visible.map((wish) => (
        <li key={wish._id} className="wine-row wishlist-card">
          <button type="button" className="wine-row__main" onClick={() => openDetail(wish)}>
            <span className="wine-row__thumb">
              <WinePhoto
                src={fotoUrl(wish.image, ALTO_FOTO.fila)}
                type={wish.type}
                alt=""
                artSize={52}
                fit="cover"
                marca={wish.winery || wish.name}
              />
            </span>
            <span className="wine-row__info">
              <span className="wine-row__name">{wish.name}</span>
              {renglonDe(wish) && <span className="wine-row__sub">{renglonDe(wish)}</span>}
            </span>
          </button>
          <div className="wishlist-card__acciones">
            {/* `desdeGuardado` es el id: el alta lo saca de esta lista cuando termina. */}
            <button
              type="button"
              className="wishlist-have"
              onClick={() => navigate("/agregar", { state: { desdeGuardado: wish._id, wish } })}
              aria-label={`Lo tengo: ${wish.name}`}
            >
              Lo tengo
            </button>
            <button type="button" className="wishlist-remove" onClick={() => handleRemove(wish)} aria-label={`Quitar ${wish.name}`}>
              Quitar
            </button>
          </div>
        </li>
      ))}
    </ul>
  );
}
