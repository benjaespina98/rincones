const { Router } = require("express");
const rateLimit = require("express-rate-limit");
const authController = require("../controllers/auth.controller");
const { authenticate, optionalAuth } = require("../middleware/auth.middleware");
const { almacenCompartido } = require("../middleware/almacenRateLimit");
const { claveIpEmail } = require("../utils/rateKey");

const router = Router();

// El link de verificación acepta contraseña: 10 equivocaciones cada 15 minutos por IP y email.
// El primer pedido, sin contraseña, no cuenta.
const verifyPasswordLimiter = rateLimit({
  store: almacenCompartido("verificar"),
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: claveIpEmail,
  skip: (req) => !req.body?.password,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    res.status(429).json({
      message: "Probaste muchas veces con una contraseña que no es. Esperá unos minutos y volvé a intentar.",
    });
  },
});

router.post("/login", authController.login);
router.post("/register", authController.register);
// Público: es la forma de entrar, no hay sesión previa. El credential de
// Google es lo que se valida del lado del server, ver el controlador.
router.post("/google", authController.googleAuth);
router.get("/me", authenticate, authController.me);
// Público a propósito: se usa cuando el token de acceso YA venció. La
// credencial es la cookie httpOnly del refresh, no el header.
router.post("/refresh", authController.refresh);
router.post("/logout", authController.logout);
router.post("/forgot-password", authController.forgotPassword);
router.post("/reset-password", authController.resetPassword);
// Público: se abre desde el link del mail. Con sesión de esa cuenta alcanza el link; sin ella pide la contraseña.
router.post("/verify-email", verifyPasswordLimiter, optionalAuth, authController.verifyEmail);
// Autenticado: ya sabemos quién es por la sesión, no hace falta pedir el email.
router.post("/resend-verification", authenticate, authController.resendVerification);

module.exports = router;
