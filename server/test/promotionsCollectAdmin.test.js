const test = require("node:test");
const assert = require("node:assert/strict");
const promotionsService = require("../src/services/promotions.service");
const controller = require("../src/controllers/promotions.controller");

/**
 * Las impresiones y clics se COBRAN: que el tráfico del admin no cuente no puede depender de la variable
 * ANALYTICS_EXCLUIR_ADMINS (pensada para las métricas de uso, y que se apaga para medirse a uno mismo).
 */
const llamar = async (user, env) => {
  const original = promotionsService.recordEvents;
  const previo = process.env.ANALYTICS_EXCLUIR_ADMINS;
  let registrados = 0;
  promotionsService.recordEvents = async () => { registrados += 1; };
  if (env === undefined) delete process.env.ANALYTICS_EXCLUIR_ADMINS;
  else process.env.ANALYTICS_EXCLUIR_ADMINS = env;
  const res = { status() { return this; }, end() { return this; } };
  try {
    await controller.collect(
      { user, headers: { "user-agent": "Mozilla/5.0 (iPhone) AppleWebKit Safari" }, body: { events: [{ promoId: "p" }] }, ip: "1.1.1.1" },
      res
    );
  } finally {
    promotionsService.recordEvents = original;
    if (previo === undefined) delete process.env.ANALYTICS_EXCLUIR_ADMINS;
    else process.env.ANALYTICS_EXCLUIR_ADMINS = previo;
  }
  return registrados;
};

test("un admin no suma impresiones facturables aunque ANALYTICS_EXCLUIR_ADMINS esté apagada", async () => {
  assert.equal(await llamar({ role: "admin", email: "a@b.com" }, "0"), 0);
  assert.equal(await llamar({ role: "admin", email: "a@b.com" }, "false"), 0);
});

test("una persona común sigue sumando impresiones", async () => {
  assert.equal(await llamar({ role: "user", email: "persona@gmail.com" }, "0"), 1);
  assert.equal(await llamar(undefined, undefined), 1);
});
