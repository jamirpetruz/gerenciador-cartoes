import { revertRefund } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

/** Desfaz o estorno da compra inteira. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await ctx.params;
    await revertRefund(requireId(id), user.name);
    return { ok: true };
  });
}
