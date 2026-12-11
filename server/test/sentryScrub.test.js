const test = require("node:test");
const assert = require("node:assert/strict");
const { scrubEvent } = require("../src/config/sentry");

test("a Sentry no llegan token ni email por URL, query, ruta del informe ni breadcrumbs", () => {
  const evento = scrubEvent({
    request: {
      url: "https://x.app/api/auth/verify-email?token=SECRETO&email=a%40b.com#SECRETO",
      query_string: "token=SECRETO",
      headers: { referer: "https://x.app/reset-password?token=SECRETO" },
    },
    extra: { method: "GET", url: "/api/promotions/report/SECRETO?email=a%40b.com" },
    breadcrumbs: [
      { message: "[error] GET /api/promotions/report/SECRETO : falló" },
      { data: { url: "https://x.app/verify-email?token=SECRETO", "http.query": "?token=SECRETO" } },
    ],
    exception: { values: [{ value: "falló /reset-password?token=SECRETO" }] },
  });

  const texto = JSON.stringify(evento);
  assert.ok(!texto.includes("SECRETO") && !texto.includes("a%40b.com"), texto);
  assert.equal(evento.request.url, "https://x.app/api/auth/verify-email");
  assert.equal(evento.extra.url, "/api/promotions/report/[filtrado]");
});
