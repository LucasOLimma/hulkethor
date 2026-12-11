-- Teste do 12_manutencao.sql num Postgres de teste (NUNCA no banco real).
-- Rodar depois do 01..12: psql -v ON_ERROR_STOP=1 -f tests/sql/12_manutencao.test.sql
-- Tudo roda dentro de uma transacao que e desfeita no fim.
begin;

insert into auth.users (id, email) values
  ('00000000-0000-4000-8000-000000000001', 'dono@teste'),
  ('00000000-0000-4000-8000-000000000002', 'recepcao@teste'),
  ('00000000-0000-4000-8000-000000000003', 'camareira@teste'),
  ('00000000-0000-4000-8000-000000000004', 'outro@teste');
insert into public.motels (id, name, slug) values
  ('10000000-0000-4000-8000-000000000001', 'Motel A', 'teste-a'),
  ('10000000-0000-4000-8000-000000000002', 'Motel B', 'teste-b');
insert into public.motel_members (motel_id, user_id, role) values
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'dono'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000002', 'recepcao'),
  ('10000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000003', 'camareira'),
  ('10000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000004', 'dono');
insert into public.suites (id, motel_id, number, type) values
  ('20000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000001', '101', 'Luxo'),
  ('20000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000002', '201', 'Luxo');

create temp table ids (name text primary key, id uuid);
grant all on ids to authenticated;

create or replace function pg_temp.as_user(u text) returns void language plpgsql as $$
begin
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', u, true);
end $$;

create or replace function pg_temp.fails(sql text, expected text) returns void language plpgsql as $$
begin
  execute sql;
  raise exception 'DEVIA FALHAR: %', sql;
exception when others then
  if sqlerrm like 'DEVIA FALHAR%' then raise; end if;
  if position(expected in sqlerrm) = 0 then raise exception 'erro diferente do esperado (%): %', expected, sqlerrm; end if;
end $$;

-- 1) camareira abre um chamado da suite; mesmo envio repetido nao duplica
select pg_temp.as_user('00000000-0000-4000-8000-000000000003');
insert into ids values ('t1', public.maintenance_open('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
  '20000000-0000-4000-8000-000000000001', null, 'Ar-condicionado pingando', null, 'urgente'));
do $$ begin
  if public.maintenance_open('10000000-0000-4000-8000-000000000001', '30000000-0000-4000-8000-000000000001',
       '20000000-0000-4000-8000-000000000001', null, 'Ar-condicionado pingando', null, 'urgente') <> (select id from ids where name = 't1')
  then raise exception 'clique duplo criou outro chamado'; end if;
  if (select count(*) from public.maintenance_tickets) <> 1 then raise exception 'camareira deveria ver 1 chamado'; end if;
end $$;
-- camareira nao assume, nao grava direto, nao usa suite de outro motel
select pg_temp.fails(format('select public.maintenance_start(%L, %L)', '10000000-0000-4000-8000-000000000001', (select id from ids where name = 't1')), 'Sem permissao');
select pg_temp.fails($$insert into public.maintenance_tickets (motel_id, place, title, client_key) values ('10000000-0000-4000-8000-000000000001', 'Garagem', 'Teste', gen_random_uuid())$$, 'permission denied');
select pg_temp.fails($$select public.maintenance_open('10000000-0000-4000-8000-000000000001', gen_random_uuid(), '20000000-0000-4000-8000-000000000002', null, 'Lampada', null, 'normal')$$, 'Suíte não encontrada');
select pg_temp.fails($$select public.maintenance_open('10000000-0000-4000-8000-000000000001', gen_random_uuid(), null, '  ', 'Lampada', null, 'normal')$$, 'Escolha a suíte');
select pg_temp.fails($$select public.maintenance_open('10000000-0000-4000-8000-000000000001', gen_random_uuid(), null, 'Garagem', 'Lampada', null, 'altissima')$$, 'Prioridade');
-- camareira abre na area comum e cancela o proprio chamado (ainda aberto)
insert into ids values ('t2', public.maintenance_open('10000000-0000-4000-8000-000000000001', gen_random_uuid(), null, 'Garagem', 'Lâmpada queimada'));
select public.maintenance_cancel('10000000-0000-4000-8000-000000000001', (select id from ids where name = 't2'));
reset role;

-- 2) dono de OUTRO motel nao ve nem mexe
select pg_temp.as_user('00000000-0000-4000-8000-000000000004');
do $$ begin
  if (select count(*) from public.maintenance_tickets) <> 0 then raise exception 'outro motel enxergou chamados'; end if;
end $$;
select pg_temp.fails(format('select public.maintenance_resolve(%L, %L, %L, 100)', '10000000-0000-4000-8000-000000000001', (select id from ids where name = 't1'), 'Consertado'), 'Sem permissao');
select pg_temp.fails(format('select public.maintenance_resolve(%L, %L, %L, 100)', '10000000-0000-4000-8000-000000000002', (select id from ids where name = 't1'), 'Consertado'), 'já foi encerrado');
reset role;

-- 3) recepcao assume e resolve com custo; nao da para resolver de novo
select pg_temp.as_user('00000000-0000-4000-8000-000000000002');
select public.maintenance_start('10000000-0000-4000-8000-000000000001', (select id from ids where name = 't1'));
select pg_temp.fails(format('select public.maintenance_resolve(%L, %L, %L, 100)', '10000000-0000-4000-8000-000000000001', (select id from ids where name = 't1'), 'ok'), 'pelo menos 3');
select public.maintenance_resolve('10000000-0000-4000-8000-000000000001', (select id from ids where name = 't1'), 'Trocado o dreno', 15000);
select pg_temp.fails(format('select public.maintenance_resolve(%L, %L, %L, 100)', '10000000-0000-4000-8000-000000000001', (select id from ids where name = 't1'), 'De novo'), 'já foi encerrado');
do $$ declare t record; begin
  select * into t from public.maintenance_tickets where id = (select id from ids where name = 't1');
  if t.status <> 'resolvido' or t.cost_cents <> 15000 or t.resolved_by <> '00000000-0000-4000-8000-000000000002' then
    raise exception 'chamado nao ficou resolvido certo: %', row_to_json(t);
  end if;
  if (select status from public.maintenance_tickets where id = (select id from ids where name = 't2')) <> 'cancelado' then
    raise exception 'chamado 2 deveria estar cancelado';
  end if;
end $$;
reset role;

do $$ begin
  if (select count(*) from public.audit_logs where action like 'manutencao_%') <> 5 then
    raise exception 'auditoria: esperava 5 registros, veio %', (select count(*) from public.audit_logs where action like 'manutencao_%');
  end if;
end $$;

select 'OK: 12_manutencao passou em todos os testes' as resultado;
rollback;
