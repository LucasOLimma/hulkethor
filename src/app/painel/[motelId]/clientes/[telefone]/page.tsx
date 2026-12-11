import Link from "next/link";
import { notFound } from "next/navigation";
import { can, requireMotel } from "@/lib/motel-access";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { formatCents, PERIOD_LABEL, type Period } from "@/lib/periods";
import { formatPhone } from "@/lib/phone";
import { STATUS_LABEL } from "@/lib/dashboard-data";
import { loadCustomers } from "@/lib/customers-data";
import { SEGMENT_HINT, SEGMENT_LABEL } from "@/lib/customers-calc";
import { EraseCustomerForm } from "../erase-form";

export const dynamic = "force-dynamic";

const br = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");

export default async function CustomerPage({ params }: { params: Promise<{ motelId: string; telefone: string }> }) {
  const { motelId, telefone } = await params;
  if (!/^\d{10,11}$/.test(telefone)) notFound();
  const ctx = await requireMotel(motelId);
  if (!ctx || !can(ctx.role).reservations) notFound();

  const data = await loadCustomers(ctx, telefone);
  const c = data.customers[0];
  if (!c) notFound();
  const back = `/painel/${ctx.motel.id}/clientes`;

  return (
    <>
      <PageHeader
        title={c.name || "Cliente sem nome"}
        subtitle={`${formatPhone(c.phone)} · ${SEGMENT_LABEL[c.segment]}: ${SEGMENT_HINT[c.segment].toLowerCase()}`}
        actions={
          <Link href={back} className="btn-outline">
            ← Clientes
          </Link>
        }
      />
      <section className="kpi-row" aria-label="Resumo do cliente">
        <StatCard value={String(c.visits)} label="Visitas" sub={`${c.reservations} reserva${c.reservations === 1 ? "" : "s"} no total`} />
        <StatCard value={formatCents(c.spentCents)} label="Gasto total" sub={`Média ${formatCents(c.averageCents)} por reserva`} />
        <StatCard value={br(c.lastVisit)} label="Última visita" sub={`Primeira: ${br(c.firstVisit)}`} />
        <StatCard value={String(c.cancelled)} label="Cancelou ou não veio" />
      </section>

      <section className="content-card">
        <h2 className="card-title">Histórico</h2>
        <div className="table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>Data</th>
                <th>Código</th>
                <th>Suíte</th>
                <th>Período</th>
                <th className="num">Valor</th>
                <th>Situação</th>
              </tr>
            </thead>
            <tbody>
              {c.history.map((r) => (
                <tr key={r.id}>
                  <td>{br(r.stay_date)}</td>
                  <td>{r.code}</td>
                  <td>{data.suiteNumber.get(r.suite_id) ?? "—"}</td>
                  <td>{PERIOD_LABEL[r.period as Period] ?? r.period}</td>
                  <td className="num">{formatCents(r.total_cents)}</td>
                  <td>
                    <span className={`status-pill s-${r.status}`}>{STATUS_LABEL[r.status] ?? r.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {ctx.isOwner && (
        <section className="content-card">
          <h2 className="card-title">Privacidade (LGPD)</h2>
          <p className="note">
            Se o cliente pedir, apague os dados dele. As reservas continuam contando no faturamento, mas sem nome e sem celular.
          </p>
          <EraseCustomerForm motelId={ctx.motel.id} phone={c.phone} backHref={back} />
        </section>
      )}
    </>
  );
}

