import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const { getAdminSummary } = vi.hoisted(() => ({ getAdminSummary: vi.fn() }));
vi.mock("../src/services/adminApi", () => ({ getAdminSummary }));

import AdminDashboardPage from "../src/pages/AdminDashboardPage";
import MetricDelta from "../src/components/MetricDelta";

beforeEach(() => {
  getAdminSummary.mockReset();
  cleanup();
});

const base = { users: 12, admins: 1, wines: 40, reviews: 3, activity: { total: 5, create: 3, update: 1, delete: 1 } };
const montar = () => render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);

describe("tarjeta de cuentas reales del Resumen", () => {
  it("con `accounts` muestra las reales y dice cuántas se excluyen (admins o de prueba)", async () => {
    getAdminSummary.mockResolvedValue({ ...base, accounts: { total: 12, excluded: 3, real: 9 } });
    montar();
    expect(await screen.findByText(/Cuentas reales\. En total hay 12, con 3 de admins o de prueba/)).toBeInTheDocument();
    expect(screen.getByText("9")).toBeInTheDocument();
  });

  it("sin `accounts` (servidor viejo) cae a las cuentas registradas", async () => {
    getAdminSummary.mockResolvedValue({ ...base });
    montar();
    expect(await screen.findByText("Cuentas registradas")).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("12")).toBeInTheDocument());
    expect(screen.queryByText(/Cuentas reales/)).toBeNull();
  });
});

describe("MetricDelta: baja, igual y coma decimal", () => {
  it("una baja lleva ▼ y la frase completa para el lector de pantalla", () => {
    const { container } = render(<MetricDelta actual={80} anterior={100} />);
    expect(container.querySelector(".mdelta--baja")).not.toBeNull();
    expect(container).toHaveTextContent("▼ 20 %");
    expect(container).toHaveTextContent("Bajó 20 % vs. el período anterior");
  });

  it("igual no dice 0 %: dice «igual»", () => {
    const { container } = render(<MetricDelta actual={100} anterior={100} />);
    expect(container.querySelector(".mdelta--igual")).not.toBeNull();
    expect(container).toHaveTextContent("Igual que el período anterior");
    expect(container).not.toHaveTextContent("0 %");
  });

  it("el decimal va con coma (rioplatense), no con punto", () => {
    const { container } = render(<MetricDelta actual={105} anterior={100} />);
    expect(container).toHaveTextContent("5 %");
    const { container: c2 } = render(<MetricDelta actual={10} anterior={8} />);
    expect(c2).toHaveTextContent("25 %");
    const { container: c3 } = render(<MetricDelta actual={4} anterior={3} />);
    expect(c3).toHaveTextContent("33,3 %");
    expect(c3).not.toHaveTextContent("33.3");
  });
});
