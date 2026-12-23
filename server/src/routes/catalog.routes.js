const { Router } = require("express");
const rateLimit = require("express-rate-limit");
const { almacenCompartido } = require("../middleware/almacenRateLimit");
const { authenticate, requireCuentaCompleta } = require("../middleware/auth.middleware");
const { aiLimiter, aiDailyLimiter, reviewLimiter } = require("../middleware/aiLimiter");
const catalogController = require("../controllers/catalog.controller");

const router = Router();

/**
 * Las únicas rutas del catálogo sin sesión: lo que mira un invitado. Sólo leen el catálogo curado (datos fijos en
 * memoria): ni IA, ni base de datos, ni nada cargado por usuarios. El límite por IP, compartido entre instancias, frena el
 * abuso; no impide que alguien paciente copie el catálogo, que es sólo identidad de vinos.
 */
const invitadoLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  max: 60,
  store: almacenCompartido("invitado"),
  standardHeaders: true,
  legacyHeaders: false,
  message: { message: "Hiciste muchas búsquedas seguidas. Esperá unos minutos." },
});
router.get("/public/search", invitadoLimiter, catalogController.publicSearch);
router.get("/public/showcase", invitadoLimiter, catalogController.publicShowcase);

// GET /api/catalog/search?q=... - vinos conocidos, catálogo argentino primero.
router.get("/search", authenticate, requireCuentaCompleta, aiLimiter, aiDailyLimiter, catalogController.search);

// POST /api/catalog/describe - ficha del vino (descripción, aromas, maridaje).
router.post("/describe", authenticate, requireCuentaCompleta, aiLimiter, aiDailyLimiter, catalogController.describe);

// POST /api/catalog/recipe - plato con receta para acompañar la botella.
router.post("/recipe", authenticate, requireCuentaCompleta, aiLimiter, aiDailyLimiter, catalogController.recipe);

// POST /api/catalog/pairing - qué maridaje le corresponde a un plato escrito a mano.
router.post("/pairing", authenticate, requireCuentaCompleta, aiLimiter, aiDailyLimiter, catalogController.pairing);

// GET /api/catalog/featured - vinos destacados para la home Descubrí.
router.get("/featured", authenticate, requireCuentaCompleta, catalogController.featured);

// GET /api/catalog/price - precio comunitario (promedio de lo que pagó la gente).
router.get("/price", authenticate, requireCuentaCompleta, catalogController.price);

// Acá vivía POST /api/catalog/match, que el navegador llamaba DESPUÉS de leer la
// etiqueta para completar los datos que faltaban. Se fue junto con la pregunta
// que resolvía: el cruce contra el catálogo ahora es parte de la lectura y pasa
// dentro de /api/labels/analyze, en el mismo viaje, porque ahí además se
// verifica el nombre (ver `conVerificacion` en labels.controller.js). Eran dos
// llamadas para la misma pregunta —¿qué botella es ésta?— y separarlas era lo
// que permitía que el nombre entrara sin que ninguna fuente lo respaldara.

// Reseñas públicas de vinos (comunidad).
// "/reviews/mine" va antes que "/reviews" por claridad; son rutas distintas y
// Express no las confunde, pero leerlas juntas evita duplicarlas por error.
router.get("/reviews/mine", authenticate, requireCuentaCompleta, catalogController.myReviews);
router.get("/reviews", authenticate, requireCuentaCompleta, catalogController.reviews);
router.post("/reviews", authenticate, requireCuentaCompleta, reviewLimiter, catalogController.publishReview);
router.delete("/reviews", authenticate, requireCuentaCompleta, reviewLimiter, catalogController.removeReview);

module.exports = router;
