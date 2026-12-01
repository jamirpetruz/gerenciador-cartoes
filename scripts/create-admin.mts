/**
 * Cria (ou recupera) um administrador da versão web.
 *
 *   npm run criar-admin -- <usuario> "<Nome completo>"
 *
 * A senha é pedida no terminal, sem aparecer na tela. Se o usuário já existir,
 * a senha é redefinida, ele vira administrador ativo e as sessões dele são
 * encerradas (serve para recuperar o acesso). Usa a conexão do .env.local.
 *
 * Sem terminal interativo (ex.: automação), a senha é lida da variável
 * CARTOES_ADMIN_SENHA ou da primeira linha da entrada padrão.
 */
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import sql from "mssql";
import { AUTH_TABLES, normalizeUsername, USERNAME_PATTERN } from "../lib/auth-schema.ts";
import { hashPassword, passwordProblem } from "../lib/password.ts";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const envFile = join(root, ".env.local");
// Variáveis já definidas no ambiente têm prioridade sobre o .env.local.
if (existsSync(envFile)) process.loadEnvFile(envFile);

function fail(message: string): never {
  console.error(`Erro: ${message}`);
  process.exit(1);
}

function askHidden(question: string): Promise<string> {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    process.stdout.write(question);
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding("utf8");
    let value = "";
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.off("data", onData);
      process.stdout.write("\n");
    };
    function onData(chunk: string) {
      for (const ch of chunk) {
        if (ch === "\r" || ch === "\n") {
          cleanup();
          resolve(value);
          return;
        }
        if (ch === "\u0003") {
          cleanup();
          process.exit(130); // Ctrl+C
        }
        if (ch === "\u007f" || ch === "\b") value = value.slice(0, -1);
        else value += ch;
      }
    }
    stdin.on("data", onData);
  });
}

async function readPassword(): Promise<string> {
  if (process.env.CARTOES_ADMIN_SENHA) return process.env.CARTOES_ADMIN_SENHA;
  if (process.stdin.isTTY) {
    const first = await askHidden("Senha: ");
    const second = await askHidden("Confirme a senha: ");
    if (first !== second) fail("as senhas não conferem.");
    return first;
  }
  let input = "";
  for await (const chunk of process.stdin) input += chunk;
  return input.split(/\r?\n/)[0];
}

const [usernameArg, ...nameParts] = process.argv.slice(2);
const username = normalizeUsername(usernameArg);
const name = nameParts.join(" ").trim();
if (!username) {
  fail('informe o usuário. Exemplo: npm run criar-admin -- admin "Nome Completo"');
}
if (!USERNAME_PATTERN.test(username)) {
  fail("usuário inválido: use de 3 a 100 letras minúsculas, números, ponto, hífen ou sublinhado.");
}

const password = await readPassword();
const problem = passwordProblem(password);
if (problem) fail(problem);

const rawServer = process.env.CARTOES_SQL_SERVER || "localhost";
const [server, instanceName] = rawServer.split("\\");
if (!process.env.CARTOES_SQL_USER) fail("defina CARTOES_SQL_USER e CARTOES_SQL_PASSWORD no .env.local.");

const pool = await new sql.ConnectionPool({
  server,
  port: instanceName ? undefined : Number(process.env.CARTOES_SQL_PORT || 1433),
  database: process.env.CARTOES_SQL_DATABASE || "CartoesDB",
  user: process.env.CARTOES_SQL_USER,
  password: process.env.CARTOES_SQL_PASSWORD || "",
  options: { encrypt: true, trustServerCertificate: true, instanceName: instanceName || undefined },
}).connect();

try {
  for (const statement of AUTH_TABLES) await pool.request().batch(statement);
  const hash = await hashPassword(password);
  const existing = await pool.request().input("u", sql.NVarChar(100), username)
    .query("SELECT id, name FROM dbo.users WHERE username = @u");
  const row = existing.recordset[0];
  if (row) {
    await pool.request()
      .input("id", sql.Int, row.id)
      .input("hash", sql.VarChar(255), hash)
      .input("name", sql.NVarChar(150), name || row.name)
      .query(`UPDATE dbo.users SET password_hash = @hash, name = @name, is_admin = 1, active = 1
              WHERE id = @id;
              DELETE FROM dbo.sessions WHERE user_id = @id;`);
    console.log(`Usuário "${username}" atualizado: senha redefinida, administrador ativo.`);
  } else {
    if (!name) fail('informe também o nome. Exemplo: npm run criar-admin -- admin "Nome Completo"');
    await pool.request()
      .input("u", sql.NVarChar(100), username)
      .input("name", sql.NVarChar(150), name.slice(0, 150))
      .input("hash", sql.VarChar(255), hash)
      .query(`INSERT INTO dbo.users(username, name, password_hash, is_admin)
              VALUES (@u, @name, @hash, 1)`);
    console.log(`Administrador "${username}" criado.`);
  }
} finally {
  await pool.close();
}
