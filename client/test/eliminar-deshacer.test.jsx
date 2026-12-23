import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/** Eliminar un vino es lo más caro de equivocar: tiene que poder deshacerse una sola vez y con todo su historial. */
const { api, avisos } = vi.hoisted(() => ({
  api: { get: vi.fn(), post: vi.fn(), put: vi.fn(), patch: vi.fn(), delete: vi.fn() },
  avisos: { addToast: vi.fn(() => 1), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
}));
vi.mock("../src/services/api", () => ({ default: api }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => avisos }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));

const { default: WineDetailPage } = await import("../src/pages/WineDetailPage");
const { conservarFoto } = await import("../src/utils/bodegaCache");

const ID = "0123456789abcdef01234567";
const vino = {
  _id: ID, name: "Nicasia", winery: "Catena", type: "red", quantity: 2, tasted: true, consumptionCount: 1,
  lots: [{ addedAt: "2019-01-01T00:00:00.000Z", quantity: 3, remaining: 2 }],
  description: { generatedAt: "2026-01-01", summary: "Fácil.", known: true },
};
const altas = () => api.post.mock.calls.filter(([url]) => url === "/wines");

beforeEach(() => {
  vi.clearAllMocks();
  api.get.mockImplementation(async (url) => ({ data: { data: url === `/wines/${ID}` ? vino : null } }));
  api.post.mockImplementation(async (url) => ({ data: { data: url === "/wines" ? vino : null } }));
  api.delete.mockResolvedValue({ data: {} });
});
afterEach(cleanup);

const eliminar = async () => {
  render(
    <MemoryRouter initialEntries={[`/vino/${ID}`]}>
      <Routes>
        <Route path="/vino/:id" element={<WineDetailPage />} />
        <Route path="/bodega" element={<p>la bodega</p>} />
      </Routes>
    </MemoryRouter>
  );
  await screen.findByRole("button", { name: "Tomé una" });
  fireEvent.click(screen.getByRole("button", { name: /opciones|más/i }));
  fireEvent.click(await screen.findByRole("button", { name: "Eliminar" }));
  const pregunta = await screen.findByRole("dialog", { name: "¿Eliminar vino?" });
  fireEvent.click(within(pregunta).getByRole("button", { name: "Eliminar" }));
};

describe("eliminar desde la ficha", () => {
  it("Deshacer lo devuelve con sus lotes, y dos toques no lo duplican", async () => {
    await eliminar();
    await screen.findByText("la bodega");
    expect(api.delete).toHaveBeenCalledWith(`/wines/${ID}`);
    const { onClick } = avisos.addToast.mock.calls[0][3];
    await act(async () => {
      await Promise.all([onClick(), onClick()]);
    });
    expect(altas()).toHaveLength(1);
    expect(altas()[0][1]).toMatchObject({ restauraDe: ID, lots: [expect.objectContaining({ remaining: 2 })] });
  });

  it("si falla, avisa y el vino sigue en pantalla", async () => {
    api.delete.mockRejectedValue(new Error("sin red"));
    await eliminar();
    await waitFor(() => expect(avisos.showError).toHaveBeenCalledWith("No se pudo eliminar el vino"));
    expect(screen.getByRole("button", { name: "Tomé una" })).toBeTruthy();
    expect(avisos.addToast).not.toHaveBeenCalled();
  });
});

describe("conservarFoto", () => {
  it("la respuesta sin foto no borra la que se veía; si trae una, gana la nueva", () => {
    const antes = { image: "vieja", imageSource: "pool" };
    expect(conservarFoto({ quantity: 2, image: "" }, antes)).toEqual({ quantity: 2, image: "vieja", imageSource: "pool" });
    expect(conservarFoto({ image: "nueva" }, antes).image).toBe("nueva");
  });
});
