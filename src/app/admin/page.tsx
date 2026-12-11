import Link from "next/link";
import { notFound } from "next/navigation";
import { signOut } from "@/app/auth-actions";
import { BrandMark } from "@/components/app/app-shell";
import { BRAND } from "@/lib/brand";
import { requirePasswordSet } from "@/lib/motel-access";
import { requirePlatformAdmin } from "@/lib/platform";
import { CreateMotelForm } from "./create-motel-form";

export const dynamic = "force-dynamic";

type MotelRow = {
  id: string;
  name: string;
  slug: string;
  created_at: string;
  suites: number;
  members: number;
  owners: number;
};

// =====================================================================
// ADMINISTRACAO DA PLATAFORMA — so para o dono da plataforma
// (tabela platform_admins, conferida no banco a cada requisicao).
// Para qualquer outra pessoa a pagina "nao existe" (404).
// =====================================================================
export default async function AdminPage() {
  await requirePasswordSet();
  const platform = await requirePlatformAdmin();
  if (!platform) notFound();

  const { data, error } = await platform.supabase.rpc("platform_motels");
  const motels = (data ?? []) as MotelRow[];
  const fmt = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeZone: "America/Sao_Paulo" });

  return (
    <div className="select-page">
      <header className="select-top">
        <Link href="/painel?lista=1" className="select-brand">
          <BrandMark size={30} />
          <span>
            {BRAND.first}
            <em>{BRAND.second}</em>
          </span>
        </Link>
        <div className="select-user">
          <span className="select-email">{platform.user.email}</span>
          <form action={signOut}>
            <button type="submit" className="btn-ghost">
              Sair
            </button>
          </form>
        </div>
      </header>

      <main className="select-main">
        <p className="select-eyebrow">Só para o dono da plataforma</p>
        <h1 className="select-title">Administração da plataforma</h1>
        <p className="select-subtitle">
          Cadastre um motel novo e o acesso do proprietário. Depois, o proprietário cadastra as suítes e a equipe
          pelo painel dele. <Link href="/painel?lista=1">Voltar para Meus estabelecimentos</Link>
        </p>

        <div className="admin-grid">
          <section className="content-card">
            <h2 className="section-title">Cadastrar novo motel</h2>
            <CreateMotelForm />
          </section>

          <section className="content-card">
            <h2 className="section-title">Motéis cadastrados ({motels.length})</h2>
            {error ? (
              <p className="alert error" role="alert">
                Não foi possível carregar a lista agora. Recarregue a página.
              </p>
            ) : motels.length === 0 ? (
              <p className="section-help">Nenhum motel cadastrado ainda.</p>
            ) : (
              <div className="table-wrap">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Motel</th>
                      <th>Página</th>
                      <th className="num">Suítes</th>
                      <th className="num">Pessoas</th>
                      <th className="num">Donos</th>
                      <th>Desde</th>
                    </tr>
                  </thead>
                  <tbody>
                    {motels.map((m) => (
                      <tr key={m.id}>
                        <td>{m.name}</td>
                        <td>
                          <Link href={`/m/${m.slug}`}>/m/{m.slug}</Link>
                        </td>
                        <td className="num">{m.suites}</td>
                        <td className="num">{m.members}</td>
                        <td className="num">{m.owners}</td>
                        <td>{fmt.format(new Date(m.created_at))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      </main>
    </div>
  );
}
