const test = require("node:test");
const assert = require("node:assert/strict");
const promotionsService = require("../src/services/promotions.service");

const RANGO = { desde: "2026-11-01", hasta: "2026-11-30" };
const completo = (extra) => promotionsService.armarAnterior({ rango: RANGO, filas: [], ...extra }).complete;

test("armarAnterior: el inicio efectivo es el MÁS TARDÍO entre createdAt y startsAt", () => {
  // Creada en octubre pero programada para el 20/11: el 1/11 no estaba al aire → no es comparable.
  assert.equal(completo({ creada: new Date("2026-10-15T15:00:00Z"), startsAt: new Date("2026-11-20T15:00:00Z") }), false);
  // startsAt anterior a la creación no adelanta nada: manda createdAt.
  assert.equal(completo({ creada: new Date("2026-11-20T15:00:00Z"), startsAt: new Date("2026-10-01T15:00:00Z") }), false);
  // Los dos antes del período: comparable. Sin startsAt: como siempre.
  assert.equal(completo({ creada: new Date("2026-10-15T15:00:00Z"), startsAt: new Date("2026-10-20T15:00:00Z") }), true);
  assert.equal(completo({ creada: new Date("2026-10-15T15:00:00Z"), startsAt: null }), true);
});

test("armarAnterior: el día es el de Argentina (una creada a las 02:30Z es del día ANTERIOR)", () => {
  // 2026-11-02T02:30Z = 1/11 23:30 en Argentina: ya existía el primer día del período.
  assert.equal(completo({ creada: new Date("2026-11-02T02:30:00Z") }), true);
  // 2026-11-01T02:30Z = 31/10 23:30 en Argentina: también.
  assert.equal(completo({ creada: new Date("2026-11-01T02:30:00Z") }), true);
  // 2026-11-02T03:30Z = 2/11 00:30 en Argentina: llegó un día tarde.
  assert.equal(completo({ creada: new Date("2026-11-02T03:30:00Z") }), false);
});

test("armarAnterior: una fecha de creación ausente o inválida no permite afirmar que es comparable", () => {
  for (const creada of [null, undefined, "no-es-fecha", new Date("x")]) {
    assert.equal(completo({ creada, startsAt: new Date("2026-10-01T00:00:00Z") }), false, String(creada));
  }
  // Un startsAt inválido se ignora (no rompe ni descarta la creación válida).
  assert.equal(completo({ creada: new Date("2026-10-15T15:00:00Z"), startsAt: "basura" }), true);
});
