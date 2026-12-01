"use client";

import { useCallback, useEffect, useState } from "react";
import { api, errorText, type Notice } from "@/app/components/client";
import NoticeBar from "@/app/components/NoticeBar";

type User = {
  id: number;
  username: string;
  name: string;
  is_admin: boolean;
  active: boolean;
  created_at: string;
  last_login_at: string | null;
};

const MIN_LENGTH = 8;

/** Datas do banco estão em UTC ('YYYY-MM-DDTHH:MM:SS'): mostra no horário local. */
function localDateTime(utc: string | null): string {
  if (!utc) return "Nunca";
  const d = new Date(`${utc}Z`);
  return Number.isNaN(d.getTime()) ? utc : d.toLocaleString("pt-BR", {
    day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
}

export default function UsersManager({ currentUserId }: { currentUserId: number }) {
  const [users, setUsers] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [form, setForm] = useState({ username: "", name: "", password: "", isAdmin: false });

  const load = useCallback(async () => {
    try {
      setUsers(await api<User[]>("/api/users"));
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  async function run(action: () => Promise<unknown>, success: string) {
    setBusy(true);
    try {
      await action();
      setNotice({ kind: "success", text: success });
      await load();
    } catch (e) {
      setNotice({ kind: "error", text: errorText(e) });
    } finally {
      setBusy(false);
    }
  }

  const patch = (id: number, body: object) =>
    api(`/api/users/${id}`, { method: "PATCH", body: JSON.stringify(body) });

  function create(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      await api("/api/users", { method: "POST", body: JSON.stringify(form) });
      setForm({ username: "", name: "", password: "", isAdmin: false });
    }, `Usuário "${form.username.trim().toLowerCase()}" criado.`);
  }

  function resetPassword(u: User) {
    const password = window.prompt(
      `Nova senha para ${u.name} (mínimo ${MIN_LENGTH} caracteres).\n` +
      "As sessões abertas desse usuário serão encerradas."
    );
    if (password === null) return;
    run(() => patch(u.id, { password }), `Senha de ${u.name} redefinida.`);
  }

  function rename(u: User) {
    const name = window.prompt("Novo nome:", u.name);
    if (name === null || name.trim() === u.name) return;
    run(() => patch(u.id, { name }), "Nome alterado.");
  }

  function toggleAdmin(u: User) {
    const text = u.is_admin
      ? `Remover o perfil de administrador de ${u.name}?`
      : `Tornar ${u.name} administrador? Ele poderá gerenciar usuários.`;
    if (!window.confirm(text)) return;
    run(() => patch(u.id, { isAdmin: !u.is_admin }), "Perfil alterado.");
  }

  function toggleActive(u: User) {
    const text = u.active
      ? `Desativar ${u.name}? Ele não conseguirá mais entrar e as sessões abertas serão encerradas.`
      : `Reativar ${u.name}?`;
    if (!window.confirm(text)) return;
    run(() => patch(u.id, { active: !u.active }), u.active ? "Usuário desativado." : "Usuário reativado.");
  }

  return (
    <section>
      <NoticeBar notice={notice} onClose={() => setNotice(null)} />

      <form className="panel" onSubmit={create}>
        <h2>Novo usuário</h2>
        <div className="grid">
          <label>
            Usuário (login)
            <input value={form.username} required minLength={3} maxLength={100}
                   pattern="[A-Za-z0-9._\-]+" title="Letras, números, ponto, hífen ou sublinhado"
                   autoCapitalize="none" spellCheck={false} autoComplete="off"
                   onChange={(e) => setForm({ ...form, username: e.target.value })} />
          </label>
          <label>
            Nome
            <input value={form.name} required maxLength={150}
                   onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label>
            Senha inicial (mínimo {MIN_LENGTH})
            <input type="password" value={form.password} required minLength={MIN_LENGTH}
                   maxLength={200} autoComplete="new-password"
                   onChange={(e) => setForm({ ...form, password: e.target.value })} />
          </label>
          <label className="check">
            <input type="checkbox" checked={form.isAdmin}
                   onChange={(e) => setForm({ ...form, isAdmin: e.target.checked })} />
            Administrador
          </label>
        </div>
        <button type="submit" className="primary" disabled={busy}>Criar usuário</button>
      </form>

      <div className="panel">
        <h2>Usuários</h2>
        <div className="table-wrap flat">
          <table>
            <thead>
              <tr>
                <th>Nome</th><th>Usuário</th><th>Perfil</th><th>Situação</th>
                <th>Último acesso</th><th></th>
              </tr>
            </thead>
            <tbody>
              {users.length === 0 && (
                <tr><td colSpan={6} className="empty">{loading ? "Carregando…" : "Nenhum usuário."}</td></tr>
              )}
              {users.map((u) => {
                const self = u.id === currentUserId;
                return (
                  <tr key={u.id} className={u.active ? "" : "muted-row"}>
                    <td>{u.name}{self && <span className="muted"> (você)</span>}</td>
                    <td>{u.username}</td>
                    <td>{u.is_admin ? "Administrador" : "Usuário"}</td>
                    <td>{u.active ? "Ativo" : "Desativado"}</td>
                    <td>{localDateTime(u.last_login_at)}</td>
                    <td className="actions">
                      <span className="button-row">
                        <button type="button" className="small" disabled={busy} onClick={() => rename(u)}>
                          Renomear
                        </button>
                        <button type="button" className="small" disabled={busy} onClick={() => resetPassword(u)}>
                          Redefinir senha
                        </button>
                        {!self && (
                          <>
                            <button type="button" className="small" disabled={busy} onClick={() => toggleAdmin(u)}>
                              {u.is_admin ? "Remover admin" : "Tornar admin"}
                            </button>
                            <button type="button" className={`small ${u.active ? "danger" : ""}`}
                                    disabled={busy} onClick={() => toggleActive(u)}>
                              {u.active ? "Desativar" : "Reativar"}
                            </button>
                          </>
                        )}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}
