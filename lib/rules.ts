// Regras de negócio puras (sem banco), iguais às do gerenciador_cartoes_sqlserver.py.
import { addMonths } from "./format";

/**
 * Fatura que recebe um lançamento feito hoje: a deste mês ou, se o
 * vencimento do cartão já passou, a do próximo mês.
 */
export function firstInvoice(dueDay: number, today: Date = new Date()): [number, number] {
  const offset = today.getDate() > dueDay ? 1 : 0;
  return addMonths(today.getFullYear(), today.getMonth() + 1, offset);
}

export type PlanInstallment = {
  installment_number: number;
  invoice_year: number;
  invoice_month: number;
  amount_cents: number;
  paid: boolean;
  cancelled: boolean;
};

export type RefundLine = {
  kind: "pending" | "paid";
  year: number;
  month: number;
  amount: number;
  description: string;
};

/**
 * Lançamentos do estorno da compra inteira (parcelas canceladas ficam de fora):
 * - cada parcela pendente recebe um crédito na própria fatura (fica zerada);
 * - o valor das parcelas já pagas volta somado num crédito na fatura aberta.
 */
export function buildRefundPlan(
  description: string,
  installmentsCount: number,
  installments: PlanInstallment[],
  openInvoice: [number, number]
): RefundLine[] {
  const plan: RefundLine[] = [];
  const active = installments.filter((r) => !r.cancelled);
  for (const r of active) {
    if (!r.paid) {
      plan.push({
        kind: "pending",
        year: r.invoice_year,
        month: r.invoice_month,
        amount: r.amount_cents,
        description: `Estorno parcela ${r.installment_number}/${installmentsCount} - ${description}`.slice(0, 300),
      });
    }
  }
  const paid = active.filter((r) => r.paid);
  if (paid.length) {
    const numbers = paid.map((r) => r.installment_number).join(", ");
    const label = paid.length > 1
      ? `Estorno parcelas pagas (${numbers})`
      : `Estorno parcela paga ${numbers}/${installmentsCount}`;
    plan.push({
      kind: "paid",
      year: openInvoice[0],
      month: openInvoice[1],
      amount: paid.reduce((s, r) => s + r.amount_cents, 0),
      description: `${label} - ${description}`.slice(0, 300),
    });
  }
  return plan;
}

/** Data/hora local no formato 'YYYY-MM-DDTHH:MM:SS' (como no Python). */
export function nowIso(d: Date = new Date()): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}` +
    `T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}
