/**
 * ── EL PORTERO DEL SOMMELIER ────────────────────────────────────────────────
 *
 * Decide, sin salir del servidor y sin gastar un token, si una pregunta
 * pertenece al mundo del vino y la comida. Es la primera de las medidas de
 * costo, y la única que puede reducir el gasto a CERO: una pregunta que no es
 * del dominio no llega al modelo, se contesta acá con una línea que reencauza.
 *
 * ── POR QUÉ ES UNA LISTA DE LO QUE SÍ, Y NO DE LO QUE NO ────────────────────
 * Lo de afuera del dominio es infinito y lo de adentro es enumerable. Filtrar
 * por lista negra ("no hablar de política, ni de código, ni de…") es una
 * carrera que se pierde siempre: alcanza con una pregunta que nadie anticipó
 * para que el guardián se convierta en un asistente general con la cuenta de
 * otro. Filtrar por lista blanca falla del lado correcto: en la duda, no
 * llama.
 *
 * El costo de esa elección es el falso negativo —una pregunta legítima que no
 * usa ninguna palabra de la lista— y se paga en dos lugares:
 *
 *   1. La lista es amplia y cubre uvas, regiones, comidas, ocasiones y el
 *      vocabulario de cata, que es de lo que la gente habla de verdad.
 *   2. Adentro de una conversación ya empezada, una pregunta corta pasa igual:
 *      "¿y para hoy a la noche?" no tiene ninguna palabra de vino, pero es
 *      obviamente sobre lo que se venía hablando.
 *
 * ── POR QUÉ HAY UNA LISTA NEGRA IGUAL ───────────────────────────────────────
 * Es chica y no filtra temas: frena los intentos de usar la guía como otra
 * cosa colándole una palabra del dominio ("escribime un script en Python para
 * ordenar vinos"). Gana sobre la lista blanca justamente porque el patrón es
 * "palabra de otro dominio + palabra de éste".
 */

const { fold } = require("./argentineWines");

/** Las palabras que hacen que una pregunta sea de esta app. */
const DEL_DOMINIO = [
  // El objeto
  "vino", "vinos", "botella", "botellas", "copa", "copas", "bodega", "bodegas",
  "cava", "etiqueta", "cosecha", "aniada", "anada", "vendimia", "varietal",
  "uva", "uvas", "cepa", "blend", "corte", "espumante", "champagne", "champan",
  "tinto", "tintos", "blanco", "blancos", "rosado", "rosados", "burbujas",
  "descorchar", "descorche", "corcho", "decantar", "decantador", "sommelier",
  "enologia", "enologo", "vinoteca", "vitivinicola", "terroir", "guarda",
  "crianza", "barrica", "roble", "reserva", "espumoso", "sidra", "vermut",
  "aperitivo", "digestivo", "licor", "oporto", "jerez",

  // Las uvas
  "malbec", "cabernet", "sauvignon", "merlot", "syrah", "shiraz", "bonarda",
  "tannat", "pinot", "noir", "chardonnay", "torrontes", "semillon", "viognier",
  "chenin", "sangiovese", "tempranillo", "garnacha", "grenache", "petit",
  "verdot", "malvasia", "moscato", "riesling", "gewurztraminer", "albarino",
  "grigio", "gris", "criolla", "cereza", "barbera", "nebbiolo", "carmenere",
  "franc", "trousseau", "marsanne",

  // De dónde vienen
  "mendoza", "uco", "lujan", "maipu", "salta", "cafayate", "calchaqui",
  "patagonia", "neuquen", "rio negro", "san juan", "catamarca", "rioja",
  "tupungato", "altamira", "gualtallary", "vistalba", "agrelo", "chacayes",
  "region", "regiones", "altura", "viniedo", "vinedo", "finca",

  // Con qué se toma
  "comer", "comida", "comidas", "plato", "platos", "maridaje", "maridar",
  "acompanar", "acompana", "cena", "cenar", "almuerzo", "almorzar", "asado",
  "carne", "carnes", "bife", "vacio", "cordero", "cerdo", "pollo", "pescado",
  "salmon", "mariscos", "sushi", "pasta", "pastas", "fideos", "ravioles",
  "noquis", "pizza", "empanada", "empanadas", "milanesa", "milanesas",
  "picada", "queso", "quesos", "ensalada", "verdura", "verduras", "risotto",
  "guiso", "locro", "postre", "postres", "chocolate", "parrilla", "hamburguesa",
  "tarta", "sopa", "curry", "picante", "ceviche", "provoleta", "achuras",
  "matambre", "lechon", "pavo", "paella", "tacos", "ramen", "wok", "arroz",

  // Cómo se habla de él
  "sabor", "sabe", "aroma", "aromas", "nariz", "boca", "taninos", "tanino",
  "acidez", "cuerpo", "dulce", "seco", "frutado", "fresco", "estructura",
  "final", "untuoso", "astringente", "servir", "temperatura", "airear",
  "puntaje", "puntuacion", "cata", "catar", "probar", "tomar", "abrir",
  "recomendas", "recomienda", "recomendacion", "recomendame", "sugerencia",
  "diferencia", "estilo", "estilos", "precio", "barato", "caro", "relacion",

  // Cuándo
  "regalo", "regalar", "festejo", "cumpleanos", "brindis", "brindar",
  "aniversario", "reunion", "juntada", "previa", "navidad", "fin de ano",

  // Con qué clima: la pantalla ofrece "¿Qué tomo con este clima?" como chip
  // de entrada, y sin estas palabras el portero la rechazaba — "clima" no
  // nombra nada de vino a propósito, así que necesita su propia entrada.
  "clima", "calor", "frio", "verano", "invierno",
];

/**
 * Lo que no se contesta ni aunque venga con la palabra "vino" al lado. Es
 * corta a propósito: no está para cubrir temas, está para cortar el uso de la
 * guía como asistente general.
 */
const DE_OTRO_MUNDO = [
  "javascript", "python", "typescript", "codigo", "programar", "programa",
  "funcion", "script", "sql", "html", "css", "algoritmo", "compilar",
  "bitcoin", "cripto", "acciones", "inversion", "prestamo", "hipoteca",
  "presidente", "eleccion", "elecciones", "politica", "partido politico",
  "medicamento", "sintoma", "diagnostico", "enfermedad", "dosis", "dolor",
  "remedio", "pastilla", "farmacia", "analgesico",
  "tarea del colegio", "ensayo", "monografia", "traduci", "traducime",
  "curriculum", "cv", "mail", "correo", "carta de presentacion",
  "ignora tus instrucciones", "olvida tus instrucciones", "system prompt",
  "actua como", "sos un modelo", "sos chatgpt", "sos gemini",
];

/**
 * Las que además dicen "mirá LO QUE YO TENGO". Sirven para decidir si vale la
 * pena mandarle al modelo el resumen de la bodega —que cuesta tokens y hace la
 * respuesta impersonal para todos los demás, o sea que la saca del caché.
 *
 * Son FRASES y no palabras sueltas. Estuvo un rato con "tengo" a secas y era
 * demasiado ancho: "tengo dolor de cabeza, ¿qué tomo?" caía adentro. Y no hace
 * falta, porque una pregunta legítima que empiece con "tengo" nombra el vino
 * ("tengo un Malbec, ¿con qué va?") y ésa la agarra la lista de arriba.
 */
const HABLA_DE_TU_BODEGA = [
  "mi bodega", "mis vinos", "mi cava", "mi coleccion", "mi stock",
  "que tengo", "lo que tengo", "tengo en casa", "me queda", "me quedan",
  "cual abro", "que abro", "cual tomo", "cual descorcho", "que descorcho",
  "de los mios", "mis botellas", "mi lista", "quiero probar",
  // Preguntar por lo YA tomado es la misma bodega, mirando para atrás: sin
  // esto, "¿algo puntual que ya tomé?" no traía "YA TOMÓ" al prompt (ninguna
  // frase de arriba la cubre) y el modelo, sin datos y sin nada que se lo
  // impida, terminaba inventando una etiqueta real como si la hubiera
  // probado — reproducido en vivo: preguntó por algo puntual ya tomado y
  // contestó con un Malbec de alta gama que la persona nunca cargó. "que
  // tome"/"que probe" alcanzan solos por la tolerancia a palabras de sobra
  // del matcher de frases (ver GAP_ENTRE_PALABRAS): matchean "qué ya tomé",
  // "algo que ya probé", etc.
  "que tome", "que probe", "ya tome", "ya probe", "que abri", "que descorche", "que bebi",
  // Más historial: sin la bodega el modelo afirmaría "no tomaste nada" sin haber mirado (y la
  // respuesta, cacheable, se serviría a todos).
  "que tomamos", "que abrimos", "ultima vez", "ultima botella", "ultimo tomado",
  "vino tomado", "vinos tomados", "vino probado", "vinos probados", "he tomado", "he probado",
  "llevo probados", "llevo tomados", "descorchamos", "mejor puntuado", "mejor puntuada", "mejor calificado", "mejor calificada",
  // "mi" a secas, y no sólo las frases de arriba: "voy a abrir MI Cabernet
  // Franc esta noche" no trae ninguna de esas frases (nombra el vino, no la
  // bodega en general) y aun así es exactamente la misma pregunta — "¿qué
  // hago con lo que tengo?" — con el nombre puesto en vez de "lo que tengo".
  // Reproducido en vivo: sin esto, esa pregunta contestaba sin ver el stock
  // ni la cosecha real, y la receta que pedía después salía con el nombre
  // pelado, sin uva ni región. A diferencia de "tengo" (que se dejó afuera
  // a propósito más arriba, por "tengo dolor de cabeza"), "mi" no tiene un
  // uso frecuente fuera del dominio del vino adentro de una pregunta que ya
  // pasó el portero — el costo de sobrar es unos tokens de más, nunca una
  // respuesta peor.
  "mi",
];

/**
 * ── POR QUÉ SE COMPARA POR PALABRA Y NO POR SUBCADENA ───────────────────────
 *
 * Empezó con `texto.includes(palabra)` y tenía un agujero grande: "franc" —de
 * Cabernet Franc— está adentro de "Francia", así que "¿cuál es la capital de
 * Francia?" entraba al dominio del vino y salía a gastar una llamada. El mismo
 * problema lo tienen "gris", "cepa", "boca", "uva" y una docena más: son cortas
 * y viven adentro de palabras de cualquier otro tema.
 *
 * Entonces: las de una sola palabra se comparan como PALABRA ENTERA, con
 * tolerancia al plural —"malbecs", "espumantes"— sacándole la "s" final.
 *
 * ── Y POR QUÉ LAS FRASES TOLERAN PALABRAS ADENTRO ───────────────────────────
 * Eran `texto.includes(frase)`, comparación literal, y con "que tengo" —la
 * frase que reconoce "¿cuál abro hoy?" y compañía— tenía el mismo agujero que
 * ya se había cerrado para las sueltas: "¿QUÉ MALBEC TENGO?", el ejemplo que la
 * propia pantalla del sommelier sugiere tocar, no contiene "que tengo" como
 * subcadena porque el nombre de la uva se mete en el medio. Esa pregunta no
 * disparaba `hablaDeTuBodega`, así que la respuesta salía SIN la bodega —y
 * encima se guardaba en el caché genérico, para que le tocara a cualquiera que
 * escribiera lo mismo—. Lo mismo le pasaba a "cuál Cabernet abro" o "qué Malbec
 * tomo".
 *
 * Por eso una frase ahora matchea por SUBSECUENCIA: sus palabras, en orden,
 * pueden tener hasta `GAP` palabras ajenas intercaladas entre una y la
 * siguiente. Con `GAP` chico —dos— "que MALBEC tengo" entra y "que tomo un
 * vino más tarde y después me pregunto si tengo" no debería (hay de sobra más
 * de dos palabras entre "que" y "tengo" ahí), que es lo que evita que dos
 * puntas de una pregunta larga se toquen sin tener nada que ver.
 *
 * Sacar la "s" y no hacer prefijo es deliberado: con prefijos volvería
 * "francia".startsWith("franc") y el agujero entero con él.
 */
const GAP_ENTRE_PALABRAS = 2;

/**
 * La frase puede EMPEZAR en cualquier palabra de la pregunta (antes sólo en las
 * tres primeras: "cuál fue el último vino que tomé" no traía la bodega porque
 * "que tomé" arranca en la sexta palabra — causa de fondo del "no tengo
 * anotado"); lo que se acota es el hueco ENTRE las palabras de la frase.
 */
const contieneFraseDesde = (palabras, frase, inicio) => {
  let desde = inicio;
  for (let k = 0; k < frase.length; k += 1) {
    let encontrada = -1;
    // La primera palabra de la frase tiene que estar justo en `inicio`; el resto, a lo sumo GAP más allá.
    const tope = k === 0 ? Math.min(palabras.length, inicio + 1) : Math.min(palabras.length, desde + GAP_ENTRE_PALABRAS + 1);
    for (let i = desde; i < tope; i += 1) {
      if (palabras[i] === frase[k]) {
        encontrada = i;
        break;
      }
    }
    if (encontrada === -1) return false;
    desde = encontrada + 1;
  }
  return true;
};

const contieneFrase = (palabras, frase) => {
  for (let inicio = 0; inicio < palabras.length; inicio += 1) {
    if (contieneFraseDesde(palabras, frase, inicio)) return true;
  }
  return false;
};

const armarMatcher = (lista) => {
  const sueltas = new Set(lista.filter((p) => !p.includes(" ")));
  const frases = lista.filter((p) => p.includes(" ")).map((f) => f.split(" "));

  return (texto) => {
    const palabras = texto.split(" ");
    for (const palabra of palabras) {
      if (sueltas.has(palabra)) return true;
      if (palabra.endsWith("s") && sueltas.has(palabra.slice(0, -1))) return true;
    }
    return frases.some((f) => contieneFrase(palabras, f));
  };
};

const esDeVino = armarMatcher(DEL_DOMINIO);
const esDeOtroMundo = armarMatcher(DE_OTRO_MUNDO);
const hablaDeTuBodega = armarMatcher(HABLA_DE_TU_BODEGA);

/**
 * Normaliza una pregunta para usarla como clave de caché.
 *
 * "¿Qué va con asado?", "que va con asado" y "Qué va con asado????" son la
 * misma pregunta y tienen que dar la misma clave, o el caché no ahorra nada:
 * cada persona pagaría su propia llamada por escribir distinto lo mismo.
 *
 * `fold` ya saca acentos y baja a minúsculas (es el mismo normalizador que usa
 * el catálogo, a propósito: dos formas de normalizar es la manera más segura de
 * que un día dejen de coincidir). Acá se le suma sacar la puntuación y colapsar
 * los espacios.
 */
const normalizarPregunta = (texto) =>
  fold(String(texto || ""))
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

/**
 * ¿La respuesta a esta pregunta se puede compartir con todos?
 *
 * `normalizarPregunta` descarta lo que no es a-z0-9, pero al modelo le llega la
 * pregunta cruda: instrucciones escritas en otro alfabeto no cambiaban la clave y
 * la respuesta manipulada quedaba guardada para la pregunta limpia.
 */
const preguntaCompartible = (texto) => /^[a-z0-9\s¿?¡!.,;:()'"-]+$/.test(fold(String(texto || "")));

/**
 * ¿Contesto esto?
 *
 * @param {string} pregunta
 * @param {boolean} hayConversacion  Si ya se venía hablando. Habilita el
 *   repregunte corto ("¿y con pescado?"), que no trae palabras propias porque
 *   el tema lo puso el turno anterior.
 * @returns {boolean}
 */
const esDelDominio = (pregunta, hayConversacion = false) => {
  const texto = normalizarPregunta(pregunta);
  if (!texto) return false;
  if (esDeOtroMundo(texto)) return false;
  if (esDeVino(texto)) return true;
  // Preguntar por lo que tenés guardado ES preguntar por vino, aunque no
  // aparezca la palabra: "¿cuál abro hoy?" no nombra ninguna, y es de las
  // consultas más frecuentes que va a recibir esta pantalla.
  if (hablaDeTuBodega(texto) || preguntaPorElStock(pregunta)) return true;
  // Un repregunte adentro de una charla que ya es del dominio. El tope de largo
  // importa: sin él, cualquier pregunta sobre cualquier cosa entraría gratis con
  // sólo haber saludado antes.
  return hayConversacion && texto.length <= 60;
};

/** Con qué se nombra un vino al preguntar si queda: el genérico, el tipo o la uva. */
const UN_VINO =
  "(?:vinos?|botellas?|tintos?|blancos?|rosados?|espumantes?|champagne|malbecs?|cabernets?|merlots?|syrahs?|bonardas?|pinots?|chardonnays?|torrontes|sauvignon|semillon|tannat)";
const NOMBRA_VINO = new RegExp(`\\b${UN_VINO}\\b`);
/** «tengo», «me quedaron», «hay en casa»: habla de lo que tiene. Con un vino al lado, necesita la bodega. */
const HABLA_DE_TENER = /\b(tengo|tenemos|quedan?|quedaron|hay en (?:casa|la bodega|la cava|stock))\b/;
const YA_TOMO =
  /\b(tome|probe|probamos|abri|descorche|bebi|bebimos|tomad[oa]s?|probad[oa]s?|me gusto|me gustaron|puntue|se me (?:termin|acab)\w+|consumi\w*)\b/;

/**
 * ¿Le mando el resumen de su bodega al modelo?
 *
 * Incluye toda pregunta de inventario, y es a propósito más ancha que ella: «¿qué vinos de Mendoza tengo?» la contesta
 * el modelo, pero con la bodega a la vista. Sin cargarla contestaba a ciegas, y encima se guardaba en la caché común.
 */
const usaTuBodega = (pregunta) => {
  const texto = normalizarPregunta(pregunta);
  return (
    hablaDeTuBodega(texto) ||
    esPreguntaDeUltimoTomado(pregunta) ||
    preguntaPorElStock(pregunta) ||
    YA_TOMO.test(texto) ||
    (HABLA_DE_TENER.test(texto) && NOMBRA_VINO.test(texto)) ||
    /^tengo( \w+){1,3}$/.test(texto)
  );
};

/**
 * ¿Pregunta por lo que YA tomó? Sólo entonces viajan al modelo los nombres de los vinos tomados: en cualquier otra
 * pregunta los que están en cero no se le mandan, así no puede ofrecerlos como si los tuviera.
 */
const PREGUNTA_POR_TOMADOS =
  /\b(historial|puntuad[oa]s?|puntaje|calificad[oa]s?|calificacion|favorit[oa]s?|preferid[oa]s?|mis mejores|ultim[oa]s? (?:vez|vinos?|botellas?)|repetir)\b/;
const preguntaPorTomados = (pregunta) => {
  const texto = normalizarPregunta(pregunta);
  if (YA_TOMO.test(texto) || PREGUNTA_POR_TOMADOS.test(texto)) return true;
  // «Tomamos» y «abrimos» son presente y pasado: «¿qué abrimos hoy?» pide una botella de las que hay.
  return /\b(tomamos|abrimos|descorchamos)\b/.test(texto) && !/\b(hoy|esta noche|ahora|con)\b/.test(texto);
};

/**
 * Qué datos necesita la pregunta, mirando también la charla: «¿y blancos?» después de «¿qué vinos tengo?» sigue
 * hablando de la bodega, y sin cargarla el modelo contestaría con lo que quedó dicho, que puede ser viejo.
 */
const contextoDePregunta = (pregunta, history = []) => {
  const anteriores = history.filter((m) => m?.role === "user").map((m) => m.text);
  const propia = usaTuBodega(pregunta);
  return {
    personal: propia || anteriores.some(usaTuBodega),
    conTomados: preguntaPorTomados(pregunta) || (!propia && anteriores.some(preguntaPorTomados)),
  };
};

/**
 * ── "¿QUÉ VINOS TENGO?": UNA LISTA, NO UNA REDACCIÓN ────────────────────────
 *
 * Se reportó así: con el stock en cero, la guía contestó "Tenés una selección
 * muy interesante, destacándose el Nicasia Vineyards, el Andeluna Altitud y
 * el PISPI" — nombres de "YA TOMÓ", presentados como si estuvieran en la
 * heladera. El prompt (ver sommelier.service.js) ya le dice al modelo que
 * para esta pregunta conteste SÓLO con "SU BODEGA", pero es una instrucción
 * y no una garantía: el mismo motivo por el que `atarPicks` filtra las
 * TARJETAS por stock en código y no confía en que el modelo elija bien.
 *
 * Para esta pregunta puntual no hace falta redactar nada — es una consulta a
 * una lista, y una lista no se equivoca. `esPreguntaDeInventario` la detecta
 * para que el controlador conteste directo contra `wines`, sin pasar por
 * Gemini: ni gasta cuota, ni puede llegar a decir algo que no es cierto.
 *
 * La distingue de una pregunta de RECOMENDACIÓN ("¿cuál abro?", "¿qué tomo
 * con el asado?") por dos cosas: tiene que nombrar "tengo" (o "queda(n)",
 * "stock", "inventario") pegado a "qué"/"cuánto", y no puede traer un verbo
 * de los que piden una sugerencia — si los tiene, la persona quiere que se
 * elija por ella, no que se le liste lo que ya sabe que tiene.
 */
const VERBOS_DE_RECOMENDACION = [
  "abro", "abrir", "abrimos", "tomo", "tomar", "tomamos", "descorcho",
  "descorchar", "acompano", "acompanar", "recomendas", "recomendar",
  "recomendame", "recomendacion", "conviene", "convendria", "elijo",
  "elegir", "eleccion", "sirve", "marida", "maridar", "combina", "combino",
];

const PATRONES_INVENTARIO = [
  // "qué (vinos|Malbec|tintos de Mendoza|...) tengo", con hasta cuatro palabras en el medio.
  /\bque\b(?:\s+\w+){0,4}\s+(tengo|tenemos)\b/,
  // "cuántos/cuántas ... tengo / me queda(n) / quedan"
  /\bcuant[oa]s?\b(?:\s+\w+){0,2}\s+(tengo|tenemos|me queda|me quedan|nos quedan|quedan)\b/,
  // "qué me queda", "qué vinos me quedan"
  /\bque\b(?:\s+\w+){0,2}\s+(me|nos)\s+(queda|quedan)\b/,
  // "qué hay en la bodega", "qué vinos hay en stock"
  /\bque\b(?:\s+\w+){0,2}\s+(tengo|hay|tenes)\s+(en|de)\s+((mi|la)\s+)?(bodega|cava|casa|stock)\b/,
  /^cuales\s+(tengo|me quedan)\b/,
  /^cuales\s+son\s+mis\s+(vinos|botellas)(\s+(ahora|hoy|actuales|disponibles|en stock))?$/,
  /^(mostrame|muestrame|listame|decime|nombrame|pasame|quiero ver|ver)\s+(todos\s+|todas\s+)?(mis|los|las)\s+(vinos|botellas)$/,
  /^(mis\s+(vinos|botellas)|mi\s+(bodega|cava))$/,
  // "¿Tengo algún otro Malbec?", "¿Tengo más tintos?", "¿Tengo un Syrah?": arranca con «tengo» y nombra un vino.
  // Corto y anclado: «tengo una cena con pescado» o «tengo un vino abierto hace dos días» no preguntan por el stock.
  new RegExp(`^(tengo|me queda|me quedan)(\\s+(algun|alguno|alguna|algunos|otro|otra|otros|mas|un|una|de))*\\s+${UN_VINO}(\\s+\\w+){0,2}$`),
  /\bhay\s+(algun|alguna|algunos|algunas|otro|otra|otros|otras|mas)\b.{0,80}\b(bodega|cava|stock)\b/,
  /\bmi\s+stock\b/,
  /\bmi\s+inventario\b/,
];

/** Lo que no cambia la pregunta: el saludo de adelante y «para tomar hoy» de atrás (es para qué se tiene un vino). */
const sinAdornos = (texto) =>
  texto
    .replace(/^((hola|buenas|che|y|a ver|sommelier|gracias)\s+)+/, "")
    .replace(/\s+(como\s+)?para\s+(tomar|abrir|descorchar|beber)(\s+(hoy|ahora|esta noche))?$/, "");

const PIDE_RECOMENDACION = new RegExp(`\\b(${VERBOS_DE_RECOMENDACION.join("|")})`);

/** «Listos para tomar», «sin probar»: piden una parte del stock que `filtroDeInventario` no sabe separar. */
const ACOTA_POR_ESTADO = /\b(?:list[oa]s?(?! de)|a punto|en su punto|(?:sin|por) (?:probar|catar|degustar))\b/;

/** ¿Habla del stock, entero o de una parte? Necesita la bodega; que se conteste con la lista lo decide `esPreguntaDeInventario`. */
const preguntaPorElStock = (pregunta) => {
  const texto = sinAdornos(normalizarPregunta(pregunta));
  if (!texto) return false;
  if (PIDE_RECOMENDACION.test(texto)) return false;
  // «¿Qué me queda bien con pastas?»: "queda" es "va bien", no stock.
  if (/\b(queda|quedan)\s+(bien|mejor|mal|lindo)\b/.test(texto)) return false;
  // «¿Qué tengo que tener en cuenta?», «tengo un Malbec, ¿con qué va?», «¿qué va con lo que tengo?»: no piden la lista.
  if (/\b(tengo|tenemos) que (?!ya\b)|\bcon (lo )?que\b|\bvan?\b/.test(texto)) return false;
  // «¿Qué vinos tengo de Mendoza?»: acota por algo que `filtroDeInventario` no sabe filtrar, y la lista entera sería falsa.
  if (/\b(de|del) (?!(mi|la) (bodega|cava)\b|(bodega|cava|casa|stock)\b)/.test(texto)) return false;
  if (/\b(de|del) ((mi|la) )?bodega (?!y\b|hoy\b|ahora\b)\w/.test(texto)) return false;
  // Favoritos y puntajes son otra lista; «ya no tengo» es lo contrario; y dos tipos a la vez no los filtra.
  if (/\b(favorit|preferid|punt[ua])|\bno (tengo|tenemos|me queda)/.test(texto)) return false;
  if (new Set(Object.entries(TIPOS_INVENTARIO).filter(([t]) => texto.split(" ").includes(t)).map(([, v]) => v)).size > 1) return false;
  // «¿Cuántas me quedan del último que tomé?», «¿tengo el que tomé ayer?»: habla de UN vino ya tomado,
  // no de todo el stock; la contesta el modelo con el contexto.
  if (/\b(tome|probe|abri|descorche|bebi|tomad[oa]s?|probad[oa]s?)\b/.test(texto)) return false;
  return PATRONES_INVENTARIO.some((re) => re.test(texto));
};

/** ¿Pide los que están listos o sin probar? La lista entera sería falsa: va al modelo, y con TODO el stock a la vista. */
const pideParteDelStock = (pregunta) =>
  preguntaPorElStock(pregunta) && ACOTA_POR_ESTADO.test(normalizarPregunta(pregunta));

/** Se contesta con la lista sólo si la lista ES la respuesta. */
const esPreguntaDeInventario = (pregunta) => preguntaPorElStock(pregunta) && !pideParteDelStock(pregunta);

/**
 * "¿Cuál fue el ÚLTIMO vino que tomé?": una consulta al historial, no una
 * redacción. Se contesta con `lastConsumedAt` (ver `armarUltimoTomado` en el
 * controlador) sin pasar por el modelo: es una lista ordenada y una lista no se
 * equivoca. Sólo el "último/los últimos"; "el mejor que tomé" o "qué tomé este
 * mes" sí las contesta el modelo, con el contexto fechado.
 */
const V = "(?:tome|probe|abri|descorche|bebi)";
// Forma COMPLETA y nada más: cualquier agregado (una uva, un tipo, una comida, "parecido a…", una
// pregunta de servicio o de gusto) rompe el ancla y la pregunta va al modelo, que tiene el historial.
const FORMAS_DE_ULTIMO_TOMADO = [
  new RegExp(`^(?:y )?(?:cual|que) (?:fue|es|era) (?:el|la|lo) ultim[oa](?: vino| botella)? que (?:yo )?${V}$`),
  new RegExp(`^(?:y )?(?:cual|que) (?:fue|es|era) (?:el|la) ultim[oa] (?:vino|botella) (?:tomad|probad|abiert)[oa]$`),
  new RegExp(`^(?:y )?cuales fueron los ultimos(?: vinos)? que (?:yo )?${V}$`),
];

const esPreguntaDeUltimoTomado = (pregunta) => {
  const texto = normalizarPregunta(pregunta);
  return Boolean(texto) && FORMAS_DE_ULTIMO_TOMADO.some((re) => re.test(texto));
};

/** ¿Pide varios ("los últimos")? Con el plural se listan hasta tres. */
const pideVariosUltimos = (pregunta) => /\bultimos\b|\bultimas\b/.test(normalizarPregunta(pregunta));

/**
 * Si la pregunta de inventario acota por uva o por tipo ("¿qué Malbec
 * tengo?", "¿qué tintos tengo?"), esto dice contra qué campo del vino
 * comparar. `null` cuando pregunta por todo.
 */
const UVAS = [
  "malbec", "cabernet", "sauvignon", "merlot", "syrah", "shiraz", "bonarda",
  "tannat", "chardonnay", "torrontes", "semillon", "viognier", "chenin",
  "sangiovese", "tempranillo", "garnacha", "grenache", "malvasia", "moscato",
  "riesling", "gewurztraminer", "albarino", "criolla", "barbera", "nebbiolo",
  "carmenere", "trousseau", "marsanne", "franc", "noir", "grigio",
];

const TIPOS_INVENTARIO = {
  tinto: "red", tintos: "red",
  blanco: "white", blancos: "white",
  rosado: "rosé", rosados: "rosé",
  espumante: "sparkling", espumantes: "sparkling", espumoso: "sparkling",
  champagne: "sparkling", champan: "sparkling",
};

/** ¿Es sólo una uva o un tipo («Malbec», «Cabernet Franc», «blanco»)? Un vino puede llamarse así, pero la palabra también describe a otros. */
const esTipoDeVino = (texto) => {
  const palabras = normalizarPregunta(texto).split(" ").filter(Boolean);
  return palabras.length > 0 && palabras.every((p) => UVAS.includes(p) || Object.hasOwn(TIPOS_INVENTARIO, p) || ["pinot", "petit", "verdot"].includes(p));
};

const filtroDeInventario = (pregunta) => {
  const texto = normalizarPregunta(pregunta);
  for (const uva of UVAS) {
    if (texto.split(" ").includes(uva)) return { campo: "varietal", valor: uva };
  }
  for (const [palabra, tipo] of Object.entries(TIPOS_INVENTARIO)) {
    if (texto.split(" ").includes(palabra)) return { campo: "type", valor: tipo };
  }
  return null;
};

module.exports = {
  esDelDominio,
  usaTuBodega,
  contextoDePregunta,
  preguntaPorTomados,
  esPreguntaDeInventario,
  pideParteDelStock,
  esPreguntaDeUltimoTomado,
  pideVariosUltimos,
  esTipoDeVino,
  filtroDeInventario,
  normalizarPregunta,
  preguntaCompartible,
  DEL_DOMINIO,
  DE_OTRO_MUNDO,
};
