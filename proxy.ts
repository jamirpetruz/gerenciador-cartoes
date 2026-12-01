import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE } from "./lib/auth-constants";

/**
 * Checagem rápida, antes de renderizar: sem cookie de sessão, telas vão para
 * o login e a API responde 401. A validação real da sessão (no banco) é feita
 * em lib/auth.ts, pelo layout das telas e por cada rota da API.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

  const { pathname, search } = request.nextUrl;
  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Faça login para continuar." }, { status: 401 });
  }
  const url = new URL("/login", request.url);
  if (pathname !== "/") url.searchParams.set("next", pathname + search);
  return NextResponse.redirect(url);
}

export const config = {
  // Tudo, menos a tela de login, a rota de login e os arquivos estáticos.
  matcher: ["/((?!login$|api/auth/login$|api/auth/logout$|_next/static|_next/image|favicon\\.ico$).*)"],
};
