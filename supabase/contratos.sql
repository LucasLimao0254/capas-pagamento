
-- ============ Divisão Contabilidade: contrato → ficha CPL/Contabilidade → nota de empenho ============
-- 1. ficha          a CPL insere o contrato; o app preenche a ficha e a CPL confere
-- 2. contabilidade  ficha encaminhada: a Contabilidade providencia e anexa a nota de empenho
--    devolvido      a Contabilidade devolveu à CPL, com o motivo
-- 3. empenhado      há pelo menos uma nota de empenho anexada (reforços entram como novas notas)
-- A situação só muda pelas funções cont_…; o app não a altera direto na tabela.
-- Papel na divisão: 'cpl' insere e confere; 'contabilidade' anexa o empenho; nulo só consulta. O administrador faz os dois.
alter table public.perfis add column if not exists cont_papel text;
alter table public.perfis drop constraint if exists perfis_cont_papel_check;
alter table public.perfis add constraint perfis_cont_papel_check check (cont_papel in ('cpl', 'contabilidade'));
create or replace function public.perfis_cont_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and new.cont_papel is distinct from old.cont_papel and not public.sou_dono() then
    raise exception 'Só o dono do app muda setores e acessos.';
  end if;
  return new;
end $$;
drop trigger if exists perfis_cont_antes on public.perfis;
create trigger perfis_cont_antes before update on public.perfis for each row execute function public.perfis_cont_antes();
grant update (cont_papel) on public.perfis to authenticated;

create or replace function public.cont_pode(p_papel text) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select admin or dono or (cont_papel = p_papel and 'contabilidade' = any (divisoes)) from perfis where id = auth.uid()), false)
$$;

create table if not exists public.cont_contratos (
  id            uuid primary key default gen_random_uuid(),
  contrato      text not null default '' check (length(contrato) <= 60),      -- "192/2026-SEMED"
  credor        text not null default '' check (length(credor) <= 200),
  cnpj          text not null default '' check (cnpj ~ '^([0-9]{11}|[0-9]{14})?$'),
  valor         numeric(15, 2) check (valor >= 0),
  d             jsonb not null default '{}' check (jsonb_typeof(d) = 'object' and length(d::text) <= 20000), -- demais campos da ficha
  arquivos      jsonb not null default '[]' check (jsonb_typeof(arquivos) = 'array' and jsonb_array_length(arquivos) <= 20), -- [{p: caminho, n: nome}]
  situacao      text not null default 'ficha' check (situacao in ('ficha', 'contabilidade', 'devolvido', 'empenhado')),
  situacao_em   timestamptz not null default now(),
  enviado_em    timestamptz,                    -- data que sai no rodapé da ficha
  motivo        text not null default '',       -- por que foi devolvido
  criado_em     timestamptz not null default now(),
  criado_por_nome   text,
  alterado_em       timestamptz not null default now(),
  alterado_por_nome text
);
-- Nº comparável: "01/2026 – A" e "1/2026-a" são o mesmo contrato (igual ao app)
create or replace function public.cont_num(t text) returns text
language sql immutable set search_path = public as $$
  select regexp_replace(upper(regexp_replace(regexp_replace(coalesce(t, ''), '[–—]', '-', 'g'), '\s', '', 'g')), '^0+(\d)', '\1')
$$;
drop index if exists public.cont_contratos_numero_idx;
create unique index cont_contratos_numero_idx on public.cont_contratos (public.cont_num(contrato)) where contrato <> '';
create table if not exists public.cont_empenhos (
  id            uuid primary key default gen_random_uuid(),
  contrato_id   uuid not null references public.cont_contratos (id),
  numero        text not null check (btrim(numero) <> '' and length(numero) <= 40),
  data          date not null check (data between date '2000-01-01' and date '2100-01-01'),
  valor         numeric(15, 2) not null check (valor > 0),
  arquivo       text not null,
  criado_em     timestamptz not null default now(),
  criado_por_nome text,
  unique (contrato_id, numero)
);
create table if not exists public.cont_historico (
  id            bigint generated always as identity primary key,
  contrato_id   uuid not null references public.cont_contratos (id) on delete cascade,
  o_que         text not null,
  obs           text not null default '',
  em            timestamptz not null default now(),
  por_nome      text
);
create index if not exists cont_historico_contrato_idx on public.cont_historico (contrato_id, em);

create or replace function public.cont_registra(p_id uuid, p_o_que text, p_obs text default '') returns void
language sql security definer set search_path = public as $$
  insert into cont_historico (contrato_id, o_que, obs, por_nome) values (p_id, p_o_que, left(coalesce(p_obs, ''), 2000), nome_usuario())
$$;
create or replace function public.cont_contratos_antes() returns trigger
language plpgsql security definer set search_path = public as $$
declare a jsonb;
begin
  new.contrato := btrim(regexp_replace(new.contrato, '\s+', ' ', 'g'));
  new.credor := btrim(regexp_replace(new.credor, '\s+', ' ', 'g'));
  new.cnpj := regexp_replace(new.cnpj, '\D', '', 'g');
  for a in select * from jsonb_array_elements(new.arquivos) loop
    if coalesce(a->>'p', '') !~ '^contratos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$' then raise exception 'Arquivo inválido.'; end if;
  end loop;
  if new.contrato <> '' and exists (select 1 from cont_contratos c where c.id <> new.id
      and cont_num(c.contrato) = cont_num(new.contrato)) then
    raise exception 'O contrato % já está cadastrado.', new.contrato;
  end if;
  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_por_nome := nome_usuario(); new.situacao := 'ficha'; new.situacao_em := now(); new.enviado_em := null; new.motivo := '';
  end if;
  new.alterado_em := now(); new.alterado_por_nome := nome_usuario();
  return new;
end $$;
drop trigger if exists cont_contratos_antes on public.cont_contratos;
create trigger cont_contratos_antes before insert or update on public.cont_contratos for each row execute function public.cont_contratos_antes();
create or replace function public.cont_contratos_depois() returns trigger
language plpgsql security definer set search_path = public as $$
begin perform cont_registra(new.id, 'Contrato inserido'); return null; end $$;
drop trigger if exists cont_contratos_depois on public.cont_contratos;
create trigger cont_contratos_depois after insert on public.cont_contratos for each row execute function public.cont_contratos_depois();

-- CPL encaminha a ficha. p_sinc: a CPL declara que o contrato já está no SINC-CONTRATA (é o que o texto da ficha afirma)
create or replace function public.cont_encaminhar(p_id uuid, p_sinc boolean) returns public.cont_contratos
language plpgsql security definer set search_path = public as $$
declare c cont_contratos;
begin
  if not cont_pode('cpl') then raise exception 'Só a CPL encaminha a ficha.'; end if;
  select * into c from cont_contratos where id = p_id for update;
  if c.id is null then raise exception 'Contrato não encontrado.'; end if;
  if c.situacao not in ('ficha', 'devolvido') then raise exception 'Esta ficha já foi encaminhada.'; end if;
  if p_sinc is distinct from true then raise exception 'Confirme o cadastro no SINC-CONTRATA.'; end if;
  if c.contrato = '' or c.credor = '' or c.cnpj = '' or coalesce(c.valor, 0) <= 0 or btrim(coalesce(c.d->>'objeto', '')) = ''
    or btrim(coalesce(c.d->>'processo', '')) = '' or btrim(coalesce(c.d->>'assinatura', '')) = '' or btrim(coalesce(c.d->>'dotacao', '')) = '' then
    raise exception 'Preencha objeto, processo, nº do contrato, assinatura, licitante, CNPJ, valor e dotação antes de encaminhar.';
  end if;
  if not par_doc_ok(c.cnpj) then raise exception 'O CNPJ ou CPF do licitante não é válido.'; end if;
  if c.d->>'assinatura' !~ '^\s*\d\d/\d\d/\d{4}\s*$' or not tomb_data_ok(regexp_replace(c.d->>'assinatura', '^\s*(\d\d)/(\d\d)/(\d{4})\s*$', '\3-\2-\1')) then
    raise exception 'A data de assinatura não existe. Escreva como 05/03/2026.';
  end if;
  if jsonb_array_length(c.arquivos) = 0 then raise exception 'Anexe o PDF do contrato antes de encaminhar.'; end if;
  if exists (select 1 from jsonb_array_elements(c.arquivos) a where not exists (select 1 from storage.objects o where o.bucket_id = 'contabilidade' and o.name = a->>'p')) then
    raise exception 'Um PDF desta ficha não está mais guardado. Retire-o e anexe de novo.';
  end if;
  update cont_contratos set situacao = 'contabilidade', situacao_em = now(), enviado_em = now(), motivo = '' where id = p_id returning * into c;
  perform cont_registra(p_id, 'Ficha encaminhada à Contabilidade', 'Cadastro no SINC-CONTRATA confirmado');
  return c;
end $$;
-- CPL pega a ficha de volta para corrigir, enquanto não há empenho
create or replace function public.cont_recolher(p_id uuid) returns public.cont_contratos
language plpgsql security definer set search_path = public as $$
declare c cont_contratos;
begin
  if not cont_pode('cpl') then raise exception 'Só a CPL recolhe a ficha.'; end if;
  update cont_contratos set situacao = 'ficha', situacao_em = now(), enviado_em = null where id = p_id and situacao = 'contabilidade' returning * into c;
  if c.id is null then raise exception 'Esta ficha não está mais aguardando empenho.'; end if;
  perform cont_registra(p_id, 'Ficha recolhida pela CPL para correção');
  return c;
end $$;
create or replace function public.cont_devolver(p_id uuid, p_motivo text) returns public.cont_contratos
language plpgsql security definer set search_path = public as $$
declare c cont_contratos;
begin
  if not cont_pode('contabilidade') then raise exception 'Só a Contabilidade devolve a ficha.'; end if;
  if btrim(coalesce(p_motivo, '')) = '' then raise exception 'Escreva o motivo da devolução.'; end if;
  update cont_contratos set situacao = 'devolvido', situacao_em = now(), enviado_em = null, motivo = left(btrim(p_motivo), 1000)
    where id = p_id and situacao = 'contabilidade' returning * into c;
  if c.id is null then raise exception 'Esta ficha não está aguardando empenho.'; end if;
  perform cont_registra(p_id, 'Devolvida à CPL', c.motivo);
  return c;
end $$;
create or replace function public.cont_empenhar(p_id uuid, p_numero text, p_data date, p_valor numeric, p_arquivo text) returns public.cont_contratos
language plpgsql security definer set search_path = public as $$
declare c cont_contratos; v_num text := btrim(regexp_replace(coalesce(p_numero, ''), '\s+', ' ', 'g'));
begin
  if not cont_pode('contabilidade') then raise exception 'Só a Contabilidade anexa a nota de empenho.'; end if;
  select * into c from cont_contratos where id = p_id for update;
  if c.id is null then raise exception 'Contrato não encontrado.'; end if;
  if c.situacao not in ('contabilidade', 'empenhado') then raise exception 'Esta ficha não está com a Contabilidade.'; end if;
  if v_num = '' or p_data is null or coalesce(p_valor, 0) <= 0 then raise exception 'Informe o número, a data e o valor do empenho.'; end if;
  if p_data > (now() at time zone 'America/Fortaleza')::date then raise exception 'Confira a data do empenho: ela não pode ser futura.'; end if;
  if not exists (select 1 from storage.objects o where o.bucket_id = 'contabilidade' and o.name = p_arquivo and o.name like 'empenhos/%') then raise exception 'Anexe o arquivo da nota de empenho.'; end if;
  if exists (select 1 from cont_empenhos where contrato_id = p_id and numero = v_num) then raise exception 'O empenho % já está neste contrato.', v_num; end if;
  if exists (select 1 from cont_empenhos where arquivo = p_arquivo) then raise exception 'Este arquivo já foi usado em outro empenho.'; end if;
  -- Cada fundo tem a própria numeração: só é a mesma nota se número, data e valor forem iguais
  if exists (select 1 from cont_empenhos where numero = v_num and data = p_data and valor = p_valor) then
    raise exception 'O empenho % já está no contrato %.', v_num, (select k.contrato from cont_empenhos e join cont_contratos k on k.id = e.contrato_id where e.numero = v_num and e.data = p_data and e.valor = p_valor limit 1);
  end if;
  insert into cont_empenhos (contrato_id, numero, data, valor, arquivo, criado_por_nome) values (p_id, v_num, p_data, p_valor, p_arquivo, nome_usuario());
  update cont_contratos set situacao = 'empenhado', situacao_em = case when situacao = 'empenhado' then situacao_em else now() end where id = p_id returning * into c;
  perform cont_registra(p_id, 'Nota de empenho anexada', 'Nº ' || v_num);
  return c;
end $$;
-- Tira um empenho anexado por engano; sem nenhum, a ficha volta a aguardar empenho
create or replace function public.cont_tirar_empenho(p_empenho uuid) returns public.cont_contratos
language plpgsql security definer set search_path = public as $$
declare e cont_empenhos; c cont_contratos;
begin
  if not cont_pode('contabilidade') then raise exception 'Só a Contabilidade retira a nota de empenho.'; end if;
  select * into e from cont_empenhos where id = p_empenho;
  if e.id is null then raise exception 'Este empenho já foi retirado.'; end if;
  perform 1 from cont_contratos where id = e.contrato_id for update;
  delete from cont_empenhos where id = p_empenho;
  update cont_contratos set situacao = case when exists (select 1 from cont_empenhos where contrato_id = e.contrato_id) then 'empenhado' else 'contabilidade' end,
    situacao_em = now() where id = e.contrato_id returning * into c;
  perform cont_registra(c.id, 'Nota de empenho retirada', 'Nº ' || e.numero);
  return c;
end $$;

alter table public.cont_contratos enable row level security;
alter table public.cont_empenhos enable row level security;
alter table public.cont_historico enable row level security;
revoke all on public.cont_contratos, public.cont_empenhos, public.cont_historico from anon, authenticated;
grant select, delete on public.cont_contratos to authenticated;
grant insert (id, contrato, credor, cnpj, valor, d, arquivos), update (contrato, credor, cnpj, valor, d, arquivos) on public.cont_contratos to authenticated;
grant select on public.cont_empenhos, public.cont_historico to authenticated;
do $$ begin
  grant all on public.cont_contratos, public.cont_empenhos, public.cont_historico to service_role;
exception when undefined_object then null; end $$;
drop policy if exists "contabilidade le" on public.cont_contratos;
drop policy if exists "cpl insere" on public.cont_contratos;
drop policy if exists "cpl confere" on public.cont_contratos;
drop policy if exists "cpl exclui" on public.cont_contratos;
-- Pagamento (Compras e Controle) só lê: as fichas já encaminhadas e os empenhos preenchem o processo e o parecer
create policy "contabilidade le" on public.cont_contratos for select to authenticated
  using ((select public.pode_ver('contabilidade')) or ((select public.pode_ver('pagamento')) and situacao in ('contabilidade', 'empenhado')));
create policy "cpl insere" on public.cont_contratos for insert to authenticated with check ((select public.cont_pode('cpl')));
create policy "cpl confere" on public.cont_contratos for update to authenticated
  using ((select public.cont_pode('cpl')) and situacao in ('ficha', 'devolvido')) with check ((select public.cont_pode('cpl')));
-- Só se exclui antes do empenho; depois dele, o registro fica
create policy "cpl exclui" on public.cont_contratos for delete to authenticated using ((select public.cont_pode('cpl')) and situacao in ('ficha', 'devolvido'));
drop policy if exists "contabilidade le" on public.cont_empenhos;
create policy "contabilidade le" on public.cont_empenhos for select to authenticated using ((select public.pode_ver('contabilidade')) or (select public.pode_ver('pagamento')));
drop policy if exists "contabilidade le" on public.cont_historico;
create policy "contabilidade le" on public.cont_historico for select to authenticated using ((select public.pode_ver('contabilidade')));
revoke execute on function public.perfis_cont_antes(), public.cont_registra(uuid, text, text), public.cont_contratos_antes(), public.cont_contratos_depois() from public, anon, authenticated;
revoke execute on function public.cont_pode(text), public.cont_encaminhar(uuid, boolean), public.cont_recolher(uuid), public.cont_devolver(uuid, text),
  public.cont_empenhar(uuid, text, date, numeric, text), public.cont_tirar_empenho(uuid) from public, anon;
grant execute on function public.cont_pode(text), public.cont_encaminhar(uuid, boolean), public.cont_recolher(uuid), public.cont_devolver(uuid, text),
  public.cont_empenhar(uuid, text, date, numeric, text), public.cont_tirar_empenho(uuid) to authenticated;
do $$ begin alter publication supabase_realtime add table public.cont_contratos; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.cont_empenhos; exception when duplicate_object then null; end $$;

-- Arquivos (privados): contratos/<uuid>.pdf enviados pela CPL e empenhos/<uuid>.(pdf|jpg|png) enviados pela Contabilidade
insert into storage.buckets (id, name, public) values ('contabilidade', 'contabilidade', false) on conflict (id) do nothing;
update storage.buckets set file_size_limit = 26214400, allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'] where id = 'contabilidade';
-- Arquivo em uso não é apagado (nem por quem o enviou)
create or replace function public.cont_arquivo_em_uso(p_nome text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from cont_contratos where arquivos @> jsonb_build_array(jsonb_build_object('p', p_nome)))
      or exists (select 1 from cont_empenhos where arquivo = p_nome)
$$;
-- Arquivo que Compras e Controle podem abrir: contrato já encaminhado ou nota de empenho anexada
create or replace function public.cont_arquivo_liberado(p_nome text) returns boolean
language sql stable security definer set search_path = public as $$
  select pode_ver('pagamento') and (exists (select 1 from cont_contratos where situacao in ('contabilidade', 'empenhado') and arquivos @> jsonb_build_array(jsonb_build_object('p', p_nome)))
      or exists (select 1 from cont_empenhos where arquivo = p_nome))
$$;
revoke execute on function public.cont_arquivo_em_uso(text), public.cont_arquivo_liberado(text) from public, anon;
grant execute on function public.cont_arquivo_em_uso(text), public.cont_arquivo_liberado(text) to authenticated;
drop policy if exists "contabilidade: divisao le" on storage.objects;
drop policy if exists "contabilidade: envia" on storage.objects;
drop policy if exists "contabilidade: exclui" on storage.objects;
create policy "contabilidade: divisao le" on storage.objects for select to authenticated using (bucket_id = 'contabilidade' and ((select public.pode_ver('contabilidade')) or public.cont_arquivo_liberado(name)));
create policy "contabilidade: envia" on storage.objects for insert to authenticated with check (bucket_id = 'contabilidade' and (
  (public.cont_pode('cpl') and name ~ '^contratos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$')
  or (public.cont_pode('contabilidade') and name ~ '^empenhos/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|jpg|png)$')));
create policy "contabilidade: exclui" on storage.objects for delete to authenticated using (bucket_id = 'contabilidade' and not public.cont_arquivo_em_uso(name)
  and ((name like 'contratos/%' and public.cont_pode('cpl')) or (name like 'empenhos/%' and public.cont_pode('contabilidade'))));
revoke execute on function public.cont_num(text) from public, anon;
grant execute on function public.cont_num(text) to authenticated;
