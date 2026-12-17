const test = require("node:test");
const assert = require("node:assert/strict");
const analytics = require("../src/services/analytics.service");
const promotionsService = require("../src/services/promotions.service");
const promotionsController = require("../src/controllers/promotions.controller");
const { rangoAnterior, sumarDias, diaDe } = require("../src/utils/dateRange");

/** Un req/res mínimos para el controlador de eventos de campañas. */
const llamarCollect = async (user) => {
  const req = {
    user,
    body: { events: [{ id: "6a75d5c920224e0c4a9da668", type: "impression" }] },
    headers: { "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36" },
    ip: "10.0.0.1",
  };
  let status = null;
  const res = {
    status(code) {
      status = code;
      return this;
    },
    end() {
      return this;
    },
  };
  await promotionsController.collect(req, res);
  return status;
};

test("eventosCubren: importa dónde EMPIEZA el rango, no cuánto dura", () => {
  const hoy = "2026-12-15";
  // 11 días de largo pero de hace casi un año: sus eventos crudos ya caducaron (180 días).
  assert.equal(analytics.eventosCubren("2026-02-01", hoy), false);
  // Empieza hace 179 días: el primer día entero que todavía conserva eventos.
  assert.equal(analytics.eventosCubren(sumarDias(hoy, -179), hoy), true);
  // Un día más atrás ya perdió eventos.
  assert.equal(analytics.eventosCubren(sumarDias(hoy, -180), hoy), false);
  assert.equal(analytics.eventosCubren(hoy, hoy), true);
});

test("rangoAnterior: mismo largo y pegado al período actual", () => {
  const r = rangoAnterior("2026-12-09", "2026-12-15"); // 7 días
  assert.deepEqual(r, { desde: "2026-12-02", hasta: "2026-12-08", days: 7 });
  // Un solo día: el anterior es ayer.
  assert.deepEqual(rangoAnterior("2026-12-15", "2026-12-15"), { desde: "2026-12-14", hasta: "2026-12-14", days: 1 });
  // Cruza fin de mes y de año.
  assert.deepEqual(rangoAnterior("2027-01-01", "2027-01-03"), { desde: "2026-12-29", hasta: "2026-12-31", days: 3 });
});

test("armarPeriodoAnterior: suma el tramo y avisa cuando no se medía todavía", () => {
  const filas = [
    { day: "2026-12-02", views: 10, sessions: 3, visitorCount: 4 },
    { day: "2026-12-03", views: 5, sessions: 2, visitorCount: 6 },
  ];
  const completo = analytics.armarPeriodoAnterior({
    desde: "2026-12-02",
    hasta: "2026-12-08",
    filas,
    unicos: 5,
    primerDia: "2026-11-01",
  });
  assert.equal(completo.complete, true);
  assert.deepEqual(completo.totals, { views: 15, sessions: 5, visitors: 6 }); // el mejor día (6) pisa a 5
  assert.deepEqual(completo.range, { from: "2026-12-02", to: "2026-12-08" });

  // El tramo anterior empieza antes de que hubiera datos: no es comparable.
  const parcial = analytics.armarPeriodoAnterior({
    desde: "2026-12-02",
    hasta: "2026-12-08",
    filas,
    unicos: 5,
    primerDia: "2026-12-03",
  });
  assert.equal(parcial.complete, false);

  // Sin ningún día medido tampoco hay comparación.
  assert.equal(analytics.armarPeriodoAnterior({ desde: "2026-12-02", hasta: "2026-12-08", primerDia: null }).complete, false);
});

test("armarPeriodoAnterior: visitantes null cuando los eventos del tramo ya caducaron (no 0)", () => {
  const r = analytics.armarPeriodoAnterior({
    desde: "2026-01-01",
    hasta: "2026-01-07",
    filas: [{ day: "2026-01-02", views: 3, sessions: 1, visitorCount: 2 }],
    unicos: null,
    primerDia: "2025-12-01",
  });
  assert.equal(r.totals.visitors, null);
  assert.equal(r.totals.views, 3);
});

test("campañas, armarAnterior: suma el período anterior y calcula la efectividad con personas", () => {
  const filas = [
    { impressions: 40, reach: 25, clicks: 9, clickReach: 5 },
    { impressions: 10, reach: 5, clicks: 1, clickReach: 1 },
  ];
  const r = promotionsService.armarAnterior({
    rango: { desde: "2026-11-01", hasta: "2026-11-30" },
    filas,
    creada: new Date("2026-10-15T15:00:00Z"),
  });
  assert.equal(r.impressions, 50);
  assert.equal(r.reach, 30);
  assert.equal(r.clicks, 10);
  assert.equal(r.clickReach, 6);
  assert.equal(r.ctr, 20); // 6 de 30 personas
  assert.equal(r.complete, true);
});

test("campañas, armarAnterior: si la campaña no existía todavía, no es comparable", () => {
  const r = promotionsService.armarAnterior({
    rango: { desde: "2026-11-01", hasta: "2026-11-30" },
    filas: [],
    creada: new Date("2026-11-20T15:00:00Z"),
  });
  assert.equal(r.complete, false);
  assert.equal(r.ctr, null, "sin gente suficiente el porcentaje es null, no 0");
  assert.equal(r.impressions, 0);
});

test("campañas: las cuentas de prueba tampoco cuentan impresiones (misma regla que el uso)", async (t) => {
  const registrar = t.mock.method(promotionsService, "recordEvents", async () => ({ accepted: 1 }));

  assert.equal(await llamarCollect({ id: "u1", role: "user", email: "qa@example.test" }), 204);
  assert.equal(registrar.mock.callCount(), 0, "una cuenta de prueba no suma");

  assert.equal(await llamarCollect({ id: "u2", role: "admin", email: "dueno@rincones.app" }), 204);
  assert.equal(registrar.mock.callCount(), 0, "un admin no suma");

  assert.equal(await llamarCollect({ id: "u3", role: "user", email: "persona@gmail.com" }), 204);
  assert.equal(registrar.mock.callCount(), 1, "una persona real sí");

  assert.equal(await llamarCollect(undefined), 204);
  assert.equal(registrar.mock.callCount(), 2, "un visitante sin sesión también");
});

test("el día de las campañas y el de las métricas coinciden (calendario argentino)", () => {
  // 02:30 UTC del 16 es todavía el 15 a las 23:30 en Argentina.
  const instante = new Date("2026-12-16T02:30:00Z");
  assert.equal(diaDe(instante), "2026-12-15");
  assert.equal(analytics.hoy(instante), "2026-12-15");
});
