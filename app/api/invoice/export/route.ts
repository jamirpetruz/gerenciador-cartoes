import ExcelJS from "exceljs";
import { getCard, getInvoice, getInvoiceCredits, UserError } from "@/lib/db";
import { handle, optionalId, parseYearMonth } from "@/lib/api";
import { ALL_CARDS, cardLabel, monthLabel } from "@/lib/format";

const MONEY_FMT = '"R$" #,##0.00';

type ExportRow = {
  card: string;
  description: string;
  responsible: string;
  installment: string;
  amount_cents: number;
  status: "Paga" | "Pendente" | "Estornada" | "Estorno";
  purchase_date: string;
};

export async function GET(request: Request) {
  return handle(async () => {
    const params = new URL(request.url).searchParams;
    const { year, month } = parseYearMonth(params);
    const cardId = optionalId(params.get("cardId"));

    const [installments, credits] = await Promise.all([
      getInvoice(year, month, cardId),
      getInvoiceCredits(year, month, cardId),
    ]);
    const rows: ExportRow[] = [
      ...installments.map((r) => ({
        card: r.card,
        description: r.description,
        responsible: r.responsible,
        installment: `${r.installment_number}/${r.installments_count}`,
        amount_cents: r.amount_cents,
        status: (r.paid ? "Paga" : r.refunded ? "Estornada" : "Pendente") as ExportRow["status"],
        purchase_date: r.purchase_date,
      })),
      ...credits.map((c) => ({
        card: c.card,
        description: c.description,
        responsible: c.responsible,
        installment: "Estorno",
        amount_cents: -c.amount_cents, // crédito: valor negativo
        status: "Estorno" as const,
        purchase_date: c.purchase_date,
      })),
    ];
    if (rows.length === 0) throw new UserError("Não há lançamentos na fatura exibida.");
    const card = cardId ? await getCard(cardId) : null;
    const label = card ? cardLabel(card) : ALL_CARDS;

    const mm = String(month).padStart(2, "0");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet(`Fatura ${mm}-${year}`);

    ws.getCell("A1").value = `Fatura ${monthLabel(year, month)} — ${label}`;
    ws.getCell("A1").font = { bold: true, size: 14 };

    const headerRow = 3;
    const headers = ["Cartão", "Descrição", "Responsável", "Parcela",
      "Valor (R$)", "Situação", "Data da compra"];
    headers.forEach((title, i) => {
      const c = ws.getRow(headerRow).getCell(i + 1);
      c.value = title;
      c.font = { bold: true, color: { argb: "FFFFFFFF" } };
      c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F4E78" } };
      c.alignment = { horizontal: "center" };
    });

    rows.forEach((r, idx) => {
      const row = ws.getRow(headerRow + 1 + idx);
      const [y, m, d] = r.purchase_date.split("-").map(Number);
      row.getCell(1).value = r.card;
      row.getCell(2).value = r.description;
      row.getCell(3).value = r.responsible;
      row.getCell(4).value = r.installment;
      row.getCell(5).value = r.amount_cents / 100;
      row.getCell(5).numFmt = MONEY_FMT;
      row.getCell(6).value = r.status;
      row.getCell(7).value = new Date(Date.UTC(y, m - 1, d));
      row.getCell(7).numFmt = "dd/mm/yyyy";
    });

    const first = headerRow + 1;
    const last = headerRow + rows.length;
    const total = rows.reduce((s, r) => s + r.amount_cents, 0);
    // "Estornada" ainda não foi paga e é zerada pelo "Estorno" (negativo).
    const pending = rows
      .filter((r) => r.status !== "Paga")
      .reduce((s, r) => s + r.amount_cents, 0);

    const totalRow = ws.getRow(last + 2);
    totalRow.getCell(4).value = "Total";
    totalRow.getCell(4).font = { bold: true };
    totalRow.getCell(5).value = { formula: `SUM(E${first}:E${last})`, result: total / 100 };
    totalRow.getCell(5).numFmt = MONEY_FMT;
    totalRow.getCell(5).font = { bold: true };

    const pendingRow = ws.getRow(last + 3);
    pendingRow.getCell(4).value = "Pendente";
    pendingRow.getCell(4).font = { bold: true };
    pendingRow.getCell(5).value = {
      formula: `SUMIF(F${first}:F${last},"Pendente",E${first}:E${last})` +
        `+SUMIF(F${first}:F${last},"Estornada",E${first}:E${last})` +
        `+SUMIF(F${first}:F${last},"Estorno",E${first}:E${last})`,
      result: pending / 100,
    };
    pendingRow.getCell(5).numFmt = MONEY_FMT;
    pendingRow.getCell(5).font = { bold: true };

    [22, 38, 22, 10, 16, 12, 16].forEach((w, i) => (ws.getColumn(i + 1).width = w));
    ws.views = [{ state: "frozen", ySplit: headerRow }];

    const buffer = await wb.xlsx.writeBuffer();
    return new Response(buffer as ArrayBuffer, {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": `attachment; filename="fatura_${year}-${mm}.xlsx"`,
      },
    });
  });
}
