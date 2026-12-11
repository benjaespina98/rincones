import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

vi.mock("../src/utils/googleOAuth", () => ({ isGoogleAuthEnabled: () => true, startGoogleAuth: vi.fn() }));
vi.mock("../src/hooks/useAuth", () => ({ useAuth: () => ({ applySession: vi.fn() }) }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => ({ showError: vi.fn(), showSuccess: vi.fn() }) }));

const { default: GoogleAuthButton } = await import("../src/components/GoogleAuthButton.jsx");
const { default: RegisterPage } = await import("../src/pages/RegisterPage.jsx");

const enRouter = (nodo) => render(<MemoryRouter>{nodo}</MemoryRouter>);
const destinos = (nombre) => screen.getAllByRole("link", { name: nombre }).map((a) => a.getAttribute("href"));

describe("aceptación de términos y mayoría de edad en el alta", () => {
  it("el botón de Google lo dice y enlaza las dos páginas (desde el login también crea la cuenta)", () => {
    const { container } = enRouter(<GoogleAuthButton mode="login" />);
    expect(container.textContent).toMatch(/Al continuar con Google aceptás/);
    expect(container.textContent).toMatch(/mayor de 18/);
    expect(destinos("términos de uso")).toEqual(["/terminos"]);
    expect(destinos("política de privacidad")).toEqual(["/privacidad"]);
  });

  it("el registro lo dice antes del botón de crear cuenta", () => {
    const { container } = enRouter(<RegisterPage />);
    const aviso = screen.getByText(/Al crear la cuenta aceptás/);
    const boton = screen.getByRole("button", { name: /crear cuenta/i });
    expect(aviso.compareDocumentPosition(boton) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(container.textContent).toMatch(/declarás que sos mayor de 18/);
    expect(destinos("política de privacidad")).toContain("/privacidad");
  });
});
