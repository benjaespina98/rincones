const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");
mongoose.set("bufferCommands", false);

process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-test";

const app = require("../src/app");
const promotionsService = require("../src/services/promotions.service");

const pedir = (path, body) =>
  new Promise((resolve, reject) => {
    const server = http.createServer(app).listen(0, () => {
      const datos = JSON.stringify(body);
      const req = http.request(
        {
          port: server.address().port,
          path,
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Content-Length": Buffer.byteLength(datos),
            "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36",
            "Accept-Language": "es-AR",
          },
        },
        (res) => {
          let cuerpo = "";
          res.on("data", (c) => (cuerpo += c));
          res.on("end", () => {
            server.close();
            resolve({ status: res.statusCode, cuerpo });
          });
        }
      );
      req.on("error", (e) => { server.close(); reject(e); });
      req.end(datos);
    });
  });

test("POST /promotions/events no acepta más de 8 kB sin autenticar (413 genérico, sin hablar de imágenes)", async () => {
  const r = await pedir("/api/promotions/events", { events: [], relleno: "x".repeat(9000) });
  assert.equal(r.status, 413);
  assert.match(r.cuerpo, /El pedido es demasiado grande/);
  assert.doesNotMatch(r.cuerpo, /imágenes/);
});

test("un lote normal de 24 eventos pasa el límite y llega al servicio entero", async () => {
  const original = promotionsService.recordEvents;
  let recibido = null;
  promotionsService.recordEvents = async (arg) => { recibido = arg; };
  try {
    const events = Array.from({ length: 24 }, (_, i) => ({ id: "a1b2c3d4e5f6a7b8c9d0e1f" + String(i % 10), type: i % 2 ? "click" : "impression" }));
    assert.ok(Buffer.byteLength(JSON.stringify({ events })) < 8 * 1024);
    const r = await pedir("/api/promotions/events", { events });
    assert.equal(r.status, 204);
    assert.equal(recibido?.entries.length, 24);
  } finally {
    promotionsService.recordEvents = original;
  }
});

test("el 413 de una ruta con fotos sigue hablando de imágenes", async () => {
  const r = await pedir("/api/wines", { relleno: "x".repeat(13 * 1024 * 1024) });
  assert.equal(r.status, 413);
  assert.match(r.cuerpo, /imágenes/);
});
