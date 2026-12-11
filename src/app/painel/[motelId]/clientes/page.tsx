import Link from "next/link";
import { notFound } from "next/navigation";
import { can, requireMotel } from "@/lib/motel-access";
import { PageHeader, StatCard } from "@/components/app/page-header";
import { formatCents, PERIOD_LABEL, type Period } from "@/lib/periods";
import { formatPhone } from "@/lib/phone";
import { addDays } from "@/lib/dashboard-data";
import { loadCustomers } from "@/lib/customers-data";
import { filterCustomers, SEGMENT_HINT, SEGMENT_LABEL, type Segment } from "@/lib/customers-calc";

export const dynamic = "force-dynamic";

const SEGMENTS: Segment[] = ["frequente", "novo", "sumido", "ocasional"];
const br = (iso: string | null) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "—");
const int = new Intl.NumberFormat("pt-BR");

export default async function CustomersPage({
  params,
  searchParams,
}: {
  params: Promise<{ motelId: string }>;
  searchParams: Promise<{ q?: string; segmento?: string }>;
}) {
  const { motelId } = await params;
  const { q = "", segmento } = await searchParams;
  // dono e recepcao (os mesmos que ja veem as reservas)
  const ctx = await requireMotel(motelId);
  if (!ctx || !can(ctx.role).reservations) notFound();

  const data = await loadCustomers(ctx);
  const base = `/painel/${ctx.motel.id}/clientes`;
  const segment = SEGMENTS.includes(segmento as Segment) ? (segmento as Segment) : undefined;
  const list = filterCustomers(data.customers, q.slice(0, 60), segment);
  const count = (s: Segment) => data.customers.filter((c) => c.segment === s).length;
  const returning = data.customers.filter((c) => c.visits >= 2).length;
  const monthStart = `${data.today.slice(0, 8)}01`;
  const newThisMonth = data.customers.filter((c) => c.firstVisit && c.firstVisit >= monthStart).length;
  const link = (s?: Segment) => `${base}?${new URLSearchParams({ ...(q ? { q } : {}), ...(s ? { segmento: s } : {}) })}`;

  return (
    <>
      <PageHeader title="Clientes" subtitle="Reconhecidos pelo celular informado na reserva. Últimos 2 anos." />

      {data.missingPhone ? (
        <div className="content-card">
          <p>Para ver clientes, rode antes o arquivo 07 do Supabase (celular do cliente nas reservas).</p>
        </div>
      ) : (
        <>
          {data.error && (
            <p className="alert error" role="alert">
              Parte dos dados não pôde ser carregada agora. Recarregue a página.
            </p>
          )}
          <section className="kpi-row" aria-label="Resumo dos clientes">
            <StatCard value={int.format(data.customers.length)} label="Clientes com celular" />
            <StatCard
              value={data.customers.length ? `${Math.round((returning / data.customers.length) * 100)}%` : "—"}
              label="Voltaram mais de uma vez"
              sub={`${returning} cliente${returning === 1 ? "" : "s"}`}
            />
            <StatCard value={int.format(newThisMonth)} label="Novos este mês" sub="Primeira visita no mês" />
            <StatCard value={int.format(count("sumido"))} label="Sumidos" sub="Sem vir há mais de 60 dias" />
          </section>

          <div className="section-bar report-filters">
            <nav className="segmented-links" aria-label="Grupo de clientes">
              <Link href={link()} aria-current={!segment ? "page" : undefined}>
                Todos
              </Link>
              {SEGMENTS.map((s) => (
                <Link key={s} href={link(s)} aria-current={segment === s ? "page" : undefined} title={SEGMENT_HINT[s]}>
                  {SEGMENT_LABEL[s]} ({count(s)})
                </Link>
              ))}
            </nav>
            <form method="get" className="inline-form" role="search">
              {segment && <input type="hidden" name="segmento" value={segment} />}
              <input name="q" className="text-input" placeholder="Nome ou celular" defaultValue={q} maxLength={60} aria-label="Buscar cliente" />
              <button type="submit" className="btn-gold">
                Buscar
              </button>
            </form>
          </div>

          <section className="content-card">
            {list.length === 0 ? (
              <p className="empty small">
                {data.customers.length === 0
                  ? "Ainda não há reservas com celular. O celular entra quando o cliente reserva pelo site ou a recepção informa na reserva."
                  : "Nenhum cliente encontrado com essa busca."}
              </p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Cliente</th>
                      <th>Grupo</th>
                      <th className="num">Visitas</th>
                      <th className="num">Gasto total</th>
                      <th>Última visita</th>
                      <th>Prefere</th>
                    </tr>
                  </thead>
                  <tbody>
                    {list.slice(0, 200).map((c) => (
                      <tr key={c.phone}>
                        <td>
                          <Link href={`${base}/${c.phone}`}>{c.name || "Sem nome"}</Link>
                          <br />
                          <small className="muted">{formatPhone(c.phone)}</small>
                        </td>
                        <td>
                          <span className={`status-pill seg-${c.segment}`}>{SEGMENT_LABEL[c.segment]}</span>
                        </td>
                        <td className="num">{c.visits}</td>
                        <td className="num">{formatCents(c.spentCents)}</td>
                        <td>
                          {br(c.lastVisit)}
                          {c.nextReservation && (
                            <>
                              <br />
                              <small className="muted">Volta {c.nextReservation === data.today ? "hoje" : c.nextReservation === addDays(data.today, 1) ? "amanhã" : br(c.nextReservation)}</small>
                            </>
                          )}
                        </td>
                        <td>
                          {c.favoriteSuiteId ? `Suíte ${data.suiteNumber.get(c.favoriteSuiteId) ?? "?"}` : "—"}
                          {c.favoritePeriod && <small className="muted"> · {PERIOD_LABEL[c.favoritePeriod as Period] ?? c.favoritePeriod}</small>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {list.length > 200 && <p className="note">Mostrando 200 de {list.length}. Use a busca para achar os demais.</p>}
              </div>
            )}
          </section>
          <p className="note">
            A camareira não vê esta tela. Clientes sem celular na reserva não aparecem aqui.
            {ctx.isOwner && " Para apagar os dados de um cliente (LGPD), abra o cliente."}
          </p>
        </>
      )}
    </>
  );
}

