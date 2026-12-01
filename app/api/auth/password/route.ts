import { changeOwnPassword } from "@/lib/users";
import { handle } from "@/lib/api";

/** Troca da própria senha. Body: { currentPassword, newPassword } */
export async function POST(request: Request) {
  return handle(async (user) => {
    const body = await request.json();
    await changeOwnPassword(user.id, body.currentPassword, body.newPassword);
    return { ok: true };
  });
}
