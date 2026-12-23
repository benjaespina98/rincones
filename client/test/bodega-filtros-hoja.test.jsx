import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import BodegaFilters from "../src/components/BodegaFilters";

const montar = (props) => {
  const fn = vi.fn();
  render(
    <BodegaFilters
      abierto onClose={fn} resultados={3} sortBy="recent" setSortBy={fn} probado={null} vista="stock" setProbado={fn}
      soloListos={false} setSoloListos={fn} tipoFilter="all" setTipoFilter={fn}
      varietalFilter="all" setVarietalFilter={fn} varietalOptions={[]}
      regionFilter="all" setRegionFilter={fn} regionOptions={[]}
      vintageFilter="all" setVintageFilter={fn} vintageOptions={[]}
      setWineryFilter={fn} setPuntajeMin={fn} hayFiltros={false} onLimpiar={fn}
      {...props}
    />
  );
};
const rotulos = () => [...document.querySelectorAll(".bfilters__label")].map((e) => e.textContent);

describe("el rótulo de las facetas arranca siempre con mayúscula", () => {
  it.each([
    [{ varietalOptions: ["Malbec", "Syrah"], regionOptions: ["Cafayate", "Uco"] }, "Uva, región y puntaje"],
    [{ regionOptions: ["Cafayate", "Uco"] }, "Región y puntaje"],
    [{}, "Puntaje"],
  ])("%o", (props, esperado) => {
    montar(props);
    expect(rotulos().at(-1)).toBe(esperado);
    expect(screen.getByRole("button", { name: "Ver 3 vinos" })).toBeEnabled();
  });
});
