import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import ScanReview from "../src/components/ScanReview";

/**
 * A dónde va un vino escaneado.
 *
 * Lo que casi todo el mundo hace al escanear una etiqueta es guardar esa botella en su
 * bodega, así que eso es lo que tiene que pasar de un toque y por defecto. Antes el control
 * de botellas arrancaba en cero y el botón principal decía "Anotarlo como ya tomado": lo
 * contrario de lo que se viene a hacer.
 *
 * Las otras tres salidas siguen estando, pero son chicas y no son el camino por defecto:
 *   · "Ya lo tomé"              → "lo probé y no es mío" (un restaurante, lo de alguien);
 *   · "Sólo consultar"          → ver la información sin guardar nada;
 *   · "Marcar como favorito"         → a la lista de deseos.
 */
const LECTURA = {
  source: "gemini",
  values: {
    winery: "Catena Zapata",
    line: "Saint Felicien",
    properName: "",
    varietal: "Malbec",
    vintage: "2019",
    region: "Luján de Cuyo, Mendoza",
    type: "red",
  },
  confidence: { line: 95, winery: 93, varietal: 92, vintage: 90, region: 88, type: 85 },
  serverIssues: [],
};

const montar = (props = {}) => {
  const manejadores = { onConfirm: vi.fn(), onWish: vi.fn(), onConsult: vi.fn() };
  render(<ScanReview reading={LECTURA} {...manejadores} {...props} />);
  return manejadores;
};

const principal = () => document.querySelector(".scan-review__save");

describe("el destino por defecto es TU BODEGA", () => {
  it("«Lo tengo» viene elegido y nada habla de tomado", () => {
    montar();
    expect(principal()).toHaveTextContent("Guardar");
    expect(screen.getByRole("button", { name: "Ya lo tomé" })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByText(/anotarlo como ya tomado/i)).toBeNull();
  });

  it("de un toque guarda UNA botella (con stock), no cero", () => {
    const { onConfirm } = montar();
    fireEvent.click(principal());
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onConfirm.mock.calls[0][0].quantity).toBe(1);
  });

  it("arranca en «Lo tengo»", () => {
    montar();
    expect(screen.getByRole("button", { name: "Lo tengo" })).toHaveAttribute("aria-pressed", "true");
  });

  it("los atajos de media docena y de una caja suman botellas", () => {
    const { onConfirm } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Caja de 6" }));
    expect(screen.getByText("6", { selector: ".sheet-pasos__n" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Caja de 12" }));
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0].quantity).toBe(12);
  });
});

describe("«Ya lo tomé»: lo probé y no es mío", () => {
  const tomado = () => fireEvent.click(screen.getByRole("button", { name: "Ya lo tomé" }));

  it("esconde el contador de botellas, sin notas explicativas", () => {
    montar();
    tomado();
    expect(screen.queryByRole("button", { name: /una botella/i })).toBeNull();
    expect(screen.queryByText(/no suma stock/i)).toBeNull();
  });

  it("guarda con cero botellas", () => {
    const { onConfirm } = montar();
    tomado();
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0].quantity).toBe(0);
  });

  it("teniéndola, el contador no baja de una", () => {
    montar();
    expect(screen.getByRole("button", { name: /una botella menos/i })).toBeDisabled();
  });

  it("volver a «Lo tengo» recupera la cantidad elegida", () => {
    const { onConfirm } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Caja de 6" }));
    tomado();
    fireEvent.click(screen.getByRole("button", { name: "Lo tengo" }));
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0].quantity).toBe(6);
  });
});

describe("'Sólo consultar': ver el vino sin guardar nada", () => {
  it("abre la consulta con los datos del vino y NO guarda", () => {
    const { onConsult, onConfirm, onWish } = montar();
    fireEvent.click(screen.getByRole("button", { name: /sólo consultar/i }));

    expect(onConsult).toHaveBeenCalledTimes(1);
    expect(onConsult.mock.calls[0][0]).toMatchObject({
      name: "Saint Felicien",
      winery: "Catena Zapata",
      varietal: "Malbec",
      vintage: "2019",
      type: "red",
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onWish).not.toHaveBeenCalled();
  });

  it("no se ofrece si la pantalla no sabe consultar", () => {
    montar({ onConsult: undefined });
    expect(screen.getByRole("button", { name: /sólo consultar/i })).toBeDisabled();
  });
});

describe("'Marcar como favorito': a la lista de deseos", () => {
  it("va a la lista y NO guarda en la bodega", () => {
    const { onWish, onConfirm, onConsult } = montar();
    fireEvent.click(screen.getByRole("button", { name: /marcar como favorito/i }));
    expect(onWish).toHaveBeenCalledTimes(1);
    expect(onWish.mock.calls[0][0].name).toBe("Saint Felicien");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(onConsult).not.toHaveBeenCalled();
  });
});

describe("las salidas secundarias son chicas y están juntas", () => {
  it("'Sólo consultar' y 'Marcar como favorito' comparten una fila, aparte de la barra de agregar", () => {
    montar();
    const fila = document.querySelector(".scan-review__otras");
    expect(fila).toBeTruthy();
    expect([...fila.querySelectorAll("button")].map((b) => b.textContent)).toEqual(["Sólo consultar", "Marcar como favorito", "Cancelar"]);
    expect(fila.contains(principal())).toBe(false);
  });
});

describe("«Tu puntaje» se pregunta sólo si ya lo tomaste", () => {
  it("con «Lo tengo» no hay estrellas y el puntaje viaja en cero", () => {
    const { onConfirm } = montar();
    expect(screen.queryByRole("group", { name: "Tu puntaje" })).toBeNull();
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0].rating).toBe(0);
  });

  it("con «Ya lo tomé» viaja el elegido", () => {
    const { onConfirm } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Ya lo tomé" }));
    fireEvent.click(screen.getByRole("button", { name: "4 estrellas" }));
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ rating: 4, quantity: 0 });
  });

  it("tocar la misma estrella saca el puntaje", () => {
    const { onConfirm } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Ya lo tomé" }));
    fireEvent.click(screen.getByRole("button", { name: "4 estrellas" }));
    expect(screen.getByRole("button", { name: "4 estrellas" })).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(screen.getByRole("button", { name: "4 estrellas" }));
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0].rating).toBe(0);
  });

  it("si vuelve a «Lo tengo», el puntaje elegido no se guarda", () => {
    const { onConfirm } = montar();
    fireEvent.click(screen.getByRole("button", { name: "Ya lo tomé" }));
    fireEvent.click(screen.getByRole("button", { name: "2 estrellas" }));
    fireEvent.click(screen.getByRole("button", { name: "Lo tengo" }));
    fireEvent.click(principal());
    expect(onConfirm.mock.calls[0][0]).toMatchObject({ rating: 0, quantity: 1 });
  });
});

describe("cada campo se llama como su rótulo", () => {
  it("Nombre, Bodega, Uva, Cosecha y Región nombran al campo, no a un botón de ayuda", () => {
    montar();
    expect(screen.getByRole("textbox", { name: "Nombre" })).toHaveValue("Saint Felicien");
    // Los que sugieren mientras se escribe (`list`) son combobox para el lector de pantalla.
    expect(screen.getByRole("combobox", { name: "Bodega" })).toHaveValue("Catena Zapata");
    expect(screen.getByRole("combobox", { name: "Uva" })).toHaveValue("Malbec");
    expect(screen.getByRole("combobox", { name: "Región" })).toHaveValue("Luján de Cuyo, Mendoza");
    expect(screen.getByRole("spinbutton", { name: "Cosecha" })).toHaveValue(2019);
    for (const n of ["Nombre", "Bodega", "Uva", "Región"]) expect(screen.queryByRole("button", { name: n })).toBeNull();
  });

  it("una marca no cambia el nombre del campo: es su descripción", () => {
    montar({ reading: { ...LECTURA, confidence: { ...LECTURA.confidence, varietal: 55 } } });
    expect(screen.getByRole("combobox", { name: "Uva" })).toHaveAccessibleDescription("Revisá");
  });
});
