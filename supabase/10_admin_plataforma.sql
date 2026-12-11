-- =====================================================================
-- ETAPA 10 | Administracao da plataforma
--
-- PRE-REQUISITO: 01 ja executado (os outros nao sao obrigatorios).
--
-- O QUE FAZ (so ACRESCENTA; nao altera nem apaga dados existentes):
--   * Tabela platform_admins: quem e "dono da plataforma" (voce). Ninguem
--     consegue se colocar nela pelo site: so por este SQL Editor.
--   * is_platform_admin(): diz se quem esta logado e dono da plataforma.
--   * platform_create_motel(...): cadastra um motel novo e liga a conta do
--     proprietario como "dono". So o dono da plataforma consegue chamar.
--     As categorias de estoque e a lista de conferencia do turno (04 e 06)
--     sao criadas sozinhas pelos gatilhos que ja existem.
--   * platform_motels(): lista todos os moteis (com numero de suites e de
--     pessoas) so para o dono da plataforma. Nenhum dado de hospede.
--
-- Rode o arquivo inteiro de uma vez. Pode rodar de novo sem problema.
-- Depois, faca o PASSO FINAL (no fim do arquivo) com o SEU e-mail.
-- =====================================================================


-- ---------- 1. QUEM E DONO DA PLATAFORMA ----------

create table if not exists public.platform_admins (
  user_id     uuid primary key references auth.users(id) on delete cascade,
  created_at  timestamptz not null default now()
);

alter table public.platform_admins enable row level security;

-- Cada pessoa so consegue ver a propria linha (para o site saber se ela e
-- admin). Ninguem grava pelo site: nao ha regra de insert/update/delete.
drop policy if exists platform_admins_select on public.platform_admins;
create policy platform_admins_select on public.platform_admins for select to authenticated
  using (user_id = auth.uid());

revoke all on public.platform_admins from anon, authenticated;
grant select on public.platform_admins to authenticated;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null
     and exists (select 1 from public.platform_admins where user_id = auth.uid());
$$;
revoke all on function public.is_platform_admin() from public, anon;
grant execute on function public.is_platform_admin() to authenticated;


-- ---------- 2. CADASTRAR MOTEL + PROPRIETARIO ----------

create or replace function public._platform_err(p_msg text)
returns void language plpgsql as $$
begin
  raise exception using message = p_msg, errcode = 'P0001', hint = 'plataforma';
end $$;
revoke all on function public._platform_err(text) from public, anon, authenticated;

-- A conta do proprietario precisa existir antes (o site cria a conta com a
-- chave secreta e depois chama esta funcao com a sessao do dono da plataforma).
create or replace function public.platform_create_motel(
  p_name        text,
  p_slug        text,
  p_owner_email text,
  p_address     text default null,
  p_cnpj        text default null
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_name  text := btrim(coalesce(p_name, ''));
  v_slug  text := lower(btrim(coalesce(p_slug, '')));
  v_email text := lower(btrim(coalesce(p_owner_email, '')));
  v_owner uuid;
  v_id    uuid;
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissao' using errcode = '42501';
  end if;

  if length(v_name) not between 2 and 120 then
    perform public._platform_err('O nome do motel precisa ter entre 2 e 120 caracteres.');
  end if;
  if v_slug !~ '^[a-z0-9-]{3,40}$' then
    perform public._platform_err('O endereço da página precisa ter de 3 a 40 letras minúsculas, números ou hífens.');
  end if;
  if exists (select 1 from public.motels where slug = v_slug) then
    perform public._platform_err('Já existe um motel com este endereço de página. Escolha outro.');
  end if;

  select id into v_owner from auth.users where lower(email) = v_email limit 1;
  if v_owner is null then
    perform public._platform_err('Não encontrei uma conta com o e-mail do proprietário.');
  end if;

  insert into public.motels (name, slug, address, cnpj)
  values (v_name, v_slug, nullif(btrim(coalesce(p_address, '')), ''), nullif(btrim(coalesce(p_cnpj, '')), ''))
  returning id into v_id;
  insert into public.motel_members (motel_id, user_id, role) values (v_id, v_owner, 'dono');
  insert into public.motel_settings (motel_id) values (v_id) on conflict do nothing;
  insert into public.audit_logs (motel_id, actor_id, action, details)
  values (v_id, auth.uid(), 'motel_criado',
          jsonb_build_object('proprietario', v_owner, 'pela_plataforma', true));
  return v_id;
end $$;
revoke all on function public.platform_create_motel(text, text, text, text, text) from public, anon;
grant execute on function public.platform_create_motel(text, text, text, text, text) to authenticated;


-- ---------- 3. LISTA DE TODOS OS MOTEIS ----------

create or replace function public.platform_motels()
returns table (
  id          uuid,
  name        text,
  slug        text,
  created_at  timestamptz,
  suites      bigint,
  members     bigint,
  owners      bigint
)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_platform_admin() then
    raise exception 'Sem permissao' using errcode = '42501';
  end if;
  return query
    select m.id, m.name, m.slug, m.created_at,
           (select count(*) from public.suites s where s.motel_id = m.id),
           (select count(*) from public.motel_members mm where mm.motel_id = m.id and mm.active),
           (select count(*) from public.motel_members mm where mm.motel_id = m.id and mm.active and mm.role = 'dono')
      from public.motels m
     order by m.created_at desc;
end $$;
revoke all on function public.platform_motels() from public, anon;
grant execute on function public.platform_motels() to authenticated;


-- =====================================================================
-- PASSO FINAL (uma vez so): torne-se dono da plataforma.
-- Troque SEU-EMAIL@EXEMPLO.COM pelo e-mail com que voce entra no site e
-- rode as duas linhas abaixo. A segunda deve mostrar o seu e-mail.
--
--   insert into public.platform_admins (user_id)
--   select id from auth.users where lower(email) = lower('SEU-EMAIL@EXEMPLO.COM')
--   on conflict do nothing;
--
--   select u.email from public.platform_admins a join auth.users u on u.id = a.user_id;
-- =====================================================================


-- =====================================================================
-- COMO DESFAZER (os moteis ja cadastrados continuam existindo):
--   drop function if exists public.platform_motels();
--   drop function if exists public.platform_create_motel(text, text, text, text, text);
--   drop function if exists public._platform_err(text);
--   drop function if exists public.is_platform_admin();
--   drop table if exists public.platform_admins;
-- =====================================================================
