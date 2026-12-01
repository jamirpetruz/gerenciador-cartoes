"use client";

import { useState } from "react";
import Link from "next/link";

export default function UserMenu({ name }: { name: string }) {
  const [leaving, setLeaving] = useState(false);

  async function logout() {
    setLeaving(true);
    await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
    window.location.href = "/login";
  }

  return (
    <div className="user-menu">
      <span className="muted">Olá, <strong>{name}</strong></span>
      <Link href="/conta" className="link">Minha senha</Link>
      <button type="button" className="small" onClick={logout} disabled={leaving}>
        {leaving ? "Saindo…" : "Sair"}
      </button>
    </div>
  );
}
