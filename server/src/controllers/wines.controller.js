const winesService = require("../services/wines.service");
const wineImages = require("../services/wineImages.service");
const { fail } = require("../utils/apiError");
const { validarVino, sanearRestauracion } = require("../utils/validarVino");

const list = async (req, res) => {
  try {
    const wines = await winesService.listWines(req.user.id);
    return res.json({ success: true, data: wines, count: wines.length });
  } catch (error) {
    return fail(res, error, req);
  }
};

const search = async (req, res) => {
  try {
    const query = String(req.query.q || req.query.query || "").trim();
    if (!query) return res.json({ success: true, data: [], count: 0 });
    const wines = await winesService.searchWines(req.user.id, query);
    return res.json({ success: true, data: wines, count: wines.length });
  } catch (error) {
    return fail(res, error, req);
  }
};

const statsSummary = async (req, res) => {
  try {
    const summary = await winesService.getStatsSummary(req.user.id);
    return res.json({ success: true, data: summary });
  } catch (error) {
    return fail(res, error, req);
  }
};

const getOne = async (req, res) => {
  try {
    const wine = await winesService.getWineById(req.user.id, req.params.id);
    if (!wine) return res.status(404).json({ success: false, error: "Vino no encontrado" });
    // Sin foto propia, la ficha muestra la del pool si es buena (sólo lectura: no se guarda en el vino).
    const [conFoto] = await wineImages.conFotoConfiable([typeof wine.toObject === "function" ? wine.toObject() : wine]);
    return res.json({ success: true, data: conFoto });
  } catch (error) {
    return fail(res, error, req);
  }
};

const create = async (req, res) => {
  try {
    // Al restaurar un vino borrado, un dato viejo fuera de rango se descarta en vez de perder el vino.
    const body = sanearRestauracion(req.body);
    const invalido = validarVino(body);
    if (invalido) return res.status(400).json({ success: false, error: invalido });

    const { wine, merged, added, previo } = await winesService.createWine(req.user.id, body);
    // 200 y no 201 cuando fue una reposición: no se creó un recurso nuevo. El
    // cliente lo usa para decir "sumamos 1, ahora tenés 3" en vez de "agregado".
    return res.status(merged ? 200 : 201).json({ success: true, data: wine, merged, added, ...(previo ? { previo } : {}) });
  } catch (error) {
    if (error?.codigo === "CUENTA_INEXISTENTE") {
      return res.status(401).json({ success: false, error: error.message });
    }
    if (error?.codigo === "CONFLICTO_DE_STOCK") {
      return res.status(409).json({ success: false, error: error.message });
    }
    return fail(res, error, req);
  }
};

const update = async (req, res) => {
  try {
    const invalido = validarVino(req.body, { parcial: true });
    if (invalido) return res.status(400).json({ success: false, error: invalido });
    const updatedWine = await winesService.updateWine(req.user.id, req.params.id, req.body);
    if (!updatedWine) return res.status(404).json({ success: false, error: "Vino no encontrado" });
    return res.json({ success: true, data: updatedWine });
  } catch (error) {
    return fail(res, error, req);
  }
};

const adjustStock = async (req, res) => {
  try {
    // `salida` la llena el servicio con lo que movió DE VERDAD (antes, despues, aplicado): el cliente lo usa para el
    // aviso y para deshacer exacto, en vez de fiarse de su copia local del stock (que otro dispositivo pudo cambiar).
    const salida = {};
    const updatedWine = await winesService.adjustStock(req.user.id, req.params.id, req.body, salida);
    if (!updatedWine) return res.status(404).json({ success: false, error: "Vino no encontrado" });
    return res.json({ success: true, data: updatedWine, ...(Number.isFinite(salida.aplicado) ? { stock: salida } : {}) });
  } catch (error) {
    if (error?.codigo === "CONFLICTO_DE_STOCK") {
      return res.status(409).json({ success: false, error: error.message });
    }
    // Una combinación imposible (abrir y deshacer a la vez) o un «deshacer» sin decir desde qué stock.
    if (error?.codigo === "PARAMETROS_INVALIDOS") {
      return res.status(400).json({ success: false, error: error.message });
    }
    return fail(res, error, req);
  }
};

const getMoments = async (req, res) => {
  try {
    const moments = await winesService.getMoments(req.user.id, req.params.id);
    if (moments === null) return res.status(404).json({ success: false, error: "Vino no encontrado" });
    return res.json({ success: true, data: moments, count: moments.length });
  } catch (error) {
    return fail(res, error, req);
  }
};

// GET /api/wines/moments - tu diario completo, de todos tus vinos.
const getAllMoments = async (req, res) => {
  try {
    const moments = await winesService.getAllMoments(req.user.id, { limit: req.query.limit });
    return res.json({ success: true, data: moments, count: moments.length });
  } catch (error) {
    return fail(res, error, req);
  }
};

const addMoment = async (req, res) => {
  try {
    const moment = await winesService.addMoment(req.user.id, req.params.id, req.body);
    if (!moment) return res.status(404).json({ success: false, error: "Vino no encontrado" });
    return res.status(201).json({ success: true, data: moment });
  } catch (error) {
    return fail(res, error, req);
  }
};

const updateMoment = async (req, res) => {
  try {
    const moment = await winesService.updateMoment(req.user.id, req.params.momentId, req.body || {});
    if (!moment) return res.status(404).json({ success: false, error: "Momento no encontrado" });
    return res.json({ success: true, data: moment });
  } catch (error) {
    if (error?.codigo === "MOMENTO_VACIO") {
      return res.status(400).json({ success: false, error: error.message });
    }
    return fail(res, error, req);
  }
};

const removeMoment = async (req, res) => {
  try {
    const ok = await winesService.deleteMoment(req.user.id, req.params.momentId);
    if (!ok) return res.status(404).json({ success: false, error: "Momento no encontrado" });
    return res.json({ success: true, message: "Momento eliminado" });
  } catch (error) {
    return fail(res, error, req);
  }
};

const spendingStats = async (req, res) => {
  try {
    const data = await winesService.getSpendingStats(req.user.id);
    return res.json({ success: true, data });
  } catch (error) {
    return fail(res, error, req);
  }
};

const suggest = async (req, res) => {
  try {
    const { food, mood, maxResults } = req.body;
    const results = await winesService.suggestWines(req.user.id, { food, mood, maxResults });
    return res.json({ success: true, data: results, count: results.length });
  } catch (error) {
    return fail(res, error, req);
  }
};

const cellarReady = async (req, res) => {
  try {
    const wines = await winesService.getCellarReady(req.user.id);
    return res.json({ success: true, data: wines, count: wines.length });
  } catch (error) {
    return fail(res, error, req);
  }
};

const remove = async (req, res) => {
  try {
    // Cuántos momentos quedan en el diario después de borrar el vino. Se cuenta
    // ANTES porque después el vino ya no está, y es lo que le permite a la ficha
    // decir qué se conservó en vez de dejar una duda.
    const momentos = await winesService.countMoments(req.user.id, req.params.id);
    const ok = await winesService.deleteWine(req.user.id, req.params.id);
    if (!ok) return res.status(404).json({ success: false, error: "Vino no encontrado" });
    return res.json({ success: true, message: "Vino eliminado", moments: momentos });
  } catch (error) {
    return fail(res, error, req);
  }
};

/**
 * Varios vinos, una acción, una petición. Ver `bulkAction` en el servicio.
 *
 * Devuelve cuántos cambiaron de verdad, no cuántos se mandaron: si alguno ya
 * estaba como se pedía, o se borró en otra pestaña, el número que ve el usuario
 * tiene que ser el real.
 */
const bulk = async (req, res) => {
  try {
    const { ids, action } = req.body || {};
    const resultado = await winesService.bulkAction(req.user.id, ids, action);
    if (!resultado) return res.status(400).json({ success: false, error: "Acción no válida" });
    return res.json({ success: true, data: resultado });
  } catch (error) {
    return fail(res, error, req);
  }
};

module.exports = {
  list,
  search,
  statsSummary,
  spendingStats,
  suggest,
  cellarReady,
  getOne,
  create,
  update,
  adjustStock,
  getMoments,
  getAllMoments,
  addMoment,
  updateMoment,
  removeMoment,
  remove,
  bulk,
};
