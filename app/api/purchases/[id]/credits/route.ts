import { addCredit, UserError } from "@/lib/db";
import { handle, requireId } from "@/lib/api";
import { moneyToCents } from "@/lib/format";

/** Estorno avulso. Body: { value, year, month, description } */
export async function POST(request: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async (user) => {
    const { id } = await ctx.params;
    const body = await request.json();
    let cents: number;
    try {
      cents = moneyToCents(String(body.value ?? ""));
    } catch (e) {
      throw new UserError((e as Error).message);
    }
    const year = Number(body.year);
    const month = Number(body.month);
    if (!Number.isInteger(month) || month < 1 || month > 12 ||
        !Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new UserError("Informe um mês e ano válidos.");
    }
    await addCredit(requireId(id), year, month, cents, body.description, user.name);
    return { ok: true, cents, year, month };
  });
}
