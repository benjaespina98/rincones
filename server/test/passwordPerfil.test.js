const test = require("node:test");
const assert = require("node:assert/strict");
const User = require("../src/models/user.model");
const RefreshToken = require("../src/models/refreshToken.model");
const router = require("../src/routes/users.routes");

process.env.JWT_SECRET = process.env.JWT_SECRET || "secreto-solo-para-tests";

test("cambiar la contraseña desde el perfil invalida el enlace de recuperación pendiente", async () => {
  const originales = [User.findById, RefreshToken.deleteMany, RefreshToken.create];
  const user = {
    _id: "a",
    email: "a@example.test",
    passwordHash: "hash",
    passwordResetToken: "pendiente",
    passwordResetExpires: new Date(Date.now() + 60000),
    comparePassword: async () => true,
    hashPassword: async () => "nuevo",
    async save() {},
  };
  let seleccion = "";
  User.findById = () => ({ select: async (campos) => ((seleccion = campos), user) });
  RefreshToken.deleteMany = async () => ({});
  RefreshToken.create = async () => ({});
  const res = { status() { return this; }, json(b) { this.body = b; return this; }, cookie() {} };
  try {
    const capa = router.stack.find((c) => c.route?.path === "/password");
    const handler = capa.route.stack.at(-1).handle;
    await handler({ user: { id: "a" }, body: { currentPassword: "Vieja12345", newPassword: "Nueva12345" }, get: () => "" }, res);
    assert.equal(res.body.success, true);
    assert.match(seleccion, /passwordResetToken/);
    assert.equal(user.passwordResetToken, undefined);
    assert.equal(user.passwordResetExpires, undefined);
  } finally {
    [User.findById, RefreshToken.deleteMany, RefreshToken.create] = originales;
  }
});
