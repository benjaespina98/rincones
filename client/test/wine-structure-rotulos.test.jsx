import React from "react";
import { describe, expect, test } from "vitest";
import { render } from "@testing-library/react";

const { default: WineStructure } = await import("../src/components/WineStructure.jsx");

/** Dulzor no tiene explicación (sin "i"): su rótulo se marca para sangrarlo igual que el texto de los otros. */
describe("WineStructure: rótulos", () => {
  test("los tres con concepto llevan la i; Dulzor va como rótulo plano alineado", () => {
    const { container } = render(
      <WineStructure structure={{ body: 4, acidity: 3, tannin: 4, sweetness: 1 }} wine={{ type: "red" }} />
    );
    const rotulos = [...container.querySelectorAll(".wine-structure__label")];
    expect(rotulos).toHaveLength(4);
    const planos = rotulos.filter((r) => r.classList.contains("wine-structure__label--plain"));
    expect(planos.map((r) => r.textContent)).toEqual(["Dulzor"]);
    expect(rotulos.filter((r) => r.querySelector(".concept-term__mark"))).toHaveLength(3);
  });

  test("sin taninos (blanco) no hay fila de taninos", () => {
    const { container } = render(<WineStructure structure={{ body: 2, acidity: 4, tannin: 1, sweetness: 1 }} wine={{ type: "white" }} />);
    expect(container.textContent).not.toMatch(/Taninos/);
  });
});
