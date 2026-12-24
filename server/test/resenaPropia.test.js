const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../src/models/user.model");
const WineReview = require("../src/models/wineReview.model");
const wineReviews = require("../src/services/wineReviews.service");

/** Colección en memoria con lo justo que usa el servicio. */
const conResenas = async (docs, correr) => {
  const originales = {
    find: WineReview.find,
    findOne: WineReview.findOne,
    aggregate: WineReview.aggregate,
    findOneAndUpdate: WineReview.findOneAndUpdate,
  };
  const findUsers = User.find;
  const coincide = (d, f) => Object.entries(f).every(([k, v]) => d[k] === v);
  WineReview.find = (f) => ({
    sort: () => ({
      limit: (n) => ({
        lean: async () =>
          docs.filter((d) => coincide(d, f)).sort((a, b) => b.createdAt - a.createdAt).slice(0, n).map((d) => ({ ...d })),
      }),
    }),
  });
  WineReview.findOne = (f) => ({
    lean: async () => {
      const d = docs.find((x) => coincide(x, f));
      return d ? { ...d } : null;
    },
  });
  WineReview.aggregate = async () => [{ _id: 4, n: docs.length }];
  WineReview.findOneAndUpdate = async (filtro, { $set }) => Object.assign(docs.find((d) => coincide(d, filtro)), $set);
  User.find = () => ({ select: () => ({ lean: async () => [{ _id: "yo", firstName: "Ana", avatar: "" }] }) });
  try {
    await correr();
  } finally {
    Object.assign(WineReview, originales);
    User.find = findUsers;
  }
};

const key = wineReviews.wineKey("Malbec", "Bodega");

/** La propia es la más vieja de 26. */
const escenario = () => [
  { key, userId: "yo", rating: 4, text: "Mi nota", authorName: "Vieja", createdAt: 1 },
  ...Array.from({ length: 25 }, (_, i) => ({ key, userId: `u${i}`, rating: 4, text: "", createdAt: 100 + i })),
];

const puntuar = (extra) =>
  wineReviews.upsertReview({ userId: "yo", name: "Malbec", winery: "Bodega", rating: 5, ...extra });

test("la reseña propia aparece aunque haya más de 20 más nuevas", async () => {
  await conResenas(escenario(), async () => {
    const { mine, reviews } = await wineReviews.listReviews("Malbec", "Bodega", "yo");
    assert.equal(mine?.text, "Mi nota");
    assert.equal(mine.authorName, "Ana");
    assert.equal(reviews.length, 20);
  });
});

test("puntuar sin texto conserva lo escrito", async () => {
  for (const extra of [{}, { text: null }]) {
    const docs = escenario();
    await conResenas(docs, async () => {
      await puntuar(extra);
      assert.equal(docs[0].rating, 5);
      assert.equal(docs[0].text, "Mi nota");
    });
  }
});

test("un texto vacío explícito sí borra la reseña escrita", async () => {
  const docs = escenario();
  await conResenas(docs, async () => {
    await puntuar({ text: "" });
    assert.equal(docs[0].text, "");
  });
});
