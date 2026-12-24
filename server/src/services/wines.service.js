const mongoose = require("mongoose");
const Wine = require("../models/wine.model");
const { getCellarStatus } = require("./cellar.service");
const WineMoment = require("../models/wineMoment.model");
const User = require("../models/user.model");
const ChangeLog = require("../models/changeLog.model");
const wineImages = require("./wineImages.service");
const imageStorage = require("./imageStorage.service");
const { esImagenAceptada } = require("../utils/imagenAceptada");
const winePrices = require("./winePrices.service");
const communityWines = require("./communityWines.service");
const { isCuratedWine } = require("./catalog.service");
const { identityKey } = require("../data/wineIdentity");

/**
 * Los tipos que el modelo acepta. Un valor fuera de esa lista (un cliente con un bug, un
 * `"click"` que se coló) hacía fallar `save()` con un ValidationError, y `fail()` lo
 * convierte en un 500: se le decía al usuario "algo falló de nuestro lado" por un dato
 * que no era culpa del server. Se normaliza al alta y se ignora en la edición.
 */
const TIPOS_DE_VINO = Wine.schema.path("type").enumValues;
const tipoValido = (tipo, porDefecto = "unknown") => (TIPOS_DE_VINO.includes(tipo) ? tipo : porDefecto);
const { canonicalVarietal, checkCoherence, identificationVerdict, esNombreProvisorio } = require("../data/wineValidation");
const { buildStockStages, reconcileLots, availableFromLots, lotesParaRestaurar, HUECO_DE_LOTES, CANTIDAD_EN_BASE, HAY_LUGAR_PARA_LOTE } = require("../utils/lots");

/**
 * Qué tan buena es esta identificación y qué se puede hacer con ella.
 *
 * El cliente manda `identification: { source, confidence, editedFields }` con lo
 * que el lector de etiquetas creyó leer y con lo que la persona tocó en la
 * revisión. Hasta ahora eso moría en el navegador: el servidor decidía si
 * publicar un vino en el catálogo compartido sin saber si venía de una foto
 * nítida o de una adivinanza.
 *
 * El veredicto se calcula ACÁ y no se acepta del cliente, aunque el cliente ya
 * lo haya calculado para decidir qué mostrar: lo que llega por la red es
 * evidencia, no conclusión. Un payload armado a mano no puede autodeclararse
 * confiable y entrar al catálogo público.
 */
/** `identification.matchedFrom` de un alta que salió de elegir un resultado de la búsqueda. */
const ORIGEN_BUSQUEDA = "busqueda-catalogo";

const evaluarIdentificacion = (payload, valores) => {
  const ident = payload?.identification || {};
  const confidence = ident.confidence && typeof ident.confidence === "object" ? ident.confidence : {};
  const editedFields = Array.isArray(ident.editedFields)
    ? ident.editedFields.map((f) => String(f)).slice(0, 12)
    : [];
  const source = ["scan", "manual", "ocr"].includes(ident.source) ? ident.source : "";

  // "Sí, este vino se llama igual que su bodega." Es una afirmación de la persona
  // —como escribir un campo— y por eso se acepta del cliente: nadie confirma eso
  // por accidente, y sin ella un vino como "Durigutti" que todavía no esté en el
  // catálogo curado no tiene ninguna forma de dejar de estar marcado como error.
  const sameNameConfirmed = ident.sameNameConfirmed === true;
  const conContexto = { ...valores, sameNameConfirmed };

  const issues = checkCoherence(conContexto);
  const verdict = identificationVerdict({
    values: conContexto,
    confidence,
    editedFields,
    source,
    issues,
  });

  // Un vino elegido de la búsqueda (catálogo o comunidad) y agregado con un toque no lo leyó ni lo escribió
  // nadie: no puede salir "trusted", porque eso lo publicaría al catálogo comunitario como carga humana y,
  // con una segunda cuenta, lo dejaría "verificado" sin que nadie mire una etiqueta.
  const deLaBusqueda = String(ident.matchedFrom || "") === ORIGEN_BUSQUEDA;
  const veredictoFinal = deLaBusqueda && verdict === "trusted" ? "unverified" : verdict;

  return {
    verdict: veredictoFinal,
    issues,
    source,
    editedFields,
    confidence,
    sameNameConfirmed,
    matchedFrom: String(ident.matchedFrom || "").slice(0, 40),
    capturedAt: new Date(),
  };
};

const logChange = async (actorUser, action, entityId, before, after) => {
  try {
    await ChangeLog.create({
      entityType: "wine",
      entityId,
      action,
      actor: { userId: actorUser._id, email: actorUser.email, role: actorUser.role },
      before,
      after,
    });
  } catch {
    // la auditoría nunca debe romper la operación principal
  }
};

// El mismo tope de precio que el validador de vinos (`validarVino`).
const MAX_PRECIO = 100000000;

/**
 * El precio que este vino tiene puesto en el promedio comunitario: el de la última recompra que trajo uno o, si no hubo,
 * el cargado en el vino. El primer lote es la compra que describe `purchase` (que se puede editar): manda ésa.
 */
const loteDeLaUltimaCompra = (wine) => {
  const lotes = [...(wine?.lots || [])].map((l, i) => ({ i, addedAt: l.addedAt, price: Number(l.price) || 0 }));
  lotes.sort((a, b) => new Date(a.addedAt) - new Date(b.addedAt));
  return (Number(wine?.purchase?.price) > 0 ? lotes.slice(1) : lotes).filter((l) => l.price > 0).at(-1) || null;
};
const precioAportado = (wine) => loteDeLaUltimaCompra(wine)?.price || Number(wine?.purchase?.price) || 0;

/** `[{ addedAt, n }]` del cliente → entradas saneadas para devolver a lotes exactos, o null si no sirve. */
const lotesDeDevolucion = (lotes) => {
  if (!Array.isArray(lotes) || lotes.length === 0 || lotes.length > 50) return null;
  const entradas = [];
  for (const l of lotes) {
    const fecha = new Date(l?.addedAt);
    const n = l?.n;
    if (typeof l?.addedAt !== "string" && typeof l?.addedAt !== "number") return null;
    if (Number.isNaN(fecha.getTime()) || !Number.isInteger(n) || n <= 0 || n > MAX_STOCK) return null;
    entradas.push({ addedAt: fecha, n });
  }
  return entradas;
};

/**
 * El stock de un vino tal como lo ve el filtro del update: la suma de lo que QUEDA en los lotes (un `remaining`
 * ausente vale lo que entró) y, sin lotes, el `quantity` guardado o, si falta el campo, el default del schema (1).
 * Mongoose, al leer un vino viejo sin `quantity`, inventa ese 1: comparar contra `$ifNull: [$quantity, 0]` nunca
 * matcheaba y todo ajuste daba 404/409 falsos. `CANTIDAD_EN_BASE` y `cantidadDeAntes` son la MISMA regla.
 */
const cantidadDeAntes = (a) =>
  Array.isArray(a?.lots) && a.lots.length > 0
    ? a.lots.reduce((n, l) => n + (Number(l.remaining ?? l.quantity) || 0), 0)
    : Number(a?.quantity);

/** Cuánto bajó cada lote (por `addedAt`) entre dos fotos del vino: de dónde salieron las botellas. */
const lotesQuitados = (antes, despues) => {
  const quedan = new Map();
  // Un `remaining` ausente vale lo que entró (la misma regla que el hueco y la normalización de lotes).
  const restan = (l) => Number(l.remaining ?? l.quantity) || 0;
  for (const l of despues || []) quedan.set(new Date(l.addedAt).getTime(), restan(l));
  const salida = [];
  for (const l of antes || []) {
    const clave = new Date(l.addedAt).getTime();
    const n = restan(l) - (quedan.get(clave) ?? 0);
    if (n > 0) salida.push({ addedAt: new Date(l.addedAt).toISOString(), n });
  }
  return salida;
};

/**
 * Una fecha que manda el cliente («la última toma de antes», «cuándo se repuso»): ISO o milisegundos. Es dato
 * no confiable y se escribe en el vino, así que sólo pasa lo creíble: posterior al año 2000 y no más de un
 * minuto en el futuro. `null` explícito se respeta (el vino no tenía fecha); todo lo demás → `undefined`
 * (se ignora y el servidor no escribe nada).
 */
const fechaDelCliente = (valor) => {
  if (valor === null) return null;
  if (typeof valor !== "string" && typeof valor !== "number") return undefined;
  const d = new Date(valor);
  const t = d.getTime();
  if (Number.isNaN(t) || t < Date.UTC(2000, 0, 1) || t > Date.now() + 60 * 1000) return undefined;
  return d;
};

/**
 * Suma o resta a los contadores del perfil (`stats.winesCount`, `stats.tastedWines`) de forma ATÓMICA.
 * Antes era leer el usuario, sumar en memoria y `save()`: dos altas en paralelo leían el mismo valor y una pisaba
 * a la otra (250 altas en lotes de 10 dejaron 0 en vez de 50). Acá el servidor aplica la suma sobre el valor que
 * tiene en ese instante, y el piso en 0 evita contadores negativos. Mejor esfuerzo: es un número de comodidad (el
 * perfil cuenta los vinos contándolos), no puede tirar abajo un alta que ya se guardó.
 */
const ajustarStats = async (userId, { winesCount = 0, tastedWines = 0 } = {}) => {
  const etapa = {};
  for (const [campo, delta] of Object.entries({ winesCount, tastedWines })) {
    if (!delta) continue;
    etapa[`stats.${campo}`] = { $max: [0, { $add: [{ $ifNull: [`$stats.${campo}`, 0] }, delta] }] };
  }
  if (Object.keys(etapa).length === 0) return;
  try {
    await User.updateOne({ _id: userId }, [{ $set: etapa }], { updatePipeline: true });
  } catch (error) {
    console.error("No se pudieron actualizar las estadísticas del perfil:", error?.message || error);
  }
};

/**
 * Cambia `tasted` con un update condicionado y mueve el contador sólo si ESTE pedido lo cambió. Comparar contra lo
 * que se leyó antes del `save()` contaba dos veces cuando dos pedidos leían el mismo estado.
 */
const fijarProbado = async (userId, wineId, probado) => {
  const { modifiedCount } = (await Wine.updateOne(
    { _id: wineId, userId, tasted: probado ? { $ne: true } : true },
    { $set: { tasted: probado } }
  )) || {};
  if (modifiedCount) await ajustarStats(userId, { tastedWines: probado ? 1 : -1 });
};

const escapeRegex = (value = "") => String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const parseQuantity = (value, fallback = 1) => {
  if (value === undefined || value === null || value === "") return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
};

// Tope de stock: el mismo de un lote (utils/lots.js MAX_BOTELLAS_POR_LOTE).
const MAX_STOCK = 100000;

const toWineStatus = ({ tasted, quantity, status }) => {
  if (typeof status === "string" && status.trim()) return status.trim();
  if (Number(quantity) <= 0) return tasted ? "archived" : "stock";
  return tasted ? "tasted" : "stock";
};

// `.lean()`: esta lista va derecho a `res.json`, nadie llama `.save()` sobre lo
// que devuelve (ver controllers/wines.controller.js). Sin lean, Mongoose arma
// un documento completo por vino —getters, setters, tracking de cambios— para
// tirarlo a la basura apenas se serializa. Es más notorio acá que en el resto:
// es la pantalla que se abre más seguido (toda la bodega, de entrada).
/**
 * Lo que NO viaja en la lista de la bodega.
 *
 * `description` es la ficha generada con IA: el resumen, el cuerpo, los aromas,
 * la estructura, los maridajes, el "¿sabías que?" y los vinos parecidos. Es lo
 * más pesado que guarda un vino —del orden de un kilobyte por botella— y en Mi
 * Bodega no se lee NUNCA: la fila muestra nombre, uva, año, bodega, stock y
 * puntaje, y la ficha completa la trae aparte `getWineById`, que sí la manda.
 *
 * Con sesenta vinos eso es medio megabyte de JSON que se descarga, se parsea y
 * se tira, en la pantalla que más se abre y en el teléfono de alguien que quizá
 * está con datos móviles. `rawText` sale por lo mismo desde antes.
 */
const FUERA_DE_LA_LISTA = "-rawText -description";

// `.lean()`: esta lista va derecho a `res.json`, nadie llama `.save()` sobre lo
// que devuelve (ver controllers/wines.controller.js). Sin lean, Mongoose arma
// un documento completo por vino —getters, setters, tracking de cambios— para
// tirarlo a la basura apenas se serializa.
async function listWines(userId) {
  const wines = await Wine.find({ userId }).sort({ createdAt: -1 }).select(FUERA_DE_LA_LISTA).lean();
  // Los que no tienen foto propia muestran la del pool si es buena (sólo lectura: no se guarda en el vino).
  return wineImages.conFotoConfiable(wines);
}

/**
 * Busca en la bodega del usuario.
 *
 * Cada PALABRA tiene que aparecer en algún campo, no la frase entera en uno
 * solo. Con el nombre visible ya sin la uva ("Saint Felicien", varietal
 * "Malbec"), buscar la frase completa contra un único campo no encontraba nada
 * justo para la consulta más natural: "saint felicien malbec".
 */
async function searchWines(userId, query) {
  const terms = String(query || "").trim().slice(0, 100).split(/\s+/).filter(Boolean).slice(0, 8);
  if (terms.length === 0) return [];

  const campos = (regex) => [
    { name: regex },
    { line: regex },
    { winery: regex },
    { region: regex },
    { varietal: regex },
    { notes: regex },
  ];

  const encontrados = await Wine.find({
    userId,
    $and: terms.map((t) => ({ $or: campos(new RegExp(escapeRegex(t), "i")) })),
  })
    .sort({ createdAt: -1 })
    // Misma lista y mismo consumidor que `listWines`: mismo recorte.
    .select(FUERA_DE_LA_LISTA)
    .lean();
  return wineImages.conFotoConfiable(encontrados);
}

/**
 * Los contadores de la bodega, contados por Mongo.
 *
 * ── LO QUE HACÍA ANTES ──────────────────────────────────────────────────────
 * `Wine.find({ userId })` sin `select` ni `lean`: bajaba la colección ENTERA
 * —documentos completos, con la ficha de IA, las notas, los lotes y el texto de
 * OCR— y los hidrataba como documentos de Mongoose, para después contar cinco
 * números en JavaScript. Con una bodega de doscientos vinos eso es varios
 * megabytes por la red para devolver un objeto de seis campos.
 *
 * Y promediaba mal, con el mismo error que ya se había corregido en
 * `getUserStats`: dividía por TODOS los vinos, así que cada vino sin puntuar
 * entraba como un cero. Con 62 vinos y 20 puntuados el promedio daba 1.0, un
 * número que no describe a nadie. Se promedia sólo lo puntuado.
 */
async function getStatsSummary(userId) {
  const [resumen] = await Wine.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(userId) } },
    {
      $group: {
        _id: null,
        totalWines: { $sum: 1 },
        tastedWines: { $sum: { $cond: ["$tasted", 1, 0] } },
        favoriteWines: { $sum: { $cond: ["$favorite", 1, 0] } },
        stockWines: { $sum: { $cond: [{ $gt: ["$quantity", 0] }, 1, 0] } },
        // Suma y cuenta por separado: el promedio se arma abajo sólo con lo
        // que de verdad tiene puntaje.
        sumaPuntajes: { $sum: { $cond: [{ $gt: ["$rating", 0] }, "$rating", 0] } },
        puntuados: { $sum: { $cond: [{ $gt: ["$rating", 0] }, 1, 0] } },
        r5: { $sum: { $cond: [{ $eq: ["$rating", 5] }, 1, 0] } },
        r4: { $sum: { $cond: [{ $eq: ["$rating", 4] }, 1, 0] } },
        r3: { $sum: { $cond: [{ $eq: ["$rating", 3] }, 1, 0] } },
        r2: { $sum: { $cond: [{ $eq: ["$rating", 2] }, 1, 0] } },
        r1: { $sum: { $cond: [{ $eq: ["$rating", 1] }, 1, 0] } },
      },
    },
  ]).exec();

  // Una bodega vacía no devuelve fila: se contesta con todo en cero y con la
  // misma forma, para que quien lo lea no tenga que preguntar si existe.
  const r = resumen || {};
  const puntuados = r.puntuados || 0;

  return {
    totalWines: r.totalWines || 0,
    tastedWines: r.tastedWines || 0,
    favoriteWines: r.favoriteWines || 0,
    stockWines: r.stockWines || 0,
    averageRating: puntuados > 0 ? Number(((r.sumaPuntajes || 0) / puntuados).toFixed(1)) : 0,
    byRating: { 5: r.r5 || 0, 4: r.r4 || 0, 3: r.r3 || 0, 2: r.r2 || 0, 1: r.r1 || 0 },
  };
}

async function getWineById(userId, id) {
  return Wine.findOne({ _id: id, userId });
}

/**
 * Busca en la bodega del usuario un vino que sea ESTE mismo vino.
 *
 * Una cava se administra durante años: volvés a comprar lo que te gustó, y a
 * veces lo cargás escaneando otra vez la etiqueta. Sin esto, cada compra creaba
 * una fila nueva y a los dos años la bodega tenía el mismo Malbec cinco veces,
 * con el rating y las notas repartidas entre las copias.
 *
 * La cosecha SÍ distingue: un 2019 y un 2021 de la misma etiqueta son botellas
 * distintas para quien colecciona, y mezclarlas perdería información. Un vino
 * sin cosecha cargada matchea con otro sin cosecha, no con cualquiera.
 */
async function findSameWine(userId, { name, winery, line, varietal, vintage }) {
  const target = identityKey({ name, winery, line, varietal });
  if (!target.core) return null;

  const year = vintage ? parseInt(vintage) : null;

  /**
   * La cosecha se filtra en la BASE, no en memoria.
   *
   * Antes esto bajaba la colección entera del usuario y descartaba en JS. Con
   * una bodega chica no se nota; con cientos de vinos es traer todo en cada
   * alta —que es el camino crítico del escaneo— para quedarse con una fila.
   *
   * La cosecha es el único de los cuatro criterios que se compara por igualdad
   * exacta contra un campo guardado, así que es el único que Mongo puede
   * resolver por índice. Los otros tres salen de `identityKey`, que es una
   * función y no un campo: no hay nada contra qué indexarlos.
   *
   * ── POR QUÉ NO SE GUARDA LA CLAVE EN EL DOCUMENTO ───────────────────────────
   * Sería lo más rápido y es exactamente el error que ya cometimos: el catálogo
   * comunitario guardaba su clave y se quedaba vieja cuando los campos se
   * completaban después, y el mismo vino terminaba en dos filas. Una clave
   * persistida es un dato duplicado que hay que mantener sincronizado en TODO
   * camino de escritura, incluidos los updates atómicos que no pasan por los
   * hooks del modelo. Preferimos recalcularla siempre y acotar la consulta.
   *
   * Un vino SIN cosecha matchea sólo con otro sin cosecha: un 2019 y un 2021 de
   * la misma etiqueta son botellas distintas para quien colecciona.
   */
  // `vintage: null` en Mongo matchea tanto el guardado como null como el campo
  // ausente, que son los dos estados de un vino sin cosecha.
  const candidatos = await Wine.find({ userId, vintage: year })
    // Además de la identidad, lo que `createWine` necesita para decir cómo estaba el vino ANTES de fundir el alta
    // (`previo`, que alimenta el «Deshacer»): sin `tasted`/`consumptionCount`/`lastConsumedAt` llegaban undefined y
    // «lo tomé afuera» contaba un probado de más y se «deshacía» a un vino sin historial.
    .select("name winery line varietal vintage quantity tasted consumptionCount lastConsumedAt restockedAt purchase.price lots.price lots.addedAt");

  // La cosecha se vuelve a verificar acá aunque la consulta ya la filtró. Son
  // dos líneas y hacen que la función sea correcta por sí sola: si mañana la
  // consulta se afloja para reusarla en otro lado, la regla no se pierde en el
  // camino.
  return (
    candidatos.find((w) => {
      const k = identityKey(w);
      if (k.core !== target.core) return false;
      if (k.varietal !== target.varietal) return false;
      if (k.wineryToken !== target.wineryToken) return false;
      return (w.vintage || null) === year;
    }) || null
  );
}

/**
 * "Deshacer" tras eliminar vuelve a crear el vino con un _id nuevo, y los momentos del diario (que
 * sobrevivieron al borrado) seguían apuntando al viejo. Si el cliente avisa de cuál vino se está
 * restaurando (`restauraDe`), se re-vinculan al nuevo.
 *
 * Sólo los momentos DE ESTA PERSONA (el filtro por `userId` es lo que impide tocar los de otra) y
 * sólo si el id viejo es un ObjectId válido y distinto del nuevo. Nunca lanza: el diario es una
 * mejora de la restauración, no un requisito.
 */
async function reenlazarMomentos(userId, viejoId, nuevoId) {
  try {
    // Sólo un id en texto de 24 hexadecimales: nada de objetos ni arreglos que lleguen en el cuerpo.
    if (typeof viejoId !== "string" || !/^[0-9a-fA-F]{24}$/.test(viejoId)) return;
    if (String(viejoId) === String(nuevoId)) return;
    // Restaurar es traer de vuelta un vino BORRADO: si el viejo sigue en la bodega, sus momentos son suyos.
    if (await Wine.exists({ _id: viejoId, userId })) return;
    await WineMoment.updateMany({ userId, wineId: viejoId }, { $set: { wineId: nuevoId } });
  } catch {
    // Best-effort.
  }
}

async function createWine(userId, payload, { reintento = false } = {}) {
  const {
    name,
    winery,
    line,
    vintage,
    region,
    varietal,
    notes,
    image,
    rawText,
    rating,
    tasted,
    favorite,
    quantity,
    status,
    type,
    lastConsumedAt,
    consumptionCount,
    cellarLocation,
    cellarShelf,
    drinkFrom,
    drinkUntil,
    price,
    currency,
    store,
    purchasedAt,
  } = payload;

  // ¿Ya lo tenés? Entonces esto es una reposición, no un vino nuevo: se suman
  // botellas y se conserva TODO el historial (rating, notas, momentos, la fecha
  // de ingreso a la cava). Vale igual para un vino que se había terminado: la
  // fila sigue ahí con quantity 0 y vuelve a stock sin perder lo vivido.
  // Restaurar un vino borrado NO se funde con otro de la misma identidad: la fusión sólo suma botellas y se
  // perdían el puntaje, las notas, los lotes, las fechas y el favorito del vino que se quería recuperar. Si ya
  // había otro igual, el restaurado convive con él (no hay índice único) antes que perderse.
  const esRestauracion = typeof payload.restauraDe === "string" && /^[0-9a-fA-F]{24}$/.test(payload.restauraDe);
  const yaLoTengo = esRestauracion ? null : await findSameWine(userId, { name, winery, line, varietal, vintage });
  if (yaLoTengo) {
    /**
     * Cargar con CERO botellas un vino que ya tenías es "me tomé uno afuera".
     *
     * El `Math.max(1, …)` que había acá lo hacía imposible: cualquier alta sumaba
     * al menos una botella, así que registrar que tomaste el mismo vino en un
     * restaurante te dejaba una botella de más en la cava. La única salida era
     * cargarlo y después restarla a mano, que es pedirle al usuario que arregle
     * lo que la app acaba de romper.
     *
     * Sin botellas no hay lote ni reposición: sólo queda escrito que lo tomaste,
     * y cuándo. El stock no se toca en ningún sentido — ni sube ni baja —, que es
     * exactamente lo que pasó en la realidad.
     */
    const suman = parseQuantity(quantity, 1);
    if (suman === 0) {
      // El update devuelve el vino como estaba ANTES: ése es el estado que ESTE update cambió (el `yaLoTengo` de
      // arriba pudo quedar viejo si otro pedido se coló), y de ahí salen `previo` y el delta del contador de
      // probados. Dos «lo tomé afuera» en paralelo contaban +2 probados.
      const ahoraMismo = new Date();
      const previoDoc = await Wine.findOneAndUpdate(
        { _id: yaLoTengo._id, userId },
        {
          $set: { tasted: true, lastConsumedAt: ahoraMismo },
          $inc: { consumptionCount: 1 },
        },
        { returnDocument: "before" }
      );
      if (!previoDoc) {
        // El vino se borró entre que se lo buscó y se lo actualizó: se vuelve a decidir (ahora es un alta nueva).
        if (!reintento) return createWine(userId, payload, { reintento: true });
        throw Object.assign(new Error("El vino cambió mientras se cargaba. Probá de nuevo."), { codigo: "CONFLICTO_DE_STOCK" });
      }
      // `previo` es cómo estaba el vino ANTES de anotar «lo tomé afuera»: con eso el cliente puede ofrecer un
      // «Deshacer» exacto (devuelve el contador, la fecha de la última toma y `tasted`). Sin esto, un toque de
      // más en «lo tomé afuera» sumaba una toma a tus métricas sin salida.
      const previo = {
        tasted: previoDoc.tasted === true,
        consumptionCount: Number(previoDoc.consumptionCount) || 0,
        lastConsumedAt: previoDoc.lastConsumedAt || null,
      };
      const cambios = {
        tasted: true,
        status: toWineStatus({ tasted: true, quantity: previoDoc.quantity }),
        lastConsumedAt: ahoraMismo,
        consumptionCount: previo.consumptionCount + 1,
      };
      // Lo que quedó escrito, sin otra lectura: el update es determinista sobre el estado de antes.
      const full = typeof previoDoc.set === "function" ? previoDoc.set(cambios) && previoDoc : { ...previoDoc, ...cambios };
      if (previo.tasted !== true) {
        // Pasó de «sin probar» a «probado»: el contador del perfil tiene que enterarse (los otros caminos lo hacen).
        await ajustarStats(userId, { tastedWines: 1 });
      }
      await reenlazarMomentos(userId, payload.restauraDe, full._id);
      return { wine: full, merged: true, added: 0, previo };
    }
    // Las botellas que entran hoy son un LOTE nuevo, con la fecha de hoy: es la
    // diferencia entre "tengo 8 desde 2019" y "3 de 2019 y 5 de este mes", que
    // es lo que uno realmente tiene. `createdAt` se respeta a propósito —la
    // fecha en que el vino entró a tu cava no se mueve nunca— y el lote más
    // viejo con stock es el que manda para el "en cava hace X".
    //
    // Todo en un solo update para que la suma la haga Mongo: cargar el mismo
    // vino dos veces seguidas desde el teléfono no puede perder botellas.
    // Lo que se sabe de ESTA compra (precio, tienda) queda en su lote. Antes la fusión lo descartaba: cargar
    // otra botella del mismo vino con su ticket guardaba la botella pero no cuánto costó ni dónde se compró.
    const loteNuevo = {};
    const precioDelLote = typeof price === "number" ? price : price !== undefined && price !== "" ? Number.parseFloat(price) : Number.NaN;
    if (Number.isFinite(precioDelLote) && precioDelLote >= 0 && precioDelLote < 1e12) loteNuevo.price = { $literal: precioDelLote };
    if (typeof store === "string" && store.trim()) loteNuevo.store = { $literal: store.trim().slice(0, 120) };
    const full = await Wine.findOneAndUpdate(
      { _id: yaLoTengo._id, userId },
      [...buildStockStages("restock", { $literal: suman }, { lote: loteNuevo }), { $set: { restockedAt: "$$NOW" } }],
      { returnDocument: "after", updatePipeline: true }
    );
    if (!full) {
      // El vino se borró en el medio: se vuelve a decidir (ahora es un alta nueva) en vez de romper con un 500.
      if (!reintento) return createWine(userId, payload, { reintento: true });
      throw Object.assign(new Error("El vino cambió mientras se cargaba. Probá de nuevo."), { codigo: "CONFLICTO_DE_STOCK" });
    }
    if (Number.isFinite(precioDelLote) && precioDelLote > 0) {
      await winePrices.contribute({ name, winery, varietal, price: precioDelLote, currency: currency || "ARS", userId });
    }
    await reenlazarMomentos(userId, payload.restauraDe, full._id);
    // `previo`: lo que esta reposición movió además de las botellas, para que «Deshacer» lo devuelva. La fecha de
    // «repuesto» y —sólo si aportó un precio al promedio comunitario— el precio que tenía el vino antes (o null:
    // no había, y el aporte se retira). Sin precio nuevo no hay aporte que revertir y la clave no viaja.
    const aportoPrecio = Number.isFinite(precioDelLote) && precioDelLote > 0;
    const precioPrevio = precioAportado(yaLoTengo);
    const previoRepo = { restockedAt: yaLoTengo.restockedAt || null };
    if (aportoPrecio) previoRepo.precioAntes = precioPrevio > 0 ? precioPrevio : null;
    return { wine: full, merged: true, added: suman, previo: previoRepo };
  }

  // Foto: si el usuario trae una, la usamos (y la aportamos al pool luego). Si
  // no, intentamos completar con la foto "stock" que otro haya subido del mismo
  // vino, para que la bodega no quede con placeholder cuando ya existe imagen.
  const rawProvided = wineImages.wineKey(name, winery, varietal) && esImagenAceptada(image)
    ? String(image).trim()
    : "";
  // Subimos a Cloudinary (si está configurado) y guardamos la URL liviana; si no,
  // queda el base64 tal cual. Así el vino y el pool comparten la misma referencia.
  // Si el pool tiene la foto de producto de este vino (bien puntuada), esa gana sobre la que sacó quien lo cargó:
  // la etiqueta fotografiada se ve mal en una tarjeta, la botella real se ve bien en todas.
  // La uva sola como nombre comparte clave con muchos vinos distintos: no lee ni aporta foto o precio.
  const provisorio = esNombreProvisorio({ name, line, winery, varietal });
  const fotoDelPool = provisorio ? "" : await wineImages.getImageConfiable(name, winery, varietal);
  const providedImage = rawProvided && !fotoDelPool ? await imageStorage.store(rawProvided) : "";
  const resolvedImage = fotoDelPool || providedImage || (provisorio ? "" : await wineImages.getImage(name, winery, varietal));

  // La uva pasa por el vocabulario también acá. El escaneo ya la corrige al
  // leerla, pero por este camino entra además la carga a mano y la edición, que
  // son justo donde alguien escribe "Cabernet Sauvingon" a las once de la noche.
  const uva = canonicalVarietal(varietal);

  /**
   * Cargar un vino con CERO botellas es "lo tomé afuera".
   *
   * El camino de reposición (arriba) ya lo trataba así: marca probado, anota la
   * fecha y suma un consumo. Un vino NUEVO cargado igual no hacía nada de eso —
   * llegaba con `tasted: true` y nada más—, así que quedaba entre los probados
   * pero sin última vez ni consumos: el mismo hecho registrado de dos formas
   * distintas según si el vino ya estaba en tu bodega o no.
   *
   * La fecha es la de la carga y no la de la copa, que no sabemos; es lo que hay,
   * y quien lo lea (la ficha) lo dice con esas palabras.
   */
  /**
   * Restaurar un vino borrado ("Deshacer") devuelve también su historial de lotes: de dónde salió cada botella
   * y cuándo entró. Sin esto el vino volvía con UN lote nuevo con la fecha de hoy: un Malbec que tenías desde
   * 2019 pasaba a figurar como recién llegado, y los lotes agotados (lo que ya te tomaste y de qué compra) se
   * perdían. Sólo se acepta con `restauraDe` (un id de vino) y pasa por `normalizeLots`, que sanea cada campo:
   * son datos de la propia persona, igual que la cantidad que ya puede editar.
   */
  const lotesRestaurados = lotesParaRestaurar(payload.restauraDe, payload.lots);
  const botellas = lotesRestaurados.length > 0 ? availableFromLots(lotesRestaurados) : parseQuantity(quantity, 1);
  // Un vino restaurado respeta lo que ya era (tasted, consumptionCount): nunca se lo reinventa como «tomado afuera».
  const tomadoAfuera = !esRestauracion && botellas === 0;
  const probado = tasted === true || tomadoAfuera;

  const identificacion = evaluarIdentificacion(payload, {
    name: String(name || "").trim(),
    line: line?.trim() || "",
    winery: winery?.trim() || "",
    varietal: uva.value,
    vintage: vintage || "",
    region: region?.trim() || "",
    type: tipoValido(type),
  });

  // "Deshacer" tras eliminar vuelve a crear el vino con la fecha de alta que tenía (la ficha dice
  // "en cava desde…"). Sólo se acepta una fecha válida y que no sea del futuro.
  const altaOriginal = payload.createdAt ? new Date(payload.createdAt) : null;
  const createdAt = altaOriginal && !Number.isNaN(altaOriginal.getTime()) && altaOriginal <= new Date() ? altaOriginal : undefined;

  const wine = new Wine({
    userId,
    ...(createdAt ? { createdAt } : {}),
    name: String(name || "").trim(),
    winery: winery?.trim() || "",
    line: line?.trim() || "",
    vintage: vintage ? parseInt(vintage) : null,
    region: region?.trim() || "",
    varietal: uva.value,
    notes: notes?.trim() || "",
    identification: identificacion,
    image: resolvedImage,
    imageSource: providedImage ? undefined : (resolvedImage ? "community" : undefined),
    rawText: rawText || "",
    type: tipoValido(type),
    rating: rating ? parseInt(rating) : 0,
    tasted: probado,
    favorite: favorite === true,
    // El lote inicial (estas botellas, con la fecha de alta) lo arma el hook
    // `pre("validate")` del modelo, que es el que sostiene la invariante
    // quantity === suma de los `remaining` en todo camino de escritura. Con cero
    // botellas no hay lote: no entró nada a la cava, y eso es lo que después
    // permite distinguir un vino que nunca fue tuyo de uno que se te terminó.
    quantity: botellas,
    ...(lotesRestaurados.length > 0 ? { lots: lotesRestaurados } : {}),
    status: toWineStatus({ tasted: probado, quantity: botellas, status }),
    lastConsumedAt: lastConsumedAt
      ? new Date(lastConsumedAt)
      : tomadoAfuera
        ? new Date()
        : undefined,
    consumptionCount: parseQuantity(consumptionCount, tomadoAfuera ? 1 : 0),
    cellar: {
      location: cellarLocation?.trim() || undefined,
      shelf: cellarShelf?.trim() || undefined,
      drinkFrom: drinkFrom ? parseInt(drinkFrom) : undefined,
      drinkUntil: drinkUntil ? parseInt(drinkUntil) : undefined,
    },
    purchase: {
      price: price !== undefined && price !== "" ? parseFloat(price) : undefined,
      currency: currency || "ARS",
      store: store?.trim() || undefined,
      purchasedAt: purchasedAt ? new Date(purchasedAt) : undefined,
    },
  });

  // La persona se busca ANTES de guardar: con un token vivo de una cuenta ya
  // eliminada, `findById` da null y todo lo de después (stats, auditoría)
  // reventaba con el vino YA guardado: un vino huérfano de un dueño que no existe.
  const user = await User.findById(userId);
  if (!user) throw Object.assign(new Error("Tu cuenta ya no existe."), { codigo: "CUENTA_INEXISTENTE" });

  const savedWine = await wine.save();

  // Si el usuario aportó una foto propia, la sumamos al pool compartido para
  // que aparezca cuando otro busque/cargue el mismo vino.
  if (providedImage && !provisorio) {
    await wineImages.contribute({ name, winery, varietal, image: providedImage, userId });
  }

  // Si registró lo que pagó, alimenta el precio comunitario (promedio).
  // Va con el `userId` para que el aporte tenga dueño: así se corrige al editar
  // y se retira al borrar, en vez de quedarse en el promedio para siempre.
  if (savedWine.purchase?.price > 0 && !provisorio) {
    await winePrices.contribute({
      name, winery, varietal,
      price: savedWine.purchase.price,
      currency: savedWine.purchase.currency,
      userId,
    });
  }

  // La identidad del vino alimenta el catálogo comunitario (búsqueda de todos),
  // salvo que ya esté en el catálogo curado: ahí evitamos el gemelo duplicado.
  //
  // El veredicto decide qué pasa: una lectura confiable publica en el acto, una
  // dudosa no toca el catálogo, y lo del medio queda anotado esperando que otra
  // persona llegue a lo mismo por su cuenta. El vino entra a TU bodega en los
  // tres casos — lo que se demora es hacerlo público, no tenerlo.
  // Lo que vino de la búsqueda ya ES el catálogo (o salió de él): no se vuelve a aportar.
  if (!isCuratedWine(savedWine) && identificacion.matchedFrom !== ORIGEN_BUSQUEDA) {
    await communityWines.contribute(
      {
        name: savedWine.name,
        winery: savedWine.winery,
        region: savedWine.region,
        varietal: savedWine.varietal,
        type: savedWine.type,
        image: resolvedImage,
      },
      {
        userId,
        verdict: identificacion.verdict,
        origin: identificacion.source === "manual" ? "manual" : "scan",
        sameNameConfirmed: identificacion.sameNameConfirmed,
      }
    );
  }

  // Ficha IA en segundo plano: el alta es el camino crítico en mobile y no debe
  // esperar a Gemini. Si falla, la ficha se genera al abrir el vino.
  {
    // require diferido: wineDescription -> wineAi -> gemini, y no queremos
    // sumar ese árbol al arranque del módulo.
    const { ensureDescription } = require("./wineDescription.service");
    void ensureDescription(savedWine).catch(() => {});
  }

  // `probado` y no `tasted`: el vino que cargaste como tomado afuera también
  // cuenta entre tus probados, que es exactamente lo que dice el perfil.
  await ajustarStats(userId, { winesCount: 1, tastedWines: probado ? 1 : 0 });

  await logChange(user, "create", savedWine._id, null, { name: savedWine.name, winery: savedWine.winery });

  // Misma forma que el camino de reposición, para que el llamador no tenga que
  // adivinar cuál de los dos ocurrió.
  await reenlazarMomentos(userId, payload.restauraDe, savedWine._id);
  return { wine: savedWine, merged: false, added: savedWine.quantity };
}

async function updateWine(userId, id, payload) {
  const wine = await Wine.findOne({ _id: id, userId });
  if (!wine) return null;

  const beforeSnapshot = { name: wine.name, winery: wine.winery };

  // La identidad ANTES de tocar nada. Es lo que hace falta para poder retirar la
  // contribución vieja del catálogo público si esta edición resulta ser una
  // corrección de identidad; ver más abajo.
  const identidadPrevia = {
    name: wine.name,
    winery: wine.winery,
    varietal: wine.varietal,
    region: wine.region,
    type: wine.type,
  };
  const eraConfiable = wine.identification?.verdict === "trusted";

  const {
    name,
    winery,
    line,
    vintage,
    region,
    varietal,
    notes,
    rating,
    tasted,
    favorite,
    quantity,
    status,
    type,
    lastConsumedAt,
    consumptionCount,
    cellarLocation,
    cellarShelf,
    drinkFrom,
    drinkUntil,
    price,
    currency,
    store,
    purchasedAt,
    image,
    precioUltimaCompra,
  } = payload;

  // La identidad del vino mira primero `line`: si era el mismo texto que el nombre, se corrige junto con él.
  const lineaCalcada = line === undefined && name !== undefined && wine.line && wine.line === wine.name;
  if (name !== undefined) wine.name = String(name).trim();
  if (lineaCalcada) wine.line = wine.name;
  if (winery !== undefined) wine.winery = String(winery).trim();
  if (line !== undefined) wine.line = String(line).trim();
  if (vintage !== undefined) wine.vintage = vintage ? parseInt(vintage) : null;
  if (region !== undefined) wine.region = String(region).trim();
  // Mismo vocabulario que en el alta: "Cabernet Sauvingon" escrito a mano se
  // arregla solo, y una uva que no reconocemos se guarda igual pero después
  // frena la publicación.
  if (varietal !== undefined) wine.varietal = canonicalVarietal(varietal).value;
  if (notes !== undefined) wine.notes = String(notes).trim();
  if (type !== undefined) wine.type = tipoValido(type, wine.type);
  if (rating !== undefined) wine.rating = parseInt(rating);
  if (favorite !== undefined) wine.favorite = favorite === true;
  // Editar la cantidad a mano fija un total, y los lotes se acomodan hacia
  // donde haga falta: si baja se descuenta FIFO (se vacía primero lo más viejo)
  // y si sube, la diferencia entra como lote de hoy.
  //
  // NO se hace sobre el documento: este update lee con `findOne` y escribe con
  // `save()`, y entre una cosa y la otra puede entrar un `adjustStock` (el «−»
  // de la fila). Si `quantity`/`lots` viajaran en el `save()`, la botella
  // recién tomada «volvía». El total se fija al final con el mismo pipeline
  // atómico del stock (`buildStockStages("set")`, que además normaliza los
  // lotes de un vino anterior a que existieran y sostiene quantity = suma de
  // remaining). Un valor inválido no se toca, y se acota como en lots.js.
  const cantidadFijada =
    quantity !== undefined && quantity !== null && quantity !== "" ? parseQuantity(quantity, null) : null;
  if (status !== undefined) wine.status = toWineStatus({ tasted: wine.tasted, quantity: cantidadFijada ?? wine.quantity, status });
  if (lastConsumedAt !== undefined) wine.lastConsumedAt = lastConsumedAt ? new Date(lastConsumedAt) : null;
  if (consumptionCount !== undefined) wine.consumptionCount = parseQuantity(consumptionCount, wine.consumptionCount || 0);

  if (cellarLocation !== undefined) wine.cellar = { ...wine.cellar, location: cellarLocation?.trim() || undefined };
  if (cellarShelf !== undefined) wine.cellar = { ...wine.cellar, shelf: cellarShelf?.trim() || undefined };
  if (drinkFrom !== undefined) wine.cellar = { ...wine.cellar, drinkFrom: drinkFrom ? parseInt(drinkFrom) : undefined };
  if (drinkUntil !== undefined) wine.cellar = { ...wine.cellar, drinkUntil: drinkUntil ? parseInt(drinkUntil) : undefined };
  // Lo que pagaste ANTES de tocarlo: hace falta para saber, después de
  // guardar, si esta edición sumó o cambió un precio y así avisarle al pool
  // comunitario. Sin esto, "Precio" en la ficha sólo aprendía en el alta: quien
  // cargaba el vino sin precio y lo completaba después —el camino más común,
  // porque en el escaneo no siempre se tiene el ticket a mano— nunca aportaba
  // nada, y su propio precio tampoco se le mostraba a él mismo.
  const precioAnterior = precioAportado(wine);
  if (price !== undefined) wine.purchase = { ...wine.purchase, price: price !== "" ? parseFloat(price) : undefined };
  if (currency !== undefined) wine.purchase = { ...wine.purchase, currency };
  if (store !== undefined) wine.purchase = { ...wine.purchase, store: store?.trim() || undefined };
  if (purchasedAt !== undefined) wine.purchase = { ...wine.purchase, purchasedAt: purchasedAt ? new Date(purchasedAt) : undefined };
  /**
   * La foto, ahora también al editar.
   *
   * Faltaba por completo: la foto sólo podía entrar al crear el vino, así que
   * quien cargó una botella sin foto —o con una mala— no tenía forma de
   * arreglarlo, ni para su ficha ni para el banco compartido. El banco sólo
   * podía aprender en el alta, y si en el alta no hubo foto, ese vino se
   * quedaba sin foto para siempre.
   *
   * Cadena vacía = borrar la foto y volver al dibujo de respaldo. `undefined` =
   * no se tocó (el formulario no la mandó).
   */
  let fotoNueva = "";
  if (image !== undefined) {
    const bruta = String(image || "").trim();
    if (!bruta) {
      wine.image = null;
      wine.imageSource = "local";
    } else if (esImagenAceptada(bruta)) {
      // Sólo se sube a Cloudinary lo que cambió: si vino la MISMA URL que ya
      // estaba guardada (el formulario reenvía la foto actual sin tocarla), no
      // hay nada que subir ni que aportar.
      if (bruta !== String(wine.image || "")) {
        fotoNueva = await imageStorage.store(bruta);
        wine.image = fotoNueva;
        wine.imageSource = "user-upload";
      }
    }
  }

  // `tasted` es un HECHO de tu historial —"este vino ya lo tomé alguna vez"— y
  // no toca el stock.
  //
  // Antes sí lo tocaba: marcar "probado" descontaba una botella y destildarlo la
  // devolvía. Eso mezclaba dos cosas distintas en un mismo botón y dejaba
  // lecturas raras en pantalla ("Probado ×2": ¿lo tomé o me quedan dos?), además
  // de no cubrir los casos obvios en los que probaste un vino que no era tuyo o
  // regalaste una botella sin abrirla.
  //
  // Abrir una botella es ahora su propia acción, con su propio botón, y viaja
  // por `adjustStock` (`PATCH /wines/:id/stock` con `markTasted`), que descuenta
  // y marca probado en un solo update atómico.
  if (tasted !== undefined) wine.tasted = tasted === true;

  // `status` se recalcula desde lo que quedó (probado + stock), salvo que el
  // payload haya pedido uno explícito —ya aplicado más arriba—.
  //
  // Antes se le pasaba el status GUARDADO, y como `toWineStatus` respeta
  // cualquier status que reciba, la línea no hacía nada: un vino marcado como
  // probado se quedaba para siempre en "stock" y las estadísticas del perfil lo
  // contaban del lado equivocado.
  if (status === undefined) {
    wine.status = toWineStatus({ tasted: wine.tasted, quantity: cantidadFijada ?? wine.quantity });
  }

  /**
   * ── LA CORRECCIÓN SE PROPAGA ──────────────────────────────────────────────
   *
   * Si esta edición cambió la IDENTIDAD del vino (nombre, bodega o uva), lo que
   * acaba de pasar es que una persona miró la botella y dijo que lo que teníamos
   * estaba mal. Es la mejor información que vamos a recibir sobre ese vino, y
   * hasta ahora se perdía entera: `updateWine` re-aportaba la foto al banco
   * compartido pero nunca la identidad, así que el catálogo público sólo
   * aprendía del error original y jamás de su corrección. Una fila equivocada se
   * quedaba publicada para siempre, sostenida por una carga que su propio autor
   * ya había desmentido.
   *
   * Son dos movimientos y hacen falta los dos: sacar a esta persona de la
   * identidad vieja (que puede quedarse sin nadie y desaparecer) y sumarla a la
   * nueva. La nueva entra como confiable porque alguien la escribió a mano
   * teniendo la botella delante, que es la señal más fuerte que maneja el
   * sistema.
   */
  const cambioIdentidad =
    identidadPrevia.name !== wine.name ||
    identidadPrevia.winery !== wine.winery ||
    identidadPrevia.varietal !== wine.varietal;

  if (cambioIdentidad) {
    const identPrevia = wine.identification?.toObject?.() || wine.identification || {};
    // La confirmación de "se llama igual que la bodega" sobrevive a la edición:
    // ya la respondió una vez y volver a marcarle el mismo aviso sería pedirle
    // que confirme dos veces lo mismo.
    const sameNameConfirmed = identPrevia.sameNameConfirmed === true;
    wine.identification = {
      ...identPrevia,
      verdict: "trusted",
      source: "manual",
      issues: checkCoherence({
        name: wine.name,
        line: wine.line,
        winery: wine.winery,
        varietal: wine.varietal,
        vintage: wine.vintage,
        region: wine.region,
        type: wine.type,
        sameNameConfirmed,
      }),
      capturedAt: new Date(),
    };
  }

  wine.updatedAt = new Date();
  // El hook de validación del modelo reescribe `lots`/`quantity` en memoria
  // (los deriva si faltan, los normaliza). Se valida ACÁ, se descartan esos
  // cambios y se guarda sin revalidar: `save()` sólo manda lo que se tocó, y
  // el stock no se toca desde una lectura vieja.
  await wine.validate();
  // `tasted` tampoco viaja en el `save()`: se cambia aparte, junto con su contador (`fijarProbado`).
  for (const ruta of wine.modifiedPaths()) {
    if (ruta === "quantity" || ruta === "lots" || ruta.startsWith("lots.") || ruta === "tasted") wine.unmarkModified(ruta);
  }
  let updatedWine = await wine.save({ validateBeforeSave: false });
  if (tasted !== undefined) await fijarProbado(userId, id, tasted === true);

  if (cantidadFijada !== null) {
    const conStock = await Wine.findOneAndUpdate(
      { _id: id, userId },
      buildStockStages("set", { $literal: Math.min(cantidadFijada, MAX_STOCK) }),
      { returnDocument: "after", updatePipeline: true }
    );
    if (conStock) updatedWine = conStock;
  }

  // El precio de una recompra vive en su lote. Se corrige ahí, con su propio update: `lots` no viaja en el `save()`.
  const recompra = precioUltimaCompra !== undefined ? loteDeLaUltimaCompra(updatedWine) : null;
  if (recompra) {
    const ruta = `lots.${recompra.i}`;
    const corregido = Number(precioUltimaCompra) || 0;
    const conPrecio = await Wine.findOneAndUpdate(
      { _id: id, userId, [`${ruta}.addedAt`]: recompra.addedAt },
      corregido > 0 ? { $set: { [`${ruta}.price`]: corregido } } : { $unset: { [`${ruta}.price`]: 1 } },
      { returnDocument: "after" }
    );
    if (conPrecio) updatedWine = conPrecio;
  }

  if (cambioIdentidad) {
    if (!isCuratedWine(identidadPrevia)) {
      await communityWines.retract(identidadPrevia, { userId, wasTrusted: eraConfiable });
    }
    if (!isCuratedWine(updatedWine)) {
      await communityWines.contribute(
        {
          name: updatedWine.name,
          winery: updatedWine.winery,
          region: updatedWine.region,
          varietal: updatedWine.varietal,
          type: updatedWine.type,
          image: updatedWine.image,
        },
        // Una corrección a mano vale como lectura confiable, salvo que lo que
        // quedó siga sin cerrar (sin nombre, nombre igual a la bodega): ahí no
        // corrigió, movió el problema.
        {
          userId,
          verdict: updatedWine.identification?.issues?.length ? "unverified" : "trusted",
          origin: "manual",
          sameNameConfirmed: updatedWine.identification?.sameNameConfirmed === true,
        }
      );
    }
  }

  // La foto nueva alimenta el banco compartido, igual que en el alta: es el
  // camino por el que el banco se llena con el uso, porque editar es cuando la
  // gente arregla lo que el escaneo no capturó.
  if (fotoNueva && !esNombreProvisorio(updatedWine)) {
    await wineImages.contribute({
      name: updatedWine.name,
      winery: updatedWine.winery,
      varietal: updatedWine.varietal,
      image: fotoNueva,
      userId,
    });
  }

  /**
   * ── EL PRECIO SIGUE AL VINO, EN LOS TRES SENTIDOS ─────────────────────────
   *
   * Tu aporte al promedio comunitario es TU muestra, y esta edición puede
   * hacerle tres cosas distintas:
   *
   * — Cambiar el número: se pisa tu muestra. Antes se sumaba una nueva y el pool
   *   te contaba dos veces, así que corregir un precio mal tipeado ensuciaba el
   *   promedio en vez de arreglarlo. Por eso la condición de "distinto del que
   *   había" ya no hace falta acá: `contribute` ignora solo el reaporte idéntico.
   * — Vaciarlo: se retira. Borrar lo que pagaste tiene que borrarlo de todos
   *   lados, no sólo de tu ficha.
   * — Cambiar la identidad del vino: el aporte se MUDA. La muestra vive bajo la
   *   clave nombre+uva+bodega, así que corregir la etiqueta sin esto dejaba tu
   *   precio colgado del vino equivocado —el que acabás de desmentir— y no
   *   aparecía nunca bajo el correcto. Mismo movimiento que hace el catálogo
   *   comunitario unas líneas más arriba: retirar de la vieja, aportar a la nueva.
   */
  if (cambioIdentidad && precioAnterior > 0) {
    await winePrices.retract({
      name: identidadPrevia.name,
      winery: identidadPrevia.winery,
      varietal: identidadPrevia.varietal,
      userId,
    });
  }

  const tocoElPrecio = price !== undefined || Boolean(recompra);
  const aporte = precioAportado(updatedWine);
  if (aporte > 0 && !esNombreProvisorio(updatedWine)) {
    if (tocoElPrecio || cambioIdentidad) {
      await winePrices.contribute({
        name: updatedWine.name,
        winery: updatedWine.winery,
        varietal: updatedWine.varietal,
        price: aporte,
        currency: updatedWine.purchase?.currency || "ARS",
        userId,
      });
    }
  } else if (tocoElPrecio && precioAnterior > 0) {
    await winePrices.retract({
      name: updatedWine.name,
      winery: updatedWine.winery,
      varietal: updatedWine.varietal,
      userId,
    });
  }

  const user = await User.findById(userId);
  await logChange(user, "update", updatedWine._id, beforeSnapshot, {
    name: updatedWine.name,
    winery: updatedWine.winery,
  });

  return updatedWine;
}

/**
 * Ajusta el stock de forma ATÓMICA.
 *
 * Antes era leer, sumar en Node y guardar. Dos toques rápidos en "+" salían
 * casi juntos, los dos leían quantity=1 y los dos escribían 2: una de las dos
 * botellas se perdía sin ningún error. Es el patrón clásico de lost update, y
 * en un teléfono —donde tocar dos veces seguido es lo normal— pasa de verdad.
 *
 * Ahora la suma la hace Mongo dentro del propio documento con un pipeline de
 * actualización, así que las dos operaciones se serializan y ninguna pisa a la
 * otra. Los lotes se mueven en ESE MISMO pipeline —y `quantity` sale de su
 * suma— para que nunca puedan quedar dos escrituras compitiendo por el stock,
 * ni `status` desincronizarse de la cantidad ya resuelta.
 *
 * Qué significa cada movimiento:
 *   delta > 0    → repusiste: lote nuevo, con fecha de hoy.
 *   delta < 0    → abriste botellas: FIFO, del lote más viejo que tenga stock.
 *   quantity = n → fijás el total: los lotes se acomodan hacia donde haga falta.
 *
 * `markTasted` es "abrí una botella" dicho entero: descuenta Y deja el vino
 * marcado como probado, con su fecha de consumo, en el MISMO update. Es una
 * sola operación porque es un solo hecho: si fueran dos llamadas, una podría
 * quedar a mitad de camino y el vino terminaría descontado pero sin registrar.
 * El "−" pelado no la usa: descontar no siempre es tomárselo (regalaste una
 * botella, corregís un número), y eso no debería mentir sobre tu historial.
 *
 * `undoOpen` deshace exactamente eso, y es lo que hace el "Deshacer" del aviso:
 * la botella vuelve al LOTE del que salió (no entra como compra de hoy, que
 * haría figurar recién llegado a un vino que tenés desde hace años), el contador
 * de consumos baja y `tasted` vuelve a como estaba —`wasTasted` dice a qué, para
 * no borrar un "probado" que ya era cierto antes de abrir esta botella—.
 */
/** Agrega una precondición al filtro. Van en `$and` + `$expr` para poder comparar contra el stock DE LOS LOTES. */
const exigir = (filtro, expr) => {
  filtro.$and = [...(filtro.$and || []), { $expr: expr }];
};

async function adjustStock(userId, id, cuerpo = {}, salida = {}) {
  const {
    delta,
    quantity,
    markTasted,
    undoOpen,
    undoRestock,
    undoQuit,
    wasTasted,
    consumosAntes,
    ultimaAntes,
    ultimaDespues,
    desdeStock,
    desdeConsumos,
    restockedAntes,
    precioAntes,
    lotes,
    price,
  } = cuerpo || {};

  const invalido = (mensaje) => Object.assign(new Error(mensaje), { codigo: "PARAMETROS_INVALIDOS" });
  // Abrir y deshacer son movimientos opuestos: combinarlos descuenta y devuelve a la vez y deja el contador torcido.
  if (markTasted === true && (undoOpen === true || undoQuit === true || undoRestock === true)) {
    throw invalido("No se puede abrir una botella y deshacer en el mismo pedido.");
  }
  const enteroNoNegativo = (v) => {
    const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : Number.NaN;
    return Number.isInteger(n) && n >= 0 && n <= MAX_STOCK ? n : undefined;
  };
  // El precio de ESTA compra (sólo al reponer). Uno que no es creíble se rechaza: guardar la botella y callar que el
  // precio se perdió es peor que no guardar.
  const conPrecio = price !== undefined && price !== null;
  if (conPrecio && !(typeof price === "number" && Number.isFinite(price) && price > 0 && price <= MAX_PRECIO)) {
    throw invalido("El precio no es válido.");
  }
  const desdeStockN = enteroNoNegativo(desdeStock);
  const desdeConsumosN = enteroNoNegativo(desdeConsumos);
  // Deshacer una corrección hacia abajo EXIGE decir desde qué stock: sin eso un reintento de red devuelve dos veces.
  if (undoQuit === true && desdeStockN === undefined) {
    throw invalido("Falta desdeStock: el stock que dejó la corrección que se quiere deshacer.");
  }

  // Precondiciones de las operaciones que dependen del estado actual. Van en el FILTRO del
  // update (no en un chequeo previo) para que se evalúen atómicamente con la escritura:
  // sin ellas, "abrir" un vino sin botellas sumaba un consumo de la nada, y un "deshacer"
  // sin consumo previo restaba uno que nunca existió.
  const filtro = { _id: id, userId };
  // Cada precondición con su mensaje: si el update no matchea se informa la que de verdad falla.
  const falla = [];
  const precondicion = (expr, mensaje) => {
    exigir(filtro, expr);
    falla.push({ cond: { $expr: expr }, mensaje });
  };
  // Un "no movimiento" igual pasa por el pipeline: normaliza los lotes de un
  // vino cargado antes de que existieran y recalcula status, que es justo lo
  // que hacía la versión anterior ante una entrada inválida.
  let stages = buildStockStages("consume", { $literal: 0 });
  let opAplicada = null;

  if (quantity !== undefined) {
    // Fijar un valor exacto es idempotente: no hay problema de concurrencia.
    // Si lo que llega no es un número válido NO se toca el stock: poner 0 ante
    // un dato inválido sería vaciar la cava por un error de tipeo.
    const parsed = parseInt(quantity, 10);
    if (Number.isFinite(parsed) && parsed >= 0) {
      const objetivo = Math.min(parsed, MAX_STOCK);
      stages = buildStockStages("set", { $literal: objetivo });
      // Subir el total agrega un lote: sólo si queda lugar. Bajar o dejar igual no lo necesita.
      precondicion({ $or: [{ $lte: [objetivo, CANTIDAD_EN_BASE] }, HAY_LUGAR_PARA_LOTE] }, "Este vino ya tiene el máximo de compras registradas.");
    }
  } else {
    const movimientoBruto = Number.parseInt(delta, 10);
    // Acotado como un lote: un delta absurdo no puede dejar un stock absurdo.
    const movimiento = Number.isFinite(movimientoBruto) ? Math.sign(movimientoBruto) * Math.min(Math.abs(movimientoBruto), MAX_STOCK) : movimientoBruto;
    if (Number.isFinite(movimiento) && movimiento !== 0) {
      // Deshacer devuelve la botella a su lote; reponer abre uno nuevo. Es la
      // diferencia entre "me equivoqué" y "compré más", y se nota en la ficha.
      // «Deshacer» de un «+» saca del ÚLTIMO lote (el recién agregado); un «−» común descuenta FIFO.
      // `undoQuit` es el «Deshacer» de CORREGIR hacia abajo («quitar sin tomarla»): la botella vuelve a su lote
      // como `undoOpen`, pero sin tocar el contador de consumos (nunca se contó uno).
      let entradas = movimiento > 0 && undoQuit === true ? lotesDeDevolucion(lotes) : null;
      // `lotes` dice DE DÓNDE sale lo que se devuelve, no CUÁNTO: si la suma no es lo pedido (`delta`) el detalle no
      // es de esta corrección y se descarta (cae al tope general). Así `lotes` nunca devuelve más que `delta`.
      if (entradas && entradas.reduce((t, e) => t + e.n, 0) !== Math.abs(movimiento)) entradas = null;
      const op =
        movimiento > 0
          ? undoQuit === true
            ? entradas
              ? "returnToLots"
              : "returnCapped"
            : undoOpen === true
              ? "return"
              : "restock"
          : undoRestock === true
            ? "unrestock"
            : "consume";
      opAplicada = op;
      const n = Math.abs(movimiento);
      // Deshacer una reposición sólo se puede si hay esas botellas para quitar; con `desdeStock` el stock tiene
      // que ser exactamente el que dejó la reposición (un reintento ya no lo encuentra).
      if (op === "unrestock") {
        if (desdeStockN !== undefined) precondicion({ $eq: [CANTIDAD_EN_BASE, desdeStockN] }, "Ya no se puede deshacer: el stock cambió desde entonces.");
        else precondicion({ $gte: [CANTIDAD_EN_BASE, n] }, "No hay botellas para deshacer esa reposición.");
      }
      // Deshacer una corrección hacia abajo sólo devuelve lo que SALIÓ: los lotes tienen que tener hueco para
      // todas las botellas (si no, se inventarían) y el stock tiene que seguir siendo el que dejó la corrección.
      if (op === "returnCapped" || op === "returnToLots") {
        const total = entradas ? entradas.reduce((t, e) => t + e.n, 0) : n;
        filtro.$expr = { $gte: [HUECO_DE_LOTES, total] };
        precondicion({ $eq: [CANTIDAD_EN_BASE, desdeStockN] }, "Ya no se puede deshacer: el stock cambió desde entonces.");
        falla.push({ cond: { $expr: filtro.$expr }, mensaje: "Ya no se puede deshacer: no hay lugar para devolver esas botellas." });
        stages = buildStockStages(op, { $literal: total }, { entradas });
      } else {
        // Deshacer una apertura con `desdeStock`: el stock sigue como lo dejó esa apertura.
        if (op === "return" && desdeStockN !== undefined) {
          precondicion({ $eq: [CANTIDAD_EN_BASE, desdeStockN] }, "Ya no se puede deshacer: el stock cambió desde entonces.");
        }
        // Reponer agrega un lote: con el tope de compras lleno no se agrega otro (409, no se escribe).
        if (op === "restock") {
          precondicion(HAY_LUGAR_PARA_LOTE, "Este vino ya tiene el máximo de compras registradas.");
        }
        stages = buildStockStages(op, { $literal: n }, op === "restock" && conPrecio ? { lote: { price: { $literal: price } } } : undefined);
      }
    }
  }

  // "Abrí una botella": el consumo queda registrado en el mismo paso. Va ANTES
  // de las etapas de stock a propósito, porque el `status` que calculan al final
  // se decide mirando `tasted`.
  const abriendo = markTasted === true;
  // `quitando` gana sobre `undoOpen`: es la misma devolución pero sin consumo que descontar.
  const deshaciendo = undoOpen === true && undoQuit !== true;
  // La fecha de la última toma antes de abrir o null. `undefined`: el cliente no la mandó, o no es creíble.
  const ultimaAntesFecha = fechaDelCliente(ultimaAntes);
  const ultimaAntesValida = ultimaAntesFecha instanceof Date ? { $literal: ultimaAntesFecha } : ultimaAntesFecha;
  // La fecha que dejó ESA toma: si otra toma posterior ya la cambió, deshacer ésta no puede pisarla.
  const ultimaDespuesFecha = fechaDelCliente(ultimaDespues);

  if (abriendo) {
    // Abrir exige tener las botellas que se abren: con el cliente desactualizado (otro
    // dispositivo ya las tomó) `consume` recortaba en silencio, el contador sumaba igual y el
    // «Deshacer» devolvía más de lo que salió.
    const aAbrir = Math.max(1, Math.min(Math.abs(Number.parseInt(delta, 10)) || 1, MAX_STOCK));
    precondicion({ $gte: [CANTIDAD_EN_BASE, aAbrir] }, "No te quedan botellas para abrir.");
    stages = [
      {
        $set: {
          tasted: true,
          lastConsumedAt: "$$NOW",
          consumptionCount: { $add: [{ $ifNull: ["$consumptionCount", 0] }, 1] },
        },
      },
      ...stages,
    ];
  } else if (deshaciendo) {
    // Sólo se deshace un consumo que existe; con `desdeConsumos`, exactamente el que dejó esa apertura (un
    // reintento de red, u otra apertura en el medio, ya no lo encuentra).
    filtro.consumptionCount = desdeConsumosN !== undefined && desdeConsumosN >= 1 ? desdeConsumosN : { $gte: 1 };
    falla.push({
      cond: { consumptionCount: filtro.consumptionCount },
      mensaje: desdeConsumosN !== undefined ? "Ya no se puede deshacer: el vino cambió desde entonces." : "No hay una apertura para deshacer.",
    });
    // El consumo nunca ocurrió: se descuenta del contador y `tasted` vuelve a
    // donde estaba. Si con esto el vino queda sin consumos, tampoco tiene una
    // "última vez que lo tomaste" que contar.
    const consumos = { $max: [0, { $subtract: [{ $ifNull: ["$consumptionCount", 0] }, 1] }] };
    stages = [
      {
        $set: {
          consumptionCount: consumos,
          // `consumosAntes` manda: un `wasTasted` que dejó de ser cierto (abriste A y B, deshiciste A y ahora B:
          // B vio «probado» por la toma de A) no puede dejar un vino probado SIN consumos.
          //   · ya estaba probado y tenía consumos: sigue probado mientras le quede alguno;
          //   · ya estaba probado sin consumos (a mano): sigue probado;
          //   · no lo estaba: sólo si quedan MÁS consumos que los de antes de abrir esta botella
          //     (un vino destildado puede conservar consumos viejos, así que «quedan consumos» no alcanza).
          // Sin `consumosAntes` (cliente viejo) manda `wasTasted`, como siempre.
          tasted: Number.isFinite(consumosAntes)
            ? wasTasted === true
              ? consumosAntes > 0
                ? { $gt: [consumos, 0] }
                : true
              : { $gt: [consumos, Math.max(0, consumosAntes)] }
            : wasTasted === true,
        },
      },
      {
        $set: {
          // Sin consumos no hay «última vez». Con consumos que quedan, `ultimaAntes` (la fecha que tenía el vino
          // ANTES de abrir) la devuelve a lo que era: si no, «este mes» seguía contando un vino que ya no tomaste.
          lastConsumedAt: {
            $cond: [
              { $eq: ["$consumptionCount", 0] },
              null,
              ultimaAntesValida === undefined
                ? "$lastConsumedAt"
                : ultimaDespuesFecha instanceof Date
                  ? // Sólo se restaura si la última toma sigue siendo la de ESTA apertura (deshacer fuera de orden).
                    { $cond: [{ $eq: ["$lastConsumedAt", { $literal: ultimaDespuesFecha }] }, ultimaAntesValida, "$lastConsumedAt"] }
                  : ultimaAntesValida,
            ],
          },
        },
      },
      ...stages,
    ];
  }

  // «Deshacer» una reposición también devuelve lo que ESA alta movió además de las botellas: la fecha de
  // «repuesto». Va en el mismo update: si el filtro no matchea, no se escribe nada.
  const restockedAntesFecha = undoRestock === true && opAplicada === "unrestock" ? fechaDelCliente(restockedAntes) : undefined;
  if (restockedAntesFecha !== undefined) {
    stages = [...stages, { $set: { restockedAt: restockedAntesFecha === null ? null : { $literal: restockedAntesFecha } } }];
  }

  // ── El estado de ANTES, del mismo update ────────────────────────────────────
  // Hace falta para el contador de probados del perfil y para decirle al cliente cuánto se movió de verdad, y el
  // pipeline sólo devuelve el posterior. Leerlo aparte y usarlo después es una carrera (dos aperturas en paralelo
  // contaban +2): se lee y el update lleva como condición que el vino siga como se lo leyó (`$expr`). Si otro
  // pedido se coló en el medio no matchea y se vuelve a leer; así lo que se lee es EXACTAMENTE lo que este update
  // cambió. Como último recurso (mucha contención) se aplica igual, sin informar ni tocar contadores.
  const leerAntes = async () => {
    try {
      return await Wine.findOne({ _id: id, userId }).select("tasted quantity consumptionCount lots purchase.price");
    } catch {
      return null; // informar es un extra: no puede tirar abajo el ajuste
    }
  };
  const conCas = (f, a) => {
    if (!a) return f;
    const cond = [];
    if (typeof a.tasted === "boolean") cond.push({ $eq: [{ $ifNull: ["$tasted", false] }, a.tasted] });
    const cantidad = cantidadDeAntes(a);
    if (Number.isFinite(cantidad)) cond.push({ $eq: [CANTIDAD_EN_BASE, cantidad] });
    if (Number.isFinite(a.consumptionCount)) cond.push({ $eq: [{ $ifNull: ["$consumptionCount", 0] }, a.consumptionCount] });
    if (cond.length === 0) return f;
    return { ...f, $and: [{ $expr: cond.length === 1 ? cond[0] : { $and: cond } }, ...(f.$and || [])] };
  };
  const MAX_INTENTOS = 3;
  let antes = null;
  let updated = null;
  for (let intento = 1; intento <= MAX_INTENTOS; intento += 1) {
    antes = intento < MAX_INTENTOS ? await leerAntes() : null;
    updated = await Wine.findOneAndUpdate(conCas(filtro, antes), stages, {
      returnDocument: "after",
      updatePipeline: true,
    });
    if (updated || !antes) break;
    // No matcheó: o cambió el estado en el medio (CAS) o falla una precondición. No se intenta adivinar cuál: se
    // reintenta, y el último intento va SIN la condición de estado, así que si todavía no matchea es una
    // precondición de verdad (se informa abajo con 409). Un vino que desapareció es un 404.
    const ahora = await leerAntes();
    if (!ahora) break;
  }

  // Sin resultado hay dos causas: el vino no es tuyo/no existe (404, devuelve null) o existe pero
  // la precondición no se cumple (409). Se distinguen con una lectura barata.
  if (!updated && falla.length && Object.keys(filtro).length > 2) {
    const existe = await Wine.exists({ _id: id, userId });
    if (existe) {
      let { mensaje } = falla[0];
      // Con varias, se prueba una por una cuál no se cumple (sólo pasa en el camino de error).
      for (const f of falla.length > 1 ? falla : []) {
        if (await Wine.exists({ _id: id, userId, ...f.cond })) continue;
        ({ mensaje } = f);
        break;
      }
      throw Object.assign(new Error(mensaje), { codigo: "CONFLICTO_DE_STOCK" });
    }
  }

  if (updated && antes && Number.isFinite(cantidadDeAntes(antes)) && Number.isFinite(updated.quantity)) {
    salida.antes = cantidadDeAntes(antes);
    salida.despues = updated.quantity;
    salida.aplicado = updated.quantity - salida.antes;
    // De qué lotes salieron las botellas: «Deshacer» las devuelve a ESOS lotes, no a los más nuevos.
    if (salida.aplicado < 0) {
      const detalle = lotesQuitados(antes.lots, updated.lots);
      if (detalle.length > 0) salida.lotes = detalle;
    }
  }

  // Atómico y con el cambio real (+1/−1): el estado de antes es el de ESTE update.
  const cambiaProbado = abriendo || deshaciendo;
  if (updated && cambiaProbado && antes && typeof antes.tasted === "boolean" && antes.tasted !== updated.tasted) {
    await ajustarStats(userId, { tastedWines: updated.tasted ? 1 : -1 });
  }

  // Reponer con precio: el aporte va por ESTE vino y se dice qué precio tenía antes, para que «Deshacer» lo devuelva.
  if (updated && opAplicada === "restock" && conPrecio && !esNombreProvisorio(updated)) {
    if (antes) salida.precioAntes = precioAportado(antes) || null;
    await winePrices.contribute({
      name: updated.name,
      winery: updated.winery,
      varietal: updated.varietal,
      price,
      currency: updated.purchase?.currency || "ARS",
      userId,
    });
  }

  // Deshacer una reposición con precio: la muestra del perfil vuelve a lo que era (o se retira si no había). Sólo
  // si ESTE pedido sacó botellas de verdad (si el filtro no matcheó no hay `updated`, y un reintento no saca nada).
  if (
    updated &&
    opAplicada === "unrestock" &&
    salida.aplicado < 0 &&
    precioAntes !== undefined &&
    !esNombreProvisorio(updated)
  ) {
    const ref = { name: updated.name, winery: updated.winery, varietal: updated.varietal, userId };
    if (precioAntes === null) await winePrices.retract(ref);
    else if (typeof precioAntes === "number" && Number.isFinite(precioAntes) && precioAntes > 0 && precioAntes <= MAX_PRECIO) {
      await winePrices.contribute({ ...ref, price: precioAntes, currency: updated.purchase?.currency || "ARS" });
    }
  }

  return updated;
}

async function getMoments(userId, id) {
  const wine = await Wine.findOne({ _id: id, userId });
  if (!wine) return null;

  const moments = await WineMoment.find({ wineId: wine._id, userId }).sort({ consumedAt: -1 });
  return moments;
}

/**
 * Todos tus momentos, de todos tus vinos, del más nuevo al más viejo.
 *
 * Es el diario: hasta ahora los momentos existían pero sólo se podían ver vino
 * por vino, así que la pregunta natural —"¿qué tomé este año, con quién?"— no
 * tenía respuesta en ninguna pantalla. Cada uno viaja con el vino al que
 * pertenece (nombre, bodega, foto) para poder mostrarlo y linkearlo sin pedir
 * un vino por fila.
 *
 * Privado por definición: filtra por `userId` y no hay ninguna ruta que
 * devuelva los momentos de otra persona.
 */
async function getAllMoments(userId, { limit = 100 } = {}) {
  const moments = await WineMoment.find({ userId })
    .sort({ consumedAt: -1 })
    .limit(Math.min(Number(limit) || 100, 300))
    .lean();

  if (moments.length === 0) return [];

  const wineIds = [...new Set(moments.map((m) => String(m.wineId)))];
  const wines = await Wine.find({ _id: { $in: wineIds }, userId })
    .select("name winery varietal type image")
    .lean();
  const byId = new Map(wines.map((w) => [String(w._id), w]));

  return moments.map((m) => {
    const actual = byId.get(String(m.wineId)) || null;
    // El vino puede haber sido eliminado de la bodega. El momento sigue siendo
    // tuyo y ahora además se sigue LEYENDO: cae al snapshot que se guardó cuando
    // lo escribiste. `enBodega` es lo que le dice a la pantalla si puede linkear
    // a la ficha o si el vino ya no está.
    const snapshot = m.wineSnapshot;
    const respaldo =
      snapshot?.name || snapshot?.winery
        ? { ...snapshot, _id: null }
        : null;

    return { ...m, wine: actual || respaldo, enBodega: Boolean(actual) };
  });
}

// Dos tomas a menos de 12 horas son la misma ocasión (la cena, no dos veces).
const MISMA_OCASION_MS = 12 * 60 * 60 * 1000;

/** Texto libre recortado: sin espacios de los bordes y con un largo máximo. */
const acotar = (valor, max) => String(valor || "").trim().slice(0, max);

async function addMoment(userId, id, body) {
  const wine = await Wine.findOne({ _id: id, userId });
  if (!wine) return null;

  // Hasta 2 fotos: las subimos a Cloudinary (o base64 si no está configurado).
  const rawPhotos = Array.isArray(body.photos) ? body.photos.slice(0, 2) : [];
  const photos = [];
  for (const p of rawPhotos) {
    const value = String(p || "").trim();
    if (!esImagenAceptada(value)) continue;
    photos.push(await imageStorage.store(value, { folder: "rincones/moments" }));
  }

  const consumedAt = body.consumedAt ? new Date(body.consumedAt) : new Date();
  const wasTasted = wine.tasted;
  // Un momento cuenta una toma NUEVA sólo si no es de la misma ocasión que la
  // última. Abrir una botella ya suma una toma; si además la persona cuenta el
  // momento de esa misma copa, no es otra vez que lo tomó: antes la fila pasaba a
  // decir «Tomado 2 veces» tras una sola botella abierta.
  const ultima = wine.lastConsumedAt ? new Date(wine.lastConsumedAt).getTime() : null;
  const esLaMismaOcasion =
    wasTasted === true && ultima !== null && Math.abs(consumedAt.getTime() - ultima) < MISMA_OCASION_MS;

  const moment = await WineMoment.create({
    userId,
    wineId: wine._id,
    // Qué vino era, escrito acá y ahora. Ver el comentario del modelo: es lo que
    // hace que borrar el vino de la bodega no deje el recuerdo sin nombre.
    wineSnapshot: {
      name: wine.name || "",
      winery: wine.winery || "",
      varietal: wine.varietal || "",
      type: wine.type || "",
      image: wine.image || "",
    },
    consumedAt,
    sumoToma: !esLaMismaOcasion,
    marcoProbado: wasTasted !== true,
    // Acotados: el momento es texto libre y no tenía tope (megabytes por request).
    occasion: acotar(body.occasion, 120),
    companions: acotar(body.companions, 200),
    place: acotar(body.place, 120),
    emotion: acotar(body.emotion, 60),
    foodPairing: acotar(body.foodPairing, 200),
    notes: acotar(body.notes, 4000),
    rating: body.rating !== undefined ? Number(body.rating) : wine.rating,
    photos,
    tags: Array.isArray(body.tags) ? body.tags.filter(Boolean).slice(0, 10).map((t) => acotar(t, 40)) : [],
  });

  if (!esLaMismaOcasion) wine.consumptionCount = Number(wine.consumptionCount || 0) + 1;
  if (ultima === null || new Date(moment.consumedAt).getTime() > ultima) {
    wine.lastConsumedAt = moment.consumedAt;
  }
  wine.tasted = true;
  wine.status = toWineStatus({ tasted: true, quantity: wine.quantity, status: wine.status });
  wine.unmarkModified("tasted");
  await wine.save();
  if (!wasTasted) await fijarProbado(userId, wine._id, true);

  return moment;
}

const ID_VALIDO = /^[0-9a-fA-F]{24}$/;
const CAMPOS_DEL_MOMENTO = { occasion: 120, companions: 200, place: 120, emotion: 60, foodPairing: 200, notes: 4000 };

/**
 * Borra de Cloudinary las fotos que un momento dejó de usar. Sólo las que se subieron como foto de momento y que
 * ningún otro momento referencia: una URL nuestra se acepta tal cual al guardar, así que podría ser compartida.
 * Mejor esfuerzo: una foto huérfana no puede hacer fallar la edición ni el borrado.
 */
async function borrarFotosSinUso(fotos = []) {
  try {
    const propias = fotos.filter((url) => imageStorage.publicIdDeUrl(url).startsWith("rincones/moments/"));
    const sinUso = [];
    for (const url of propias) {
      if (!(await WineMoment.exists({ photos: url }))) sinUso.push(url);
    }
    if (sinUso.length) await imageStorage.eliminarImagenes(sinUso);
  } catch {
    // Best-effort.
  }
}

/**
 * Editar un momento. Sólo texto y fotos: la fecha no se toca, que es de la que dependen las tomas del vino.
 * El `userId` va en el filtro: un id ajeno es «no existe».
 */
async function updateMoment(userId, momentId, body = {}) {
  if (!ID_VALIDO.test(String(momentId))) return null;
  const moment = await WineMoment.findOne({ _id: momentId, userId });
  if (!moment) return null;

  const cambios = {};
  for (const [campo, max] of Object.entries(CAMPOS_DEL_MOMENTO)) {
    if (body[campo] !== undefined) cambios[campo] = acotar(body[campo], max);
  }

  const anteriores = [...(moment.photos || [])];
  let fotos = anteriores;
  const pedidas = Array.isArray(body.photos)
    ? body.photos.slice(0, 2).map((p) => String(p || "").trim()).filter((p) => anteriores.includes(p) || esImagenAceptada(p))
    : null;

  // Se valida ANTES de subir nada: un momento que quedaría vacío no gasta una subida.
  const quedaTexto = Object.keys(CAMPOS_DEL_MOMENTO).some((c) => (cambios[c] ?? moment[c]));
  if (!quedaTexto && !(pedidas ?? anteriores).length) {
    throw Object.assign(new Error("Un momento necesita al menos un dato o una foto."), { codigo: "MOMENTO_VACIO" });
  }

  if (pedidas) {
    fotos = [];
    for (const p of pedidas) {
      fotos.push(anteriores.includes(p) ? p : await imageStorage.store(p, { folder: "rincones/moments" }));
    }
    cambios.photos = fotos;
  }

  Object.assign(moment, cambios, { updatedAt: new Date() });
  await moment.save();
  await borrarFotosSinUso(anteriores.filter((url) => !fotos.includes(url)));
  return moment;
}

/**
 * Lo que un momento le había sumado al vino, al borrarlo.
 *
 * Criterio: sólo se devuelve lo que ESE momento puso (`sumoToma`). Si queda otro momento de la misma ocasión, la
 * toma sigue contada y pasa a ser de él. «Probado» se desmarca sólo si lo marcó este momento y no queda ni una toma
 * ni otro momento que lo sostenga. Ante la duda no se resta: perder historial es peor que contar una de más.
 */
async function revertirToma(userId, moment) {
  const wine = await Wine.findOne({ _id: moment.wineId, userId });
  if (!wine) return;

  const otros = await WineMoment.find({ wineId: wine._id, userId }).sort({ consumedAt: -1 });
  const cuando = new Date(moment.consumedAt).getTime();
  const heredero = otros.find(
    (o) => !o.sumoToma && Math.abs(new Date(o.consumedAt).getTime() - cuando) < MISMA_OCASION_MS
  );
  if (heredero) {
    await WineMoment.updateOne(
      { _id: heredero._id, userId },
      { $set: { sumoToma: true, marcoProbado: moment.marcoProbado === true } }
    );
    return;
  }

  const quedan = Math.max(0, Number(wine.consumptionCount || 0) - 1);
  wine.consumptionCount = quedan;
  if (wine.lastConsumedAt && new Date(wine.lastConsumedAt).getTime() === cuando) {
    wine.lastConsumedAt = otros[0]?.consumedAt ?? null;
  }
  const desmarca = moment.marcoProbado === true && wine.tasted === true && quedan === 0 && otros.length === 0;
  if (desmarca) {
    wine.tasted = false;
    wine.lastConsumedAt = null;
  }
  await wine.save();
  if (desmarca) await ajustarStats(userId, { tastedWines: -1 });
}

/** Borrar un momento. El borrado es atómico: dos toques no descuentan la toma dos veces. */
async function deleteMoment(userId, momentId) {
  if (!ID_VALIDO.test(String(momentId))) return null;
  const moment = await WineMoment.findOneAndDelete({ _id: momentId, userId });
  if (!moment) return null;
  if (moment.sumoToma) await revertirToma(userId, moment);
  await borrarFotosSinUso(moment.photos || []);
  return true;
}

async function getSpendingStats(userId) {
  const ObjectId = mongoose.Types.ObjectId;
  const userObjectId = new ObjectId(userId);

  const agg = await Wine.aggregate([
    { $match: { userId: userObjectId, "purchase.price": { $exists: true, $gt: 0 } } },
    {
      $facet: {
        total: [
          { $group: { _id: null, totalSpent: { $sum: "$purchase.price" }, count: { $sum: 1 } } },
        ],
        byMonth: [
          { $match: { "purchase.purchasedAt": { $exists: true } } },
          {
            $group: {
              _id: {
                year:  { $year: "$purchase.purchasedAt" },
                month: { $month: "$purchase.purchasedAt" },
              },
              total: { $sum: "$purchase.price" },
              count: { $sum: 1 },
            },
          },
          { $sort: { "_id.year": -1, "_id.month": -1 } },
          { $limit: 12 },
        ],
        byType: [
          {
            $group: {
              _id: "$type",
              avgPrice: { $avg: "$purchase.price" },
              count:    { $sum: 1 },
            },
          },
          { $sort: { avgPrice: -1 } },
        ],
        bestValue: [
          { $match: { rating: { $gt: 0 } } },
          {
            $addFields: {
              valueScore: { $divide: ["$rating", { $add: ["$purchase.price", 1] }] },
            },
          },
          { $sort: { valueScore: -1 } },
          { $limit: 1 },
          { $project: { name: 1, winery: 1, rating: 1, "purchase.price": 1 } },
        ],
      },
    },
  ]).exec();

  const out = agg && agg[0] ? agg[0] : {};
  const totalRow = out.total && out.total[0];

  return {
    totalSpent:    totalRow ? totalRow.totalSpent : 0,
    winesWithPrice: totalRow ? totalRow.count : 0,
    byMonth: (out.byMonth || []).map((r) => ({
      year:  r._id.year,
      month: r._id.month,
      total: r.total,
      count: r.count,
    })),
    avgPriceByType: (out.byType || []).map((r) => ({
      type:     r._id || "unknown",
      avgPrice: Math.round(r.avgPrice),
      count:    r.count,
    })),
    bestValueWine: out.bestValue && out.bestValue[0] ? out.bestValue[0] : null,
  };
}

const FOOD_PAIRINGS = {
  asado:    { types: ["red"],                       varietals: ["Malbec", "Cabernet Sauvignon", "Syrah", "Bonarda", "Tannat", "Petit Verdot"] },
  carne:    { types: ["red"],                       varietals: ["Malbec", "Cabernet Sauvignon", "Syrah", "Tannat", "Petit Verdot"] },
  pollo:    { types: ["white", "red"],              varietals: ["Chardonnay", "Pinot Noir", "Torrontés", "Viognier"] },
  pasta:    { types: ["red", "white"],              varietals: ["Merlot", "Bonarda", "Chardonnay", "Pinot Noir", "Sangiovese"] },
  pizza:    { types: ["red"],                       varietals: ["Bonarda", "Sangiovese", "Malbec", "Tempranillo"] },
  pescado:  { types: ["white", "sparkling"],        varietals: ["Sauvignon Blanc", "Torrontés", "Chardonnay", "Pinot Grigio", "Viognier"] },
  mariscos: { types: ["white", "sparkling"],        varietals: ["Sauvignon Blanc", "Chardonnay", "Pinot Grigio", "Albariño"] },
  picada:   { types: ["red", "white"],              varietals: ["Malbec", "Bonarda", "Torrontés", "Chardonnay"] },
  queso:    { types: ["red", "white", "fortified"], varietals: ["Malbec", "Chardonnay", "Sémillon", "Gewürztraminer"] },
  ensalada: { types: ["white", "rosé", "sparkling"],varietals: ["Sauvignon Blanc", "Torrontés", "Pinot Grigio"] },
  postre:   { types: ["sparkling", "fortified"],    varietals: ["Torrontés", "Gewürztraminer", "Chenin Blanc", "Moscato"] },
  solo:     { types: [],                            varietals: [] },
};

function daysSince(date) {
  return (Date.now() - new Date(date).getTime()) / (1000 * 60 * 60 * 24);
}

function scoreWine(wine, context) {
  let score = 0;
  const reasons = [];

  // Rating del usuario (máx 30)
  if (wine.rating > 0) {
    score += wine.rating * 6;
    reasons.push(`${wine.rating}★`);
  }

  // Favorito
  if (wine.favorite) {
    score += 10;
    reasons.push("Favorito");
  }

  const pairing = context.food ? FOOD_PAIRINGS[context.food] : null;

  // Maridaje — tipo y varietal. Suman puntaje (son la regla que más pesa) pero
  // NO hablan, y es a propósito: el maridaje es la condición para entrar a esta
  // lista, así que se cumple en todos los que la ves. "Va con una carne" abajo
  // de cada uno de los cinco resultados de "carne" no informa nada — se lee como
  // relleno justamente porque lo es. La razón sólo vale si distingue a este vino
  // de los otros de la lista.
  if (pairing && pairing.types.length > 0 && pairing.types.includes(wine.type)) {
    score += 20;
  }

  if (pairing && wine.varietal) {
    const match = pairing.varietals.some((v) =>
      wine.varietal.toLowerCase().includes(v.toLowerCase())
    );
    if (match) score += 15;
  }

  // Las ganas con las que estás. Pesan más que tu gusto personal a propósito:
  // ver PESO_GANAS arriba. La comida sigue siendo el driver principal —esa es un
  // veto, no un puntaje— y esto ordena adentro de lo que ella permite.
  const m = context.mood;
  if (m === "liviano" && ["white", "sparkling", "rosé"].includes(wine.type)) {
    score += PESO_GANAS;
    reasons.push("Liviano, como pediste");
  }
  if (m === "cuerpo" && ["red", "fortified"].includes(wine.type)) {
    score += PESO_GANAS;
    reasons.push("Con el cuerpo que buscabas");
  }
  if (m === "festivo" && wine.type === "sparkling") {
    score += PESO_GANAS;
    reasons.push("Para brindar");
  }

  // Novedad — bonus si nunca fue probado. Se dice sólo si no hay un motivo
  // mejor: es el más débil de todos y no debería tapar al maridaje.
  if (!wine.tasted) {
    score += 5;
    if (reasons.length === 0) reasons.push("Todavía no lo abriste");
  }

  // Penalización por consumo reciente
  if (wine.lastConsumedAt && daysSince(wine.lastConsumedAt) < 7) score -= 10;

  // Ventana óptima
  const cellar = getCellarStatus(wine);
  if (cellar.status === "peak") {
    score += 10;
    reasons.push("Está en su punto");
  }

  return { score, reasons };
}

/**
 * ¿Este vino puede ser una respuesta para esta comida?
 *
 * El puntaje solo no alcanzaba: un tinto de 5★ suma 30 puntos por rating y 10
 * por favorito, así que le ganaba a cualquier regla de maridaje y aparecía
 * recomendado para pescado. Un Malbec no es una respuesta a "¿qué tomo con
 * pescado?" por mucho que te guste, y ofrecerlo hace quedar mal al Sommelier.
 *
 * Es un veto, no una penalización: si la comida define tipos, el vino tiene que
 * ser de alguno de ellos. Los vinos sin tipo conocido pasan (no sabemos que
 * estén mal), y "sin comida" no filtra nada.
 */
function fitsFood(wine, context) {
  const pairing = context.food ? FOOD_PAIRINGS[context.food] : null;
  if (!pairing || pairing.types.length === 0) return true;
  if (!wine.type || wine.type === "unknown") return true;
  return pairing.types.includes(wine.type);
}

/**
 * ── LO QUE PEDISTE MANDA SOBRE LO QUE TE GUSTA ──────────────────────────────
 *
 * Cuánto vale acertarle a las ganas (`context.mood`). Es más que el máximo que
 * puede sumar el gusto personal (30 por puntaje + 10 por favorito) y ésa es
 * exactamente la razón del número: pedir "algo liviano" tiene que ganarle al
 * Malbec de 5★. Valía 12, y con eso el pedido perdía siempre: la respuesta era
 * el tinto preferido, con el motivo "5★ · Favorito" — la app contestando otra
 * cosa de la que se le preguntó.
 *
 * ── DÓNDE SE ELIGE ESTO HOY: EN NINGÚN LADO ────────────────────────────────
 * El eje se llegó a exponer en el Sommelier como una segunda fila de chips y se
 * sacó al verlo en pantalla: entre las categorías de comida y las ganas, la
 * pantalla pedía dos decisiones antes de contestar una sola pregunta, y lo que
 * de verdad usa la gente es escribir el plato. El servicio lo sigue soportando y
 * `suggestWines.test.js` fija cómo debe comportarse; si algún día vuelve —un
 * "¿algo liviano?" en la home, por ejemplo— el peso ya está bien puesto.
 *
 * ── Y POR QUÉ NO ES UN VETO, COMO LA COMIDA ─────────────────────────────────
 * Porque las ganas no son una regla de maridaje, son una intención. Un tinto con
 * pescado está mal y punto; en cambio "con cuerpo" no excluye a un blanco —un
 * Chardonnay con madera es un blanco con cuerpo— y vetar por tipo dejaría afuera
 * botellas que sí son la respuesta. Además, dos pedidos que se contradicen
 * ("con cuerpo" + pescado) vaciarían la pantalla en vez de contestar lo mejor
 * posible dentro de lo que sí manda, que es la comida.
 */
const PESO_GANAS = 45;

async function suggestWines(userId, context = {}) {
  const all = await Wine.find({ userId, quantity: { $gt: 0 } }).select("-rawText");
  const wines = all.filter((w) => fitsFood(w, context));

  const scored = wines
    .map((wine) => {
      const { score, reasons } = scoreWine(wine, context);
      return { wine, score, reasons };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 5);

  return scored.map(({ wine, score, reasons }) => ({
    ...wine.toObject(),
    matchScore: score,
    // Vacío cuando no hay nada propio que decir. Antes caía en "Disponible en tu
    // bodega" —después "Lo tenés a mano"—, que es una frase para no dejar el
    // renglón vacío: está en la lista de tu bodega, ya se sabe que lo tenés.
    matchReason: reasons.join(" · "),
  }));
}

/**
 * Los vinos con botellas que están dentro de su ventana de guarda.
 *
 * Devuelve el vino y nada más. Antes le pegaba un `cellarStatus` que NADIE leía:
 * el cliente lo descartaba y recalculaba la ventana con su propia redacción (ver
 * el comentario en services/cellar.service.js sobre por qué se separaron), así
 * que era un objeto de más por vino en cada carga de la home.
 *
 * `-description` sale por lo mismo que en la lista de la bodega: la tarjeta de
 * "Listos para abrir" muestra nombre, bodega, foto y cantidad, y la ficha de IA
 * es lo más pesado que guarda un vino.
 */
async function getCellarReady(userId) {
  const wines = await Wine.find({ userId, quantity: { $gt: 0 } })
    .select("-rawText -description")
    .lean();
  return wineImages.conFotoConfiable(wines.filter((w) => getCellarStatus(w).status === "peak"));
}

/**
 * Cuántos momentos tiene este vino. Lo pide la ficha ANTES de borrar, para poder
 * decir qué se va y qué se queda en vez de preguntar "¿estás seguro?" a secas.
 */
async function countMoments(userId, id) {
  return WineMoment.countDocuments({ userId, wineId: id });
}

/**
 * Lo que hay que hacer con cada vino ANTES de borrarlo, sea uno solo (`deleteWine`)
 * o muchos (`bulkAction("delete")`): una sola implementación para que los dos
 * caminos no se desfasen. Necesita de cada vino: _id, name, winery, varietal, type,
 * image y purchase.price.
 */
async function prepararBorrado(userId, vinos) {
  // Por tandas de PARALELO_BORRADO y no uno tras otro: con 200 vinos eran hasta
  // 400 viajes en serie. Tandas y no todo junto para no abrir 200 consultas a
  // la vez. Cada vino es independiente y retirar el mismo precio dos veces es
  // idempotente, así que el resultado es el mismo.
  for (let i = 0; i < vinos.length; i += PARALELO_BORRADO) {
    await Promise.all(vinos.slice(i, i + PARALELO_BORRADO).map((wine) => prepararUnVino(userId, wine)));
  }
}

const PARALELO_BORRADO = 10;

async function prepararUnVino(userId, wine) {
  {
    /**
     * Los momentos NO se borran: son tu diario, no un detalle del inventario.
     *
     * Lo que sí hay que hacer es dejarlos legibles antes de perder el vino. Los
     * momentos escritos desde que existe `wineSnapshot` ya lo traen; los
     * anteriores no, y son justamente los que quedarían sin nombre. Se completan
     * acá, que es el último instante en que todavía sabemos qué vino era.
     */
    await WineMoment.updateMany(
      {
        userId,
        wineId: wine._id,
        $or: [{ "wineSnapshot.name": { $in: [null, ""] } }, { wineSnapshot: { $exists: false } }],
      },
      {
        $set: {
          wineSnapshot: {
            name: wine.name || "",
            winery: wine.winery || "",
            varietal: wine.varietal || "",
            type: wine.type || "",
            image: wine.image || "",
          },
        },
      }
    ).catch(() => {});

    /**
     * El catálogo público NO se toca acá, y es una decisión, no un olvido.
     *
     * Borrar un vino de tu bodega significa "ya no lo tengo", no "esto que cargué
     * estaba mal". Son dos cosas distintas y sólo la segunda desmiente un dato: por
     * eso `updateWine` sí retira la contribución vieja cuando corregís la identidad,
     * y esto no retira nada. Un vino que existe sigue existiendo aunque vos te lo
     * hayas terminado.
     */

    /**
     * El PRECIO sí se retira, y no contradice lo de arriba.
     *
     * Son dos pools con dos preguntas distintas. El catálogo contesta "¿este vino
     * existe?", y eso no deja de ser cierto porque te lo hayas tomado. El promedio
     * contesta "¿cuánto lo paga la gente?", y ahí tu muestra es un dato tuyo
     * pegado a un vino que ya no está en tu bodega: sin nada que la sostenga ni
     * forma de corregirla, envejece sola dentro de un promedio que nadie puede
     * arreglar. Se va con el vino.
     */
    if (precioAportado(wine) > 0) {
      await winePrices.retract({
        name: wine.name,
        winery: wine.winery,
        varietal: wine.varietal,
        userId,
      });
    }
  }
}

async function deleteWine(userId, id) {
  const wine = await Wine.findOne({ _id: id, userId });
  if (!wine) return null;

  await prepararBorrado(userId, [wine]);

  const user = await User.findById(userId);
  // Se descuenta SÓLO lo que el borrado borró de verdad: si otro dispositivo ya lo había sacado entre la lectura
  // y acá, `deletedCount` es 0 y el contador no baja dos veces.
  const { deletedCount } = (await Wine.deleteOne({ _id: id, userId })) || {};
  if (!deletedCount) return null;
  await ajustarStats(userId, { winesCount: -deletedCount, tastedWines: wine.tasted ? -1 : 0 });
  await logChange(user, "delete", wine._id, { name: wine.name, winery: wine.winery }, null);
  return true;
}

/**
 * Cuántos vinos acepta una operación en lote.
 *
 * Es el techo de "seleccionar todo" en una bodega grande. Con más que esto la
 * petición empieza a durar lo suficiente como para que alguien la cancele a la
 * mitad, y una selección tan grande casi siempre es un error de dedo que conviene
 * frenar antes de borrar media colección.
 */
const MAX_EN_LOTE = 200;

/** Qué se puede hacer sobre varios vinos a la vez, y qué escribe cada cosa. */
const ACCIONES_EN_LOTE = {
  tasted: { $set: { tasted: true } },
  untasted: { $set: { tasted: false } },
  favorite: { $set: { favorite: true } },
  unfavorite: { $set: { favorite: false } },
};

/**
 * Aplica una acción a varios vinos de una.
 *
 * ── POR QUÉ UN ENDPOINT Y NO UN FOR EN EL NAVEGADOR ─────────────────────────
 * Porque marcar treinta vinos serían treinta peticiones que llegan en cualquier
 * orden, cada una con su chance de fallar: la pantalla queda a mitad de camino y
 * el usuario no tiene forma de saber cuáles entraron. Acá es una escritura, y el
 * número que vuelve es el que se le muestra.
 *
 * El `userId` va en el filtro de la consulta, no se verifica antes: es lo que
 * hace imposible tocar el vino de otro mandando su id en la lista, incluso si
 * alguien arma la petición a mano.
 */
async function bulkAction(userId, ids, action) {
  const validos = [...new Set((Array.isArray(ids) ? ids : []).map(String))].filter((id) =>
    mongoose.Types.ObjectId.isValid(id)
  );
  const limpios = validos.slice(0, MAX_EN_LOTE);
  // Cuántos quedaron afuera por el tope: el cliente tiene que saber que NO se
  // tocaron (y quitar de la pantalla sólo los de `ids`).
  const omitidos = validos.length - limpios.length;

  if (limpios.length === 0) return { affected: 0, ids: [], ...(action === "delete" ? { inexistentes: [] } : {}), omitidos };

  const filtro = { _id: { $in: limpios }, userId };

  if (action === "delete") {
    // Se leen antes de borrar: hacen falta para las estadísticas del usuario y
    // para dejar en la auditoría qué era cada uno, que después no se puede saber.
    const vinos = await Wine.find(filtro)
      .select("_id name winery varietal type image tasted purchase.price lots.price lots.addedAt")
      .lean();
    // Los pedidos que ya no existen (borrados en otro dispositivo) también vuelven: ver `inexistentes` abajo.
    if (vinos.length === 0) return { affected: 0, ids: limpios, inexistentes: limpios, omitidos };

    // Lo mismo que hace deleteWine: momentos legibles y precio comunitario retirado.
    await prepararBorrado(userId, vinos);

    const { deletedCount } = await Wine.deleteMany(filtro);

    // Lo descontado es lo que se borró de verdad (`deletedCount`), no lo que `find` había visto: si algo se
    // borró en el medio, los probados no pueden pasar de eso.
    const probados = Math.min(vinos.filter((w) => w.tasted).length, deletedCount);
    await ajustarStats(userId, { winesCount: -deletedCount, tastedWines: -probados });

    const user = await User.findById(userId);
    if (user) {
      // Un `insertMany` y no un `logChange` por vino: hasta MAX_EN_LOTE (200)
      // vinos son hasta 200 viajes secuenciales a la base, uno esperando al
      // anterior, sólo para dejar el rastro de auditoría — el borrado en sí ya
      // había pasado. `ordered: false` para que un documento que fallara la
      // validación no le impida entrar al resto, mismo espíritu "mejor
      // esfuerzo" que ya tenía `logChange` con su try/catch.
      try {
        await ChangeLog.insertMany(
          vinos.map((w) => ({
            entityType: "wine",
            entityId: w._id,
            action: "delete",
            actor: { userId: user._id, email: user.email, role: user.role },
            before: { name: w.name, winery: w.winery },
            after: null,
          })),
          { ordered: false }
        );
      } catch {
        // la auditoría nunca debe romper la operación principal
      }
    }
    // `ids` = lo que el cliente tiene que QUITAR de pantalla: los que se borraron ahora MÁS los pedidos que ya no
    // existían (borrados desde otro dispositivo), que si no quedaban de fantasma en la lista. `inexistentes` es
    // esa segunda parte sola, por si la UI quiere distinguirla. `affected` sigue siendo lo que se borró acá.
    const borrados = vinos.map((w) => String(w._id));
    const hallados = new Set(borrados);
    const inexistentes = limpios.filter((id) => !hallados.has(id.toLowerCase()));
    return { affected: deletedCount, ids: [...borrados, ...inexistentes], inexistentes, omitidos };
  }

  const update = ACCIONES_EN_LOTE[action];
  if (!update) return null;

  const { modifiedCount } = await Wine.updateMany(filtro, update);

  // `tastedWines` se recalcula contando, en vez de sumar y restar: en un lote no
  // se sabe cuántos de los seleccionados ya estaban marcados, y una cuenta
  // incremental sobre datos que no se leyeron es exactamente cómo un contador
  // empieza a mentir sin que falle nada.
  if (action === "tasted" || action === "untasted") {
    const user = await User.findById(userId);
    if (user) {
      user.stats.tastedWines = await Wine.countDocuments({ userId, tasted: true });
      await user.save();
    }
  }

  // `ids`: los que entraron en el lote (aunque alguno ya estuviera como se
  // pedía y no cuente en `affected`).
  return { affected: modifiedCount, ids: limpios, omitidos };
}

module.exports = {
  listWines,
  searchWines,
  getStatsSummary,
  getSpendingStats,
  getWineById,
  createWine,
  updateWine,
  adjustStock,
  getMoments,
  getAllMoments,
  addMoment,
  updateMoment,
  deleteMoment,
  deleteWine,
  countMoments,
  bulkAction,
  suggestWines,
  getCellarReady,
  MAX_EN_LOTE,
};
