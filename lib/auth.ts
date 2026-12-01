import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import sql from "mssql";
import { getPool } from "./db";
import { SESSION_COOKIE } from "./auth-constants";
import { normalizeUsername } from "./auth-schema";
import { hashPassword, verifyPassword } from "./password";

/**
 * Camada central de autenticação: toda rota da API e o layout das telas
 * passam por aqui. O proxy.ts só faz a checagem rápida (cookie presente).
 */

export type SessionUser = {
  id: number;
  username: string;
  name: string;
  is_admin: boolean;
};

export class AuthError extends Error {
  constructor(message: string, public status: 401 | 403 | 429) {
    super(message);
  }
}

const SESSION_HOURS = Number(process.env.CARTOES_SESSION_HOURS || 12);

const sha256 = (value: string) => createHash("sha256").update(value).digest("hex");

/** Lê o cookie e devolve o usuário da sessão, ou null (sessão ausente, expirada ou usuário inativo). */
export async function getSessionUser(): Promise<SessionUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 200) return null;
  const pool = await getPool();
  const r = await pool.request()
    .input("hash", sql.Char(64), sha256(token))
    .query(`
      SELECT u.id, u.username, u.name, u.is_admin
      FROM dbo.sessions s
      JOIN dbo.users u ON u.id = s.user_id
      WHERE s.token_hash = @hash
        AND s.expires_at > SYSUTCDATETIME()
        AND u.active = 1
    `);
  return (r.recordset[0] as SessionUser) ?? null;
}

export async function requireSession(options: { admin?: boolean } = {}): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) throw new AuthError("Sua sessão expirou. Faça login novamente.", 401);
  if (options.admin && !user.is_admin) {
    throw new AuthError("Acesso restrito a administradores.", 403);
  }
  return user;
}

// ------------------------------------------------------- limite de tentativas
// Em memória: suficiente para um único servidor interno.
const MAX_FAILURES = 5;
const LOCK_MS = 15 * 60 * 1000;
const failures = new Map<string, { count: number; first: number; lockedUntil: number }>();

function attemptKey(ip: string, username: string) {
  return `${ip}|${username}`;
}

function checkLocked(key: string) {
  const entry = failures.get(key);
  if (entry && entry.lockedUntil > Date.now()) {
    const minutes = Math.ceil((entry.lockedUntil - Date.now()) / 60000);
    throw new AuthError(
      `Muitas tentativas sem sucesso. Tente novamente em ${minutes} minuto(s).`, 429
    );
  }
}

function registerFailure(key: string) {
  const now = Date.now();
  const entry = failures.get(key);
  if (!entry || now - entry.first > LOCK_MS) {
    failures.set(key, { count: 1, first: now, lockedUntil: 0 });
    return;
  }
  entry.count += 1;
  if (entry.count >= MAX_FAILURES) entry.lockedUntil = now + LOCK_MS;
}

// Usado quando o usuário não existe, para o tempo de resposta não revelar isso.
let dummyHash: Promise<string> | null = null;

/** Confere usuário e senha, cria a sessão e grava o cookie. */
export async function login(
  usernameInput: unknown,
  password: unknown,
  ip: string,
  secureCookie: boolean
): Promise<SessionUser> {
  const username = normalizeUsername(usernameInput);
  const pass = typeof password === "string" ? password : "";
  if (!username || !pass) throw new AuthError("Informe usuário e senha.", 401);
  const key = attemptKey(ip, username);
  checkLocked(key);

  const pool = await getPool();
  const r = await pool.request()
    .input("username", sql.NVarChar(100), username)
    .query(`SELECT id, username, name, is_admin, active, password_hash
            FROM dbo.users WHERE username = @username`);
  const row = r.recordset[0];
  dummyHash ??= hashPassword(randomBytes(16).toString("hex"));
  const ok = await verifyPassword(pass, row?.password_hash ?? (await dummyHash));
  if (!row || !ok || !row.active) {
    registerFailure(key);
    throw new AuthError("Usuário ou senha inválidos.", 401);
  }
  failures.delete(key);

  const token = randomBytes(32).toString("base64url");
  await pool.request()
    .input("hash", sql.Char(64), sha256(token))
    .input("uid", sql.Int, row.id)
    .input("hours", sql.Int, SESSION_HOURS)
    .query(`
      DELETE FROM dbo.sessions WHERE expires_at <= SYSUTCDATETIME();
      INSERT INTO dbo.sessions(token_hash, user_id, expires_at)
      VALUES (@hash, @uid, DATEADD(HOUR, @hours, SYSUTCDATETIME()));
      UPDATE dbo.users SET last_login_at = SYSUTCDATETIME() WHERE id = @uid;
    `);

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie,
    path: "/",
    maxAge: SESSION_HOURS * 3600,
  });
  return { id: row.id, username: row.username, name: row.name, is_admin: row.is_admin };
}

/** Encerra a sessão atual (banco e cookie). */
export async function logout() {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (token) {
    const pool = await getPool();
    await pool.request().input("hash", sql.Char(64), sha256(token))
      .query("DELETE FROM dbo.sessions WHERE token_hash = @hash");
  }
  store.delete(SESSION_COOKIE);
}

/** Encerra as sessões de um usuário, exceto (opcionalmente) a atual. */
export async function endUserSessions(userId: number, keepCurrent = false) {
  const pool = await getPool();
  const req = pool.request().input("uid", sql.Int, userId);
  let q = "DELETE FROM dbo.sessions WHERE user_id = @uid";
  const token = keepCurrent ? (await cookies()).get(SESSION_COOKIE)?.value : undefined;
  if (token) {
    req.input("hash", sql.Char(64), sha256(token));
    q += " AND token_hash <> @hash";
  }
  await req.query(q);
}
