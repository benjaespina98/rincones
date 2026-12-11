import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/**
 * Escanear contra Favoritos: el vino que estaba ahí sale, hereda corazón y notas, y "Deshacer" lo
 * devuelve. Guardar en Favoritos manda la miniatura, no la foto grande. Y una foto que no es una
 * etiqueta no llega a la revisión.
 */
const { wineApi, wishApi, toast, post, foto } = vi.hoisted(() => ({
  wineApi: { createWine: vi.fn(), deleteWine: vi.fn(), updateWine: vi.fn() },
  wishApi: { getWishes: vi.fn(), createWish: vi.fn(), deleteWish: vi.fn() },
  toast: { addToast: vi.fn(), removeToast: vi.fn(), showSuccess: vi.fn(), showError: vi.fn() },
  post: vi.fn(),
  foto: { grande: "data:image/jpeg;base64,GRANDE", chica: "data:image/jpeg;base64,CHICA" },
}));

vi.mock("../src/context/ToastContext", () => ({ useToast: () => toast }));
vi.mock("../src/services/wineApi", () => wineApi);
vi.mock("../src/services/wishApi", () => wishApi);
vi.mock("../src/services/api", () => ({ default: { post } }));
vi.mock("../src/services/analyticsApi", () => ({ trackEvent: vi.fn() }));
vi.mock("../src/utils/image", () => ({
  resizeImage: vi.fn(async () => ({ blob: new Blob(["x"]), dataUrl: foto.grande })),
  fileToDataUrl: vi.fn(),
  miniatura: vi.fn(async (src) => (src ? foto.chica : "")),
}));

const { default: ScanWinePage } = await import("../src/pages/ScanWinePage");

const DESEO = { _id: "d1", name: "Saint Felicien", winery: "Catena Zapata", varietal: "Malbec", favorite: true, notes: "para el cumple" };
const LECTURA = {
  winery: "Catena Zapata",
  line: "Saint Felicien",
  varietal: "Malbec",
  type: "red",
  confidence: { line: 95, winery: 95, varietal: 95, type: 90 },
};

beforeEach(() => {
  vi.clearAllMocks();
  post.mockResolvedValue({ data: { data: LECTURA } });
  wishApi.getWishes.mockResolvedValue([DESEO]);
  wishApi.deleteWish.mockResolvedValue({});
  wishApi.createWish.mockResolvedValue({});
  wineApi.createWine.mockResolvedValue({ wine: { _id: "w1", name: "Saint Felicien" } });
  wineApi.updateWine.mockResolvedValue({});
  wineApi.deleteWine.mockResolvedValue({});
});
afterEach(cleanup);

const sacarFoto = () => {
  render(
    <MemoryRouter initialEntries={["/agregar"]}>
      <ScanWinePage />
    </MemoryRouter>
  );
  fireEvent.change(document.querySelector('input[type="file"]'), {
    target: { files: [new File(["x"], "f.jpg", { type: "image/jpeg" })] },
  });
};

describe("escanear un vino que estaba en Favoritos", () => {
  it("lo saca, hereda corazón y notas, y Deshacer lo devuelve", async () => {
    sacarFoto();
    fireEvent.click(await screen.findByRole("button", { name: /agregar a mi bodega/i }));
    await waitFor(() => expect(toast.addToast).toHaveBeenCalled());
    expect(wishApi.deleteWish).toHaveBeenCalledWith("d1");
    expect(wineApi.updateWine).toHaveBeenCalledWith("w1", { favorite: true, notes: "para el cumple" });

    await toast.addToast.mock.calls[0][3].onClick();
    expect(wineApi.deleteWine).toHaveBeenCalledWith("w1");
    expect(wishApi.createWish.mock.calls[0][0]).toMatchObject({ name: "Saint Felicien", favorite: true, notes: "para el cumple" });
  });
});

describe("Guardar en Favoritos desde el escaneo", () => {
  it("manda la miniatura de la foto", async () => {
    sacarFoto();
    fireEvent.click(await screen.findByRole("button", { name: /guardar en favoritos/i }));
    await waitFor(() => expect(wishApi.createWish).toHaveBeenCalled());
    expect(wishApi.createWish.mock.calls[0][0].image).toBe(foto.chica);
  });
});

describe("una foto que no es una etiqueta", () => {
  it("no llega a la revisión y ofrece otra foto o cargar a mano", async () => {
    post.mockResolvedValue({ data: { data: { isWineLabel: false } } });
    sacarFoto();
    expect(await screen.findByText(/no parece una etiqueta/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /sacar otra foto/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /cargar a mano/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /agregar a mi bodega/i })).toBeNull();
  });
});
