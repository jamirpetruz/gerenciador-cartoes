"use client";

import { useState } from "react";
import { api, errorText, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";

const MIN_LENGTH = 8;

export default function ContaPage() {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (next !== confirm) {
      setNotice({ kind: "error", text: "A confirmação não confere com a nova senha." });
      return;
    }
    setSaving(true);
    try {
      await api("/api/auth/password", {
        method: "POST",
        body: JSON.stringify({ currentPassword: current, newPassword: next }),
      });
      setCurrent("");
      setNext("");
      setConfirm("");
      setNotice({ kind: "success", text: "Senha alterada. Suas outras sessões foram encerradas." });
    } catch (err) {
      setNotice({ kind: "error", text: errorText(err) });
    } finally {
      setSaving(false);
    }
  }

  return (
    <section>
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />
      <form className="panel narrow-panel" onSubmit={save}>
        <h2>Trocar minha senha</h2>
        <div className="stack">
          <label>
            Senha atual
            <input type="password" value={current} autoComplete="current-password" required
                   onChange={(e) => setCurrent(e.target.value)} />
          </label>
          <label>
            Nova senha (mínimo {MIN_LENGTH} caracteres)
            <input type="password" value={next} autoComplete="new-password" required
                   minLength={MIN_LENGTH} maxLength={200} onChange={(e) => setNext(e.target.value)} />
          </label>
          <label>
            Confirme a nova senha
            <input type="password" value={confirm} autoComplete="new-password" required
                   minLength={MIN_LENGTH} maxLength={200} onChange={(e) => setConfirm(e.target.value)} />
          </label>
        </div>
        <button type="submit" className="primary" disabled={saving}>
          {saving ? "Salvando…" : "Trocar senha"}
        </button>
      </form>
    </section>
  );
}
