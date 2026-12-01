import { handle } from "@/lib/api";

/** Usuário da sessão atual (401 se não houver). */
export async function GET() {
  return handle((user) => ({ username: user.username, name: user.name, is_admin: user.is_admin }));
}
