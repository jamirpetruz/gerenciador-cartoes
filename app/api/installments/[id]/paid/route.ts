import { setPaid } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const body = await request.json();
    await setPaid(requireId(id), Boolean(body.paid));
    return { ok: true };
  });
}
