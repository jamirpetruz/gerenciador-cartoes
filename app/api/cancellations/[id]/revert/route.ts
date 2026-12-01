import { revertCancellation } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

/** Desfaz um cancelamento. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await ctx.params;
    await revertCancellation(requireId(id), user.name);
    return { ok: true };
  });
}
