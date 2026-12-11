import { describe, expect, test } from "vitest";
import { scrubEvent } from "../src/services/errorMonitoring";

describe("Sentry en el cliente", () => {
  test("no manda token ni email por URL, informe ni breadcrumbs", () => {
    const evento = scrubEvent({
      request: {
        url: "https://x.app/informe/SECRETO",
        headers: { Referer: "https://x.app/verify-email?token=SECRETO&email=a%40b.com" },
      },
      extra: { url: "/promotions/report/SECRETO" },
      breadcrumbs: [
        { category: "navigation", data: { from: "/reset-password?token=SECRETO", to: "/reset-password" } },
        { category: "xhr", data: { url: "/api/x?email=a%40b.com#SECRETO" } },
      ],
    });

    const texto = JSON.stringify(evento);
    expect(texto).not.toContain("SECRETO");
    expect(texto).not.toContain("a%40b.com");
    expect(evento.breadcrumbs[0].data.from).toBe("/reset-password");
  });
});
