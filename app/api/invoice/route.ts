import { getInvoice, getInvoiceCredits } from "@/lib/db";
import { handle, optionalId, parseYearMonth } from "@/lib/api";

export async function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    const { year, month } = parseYearMonth(params);
    const cardId = optionalId(params.get("cardId"));
    const [installments, credits] = await Promise.all([
      getInvoice(year, month, cardId),
      getInvoiceCredits(year, month, cardId),
    ]);
    return { installments, credits };
  });
}
