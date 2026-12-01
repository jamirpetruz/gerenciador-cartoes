import "server-only";
import sql from "mssql";
import { getPool, UserError } from "./db";
import { endUserSessions } from "./auth";
import { normalizeUsername, USERNAME_PATTERN } from "./auth-schema";
import { hashPassword, passwordProblem, verifyPassword } from "./password";

export type UserRow = {
  id: number;
  username: string;
  name: string;
  is_admin: boolean;
  active: boolean;
  created_at: string;
  last_login_at: string | null;
};

function requireName(value: unknown): string {
  const name = String(value ?? "").trim();
  if (!name) throw new UserError("Informe o nome.");
  return name.slice(0, 150);
}

function requirePassword(value: unknown): string {
  const password = typeof value === "string" ? value : "";
  const problem = passwordProblem(password);
  if (problem) throw new UserError(problem);
  return password;
}

export async function listUsers(): Promise<UserRow[]> {
  const pool = await getPool();
  const r = await pool.request().query(`
    SELECT id, username, name, is_admin, active,
           CONVERT(VARCHAR(19), created_at, 126) AS created_at,
           CONVERT(VARCHAR(19), last_login_at, 126) AS last_login_at
    FROM dbo.users ORDER BY name
  `);
  return r.recordset as UserRow[];
}

export async function createUser(input: {
  username: unknown; name: unknown; password: unknown; isAdmin: unknown;
}) {
  const username = normalizeUsername(input.username);
  if (!USERNAME_PATTERN.test(username)) {
    throw new UserError("Usuário inválido: use de 3 a 100 letras minúsculas, números, ponto, hífen ou sublinhado.");
  }
  const name = requireName(input.name);
  const hash = await hashPassword(requirePassword(input.password));
  const pool = await getPool();
  const exists = await pool.request().input("u", sql.NVarChar(100), username)
    .query("SELECT 1 AS x FROM dbo.users WHERE username = @u");
  if (exists.recordset.length) throw new UserError(`O usuário "${username}" já existe.`);
  await pool.request()
    .input("u", sql.NVarChar(100), username)
    .input("name", sql.NVarChar(150), name)
    .input("hash", sql.VarChar(255), hash)
    .input("admin", sql.Bit, Boolean(input.isAdmin))
    .query(`INSERT INTO dbo.users(username, name, password_hash, is_admin)
            VALUES (@u, @name, @hash, @admin)`);
}

/**
 * Altera nome, perfil, situação ou senha de um usuário (tela de administração).
 * Sempre sobra pelo menos um administrador ativo, e ninguém tira o próprio acesso.
 */
export async function updateUser(
  actorId: number,
  userId: number,
  changes: { name?: unknown; isAdmin?: unknown; active?: unknown; password?: unknown }
) {
  const pool = await getPool();
  const current = await pool.request().input("id", sql.Int, userId)
    .query("SELECT id, is_admin, active FROM dbo.users WHERE id = @id");
  const row = current.recordset[0];
  if (!row) throw new UserError("Usuário não encontrado.");

  const isAdmin = changes.isAdmin === undefined ? row.is_admin : Boolean(changes.isAdmin);
  const active = changes.active === undefined ? row.active : Boolean(changes.active);
  if (userId === actorId && (!isAdmin || !active)) {
    throw new UserError("Você não pode remover o seu próprio acesso de administrador.");
  }
  if (row.is_admin && row.active && (!isAdmin || !active)) {
    const admins = await pool.request().query(
      "SELECT COUNT(*) AS n FROM dbo.users WHERE is_admin = 1 AND active = 1"
    );
    if (admins.recordset[0].n <= 1) {
      throw new UserError("É preciso manter pelo menos um administrador ativo.");
    }
  }

  const req = pool.request()
    .input("id", sql.Int, userId)
    .input("admin", sql.Bit, isAdmin)
    .input("active", sql.Bit, active);
  const sets = ["is_admin = @admin", "active = @active"];
  if (changes.name !== undefined) {
    req.input("name", sql.NVarChar(150), requireName(changes.name));
    sets.push("name = @name");
  }
  const newPassword = changes.password !== undefined && changes.password !== "";
  if (newPassword) {
    req.input("hash", sql.VarChar(255), await hashPassword(requirePassword(changes.password)));
    sets.push("password_hash = @hash");
  }
  await req.query(`UPDATE dbo.users SET ${sets.join(", ")} WHERE id = @id`);

  // Desativar ou trocar a senha derruba as sessões abertas do usuário.
  if (!active || newPassword) await endUserSessions(userId, userId === actorId);
}

/** Troca da própria senha: exige a senha atual. Mantém só a sessão atual. */
export async function changeOwnPassword(userId: number, currentPassword: unknown, newPassword: unknown) {
  const pool = await getPool();
  const r = await pool.request().input("id", sql.Int, userId)
    .query("SELECT password_hash FROM dbo.users WHERE id = @id");
  const row = r.recordset[0];
  const current = typeof currentPassword === "string" ? currentPassword : "";
  if (!row || !(await verifyPassword(current, row.password_hash))) {
    throw new UserError("A senha atual está incorreta.");
  }
  const hash = await hashPassword(requirePassword(newPassword));
  await pool.request()
    .input("id", sql.Int, userId)
    .input("hash", sql.VarChar(255), hash)
    .query("UPDATE dbo.users SET password_hash = @hash WHERE id = @id");
  await endUserSessions(userId, true);
}
