import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import WineAbout from "../src/components/WineAbout";

/**
 * "Sobre este vino": lo que la app sabe del vino.
 *
 * Vale un test porque el bloque decía la misma cosa dos y tres veces, y eso no se
 * ve leyendo el código de a un archivo: las barras y las pastillas de perfil son
 * los mismos cuatro ejes, y encima se contradecían.
 */

afterEach(cleanup);

const infoBase = {
  known: true,
  summary: "Un Malbec de entrada, frutado y fácil.",
  structure: { body: 3, acidity: 3, tannin: 3, sweetness: 1 },
  profile: ["Cuerpo medio", "Taninos suaves", "Seco"],
  aromas: ["ciruela", "cereza", "violetas", "frutos rojos", "vainilla", "pimienta"],
  foodPairing: ["asado", "empanadas", "pastas", "picada", "provoleta"],
};

/** El valor de una fila, por su rótulo. */
const fila = (rotulo) =>
  [...document.querySelectorAll(".ficha-filas > div")]
    .find((d) => d.querySelector("dt").textContent.replace(/i$/, "") === rotulo)
    ?.querySelector("dd").textContent;

describe("el bloque generado con IA", () => {
  it("no repite el perfil cuando ya lo dice la estructura", () => {
    render(<WineAbout info={infoBase} />);
    expect(fila("Cuerpo")).toBe("Medio, taninos medios");
    expect(screen.queryByText("Perfil")).not.toBeInTheDocument();
    expect(screen.queryByText(/Cuerpo medio/)).not.toBeInTheDocument();
  });

  it("muestra el perfil sólo si no hubo estructura", () => {
    render(<WineAbout info={{ ...infoBase, structure: null }} />);
    expect(fila("Perfil")).toBe("Cuerpo medio, Taninos suaves, Seco");
    expect(screen.queryByText("Cuerpo")).not.toBeInTheDocument();
  });

  it("corta las listas largas: cuatro aromas y cuatro maridajes", () => {
    render(<WineAbout info={infoBase} />);

    // Del quinto en adelante ya no distinguen este vino de ningún otro.
    expect(fila("Aromas")).toBe("Ciruela, cereza, violetas, frutos rojos");
    expect(fila("Va con")).toBe("Asado, empanadas, pastas, picada");
  });

  it("no ocupa lugar cuando no hay nada que mostrar", () => {
    const { container } = render(<WineAbout />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("la estructura, en palabras", () => {
  const con = (structure, wine = { type: "red" }) => render(<WineAbout info={{ known: true, structure }} wine={wine} />);

  it("un 3 sobre 5 es 'Medio', no el extremo alto", () => {
    con({ body: 3, acidity: 3, tannin: 3, sweetness: 1 });
    expect(fila("Cuerpo")).toMatch(/^Medio/);
    expect(screen.queryByText(/Corpulento/)).not.toBeInTheDocument();
    expect(fila("Acidez")).toBe("Media");
  });

  it("los extremos siguen diciendo lo suyo", () => {
    con({ body: 5, acidity: 1, tannin: 4, sweetness: 1 });
    expect(fila("Cuerpo")).toBe("Corpulento, taninos firmes");
    expect(fila("Acidez")).toBe("Suave");
    expect(fila("Dulzor")).toBe("Seco");
  });

  it("omite los taninos de un blanco", () => {
    con({ body: 2, acidity: 4, tannin: 1, sweetness: 1 }, { type: "white" });
    expect(fila("Cuerpo")).toBe("Liviano");
    expect(document.body.textContent).not.toMatch(/taninos/i);
  });

  it("los rótulos con explicación llevan la «i»; Dulzor no", () => {
    con({ body: 4, acidity: 3, tannin: 4, sweetness: 1 });
    const conMarca = [...document.querySelectorAll("dt")].filter((d) => d.querySelector(".concept-term__mark"));
    expect(conMarca.map((d) => d.textContent.replace(/i$/, ""))).toEqual(["Cuerpo", "Servir", "Acidez"]);
  });

  it("un tinto con taninos firmes pide aire; uno suave no", () => {
    con({ body: 4, acidity: 3, tannin: 4, sweetness: 1 });
    expect(fila("Servir")).toMatch(/°C, abierto 30 min antes$/);
    cleanup();
    con({ body: 2, acidity: 3, tannin: 2, sweetness: 1 });
    expect(fila("Servir")).not.toMatch(/30 min/);
  });
});
