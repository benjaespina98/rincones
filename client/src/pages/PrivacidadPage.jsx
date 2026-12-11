import { Link } from "react-router-dom";
import LegalPage from "../components/LegalPage";
import { INSTAGRAM_RINCONES_URL, INSTAGRAM_RINCONES_USUARIO } from "../data/contacto";

/**
 * Política de privacidad.
 *
 * ── ESTO NO ES UN TEXTO COPIADO DE OTRO LADO ────────────────────────────────
 * Cada afirmación de abajo salió de leer el código que la cumple, y están los
 * archivos citados para que se pueda verificar y, sobre todo, para que si
 * alguno cambia se note que esta página quedó mintiendo. Una política de
 * privacidad que no coincide con lo que el sistema hace es peor que no tenerla:
 * es una promesa escrita que no se cumple.
 *
 * Lo que dice, y dónde se cumple:
 *   · qué se guarda y qué no  → models/*.js
 *   · a quién se le manda     → services/gemini.service.js, imageStorage.service.js,
 *                               mail.service.js, catalog.service.js, config/sentry.js,
 *                               middleware/almacenRateLimit.js, client/index.html
 *   · datos de Google         → controllers/auth.controller.js (googleAuth),
 *                               client/src/utils/googleOAuth.js
 *   · qué ven los demás       → services/communityWines, wineImages, winePrices,
 *                               wineReviews
 *   · qué queda en el equipo  → client: localStorage, sessionStorage y public/sw.js
 *   · cuánto dura             → los `expires` de los modelos
 *   · cómo se borra todo      → services/accountDeletion.service.js
 *   · cómo llevárselo         → services/accountExport.service.js
 *   · la analítica            → services/analytics.service.js
 *
 * ── DATOS DEL RESPONSABLE ───────────────────────────────────────────────────
 * Responsable, domicilio, contacto, jurisdicción y autoridad de control no
 * salen del código: son del titular del proyecto. Si cambia alguno (un domicilio
 * nuevo, otra casilla), se cambia acá y en TerminosPage.jsx, que repite los
 * mismos datos.
 */
export default function PrivacidadPage() {
  return (
    <LegalPage title="Privacidad" actualizado="11 de diciembre de 2026">
      <p>
        Rincones es una bodega personal de vinos. Esta página dice qué datos guardamos, para qué,
        quién más los recibe, cuánto duran y cómo te los llevás o los borrás.
      </p>

      <h2>Quién es responsable</h2>
      <p>
        <strong>200ok.dev</strong>, con domicilio en{" "}
        <strong>Córdoba, Argentina</strong>. Para cualquier consulta sobre tus datos escribinos
        por <a href={INSTAGRAM_RINCONES_URL} target="_blank" rel="noopener noreferrer">Instagram {INSTAGRAM_RINCONES_USUARIO}</a>.
      </p>

      <h2>Qué guardamos</h2>
      <ul>
        <li>
          <strong>Tu cuenta.</strong> Email, nombre y fecha de nacimiento. Si creás una
          contraseña acá, guardamos sólo una versión cifrada que no permite leerla.
        </li>
        <li>
          <strong>Tu perfil.</strong> Lo que completes: apellido, país, ciudad, una descripción,
          el avatar y tus preferencias de gusto.
        </li>
        <li>
          <strong>Tu bodega.</strong> Los vinos que cargás y los que guardás para probar, con lo
          que les pongas: foto, cosecha, precio que pagaste, dónde los guardás, puntaje y notas.
        </li>
        <li>
          <strong>Tus momentos.</strong> Con quién tomaste cada botella, dónde, qué te pareció y
          sus fotos. La app no se los muestra a otras personas.
        </li>
        <li>
          <strong>Tus reseñas.</strong> Son públicas dentro de la app.
        </li>
        <li>
          <strong>Tus consultas al Sommelier.</strong> Lo que le preguntás y lo que te contesta.
        </li>
        <li>
          <strong>Datos de tu sesión.</strong> El navegador y dispositivo desde el que entraste,
          para mantener la sesión y cortarla si algo no cierra.
        </li>
        <li>
          <strong>Uso de la app.</strong> Qué pantallas se visitan, algunas acciones (por ejemplo,
          agregar un vino o preguntarle al Sommelier, sin el texto de la pregunta), si es
          teléfono o computadora y desde qué sitio llegaste. Si tenés la sesión abierta, queda
          asociado a tu cuenta. Lo medimos nosotros, sin servicios de analítica de terceros.
        </li>
        <li>
          <strong>Errores.</strong> Si algo falla, guardamos el detalle técnico del error y, si
          tenías la sesión abierta, de qué cuenta era.
        </li>
      </ul>
      <p>
        Para crear la cuenta son obligatorios el email, el nombre, la fecha de nacimiento y una
        contraseña (o tu cuenta de Google). Todo lo demás es opcional. Los usamos para que la app
        funcione, mandarte los correos de la cuenta, frenar abusos, corregir errores y saber qué
        se usa.
      </p>

      <h2>Si entrás con Google</h2>
      <p>
        Pedimos sólo los permisos básicos de identificación (<em>openid</em>, <em>email</em> y{" "}
        <em>profile</em>). Google nos entrega tu email y si está verificado, tu nombre, tu foto de
        perfil si tenés una y un identificador de tu cuenta. No recibimos tu contraseña ni
        accedemos a tu Gmail, tus contactos o tu Drive.
      </p>
      <p>
        Usamos esos datos para crear tu cuenta, reconocerte cuando volvés, y mostrarte tu nombre y
        tu foto. Se guardan en nuestra base de datos junto con el resto de tu cuenta. No los
        vendemos, no los usamos para publicidad y no se los mandamos a la inteligencia artificial.
        Tu nombre aparece en las reseñas que publiques; tu foto de Google no. La foto la podés
        quitar desde la edición del perfil, y todo se borra al eliminar la cuenta. También podés
        cortar el acceso desde tu cuenta de Google, en{" "}
        <a href="https://myaccount.google.com/connections" target="_blank" rel="noopener noreferrer">las conexiones con apps de terceros</a>.
      </p>

      <h2>Qué ven otras personas</h2>
      <ul>
        <li>
          <strong>Tus reseñas</strong>: puntaje, texto, tu nombre y tu avatar.
        </li>
        <li>
          <strong>Los vinos que cargás</strong>: el nombre, la bodega, la uva, la región y el tipo
          pueden sumarse al catálogo compartido, sin tu nombre.
        </li>
        <li>
          <strong>Las fotos de los vinos</strong>: la foto que subas de una botella o etiqueta
          puede mostrarse a quien busque ese mismo vino, sin tu nombre. No incluyas en ella
          personas ni nada que no quieras compartir. Para pedir que la retiremos, escribinos.
        </li>
        <li>
          <strong>El precio que pagaste</strong>: se usa para calcular un precio de referencia de
          ese vino. Se muestra sin tu nombre, pero si sos la única persona que lo cargó, la
          referencia es tu precio.
        </li>
      </ul>
      <p>
        Tus momentos, sus fotos, tus notas y tus consultas no se publican. Quienes administran
        Rincones ven los datos de las cuentas (email y nombre) y las reseñas, y tienen acceso
        técnico a la base de datos para operar el servicio.
      </p>

      <h2>Qué no guardamos</h2>
      <ul>
        <li>
          <strong>Tu dirección IP en nuestra base de datos.</strong> Para contar visitas guardamos
          un código calculado a partir de tu IP y tu navegador. Los proveedores que alojan la app
          sí reciben tu IP, como cualquier sitio web.
        </li>
        <li>
          <strong>Datos de pago.</strong> La app no cobra nada ni procesa pagos.
        </li>
        <li>
          <strong>Tu ubicación.</strong> No pedimos geolocalización.
        </li>
        <li>
          <strong>Las fotos que le mandás al Sommelier.</strong> Se analizan y no las guardamos;
          en el historial queda sólo el texto.
        </li>
      </ul>

      <h2>Cookies y datos en tu navegador</h2>
      <p>
        Usamos sólo cookies de sesión, para que no tengas que ingresar cada vez. El código de la
        página no puede leerlas. No usamos cookies de publicidad.
      </p>
      <p>
        Además, la app guarda cosas en el almacenamiento de tu navegador: tu nombre, email y datos
        básicos de la cuenta para abrir más rápido, tus filtros y la vista que elegiste, las
        últimas recomendaciones, la conversación en curso con el Sommelier y archivos de la propia
        app. Al cerrar sesión se borran los datos básicos, los filtros y las recomendaciones.
        Podés borrar todo desde la configuración del navegador.
      </p>
      <p>
        Si usás la app como invitado y marcás favoritos, quedan guardados sólo en ese navegador,
        sin cuenta. Si después creás una cuenta o ingresás, podés pasarlos a tu cuenta. Si borrás
        los datos del navegador, se pierden.
      </p>

      <h2>Quién más recibe datos</h2>
      <p>Usamos estos proveedores, cada uno para algo puntual:</p>
      <ul>
        <li>
          <strong>Vercel</strong>: aloja la app y el servidor. Todo lo que mandás pasa por ahí.
        </li>
        <li>
          <strong>MongoDB Atlas</strong>: aloja la base de datos.
        </li>
        <li>
          <strong>Cloudinary</strong>: guarda las fotos.
        </li>
        <li>
          <strong>Google (Gemini)</strong>: recibe las etiquetas que escaneás, las preguntas que le
          hacés al Sommelier, las fotos de vinos que subís (para reconocerlas y evaluar su calidad) y datos de vinos para completar fichas y búsquedas.
          Si la pregunta es sobre lo tuyo, viajan también tus vinos (con cantidad y puntaje), los
          que guardaste para probar y tus preferencias de gusto. No le mandamos tu email ni tu
          nombre. Usamos el servicio gratuito de Gemini: en ese plan Google puede usar lo que
          recibe para mejorar sus productos, por eso no cargues en el Sommelier datos que no
          quieras compartir.
        </li>
        <li>
          <strong>Google Fonts</strong>: tu navegador le pide la tipografía, y Google ve tu IP.
        </li>
        <li>
          <strong>Open Food Facts</strong>: recibe desde nuestro servidor el texto de algunas
          búsquedas de vinos, sin datos tuyos.
        </li>
        <li>
          <strong>Un servicio de correo</strong>: recibe tu email para mandarte la confirmación de
          la cuenta y el cambio de contraseña.
        </li>
        <li>
          <strong>Sentry</strong>: recibe los errores de la app. Antes de enviarlos se filtran
          contraseñas, tokens y cabeceras de autenticación.
        </li>
        <li>
          <strong>Upstash</strong>: cuenta intentos para frenar abusos. Recibe un código derivado
          de tu IP, tu email o tu cuenta, que se borra solo en un día como mucho.
        </li>
      </ul>
      <p>
        Varios de estos proveedores procesan datos fuera de Argentina. No vendemos tus datos ni se
        los damos a anunciantes: los avisos de la app se muestran igual para todos y sólo contamos
        cuántas veces se ven y se tocan.
      </p>

      <h2>Cuánto tiempo</h2>
      <ul>
        <li>
          <strong>Tu cuenta, tu bodega, tus momentos y tus reseñas</strong>: mientras tengas la
          cuenta.
        </li>
        <li>
          <strong>Tus consultas al Sommelier</strong>: 45 días desde la última vez que usaste cada
          conversación. También podés borrarlas una por una.
        </li>
        <li>
          <strong>Respuestas del Sommelier a preguntas generales</strong> (las que no miran tu
          bodega): se pueden guardar 60 días, sin tu cuenta, junto con el texto de la pregunta,
          para responder más rápido a quien pregunte lo mismo.
        </li>
        <li>
          <strong>Sesiones</strong>: hasta 30 días.
        </li>
        <li>
          <strong>Registro de errores</strong>: 30 días en nuestra base.
        </li>
        <li>
          <strong>Eventos de uso</strong>: 180 días el detalle. El resumen diario, con totales, se
          conserva.
        </li>
      </ul>

      <h2>Tus derechos</h2>
      <p>
        La Ley 25.326 de Protección de Datos Personales te da derecho a saber qué datos tuyos
        tenemos, corregirlos, actualizarlos y pedir que los borremos.
      </p>
      <ul>
        <li>
          <strong>Llevarte tus datos.</strong> Desde <em>Perfil → Descargar mis datos</em> bajás un
          archivo con tu cuenta, tus vinos, los guardados para probar, tus momentos, tus reseñas y
          tus consultas al Sommelier. No incluye los datos de uso ni de sesión, y las fotos
          alojadas aparte van como enlaces. Si querés saber qué más hay, escribinos.
        </li>
        <li>
          <strong>Borrar tu cuenta.</strong> Desde <em>Perfil → Eliminar cuenta</em>. Se borran tu
          cuenta, tus vinos, momentos, reseñas, consultas, sesiones, datos de uso asociados y tus
          fotos que no estén compartidas. No se puede deshacer.
        </li>
        <li>
          <strong>Lo que queda después de borrarla</strong>, sin tu nombre: los datos de vinos y
          las fotos que pasaron al catálogo compartido, los totales de uso, las respuestas
          generales del Sommelier hasta que venzan y un registro de la baja con tu email
          parcialmente oculto. Los reportes de errores que ya recibió Sentry siguen los plazos de
          ese servicio.
        </li>
        <li>
          <strong>Corregir.</strong> Lo que cargaste se edita desde la app. Para lo que no puedas
          cambiar, escribinos.
        </li>
      </ul>

      <h2>Menores</h2>
      <p>
        La app es sobre bebidas alcohólicas: para tener cuenta hay que tener 18 años o más. Por
        eso se pide la fecha de nacimiento. Si detectamos una cuenta de alguien menor, la damos de
        baja.
      </p>

      <h2>Cambios</h2>
      <p>
        Si esto cambia, cambia la fecha de arriba. Los cambios que afecten lo que hacemos con tus
        datos se avisan dentro de la app.
      </p>

      <h2>Reclamos</h2>
      <p>
        Esta política se rige por las leyes de <strong>Argentina</strong>. Escribinos primero y lo
        vemos. La Agencia de Acceso a la Información Pública (AAIP), en su carácter de órgano de
        control de la Ley N.º 25.326, tiene la atribución de atender las denuncias y reclamos de
        quienes resulten afectados en sus derechos por incumplimiento de las normas de protección
        de datos personales.
      </p>

      {/* El cruce entre las dos páginas. Quien entra desde el perfil cae acá,
          y los términos están a un toque sin tener que volver. */}
      <p className="legal__otra">
        <Link to="/terminos">Leer los términos de uso →</Link>
      </p>
    </LegalPage>
  );
}
