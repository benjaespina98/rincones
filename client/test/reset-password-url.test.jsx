import { describe, expect, test, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, useLocation } from "react-router-dom";

const resetSpy = vi.fn(() => Promise.resolve({}));
vi.mock("../src/services/authApi", () => ({ resetPassword: (...args) => resetSpy(...args) }));
vi.mock("../src/context/ToastContext", () => ({ useToast: () => ({ showSuccess: vi.fn(), showError: vi.fn() }) }));

import ResetPasswordPage from "../src/pages/ResetPasswordPage";

const Url = () => <p data-testid="url">{useLocation().search}</p>;

describe("ResetPasswordPage", () => {
  test("saca el token de la URL y lo usa igual al enviar", async () => {
    render(
      <MemoryRouter initialEntries={["/reset-password?token=abc123&email=vos@ejemplo.com"]}>
        <ResetPasswordPage />
        <Url />
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByTestId("url").textContent).toBe(""));
    fireEvent.change(screen.getByLabelText("Nueva contraseña"), { target: { value: "Nueva12345" } });
    fireEvent.change(screen.getByLabelText("Confirmar contraseña"), { target: { value: "Nueva12345" } });
    fireEvent.click(screen.getByRole("button", { name: /Cambiar contraseña/ }));

    await waitFor(() =>
      expect(resetSpy).toHaveBeenCalledWith({ token: "abc123", email: "vos@ejemplo.com", newPassword: "Nueva12345" })
    );
  });
});
