"use client";

import { useCallback, useEffect, useState } from "react";
import { cardLabel } from "@/lib/format";

export type Card = { id: number; name: string; owner: string; due_day: number };
export type Notice = { kind: "success" | "error" | "info"; text: string } | null;

/** Leva para o login, voltando depois para a página atual. */
export function goToLogin() {
  const next = window.location.pathname + window.location.search;
  window.location.href = `/login?next=${encodeURIComponent(next)}`;
}

/**
 * fetch que retorna JSON e lança erro com a mensagem do servidor.
 * Sessão expirada (401) leva direto para o login.
 */
export async function api<T = unknown>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: init?.body ? { "Content-Type": "application/json", ...init.headers } : init?.headers,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401) {
    goToLogin();
    throw new Error(data.error || "Sua sessão expirou. Faça login novamente.");
  }
  if (!res.ok) throw new Error(data.error || `Erro ${res.status}`);
  return data as T;
}

export function errorText(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

/** Carrega a lista de cartões. */
export function useCards() {
  const [cards, setCards] = useState<Card[]>([]);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    try {
      setCards(await api<Card[]>("/api/cards"));
      setError(null);
    } catch (e) {
      setError(errorText(e));
    }
  }, []);
  useEffect(() => {
    reload();
  }, [reload]);
  return { cards, error, reload };
}

export { cardLabel };

/** Pede um motivo obrigatório. Retorna null se o usuário desistir. */
export function askReason(message: string): string | null {
  for (;;) {
    const reason = window.prompt(message);
    if (reason === null) return null;
    if (reason.trim()) return reason.trim();
  }
}
