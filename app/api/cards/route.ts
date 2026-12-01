import { addCard, listCards, UserError } from "@/lib/db";
import { handle } from "@/lib/api";

export async function GET() {
  return handle(() => listCards());
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = await request.json();
    const name = String(body.name ?? "").trim();
    const owner = String(body.owner ?? "").trim();
    const due = Number(body.dueDay);
    if (!name || !owner) throw new UserError("Preencha o nome do cartão e o proprietário.");
    if (!Number.isInteger(due) || due < 1 || due > 31) {
      throw new UserError("O dia de vencimento deve estar entre 1 e 31.");
    }
    await addCard(name, owner, due);
    return { ok: true };
  });
}
