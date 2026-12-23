import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

vi.mock("../src/components/TrackedCard", () => ({
  default: ({ item, showType }) => (
    <div data-testid="item" data-show-type={String(showType)}>
      {item.id}
    </div>
  ),
}));
vi.mock("../src/components/DailyLesson", () => ({ default: () => <div data-testid="leccion" /> }));

const { default: ExploreFeed } = await import("../src/components/ExploreFeed");

afterEach(cleanup);

const grupo = (id, items) => ({ id, label: `Grupo ${id}`, hint: `hint ${id}`, items });
const item = (id, type = "video") => ({ id, type });

const ids = () => screen.queryAllByTestId("item").map((n) => n.textContent);

describe("ExploreFeed: el primer grupo a la vista y el resto con «Ver todo»", () => {
  const dos = [grupo("a", [item("1")]), grupo("b", [item("2"), item("3")])];

  it("arranca con la lección y el primer grupo, y «Ver todo» cerrado", () => {
    render(<ExploreFeed groups={dos} stats={{}} />);
    expect(screen.getByTestId("leccion")).toBeInTheDocument();
    expect(ids()).toEqual(["1"]);
    expect(screen.getByRole("button", { name: "Ver todo" })).toHaveAttribute("aria-expanded", "false");
  });

  it("«Ver todo» suma los demás grupos con su rótulo, y se puede volver a cerrar", () => {
    render(<ExploreFeed groups={dos} stats={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver todo" }));
    expect(ids()).toEqual(["1", "2", "3"]);
    expect(screen.getByRole("heading", { name: "Grupo b" })).toBeInTheDocument();
    const menos = screen.getByRole("button", { name: "Ver menos" });
    expect(menos).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(menos);
    expect(ids()).toEqual(["1"]);
  });

  it("lo pagado de cualquier grupo se ve sin abrir «Ver todo», una sola vez", () => {
    const aviso = { ...item("pago"), sponsored: true };
    render(<ExploreFeed groups={[grupo("a", [item("1")]), grupo("b", [aviso, item("2")]), grupo("c", [{ ...aviso, id: "pago2" }])]} stats={{}} />);
    expect(ids()).toEqual(["1", "pago", "pago2"]);
    fireEvent.click(screen.getByRole("button", { name: "Ver todo" }));
    expect(ids()).toEqual(["1", "pago", "pago2", "2"]);
  });

  it("con un solo grupo no hay «Ver todo» pero sí la lista", () => {
    render(<ExploreFeed groups={[grupo("a", [item("1")])]} stats={{}} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(ids()).toEqual(["1"]);
  });

  it("ignora los grupos vacíos", () => {
    render(<ExploreFeed groups={[grupo("a", []), grupo("b", [item("2")])]} stats={{}} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(ids()).toEqual(["2"]);
  });

  it("sin grupos no rompe y deja la lección", () => {
    render(<ExploreFeed groups={[]} stats={{}} />);
    expect(screen.getByTestId("leccion")).toBeInTheDocument();
    expect(ids()).toEqual([]);
  });

  it("si un grupo desaparece estando abierto, se ve lo que queda", () => {
    const { rerender } = render(<ExploreFeed groups={dos} stats={{}} />);
    fireEvent.click(screen.getByRole("button", { name: "Ver todo" }));
    rerender(<ExploreFeed groups={[grupo("a", [item("1")]), grupo("c", [item("9")])]} stats={{}} />);
    expect(ids()).toEqual(["1", "9"]);
  });

  it("el rótulo de tipo por fila sólo aparece en un grupo mixto", () => {
    const { rerender } = render(<ExploreFeed groups={[grupo("a", [item("1", "video"), item("2", "event")])]} stats={{}} />);
    expect(screen.getAllByTestId("item")[0]).toHaveAttribute("data-show-type", "true");
    rerender(<ExploreFeed groups={[grupo("a", [item("1", "video"), item("2", "video")])]} stats={{}} />);
    expect(screen.getAllByTestId("item")[0]).toHaveAttribute("data-show-type", "false");
  });
});
