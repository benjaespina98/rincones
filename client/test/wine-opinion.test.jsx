import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, waitFor, fireEvent } from "@testing-library/react";

/**
 * Puntuar un vino.
 *
 * ── EL REPORTE ──────────────────────────────────────────────────────────────
 * "Si sólo pongo las estrellas no me deja publicar, sí o sí tengo que entrar a
 * comentar y ahí publicar."
 *
 * Y publicaba: tocar una estrella siempre llamó a `publishWineReview`, y el
 * servidor acepta reseñas sin texto. Lo que faltaba era DECIRLO. Puntuar
 * guardaba en silencio mientras que el camino largo —escribir la reseña y tocar
 * "Publicar"— terminaba en un toast. Dos acciones que hacen lo mismo, una muda y
 * otra que avisa: cualquiera concluye que hay que pasar por la que avisa.
 *
 * Estas pruebas fijan que puntuar sea suficiente Y que se note.
 */

const publishWineReview = vi.fn();
const deleteWineReview = vi.fn();
const getWineReviews = vi.fn();
const showSuccess = vi.fn();
const showError = vi.fn();

vi.mock("../src/services/reviewApi", () => ({
  getWineReviews: (...a) => getWineReviews(...a),
  publishWineReview: (...a) => publishWineReview(...a),
  deleteWineReview: (...a) => deleteWineReview(...a),
}));

vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ showSuccess, showError, addToast: vi.fn(), removeToast: vi.fn() }),
}));

const { OpinionEstrellas, OpinionResena } = await import("../src/components/WineOpinion");
const { HojaDeEstrellas } = await import("../src/components/PuntuarSheet");
const { useOpinion } = await import("../src/hooks/useOpinion");

/** Como en la ficha: una sola opinión repartida entre las estrellas de arriba y la fila de la reseña. */
function WineOpinion(props) {
  const opinion = useOpinion(props);
  return (
    <>
      <OpinionEstrellas opinion={opinion} />
      <OpinionResena opinion={opinion} />
    </>
  );
}
const puestas = () => screen.getAllByRole("button", { name: /estrellas?$/, pressed: true }).length;

const vino = { name: "Saint Felicien", winery: "Catena Zapata", varietal: "Cabernet Franc" };

beforeEach(() => {
  vi.clearAllMocks();
  getWineReviews.mockResolvedValue({ mine: null });
});

afterEach(cleanup);

describe("puntuar sin escribir nada", () => {
  it("tocar una estrella publica, sin pasar por el formulario de reseña", async () => {
    publishWineReview.mockResolvedValue({ rating: 4, text: "" });
    render(<WineOpinion {...vino} />);

    fireEvent.click(screen.getByRole("button", { name: "4 estrellas" }));

    await waitFor(() => expect(publishWineReview).toHaveBeenCalledTimes(1));
    // La puntuación sola es una opinión completa. Sin `text`: con la reseña sin cargar iría "" y la borraría.
    expect(publishWineReview.mock.calls[0][0]).toMatchObject({ rating: 4 });
    expect(publishWineReview.mock.calls[0][0]).not.toHaveProperty("text");
  });

  it("lo confirma: era lo único que faltaba para que no pareciera roto", async () => {
    publishWineReview.mockResolvedValue({ rating: 5, text: "" });
    render(<WineOpinion {...vino} />);

    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));

    await waitFor(() => expect(showSuccess).toHaveBeenCalled());
    // El acuse nombra la escala, así confirma que se publicó y QUÉ se publicó.
    expect(showSuccess.mock.calls[0][0]).toMatch(/publicaste/i);
    expect(showSuccess.mock.calls[0][0]).toMatch(/de los que se recuerdan/i);
  });

  it("y deja la confirmación en pantalla, no sólo en un toast que se va", async () => {
    publishWineReview.mockResolvedValue({ rating: 3, text: "" });
    render(<WineOpinion {...vino} />);

    fireEvent.click(screen.getByRole("button", { name: "3 estrellas" }));

    // La duda "¿quedó publicado?" aparece un rato después, cuando el toast ya no
    // está: la respuesta tiene que seguir visible.
    await waitFor(() => expect(puestas()).toBe(3));
    expect(screen.getByText("Pública")).toBeTruthy();
  });

  it("antes de puntuar dice que la puntuación es pública, y no ofrece escribir", async () => {
    render(<WineOpinion {...vino} />);
    expect(screen.getByText("Si puntuás, se publica con tu nombre.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /reseña/i })).toBeNull();
  });

  it("un puntaje privado, cargado al agregar el vino, no esconde el aviso ni se presenta como público", async () => {
    render(<WineOpinion {...vino} inicial={4} />);
    await waitFor(() => expect(getWineReviews).toHaveBeenCalled());
    expect(puestas()).toBe(4);
    expect(screen.getByText("Si puntuás, se publica con tu nombre.")).toBeTruthy();
    expect(screen.queryByText("Pública")).toBeNull();
  });

  it("con la reseña ya publicada, el aviso no hace falta", async () => {
    getWineReviews.mockResolvedValue({ mine: { rating: 4, text: "" } });
    render(<WineOpinion {...vino} />);
    await waitFor(() => expect(screen.getByText("Pública")).toBeTruthy());
    expect(screen.queryByText(/se publica con tu nombre/i)).toBeNull();
  });

  it("la hoja «Puntuar» también lo dice antes del toque", () => {
    render(<HojaDeEstrellas wine={vino} opinion={{ rating: 0, saving: false, rate: vi.fn() }} onClose={vi.fn()} />);
    expect(screen.getByText("Se publica con tu nombre.")).toBeTruthy();
  });

  it("escribir la reseña se ofrece recién con la puntuación ya publicada", async () => {
    publishWineReview.mockResolvedValue({ rating: 4, text: "" });
    render(<WineOpinion {...vino} />);

    fireEvent.click(screen.getByRole("button", { name: "4 estrellas" }));

    await waitFor(() => expect(puestas()).toBe(4));
    expect(screen.getByRole("button", { name: /Escribir una reseña/i })).toBeTruthy();
  });

  it("la carga inicial no pisa la estrella que ya tocaste", async () => {
    // El peor caso del problema reportado, y era real: si la respuesta de la
    // carga inicial llega DESPUÉS del toque, escribía el rating viejo (0) encima
    // del nuevo. La reseña quedaba publicada en el servidor y la pantalla
    // mostraba cero estrellas — puntuabas, se guardaba, y la app te decía que no.
    let resolverCarga;
    getWineReviews.mockReturnValue(new Promise((r) => { resolverCarga = r; }));
    publishWineReview.mockResolvedValue({ rating: 4, text: "" });

    render(<WineOpinion {...vino} />);

    // La persona puntúa antes de que llegue la carga.
    fireEvent.click(screen.getByRole("button", { name: "4 estrellas" }));
    await waitFor(() => expect(publishWineReview).toHaveBeenCalled());

    // Y recién ahí contesta el servidor, diciendo que no había reseña.
    resolverCarga({ mine: null });

    // La puntuación tiene que seguir en pie.
    await waitFor(() => expect(puestas()).toBe(4));
  });

  it("si el guardado falla, la estrella vuelve a lo que de verdad hay publicado", async () => {
    getWineReviews.mockResolvedValue({ mine: { rating: 2, text: "" } });
    publishWineReview.mockRejectedValue(new Error("sin red"));
    render(<WineOpinion {...vino} />);

    await waitFor(() => expect(puestas()).toBe(2));

    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));

    await waitFor(() => expect(showError).toHaveBeenCalled());
    // No puede quedar mostrando 5 sobre una reseña que sigue siendo de 2.
    await waitFor(() => expect(puestas()).toBe(2));
  });
});

describe("la misma etiqueta, otra cosecha", () => {
  // La reseña se guarda por vino, no por añada (ver el comentario largo en
  // WineOpinion.jsx): re-puntuar el mismo vino un año después, con otra
  // cosecha, reemplaza la opinión vieja. Estas pruebas fijan que eso ya no
  // pase en un solo toque sin querer.
  const conOtraCosecha = { ...vino, vintage: 2024 };

  beforeEach(() => {
    getWineReviews.mockResolvedValue({ mine: { rating: 4, vintage: 2023, text: "" } });
  });

  it("avisa antes de tocar ninguna estrella", async () => {
    render(<WineOpinion {...conOtraCosecha} />);
    await waitFor(() => expect(screen.getByText(/cosecha 2023/i)).toBeTruthy());
    expect(puestas()).toBe(4);
  });

  it("tocar una estrella nueva no publica sola: primero pregunta", async () => {
    render(<WineOpinion {...conOtraCosecha} />);
    await waitFor(() => expect(screen.getByText(/cosecha 2023/i)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));

    expect(publishWineReview).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText(/reemplazás por 5★ de la cosecha 2024/i)).toBeTruthy();
  });

  it("cancelar el modal no publica nada y deja la estrella vieja como estaba", async () => {
    render(<WineOpinion {...conOtraCosecha} />);
    await waitFor(() => expect(screen.getByText(/cosecha 2023/i)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));
    fireEvent.click(screen.getByRole("button", { name: /cancelar/i }));

    expect(publishWineReview).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("confirmar el modal recién ahí publica, con la cosecha nueva", async () => {
    publishWineReview.mockResolvedValue({ rating: 5, vintage: 2024, text: "" });
    render(<WineOpinion {...conOtraCosecha} />);
    await waitFor(() => expect(screen.getByText(/cosecha 2023/i)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));
    fireEvent.click(screen.getByRole("button", { name: /^reemplazar$/i }));

    await waitFor(() => expect(publishWineReview).toHaveBeenCalledTimes(1));
    expect(publishWineReview.mock.calls[0][0]).toMatchObject({ rating: 5, vintage: 2024 });
  });

  it("quitar la puntuación no pasa por el modal: sigue siendo un toque", async () => {
    deleteWineReview.mockResolvedValue(true);
    render(<WineOpinion {...conOtraCosecha} />);
    await waitFor(() => expect(screen.getByText(/cosecha 2023/i)).toBeTruthy());

    fireEvent.click(screen.getByRole("button", { name: /Escribir una reseña/ }));
    fireEvent.click(screen.getByRole("button", { name: "Quitar mi puntuación" }));

    await waitFor(() => expect(deleteWineReview).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("sin cosecha cargada de ningún lado, no hay nada que avisar", async () => {
    getWineReviews.mockResolvedValue({ mine: { rating: 4, text: "" } });
    render(<WineOpinion {...vino} />);
    await waitFor(() => expect(puestas()).toBe(4));

    expect(screen.queryByText(/cosecha/i)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});

describe("editar después de puntuar antes de que cargue", () => {
  it("el editor trae el texto publicado, no uno vacío que lo borraría", async () => {
    let responder;
    getWineReviews.mockReturnValue(new Promise((r) => { responder = r; }));
    publishWineReview.mockResolvedValue({ rating: 5, text: "Mi reseña" });
    render(<WineOpinion {...vino} />);
    fireEvent.click(screen.getByRole("button", { name: "5 estrellas" }));
    responder({ mine: { rating: 3, text: "Mi reseña" } });
    fireEvent.click(await screen.findByRole("button", { name: /^Tu reseña/ }));
    expect(screen.getByRole("textbox")).toHaveValue("Mi reseña");
  });
});
