import "server-only";
import { connection } from "next/server";
import { UserError } from "./db";
import { AuthError, requireSession, type SessionUser } from "./auth";

function errorResponse(err: unknown): Response {
  if (err instanceof AuthError) {
    return Response.json({ error: err.message }, { status: err.status });
  }
  if (err instanceof UserError) {
    return Response.json({ error: err.message }, { status: 400 });
  }
  console.error(err);
  const message = err instanceof Error ? err.message : String(err);
  return Response.json({ error: `Erro no servidor: ${message}` }, { status: 500 });
}

function toResponse(result: unknown): Response {
  if (result instanceof Response) return result;
  return Response.json(result ?? { ok: true });
}

/**
 * Executa o handler só com sessão válida (admin: true exige administrador)
 * e converte erros em JSON ({ error }). Toda rota protegida usa isto.
 */
export async function handle(
  fn: (user: SessionUser) => Promise<unknown> | unknown,
  options: { admin?: boolean } = {}
): Promise<Response> {
  await connection(); // sempre em tempo de requisição (consulta ao banco)
  try {
    const user = await requireSession(options);
    return toResponse(await fn(user));
  } catch (err) {
    return errorResponse(err);
  }
}

/** Para as poucas rotas sem sessão (login e logout). */
export async function handlePublic(fn: () => Promise<unknown> | unknown): Promise<Response> {
  await connection();
  try {
    return toResponse(await fn());
  } catch (err) {
    return errorResponse(err);
  }
}

export function optionalId(value: string | null): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

export function requireId(value: string): number {
  const n = optionalId(value);
  if (!n) throw new UserError("Identificador inválido.");
  return n;
}

export function parseYearMonth(params: URLSearchParams): { year: number; month: number } {
  const year = Number(params.get("year"));
  const month = Number(params.get("month"));
  if (!Number.isInteger(month) || month < 1 || month > 12 ||
      !Number.isInteger(year) || year < 2000 || year > 2100) {
    throw new UserError("Informe um mês e ano válidos.");
  }
  return { year, month };
}

/** IP do cliente (para o limite de tentativas de login). */
export function clientIp(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0].trim() ||
    request.headers.get("x-real-ip") || "local";
}

/** Cookie com Secure quando o acesso é por HTTPS (direto ou atrás de proxy). */
export function isHttps(request: Request): boolean {
  const forwarded = request.headers.get("x-forwarded-proto");
  return (forwarded ?? new URL(request.url).protocol.replace(":", "")) === "https";
}
