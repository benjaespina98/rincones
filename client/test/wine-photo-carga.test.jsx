import React from "react";
import { describe, expect, test, vi } from "vitest";
import { fireEvent, render } from "@testing-library/react";

const { default: WinePhoto } = await import("../src/components/WinePhoto.jsx");

/**
 * Carga suave de la foto del vino: skeleton (la silueta del tipo respirando) mientras viaja, fundido al
 * llegar, silueta quieta si falla, y `loading`/`fetchpriority` según sea la primera visible o no.
 */
const marco = (c) => c.querySelector(".wine-photo");
const imagen = (c) => c.querySelector("img");

describe("WinePhoto: estados de carga", () => {
  test("mientras la foto viaja: silueta del tipo, estado pendiente y foto invisible", () => {
    const { container } = render(<WinePhoto src="/a.jpg" type="red" />);
    expect(marco(container)).toHaveClass("is-pending");
    expect(marco(container)).not.toHaveClass("is-loaded");
    expect(container.querySelector(".wine-photo__art svg")).not.toBeNull();
    expect(imagen(container)).not.toHaveClass("is-loaded");
  });

  test("al llegar, se funde: is-loaded y ya no está pendiente", () => {
    const { container } = render(<WinePhoto src="/a.jpg" type="red" />);
    fireEvent.load(imagen(container));
    expect(marco(container)).toHaveClass("is-loaded");
    expect(marco(container)).not.toHaveClass("is-pending");
    expect(imagen(container)).toHaveClass("is-loaded");
  });

  test("si falla: queda la silueta quieta, sin <img>, y se avisa con onFail", () => {
    const onFail = vi.fn();
    const { container } = render(<WinePhoto src="/rota.jpg" type="white" onFail={onFail} />);
    fireEvent.error(imagen(container));
    expect(onFail).toHaveBeenCalledTimes(1);
    expect(imagen(container)).toBeNull();
    expect(marco(container)).toHaveClass("is-failed");
    expect(marco(container)).not.toHaveClass("is-pending");
    expect(container.querySelector(".wine-photo__art svg")).not.toBeNull();
  });

  test("sin foto: sólo la silueta, nada pendiente", () => {
    const { container } = render(<WinePhoto type="rose" />);
    expect(imagen(container)).toBeNull();
    expect(marco(container)).not.toHaveClass("is-pending");
    expect(marco(container)).not.toHaveClass("is-failed");
  });

  test("cambiar de foto arranca de cero: una nueva vuelve a estar pendiente", () => {
    const { container, rerender } = render(<WinePhoto src="/a.jpg" />);
    fireEvent.load(imagen(container));
    rerender(<WinePhoto src="/b.jpg" />);
    expect(marco(container)).toHaveClass("is-pending");
    expect(marco(container)).not.toHaveClass("is-loaded");
  });

  test("una foto en caché (complete al montar) aparece de una, sin fundido", () => {
    // Se guardan los descriptores ORIGINALES de jsdom y se restauran: un `delete` los borraba del prototipo y los
    // tests que corrían después veían una imagen sin `complete` ni dimensiones.
    const claves = ["complete", "naturalWidth", "naturalHeight"];
    const originales = Object.fromEntries(claves.map((k) => [k, Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, k)]));
    Object.defineProperty(HTMLImageElement.prototype, "complete", { configurable: true, get: () => true });
    Object.defineProperty(HTMLImageElement.prototype, "naturalWidth", { configurable: true, get: () => 300 });
    Object.defineProperty(HTMLImageElement.prototype, "naturalHeight", { configurable: true, get: () => 900 });
    try {
      const { container } = render(<WinePhoto src="/cache.jpg" fit="auto" />);
      expect(marco(container)).toHaveClass("is-loaded", "is-cached");
      expect(marco(container)).toHaveClass("wine-photo--contain");
    } finally {
      for (const k of claves) {
        if (originales[k]) Object.defineProperty(HTMLImageElement.prototype, k, originales[k]);
        else delete HTMLImageElement.prototype[k];
      }
    }
    // Y quedaron como estaban: una imagen nueva sin cargar no está «complete» ni tiene dimensiones.
    const img = document.createElement("img");
    expect(img.naturalWidth).toBe(0);
  });

  test("onLoad se avisa una vez cuando la foto llega", () => {
    const onLoad = vi.fn();
    const { container } = render(<WinePhoto src="/a.jpg" onLoad={onLoad} />);
    expect(onLoad).not.toHaveBeenCalled();
    fireEvent.load(imagen(container));
    expect(onLoad).toHaveBeenCalledTimes(1);
  });
});

describe("WinePhoto: prioridad de descarga", () => {
  test("por defecto es lazy, async y sin prioridad", () => {
    const { container } = render(<WinePhoto src="/a.jpg" />);
    const img = imagen(container);
    expect(img.getAttribute("loading")).toBe("lazy");
    expect(img.getAttribute("decoding")).toBe("async");
    expect(img.getAttribute("fetchpriority")).toBe("auto");
  });

  test("la primera visible (priority) es eager y de prioridad alta", () => {
    const { container } = render(<WinePhoto src="/a.jpg" priority />);
    const img = imagen(container);
    expect(img.getAttribute("loading")).toBe("eager");
    expect(img.getAttribute("fetchpriority")).toBe("high");
  });
});
