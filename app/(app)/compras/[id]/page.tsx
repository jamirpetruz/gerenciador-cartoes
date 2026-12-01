"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { api, askReason, errorText, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";
import { formatDateTime, isoToBr, money, monthLabel, STATUS_LABELS } from "@/lib/format";

type Installment = {
  id: number;
  installment_number: number;
  invoice_year: number;
  invoice_month: number;
  amount_cents: number;
  paid: boolean;
  cancelled: boolean;
};
type Cancellation = {
  id: number;
  cancelled_at: string;
  cancelled_by: string;
  scope: "total" | "parcial";
  installments_count: number;
  amount_cents: number;
  reason: string;
  reverted_at: string | null;
  reverted_by: string | null;
};
type Credit = {
  id: number;
  invoice_year: number;
  invoice_month: number;
  amount_cents: number;
  description: string;
  created_by: string;
  created_at: string;
  removed_by: string | null;
  removed_at: string | null;
  refund_id: number | null;
};
type RefundLine = { kind: "pending" | "paid"; year: number; month: number; amount: number };
type Detail = {
  purchase: {
    id: number;
    purchase_date: string;
    card: string;
    description: string;
    responsible: string;
    total_cents: number;
    installments_count: number;
    status: string;
  };
  installments: Installment[];
  cancellations: Cancellation[];
  credits: Credit[];
  refund: { id: number; amount_cents: number; reason: string; created_by: string; created_at: string } | null;
  openInvoice: [number, number];
  refundPlan: RefundLine[];
};

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));
const post = (url: string, body: object) =>
  api<{ count?: number; plan?: RefundLine[] }>(url, { method: "POST", body: JSON.stringify(body) });

export default function GerenciarCompraPage() {
  const { id } = useParams<{ id: string }>();
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [credit, setCredit] = useState({ value: "", month: "", year: "", description: "" });

  const load = useCallback(async () => {
    try {
      const d = await api<Detail>(`/api/purchases/${id}`);
      setDetail(d);
      setSelected(new Set());
      setCredit({
        value: "",
        month: String(d.openInvoice[1]).padStart(2, "0"),
        year: String(d.openInvoice[0]),
        description: `Estorno - ${d.purchase.description}`,
      });
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  /** Executa uma ação, mostra o resultado e recarrega a compra. */
  async function run(action: () => Promise<string>) {
    setBusy(true);
    try {
      const message = await action();
      if (message) setNotice({ kind: "success", text: message });
      await load();
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  if (!detail) {
    return (
      <section>
        <NoticeBar notice={notice} onClose={() => setNotice(null)} />
        <p className="muted">{notice ? "" : "Carregando…"}</p>
        <Link href="/compras" className="link">← Voltar para Compras</Link>
      </section>
    );
  }

  const { purchase, installments, cancellations, credits, refund, refundPlan } = detail;
  const activeCredits = credits.filter((c) => !c.removed_at);
  const creditTotal = activeCredits.reduce((s, c) => s + c.amount_cents, 0);
  const status = refund ? "refunded" : purchase.status;
  const pendingInstallments = installments.filter((r) => !r.cancelled && !r.paid);

  // ------------------------------------------------------------ cancelar
  function cancel(ids: number[] | null) {
    if (refund) {
      setNotice({ kind: "info", text: "Esta compra foi estornada. Desfaça o estorno da compra " +
        "antes de cancelar parcelas." });
      return;
    }
    const targets = ids === null
      ? pendingInstallments
      : installments.filter((r) => ids.includes(r.id));
    if (!targets.length) {
      setNotice({ kind: "info", text: ids === null
        ? "Não há parcelas pendentes para cancelar."
        : "Selecione uma ou mais parcelas pendentes." });
      return;
    }
    const targetIds = new Set(targets.map((r) => r.id));
    const paid = installments.filter((r) => r.paid && !r.cancelled);
    const remaining = pendingInstallments.filter((r) => !targetIds.has(r.id));
    const total = targets.reduce((s, r) => s + r.amount_cents, 0);
    let msg = `Cancelar ${targets.length} parcela(s) pendente(s) da compra "${purchase.description}"?\n\n` +
      `Parcelas: ${targets.map((r) => r.installment_number).join(", ")}\nValor: ${money(total)}\n\n` +
      "Elas sairão das faturas.";
    if (paid.length) {
      msg += `\n\n${paid.length} parcela(s) já paga(s) continuam nas faturas. ` +
        "Para devolver um valor pago, registre um estorno.";
    }
    if (remaining.length) msg += `\n\n${remaining.length} parcela(s) pendente(s) continuarão ativas.`;
    if (!window.confirm(msg)) return;
    const reason = askReason("Informe o motivo do cancelamento (obrigatório):");
    if (!reason) return;
    run(async () => {
      const res = await post(`/api/purchases/${purchase.id}/cancel`, {
        reason, ...(ids === null ? {} : { installmentIds: ids }),
      });
      return `${res.count} parcela(s) cancelada(s).`;
    });
  }

  function revertCancellation(c: Cancellation) {
    if (!window.confirm(`Desfazer o cancelamento de ${formatDateTime(c.cancelled_at)}?\n\n` +
      `${c.installments_count} parcela(s), total ${money(c.amount_cents)}, voltarão para as faturas originais.`)) {
      return;
    }
    run(async () => {
      await post(`/api/cancellations/${c.id}/revert`, {});
      return "Cancelamento desfeito: as parcelas voltaram para as faturas.";
    });
  }

  // ------------------------------------------------------------- estornos
  function refundAll() {
    if (activeCredits.length) {
      setNotice({ kind: "info", text: `Esta compra já tem estornos avulsos (${money(creditTotal)}). ` +
        "Exclua-os antes de estornar a compra inteira." });
      return;
    }
    if (!refundPlan.length) {
      setNotice({ kind: "info", text: "Não há parcelas ativas para estornar." });
      return;
    }
    const pending = refundPlan.filter((p) => p.kind === "pending");
    const paid = refundPlan.find((p) => p.kind === "paid");
    const total = refundPlan.reduce((s, p) => s + p.amount, 0);
    let msg = `Estornar a compra "${purchase.description}" (${money(total)})?\n`;
    if (pending.length) {
      msg += `\n• ${pending.length} parcela(s) pendente(s): crédito na própria fatura, total ` +
        `${money(pending.reduce((s, p) => s + p.amount, 0))}\n   Faturas: ` +
        pending.map((p) => monthLabel(p.year, p.month)).join(", ");
    }
    if (paid) {
      msg += `\n• Parcelas já pagas: crédito de ${money(paid.amount)} na fatura aberta ` +
        monthLabel(paid.year, paid.month);
    }
    const cancelledCount = installments.filter((r) => r.cancelled).length;
    if (cancelledCount) msg += `\n\n${cancelledCount} parcela(s) cancelada(s) ficam de fora.`;
    msg += "\n\nO estorno pode ser desfeito depois nesta página.";
    if (!window.confirm(msg)) return;
    const reason = askReason("Informe o motivo do estorno (obrigatório):");
    if (!reason) return;
    run(async () => {
      const res = await post(`/api/purchases/${purchase.id}/refund`, { reason });
      const plan = res.plan ?? [];
      return `${plan.length} lançamento(s) de estorno gerado(s), total ` +
        `${money(plan.reduce((s, p) => s + p.amount, 0))}.`;
    });
  }

  function addCredit(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await post(`/api/purchases/${purchase.id}/credits`, credit);
      return `Estorno lançado na fatura ${credit.month}/${credit.year}.`;
    });
  }

  function removeCredit(c: Credit) {
    if (c.refund_id) {
      const launches = activeCredits.filter((x) => x.refund_id === c.refund_id);
      if (!window.confirm("Este lançamento faz parte do estorno da compra.\n\n" +
        `Desfazer o estorno inteiro? Os ${launches.length} lançamento(s), total ` +
        `${money(launches.reduce((s, x) => s + x.amount_cents, 0))}, sairão das faturas.`)) {
        return;
      }
      run(async () => {
        await post(`/api/refunds/${c.refund_id}/revert`, {});
        return "O estorno da compra foi desfeito.";
      });
      return;
    }
    if (!window.confirm(`Excluir o estorno de ${money(c.amount_cents)} da fatura ` +
      `${monthLabel(c.invoice_year, c.invoice_month)}?`)) {
      return;
    }
    run(async () => {
      await post(`/api/credits/${c.id}/remove`, {});
      return "Estorno excluído.";
    });
  }

  function toggle(idValue: number) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(idValue)) next.delete(idValue);
      else next.add(idValue);
      return next;
    });
  }

  return (
    <section>
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <Link href="/compras" className="link">← Voltar para Compras</Link>

      <div className="panel purchase-head">
        <h2>{purchase.description}</h2>
        <p className="muted">
          {purchase.card} · Compra em {isoToBr(purchase.purchase_date)} · Responsável: {purchase.responsible}
          {" "}· Total {money(purchase.total_cents)} em {purchase.installments_count}x
          {" "}· Situação: <strong>{STATUS_LABELS[status] ?? status}</strong>
          {!refund && creditTotal > 0 && <> · Estornos: {money(creditTotal)}</>}
        </p>
        {refund && (
          <p className="muted">
            Estornada em {formatDateTime(refund.created_at)} por {refund.created_by}
            {" "}({money(refund.amount_cents)}). Motivo: {refund.reason}
          </p>
        )}
      </div>

      {/* --------------------------------------------------------- parcelas */}
      <div className="panel">
        <h2>Parcelas</h2>
        <div className="table-wrap flat">
          <table>
            <thead>
              <tr><th></th><th>Parcela</th><th>Fatura</th><th className="num">Valor</th><th>Situação</th></tr>
            </thead>
            <tbody>
              {installments.map((r) => {
                const label = r.cancelled ? "Cancelada" : r.paid ? "Paga" : refund ? "Estornada" : "Pendente";
                const kind = r.cancelled || (refund && !r.paid) ? "muted-row" : r.paid ? "paid" : "pending";
                const selectable = !r.cancelled && !r.paid && !refund;
                return (
                  <tr key={r.id} className={kind}>
                    <td>
                      <input type="checkbox" aria-label={`Selecionar parcela ${r.installment_number}`}
                             disabled={!selectable} checked={selected.has(r.id)}
                             onChange={() => toggle(r.id)} />
                    </td>
                    <td>{r.installment_number}/{purchase.installments_count}</td>
                    <td>{monthLabel(r.invoice_year, r.invoice_month)}</td>
                    <td className="num">{money(r.amount_cents)}</td>
                    <td>{label}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="footer">
          <span className="muted">
            Parcelas pagas continuam nas faturas; para devolver valor pago, use os estornos.
          </span>
          <span className="button-row">
            <button type="button" className="primary" disabled={busy || !selected.size}
                    onClick={() => cancel([...selected])}>
              Cancelar selecionadas
            </button>
            <button type="button" disabled={busy} onClick={() => cancel(null)}>
              Cancelar todas as pendentes
            </button>
          </span>
        </div>
      </div>

      {/* ---------------------------------------------------- cancelamentos */}
      <div className="panel">
        <h2>Cancelamentos</h2>
        <div className="table-wrap flat">
          <table>
            <thead>
              <tr>
                <th>Data</th><th>Usuário</th><th>Tipo</th><th>Parcelas</th>
                <th className="num">Valor</th><th>Motivo</th><th>Situação</th><th></th>
              </tr>
            </thead>
            <tbody>
              {cancellations.length === 0 && (
                <tr><td colSpan={8} className="empty">Nenhum cancelamento.</td></tr>
              )}
              {cancellations.map((c) => (
                <tr key={c.id} className={c.reverted_at ? "muted-row" : ""}>
                  <td>{formatDateTime(c.cancelled_at)}</td>
                  <td>{c.cancelled_by}</td>
                  <td>{c.scope === "total" ? "Total" : "Parcial"}</td>
                  <td>{c.installments_count}</td>
                  <td className="num">{money(c.amount_cents)}</td>
                  <td>{c.reason}</td>
                  <td>
                    {c.reverted_at
                      ? `Desfeito em ${formatDateTime(c.reverted_at)} por ${c.reverted_by}`
                      : "Ativo"}
                  </td>
                  <td className="actions">
                    {!c.reverted_at && (
                      <button type="button" className="small" disabled={busy}
                              onClick={() => revertCancellation(c)}>
                        Desfazer
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* --------------------------------------------------------- estornos */}
      <div className="panel">
        <h2>Estornos</h2>
        <div className="table-wrap flat">
          <table>
            <thead>
              <tr>
                <th>Fatura</th><th className="num">Valor</th><th>Descrição</th><th>Origem</th>
                <th>Registrado</th><th>Situação</th><th></th>
              </tr>
            </thead>
            <tbody>
              {credits.length === 0 && (
                <tr><td colSpan={7} className="empty">Nenhum estorno.</td></tr>
              )}
              {credits.map((c) => (
                <tr key={c.id} className={c.removed_at ? "muted-row" : ""}>
                  <td>{monthLabel(c.invoice_year, c.invoice_month)}</td>
                  <td className="num">{money(c.amount_cents)}</td>
                  <td>{c.description}</td>
                  <td>{c.refund_id ? "Estorno da compra" : "Avulso"}</td>
                  <td>{formatDateTime(c.created_at)} por {c.created_by}</td>
                  <td>
                    {c.removed_at
                      ? `Excluído em ${formatDateTime(c.removed_at)} por ${c.removed_by}`
                      : "Ativo"}
                  </td>
                  <td className="actions">
                    {!c.removed_at && (
                      <button type="button" className="small danger" disabled={busy}
                              onClick={() => removeCredit(c)}>
                        {c.refund_id ? "Desfazer estorno" : "Excluir"}
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="footer">
          <span className="muted">Estornos entram como crédito (valor negativo) nas faturas.</span>
          <button type="button" className="primary" disabled={busy || !!refund} onClick={refundAll}>
            Estornar compra inteira…
          </button>
        </div>

        {!refund && (
          <form className="credit-form" onSubmit={addCredit}>
            <h3>Estorno avulso</h3>
            <div className="filters">
              <label>
                Valor (até {money(purchase.total_cents - creditTotal)})
                <input inputMode="decimal" placeholder="0,00" value={credit.value} required
                       onChange={(e) => setCredit({ ...credit, value: e.target.value })} />
              </label>
              <label>
                Mês
                <select value={credit.month}
                        onChange={(e) => setCredit({ ...credit, month: e.target.value })}>
                  {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
                </select>
              </label>
              <label>
                Ano
                <input className="narrow" inputMode="numeric" value={credit.year} required
                       onChange={(e) => setCredit({ ...credit, year: e.target.value })} />
              </label>
              <label className="grow">
                Descrição
                <input value={credit.description} maxLength={300} required
                       onChange={(e) => setCredit({ ...credit, description: e.target.value })} />
              </label>
              <button type="submit" disabled={busy}>Registrar estorno avulso</button>
            </div>
          </form>
        )}
      </div>
    </section>
  );
}
