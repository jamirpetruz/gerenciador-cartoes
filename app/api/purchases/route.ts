import { addPurchase, listPurchases, UserError } from "@/lib/db";
import { handle, optionalId } from "@/lib/api";
import { moneyToCents } from "@/lib/format";

export async function GET(request: Request) {
  return handle(() => {
    const params = new URL(request.url).searchParams;
    return listPurchases(
      optionalId(params.get("cardId")),
      params.get("includeCancelled") === "1"
    );
  });
}

export async function POST(request: Request) {
  return handle(async () => {
    const body = await request.json();

    const cardId = optionalId(String(body.cardId ?? ""));
    if (!cardId) throw new UserError("Cadastre e selecione um cartão.");

    const purchaseDate = String(body.purchaseDate ?? "");
    const parsed = new Date(`${purchaseDate}T00:00:00`);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate) || Number.isNaN(parsed.getTime())) {
      throw new UserError("Data inválida.");
    }

    let totalCents: number;
    try {
      totalCents = moneyToCents(String(body.value ?? ""));
    } catch (e) {
      throw new UserError((e as Error).message);
    }

    const count = Number(body.count);
    if (!Number.isInteger(count) || count < 1 || count > 120) {
      throw new UserError("O número de parcelas deve estar entre 1 e 120.");
    }

    // As listas (web, desktop e Excel) mostram a descrição em uma linha só.
    const description = String(body.description ?? "").replace(/\s+/g, " ").trim();
    const responsible = String(body.responsible ?? "").trim();
    if (!description || !responsible) {
      throw new UserError("Preencha a descrição e o responsável.");
    }

    await addPurchase({ cardId, purchaseDate, totalCents, count, description, responsible });
    return { ok: true, count };
  });
}
