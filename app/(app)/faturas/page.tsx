"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { api, cardLabel, errorText, useCards, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";
import { ALL_CARDS, isoToBr, money, monthLabel } from "@/lib/format";

type InvoiceRow = {
  id: number;
  card: string;
  description: string;
  responsible: string;
  installment_number: number;
  installments_count: number;
  amount_cents: number;
  paid: boolean;
  purchase_date: string;
  refunded: boolean;
};

type InvoiceCredit = {
  id: number;
  card: string;
  description: string;
  responsible: string;
  amount_cents: number;
  purchase_date: string;
};

const MONTHS = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, "0"));

export default function FaturasPage() {
  const today = new Date();
  const { cards, error: cardsError } = useCards();
  const [month, setMonth] = useState(String(today.getMonth() + 1).padStart(2, "0"));
  const [year, setYear] = useState(String(today.getFullYear()));
  const [cardId, setCardId] = useState("");
  const [rows, setRows] = useState<InvoiceRow[]>([]);
  const [credits, setCredits] = useState<InvoiceCredit[]>([]);
  const [shown, setShown] = useState({ year: today.getFullYear(), month: today.getMonth() + 1 });
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const query = useCallback(
    () => `year=${encodeURIComponent(year)}&month=${Number(month)}${cardId ? `&cardId=${cardId}` : ""}`,
    [year, month, cardId]
  );

  const refresh = useCallback(async () => {
    const y = Number(year);
    const m = Number(month);
    if (!Number.isInteger(y) || y < 2000 || y > 2100) {
      setNotice({ kind: "error", text: "Informe um mês e ano válidos." });
      return;
    }
    setLoading(true);
    try {
      const data = await api<{ installments: InvoiceRow[]; credits: InvoiceCredit[] }>(
        `/api/invoice?${query()}`
      );
      setRows(data.installments);
      setCredits(data.credits);
      setShown({ year: y, month: m });
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    } finally {
      setLoading(false);
    }
  }, [year, month, query]);

  // Recarrega ao trocar mês ou cartão (o ano é consultado pelo botão).
  useEffect(() => {
    refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [month, cardId]);

  async function togglePaid(row: InvoiceRow) {
    if (row.refunded) {
      setNotice({
        kind: "info",
        text: "Esta parcela pertence a uma compra estornada e não pode ser marcada como paga " +
          "ou pendente. Para alterar, desfaça o estorno em Compras → Gerenciar.",
      });
      return;
    }
    try {
      await api(`/api/installments/${row.id}/paid`, {
        method: "PATCH",
        body: JSON.stringify({ paid: !row.paid }),
      });
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, paid: !r.paid } : r)));
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    }
  }

  async function exportExcel() {
    if (rows.length === 0 && credits.length === 0) {
      setNotice({ kind: "info", text: "Não há lançamentos na fatura exibida." });
      return;
    }
    try {
      const res = await fetch(`/api/invoice/export?${query()}`);
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `Erro ${res.status}`);
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `fatura_${year}-${month}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    }
  }

  const creditTotal = credits.reduce((s, c) => s + c.amount_cents, 0);
  const total = rows.reduce((s, r) => s + r.amount_cents, 0) - creditTotal;
  const pending = rows.reduce((s, r) => s + (r.paid ? 0 : r.amount_cents), 0) - creditTotal;
  const empty = rows.length === 0 && credits.length === 0;

  return (
    <section>
      <NoticeBar notice={notice ?? (cardsError ? { kind: "error", text: cardsError } : null)}
                 onClose={() => setNotice(null)} />

      <form className="filters" onSubmit={(e) => { e.preventDefault(); refresh(); }}>
        <label>
          Mês
          <select value={month} onChange={(e) => setMonth(e.target.value)}>
            {MONTHS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
        </label>
        <label>
          Ano
          <input className="narrow" inputMode="numeric" value={year}
                 onChange={(e) => setYear(e.target.value)} />
        </label>
        <label>
          Cartão
          <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">{ALL_CARDS}</option>
            {cards.map((c) => <option key={c.id} value={c.id}>{cardLabel(c)}</option>)}
          </select>
        </label>
        <button type="submit" className="primary" disabled={loading}>Consultar fatura</button>
        <span className="spacer" />
        <button type="button" onClick={exportExcel}>Exportar para Excel</button>
      </form>

      <div className="totals">
        <span>Fatura de {monthLabel(shown.year, shown.month)}</span>
        <span>
          {money(total)} <small>| Pendente: {money(pending)}</small>
          {creditTotal > 0 && <small> | Estornos: {money(-creditTotal)}</small>}
        </span>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Cartão</th><th>Descrição</th><th>Responsável</th><th>Parcela</th>
              <th className="num">Valor</th><th>Situação</th><th>Data da compra</th>
            </tr>
          </thead>
          <tbody>
            {empty && (
              <tr><td colSpan={7} className="empty">
                {loading ? "Carregando…" : "Nenhum lançamento nesta fatura."}
              </td></tr>
            )}
            {rows.map((r) => {
              const kind = r.paid ? "paid" : r.refunded ? "refunded" : "pending";
              const label = r.paid ? "Paga" : r.refunded ? "Estornada" : "Pendente";
              return (
                <tr key={`i${r.id}`} className={kind} onDoubleClick={() => togglePaid(r)}>
                  <td>{r.card}</td>
                  <td>{r.description}</td>
                  <td>{r.responsible}</td>
                  <td>{r.installment_number}/{r.installments_count}</td>
                  <td className="num">{money(r.amount_cents)}</td>
                  <td>
                    {r.refunded ? (
                      <span className={`badge ${kind}`}
                            title="Compra estornada: o pagamento não pode ser alterado">
                        {label}
                      </span>
                    ) : (
                      <button type="button" className={`badge ${kind}`}
                              title="Clique para alternar entre pendente e paga"
                              onClick={() => togglePaid(r)}>
                        {label}
                      </button>
                    )}
                  </td>
                  <td>{isoToBr(r.purchase_date)}</td>
                </tr>
              );
            })}
            {credits.map((c) => (
              <tr key={`c${c.id}`} className="credit">
                <td>{c.card}</td>
                <td>{c.description}</td>
                <td>{c.responsible}</td>
                <td>Estorno</td>
                <td className="num">{money(-c.amount_cents)}</td>
                <td><span className="badge credit">Estorno</span></td>
                <td>{isoToBr(c.purchase_date)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="footer">
        <span className="muted">
          Clique na situação (ou dê duplo clique na linha) para alternar entre pendente e paga.
          Estornos aparecem em azul; parcelas estornadas não podem ser pagas
          (gerencie em <Link href="/compras" className="link">Compras</Link>).
        </span>
        <button type="button" onClick={refresh}>Atualizar</button>
      </div>
    </section>
  );
}
