import { createUser, listUsers } from "@/lib/users";
import { handle } from "@/lib/api";

export async function GET() {
  return handle(() => listUsers(), { admin: true });
}

/** Body: { username, name, password, isAdmin } */
export async function POST(request: Request) {
  return handle(async () => {
    const body = await request.json();
    await createUser(body);
    return { ok: true };
  }, { admin: true });
}
