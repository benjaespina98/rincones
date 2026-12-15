const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const mongoose = require("mongoose");
mongoose.set("bufferCommands", false);
const jwt = require("jsonwebtoken");

process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-de-test";

const app = require("../src/app");
const User = require("../src/models/user.model");
const Wine = require("../src/models/wine.model");

const ID = "000000000000000000000001";
User.exists = async () => ({ _id: ID });
const token = jwt.sign({ sub: ID, email: "qa@example.com", role: "user", ver: true, adu: true }, process.env.JWT_SECRET, { expiresIn: "5m" });

const pedir = (metodo, path, body) =>
  new Promise((resolve, reject) => {
    const server = http.createServer(app).listen(0, () => {
      const datos = JSON.stringify(body);
      const req = http.request(
        {
          port: server.address().port,
          path,
          method: metodo,
          headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", "Content-Length": Buffer.byteLength(datos) },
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

test("PATCH /wines/:id/stock tiene un cuerpo máximo de 8 kB (413), sin tocar al parser global", async () => {
  const grande = await pedir("PATCH", `/api/wines/${ID}/stock`, { delta: 1, relleno: "x".repeat(9000) });
  assert.equal(grande.status, 413);
});

test("un pedido de stock normal, con el detalle de lotes más largo posible, pasa el límite", async () => {
  const original = Wine.findOneAndUpdate;
  const originalFindOne = Wine.findOne;
  Wine.findOneAndUpdate = async () => ({ _id: ID, quantity: 3, tasted: false });
  Wine.findOne = () => ({ select: async () => ({ tasted: false, quantity: 3, lots: [] }) });
  try {
    const lotes = Array.from({ length: 50 }, (_, i) => ({ addedAt: new Date(2019, 0, i + 1).toISOString(), n: 1 }));
    const r = await pedir("PATCH", `/api/wines/${ID}/stock`, { delta: 50, undoQuit: true, desdeStock: 3, lotes });
    assert.notEqual(r.status, 413);
    assert.ok(JSON.stringify({ delta: 50, undoQuit: true, desdeStock: 3, lotes }).length < 8 * 1024, "50 lotes caben holgados en 8 kB");
  } finally {
    Wine.findOneAndUpdate = original;
    Wine.findOne = originalFindOne;
  }
});

test("las otras rutas de vinos conservan el tope grande: un PUT de 9 kB no es 413", async () => {
  const r = await pedir("PUT", `/api/wines/${ID}`, { name: "x", notes: "y".repeat(9000) });
  assert.notEqual(r.status, 413);
});
