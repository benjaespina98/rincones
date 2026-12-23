const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

/**
 * El guardia de git (`.claude/hooks/git-guard.js`) es lo que impide un push a main, un --no-verify o un
 * script contra la base de producción. Su batería de casos vivía en un script que nadie corría: acá entra a
 * `npm test -w server`. La ruta sale de la raíz del repo, no del cwd (npm corre los workspaces desde server/).
 */
const RAIZ = path.resolve(__dirname, "..", "..");

test("git-guard: la batería de casos de probar-git-guard.js pasa completa", () => {
  // La batería lanza un `node` por caso: con la máquina cargada (la suite en paralelo, otro `npm test` al lado) tarda
  // varias veces lo normal. Un proceso matado por el tope deja `status: null`, que se leía como una falla del guardia.
  const r = spawnSync(process.execPath, [path.join(".claude", "hooks", "probar-git-guard.js")], {
    cwd: RAIZ,
    encoding: "utf8",
    timeout: 540000,
  });
  assert.equal(r.error, undefined, `no se pudo correr la batería entera (${r.signal || "sin señal"}): ${r.error?.message}`);
  assert.equal(r.status, 0, `probar-git-guard.js falló:\n${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /0 fallas/);
});
