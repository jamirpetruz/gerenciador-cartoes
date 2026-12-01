"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api, cardLabel, errorText, useCards, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";
import { ALL_CARDS, isoToBr, money, STATUS_LABELS } from "@/lib/format";

type Purchase = {
  id: number;
  purchase_date: string;
  card: string;
  description: string;
  responsible: string;
  total_cents: number;
  installments_count: number;
  status: "active" | "partial" | "cancelled";
  paid_count: number;
  cancelled_count: number;
  credit_cents: number;
  refunded: boolean;
};

export default function ComprasPage() {
  const router = useRouter();
  const { cards, error: cardsError } = useCards();
  const [cardId, setCardId] = useState("");
  const [showCancelled, setShowCancelled] = useState(false);
  const [rows, setRows] = useState<Purchase[]>([]);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (cardId) params.set("cardId", cardId);
      if (showCancelled) params.set("includeCancelled", "1");
      setRows(await api<Purchase[]>(`/api/purchases?${params}`));
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    } finally {
      setLoading(false);
    }
  }, [cardId, showCancelled]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return (
    <section>
      <NoticeBar notice={notice ?? (cardsError ? { kind: "error", text: cardsError } : null)}
                 onClose={() => setNotice(null)} />

      <div className="filters">
        <label>
          Cartão
          <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
            <option value="">{ALL_CARDS}</option>
            {cards.map((c) => <option key={c.id} value={c.id}>{cardLabel(c)}</option>)}
          </select>
        </label>
        <label className="check">
          <input type="checkbox" checked={showCancelled}
                 onChange={(e) => setShowCancelled(e.target.checked)} />
          Mostrar canceladas
        </label>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Data</th><th>Cartão</th><th>Descrição</th><th>Responsável</th>
              <th className="num">Valor total</th><th>Parcelas</th><th>Pagas</th>
              <th>Canceladas</th><th className="num">Estornos</th><th>Situação</th><th></th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 && (
              <tr><td colSpan={11} className="empty">
                {loading ? "Carregando…" : "Nenhuma compra encontrada."}
              </td></tr>
            )}
            {rows.map((p) => {
              const status = p.refunded ? "refunded" : p.status;
              return (
                <tr key={p.id} className={`purchase-${status} clickable`}
                    onDoubleClick={() => router.push(`/compras/${p.id}`)}>
                  <td>{isoToBr(p.purchase_date)}</td>
                  <td>{p.card}</td>
                  <td>{p.description}</td>
                  <td>{p.responsible}</td>
                  <td className="num">{money(p.total_cents)}</td>
                  <td>{p.installments_count}</td>
                  <td>{p.paid_count}/{p.installments_count}</td>
                  <td>{p.cancelled_count ? `${p.cancelled_count}/${p.installments_count}` : ""}</td>
                  <td className="num">{p.credit_cents ? money(p.credit_cents) : ""}</td>
                  <td>{STATUS_LABELS[status] ?? status}</td>
                  <td className="actions">
                    <Link href={`/compras/${p.id}`} className="button small primary">
                      Gerenciar
                    </Link>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="muted footer">
        Clique em Gerenciar (ou dê duplo clique na linha) para cancelar parcelas,
        estornar ou desfazer.
      </p>
    </section>
  );
}
