import { getPurchaseDetail, UserError } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

export async function GET(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    const detail = await getPurchaseDetail(requireId(id));
    if (!detail) throw new UserError("Compra não encontrada.");
    return detail;
  });
}
