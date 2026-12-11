// =====================================================================
// CONTAS DOS RELATORIOS DO PROPRIETARIO
//
// Funcoes puras: recebem as linhas que vieram do banco (ja filtradas por
// motel pelas regras RLS e pelo filtro motel_id) e devolvem os numeros.
// Nao importam nada do projeto, para poderem ser testadas sozinhas
// (tests/reports-calc.test.mjs, comando: npm test).
// =====================================================================

export type RepReservation = {
  id: string;
  suite_id: string;
  stay_date: string; // AAAA-MM-DD
  period: string;
  total_cents: number;
  status: string;
};
export type RepSuite = { id: string; number: string; type: string };
export type RepPayment = { method: string; amount_cents: number; created_at: string };
export type RepCharge = {
  reservation_id: string;
  product_id: string | null;
  description: string;
  qty: number | string;
  total_cents: number;
  source: string;
  created_at: string;
};
export type RepShift = {
  id: string;
  opened_at: string;
  closed_at: string | null;
  expected_cash_cents: number | null;
  counted_cash_cents: number | null;
  difference_cents: number | null;
};

/** Reservas que contam como faturamento (o mesmo criterio do Dashboard). */
export const REPORT_VALID = ["confirmada", "chegou", "concluida"];
export const REPORT_PERIODS = ["3h", "6h", "12h", "pernoite"];
export const PAYMENT_METHODS = ["dinheiro", "pix", "credito", "debito"];
export const MAX_RANGE_DAYS = 366;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isIsoDate(s: string | undefined): s is string {
  if (!s || !ISO_DATE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function shiftDate(iso: string, days: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/**
 * Le o periodo pedido na tela (?de=...&ate=...). Padrao: do dia 1 do mes
 * ate hoje. Datas invalidas, invertidas ou no futuro sao corrigidas, e o
 * periodo nunca passa de MAX_RANGE_DAYS dias.
 */
export function parseRange(today: string, de?: string, ate?: string) {
  let to = isIsoDate(ate) ? ate : today;
  if (to > today) to = today;
  let from = isIsoDate(de) ? de : `${today.slice(0, 8)}01`;
  if (from > to) from = to;
  if (daysBetween(from, to) > MAX_RANGE_DAYS) from = shiftDate(to, -(MAX_RANGE_DAYS - 1));
  return { from, to, days: daysBetween(from, to) };
}

/** Dia (AAAA-MM-DD) de um horario do banco, no fuso do motel. */
export function localDate(timestamp: string, timezone: string) {
  const d = new Date(timestamp);
  try {
    return new Intl.DateTimeFormat("en-CA", { timeZone: timezone }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(d);
  }
}

const WEEKDAYS = ["Domingo", "Segunda", "Terça", "Quarta", "Quinta", "Sexta", "Sábado"];

export function buildReport(input: {
  from: string;
  to: string;
  timezone: string;
  suites: RepSuite[];
  reservations: RepReservation[];
  payments: RepPayment[];
  charges: RepCharge[];
  shifts: RepShift[];
}) {
  const { from, to, timezone } = input;
  const inRange = (d: string) => d >= from && d <= to;

  const reservations = input.reservations.filter((r) => inRange(r.stay_date));
  const valid = reservations.filter((r) => REPORT_VALID.includes(r.status));
  const validIds = new Set(valid.map((r) => r.id));
  const cancelled = reservations.filter((r) => r.status === "cancelada").length;
  const noShow = reservations.filter((r) => r.status === "nao_compareceu").length;

  // consumo: so o que foi lancado em reservas validas do periodo
  // (estornos entram com valor negativo e anulam o lancamento)
  const charges = input.charges.filter((c) => validIds.has(c.reservation_id));
  const consumptionCents = charges.reduce((s, c) => s + c.total_cents, 0);
  const stayCents = valid.reduce((s, r) => s + r.total_cents, 0);

  // ---- por dia ----
  const days = Array.from({ length: daysBetween(from, to) }, (_, i) => shiftDate(from, i));
  const byDay = new Map(days.map((d) => [d, { date: d, reservations: 0, stayCents: 0, consumptionCents: 0 }]));
  const reservationDay = new Map(valid.map((r) => [r.id, r.stay_date]));
  for (const r of valid) {
    const d = byDay.get(r.stay_date)!;
    d.reservations += 1;
    d.stayCents += r.total_cents;
  }
  for (const c of charges) byDay.get(reservationDay.get(c.reservation_id)!)!.consumptionCents += c.total_cents;

  // ---- por dia da semana ----
  const weekday = WEEKDAYS.map((label) => ({ label, reservations: 0, revenueCents: 0, days: 0 }));
  for (const d of days) weekday[new Date(`${d}T00:00:00Z`).getUTCDay()].days += 1;
  for (const r of valid) {
    const w = weekday[new Date(`${r.stay_date}T00:00:00Z`).getUTCDay()];
    w.reservations += 1;
    w.revenueCents += r.total_cents;
  }

  // ---- por periodo de permanencia ----
  const byPeriod = REPORT_PERIODS.map((p) => {
    const rows = valid.filter((r) => r.period === p);
    return { period: p, reservations: rows.length, revenueCents: rows.reduce((s, r) => s + r.total_cents, 0) };
  });

  // ---- por suite (inclusive as que nao tiveram reserva) ----
  const bySuite = input.suites
    .map((s) => {
      const rows = valid.filter((r) => r.suite_id === s.id);
      const ids = new Set(rows.map((r) => r.id));
      return {
        id: s.id,
        number: s.number,
        type: s.type,
        reservations: rows.length,
        stayCents: rows.reduce((sum, r) => sum + r.total_cents, 0),
        consumptionCents: charges.filter((c) => ids.has(c.reservation_id)).reduce((sum, c) => sum + c.total_cents, 0),
      };
    })
    .sort((a, b) => b.stayCents + b.consumptionCents - (a.stayCents + a.consumptionCents) || a.number.localeCompare(b.number, "pt-BR", { numeric: true }));

  // ---- consumo mais vendido (agrupado pelo produto, ou pela descricao) ----
  const products = new Map<string, { name: string; qty: number; totalCents: number }>();
  for (const c of charges) {
    const key = c.product_id ?? `txt:${c.description.trim().toLowerCase()}`;
    const cur = products.get(key) ?? { name: c.description.trim(), qty: 0, totalCents: 0 };
    // no estorno a quantidade e positiva mas o valor e negativo: desconta
    cur.qty += c.total_cents < 0 ? -Number(c.qty) : Number(c.qty);
    cur.totalCents += c.total_cents;
    products.set(key, cur);
  }
  const topProducts = [...products.values()]
    .filter((p) => p.qty > 0 || p.totalCents !== 0)
    .sort((a, b) => b.totalCents - a.totalCents || b.qty - a.qty);

  // ---- formas de pagamento (pelo dia em que o dinheiro entrou) ----
  const payments = input.payments.filter((p) => inRange(localDate(p.created_at, timezone)));
  const byMethod = PAYMENT_METHODS.map((m) => {
    const rows = payments.filter((p) => p.method === m);
    return { method: m, count: rows.filter((p) => p.amount_cents > 0).length, totalCents: rows.reduce((s, p) => s + p.amount_cents, 0) };
  });
  const receivedCents = payments.reduce((s, p) => s + p.amount_cents, 0);

  // ---- caixa: turnos fechados no periodo ----
  const shifts = input.shifts.filter((s) => s.closed_at && inRange(localDate(s.closed_at, timezone)));
  const shiftDiffs = shifts.filter((s) => (s.difference_cents ?? 0) !== 0);

  return {
    from,
    to,
    summary: {
      revenueCents: stayCents + consumptionCents,
      stayCents,
      consumptionCents,
      reservations: valid.length,
      averageTicketCents: valid.length ? Math.round((stayCents + consumptionCents) / valid.length) : 0,
      cancelled,
      noShow,
      lossRate: reservations.length ? (cancelled + noShow) / reservations.length : 0,
      receivedCents,
    },
    daily: [...byDay.values()],
    weekday,
    byPeriod,
    bySuite,
    topProducts,
    byMethod,
    cash: {
      closedShifts: shifts.length,
      totalDifferenceCents: shifts.reduce((s, x) => s + (x.difference_cents ?? 0), 0),
      withDifference: shiftDiffs
        .map((s) => ({ ...s, day: localDate(s.closed_at!, timezone) }))
        .sort((a, b) => (a.closed_at! < b.closed_at! ? 1 : -1)),
    },
  };
}

export type Report = ReturnType<typeof buildReport>;

// ---------------------------------------------------------------------
// PLANILHA (CSV): abre direto no Excel/Google Planilhas em portugues
// (separador ";", virgula nos centavos, BOM para acentos).
// ---------------------------------------------------------------------

function cell(v: string | number) {
  const s = typeof v === "number" ? String(v) : v;
  // evita formula maliciosa ao abrir no Excel (ex.: nome de produto "=...")
  const isNumber = typeof v === "number" || /^-?\d+(,\d+)?$/.test(s);
  const safe = !isNumber && /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[";\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

export function centsCsv(cents: number) {
  const neg = cents < 0;
  const abs = Math.abs(cents);
  return `${neg ? "-" : ""}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

const PERIOD_NAME: Record<string, string> = { "3h": "3 horas", "6h": "6 horas", "12h": "12 horas", pernoite: "Pernoite" };
const METHOD_NAME: Record<string, string> = { dinheiro: "Dinheiro", pix: "Pix", credito: "Crédito", debito: "Débito" };
export const methodName = (m: string) => METHOD_NAME[m] ?? m;
export const periodName = (p: string) => PERIOD_NAME[p] ?? p;

export function reportCsv(motelName: string, r: Report) {
  const br = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const rows: (string | number)[][] = [
    ["Relatório", motelName],
    ["Período", `${br(r.from)} a ${br(r.to)}`],
    [],
    ["RESUMO"],
    ["Faturamento total (R$)", centsCsv(r.summary.revenueCents)],
    ["Hospedagem (R$)", centsCsv(r.summary.stayCents)],
    ["Consumo (R$)", centsCsv(r.summary.consumptionCents)],
    ["Reservas válidas", r.summary.reservations],
    ["Ticket médio (R$)", centsCsv(r.summary.averageTicketCents)],
    ["Canceladas", r.summary.cancelled],
    ["Não compareceu", r.summary.noShow],
    ["Recebido no caixa (R$)", centsCsv(r.summary.receivedCents)],
    [],
    ["POR DIA"],
    ["Dia", "Reservas", "Hospedagem (R$)", "Consumo (R$)", "Total (R$)"],
    ...r.daily.map((d) => [br(d.date), d.reservations, centsCsv(d.stayCents), centsCsv(d.consumptionCents), centsCsv(d.stayCents + d.consumptionCents)]),
    [],
    ["POR SUÍTE"],
    ["Suíte", "Tipo", "Reservas", "Hospedagem (R$)", "Consumo (R$)", "Total (R$)"],
    ...r.bySuite.map((s) => [s.number, s.type, s.reservations, centsCsv(s.stayCents), centsCsv(s.consumptionCents), centsCsv(s.stayCents + s.consumptionCents)]),
    [],
    ["POR PERÍODO"],
    ["Período", "Reservas", "Hospedagem (R$)"],
    ...r.byPeriod.map((p) => [periodName(p.period), p.reservations, centsCsv(p.revenueCents)]),
    [],
    ["FORMAS DE PAGAMENTO"],
    ["Forma", "Pagamentos", "Total (R$)"],
    ...r.byMethod.map((m) => [methodName(m.method), m.count, centsCsv(m.totalCents)]),
    [],
    ["CONSUMO MAIS VENDIDO"],
    ["Item", "Quantidade", "Total (R$)"],
    ...r.topProducts.map((p) => [p.name, String(p.qty).replace(".", ","), centsCsv(p.totalCents)]),
  ];
  return "﻿" + rows.map((row) => row.map(cell).join(";")).join("\r\n") + "\r\n";
}
