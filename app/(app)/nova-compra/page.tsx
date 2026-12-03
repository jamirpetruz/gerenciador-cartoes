"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { api, cardLabel, errorText, useCards, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";
import { maskMoney } from "@/lib/format";

function todayIso() {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export default function NovaCompraPage() {
  const router = useRouter();
  const { cards, error: cardsError } = useCards();
  const [cardId, setCardId] = useState("");
  const [purchaseDate, setPurchaseDate] = useState(todayIso());
  const [value, setValue] = useState("");
  const [count, setCount] = useState("1");
  const [description, setDescription] = useState("");
  const [responsible, setResponsible] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  // Seleciona o primeiro cartão quando a lista carrega.
  useEffect(() => {
    if (!cardId && cards.length) setCardId(String(cards[0].id));
  }, [cards, cardId]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<{ count: number }>("/api/purchases", {
        method: "POST",
        body: JSON.stringify({ cardId, purchaseDate, value, count, description, responsible }),
      });
      setValue("");
      setCount("1");
      setDescription("");
      setResponsible("");
      setNotice({ kind: "success", text: `Compra registrada com ${res.count} parcela(s).` });
      router.push("/faturas");
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <NoticeBar notice={notice ?? (cardsError ? { kind: "error", text: cardsError } : null)}
                 onClose={() => setNotice(null)} />

      <form className="panel" onSubmit={save}>
        <h2>Dados da compra</h2>
        <div className="grid">
          <label className="span2">
            Cartão
            <select value={cardId} onChange={(e) => setCardId(e.target.value)} required>
              {cards.length === 0 && <option value="">Cadastre um cartão primeiro</option>}
              {cards.map((c) => <option key={c.id} value={c.id}>{cardLabel(c)}</option>)}
            </select>
          </label>
          <label>
            Data
            <input type="date" value={purchaseDate}
                   onChange={(e) => setPurchaseDate(e.target.value)} required />
          </label>
          <label>
            Valor total
            <input inputMode="numeric" value={value} placeholder="R$ 0,00"
                   onChange={(e) => setValue(maskMoney(e.target.value))} required />
          </label>
          <label>
            Nº de parcelas (1 = à vista)
            <input type="number" min={1} max={120} value={count}
                   onChange={(e) => setCount(e.target.value)} required />
          </label>
          <label>
            Responsável
            <input value={responsible} maxLength={150}
                   onChange={(e) => setResponsible(e.target.value)} required />
          </label>
          <label className="full">
            Descrição
            <textarea value={description} rows={3} maxLength={300}
                      onChange={(e) => setDescription(e.target.value)} required />
          </label>
        </div>
        <button type="submit" className="primary" disabled={saving || cards.length === 0}>
          {saving ? "Registrando…" : "Registrar compra e gerar parcelas"}
        </button>
      </form>

      <p className="muted info">
        A primeira parcela será lançada na fatura deste mês. Se o dia de vencimento do cartão
        já tiver passado, será lançada na fatura do próximo mês. As demais parcelas serão
        distribuídas nos meses seguintes.
      </p>
    </section>
  );
}
