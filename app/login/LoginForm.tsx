"use client";

import { useState } from "react";
import { useSearchParams } from "next/navigation";

/** Só aceita caminhos internos, para o login não virar redirecionamento aberto. */
function safeNext(value: string | null): string {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\") ||
      value.startsWith("/login")) {
    return "/faturas";
  }
  return value;
}

export default function LoginForm() {
  const next = safeNext(useSearchParams().get("next"));
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setError(null);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
      // Navegação completa: o layout protegido lê o cookie recém-criado.
      window.location.href = next;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setPassword("");
      setSending(false);
    }
  }

  return (
    <form className="login-form" onSubmit={submit}>
      {error && <div className="notice error" role="alert"><span>{error}</span></div>}
      <label>
        Usuário
        <input value={username} onChange={(e) => setUsername(e.target.value)}
               autoComplete="username" autoCapitalize="none" spellCheck={false}
               autoFocus required maxLength={100} />
      </label>
      <label>
        Senha
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
               autoComplete="current-password" required maxLength={200} />
      </label>
      <button type="submit" className="primary" disabled={sending}>
        {sending ? "Entrando…" : "Entrar"}
      </button>
    </form>
  );
}
