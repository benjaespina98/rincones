import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { cleanup, act, renderHook } from "@testing-library/react";
import { useLongPress } from "../src/hooks/useLongPress";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useLongPress (mantener apretado)", () => {
  beforeEach(() => vi.useFakeTimers());

  const ev = (x = 0, y = 0) => ({ button: 0, clientX: x, clientY: y, preventDefault() {} });

  it("dispara después de mantener y la siguiente fueLarga() lo avisa una sola vez", () => {
    const onLong = vi.fn();
    const { result } = renderHook(() => useLongPress(onLong, { ms: 400 }));
    act(() => result.current.handlers.onPointerDown(ev()));
    act(() => vi.advanceTimersByTime(399));
    expect(onLong).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(2));
    expect(onLong).toHaveBeenCalledTimes(1);
    expect(result.current.fueLarga()).toBe(true);
    expect(result.current.fueLarga()).toBe(false);
  });

  it("un toque corto no dispara", () => {
    const onLong = vi.fn();
    const { result } = renderHook(() => useLongPress(onLong, { ms: 400 }));
    act(() => result.current.handlers.onPointerDown(ev()));
    act(() => vi.advanceTimersByTime(100));
    act(() => result.current.handlers.onPointerUp());
    act(() => vi.advanceTimersByTime(1000));
    expect(onLong).not.toHaveBeenCalled();
    expect(result.current.fueLarga()).toBe(false);
  });

  it("si el dedo se mueve (es un scroll) se cancela", () => {
    const onLong = vi.fn();
    const { result } = renderHook(() => useLongPress(onLong, { ms: 400, tolerancia: 10 }));
    act(() => result.current.handlers.onPointerDown(ev(0, 0)));
    act(() => result.current.handlers.onPointerMove(ev(0, 40)));
    act(() => vi.advanceTimersByTime(1000));
    expect(onLong).not.toHaveBeenCalled();
  });

  it("una pulsación larga sin click posterior no se traga el próximo toque (no queda pegada)", () => {
    const onLong = vi.fn();
    const { result } = renderHook(() => useLongPress(onLong, { ms: 400 }));
    act(() => result.current.handlers.onPointerDown(ev()));
    act(() => vi.advanceTimersByTime(500));
    expect(onLong).toHaveBeenCalledTimes(1);
    // El click nunca llegó (pointercancel). El siguiente toque, corto, empieza limpio.
    act(() => result.current.handlers.onPointerCancel());
    act(() => result.current.handlers.onPointerDown(ev()));
    act(() => result.current.handlers.onPointerUp());
    expect(result.current.fueLarga()).toBe(false);
  });

  it("el menú contextual sólo se suprime durante una pulsación larga", () => {
    const { result } = renderHook(() => useLongPress(vi.fn(), { ms: 400 }));
    const evento = { preventDefault: vi.fn() };
    result.current.handlers.onContextMenu(evento);
    expect(evento.preventDefault).not.toHaveBeenCalled();
    act(() => result.current.handlers.onPointerDown(ev()));
    result.current.handlers.onContextMenu(evento);
    expect(evento.preventDefault).toHaveBeenCalledTimes(1);
  });

  it("deshabilitado no dispara, y el botón derecho del mouse tampoco", () => {
    const onLong = vi.fn();
    const { result } = renderHook(() => useLongPress(onLong, { ms: 400, habilitado: false }));
    act(() => result.current.handlers.onPointerDown(ev()));
    act(() => vi.advanceTimersByTime(1000));
    expect(onLong).not.toHaveBeenCalled();

    const otro = renderHook(() => useLongPress(onLong, { ms: 400 }));
    act(() => otro.result.current.handlers.onPointerDown({ ...ev(), button: 2 }));
    act(() => vi.advanceTimersByTime(1000));
    expect(onLong).not.toHaveBeenCalled();
  });
});
