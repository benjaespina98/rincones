import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

const { api, avisos, resenas } = vi.hoisted(() => ({
  api: { get: vi.fn(), patch: vi.fn(), post: vi.fn() },
  avisos: { addToast: vi.fn(() => 1), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
  resenas: { getWineReviews: vi.fn(), publishWineReview: vi.fn(), deleteWineReview: vi.fn() },
}));
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/services/reviewApi", () => resenas);
vi.mock("../src/context/ToastContext", () => ({ useToast: () => avisos }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: PuntuarSheet } = await import("../src/components/PuntuarSheet");
const { useStock } = await import("../src/hooks/useStock");
const { alAnunciarVino } = await import("../src/utils/bodegaCache");

beforeEach(() => {
  vi.clearAllMocks();
  resenas.publishWineReview.mockImplementation(async (r) => r);
});
afterEach(cleanup);

const tocar = (n) => fireEvent.click(screen.getByRole("button", { name: `${n} estrellas` }));

describe("la hoja «Puntuar»", () => {
  const abrir = async (wine, mine) => {
    resenas.getWineReviews.mockResolvedValue({ mine });
    const props = { onRated: vi.fn(), onClose: vi.fn() };
    render(<PuntuarSheet wine={{ _id: "w2", name: "Nicasia", winery: "Catena", ...wine }} {...props} />);
    await waitFor(() => expect(resenas.getWineReviews).toHaveBeenCalled());
    await act(async () => {});
    return props;
  };

  it("con la reseña de otra cosecha, repetir las estrellas no se cierra callada: pregunta y guarda en este vino", async () => {
    const p = await abrir({ vintage: 2021, rating: 0 }, { rating: 4, vintage: 2019 });
    tocar(4);
    expect(p.onClose).not.toHaveBeenCalled();
    fireEvent.click(await screen.findByRole("button", { name: /^reemplazar$/i }));
    await waitFor(() => expect(p.onRated).toHaveBeenCalledWith(expect.objectContaining({ _id: "w2" }), 4));
    expect(resenas.deleteWineReview).not.toHaveBeenCalled();
  });

  it("un puntaje privado repetido se publica, no se borra", async () => {
    await abrir({ rating: 4 }, null);
    tocar(4);
    await waitFor(() => expect(resenas.publishWineReview).toHaveBeenCalledWith(expect.objectContaining({ rating: 4 })));
    expect(resenas.deleteWineReview).not.toHaveBeenCalled();
  });

  it("si publicar falla queda abierta, avisa y no toca el vino", async () => {
    resenas.publishWineReview.mockRejectedValue(new Error("sin red"));
    const p = await abrir({ rating: 0 }, null);
    tocar(5);
    await waitFor(() => expect(avisos.showError).toHaveBeenCalled());
    expect(p.onRated).not.toHaveBeenCalled();
    expect(p.onClose).not.toHaveBeenCalled();
    expect(screen.queryAllByRole("button", { pressed: true })).toHaveLength(0);
  });

  it("si ya está publicado igual para este vino, sólo se cierra", async () => {
    const p = await abrir({ rating: 4 }, { rating: 4 });
    tocar(4);
    expect(p.onClose).toHaveBeenCalled();
    expect(resenas.publishWineReview).not.toHaveBeenCalled();
  });
});

describe("el aviso de «Tomé una» cuando ya se cambió de pantalla", () => {
  const vino = { _id: "w1", name: "Nicasia", quantity: 2, consumptionCount: 0 };
  const alPuntuar = vi.fn();
  const Origen = () => {
    const { tomar } = useStock({ alPuntuar });
    return <button onClick={() => tomar(vino)}>tomar</button>;
  };
  const Donde = () => {
    const l = useLocation();
    return <p>{`${l.pathname} ${l.state?.puntuar === true}`}</p>;
  };
  const montar = (conOrigen) => (
    <MemoryRouter>
      {conOrigen && <Origen />}
      <Routes>
        <Route path="*" element={<Donde />} />
      </Routes>
    </MemoryRouter>
  );

  it("«Puntuar» abre la ficha con las estrellas; en la misma pantalla no navega", async () => {
    api.patch.mockResolvedValue({ data: { data: { ...vino, quantity: 1 } } });
    const { rerender } = render(montar(true));
    fireEvent.click(screen.getByText("tomar"));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    const { secondary } = avisos.addToast.mock.calls[0][3];
    act(() => secondary.onClick());
    expect(alPuntuar).toHaveBeenCalledTimes(1);
    expect(screen.getByText("/ false")).toBeTruthy();

    rerender(montar(false));
    act(() => secondary.onClick());
    expect(alPuntuar).toHaveBeenCalledTimes(1);
    expect(screen.getByText("/vino/w1 true")).toBeTruthy();
  });

  it("«Deshacer» le avisa a la ficha abierta aunque la toma haya salido de otra pantalla", async () => {
    api.patch.mockResolvedValueOnce({ data: { data: { ...vino, quantity: 1 } } });
    const { rerender } = render(montar(true));
    fireEvent.click(screen.getByText("tomar"));
    await waitFor(() => expect(avisos.addToast).toHaveBeenCalled());
    rerender(montar(false));
    const ficha = vi.fn();
    const dejar = alAnunciarVino(ficha);
    api.patch.mockResolvedValueOnce({ data: { data: vino } });
    await act(async () => {
      await avisos.addToast.mock.calls[0][3].onClick();
    });
    expect(ficha).toHaveBeenCalledWith(expect.objectContaining({ _id: "w1", quantity: 2 }));
    dejar();
  });
});
