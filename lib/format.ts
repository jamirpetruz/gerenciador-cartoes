// Funções utilitárias compartilhadas entre servidor e navegador.

export const ALL_CARDS = "Todos os cartões";

export const STATUS_LABELS: Record<string, string> = {
  active: "Ativa",
  partial: "Parcial",
  cancelled: "Cancelada",
  refunded: "Estornada",
};

/** "2025-03-07T14:30:00" -> "07/03/2025 14:30" */
export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "";
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value);
  return m ? `${m[3]}/${m[2]}/${m[1]} ${m[4]}:${m[5]}` : value;
}

/** Converte "1.234,56", "1234.56" ou "R$ 150,00" em centavos. */
export function moneyToCents(value: string): number {
  let cleaned = String(value ?? "").trim().replace("R$", "").replace(/\s/g, "");
  if (cleaned.includes(",")) {
    cleaned = cleaned.replace(/\./g, "").replace(",", ".");
  }
  if (!/^\d+(\.\d+)?$/.test(cleaned)) {
    throw new Error("Valor inválido. Use o formato 150,00.");
  }
  const cents = Math.round(Number(cleaned) * 100);
  if (!Number.isFinite(cents) || cents <= 0) {
    throw new Error("Informe um valor maior que zero.");
  }
  return cents;
}

export function money(cents: number): string {
  return (cents / 100).toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
}

/** Máscara de digitação: os dígitos entram pelos centavos ("15000" -> "R$ 150,00"). */
export function maskMoney(value: string): string {
  const cents = Number(value.replace(/\D/g, "").slice(0, 11)); // até R$ 999.999.999,99
  return cents ? money(cents) : "";
}

export function addMonths(year: number, month: number, amount: number): [number, number] {
  const index = year * 12 + (month - 1) + amount;
  return [Math.floor(index / 12), (index % 12) + 1];
}

export function monthLabel(year: number, month: number): string {
  return `${String(month).padStart(2, "0")}/${year}`;
}

/** "2025-03-07" -> "07/03/2025" */
export function isoToBr(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function cardLabel(card: { name: string; owner: string; due_day: number }): string {
  return `${card.name} — ${card.owner} (dia ${card.due_day})`;
}
