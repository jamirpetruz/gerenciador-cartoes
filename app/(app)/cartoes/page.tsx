"use client";

import { useState } from "react";
import { api, errorText, useCards, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";

export default function CartoesPage() {
  const { cards, error: cardsError, reload } = useCards();
  const [name, setName] = useState("");
  const [owner, setOwner] = useState("");
  const [dueDay, setDueDay] = useState("10");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await api("/api/cards", {
        method: "POST",
        body: JSON.stringify({ name, owner, dueDay: Number(dueDay) }),
      });
      setName("");
      setOwner("");
      setDueDay("10");
      setNotice({ kind: "success", text: "Cartão cadastrado." });
      reload();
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
        <h2>Cadastrar cartão</h2>
        <div className="grid">
          <label>
            Nome do cartão
            <input value={name} maxLength={150} onChange={(e) => setName(e.target.value)} required />
          </label>
          <label>
            Proprietário
            <input value={owner} maxLength={150} onChange={(e) => setOwner(e.target.value)} required />
          </label>
          <label>
            Dia do vencimento (1 a 31)
            <input type="number" min={1} max={31} value={dueDay}
                   onChange={(e) => setDueDay(e.target.value)} required />
          </label>
        </div>
        <button type="submit" className="primary" disabled={saving}>Cadastrar cartão</button>
      </form>

      <div className="panel">
        <h2>Cartões cadastrados</h2>
        <div className="table-wrap flat">
          <table>
            <thead>
              <tr><th>Cartão</th><th>Proprietário</th><th>Dia do vencimento</th></tr>
            </thead>
            <tbody>
              {cards.length === 0 && (
                <tr><td colSpan={3} className="empty">Nenhum cartão cadastrado.</td></tr>
              )}
              {cards.map((c) => (
                <tr key={c.id}>
                  <td>{c.name}</td>
                  <td>{c.owner}</td>
                  <td>Dia {String(c.due_day).padStart(2, "0")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
