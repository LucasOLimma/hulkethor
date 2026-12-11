import "server-only";
import type { requireMotel } from "./motel-access";
import { todayIn } from "./dashboard-data";
import {
  buildReport,
  parseRange,
  shiftDate,
  type RepCharge,
  type RepPayment,
  type RepReservation,
  type RepShift,
  type RepSuite,
} from "./reports-calc";

type Ctx = NonNullable<Awaited<ReturnType<typeof requireMotel>>>;

// Busca no banco SO o motel informado (filtro motel_id + RLS: pagamentos,
// consumo e turnos so aparecem para quem o banco deixa ver). Os horarios
// sao buscados com 1 dia de folga em cada ponta e depois separados pelo
// dia no fuso do motel (reports-calc.ts).
export async function loadReport(ctx: Ctx, de?: string, ate?: string) {
  const motelId = ctx.motel.id;
  const today = todayIn(ctx.motel.timezone);
  const { from, to, days } = parseRange(today, de, ate);
  const tsFrom = `${shiftDate(from, -1)}T00:00:00Z`;
  const tsTo = `${shiftDate(to, 2)}T00:00:00Z`;
  const db = ctx.supabase;

  const [suitesR, resR, payR, chargeR, shiftR] = await Promise.all([
    db.from("suites").select("id, number, type").eq("motel_id", motelId),
    db
      .from("reservations")
      .select("id, suite_id, stay_date, period, total_cents, status")
      .eq("motel_id", motelId)
      .gte("stay_date", from)
      .lte("stay_date", to)
      .limit(20000),
    db
      .from("payments")
      .select("method, amount_cents, created_at")
      .eq("motel_id", motelId)
      .gte("created_at", tsFrom)
      .lt("created_at", tsTo)
      .limit(20000),
    // consumo das reservas do periodo: o lancamento pode ser feito no dia
    // seguinte (pernoite), por isso a folga de 1 dia ja cobre
    db
      .from("reservation_charges")
      .select("reservation_id, product_id, description, qty, total_cents, source, created_at")
      .eq("motel_id", motelId)
      .gte("created_at", tsFrom)
      .lt("created_at", tsTo)
      .limit(20000),
    db
      .from("shifts")
      .select("id, opened_at, closed_at, expected_cash_cents, counted_cash_cents, difference_cents")
      .eq("motel_id", motelId)
      .eq("status", "fechado")
      .gte("closed_at", tsFrom)
      .lt("closed_at", tsTo)
      .limit(5000),
  ]);

  const report = buildReport({
    from,
    to,
    timezone: ctx.motel.timezone,
    suites: (suitesR.data ?? []) as RepSuite[],
    reservations: (resR.data ?? []) as RepReservation[],
    payments: (payR.data ?? []) as RepPayment[],
    charges: (chargeR.data ?? []) as RepCharge[],
    shifts: (shiftR.data ?? []) as RepShift[],
  });
  return {
    ...report,
    today,
    days,
    error: Boolean(suitesR.error || resR.error),
    // sem o 05/06 rodado essas tabelas nao existem: a tela avisa
    missing: { charges: Boolean(chargeR.error), payments: Boolean(payR.error), shifts: Boolean(shiftR.error) },
  };
}
