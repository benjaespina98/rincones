import { describe, expect, test } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * El botón de agregar era una cámara sola que flotaba y tapaba lo que hubiera debajo (en el modo selección, «Eliminar»).
 */
const leer = (f) => readFileSync(resolve(process.cwd(), f), "utf8");

describe("Agregar es un lugar de la barra, con nombre", () => {
  test("el botón tiene nombre y no flota sobre el contenido", () => {
    const jsx = leer("src/components/AddWineButton.jsx");
    const css = leer("src/components/AddWineButton.css").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(jsx).toMatch(/aria-label="Agregar un vino"/);
    expect(jsx).toMatch(/>Agregar vino</);
    const base = css.match(/\.add-fab\s*\{[^}]*\}/)?.[0] ?? "";
    expect(base).not.toMatch(/position:\s*fixed/);
  });
});

