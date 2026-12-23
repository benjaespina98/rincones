import React, { useRef } from "react";
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { renglonDeBodega } from "../src/utils/momentCopy";
import { useRestaurarScroll } from "../src/hooks/useRestaurarScroll";
import RespuestaAcciones from "../src/components/RespuestaAcciones";
import MetricDelta from "../src/components/MetricDelta";

describe("renglonDeBodega", () => {
  const de = (totals) => renglonDeBodega({ stats: { totals } });

  it("con los datos siempre hay un renglón que lleva a algún lado", () => {
    expect(de({ total: 2, stock: 2, bottles: 6 })).toEqual({ texto: "6 botellas en tu bodega", destino: "/bodega" });
    expect(de({ total: 1, stock: 1, bottles: 1 }).texto).toBe("1 botella en tu bodega");
    expect(de({ total: 4, stock: 0, bottles: 0 }).destino).toBe("/bodega");
    expect(de({ total: 0, stock: 0, bottles: 0 }).destino).toBe("/agregar");
    // Sin botellas y con vinos ya tomados: a la pestaña que tiene algo para mostrar.
    expect(de({ total: 4, stock: 0, bottles: 0, consumed: 2 }).destino).toBe("/bodega?vista=probados");
  });

  it("sin stats no afirma nada", () => {
    expect(renglonDeBodega({ stats: null })).toBe(null);
  });
});

describe("useRestaurarScroll", () => {
  function Pantalla() {
    const ref = useRef(null);
    useRestaurarScroll(ref);
    const navigate = useNavigate();
    const { pathname } = useLocation();
    return (
      <main
        key={pathname}
        ref={(el) => {
          ref.current = el;
          if (!el) return;
          // jsdom no calcula layout: se le da un contenedor que desborda.
          Object.defineProperty(el, "scrollHeight", { configurable: true, value: 1000 });
          Object.defineProperty(el, "clientHeight", { configurable: true, value: 400 });
        }}
      >
        <button onClick={() => navigate("/ficha")}>ir</button>
        <button onClick={() => navigate(-1)}>volver</button>
      </main>
    );
  }
  const montar = () =>
    render(
      <MemoryRouter>
        <Routes>
          <Route path="*" element={<Pantalla />} />
        </Routes>
      </MemoryRouter>
    );

  it("al volver deja la lista donde estaba y una pantalla nueva arranca arriba", () => {
    montar();
    const lista = screen.getByRole("main");
    lista.scrollTop = 250;
    fireEvent.scroll(lista);
    fireEvent.click(screen.getByText("ir"));
    expect(screen.getByRole("main").scrollTop).toBe(0);
    fireEvent.click(screen.getByText("volver"));
    expect(screen.getByRole("main").scrollTop).toBe(250);
  });

  // La lista todavía no llegó de la red: al volver, el contenedor es bajo y recorta el scroll.
  const volverSinContenido = () => {
    vi.useFakeTimers({ toFake: ["requestAnimationFrame", "cancelAnimationFrame", "Date"] });
    let alto = 1000;
    let top = 0;
    const real = {
      scrollHeight: () => alto,
      clientHeight: () => 400,
      scrollTop: () => top,
    };
    for (const [nombre, get] of Object.entries(real)) {
      Object.defineProperty(HTMLElement.prototype, nombre, {
        configurable: true,
        get,
        set: nombre === "scrollTop" ? (v) => (top = Math.max(0, Math.min(v, alto - 400))) : undefined,
      });
    }
    function Simple() {
      const ref = useRef(null);
      useRestaurarScroll(ref);
      const navigate = useNavigate();
      return (
        <main ref={ref}>
          <button onClick={() => navigate("/ficha")}>ir</button>
          <button onClick={() => navigate(-1)}>volver</button>
        </main>
      );
    }
    render(
      <MemoryRouter>
        <Routes>
          <Route path="/" element={<Simple key="lista" />} />
          <Route path="/ficha" element={<Simple key="ficha" />} />
        </Routes>
      </MemoryRouter>
    );
    top = 250;
    fireEvent.scroll(screen.getByRole("main"));
    fireEvent.click(screen.getByText("ir"));
    alto = 400;
    top = 0;
    fireEvent.click(screen.getByText("volver"));
    return { crecer: () => (alto = 1000), top: () => top };
  };
  const soltarDom = () => {
    for (const nombre of ["scrollHeight", "clientHeight", "scrollTop"]) delete HTMLElement.prototype[nombre];
    vi.useRealTimers();
  };

  it("si el contenido llega tarde, espera y recién ahí baja", () => {
    try {
      const p = volverSinContenido();
      vi.advanceTimersByTime(100);
      expect(p.top()).toBe(0);
      p.crecer();
      vi.advanceTimersByTime(100);
      expect(p.top()).toBe(250);
    } finally {
      soltarDom();
    }
  });

  it("si la persona toca la pantalla mientras carga, no la mueve", () => {
    try {
      const p = volverSinContenido();
      fireEvent.touchStart(window);
      p.crecer();
      vi.advanceTimersByTime(100);
      expect(p.top()).toBe(0);
    } finally {
      soltarDom();
    }
  });
});

describe("«Otra opción» en respuestas calculadas con la bodega", () => {
  it("no se ofrece si repetiría lo mismo", () => {
    render(
      <RespuestaAcciones mensaje={{ id: "a", mensajeId: "1", sinAlternativa: true }} esUltima onPulgar={vi.fn()} onOtra={vi.fn()} />
    );
    expect(screen.queryByRole("button", { name: /otra opción/i })).toBeNull();
    expect(screen.getByRole("button", { name: "Me sirvió" })).toBeInTheDocument();
  });
});

describe("comparación parcial en el panel", () => {
  it("la variación dice que es parcial, también al lector de pantalla", () => {
    render(<MetricDelta actual={2} anterior={10} parcial />);
    expect(screen.getByText(/· parcial/)).toBeInTheDocument();
    expect(screen.getByText(/hoy todavía no terminó/)).toBeInTheDocument();
  });

  it("sin el dato no agrega nada", () => {
    render(<MetricDelta actual={2} anterior={10} />);
    expect(screen.queryByText(/parcial/)).toBeNull();
  });
});
