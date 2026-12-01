import { updateUser } from "@/lib/users";
import { handle, requireId } from "@/lib/api";

/** Body (todos opcionais): { name, isAdmin, active, password } */
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (actor) => {
    const { id } = await ctx.params;
    const body = await request.json();
    await updateUser(actor.id, requireId(id), {
      name: body.name,
      isAdmin: body.isAdmin,
      active: body.active,
      password: body.password,
    });
    return { ok: true };
  }, { admin: true });
}
