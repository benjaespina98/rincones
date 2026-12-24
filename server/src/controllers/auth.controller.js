const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const crypto = require("crypto");
const { OAuth2Client } = require("google-auth-library");
const User = require("../models/user.model");
const mailService = require("../services/mail.service");
const { validateBirthDate } = require("../utils/age");
const sessions = require("../services/session.service");
const { setAuthCookie, setRefreshCookie, clearAuthCookies, startSession } = sessions;
const { validatePasswordStrength, limpiarPassword } = require("../utils/password");

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;

  if (!secret) {
    const error = new Error("Falta JWT_SECRET en variables de entorno");
    error.statusCode = 500;
    throw error;
  }

  return secret;
};

/**
 * ── POR QUÉ `onboarded` VA ACÁ Y NO SÓLO EN `/me` ───────────────────────────
 * Faltaba en esta respuesta, y ese hueco era la causa real de "a veces el
 * onboarding aparece recién después de un rato": tras registrarse, el cliente
 * arma `user` con ESTA respuesta (register → login inmediato), no con `/me`.
 * Sin `onboarded` acá, quedaba `undefined` — y `undefined === false` es
 * `false`, así que el gate de onboarding no disparaba. Recién se corregía solo
 * cuando la PWA se cerraba y volvía a abrir (`AuthProvider` monta de nuevo y
 * ahí sí llama a `/me`), momento en el que el onboarding aparecía "de la
 * nada" en medio del uso normal. Las cuatro respuestas de auth (login,
 * register, refresh, reset-password) tienen que decir lo mismo que `/me`.
 */
const buildAuthResponse = (user) => ({
  data: {
    user: {
      id: String(user._id),
      email: user.email,
      role: user.role,
      // Mismo motivo que `onboarded` arriba: `/me` ya lo devuelve, y sin esto
      // acá el saludo mostraba el nombre derivado del email hasta que la PWA
      // se reabría y `/me` corregía el dato.
      firstName: user.firstName || "",
      emailVerified: Boolean(user.emailVerified),
      onboarded: Boolean(user.onboardedAt),
      // La foto de Google. Va acá por el mismo motivo que `firstName`: el
      // header la muestra en TODAS las pantallas y arma su `user` con esta
      // respuesta, no con `/users/me` —que es la que consulta el perfil—.
      // Sin esto, quien entra con Google veía su foto en el perfil y sus
      // iniciales en el header, como si fueran dos cuentas distintas.
      avatarPhoto: user.avatarPhoto || "",
      // Cuentas de Google entran sin haber pasado por el formulario que pide
      // fecha de nacimiento (validación de mayoría de edad). `AppGate` usa
      // esto para exigirla en una pantalla propia antes de dejar pasar, en
      // vez de asumir 18+ o inventar una fecha.
      hasBirthDate: Boolean(user.birthDate),
    },
    // El token NO va en el body: vive sólo en la cookie httpOnly, fuera del alcance de cualquier script.
    // El cliente recibe nada más cuánto dura, para renovar antes de mandar un pedido que ya daría 401.
    // Va como duración y no como hora: el reloj del dispositivo puede estar corrido.
    duraMs: sessions.ACCESS_MS,
  },
});

// 24hs y no 1 hora (como el reset de contraseña): confirmar el email no es una
// acción urgente de seguridad, es un trámite que la persona puede dejar para
// más tarde — abrir el mail del celular al rato de registrarse desde la compu,
// por ejemplo. Un margen corto sólo generaría "reenviame el link" de más.
const EMAIL_VERIFICATION_HOURS = 24;

// Genera el par token/hash y lo dejar guardado en el usuario (sin persistir:
// quien llama decide cuándo hacer save()). El mismo criterio que forgotPassword:
// se guarda el hash, nunca el token — así ni un dump de la base sirve para
// armar un link de verificación válido.
const issueEmailVerificationToken = (user) => {
  const token = crypto.randomBytes(32).toString("hex");
  user.emailVerificationToken = crypto.createHash("sha256").update(token).digest("hex");
  user.emailVerificationExpires = Date.now() + EMAIL_VERIFICATION_HOURS * 60 * 60 * 1000;
  return token;
};

// Envía el email de verificación. Best-effort: si SMTP no está configurado o
// falla, no aborta el registro — sólo lo dejamos escrito en el log (y, en dev,
// lo devolvemos) para poder probar el flujo sin bandeja de entrada real.
const sendVerificationEmail = async (user, token) => {
  const frontendURL = process.env.FRONTEND_URL || "http://localhost:5173";
  const verifyUrl = `${frontendURL}/verify-email?token=${token}&email=${encodeURIComponent(user.email)}`;
  // Sólo en desarrollo explícito: con "!== production" un entorno desplegado sin
  // NODE_ENV devolvería links de reset en la respuesta (toma de cuenta).
  const isDev = process.env.NODE_ENV === "development";

  if (mailService.isMailConfigured()) {
    try {
      await mailService.sendVerificationEmail({ to: user.email, verifyUrl });
      return { sent: true };
    } catch (mailError) {
      console.error("Error enviando email de verificación:", mailError.message);
      return { sent: false, verifyUrl: isDev ? verifyUrl : undefined };
    }
  }

  if (isDev) console.info("Verification email URL:", verifyUrl);
  return { sent: false, verifyUrl: isDev ? verifyUrl : undefined };
};

// Un hash válido de algo que nadie conoce, para igualar el costo de login con cuentas inexistentes.
const HASH_FALSO = bcrypt.hashSync(crypto.randomBytes(16).toString("hex"), 10);

const login = async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = limpiarPassword(req.body.password);

    if (!email || !password) {
      return res.status(400).json({ message: "Email y contrasena son obligatorios" });
    }

    const user = await User.findOne({ email }).select("+passwordHash");

    if (!user) {
      // Se gasta el mismo bcrypt que con una cuenta real: sin esto, «no existe» respondía en
      // milisegundos y «existe» en ~60 ms, y el tiempo delataba qué emails tienen cuenta.
      await bcrypt.compare(password, HASH_FALSO);
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    // Una cuenta sólo-Google no tiene contraseña: comparar contra undefined
    // lanzaba y devolvía un 500 distinto del 401 (enumeración de cuentas).
    const isValid = (await bcrypt.compare(password, user.passwordHash || HASH_FALSO)) && Boolean(user.passwordHash);

    if (!isValid) {
      return res.status(401).json({ message: "Credenciales inválidas" });
    }

    await startSession(res, user, req);

    return res.status(200).json(buildAuthResponse(user));
  } catch (error) {
    return next(error);
  }
};

const me = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);

    if (!user) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    return res.status(200).json({
      data: {
        id: String(user._id),
        email: user.email,
        role: user.role,
        onboarded: Boolean(user.onboardedAt),
        firstName: user.firstName || "",
        emailVerified: Boolean(user.emailVerified),
        hasBirthDate: Boolean(user.birthDate),
        // Ver el mismo campo en `buildAuthResponse`: las cinco respuestas de
        // auth tienen que decir lo mismo.
        avatarPhoto: user.avatarPhoto || "",
      },
    });
  } catch (error) {
    return next(error);
  }
};

/** Largo máximo de nombre y apellido (el mismo que el PUT de perfil). */
const NOMBRE_MAX = 40;

const register = async (req, res, next) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = limpiarPassword(req.body.password);
    const firstName = String(req.body.firstName || "").trim();

    if (!email || !password || !firstName) {
      return res.status(400).json({
        message: "Email, contraseña y nombre son obligatorios",
      });
    }

    // Fecha de nacimiento obligatoria: valida mayoría de edad (18+).
    const birthValidation = validateBirthDate(req.body.birthDate);
    if (!birthValidation.valid) {
      return res.status(400).json({ message: birthValidation.message });
    }

    // Validar fortaleza de contraseña
    const passwordValidation = validatePasswordStrength(password);
    if (!passwordValidation.valid) {
      return res.status(400).json({
        message: passwordValidation.message,
      });
    }

    // Validar nombre
    if (firstName.length < 2) {
      return res.status(400).json({
        message: "El nombre debe tener al menos 2 caracteres",
      });
    }

    // Tope igual al del PUT de perfil (users.routes.js): la API se puede llamar sin la pantalla.
    if (firstName.length > NOMBRE_MAX) {
      return res.status(400).json({
        message: `El nombre es demasiado largo (máximo ${NOMBRE_MAX} caracteres)`,
      });
    }
    if (typeof req.body.lastName === "string" && req.body.lastName.trim().length > NOMBRE_MAX) {
      return res.status(400).json({
        message: `El apellido es demasiado largo (máximo ${NOMBRE_MAX} caracteres)`,
      });
    }

    // Validar email
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      return res.status(400).json({
        message: "Email inválido",
      });
    }

    // Verificar que el email no exista
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      return res.status(409).json({ message: "El email ya está registrado" });
    }

    // Hashear contraseña
    const passwordHash = await bcrypt.hash(password, 10);

    // Crear usuario
    const user = await User.create({
      email,
      passwordHash,
      firstName,
      birthDate: birthValidation.date,
      role: "user",
    });

    // Cuenta creada como no verificada (emailVerified: false por default). El
    // envío es best-effort y no bloquea el registro: si el mail falla, la
    // persona igual entra y puede pedir un reenvío desde el aviso en la app.
    const verificationToken = issueEmailVerificationToken(user);
    await user.save();
    // Nunca lanza (ver la función): un SMTP caído no puede tirar abajo un
    // registro que, por lo demás, ya está completo. Pero el resultado SÍ se
    // devuelve (antes se descartaba acá, a diferencia de resendVerification):
    // si el envío falló, el cliente lo tiene que saber para avisar en vez de
    // dejar a la persona esperando un mail que nunca salió.
    const mailResult = await sendVerificationEmail(user, verificationToken);

    await startSession(res, user, req);

    return res.status(201).json({
      ...buildAuthResponse(user),
      mail: { sent: mailResult.sent, verifyUrl: mailResult.verifyUrl },
    });
  } catch (error) {
    return next(error);
  }
};

/**
 * Canjea el refresh por un token de acceso nuevo.
 *
 * Es público a propósito: se llama JUSTAMENTE cuando el token de acceso ya
 * venció, así que exigir uno válido lo volvería inútil. La credencial es la
 * cookie httpOnly, que el navegador manda sola y ningún script puede leer.
 */
const refresh = async (req, res, next) => {
  try {
    const actual = req.cookies?.refreshToken;
    const rotado = await sessions.rotateRefreshToken(actual, req.get("user-agent"));

    if (!rotado) {
      // Sesión desconocida o vencida. Limpiamos las cookies para que el cliente
      // no siga reintentando con algo que no sirve.
      clearAuthCookies(res);
      return res.status(401).json({ message: "Sesión expirada" });
    }

    if (rotado.reused) {
      // Alguien usó un token que su dueño ya había cambiado. `rotateRefreshToken`
      // ya cerró todas las sesiones del usuario; acá sólo queda no darle nada a
      // quien lo presentó. No se distingue en el mensaje a propósito: si es un
      // atacante, no le decimos que lo detectamos.
      clearAuthCookies(res);
      return res.status(401).json({ message: "Sesión expirada" });
    }

    const user = await User.findById(rotado.userId);
    if (!user) {
      // La cuenta se borró con la sesión abierta.
      await sessions.revokeAllForUser(rotado.userId);
      clearAuthCookies(res);
      return res.status(401).json({ message: "Sesión expirada" });
    }

    setAuthCookie(res, sessions.signAccessToken(user));
    setRefreshCookie(res, rotado.token, rotado.expiresAt);

    return res.status(200).json(buildAuthResponse(user));
  } catch (error) {
    return next(error);
  }
};

const logout = async (req, res, next) => {
  try {
    // Cerrar sesión ahora la termina DE VERDAD: borra el refresh de la base, no
    // sólo la cookie de este navegador. Antes un token copiado seguía sirviendo
    // hasta que expiraba, una semana después.
    await sessions.revokeRefreshToken(req.cookies?.refreshToken);
    clearAuthCookies(res);

    return res.status(200).json({
      message: "Sesión cerrada",
    });
  } catch (error) {
    return next(error);
  }
};

// Piso de duración de forgot-password, en ms. Es un objeto para que los tests puedan bajarlo.
const esperaRecuperacion = { ms: 2500 };

const forgotPassword = async (req, res, next) => {
  try {
    const inicio = Date.now();
    // Sólo texto: una lista `["a@b.com"]` se convertía en el mismo email y salteaba el cupo por casilla.
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

    if (!email) {
      return res.status(400).json({ message: "Email es obligatorio" });
    }

    const user = await User.findOne({ email });

    const emparejar = () =>
      new Promise((r) => setTimeout(r, Math.max(0, esperaRecuperacion.ms - (Date.now() - inicio))));

    if (!user) {
      await emparejar();
      // No revelar que el email no existe
      return res.status(200).json({ message: "Si el email existe, recibirás instrucciones para restablecer la contraseña" });
    }

    // Generar token y guardarlo hashed
    const token = crypto.randomBytes(32).toString("hex");
    const hashed = crypto.createHash("sha256").update(token).digest("hex");

    user.passwordResetToken = hashed;
    user.passwordResetExpires = Date.now() + 60 * 60 * 1000; // 1 hora
    await user.save();

    const frontendURL = process.env.FRONTEND_URL || "http://localhost:5173";
    const resetUrl = `${frontendURL}/reset-password?token=${token}&email=${encodeURIComponent(email)}`;

    const genericMessage =
      "Si el email existe, recibirás instrucciones para restablecer la contraseña";
    // Sólo en desarrollo explícito: con "!== production" un entorno desplegado sin
  // NODE_ENV devolvería links de reset en la respuesta (toma de cuenta).
  const isDev = process.env.NODE_ENV === "development";

    // Si el SMTP está configurado, enviamos el email. Un fallo de envío no debe
    // devolver 500 ni revelar si el email existe: registramos y respondemos genérico.
    if (mailService.isMailConfigured()) {
      try {
        await mailService.sendPasswordResetEmail({ to: email, resetUrl });
        await emparejar();
        return res.status(200).json({ message: genericMessage });
      } catch (mailError) {
        console.error("Error enviando email de recuperación:", mailError.message);
        if (isDev) {
          return res
            .status(200)
            .json({ message: "No se pudo enviar el email (dev). Usá el enlace directo.", resetUrl });
        }
        await emparejar();
        return res.status(200).json({ message: genericMessage });
      }
    }

    // Sin SMTP configurado: registramos la URL. En desarrollo la devolvemos para probar.
    if (isDev) console.info("Password reset URL:", resetUrl);
    if (isDev) {
      return res.status(200).json({ message: "Instrucciones registradas (dev)", resetUrl });
    }
    await emparejar();
    return res.status(200).json({ message: genericMessage });
  } catch (error) {
    return next(error);
  }
};

const resetPassword = async (req, res, next) => {
  try {
    const { token } = req.body;
    const newPassword = limpiarPassword(req.body.newPassword);
    const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";

    if (!token || !email || !newPassword) {
      return res.status(400).json({ message: "Token, email y nueva contraseña son obligatorios" });
    }

    // Validar fuerza de contraseña
    const passwordValidation = validatePasswordStrength(newPassword);
    if (!passwordValidation.valid) {
      return res.status(400).json({ message: passwordValidation.message });
    }

    const hashedToken = crypto.createHash("sha256").update(String(token)).digest("hex");

    const user = await User.findOne({ email, passwordResetToken: hashedToken }).select(
      "+passwordResetToken +passwordResetExpires +passwordHash +emailVerificationToken +emailVerificationExpires"
    );

    if (!user || !user.passwordResetExpires || user.passwordResetExpires < Date.now()) {
      return res.status(400).json({ message: "Token inválido o expirado" });
    }

    // Actualizar contraseña
    const newHash = await bcrypt.hash(newPassword, 10);
    user.passwordHash = newHash;
    user.passwordResetToken = undefined;
    user.passwordResetExpires = undefined;
    // Llegar hasta acá prueba que lee ese correo: el email queda confirmado.
    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save();

    // Restablecer la contraseña cierra TODAS las sesiones abiertas. Si alguien
    // más tenía acceso, este es justo el momento de echarlo: si no, seguiría
    // adentro con la contraseña vieja ya cambiada.
    await sessions.revokeAllForUser(user._id);

    await startSession(res, user, req);

    return res.status(200).json(buildAuthResponse(user));
  } catch (error) {
    return next(error);
  }
};

/**
 * Confirma el email a partir del link que se manda al registrarse (o al
 * reenviar). Mismo criterio que resetPassword: el token se recibe en claro,
 * se hashea acá y se compara contra el hash guardado — nunca al revés.
 *
 * Es de un solo uso porque limpiamos `emailVerificationToken` apenas se usa:
 * un segundo click con el mismo link ya no encuentra ningún usuario con ESE
 * hash, así que cae en "inválido o expirado" en vez de volver a verificar.
 *
 * El link solo NO alcanza: quien registra un email ajeno elige la contraseña, y
 * si el dueño del correo tocaba el enlace le dejaba la cuenta activa. Hace falta
 * además la sesión de esa misma cuenta o su contraseña. Quien no la sabe pasa
 * por «Olvidé mi contraseña», que la cambia y cierra las sesiones.
 */
const verifyEmail = async (req, res, next) => {
  try {
    const { token, email } = req.body;

    if (!token || !email) {
      return res.status(400).json({ message: "Token y email son obligatorios" });
    }

    const hashedToken = crypto.createHash("sha256").update(String(token)).digest("hex");

    const user = await User.findOne({
      email: String(email).trim().toLowerCase(),
      emailVerificationToken: hashedToken,
    }).select("+emailVerificationToken +emailVerificationExpires +passwordHash");

    if (!user || !user.emailVerificationExpires || user.emailVerificationExpires < Date.now()) {
      return res.status(400).json({ message: "El enlace es inválido o expiró. Pedí uno nuevo." });
    }

    // Sin consumir el token: la pantalla pide la contraseña y vuelve a intentar con el mismo enlace.
    if (req.user?.id !== String(user._id)) {
      const password = limpiarPassword(req.body.password);
      if (!password) {
        return res
          .status(403)
          .json({ message: "Escribí la contraseña de la cuenta para confirmarla", code: "FALTA_CONTRASENA" });
      }
      if (!user.passwordHash || !(await bcrypt.compare(password, user.passwordHash))) {
        return res.status(403).json({ message: "La contraseña no es correcta", code: "CONTRASENA_INCORRECTA" });
      }
    }

    user.emailVerified = true;
    user.emailVerificationToken = undefined;
    user.emailVerificationExpires = undefined;
    await user.save();

    return res.status(200).json({ message: "Email confirmado", data: { emailVerified: true } });
  } catch (error) {
    return next(error);
  }
};

/**
 * Reenvía el email de verificación. Requiere sesión: a diferencia de
 * forgot-password (que es anónimo por diseño, para no revelar si un email
 * existe), acá ya sabemos quién es —viene autenticado— así que no hace falta
 * ese cuidado, y sí conviene: emitir el token nuevo pisa cualquier link viejo
 * que hubiera quedado dando vueltas.
 */
const resendVerification = async (req, res, next) => {
  try {
    const user = await User.findById(req.user.id);
    if (!user) {
      return res.status(404).json({ message: "Usuario no encontrado" });
    }

    if (user.emailVerified) {
      return res.status(200).json({ message: "Tu email ya está confirmado" });
    }

    const verificationToken = issueEmailVerificationToken(user);
    await user.save();
    const result = await sendVerificationEmail(user, verificationToken);

    return res.status(200).json({
      message: "Te mandamos un nuevo enlace de verificación",
      ...(result.verifyUrl ? { verifyUrl: result.verifyUrl } : {}),
    });
  } catch (error) {
    return next(error);
  }
};

// Un solo cliente, reconstruido perezosamente: `getGoogleClient` explota recién
// al primer login con Google si falta la variable, no al arrancar el server
// (que sí debe poder levantar sin esto configurado — es opcional).
let googleClient = null;
const getGoogleClient = () => {
  const clientId = String(process.env.GOOGLE_CLIENT_ID || "").trim();
  if (!clientId) {
    const error = new Error("Falta GOOGLE_CLIENT_ID en variables de entorno");
    error.statusCode = 500;
    throw error;
  }
  if (!googleClient) googleClient = new OAuth2Client(clientId);
  return { client: googleClient, clientId };
};

/**
 * Alta o inicio de sesión con "Continuar con Google".
 *
 * Recibe el `credential` (ID token JWT) que entrega el botón de Google
 * Identity Services en el navegador y lo verifica del lado del server contra
 * la API de Google — nunca se confía en un email que mande el cliente sin
 * probarlo, igual que nunca se confía una contraseña sin hashear.
 *
 * Por qué esto arregla el problema de fondo del mail que no llega: Google ya
 * verificó ese email cuando la persona creó SU cuenta de Google, así que acá
 * no hay ningún link que mandar ni SMTP del que depender — `emailVerified`
 * queda en `true` desde el primer instante.
 */
const googleAuth = async (req, res, next) => {
  try {
    const credential = String(req.body.credential || "").trim();
    if (!credential) {
      return res.status(400).json({ message: "Falta el credential de Google" });
    }

    const { client, clientId } = getGoogleClient();
    let payload;
    try {
      const ticket = await client.verifyIdToken({ idToken: credential, audience: clientId });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ message: "No pudimos validar tu cuenta de Google" });
    }

    if (!payload?.email || !payload.email_verified) {
      return res.status(401).json({ message: "Tu cuenta de Google no tiene el email verificado" });
    }

    const email = String(payload.email).trim().toLowerCase();
    const googleId = String(payload.sub);
    // La foto de la cuenta de Google, si el token la trae. Se guarda aparte del
    // `avatar` (el emoji del editor de perfil, ver el modelo): son dos cosas
    // distintas y una no debería pisar a la otra.
    const avatarPhoto = String(payload.picture || "").trim();

    /**
     * `+googleId` no es opcional acá.
     *
     * En el modelo el campo va con `select: false`, así que la consulta lo
     * ENCUENTRA (el filtro corre en la base) pero el documento vuelve sin él.
     * O sea que `user.googleId` era siempre `undefined` y el `if (!user.googleId)`
     * de más abajo daba verdadero en todos los logins: se reasignaba el mismo
     * valor, `dirty` quedaba en true y se hacía un `save()` por cada entrada
     * con Google. La guarda decía "vinculá esta cuenta la primera vez" y en los
     * hechos corría siempre.
     */
    let revocarSesiones = false;
    let user = await User.findOne({ $or: [{ googleId }, { email }] }).select("+googleId +passwordHash");

    if (!user) {
      user = await User.create({
        email,
        googleId,
        // Google no pasa por el tope del registro: se recorta para no guardar un nombre kilométrico.
        firstName: String(payload.given_name || payload.name || "").trim().slice(0, NOMBRE_MAX) || "Cuenta nueva",
        role: "user",
        emailVerified: true,
        avatarPhoto,
      });
    } else {
      // Cuenta existente (creada con mail+contraseña) que ahora entra por
      // Google por primera vez: se vincula en vez de crear un duplicado, y de
      // paso confirma el email si todavía no lo estaba — Google ya certificó
      // que es de quien dice ser.
      // Una cuenta ya vinculada a otra identidad de Google (p. ej. un email de
      // Workspace reasignado) no se hereda por coincidir el email.
      if (user.googleId && user.googleId !== googleId) {
        return res.status(409).json({ message: "Este email ya está vinculado a otra cuenta de Google" });
      }
      let dirty = false;
      if (!user.googleId) { user.googleId = googleId; dirty = true; }
      // Pre-hijacking: si alguien registró este email con contraseña propia sin
      // verificarlo, esa contraseña y sus sesiones no pueden sobrevivir a que el
      // verdadero dueño entre con Google.
      if (!user.emailVerified && user.passwordHash !== undefined) {
        user.passwordHash = undefined;
        dirty = true;
        revocarSesiones = true;
      }
      if (!user.emailVerified) { user.emailVerified = true; dirty = true; }
      // Se sincroniza en CADA login, no sólo la primera vez: si cambiás la
      // foto en Google, la próxima vez que entrés acá se actualiza sola, en
      // vez de quedar pegada a la que tenías el día que vinculaste la cuenta.
      // Salvo que la persona la haya sacado a propósito (`avatarPhotoRemoved`):
      // ahí gana su decisión, no la sincronización.
      if (avatarPhoto && !user.avatarPhotoRemoved && user.avatarPhoto !== avatarPhoto) {
        user.avatarPhoto = avatarPhoto;
        dirty = true;
      }
      if (dirty) await user.save();
      if (revocarSesiones) await sessions.revokeAllForUser(user._id);
    }

    await startSession(res, user, req);
    return res.status(200).json(buildAuthResponse(user));
  } catch (error) {
    return next(error);
  }
};

module.exports = {
  login,
  register,
  refresh,
  me,
  logout,
  forgotPassword,
  esperaRecuperacion,
  resetPassword,
  verifyEmail,
  resendVerification,
  googleAuth,
};
