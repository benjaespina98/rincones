const test = require("node:test");
const assert = require("node:assert/strict");
const gemini = require("../src/services/gemini.service");
const vision = require("../src/services/vision.service");
const catalog = require("../src/services/catalog.service");
const LabelScanCache = require("../src/models/labelScanCache.model");
const { analyzeLabel } = require("../src/controllers/labels.controller");

// Cabecera PNG mínima con medidas de foto: alcanza para pasar `validarImagen`.
const png = () => {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "latin1");
  b.writeUInt32BE(800, 16);
  b.writeUInt32BE(1000, 20);
  return b;
};

test("una foto que no es una etiqueta se corta antes de verificar y no se cachea", async () => {
  const originales = [vision.isVisionConfigured, vision.analyzeWineLabel, catalog.identifyReading, catalog.verifyReading, LabelScanCache.findOne, LabelScanCache.updateOne];
  const llamadas = [];
  vision.isVisionConfigured = () => true;
  vision.analyzeWineLabel = async () => ({ isWineLabel: false, name: "Gato", winery: "", confidence: {} });
  catalog.identifyReading = async () => llamadas.push("identify");
  catalog.verifyReading = async () => llamadas.push("verify");
  LabelScanCache.findOne = () => ({ lean: async () => null });
  LabelScanCache.updateOne = async () => llamadas.push("cache");
  try {
    let status = 0;
    let body = null;
    const res = { status: (s) => ((status = s), res), json: (b) => ((body = b), res) };
    await analyzeLabel({ file: { buffer: png() }, user: { id: "u1" } }, res, (e) => assert.fail(e));
    assert.equal(status, 200);
    assert.deepEqual(body.data, { isWineLabel: false, source: "gemini" });
    assert.deepEqual(llamadas, []);
  } finally {
    [vision.isVisionConfigured, vision.analyzeWineLabel, catalog.identifyReading, catalog.verifyReading, LabelScanCache.findOne, LabelScanCache.updateOne] = originales;
  }
});

test("el esquema de la lectura exige cosecha, región y tipo", async () => {
  const original = gemini.generateJson;
  let schema;
  gemini.generateJson = async (args) => ((schema = args.schema), {});
  try {
    await vision.analyzeWineLabel(Buffer.from("foto"));
    for (const campo of ["vintage", "region", "type", "isWineLabel"]) assert.ok(schema.required.includes(campo), campo);
  } finally {
    gemini.generateJson = original;
  }
});
