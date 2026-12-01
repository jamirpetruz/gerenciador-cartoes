import { removeCredit } from "@/lib/db";
import { handle, requireId } from "@/lib/api";

/** Exclui um estorno avulso. */
export async function POST(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await ctx.params;
    await removeCredit(requireId(id), user.name);
    return { ok: true };
  });
}
