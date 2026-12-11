// =====================================================================
// CLIENTES DO MOTEL
//
// Nao existe tabela de clientes: o cliente e reconhecido pelo CELULAR
// gravado nas reservas (reservations.guest_phone, 07_portal_cliente.sql).
// Assim nao ha cadastro duplicado de dados pessoais, e apagar os dados de
// um cliente (LGPD) e so limpar nome e celular das reservas dele.
// Funcoes puras, testadas em tests/customers-calc.test.mjs (npm test).
// =====================================================================

export type CustReservation = {
  id: string;
  code: string;
  suite_id: string;
  guest_name: string | null;
  guest_phone: string | null;
  stay_date: string;
  period: string;
  total_cents: number;
  status: string;
  created_at: string;
};
export type CustCharge = { reservation_id: string; total_cents: number };

export type Segment = "novo" | "frequente" | "sumido" | "ocasional";
export const SEGMENT_LABEL: Record<Segment, string> = {
  novo: "Novo",
  frequente: "Frequente",
  sumido: "Sumido",
  ocasional: "Ocasional",
};
export const SEGMENT_HINT: Record<Segment, string> = {
  novo: "Primeira visita nos últimos 30 dias",
  frequente: "3 visitas ou mais nos últimos 90 dias",
  sumido: "Veio antes, mas não aparece há mais de 60 dias",
  ocasional: "Os demais",
};

const VISITED = ["chegou", "concluida"];
const VALID = ["confirmada", "chegou", "concluida"];

function shift(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function mostCommon(values: string[]) {
  const n = new Map<string, number>();
  for (const v of values) n.set(v, (n.get(v) ?? 0) + 1);
  let best: string | null = null;
  let bestN = 0;
  for (const [v, c] of n) if (c > bestN) [best, bestN] = [v, c];
  return best;
}

export function segmentOf(c: { visits: number; firstVisit: string | null; lastVisit: string | null; visits90: number }, today: string): Segment {
  if (!c.lastVisit) return "ocasional";
  if (c.visits90 >= 3) return "frequente";
  if (c.lastVisit < shift(today, -60)) return "sumido";
  if (c.firstVisit && c.firstVisit >= shift(today, -30)) return "novo";
  return "ocasional";
}

export function groupCustomers(reservations: CustReservation[], charges: CustCharge[], today: string) {
  const consumption = new Map<string, number>();
  for (const c of charges) consumption.set(c.reservation_id, (consumption.get(c.reservation_id) ?? 0) + c.total_cents);

  const byPhone = new Map<string, CustReservation[]>();
  for (const r of reservations) {
    if (!r.guest_phone) continue;
    const list = byPhone.get(r.guest_phone) ?? [];
    list.push(r);
    byPhone.set(r.guest_phone, list);
  }

  const from90 = shift(today, -89);
  return [...byPhone.entries()]
    .map(([phone, rows]) => {
      rows.sort((a, b) => (a.stay_date === b.stay_date ? b.created_at.localeCompare(a.created_at) : b.stay_date.localeCompare(a.stay_date)));
      const visited = rows.filter((r) => VISITED.includes(r.status));
      const valid = rows.filter((r) => VALID.includes(r.status));
      const visitDates = visited.map((r) => r.stay_date).sort();
      const c = {
        phone,
        // o nome mais recente que foi informado
        name: rows.find((r) => r.guest_name?.trim())?.guest_name?.trim() ?? null,
        reservations: rows.length,
        visits: visited.length,
        visits90: visited.filter((r) => r.stay_date >= from90).length,
        cancelled: rows.filter((r) => r.status === "cancelada" || r.status === "nao_compareceu").length,
        spentCents: valid.reduce((s, r) => s + r.total_cents + (consumption.get(r.id) ?? 0), 0),
        firstVisit: visitDates[0] ?? null,
        lastVisit: visitDates.at(-1) ?? null,
        nextReservation: rows.filter((r) => r.status === "confirmada" && r.stay_date >= today).map((r) => r.stay_date).sort()[0] ?? null,
        favoriteSuiteId: mostCommon(valid.map((r) => r.suite_id)),
        favoritePeriod: mostCommon(valid.map((r) => r.period)),
        history: rows,
      };
      return { ...c, segment: segmentOf(c, today), averageCents: valid.length ? Math.round(c.spentCents / valid.length) : 0 };
    })
    .sort((a, b) => (b.lastVisit ?? b.history[0].stay_date).localeCompare(a.lastVisit ?? a.history[0].stay_date) || b.spentCents - a.spentCents);
}

export type Customer = ReturnType<typeof groupCustomers>[number];

/** Busca por nome (sem acento, sem maiuscula) ou pelos digitos do celular. */
export function filterCustomers(list: Customer[], q: string, segment?: string) {
  const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  const text = norm(q.trim());
  const digits = q.replace(/\D/g, "");
  return list.filter((c) => {
    if (segment && c.segment !== segment) return false;
    if (!text) return true;
    if (digits.length >= 3 && c.phone.includes(digits)) return true;
    return c.name ? norm(c.name).includes(text) : false;
  });
}
