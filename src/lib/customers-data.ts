import "server-only";
import type { requireMotel } from "./motel-access";
import { addDays, todayIn } from "./dashboard-data";
import { groupCustomers, type CustCharge, type CustReservation } from "./customers-calc";

type Ctx = NonNullable<Awaited<ReturnType<typeof requireMotel>>>;

/** Quantos dias para tras a lista de clientes olha. */
export const CUSTOMER_WINDOW_DAYS = 730;

// So reservas DESTE motel com celular (filtro motel_id + RLS: so dono e
// recepcao leem reservas; camareira nao ve dados de hospedes).
export async function loadCustomers(ctx: Ctx, phone?: string) {
  const today = todayIn(ctx.motel.timezone);
  const since = addDays(today, -CUSTOMER_WINDOW_DAYS);
  let q = ctx.supabase
    .from("reservations")
    .select("id, code, suite_id, guest_name, guest_phone, stay_date, period, total_cents, status, created_at")
    .eq("motel_id", ctx.motel.id)
    .not("guest_phone", "is", null)
    .gte("stay_date", since)
    .limit(20000);
  if (phone) q = q.eq("guest_phone", phone);

  const [resR, suitesR, chargeR] = await Promise.all([
    q,
    ctx.supabase.from("suites").select("id, number").eq("motel_id", ctx.motel.id),
    ctx.supabase
      .from("reservation_charges")
      .select("reservation_id, total_cents")
      .eq("motel_id", ctx.motel.id)
      .gte("created_at", `${since}T00:00:00Z`)
      .limit(50000),
  ]);
  const rows = (resR.data ?? []) as CustReservation[];
  const ids = new Set(rows.map((r) => r.id));
  const charges = ((chargeR.data ?? []) as CustCharge[]).filter((c) => ids.has(c.reservation_id));
  return {
    today,
    customers: groupCustomers(rows, charges, today),
    suiteNumber: new Map(((suitesR.data ?? []) as { id: string; number: string }[]).map((s) => [s.id, s.number])),
    // sem o 07_portal_cliente.sql a coluna guest_phone nao existe
    missingPhone: Boolean(resR.error && /guest_phone/.test(resR.error.message ?? "")),
    error: Boolean(resR.error),
  };
}
