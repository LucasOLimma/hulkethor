import { notFound } from "next/navigation";
import { requireMotel } from "@/lib/motel-access";
import { PageHeader } from "@/components/app/page-header";
import { isMissingTable } from "@/lib/stock";
import { formatCents } from "@/lib/periods";
import { addDays, todayIn } from "@/lib/dashboard-data";
import { ago, PRIORITY_NAME, sortOpen, STATUS_NAME, summarizeClosed, type TicketRow } from "@/lib/maintenance";
import { NewTicketForm, TicketCard, type TicketView } from "./ticket-forms";

export const dynamic = "force-dynamic";

const br = (iso: string) => {
  const d = iso.slice(0, 10);
  return `${d.slice(8, 10)}/${d.slice(5, 7)}`;
};

export default async function MaintenancePage({ params }: { params: Promise<{ motelId: string }> }) {
  const { motelId } = await params;
  // toda a equipe ve e abre chamados; recepcao e dono resolvem
  const ctx = await requireMotel(motelId);
  if (!ctx) notFound();
  const isDesk = ctx.role !== "camareira";
  const since = `${addDays(todayIn(ctx.motel.timezone), -30)}T00:00:00Z`;

  const [ticketsR, closedR, suitesR] = await Promise.all([
    ctx.supabase
      .from("maintenance_tickets")
      .select("id, suite_id, place, title, details, priority, status, opened_by, opened_at, started_at, resolved_at, resolution, cost_cents")
      .eq("motel_id", ctx.motel.id)
      .in("status", ["aberto", "em_andamento"])
      .limit(500),
    ctx.supabase
      .from("maintenance_tickets")
      .select("id, suite_id, place, title, details, priority, status, opened_by, opened_at, started_at, resolved_at, resolution, cost_cents")
      .eq("motel_id", ctx.motel.id)
      .in("status", ["resolvido", "cancelado"])
      .gte("resolved_at", since)
      .order("resolved_at", { ascending: false })
      .limit(500),
    ctx.supabase.from("suites").select("id, number").eq("motel_id", ctx.motel.id).eq("active", true),
  ]);

  if (isMissingTable(ticketsR.error)) {
    return (
      <>
        <PageHeader title="Manutenção" />
        <div className="content-card">
          <p>A manutenção ainda não foi ativada no banco. Rode o arquivo supabase/12_manutencao.sql no Supabase.</p>
        </div>
      </>
    );
  }

  const suites = ((suitesR.data ?? []) as { id: string; number: string }[]).sort((a, b) =>
    a.number.localeCompare(b.number, "pt-BR", { numeric: true }),
  );
  const suiteNumber = new Map(suites.map((s) => [s.id, s.number]));
  const whereOf = (t: TicketRow) => (t.suite_id ? `Suíte ${suiteNumber.get(t.suite_id) ?? "?"}` : (t.place ?? "—"));
  const open = sortOpen((ticketsR.data ?? []) as TicketRow[]);
  const closed = (closedR.data ?? []) as TicketRow[];
  const summary = summarizeClosed(closed);
  const views: TicketView[] = open.map((t) => ({
    id: t.id,
    where: whereOf(t),
    title: t.title,
    details: t.details,
    priority: t.priority,
    status: t.status,
    openedAgo: ago(t.opened_at),
    mine: t.opened_by === ctx.user.id,
  }));
  const urgent = open.filter((t) => t.priority === "urgente").length;

  return (
    <>
      <PageHeader
        title="Manutenção"
        subtitle={
          open.length === 0
            ? "Nenhum conserto pendente."
            : `${open.length} chamado${open.length === 1 ? "" : "s"} em aberto${urgent ? `, ${urgent} urgente${urgent === 1 ? "" : "s"}` : ""}.`
        }
      />
      {ticketsR.error && (
        <p className="alert error" role="alert">
          Parte dos dados não pôde ser carregada agora. Recarregue a página.
        </p>
      )}

      <section className="content-card">
        <h2 className="card-title">Abrir chamado</h2>
        <NewTicketForm motelId={ctx.motel.id} suites={suites} />
      </section>

      <section className="content-card">
        <h2 className="card-title">Em aberto</h2>
        {views.length === 0 ? (
          <p className="empty small">Tudo funcionando. Quando algo quebrar, abra um chamado acima.</p>
        ) : (
          <ul className="mt-list">
            {views.map((t) => (
              <TicketCard key={t.id} motelId={ctx.motel.id} ticket={t} isDesk={isDesk} isOwner={ctx.isOwner} />
            ))}
          </ul>
        )}
      </section>

      <section className="content-card">
        <h2 className="card-title">Últimos 30 dias</h2>
        <p>
          {summary.resolved} resolvido{summary.resolved === 1 ? "" : "s"}
          {isDesk && <> · custo total <strong>{formatCents(summary.costCents)}</strong></>}
          {summary.averageHours !== null && (
            <> · tempo médio para resolver {summary.averageHours < 24 ? `${Math.round(summary.averageHours)} h` : `${Math.round(summary.averageHours / 24)} dias`}</>
          )}
        </p>
        {closed.length > 0 && (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Encerrado</th>
                  <th>Onde</th>
                  <th>Problema</th>
                  <th>O que foi feito</th>
                  {isDesk && <th className="num">Custo</th>}
                </tr>
              </thead>
              <tbody>
                {closed.slice(0, 50).map((t) => (
                  <tr key={t.id}>
                    <td>{t.resolved_at ? br(t.resolved_at) : "—"}</td>
                    <td>{whereOf(t)}</td>
                    <td>
                      {t.title} <small className="muted">· {PRIORITY_NAME[t.priority]}</small>
                    </td>
                    <td className="wrap">{t.status === "cancelado" ? STATUS_NAME.cancelado : t.resolution}</td>
                    {isDesk && <td className="num">{t.cost_cents ? formatCents(t.cost_cents) : "—"}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
