import Link from "next/link";
import { notFound } from "next/navigation";
import { can, requireMotel } from "@/lib/motel-access";
import { PageHeader } from "@/components/app/page-header";
import { TimeChart } from "@/components/app/charts";
import { formatCents } from "@/lib/periods";
import { loadReport } from "@/lib/reports-data";
import { methodName, periodName, shiftDate } from "@/lib/reports-calc";

export const dynamic = "force-dynamic";

const int = new Intl.NumberFormat("pt-BR");
const dayLabel = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const fullDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const pct = (part: number, total: number) => (total > 0 ? Math.round((part / total) * 100) : 0);

export default async function ReportsPage({
  params,
  searchParams,
}: {
  params: Promise<{ motelId: string }>;
  searchParams: Promise<{ de?: string; ate?: string }>;
}) {
  const { motelId } = await params;
  const { de, ate } = await searchParams;
  // So o proprietario ve relatorios (conferido no banco por requireMotel).
  const ctx = await requireMotel(motelId);
  if (!ctx || !can(ctx.role).reports) notFound();

  const r = await loadReport(ctx, de, ate);
  const base = `/painel/${ctx.motel.id}/relatorios`;
  const s = r.summary;

  // atalhos de periodo
  const monthStart = `${r.today.slice(0, 8)}01`;
  const prevMonthEnd = shiftDate(monthStart, -1);
  const shortcuts = [
    { label: "Este mês", from: monthStart, to: r.today },
    { label: "Mês passado", from: `${prevMonthEnd.slice(0, 8)}01`, to: prevMonthEnd },
    { label: "7 dias", from: shiftDate(r.today, -6), to: r.today },
    { label: "30 dias", from: shiftDate(r.today, -29), to: r.today },
  ];
  const q = (from: string, to: string) => `?de=${from}&ate=${to}`;
  const totalBySuite = r.bySuite.reduce((t, x) => t + x.stayCents + x.consumptionCents, 0);
  const totalPeriods = r.byPeriod.reduce((t, x) => t + x.reservations, 0);
  const maxWeekday = Math.max(1, ...r.weekday.map((w) => w.revenueCents));

  return (
    <>
      <PageHeader
        title="Relatórios"
        subtitle={`${fullDate(r.from)} a ${fullDate(r.to)} · ${r.days} dia${r.days === 1 ? "" : "s"}`}
        actions={
          <a className="btn-outline" href={`${base}/planilha${q(r.from, r.to)}`} download>
            Baixar planilha
          </a>
        }
      />

      <div className="section-bar report-filters">
        <nav className="segmented-links" aria-label="Atalhos de período">
          {shortcuts.map((x) => (
            <Link key={x.label} href={`${base}${q(x.from, x.to)}`} aria-current={x.from === r.from && x.to === r.to ? "page" : undefined}>
              {x.label}
            </Link>
          ))}
        </nav>
        <form method="get" className="inline-form" aria-label="Escolher período">
          <label>
            De <input type="date" name="de" className="text-input" defaultValue={r.from} max={r.today} />
          </label>
          <label>
            até <input type="date" name="ate" className="text-input" defaultValue={r.to} max={r.today} />
          </label>
          <button type="submit" className="btn-gold">
            Ver
          </button>
        </form>
      </div>

      {r.error && (
        <p className="alert error" role="alert">
          Parte dos dados não pôde ser carregada agora. Recarregue a página.
        </p>
      )}

      {/* ---------- resumo ---------- */}
      <section className="kpi-row" aria-label="Resumo do período">
        <Kpi value={formatCents(s.revenueCents)} label="Faturamento total" sub={`Hospedagem ${formatCents(s.stayCents)} + consumo ${formatCents(s.consumptionCents)}`} />
        <Kpi value={int.format(s.reservations)} label="Reservas válidas" sub={`Ticket médio ${formatCents(s.averageTicketCents)}`} />
        <Kpi
          value={`${Math.round(s.lossRate * 100)}%`}
          label="Perdas"
          sub={`${s.cancelled} cancelada${s.cancelled === 1 ? "" : "s"}, ${s.noShow} não ${s.noShow === 1 ? "veio" : "vieram"}`}
        />
        <Kpi value={formatCents(s.receivedCents)} label="Recebido no caixa" sub="Pagamentos registrados no período" />
      </section>

      <section className="content-card">
        <h2 className="card-title">Faturamento por dia</h2>
        <TimeChart
          kind="column"
          title="Faturamento"
          data={r.daily.map((d) => ({ key: d.date, label: dayLabel(d.date), value: (d.stayCents + d.consumptionCents) / 100 }))}
          valueType="brl"
          emptyText="Sem faturamento no período."
        />
      </section>

      <section className="dash-grid two">
        {/* ---------- por suite ---------- */}
        <div className="content-card">
          <h2 className="card-title">Por suíte</h2>
          {r.bySuite.length === 0 ? (
            <p className="empty small">Nenhuma suíte cadastrada.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Suíte</th>
                    <th className="num">Reservas</th>
                    <th className="num">Total</th>
                    <th className="num">Parte</th>
                  </tr>
                </thead>
                <tbody>
                  {r.bySuite.map((x) => {
                    const total = x.stayCents + x.consumptionCents;
                    return (
                      <tr key={x.id}>
                        <td>
                          {x.number} <small className="muted">{x.type}</small>
                        </td>
                        <td className="num">{x.reservations}</td>
                        <td className="num">{formatCents(total)}</td>
                        <td className="num">
                          <Share value={pct(total, totalBySuite)} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ---------- por periodo + dia da semana ---------- */}
        <div className="content-card">
          <h2 className="card-title">Por tempo de permanência</h2>
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Período</th>
                  <th className="num">Reservas</th>
                  <th className="num">Hospedagem</th>
                  <th className="num">Parte</th>
                </tr>
              </thead>
              <tbody>
                {r.byPeriod.map((p) => (
                  <tr key={p.period}>
                    <td>{periodName(p.period)}</td>
                    <td className="num">{p.reservations}</td>
                    <td className="num">{formatCents(p.revenueCents)}</td>
                    <td className="num">
                      <Share value={pct(p.reservations, totalPeriods)} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h2 className="card-title report-subtitle">Dias da semana mais fortes</h2>
          <ul className="weekday-bars">
            {r.weekday.map((w) => (
              <li key={w.label}>
                <span>{w.label}</span>
                <span className="bar" aria-hidden="true">
                  <i style={{ width: `${pct(w.revenueCents, maxWeekday)}%` }} />
                </span>
                <span className="num">
                  {formatCents(w.revenueCents)} <small className="muted">· {w.reservations} res.</small>
                </span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <section className="dash-grid two">
        {/* ---------- pagamentos ---------- */}
        <div className="content-card">
          <h2 className="card-title">Formas de pagamento</h2>
          {r.missing.payments ? (
            <p className="empty small">O caixa ainda não foi ativado neste banco (arquivo 06 do Supabase).</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Forma</th>
                    <th className="num">Pagamentos</th>
                    <th className="num">Total</th>
                    <th className="num">Parte</th>
                  </tr>
                </thead>
                <tbody>
                  {r.byMethod.map((m) => (
                    <tr key={m.method}>
                      <td>{methodName(m.method)}</td>
                      <td className="num">{m.count}</td>
                      <td className="num">{formatCents(m.totalCents)}</td>
                      <td className="num">
                        <Share value={pct(m.totalCents, s.receivedCents)} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        {/* ---------- consumo ---------- */}
        <div className="content-card">
          <h2 className="card-title">Consumo mais vendido</h2>
          {r.missing.charges ? (
            <p className="empty small">A conta da hospedagem ainda não foi ativada neste banco (arquivo 05 do Supabase).</p>
          ) : r.topProducts.length === 0 ? (
            <p className="empty small">Nenhum consumo lançado no período.</p>
          ) : (
            <div className="table-wrap">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Item</th>
                    <th className="num">Qtd.</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {r.topProducts.slice(0, 10).map((p) => (
                    <tr key={p.name}>
                      <td>{p.name}</td>
                      <td className="num">{int.format(p.qty)}</td>
                      <td className="num">{formatCents(p.totalCents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {/* ---------- caixa ---------- */}
      <section className="content-card">
        <h2 className="card-title">Conferência do caixa</h2>
        {r.missing.shifts ? (
          <p className="empty small">Os turnos ainda não foram ativados neste banco (arquivo 06 do Supabase).</p>
        ) : r.cash.closedShifts === 0 ? (
          <p className="empty small">Nenhum turno fechado no período.</p>
        ) : (
          <>
            <p>
              {r.cash.closedShifts} turno{r.cash.closedShifts === 1 ? "" : "s"} fechado{r.cash.closedShifts === 1 ? "" : "s"}.{" "}
              {r.cash.withDifference.length === 0 ? (
                "Todos bateram certinho."
              ) : (
                <>
                  {r.cash.withDifference.length} com diferença, somando <strong>{formatCents(r.cash.totalDifferenceCents)}</strong>.
                </>
              )}
            </p>
            {r.cash.withDifference.length > 0 && (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Fechado em</th>
                      <th className="num">Esperado</th>
                      <th className="num">Contado</th>
                      <th className="num">Diferença</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r.cash.withDifference.slice(0, 15).map((x) => (
                      <tr key={x.id}>
                        <td>{fullDate(x.day)}</td>
                        <td className="num">{formatCents(x.expected_cash_cents ?? 0)}</td>
                        <td className="num">{formatCents(x.counted_cash_cents ?? 0)}</td>
                        <td className={`num ${(x.difference_cents ?? 0) < 0 ? "neg" : "pos"}`}>{formatCents(x.difference_cents ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>

      <p className="note">
        Faturamento conta reservas confirmadas, em andamento e concluídas pelo dia da estadia, mais o consumo lançado nelas. &quot;Recebido no
        caixa&quot; conta os pagamentos pelo dia em que entraram, por isso os dois podem ser diferentes.
      </p>
    </>
  );
}

function Kpi({ value, label, sub }: { value: string; label: string; sub?: string }) {
  return (
    <div className="kpi2">
      <div className="kpi2-main">
        <strong>{value}</strong>
        <span>{label}</span>
        {sub && <small>{sub}</small>}
      </div>
    </div>
  );
}

function Share({ value }: { value: number }) {
  return (
    <span className="share">
      <span className="bar" aria-hidden="true">
        <i style={{ width: `${value}%` }} />
      </span>
      {value}%
    </span>
  );
}
