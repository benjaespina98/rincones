import { describe, it, expect } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import WineAbout from "../src/components/WineAbout";

const largo = "Un Malbec de altura, con fruta negra madura y notas de violeta. Tiene 13.5% de alcohol y taninos suaves. ".repeat(2) + "Cierra largo.";
const wine = { _id: "1", name: "Nicasia", winery: "Catena Zapata", varietal: "Malbec", type: "red" };

describe("WineAbout: la descripción se abre en el lugar", () => {
  it("el arranque es texto leíble (no un botón que lo tape) y hay un solo control", () => {
    render(<WineAbout info={{ summary: largo, body: "Pide carne.", funFact: "Nace en piedra.", known: true }} wine={wine} />);
    // El otro botón es la «i» de «Servir».
    expect(screen.getAllByRole("button", { name: /leer/i })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Leer más" })).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("«Leer más» despliega el resto, el contexto y la curiosidad; «Leer menos» lo vuelve a cerrar", () => {
    const { container } = render(<WineAbout info={{ summary: largo, body: "Pide carne.", funFact: "Nace en piedra.", known: true }} wine={wine} />);
    const panel = container.querySelector(".wine-about__more");
    expect(panel).toHaveAttribute("aria-hidden", "true");
    expect(panel).toHaveAttribute("inert");

    fireEvent.click(screen.getByRole("button", { name: "Leer más" }));
    expect(panel).toHaveAttribute("aria-hidden", "false");
    expect(panel).not.toHaveAttribute("inert");
    expect(panel).toHaveTextContent("Cierra largo.");
    expect(panel).toHaveTextContent("Pide carne.");
    expect(panel).toHaveTextContent("Nace en piedra.");

    fireEvent.click(screen.getByRole("button", { name: "Leer menos" }));
    expect(panel).toHaveAttribute("aria-hidden", "true");
  });

  it("no parte una oración en el punto decimal", () => {
    const { container } = render(<WineAbout info={{ summary: largo, known: true }} wine={wine} />);
    for (const p of container.querySelectorAll(".wine-about__summary")) {
      expect(p.textContent.startsWith("5%")).toBe(false);
    }
  });

  it("un resumen corto y sin más detalle no ofrece abrir nada", () => {
    render(<WineAbout info={{ summary: "Un tinto fácil.", known: true }} wine={wine} />);
    expect(screen.queryByRole("button", { name: /Leer/ })).toBeNull();
  });
});
