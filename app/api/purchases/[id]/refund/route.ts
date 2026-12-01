import { refundPurchase } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

/** Estorna a compra inteira. Body: { reason } */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await ctx.params;
    const body = await request.json();
    const plan = await refundPurchase(requireId(id), body.reason, user.name);
    return { ok: true, plan };
  });
}
