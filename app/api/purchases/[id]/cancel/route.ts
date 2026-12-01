import { cancelInstallments, UserError } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

/** Body: { reason, installmentIds?: number[] } — sem ids cancela todas as pendentes. */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await ctx.params;
    const body = await request.json();
    let ids: number[] | null = null;
    if (Array.isArray(body.installmentIds)) {
      ids = body.installmentIds.map(Number);
      if (!ids!.length || ids!.some((n) => !Number.isInteger(n) || n <= 0)) {
        throw new UserError("Selecione uma ou mais parcelas.");
      }
    }
    const count = await cancelInstallments(requireId(id), body.reason, user.name, ids);
    return { ok: true, count };
  });
}
