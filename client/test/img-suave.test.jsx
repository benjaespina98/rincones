import { describe, it, expect, vi, afterEach } from "vitest";
import { render, fireEvent } from "@testing-library/react";
import ImgSuave from "../src/components/ImgSuave";

afterEach(() => {
  vi.restoreAllMocks();
});

const img = (c) => c.querySelector("img");

describe("ImgSuave", () => {
  it("sin haber cargado no lleva is-loaded (invisible hasta que llega)", () => {
    const { container } = render(<ImgSuave src="https://x.test/a.jpg" />);
    expect(img(container)).toHaveClass("img-suave");
    expect(img(container)).not.toHaveClass("is-loaded");
    expect(img(container)).not.toHaveClass("is-cached");
  });

  it("al cargar gana is-loaded, con fundido (sin is-cached)", () => {
    const { container } = render(<ImgSuave src="https://x.test/a.jpg" />);
    fireEvent.load(img(container));
    expect(img(container)).toHaveClass("is-loaded");
    expect(img(container)).not.toHaveClass("is-cached");
  });

  it("una imagen que ya estaba completa al montar aparece sin fundido (is-cached)", () => {
    vi.spyOn(HTMLImageElement.prototype, "complete", "get").mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(120);
    const { container } = render(<ImgSuave src="https://x.test/b.jpg" />);
    expect(img(container)).toHaveClass("is-loaded");
    expect(img(container)).toHaveClass("is-cached");
  });

  it("el onLoad y el onError de quien la usa no pisan los internos", () => {
    const onLoad = vi.fn();
    const onError = vi.fn();
    const { container } = render(<ImgSuave src="https://x.test/c.jpg" onLoad={onLoad} onError={onError} />);
    fireEvent.load(img(container));
    expect(onLoad).toHaveBeenCalledTimes(1);
    expect(img(container)).toHaveClass("is-loaded");
    fireEvent.error(img(container));
    expect(onError).toHaveBeenCalledTimes(1);
    expect(img(container)).not.toHaveClass("is-loaded");
  });

  it("si cambia el src, arranca de cero", () => {
    const { container, rerender } = render(<ImgSuave src="https://x.test/d.jpg" />);
    fireEvent.load(img(container));
    expect(img(container)).toHaveClass("is-loaded");
    rerender(<ImgSuave src="https://x.test/e.jpg" />);
    expect(img(container).getAttribute("src")).toBe("https://x.test/e.jpg");
    expect(img(container)).not.toHaveClass("is-loaded");
  });

  it("es decorativa por defecto (alt vacío) y carga perezosa; con priority, eager", () => {
    const { container, rerender } = render(<ImgSuave src="https://x.test/f.jpg" />);
    expect(img(container)).toHaveAttribute("alt", "");
    expect(img(container)).toHaveAttribute("loading", "lazy");
    rerender(<ImgSuave src="https://x.test/f.jpg" priority />);
    expect(img(container)).toHaveAttribute("loading", "eager");
  });
});
