-- =====================================================================
-- ETAPA 11 | Motel de DEMONSTRACAO (para apresentar o sistema)
--
-- PRE-REQUISITO: 01 ao 10 ja executados.
--
-- O QUE FAZ:
--   * O proprietario clica em "Criar motel de demonstracao" (tela Meus
--     estabelecimentos) e o sistema cria um motel NOVO e SEPARADO, marcado
--     como demonstracao, ja preenchido com dados ficticios:
--       - 3 categorias de suite com kit padrao e 7 suites com precos e itens;
--       - fornecedores e produtos no estoque (enxoval, amenities, frigobar e
--         limpeza), com entradas, alguns alertas de minimo e de validade;
--       - reservas: historico de 14 dias (concluidas e pagas), hospedes na
--         suite agora, proximas reservas e pedidos do site aguardando;
--       - limpezas: historico (para a media de tempo) e 2 suites em limpeza;
--       - um turno fechado ontem (com passagem de plantao).
--     As fotos das suites sao enviadas pelo site logo depois.
--   * "Apagar motel de demonstracao" (Configuracoes do motel de demonstracao)
--     apaga esse motel inteiro, com tudo o que estiver nele.
--
-- SEGURANCA (nada de dados reais e tocado):
--   * Os dados ficam SO no motel de demonstracao. Os moteis reais nao mudam.
--   * So quem ja e DONO ativo de um motel real pode criar. Um por pessoa
--     (clicar de novo devolve o que ja existe).
--   * Apagar so funciona em motel marcado como demonstracao, e so pelo dono.
--     Ninguem consegue marcar um motel real como demonstracao pelo site
--     (trava no banco).
--
-- MUDANCA NA ESTRUTURA (com justificativa): uma coluna nova e opcional
-- motels.is_demo (padrao "nao"). Motivo: separar com seguranca o motel de
-- demonstracao dos reais, para a exclusao nunca alcancar um motel real.
-- Nada existente e alterado.
--
-- Rode o arquivo inteiro de uma vez no SQL Editor. Pode rodar de novo.
-- O fim mostra como desfazer.
-- =====================================================================


-- ---------- 1. MARCA DE DEMONSTRACAO ----------

alter table public.motels add column if not exists is_demo boolean not null default false;

-- Ninguem muda essa marca pelo site (nem o dono): so as funcoes abaixo criam
-- um motel ja marcado. Impede transformar um motel real em "demonstracao"
-- para apaga-lo.
create or replace function public._motels_demo_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_demo is distinct from old.is_demo then
    raise exception 'Nao e permitido mudar a marca de demonstracao do motel';
  end if;
  return new;
end $$;
revoke all on function public._motels_demo_guard() from public, anon, authenticated;
drop trigger if exists trg_motels_demo_guard on public.motels;
create trigger trg_motels_demo_guard before update on public.motels
  for each row execute function public._motels_demo_guard();


-- ---------- 2. CRIAR O MOTEL DE DEMONSTRACAO ----------

create or replace function public.demo_motel_create()
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid    uuid := auth.uid();
  v_tz     text;
  v_motel  uuid;
  v_now    timestamp;               -- agora, no fuso do motel
  v_today  date;
  v_cat    jsonb := '{}'::jsonb;    -- nome da categoria de suite -> id
  v_scat   jsonb := '{}'::jsonb;    -- nome da categoria de estoque -> id
  v_prod   jsonb := '{}'::jsonb;    -- nome do produto -> id
  v_suite  jsonb := '{}'::jsonb;    -- numero da suite -> id
  v_price  jsonb := '{}'::jsonb;    -- numero da suite -> precos
  v_sup1   uuid;
  v_sup2   uuid;
  v_id     uuid;
  v_res    uuid;
  v_shift  uuid;
  v_code   text;
  v_alpha  constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_names  constant text[] := array['Carlos','Ana','Bruno','Juliana','Rafael','Camila','Diego','Patrícia',
                                    'Marcos','Fernanda','Lucas','Beatriz','Thiago','Larissa','André','Renata'];
  v_numbers constant text[] := array['101','102','103','201','202','301','302'];
  v_periods constant text[] := array['3h','3h','6h','3h','12h','6h','pernoite','3h'];
  v_methods constant text[] := array['pix','credito','dinheiro','debito','pix'];
  v_start  timestamp;
  v_end    timestamp;
  v_day    date;
  v_num    text;
  v_period text;
  v_total  integer;
  v_status text;
  v_i      integer;
  v_d      integer;
  v_n      integer := 0;
  v_cash   integer := 0;
  r        record;
begin
  if v_uid is null then raise exception 'Sem permissao'; end if;

  -- so o proprietario: dono ativo de pelo menos um motel REAL
  select m.timezone into v_tz
    from public.motel_members mm join public.motels m on m.id = mm.motel_id
   where mm.user_id = v_uid and mm.active and mm.role = 'dono' and not m.is_demo
   order by m.created_at limit 1;
  if v_tz is null then
    raise exception using message = 'Só o proprietário de um motel pode criar o motel de demonstração.',
      errcode = 'P0001', hint = 'estoque';
  end if;

  -- um por pessoa (dois cliques ao mesmo tempo esperam um pelo outro)
  perform pg_advisory_xact_lock(hashtext('demo_motel:' || v_uid::text));
  select m.id into v_motel
    from public.motels m join public.motel_members mm on mm.motel_id = m.id
   where m.is_demo and mm.user_id = v_uid and mm.role = 'dono' and mm.active
   limit 1;
  if v_motel is not null then return v_motel; end if;

  -- motel (os gatilhos ja criam as categorias de estoque e a lista do turno)
  insert into public.motels (name, slug, address, timezone, is_demo)
  values ('Motel Demonstração', 'demo-' || substr(md5(gen_random_uuid()::text), 1, 8),
          'Av. das Flores, 1000 — Centro (endereço fictício)', v_tz, true)
  returning id into v_motel;
  insert into public.motel_members (motel_id, user_id, role) values (v_motel, v_uid, 'dono');
  insert into public.motel_settings (motel_id) values (v_motel);

  v_now := now() at time zone v_tz;
  v_today := v_now::date;

  -- ===== categorias de suite e suites =====
  for r in select * from (values ('Standard'), ('Luxo'), ('Master com hidro')) as t(name) loop
    insert into public.suite_categories (motel_id, name) values (v_motel, r.name) returning id into v_id;
    v_cat := v_cat || jsonb_build_object(r.name, v_id);
  end loop;

  for r in select * from (values
    ('101', 'Standard', '{"3h": 7000, "6h": 9500, "12h": 13000, "pernoite": 15000}'::jsonb,
       array['Cama queen','Ar-condicionado','Smart TV 43"','Frigobar','Wi-Fi','Garagem privativa']),
    ('102', 'Standard', '{"3h": 7000, "6h": 9500, "12h": 13000, "pernoite": 15000}'::jsonb,
       array['Cama queen','Ar-condicionado','Smart TV 43"','Frigobar','Wi-Fi','Garagem privativa']),
    ('103', 'Standard', '{"3h": 7500, "6h": 10000, "12h": 13500, "pernoite": 16000}'::jsonb,
       array['Cama queen','Ar-condicionado','Smart TV 43"','Frigobar','Wi-Fi','Garagem privativa','Espelho no teto']),
    ('201', 'Luxo', '{"3h": 9900, "6h": 13000, "12h": 17000, "pernoite": 20000}'::jsonb,
       array['Cama king','Ar-condicionado','Smart TV 55"','Som ambiente','Frigobar','Wi-Fi','Garagem privativa','Ducha dupla']),
    ('202', 'Luxo', '{"3h": 9900, "6h": 13000, "12h": 17000, "pernoite": 20000}'::jsonb,
       array['Cama king','Ar-condicionado','Smart TV 55"','Som ambiente','Frigobar','Wi-Fi','Garagem privativa','Ducha dupla']),
    ('301', 'Master com hidro', '{"3h": 15000, "6h": 21000, "12h": 28000, "pernoite": 34000}'::jsonb,
       array['Cama king','Hidromassagem','Cromoterapia','Ar-condicionado','Smart TV 65"','Som ambiente','Frigobar','Wi-Fi','Garagem privativa']),
    ('302', 'Master com hidro', '{"3h": 16000, "6h": 22000, "12h": 29000, "pernoite": 36000}'::jsonb,
       array['Cama king','Hidromassagem','Cromoterapia','Sauna','Ar-condicionado','Smart TV 65"','Som ambiente','Frigobar','Wi-Fi','Garagem privativa'])
  ) as t(num, cat, prices, items) loop
    insert into public.suites (motel_id, number, type, prices_cents, items, category_id)
    values (v_motel, r.num, r.cat, r.prices, r.items, (v_cat->>r.cat)::uuid)
    returning id into v_id;
    v_suite := v_suite || jsonb_build_object(r.num, v_id);
    v_price := v_price || jsonb_build_object(r.num, r.prices);
  end loop;

  -- ===== estoque: fornecedores, produtos e entradas =====
  select coalesce(jsonb_object_agg(name, id), '{}'::jsonb) into v_scat
    from public.stock_categories where motel_id = v_motel;

  insert into public.suppliers (motel_id, name, phone, notes)
  values (v_motel, 'Distribuidora Exemplo (fictícia)', '(11) 4000-0000', 'Fornecedor de demonstração')
  returning id into v_sup1;
  insert into public.suppliers (motel_id, name, phone, notes)
  values (v_motel, 'Bebidas Modelo (fictícia)', '(11) 4000-0001', 'Fornecedor de demonstração')
  returning id into v_sup2;

  -- nome, categoria, unidade, tipo, minimo, validade?, preco de venda, quantidade de entrada, custo (centavos), fornecedor
  for r in select * from (values
    ('Toalha de banho',        'Enxoval',   'un',  'enxoval', 20, false, null::int, 40, 3500, 1),
    ('Toalha de rosto',        'Enxoval',   'un',  'enxoval', 20, false, null,      40, 1800, 1),
    ('Lençol casal',           'Enxoval',   'un',  'enxoval', 15, false, null,      30, 6000, 1),
    ('Fronha',                 'Enxoval',   'un',  'enxoval', 20, false, null,      40, 1200, 1),
    ('Roupão',                 'Enxoval',   'un',  'enxoval',  6, false, null,       8, 9000, 1),
    ('Sabonete 25 g',          'Amenities', 'un',  'consumo', 50, false, null,     200,   60, 1),
    ('Shampoo sachê',          'Amenities', 'un',  'consumo', 50, false, null,      35,   45, 1),
    ('Preservativo',           'Amenities', 'un',  'consumo', 60, true,  null,     150,   90, 1),
    ('Kit escova e creme dental','Amenities','un', 'consumo', 30, false, null,      80,  150, 1),
    ('Sais de banho',          'Amenities', 'un',  'consumo', 10, false, null,      25,  400, 1),
    ('Água mineral 500 ml',    'Frigobar',  'un',  'consumo', 24, true,  600,       60,  150, 2),
    ('Refrigerante lata',      'Frigobar',  'un',  'consumo', 24, true,  800,       48,  280, 2),
    ('Cerveja long neck',      'Frigobar',  'un',  'consumo', 24, true,  1400,      18,  550, 2),
    ('Energético lata',        'Frigobar',  'un',  'consumo', 12, true,  1600,      24,  700, 2),
    ('Chocolate 90 g',         'Frigobar',  'un',  'consumo', 12, true,  1200,      30,  500, 2),
    ('Espumante 750 ml',       'Frigobar',  'un',  'consumo',  4, true,  9900,       6, 3500, 2),
    ('Desinfetante 5 L',       'Limpeza',   'un',  'consumo',  2, false, null,       6, 2200, 1),
    ('Detergente 500 ml',      'Limpeza',   'un',  'consumo',  6, false, null,      12,  250, 1),
    ('Saco de lixo (rolo)',    'Limpeza',   'un',  'consumo',  5, false, null,       3,  900, 1)
  ) as t(name, cat, unit, kind, min_qty, expiry, sale, qty, cost, sup) loop
    insert into public.products (motel_id, category_id, name, unit, kind, min_qty, tracks_expiry, sale_price_cents)
    values (v_motel, (v_scat->>r.cat)::uuid, r.name, r.unit, r.kind, r.min_qty, r.expiry, r.sale)
    returning id into v_id;
    v_prod := v_prod || jsonb_build_object(r.name, v_id);
    perform public.stock_entry(
      v_motel, gen_random_uuid(), v_id, r.qty, r.cost,
      case r.sup when 1 then v_sup1 else v_sup2 end,
      case when r.expiry then 'DEMO-' || to_char(v_today, 'MMYY') end,
      -- validade: a cerveja vence em 10 dias (aparece o alerta); o resto, em meses
      case when not r.expiry then null
           when r.name = 'Cerveja long neck' then v_today + 10
           else v_today + 180 end,
      'NF-DEMO-' || lpad((100 + v_n)::text, 4, '0'),
      'Dado de demonstração');
    v_n := v_n + 1;
  end loop;

  -- enxoval em uso nas suites (estoque -> em uso)
  perform public.stock_transfer(v_motel, gen_random_uuid(), (v_prod->>'Toalha de banho')::uuid, 14, 'estoque', 'em_uso', 'Dado de demonstração');
  perform public.stock_transfer(v_motel, gen_random_uuid(), (v_prod->>'Lençol casal')::uuid, 7, 'estoque', 'em_uso', 'Dado de demonstração');
  perform public.stock_transfer(v_motel, gen_random_uuid(), (v_prod->>'Fronha')::uuid, 14, 'estoque', 'em_uso', 'Dado de demonstração');
  -- algumas saidas de consumo (aparecem no historico e no relatorio de consumo)
  perform public.stock_exit(v_motel, gen_random_uuid(), (v_prod->>'Água mineral 500 ml')::uuid, 'consumo', 12, 'estoque', null, 'Dado de demonstração');
  perform public.stock_exit(v_motel, gen_random_uuid(), (v_prod->>'Refrigerante lata')::uuid, 'consumo', 8, 'estoque', null, 'Dado de demonstração');
  perform public.stock_exit(v_motel, gen_random_uuid(), (v_prod->>'Sabonete 25 g')::uuid, 'consumo', 40, 'estoque', null, 'Dado de demonstração');
  perform public.stock_exit(v_motel, gen_random_uuid(), (v_prod->>'Desinfetante 5 L')::uuid, 'uso_interno', 1, 'estoque', null, 'Dado de demonstração');

  -- ===== kit padrao de cada categoria =====
  for r in select * from (values
    ('Standard', 'Toalha de banho', 2), ('Standard', 'Toalha de rosto', 2), ('Standard', 'Lençol casal', 1),
    ('Standard', 'Fronha', 2), ('Standard', 'Sabonete 25 g', 2), ('Standard', 'Shampoo sachê', 1),
    ('Standard', 'Preservativo', 2),
    ('Luxo', 'Toalha de banho', 2), ('Luxo', 'Toalha de rosto', 2), ('Luxo', 'Lençol casal', 1),
    ('Luxo', 'Fronha', 2), ('Luxo', 'Sabonete 25 g', 2), ('Luxo', 'Shampoo sachê', 2),
    ('Luxo', 'Preservativo', 2), ('Luxo', 'Kit escova e creme dental', 2),
    ('Master com hidro', 'Toalha de banho', 2), ('Master com hidro', 'Toalha de rosto', 2),
    ('Master com hidro', 'Lençol casal', 1), ('Master com hidro', 'Fronha', 2), ('Master com hidro', 'Roupão', 2),
    ('Master com hidro', 'Sabonete 25 g', 2), ('Master com hidro', 'Shampoo sachê', 2),
    ('Master com hidro', 'Preservativo', 3), ('Master com hidro', 'Kit escova e creme dental', 2),
    ('Master com hidro', 'Sais de banho', 1)
  ) as t(cat, prod, qty) loop
    insert into public.suite_category_kits (category_id, product_id, motel_id, qty)
    values ((v_cat->>r.cat)::uuid, (v_prod->>r.prod)::uuid, v_motel, r.qty);
  end loop;

  -- ===== historico: 13 dias de reservas concluidas e pagas =====
  -- (ontem fica num turno fechado; as limpezas alimentam o tempo medio)
  insert into public.shifts (motel_id, status, opened_by, opened_at, opening_float_cents, opening_notes,
                             closed_by, closed_at, counted_cash_cents, expected_cash_cents, difference_cents, handover_notes)
  values (v_motel, 'fechado', v_uid, ((v_today - 1) + time '08:00') at time zone v_tz, 20000, 'Turno de demonstração',
          v_uid, ((v_today - 1) + time '23:50') at time zone v_tz, 0, 0, 0,
          'Suíte 202: controle do ar-condicionado com pilha fraca. Pedido de espumante chegou e já está no estoque.')
  returning id into v_shift;

  for v_d in 1..13 loop
    v_day := v_today - v_d;
    for v_i in 1..(3 + (v_d % 3)) loop
      v_n := v_n + 1;
      v_num := v_numbers[1 + ((v_d * 3 + v_i * 2) % 7)];
      v_period := v_periods[1 + ((v_d + v_i) % 8)];
      v_start := v_day + time '13:00' + make_interval(mins => (v_i - 1) * 150 + (v_d % 4) * 15);
      v_end := case v_period
                 when '3h' then v_start + interval '3 hours'
                 when '6h' then v_start + interval '6 hours'
                 when '12h' then v_start + interval '12 hours'
                 else (v_day + 1) + time '12:00' end;
      v_total := (v_price->v_num->>v_period)::integer;
      v_status := case when v_n % 11 = 0 then 'cancelada' when v_n % 17 = 0 then 'nao_compareceu' else 'concluida' end;
      v_code := '';
      for v_i2 in 1..6 loop v_code := v_code || substr(v_alpha, 1 + floor(random() * 32)::int, 1); end loop;
      insert into public.reservations (motel_id, suite_id, code, guest_name, stay_date, period, arrival_time,
                                       total_cents, status, adult_confirmed, created_at)
      values (v_motel, (v_suite->>v_num)::uuid, v_code, v_names[1 + (v_n % 16)], v_day, v_period, v_start::time,
              v_total, v_status, true, (v_start - interval '2 hours') at time zone v_tz)
      on conflict (motel_id, code) do nothing
      returning id into v_res;
      continue when v_res is null or v_status <> 'concluida';

      insert into public.payments (motel_id, reservation_id, shift_id, method, amount_cents, created_by, created_at, client_key)
      values (v_motel, v_res, case when v_d = 1 then v_shift end, v_methods[1 + (v_n % 5)], v_total, v_uid,
              least(v_end, v_now) at time zone v_tz, gen_random_uuid());
      if v_d = 1 and v_methods[1 + (v_n % 5)] = 'dinheiro' then v_cash := v_cash + v_total; end if;

      if v_end < v_now then
        insert into public.housekeeping_tasks (motel_id, suite_id, reservation_id, status, origin, checkout_at,
                                               requested_by, started_by, started_at, finished_by, finished_at,
                                               condition, notes, created_at)
        values (v_motel, (v_suite->>v_num)::uuid, v_res, 'concluida', 'saida', v_end at time zone v_tz,
                v_uid, v_uid, (v_end + make_interval(mins => 4 + v_n % 6)) at time zone v_tz,
                v_uid, (v_end + make_interval(mins => 22 + (v_n * 7) % 16)) at time zone v_tz,
                case when v_n % 9 = 0 then 'observacoes' else 'ok' end,
                case when v_n % 9 = 0 then 'Lâmpada do abajur queimada (trocada).' end,
                v_end at time zone v_tz);
      end if;
    end loop;
  end loop;

  -- fecha o caixa de ontem sem diferenca
  update public.shifts
     set expected_cash_cents = 20000 + v_cash, counted_cash_cents = 20000 + v_cash, difference_cents = 0
   where id = v_shift;

  -- ===== agora: hospedes na suite (201 e 301) =====
  for r in select * from (values ('201', '3h', 70, 'Camila'), ('301', '6h', 110, 'Rafael')) as t(num, period, mins_ago, guest) loop
    v_start := date_trunc('minute', v_now - make_interval(mins => r.mins_ago));
    v_code := '';
    for v_i2 in 1..6 loop v_code := v_code || substr(v_alpha, 1 + floor(random() * 32)::int, 1); end loop;
    insert into public.reservations (motel_id, suite_id, code, guest_name, stay_date, period, arrival_time,
                                     total_cents, status, adult_confirmed, created_at)
    values (v_motel, (v_suite->>r.num)::uuid, v_code, r.guest, v_start::date, r.period, v_start::time,
            (v_price->r.num->>r.period)::integer, 'chegou', true, v_start at time zone v_tz);
  end loop;

  -- ===== agora: 102 aguardando limpeza e 202 em limpeza =====
  insert into public.housekeeping_tasks (motel_id, suite_id, status, origin, checkout_at, requested_by, created_at)
  values (v_motel, (v_suite->>'102')::uuid, 'aguardando', 'saida', now() - interval '6 minutes', v_uid, now() - interval '6 minutes');
  insert into public.housekeeping_tasks (motel_id, suite_id, status, origin, checkout_at, requested_by, started_by, started_at, created_at)
  values (v_motel, (v_suite->>'202')::uuid, 'em_limpeza', 'saida', now() - interval '18 minutes', v_uid, v_uid,
          now() - interval '12 minutes', now() - interval '18 minutes');

  -- ===== proximas reservas confirmadas e pedidos do site =====
  for r in select * from (values
    ('101', 0, 3, '3h', 'Marcos', 'confirmada', null::text),
    ('103', 1, 0, '6h', 'Fernanda', 'confirmada', '11988887777'),
    ('302', 1, 0, 'pernoite', 'Thiago', 'confirmada', null),
    ('201', 2, 0, '3h', 'Beatriz', 'confirmada', '11977776666'),
    ('202', 1, 0, '3h', 'Larissa', 'pendente', '11966665555'),
    ('301', 2, 0, '12h', 'André', 'pendente', '11955554444')
  ) as t(num, plus_days, plus_hours, period, guest, status, phone) loop
    -- hoje: daqui a algumas horas; outros dias: a noite (20:00 ou 21:30)
    v_start := case when r.plus_days = 0 then date_trunc('hour', v_now) + make_interval(hours => r.plus_hours)
                    when r.num in ('302', '301') then (v_today + r.plus_days) + time '21:30'
                    else (v_today + r.plus_days) + time '20:00' end;
    v_code := '';
    for v_i2 in 1..6 loop v_code := v_code || substr(v_alpha, 1 + floor(random() * 32)::int, 1); end loop;
    insert into public.reservations (motel_id, suite_id, code, guest_name, guest_phone, stay_date, period, arrival_time,
                                     total_cents, status, adult_confirmed, consent_at, terms_version, created_at)
    values (v_motel, (v_suite->>r.num)::uuid, v_code, r.guest, r.phone, v_start::date, r.period, v_start::time,
            (v_price->r.num->>r.period)::integer, r.status, true,
            case when r.status = 'pendente' then now() end,
            case when r.status = 'pendente' then 'demo' end,
            now() - interval '30 minutes');
  end loop;

  insert into public.audit_logs (motel_id, actor_id, action, details)
  values (v_motel, v_uid, 'demo_criado', '{}'::jsonb);
  return v_motel;
end $$;
revoke all on function public.demo_motel_create() from public, anon;
grant execute on function public.demo_motel_create() to authenticated;


-- ---------- 3. APAGAR O MOTEL DE DEMONSTRACAO ----------
-- Apaga o motel inteiro (so se for de demonstracao e quem pede for o dono).
-- As fotos do Storage sao apagadas pelo site antes de chamar esta funcao.

create or replace function public.demo_motel_delete(p_motel uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.has_role(p_motel, array['dono']) then raise exception 'Sem permissao'; end if;
  if not exists (select 1 from public.motels where id = p_motel and is_demo) then
    raise exception using message = 'Este motel não é de demonstração: ele não pode ser apagado por aqui.',
      errcode = 'P0001', hint = 'estoque';
  end if;
  -- ordem certa por causa das travas do historico (reservas e movimentacoes)
  delete from public.reservations where motel_id = p_motel;      -- leva consumos e pagamentos
  delete from public.stock_movements where motel_id = p_motel;   -- leva lotes usados e custos
  delete from public.products where motel_id = p_motel;
  delete from public.suites where motel_id = p_motel;
  delete from public.motels where id = p_motel and is_demo;      -- leva todo o resto
end $$;
revoke all on function public.demo_motel_delete(uuid) from public, anon;
grant execute on function public.demo_motel_delete(uuid) to authenticated;


-- ---------- COMO DESFAZER (apague antes o motel de demonstracao pelo site) ----------
-- drop function if exists public.demo_motel_create();
-- drop function if exists public.demo_motel_delete(uuid);
-- drop trigger if exists trg_motels_demo_guard on public.motels;
-- drop function if exists public._motels_demo_guard();
-- alter table public.motels drop column if exists is_demo;
