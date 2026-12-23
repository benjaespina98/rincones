import { describe, it, expect } from "vitest";
import { dayPart } from "../src/utils/momentCopy";

/** De esta franja sale la pregunta con la que abre el Sommelier. */
describe("dayPart", () => {
  it.each([
    [0, "madrugada"],
    [5, "madrugada"],
    [6, "mañana"],
    [11, "mañana"],
    [12, "mediodia"],
    [14, "mediodia"],
    [15, "tarde"],
    [19, "tarde"],
    [20, "noche"],
    [23, "noche"],
  ])("a las %i es %s", (hora, franja) => {
    expect(dayPart(hora)).toBe(franja);
  });
});
