import { login } from "@/lib/auth";
import { clientIp, handlePublic, isHttps } from "@/lib/api";

/** Body: { username, password }. Grava o cookie de sessão. */
export async function POST(request: Request) {
  return handlePublic(async () => {
    const body = await request.json().catch(() => ({}));
    const user = await login(body.username, body.password, clientIp(request), isHttps(request));
    return { ok: true, user: { name: user.name, is_admin: user.is_admin } };
  });
}
