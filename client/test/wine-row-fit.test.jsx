import { describe, it, expect } from "vitest";
import { render, fireEvent } from "@testing-library/react";

const { default: WineRow } = await import("../src/components/WineRow");

/**
 * En Mi Bodega la foto siempre llena el marco («cover»), también una botella angosta: la foto limpia, sin bandas.
 */
const VINO = {
  _id: "1",
  name: "Catena Alta",
  winery: "Catena Zapata",
  varietal: "Malbec",
  type: "red",
  quantity: 3,
  tasted: false,
  favorite: false,
  image: "https://res.cloudinary.com/x/image/upload/a.jpg",
};

const props = {
  wine: VINO,
  vista: "instock",
  esGrilla: false,
  modoSeleccion: false,
  elegido: false,
  isPending: false,
  onAbrirFicha: () => {},
  onSeleccionar: () => {},
  onToggleFavorite: () => {},
  onStock: () => {},
  onEliminar: () => {},
};

const cargar = (container, ancho, alto) => {
  const img = container.querySelector("img");
  Object.defineProperty(img, "naturalWidth", { value: ancho, configurable: true });
  Object.defineProperty(img, "naturalHeight", { value: alto, configurable: true });
  fireEvent.load(img);
};

describe("WineRow: ajuste de la foto por vista", () => {
  it.each([
    ["instock", false],
    ["instock", true],
    ["probados", false],
    ["probados", true],
  ])("%s, en fotos: %s → la foto llena el marco aunque sea angosta (1:3)", (vista, esGrilla) => {
    const { container } = render(<WineRow {...props} vista={vista} esGrilla={esGrilla} />);
    cargar(container, 300, 900);
    expect(container.querySelector(".wine-photo")).toHaveClass("wine-photo--cover");
    expect(container.querySelector(".wine-photo")).not.toHaveClass("wine-photo--contain");
  });

  it("sin foto queda la botella dibujada", () => {
    const { container } = render(<WineRow {...props} wine={{ ...VINO, image: "" }} />);
    expect(container.querySelector("img")).toBeNull();
    expect(container.querySelector(".wine-artwork")).not.toBeNull();
  });
});
