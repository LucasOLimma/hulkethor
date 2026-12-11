// Manutencao: nomes na tela e ordem da lista (12_manutencao.sql).
// Sem imports do projeto, para ser testado sozinho (tests/maintenance.test.mjs).

export type TicketStatus = "aberto" | "em_andamento" | "resolvido" | "cancelado";
export type Priority = "baixa" | "normal" | "urgente";
export const PRIORITIES: Priority[] = ["urgente", "normal", "baixa"];

export const STATUS_NAME: Record<TicketStatus, string> = {
  aberto: "Aberto",
  em_andamento: "Em conserto",
  resolvido: "Resolvido",
  cancelado: "Cancelado",
};
export const PRIORITY_NAME: Record<Priority, string> = { urgente: "Urgente", normal: "Normal", baixa: "Pode esperar" };

export type TicketRow = {
  id: string;
  suite_id: string | null;
  place: string | null;
  title: string;
  details: string | null;
  priority: Priority;
  status: TicketStatus;
  opened_by: string | null;
  opened_at: string;
  started_at: string | null;
  resolved_at: string | null;
  resolution: string | null;
  cost_cents: number | null;
};

const RANK: Record<Priority, number> = { urgente: 0, normal: 1, baixa: 2 };

/** Em aberto primeiro os urgentes; dentro da mesma prioridade, o mais antigo primeiro. */
export function sortOpen(rows: TicketRow[]) {
  return rows
    .filter((t) => t.status === "aberto" || t.status === "em_andamento")
    .sort((a, b) => RANK[a.priority] - RANK[b.priority] || a.opened_at.localeCompare(b.opened_at));
}

/** Resumo dos encerrados: quantos, custo total e tempo medio ate resolver (horas). */
export function summarizeClosed(rows: TicketRow[]) {
  const done = rows.filter((t) => t.status === "resolvido" && t.resolved_at);
  const hours = done.map((t) => (Date.parse(t.resolved_at!) - Date.parse(t.opened_at)) / 3_600_000);
  return {
    resolved: done.length,
    costCents: done.reduce((s, t) => s + (t.cost_cents ?? 0), 0),
    averageHours: hours.length ? hours.reduce((s, h) => s + h, 0) / hours.length : null,
  };
}

/** "há 5 min", "há 3 h", "há 2 dias". */
export function ago(iso: string, now = Date.now()) {
  const min = Math.max(0, Math.round((now - Date.parse(iso)) / 60_000));
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 48) return `há ${h} h`;
  return `há ${Math.round(h / 24)} dias`;
}
