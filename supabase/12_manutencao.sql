-- =====================================================================
-- 12_manutencao.sql  (precisa do 01 ao 05 antes)
--
-- MANUTENCAO: chamados de conserto (ar quebrado, lampada, chuveiro...),
-- de uma suite ou de uma area comum. Toda a equipe abre e acompanha;
-- recepcao e dono assumem e resolvem, informando quanto custou.
--
-- So ACRESCENTA (tabela nova + funcoes). Pode rodar de novo sem erro.
-- O fim do arquivo mostra como desfazer.
--
-- Colunas de maintenance_tickets:
--   motel_id      de qual motel e o chamado (regra RLS por motel)
--   suite_id      suite com defeito; vazio = area comum (recepcao, garagem...)
--   place         nome da area comum, quando nao e suite
--   title         o que quebrou, em poucas palavras
--   details       explicacao opcional
--   priority      baixa | normal | urgente
--   status        aberto | em_andamento | resolvido | cancelado
--   opened_by/at  quem abriu e quando
--   started_by/at quem assumiu e quando
--   resolved_by/at, resolution, cost_cents  quem resolveu, o que fez e
--                 quanto custou (em centavos; vai para os relatorios)
--   client_key    chave anti-duplicidade (clique duplo nao abre 2 chamados)
-- =====================================================================

create table if not exists public.maintenance_tickets (
  id            uuid primary key default gen_random_uuid(),
  motel_id      uuid not null references public.motels(id) on delete cascade,
  suite_id      uuid,
  place         text check (place is null or length(btrim(place)) between 2 and 60),
  title         text not null check (length(btrim(title)) between 3 and 120),
  details       text check (details is null or length(details) <= 1000),
  priority      text not null default 'normal' check (priority in ('baixa','normal','urgente')),
  status        text not null default 'aberto' check (status in ('aberto','em_andamento','resolvido','cancelado')),
  opened_by     uuid,
  opened_at     timestamptz not null default now(),
  started_by    uuid,
  started_at    timestamptz,
  resolved_by   uuid,
  resolved_at   timestamptz,
  resolution    text check (resolution is null or length(resolution) <= 1000),
  cost_cents    integer check (cost_cents is null or cost_cents between 0 and 100000000),
  client_key    uuid not null,
  unique (motel_id, client_key),
  -- a suite precisa ser do MESMO motel do chamado
  foreign key (motel_id, suite_id) references public.suites (motel_id, id) on delete cascade,
  check (suite_id is not null or place is not null)
);
create index if not exists maintenance_tickets_motel_idx on public.maintenance_tickets (motel_id, opened_at desc);
create index if not exists maintenance_tickets_open_idx on public.maintenance_tickets (motel_id) where status in ('aberto','em_andamento');


-- ---------- REGRAS (RLS) ----------
-- Toda a equipe do motel ve os chamados (nao ha dado de hospede aqui).
-- Ninguem grava direto na tabela: so pelas funcoes abaixo, que conferem o perfil.
alter table public.maintenance_tickets enable row level security;
drop policy if exists maintenance_select on public.maintenance_tickets;
create policy maintenance_select on public.maintenance_tickets for select to authenticated
  using (public.is_member(motel_id));
revoke all on public.maintenance_tickets from anon, authenticated;
grant select on public.maintenance_tickets to authenticated;


-- ---------- FUNCOES ----------

-- Abrir (toda a equipe). Devolve o id do chamado.
create or replace function public.maintenance_open(
  p_motel uuid, p_key uuid, p_suite uuid, p_place text, p_title text,
  p_details text default null, p_priority text default 'normal')
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not public.is_member(p_motel) then raise exception 'Sem permissao'; end if;
  -- repetiu o mesmo envio: devolve o chamado ja criado
  select id into v_id from public.maintenance_tickets where motel_id = p_motel and client_key = p_key;
  if v_id is not null then return v_id; end if;

  if p_suite is null and nullif(btrim(p_place), '') is null then
    perform public._stock_err('Escolha a suíte ou escreva o local.');
  end if;
  if p_suite is not null and not exists (select 1 from public.suites where id = p_suite and motel_id = p_motel) then
    perform public._stock_err('Suíte não encontrada.');
  end if;
  if length(btrim(coalesce(p_title, ''))) < 3 then
    perform public._stock_err('Descreva o problema (pelo menos 3 letras).');
  end if;
  if coalesce(p_priority, 'normal') not in ('baixa','normal','urgente') then
    perform public._stock_err('Prioridade inválida.');
  end if;

  insert into public.maintenance_tickets (motel_id, suite_id, place, title, details, priority, opened_by, client_key)
  values (p_motel, p_suite, case when p_suite is null then left(btrim(p_place), 60) end, left(btrim(p_title), 120),
          nullif(left(btrim(coalesce(p_details, '')), 1000), ''), coalesce(p_priority, 'normal'), auth.uid(), p_key)
  returning id into v_id;
  insert into public.audit_logs (motel_id, actor_id, action, details)
  values (p_motel, auth.uid(), 'manutencao_aberta', jsonb_build_object('ticket', v_id, 'suite', p_suite, 'prioridade', p_priority));
  return v_id;
end $$;

-- Assumir (dono e recepcao).
create or replace function public.maintenance_start(p_motel uuid, p_ticket uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(p_motel, array['dono','recepcao']) then raise exception 'Sem permissao'; end if;
  update public.maintenance_tickets set status = 'em_andamento', started_by = auth.uid(), started_at = now()
   where id = p_ticket and motel_id = p_motel and status = 'aberto';
  if not found then perform public._stock_err('Este chamado já foi assumido ou encerrado. Atualize a página.'); end if;
  insert into public.audit_logs (motel_id, actor_id, action, details)
  values (p_motel, auth.uid(), 'manutencao_assumida', jsonb_build_object('ticket', p_ticket));
end $$;

-- Resolver (dono e recepcao), com o que foi feito e o custo.
create or replace function public.maintenance_resolve(p_motel uuid, p_ticket uuid, p_resolution text, p_cost_cents integer default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(p_motel, array['dono','recepcao']) then raise exception 'Sem permissao'; end if;
  if length(btrim(coalesce(p_resolution, ''))) < 3 then
    perform public._stock_err('Conte o que foi feito (pelo menos 3 letras).');
  end if;
  if p_cost_cents is not null and (p_cost_cents < 0 or p_cost_cents > 100000000) then
    perform public._stock_err('Custo inválido.');
  end if;
  update public.maintenance_tickets
     set status = 'resolvido', resolved_by = auth.uid(), resolved_at = now(),
         resolution = left(btrim(p_resolution), 1000), cost_cents = p_cost_cents,
         started_by = coalesce(started_by, auth.uid()), started_at = coalesce(started_at, now())
   where id = p_ticket and motel_id = p_motel and status in ('aberto','em_andamento');
  if not found then perform public._stock_err('Este chamado já foi encerrado. Atualize a página.'); end if;
  insert into public.audit_logs (motel_id, actor_id, action, details)
  values (p_motel, auth.uid(), 'manutencao_resolvida', jsonb_build_object('ticket', p_ticket, 'custo', p_cost_cents));
end $$;

-- Cancelar (dono; ou quem abriu, enquanto ninguem assumiu).
create or replace function public.maintenance_cancel(p_motel uuid, p_ticket uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_motel) then raise exception 'Sem permissao'; end if;
  update public.maintenance_tickets set status = 'cancelado', resolved_by = auth.uid(), resolved_at = now()
   where id = p_ticket and motel_id = p_motel
     and (
       (status in ('aberto','em_andamento') and public.has_role(p_motel, array['dono']))
       or (status = 'aberto' and opened_by = auth.uid())
     );
  if not found then perform public._stock_err('Não foi possível cancelar: o chamado já andou ou você não tem permissão.'); end if;
  insert into public.audit_logs (motel_id, actor_id, action, details)
  values (p_motel, auth.uid(), 'manutencao_cancelada', jsonb_build_object('ticket', p_ticket));
end $$;

revoke all on function public.maintenance_open(uuid, uuid, uuid, text, text, text, text) from public, anon;
revoke all on function public.maintenance_start(uuid, uuid) from public, anon;
revoke all on function public.maintenance_resolve(uuid, uuid, text, integer) from public, anon;
revoke all on function public.maintenance_cancel(uuid, uuid) from public, anon;
grant execute on function public.maintenance_open(uuid, uuid, uuid, text, text, text, text) to authenticated;
grant execute on function public.maintenance_start(uuid, uuid) to authenticated;
grant execute on function public.maintenance_resolve(uuid, uuid, text, integer) to authenticated;
grant execute on function public.maintenance_cancel(uuid, uuid) to authenticated;


-- =====================================================================
-- COMO DESFAZER (apaga todos os chamados de manutencao):
--
-- drop function if exists public.maintenance_cancel(uuid, uuid),
--   public.maintenance_resolve(uuid, uuid, text, integer),
--   public.maintenance_start(uuid, uuid),
--   public.maintenance_open(uuid, uuid, uuid, text, text, text, text);
-- drop table if exists public.maintenance_tickets;
-- =====================================================================
