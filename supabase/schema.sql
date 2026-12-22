-- Protocolo de Pagamento — banco compartilhado no Supabase.
-- Como usar: painel do Supabase → SQL Editor → New query → cole este arquivo inteiro → Run.
-- Pode rodar de novo sem perder dados: cria o que falta e atualiza bancos de versões anteriores.

-- ===================================================================================
-- Fluxo do processo (9 etapas). Setor responsável = quem pode mexer no processo.
-- Compras monta → Contabilidade → (devolve ao Compras) → Controle Interno → pagamento.
--   montagem            1. Montagem (capa)                       compras
--   enc_contabilidade   2. Encaminhado à Contabilidade           compras (registra a devolução)
--   contabilidade       3. Devolvido pela Contabilidade          compras (encaminha ao Controle)
--   controle            4. No Controle Interno                   controle
--   correcao            5. Devolvido ao Compras p/ correção      compras
--   controle_corrigido  6. No Controle (corrigido)               controle
--   pagamento           7. Encaminhado p/ pagamento              controle (registra pelo Financeiro)
--   pos_pagamento       8. No Controle após pagamento            controle
--   concluido           9. Encaminhado à Contabilidade (final)   — (fim)
-- ===================================================================================

-- ============ Perfis (nome, setor, administrador) ============
create table if not exists public.perfis (
  id        uuid primary key references auth.users(id) on delete cascade,
  email     text,
  nome      text not null default '',
  setor     text check (setor in ('compras', 'controle')),
  admin     boolean not null default false,
  criado_em timestamptz not null default now()
);

-- Todo usuário novo ganha um perfil (sem setor: só visualiza até o administrador definir).
create or replace function public.novo_perfil() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into perfis (id, email) values (new.id, new.email) on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists novo_perfil on auth.users;
create trigger novo_perfil after insert on auth.users for each row execute function public.novo_perfil();
insert into public.perfis (id, email) select id, email from auth.users on conflict (id) do nothing;
-- Nome que já estava salvo na versão anterior
update public.perfis p set nome = u.raw_user_meta_data ->> 'nome'
  from auth.users u where u.id = p.id and p.nome = '' and coalesce(u.raw_user_meta_data ->> 'nome', '') <> '';
-- Primeiro administrador: a conta mais antiga do projeto (quem criou o projeto), se ainda não houver nenhum.
update public.perfis set admin = true
  where id = (select id from auth.users order by created_at limit 1)
    and not exists (select 1 from public.perfis where admin);

create or replace function public.meu_setor() returns text
language sql stable security definer set search_path = public as $$
  select setor from perfis where id = auth.uid()
$$;
create or replace function public.sou_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select admin from perfis where id = auth.uid()), false)
$$;
create or replace function public.setor_responsavel(etapa text) returns text
language sql immutable as $$
  select case when etapa in ('montagem', 'enc_contabilidade', 'contabilidade', 'correcao') then 'compras'
              when etapa = 'concluido' then null
              else 'controle' end
$$;
create or replace function public.pode_mexer(etapa text) returns boolean
language sql stable as $$
  select public.sou_admin() or (public.meu_setor() is not null and public.meu_setor() = public.setor_responsavel(etapa))
$$;

-- Nome de quem está logado: nome do perfil, nome antigo do cadastro, ou e-mail.
create or replace function public.nome_usuario() returns text
language sql stable security definer set search_path = public as $$
  select coalesce(
    nullif((select nome from perfis where id = auth.uid()), ''),
    nullif(auth.jwt() -> 'user_metadata' ->> 'nome', ''),
    auth.jwt() ->> 'email', 'sistema')
$$;

-- Só o administrador muda setor/administrador; cada um pode mudar o próprio nome.
create or replace function public.perfis_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if; -- SQL Editor / servidor
  if (new.setor is distinct from old.setor or new.admin is distinct from old.admin or new.email is distinct from old.email)
     and not public.sou_admin() then
    raise exception 'Só o administrador pode mudar setores.';
  end if;
  if old.admin and not new.admin and not exists (select 1 from perfis where admin and id <> old.id) then
    raise exception 'Precisa haver pelo menos um administrador.';
  end if;
  return new;
end $$;
drop trigger if exists perfis_antes on public.perfis;
create trigger perfis_antes before update on public.perfis for each row execute function public.perfis_antes();

-- ============ Processos ============
create table if not exists public.processos (
  id              uuid primary key default gen_random_uuid(),
  criado_em       timestamptz not null default now(),
  criado_por      uuid default auth.uid() references auth.users(id) on delete set null,
  criado_por_nome text,
  credor          text not null default '',
  empenho         text not null default '',
  valor           numeric(14,2),
  iss_valor       numeric(14,2),
  irrf_valor      numeric(14,2),
  valor_liquido   numeric(14,2),
  mes             text not null default '',
  referente       text not null default 'N/D',
  nota            text not null default '',
  duvida          text not null default '',
  duvida_campos   text[] not null default '{}',
  diarias         boolean not null default false,
  status          text not null default 'montagem',
  status_em       timestamptz not null default now(),
  status_por_nome text,
  leitura         text not null default 'ok' check (leitura in ('lendo','ok','erro')),
  leitura_erro    text not null default '',
  foto_path       text,
  foto_hash       text,
  alterado_em     timestamptz not null default now(),
  alterado_por_nome text
);
alter table public.processos add column if not exists pago_em date;
alter table public.processos add column if not exists iss_recolhido_em date;
alter table public.processos add column if not exists irrf_recolhido_em date;
-- Data em que o processo foi recebido: lida do carimbo/anotação "Recebido em" da capa, ou preenchida à mão.
alter table public.processos add column if not exists data_recebimento date;
-- Quando o servidor começou a ler a capa (evita duas leituras da mesma foto ao mesmo tempo).
alter table public.processos add column if not exists leitura_pedida_em timestamptz;
-- Como foi encaminhado para pagamento: processo físico ou foto enviada (gravado pelo botão de etapa).
alter table public.processos add column if not exists forma_envio text;
alter table public.processos drop constraint if exists processos_forma_envio_check;
alter table public.processos add constraint processos_forma_envio_check check (forma_envio in ('fisico', 'foto'));
create index if not exists processos_criado_em_idx on public.processos (criado_em desc);
create index if not exists processos_foto_hash_idx on public.processos (foto_hash);

-- Converte os status da versão anterior para as etapas
alter table public.processos drop constraint if exists processos_status_check;
alter table public.processos disable trigger user;
update public.processos set status = case status
    when 'recebido'           then 'montagem'
    when 'pendente_certidao'  then 'controle'
    when 'pendente_pagamento' then 'pagamento'
    when 'pago'               then 'pos_pagamento'
    when 'devolvido'          then 'correcao'
    else status end
  where status in ('recebido','pendente_certidao','pendente_pagamento','pago','devolvido');
update public.processos set pago_em = status_em::date where status = 'pos_pagamento' and pago_em is null;
alter table public.processos enable trigger user;
alter table public.processos alter column status set default 'montagem';
alter table public.processos add constraint processos_status_check check (status in
  ('montagem','controle','enc_contabilidade','contabilidade','correcao','controle_corrigido','pagamento','pos_pagamento','concluido'));

-- Histórico de etapas (quem moveu, de onde para onde, quando, observação)
create table if not exists public.status_historico (
  id          bigint generated always as identity primary key,
  processo_id uuid not null references public.processos(id) on delete cascade,
  de          text,
  para        text not null,
  em          timestamptz not null default now(),
  por         uuid default auth.uid(),
  por_nome    text
);
alter table public.status_historico add column if not exists obs text not null default '';
update public.status_historico set
  de = case de when 'recebido' then 'montagem' when 'pendente_certidao' then 'controle' when 'pendente_pagamento' then 'pagamento' when 'pago' then 'pos_pagamento' when 'devolvido' then 'correcao' else de end,
  para = case para when 'recebido' then 'montagem' when 'pendente_certidao' then 'controle' when 'pendente_pagamento' then 'pagamento' when 'pago' then 'pos_pagamento' when 'devolvido' then 'correcao' else para end
  where de in ('recebido','pendente_certidao','pendente_pagamento','pago','devolvido') or para in ('recebido','pendente_certidao','pendente_pagamento','pago','devolvido');
create index if not exists status_historico_proc_idx on public.status_historico (processo_id, em);
-- Preenche a forma de envio dos processos antigos pelo último encaminhamento ao pagamento (texto da observação).
update public.processos p set forma_envio = case when h.obs like 'Processo físico%' then 'fisico' else 'foto' end
  from (select distinct on (processo_id) processo_id, obs from public.status_historico where para = 'pagamento' and de in ('controle', 'controle_corrigido') order by processo_id, id desc) h
  where h.processo_id = p.id and p.forma_envio is null and p.status in ('pagamento', 'pos_pagamento', 'concluido')
    and (h.obs like 'Processo físico%' or h.obs like 'Foto enviada%');

-- ============ Regras automáticas ============
create or replace function public.processos_antes() returns trigger
language plpgsql as $$
declare movendo boolean := coalesce(current_setting('app.movendo', true), '') = 'sim';
begin
  -- Servidor (leitura da foto) e SQL Editor: sem usuário, sem travas; mantêm os nomes de quem fez.
  if auth.uid() is null then
    if tg_op = 'UPDATE' and new.status is distinct from old.status then new.status_em := now(); end if;
    return new;
  end if;
  if tg_op = 'UPDATE' and not movendo and (
       new.status is distinct from old.status or new.pago_em is distinct from old.pago_em
       or new.iss_recolhido_em is distinct from old.iss_recolhido_em or new.irrf_recolhido_em is distinct from old.irrf_recolhido_em) then
    raise exception 'Use os botões de etapa para mover o processo.';
  end if;
  if tg_op = 'INSERT' then
    new.criado_por := auth.uid();
    new.criado_por_nome := public.nome_usuario();
    new.status_por_nome := public.nome_usuario();
    -- Pagamento e recolhimentos só pelos botões; a foto é ligada depois do envio (veja abaixo).
    new.status_em := now();
    new.pago_em := null; new.iss_recolhido_em := null; new.irrf_recolhido_em := null; new.forma_envio := null;
    new.foto_path := null; new.leitura_pedida_em := null;
    if not public.sou_admin() then new.criado_em := now(); end if; -- o administrador importa backups com a data original
  else
    -- Campos do sistema: ninguém altera pelo app (são restaurados em silêncio).
    new.id := old.id;
    new.criado_em := old.criado_em; new.criado_por := old.criado_por; new.criado_por_nome := old.criado_por_nome;
    new.foto_hash := old.foto_hash; new.leitura_pedida_em := old.leitura_pedida_em;
    if not movendo then new.forma_envio := old.forma_envio; end if; -- só pelos botões de etapa
    if new.status is distinct from old.status then
      new.status_em := now();
      new.status_por_nome := public.nome_usuario();
    else
      new.status_em := old.status_em; new.status_por_nome := old.status_por_nome;
    end if;
    -- A foto só é ligada uma vez, ao próprio processo (<id>.jpg), logo após o envio.
    if new.foto_path is distinct from old.foto_path
       and not (old.foto_path is null and new.foto_path = old.id::text || '.jpg') then
      new.foto_path := old.foto_path;
    end if;
    -- "Ler de novo" só faz sentido com foto.
    if new.leitura = 'lendo' and old.leitura <> 'lendo' and new.foto_path is null then
      raise exception 'Este processo não tem foto para ler.';
    end if;
  end if;
  new.alterado_em := now();
  new.alterado_por_nome := public.nome_usuario();
  return new;
end $$;

create or replace function public.processos_depois() returns trigger
language plpgsql security definer set search_path = public as $$
declare obs text := coalesce(current_setting('app.obs', true), '');
begin
  if tg_op = 'INSERT' then
    insert into status_historico (processo_id, de, para, por, por_nome, obs) values (new.id, null, new.status, auth.uid(), new.status_por_nome, '');
  elsif new.status is distinct from old.status then
    insert into status_historico (processo_id, de, para, por, por_nome, obs) values (new.id, old.status, new.status, auth.uid(), new.status_por_nome, obs);
  end if;
  return null;
end $$;

drop trigger if exists processos_antes on public.processos;
create trigger processos_antes before insert or update on public.processos
  for each row execute function public.processos_antes();
drop trigger if exists processos_depois on public.processos;
create trigger processos_depois after insert or update on public.processos
  for each row execute function public.processos_depois();

-- ============ Movimentos (os botões de etapa do app) ============
create or replace function public.transicao_ok(de text, para text) returns boolean
language sql immutable as $$
  select (de, para) in (
    ('montagem', 'enc_contabilidade'),
    ('enc_contabilidade', 'contabilidade'),
    ('contabilidade', 'controle'),
    ('controle', 'pagamento'), ('controle', 'correcao'),
    ('controle_corrigido', 'pagamento'), ('controle_corrigido', 'correcao'),
    ('correcao', 'controle_corrigido'),
    ('pagamento', 'pos_pagamento'),
    ('pos_pagamento', 'concluido'))
$$;

create or replace function public.mover_processo(p_id uuid, p_para text, p_obs text default '', p_pago_em date default null)
returns public.processos
language plpgsql security definer set search_path = public as $$
declare atual text; r processos;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  select status into atual from processos where id = p_id for update;
  if atual is null then raise exception 'Processo não encontrado.'; end if;
  if not transicao_ok(atual, p_para) then raise exception 'Este passo não é possível a partir da etapa atual.'; end if;
  if not pode_mexer(atual) then raise exception 'Este processo não está com o seu setor.'; end if;
  if p_para = 'correcao' and coalesce(trim(p_obs), '') = '' then raise exception 'Informe o motivo da devolução.'; end if;
  if p_para = 'pos_pagamento' and p_pago_em is null then raise exception 'Informe a data do pagamento.'; end if;
  if (select leitura from processos where id = p_id) <> 'ok' then raise exception 'Termine a leitura/correção da capa antes de encaminhar.'; end if;
  if atual in ('montagem', 'correcao') and (select data_recebimento from processos where id = p_id) is null then
    raise exception 'Preencha a data de recebimento antes de encaminhar.';
  end if;
  perform set_config('app.movendo', 'sim', true);
  perform set_config('app.obs', coalesce(trim(p_obs), ''), true);
  update processos set status = p_para,
    pago_em = case when p_para = 'pos_pagamento' then p_pago_em else pago_em end,
    forma_envio = case when p_para <> 'pagamento' then forma_envio
      when p_obs like 'Processo físico%' then 'fisico' when p_obs like 'Foto enviada%' then 'foto' else forma_envio end
    where id = p_id returning * into r;
  perform set_config('app.movendo', '', true);
  perform set_config('app.obs', '', true);
  return r;
end $$;

-- Desfaz o último passo (para corrigir um clique errado). Só quem fez o passo (setor) ou o administrador.
create or replace function public.desfazer_movimento(p_id uuid) returns public.processos
language plpgsql security definer set search_path = public as $$
declare atual text; ult status_historico; r processos;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  select status into atual from processos where id = p_id for update;
  select * into ult from status_historico where processo_id = p_id order by id desc limit 1;
  -- Só desfaz um passo normal (não desfaz um "desfazer", que refaria o passo sem as checagens).
  if ult.id is null or ult.de is null or ult.para <> atual or not transicao_ok(ult.de, ult.para) then
    raise exception 'Não há passo para desfazer.';
  end if;
  if not pode_mexer(ult.de) then raise exception 'Só o setor que fez o passo pode desfazê-lo.'; end if;
  perform set_config('app.movendo', 'sim', true);
  perform set_config('app.obs', 'Desfeito: volta para a etapa anterior', true);
  update processos set status = ult.de,
    pago_em = case when atual = 'pos_pagamento' then null else pago_em end,
    forma_envio = case when atual = 'pagamento' then null else forma_envio end
    where id = p_id returning * into r;
  perform set_config('app.movendo', '', true);
  perform set_config('app.obs', '', true);
  return r;
end $$;

-- Marca (ou desmarca) o recolhimento do ISS ou do IRRF retido. Só o Controle ou o administrador.
create or replace function public.marcar_recolhido(p_id uuid, p_imposto text, p_data date) returns public.processos
language plpgsql security definer set search_path = public as $$
declare r processos;
begin
  if auth.uid() is null then raise exception 'Faça login.'; end if;
  if not (sou_admin() or meu_setor() = 'controle') then raise exception 'Só o Controle Interno marca recolhimentos.'; end if;
  if p_imposto not in ('iss', 'irrf') then raise exception 'Imposto inválido.'; end if;
  if (select pago_em from processos where id = p_id) is null then raise exception 'O processo ainda não foi pago.'; end if;
  perform set_config('app.movendo', 'sim', true);
  if p_imposto = 'iss' then update processos set iss_recolhido_em = p_data where id = p_id returning * into r;
  else update processos set irrf_recolhido_em = p_data where id = p_id returning * into r; end if;
  perform set_config('app.movendo', '', true);
  return r;
end $$;

-- ============ Acesso ============
-- Todos os logados veem tudo; só mexe quem é do setor responsável pela etapa (ou o administrador).
grant usage on schema public to authenticated;
revoke all on public.processos, public.status_historico, public.perfis from anon;
grant select, insert, update, delete on public.processos to authenticated;
grant select on public.status_historico to authenticated;
grant select, update on public.perfis to authenticated;
do $$ begin
  grant all on public.processos, public.status_historico, public.perfis to service_role; -- servidor (leitura das fotos)
exception when undefined_object then null; end $$;
revoke execute on function public.mover_processo(uuid, text, text, date), public.desfazer_movimento(uuid), public.marcar_recolhido(uuid, text, date) from public, anon;
grant execute on function public.nome_usuario(), public.meu_setor(), public.sou_admin(), public.setor_responsavel(text), public.pode_mexer(text), public.transicao_ok(text, text),
  public.mover_processo(uuid, text, text, date), public.desfazer_movimento(uuid), public.marcar_recolhido(uuid, text, date) to authenticated;

alter table public.processos enable row level security;
alter table public.status_historico enable row level security;
alter table public.perfis enable row level security;

drop policy if exists "logados leem" on public.processos;
drop policy if exists "logados criam" on public.processos;
drop policy if exists "logados alteram" on public.processos;
drop policy if exists "logados excluem" on public.processos;
drop policy if exists "compras cria" on public.processos;
drop policy if exists "setor altera" on public.processos;
drop policy if exists "setor exclui" on public.processos;
create policy "logados leem" on public.processos for select to authenticated using (true);
-- Processo novo nasce na Montagem e é criado pelo Compras (o administrador pode importar em qualquer etapa).
create policy "compras cria"  on public.processos for insert to authenticated
  with check (public.sou_admin() or (public.meu_setor() = 'compras' and status = 'montagem'));
create policy "setor altera" on public.processos for update to authenticated
  using (public.pode_mexer(status)) with check (true);
-- Excluir apaga o histórico junto: o Compras só exclui na Montagem (antes de sair do setor); depois disso, só o administrador.
create or replace function public.pode_excluir(etapa text) returns boolean
language sql stable as $$
  select public.sou_admin() or (etapa = 'montagem' and public.meu_setor() = 'compras')
$$;
grant execute on function public.pode_excluir(text) to authenticated;
create policy "setor exclui" on public.processos for delete to authenticated using (public.pode_excluir(status));

drop policy if exists "logados leem" on public.status_historico;
create policy "logados leem" on public.status_historico for select to authenticated using (true);

drop policy if exists "logados leem" on public.perfis;
drop policy if exists "proprio ou admin altera" on public.perfis;
create policy "logados leem" on public.perfis for select to authenticated using (true);
create policy "proprio ou admin altera" on public.perfis for update to authenticated
  using (id = auth.uid() or public.sou_admin()) with check (id = auth.uid() or public.sou_admin());

-- Atualização em tempo real nos aparelhos
do $$ begin alter publication supabase_realtime add table public.processos; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.perfis; exception when duplicate_object then null; end $$;

-- ============ Credores (nomes padronizados) ============
-- Lista dos nomes das empresas, para o mesmo credor sair sempre escrito igual.
-- A leitura da capa recebe esta lista e usa o nome cadastrado; nomes novos entram sozinhos
-- quando um processo é lido ou salvo. Só o administrador renomeia, junta ou remove.
create or replace function public.norm_credor(t text) returns text
language sql immutable as $$
  -- sem acentos, minúsculas, sem LTDA/ME/EPP/EIRELI/S.A., só letras e números (igual ao app)
  select regexp_replace(
           regexp_replace(lower(translate(coalesce(t, ''),
             'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝáàâãäéèêëíìîïóòôõöúùûüçñýÿ',
             'AAAAAEEEEIIIIOOOOOUUUUCNYaaaaaeeeeiiiiooooouuuucnyy')),
             '\m(ltda|me|epp|eireli|s/?a)\M', '', 'g'),
           '[^a-z0-9]', '', 'g')
$$;

create table if not exists public.credores (
  id        bigint generated always as identity primary key,
  nome      text not null,
  nome_norm text not null,
  criado_em timestamptz not null default now()
);
create unique index if not exists credores_nome_norm_idx on public.credores (nome_norm);

-- Primeira vez: cadastra os credores que já existem nos processos (a grafia mais usada de cada um)
insert into public.credores (nome, nome_norm)
select nome, nn from (
  select c as nome, public.norm_credor(c) as nn,
         row_number() over (partition by public.norm_credor(c) order by count(*) desc, max(criado_em) desc) as rn
  from (select btrim(regexp_replace(credor, '\s+', ' ', 'g')) as c, criado_em from public.processos
        where leitura = 'ok' and btrim(credor) not in ('', 'Diárias')) t
  group by c
) x
where rn = 1 and nn <> ''
on conflict (nome_norm) do nothing;

-- Credor novo num processo lido/salvo → entra na lista (se ainda não houver um com o mesmo nome)
create or replace function public.credor_novo() returns trigger
language plpgsql security definer set search_path = public as $$
declare n text := btrim(regexp_replace(coalesce(new.credor, ''), '\s+', ' ', 'g'));
begin
  if new.leitura = 'ok' and n not in ('', 'Diárias') and public.norm_credor(n) <> ''
     and (tg_op = 'INSERT' or new.credor is distinct from old.credor or old.leitura <> 'ok') then
    insert into credores (nome, nome_norm) values (n, public.norm_credor(n)) on conflict (nome_norm) do nothing;
  end if;
  return null;
end $$;
drop trigger if exists credor_novo on public.processos;
create trigger credor_novo after insert or update on public.processos
  for each row execute function public.credor_novo();

-- Renomear (corrige também os processos, mensalidades e certidões com esse credor). Se o novo nome já existir, junta os dois.
create or replace function public.renomear_credor(p_id bigint, p_nome text) returns void
language plpgsql security definer set search_path = public as $$
declare velho credores; alvo bigint; n text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g'));
begin
  if auth.uid() is null or not sou_admin() then raise exception 'Só o administrador altera a lista de credores.'; end if;
  if norm_credor(n) = '' or n = 'Diárias' then raise exception 'Informe um nome válido.'; end if;
  select * into velho from credores where id = p_id for update;
  if velho.id is null then raise exception 'Credor não encontrado.'; end if;
  select id into alvo from credores where nome_norm = norm_credor(n) and id <> p_id;
  if alvo is not null then
    delete from credores where id = velho.id;               -- junta com o que já existia
    update credores set nome = n where id = alvo;
  else
    update credores set nome = n, nome_norm = norm_credor(n) where id = p_id;
  end if;
  update processos set credor = n where credor <> 'Diárias' and norm_credor(credor) = velho.nome_norm and credor <> n;
  update mensais set credor = n where norm_credor(credor) = velho.nome_norm and credor <> n;
  update certidoes set credor = n where norm_credor(credor) = velho.nome_norm and credor <> n;
end $$;

-- Cadastrar um credor à mão (Compras e administrador). Se já existir com outra grafia, devolve o que já existe.
create or replace function public.criar_credor(p_nome text) returns public.credores
language plpgsql security definer set search_path = public as $$
declare n text := btrim(regexp_replace(coalesce(p_nome, ''), '\s+', ' ', 'g')); c credores;
begin
  if auth.uid() is null or not (sou_admin() or meu_setor() = 'compras') then raise exception 'Só o Compras e o administrador cadastram credores.'; end if;
  if norm_credor(n) = '' or n = 'Diárias' then raise exception 'Informe um nome válido.'; end if;
  select * into c from credores where nome_norm = norm_credor(n);
  if c.id is not null then return c; end if;
  insert into credores (nome, nome_norm) values (n, norm_credor(n)) returning * into c;
  return c;
end $$;

-- Remover um nome errado da lista (os processos não mudam)
create or replace function public.excluir_credor(p_id bigint) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not sou_admin() then raise exception 'Só o administrador altera a lista de credores.'; end if;
  delete from credores where id = p_id;
end $$;

revoke all on public.credores from anon;
grant select on public.credores to authenticated;
do $$ begin
  grant all on public.credores to service_role;
exception when undefined_object then null; end $$;
revoke execute on function public.renomear_credor(bigint, text), public.excluir_credor(bigint), public.criar_credor(text) from public, anon;
grant execute on function public.norm_credor(text), public.renomear_credor(bigint, text), public.excluir_credor(bigint), public.criar_credor(text) to authenticated;
alter table public.credores enable row level security;
drop policy if exists "logados leem" on public.credores;
create policy "logados leem" on public.credores for select to authenticated using (true);
do $$ begin alter publication supabase_realtime add table public.credores; exception when duplicate_object then null; end $$;

-- ============ Mensalidades (processos que devem chegar todo mês) ============
-- Cada mensalidade é um credor + nº do contrato (em branco = qualquer processo do credor).
-- O app considera que a do mês chegou quando entra no mês um processo desse credor com esse contrato no Referente.
-- mensais_meses guarda as exceções de um mês: dispensada (não é devida), processo vinculado à mão
-- ou solicitada (a fatura foi pedida à empresa e ainda não chegou; some da conta de atrasadas).
create table if not exists public.mensais (
  id                bigint generated always as identity primary key,
  credor            text not null,
  contrato          text not null default '',
  descricao         text not null default '',
  valor             numeric(14,2),
  dia               smallint default 10 check (dia between 1 and 31), -- null = sem dia limite (nunca fica atrasada)
  inicio            date not null default date_trunc('month', now())::date,
  fim               date,
  criado_em         timestamptz not null default now(),
  criado_por_nome   text,
  alterado_em       timestamptz not null default now(),
  alterado_por_nome text
);
create table if not exists public.mensais_meses (
  mensal_id   bigint not null references public.mensais(id) on delete cascade,
  mes         date not null,
  processo_id uuid references public.processos(id) on delete cascade,
  dispensada  boolean not null default false,
  solicitada  boolean not null default false,
  motivo      text not null default '',
  por_nome    text,
  em          timestamptz not null default now(),
  primary key (mensal_id, mes)
);
-- Dia limite opcional (null = ainda não definido; a mensalidade não fica atrasada)
alter table public.mensais alter column dia drop not null;

-- Cada linha é uma coisa só: dispensada, processo vinculado ou solicitada
alter table public.mensais_meses add column if not exists solicitada boolean not null default false;
alter table public.mensais_meses drop constraint if exists mensais_meses_check;
alter table public.mensais_meses drop constraint if exists mensais_meses_uma_situacao;
alter table public.mensais_meses add constraint mensais_meses_uma_situacao
  check (dispensada::int + (processo_id is not null)::int + solicitada::int = 1);
create unique index if not exists mensais_meses_processo_idx on public.mensais_meses (processo_id) where processo_id is not null;

create or replace function public.pode_mensais() returns boolean
language sql stable as $$ select public.sou_admin() or public.meu_setor() = 'compras' $$;

create or replace function public.mensais_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.credor := btrim(regexp_replace(coalesce(new.credor, ''), '\s+', ' ', 'g'));
  new.contrato := btrim(coalesce(new.contrato, ''));
  new.descricao := btrim(coalesce(new.descricao, ''));
  if new.credor = '' then raise exception 'Informe o credor.'; end if;
  new.inicio := date_trunc('month', new.inicio)::date;
  new.fim := date_trunc('month', new.fim)::date;
  if new.fim < new.inicio then raise exception 'O último mês não pode ser antes do primeiro.'; end if;
  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_por_nome := nome_usuario();
  else
    new.id := old.id; new.criado_em := old.criado_em; new.criado_por_nome := old.criado_por_nome;
  end if;
  new.alterado_em := now(); new.alterado_por_nome := nome_usuario();
  return new;
end $$;
drop trigger if exists mensais_antes on public.mensais;
create trigger mensais_antes before insert or update on public.mensais for each row execute function public.mensais_antes();

create or replace function public.mensais_meses_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.mes := date_trunc('month', new.mes)::date;
  new.motivo := btrim(coalesce(new.motivo, ''));
  new.por_nome := nome_usuario(); new.em := now();
  return new;
end $$;
drop trigger if exists mensais_meses_antes on public.mensais_meses;
create trigger mensais_meses_antes before insert or update on public.mensais_meses for each row execute function public.mensais_meses_antes();

revoke all on public.mensais, public.mensais_meses from anon;
grant select, insert, update, delete on public.mensais, public.mensais_meses to authenticated;
do $$ begin
  grant all on public.mensais, public.mensais_meses to service_role;
exception when undefined_object then null; end $$;
revoke execute on function public.pode_mensais() from public, anon;
grant execute on function public.pode_mensais() to authenticated;
alter table public.mensais enable row level security;
alter table public.mensais_meses enable row level security;
drop policy if exists "logados leem" on public.mensais;
drop policy if exists "compras altera" on public.mensais;
create policy "logados leem" on public.mensais for select to authenticated using (true);
create policy "compras altera" on public.mensais for all to authenticated using (public.pode_mensais()) with check (public.pode_mensais());
drop policy if exists "logados leem" on public.mensais_meses;
drop policy if exists "compras altera" on public.mensais_meses;
create policy "logados leem" on public.mensais_meses for select to authenticated using (true);
create policy "compras altera" on public.mensais_meses for all to authenticated using (public.pode_mensais()) with check (public.pode_mensais());
do $$ begin alter publication supabase_realtime add table public.mensais; exception when duplicate_object then null; end $$;
do $$ begin alter publication supabase_realtime add table public.mensais_meses; exception when duplicate_object then null; end $$;

-- Trocar o credor de uma mensalidade desfaz os vínculos à mão com processos do credor antigo
create or replace function public.mensais_credor_trocado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from mensais_meses e using processos p
  where e.mensal_id = new.id and e.processo_id = p.id and norm_credor(p.credor) <> norm_credor(new.credor);
  return null;
end $$;
drop trigger if exists mensais_credor_trocado on public.mensais;
create trigger mensais_credor_trocado after update of credor on public.mensais for each row
  when (public.norm_credor(old.credor) is distinct from public.norm_credor(new.credor))
  execute function public.mensais_credor_trocado();
revoke execute on function public.mensais_credor_trocado() from public, anon, authenticated;

-- Processos marcados "não é mensal" ao lançar: a pergunta não volta para ninguém
create table if not exists public.nao_mensais (
  processo_id uuid primary key references public.processos(id) on delete cascade,
  por_nome    text,
  em          timestamptz not null default now()
);
create or replace function public.nao_mensais_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin new.por_nome := nome_usuario(); new.em := now(); return new; end $$;
drop trigger if exists nao_mensais_antes on public.nao_mensais;
create trigger nao_mensais_antes before insert or update on public.nao_mensais for each row execute function public.nao_mensais_antes();
revoke execute on function public.nao_mensais_antes() from public, anon, authenticated;
revoke all on public.nao_mensais from anon;
grant select, insert, update, delete on public.nao_mensais to authenticated;
do $$ begin
  grant all on public.nao_mensais to service_role;
exception when undefined_object then null; end $$;
alter table public.nao_mensais enable row level security;
drop policy if exists "logados leem" on public.nao_mensais;
drop policy if exists "compras altera" on public.nao_mensais;
create policy "logados leem" on public.nao_mensais for select to authenticated using (true);
create policy "compras altera" on public.nao_mensais for all to authenticated using (public.pode_mensais()) with check (public.pode_mensais());
do $$ begin alter publication supabase_realtime add table public.nao_mensais; exception when duplicate_object then null; end $$;

-- ============ Fotos das capas (privadas, só para logados) ============
insert into storage.buckets (id, name, public) values ('capas', 'capas', false)
  on conflict (id) do nothing;
-- Só fotos JPEG de até 10 MB (o app já reduz a foto antes de enviar).
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['image/jpeg'] where id = 'capas';

drop policy if exists "capas: logados leem" on storage.objects;
drop policy if exists "capas: logados enviam" on storage.objects;
drop policy if exists "capas: logados excluem" on storage.objects;
drop policy if exists "capas: compras envia" on storage.objects;
drop policy if exists "capas: setor exclui" on storage.objects;
-- Foto pode ser apagada por quem pode mexer no processo dela (ou, se o processo já foi excluído, por quem tem setor).
create or replace function public.pode_apagar_foto(arquivo text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.sou_admin()
      or exists (select 1 from processos p where p.foto_path = arquivo and public.pode_excluir(p.status))
      or (public.meu_setor() is not null and not exists (select 1 from processos p where p.foto_path = arquivo))
$$;
grant execute on function public.pode_apagar_foto(text) to authenticated;
create policy "capas: logados leem"  on storage.objects for select to authenticated using (bucket_id = 'capas');
create policy "capas: compras envia" on storage.objects for insert to authenticated
  with check (bucket_id = 'capas' and (public.sou_admin() or public.meu_setor() = 'compras')
              and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jpg$'); -- só <id do processo>.jpg
create policy "capas: setor exclui"  on storage.objects for delete to authenticated
  using (bucket_id = 'capas' and public.pode_apagar_foto(name));

-- ============ Certidões dos credores (calendário de validades) ============
-- Uma linha por certidão (Federal, FGTS, Trabalhista, Estadual, Municipal…). A vigente de cada credor + tipo
-- é a de validade mais longe; as outras ficam como histórico. O PDF fica no bucket privado "certidoes"
-- (um arquivo pode ter várias certidões: "pagina" diz onde está cada uma).
-- Compras, Controle Interno e administrador cadastram, alteram e excluem; todos os logados veem.
create table if not exists public.certidoes (
  id           bigint generated always as identity primary key,
  credor       text not null,
  cnpj         text not null default '' check (cnpj ~ '^([0-9]{11}|[0-9]{14})?$'),
  tipo         text not null check (tipo in ('federal','fgts','trabalhista','estadual','estadual_da','municipal','municipal_da','outra')),
  descricao    text not null default '' check (length(descricao) <= 80),
  validade     date not null,
  emissao      date,
  arquivo      text check (arquivo ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$'),
  pagina       smallint check (pagina between 1 and 999),
  criado_em    timestamptz not null default now(),
  criado_por_nome   text,
  alterado_em       timestamptz not null default now(),
  alterado_por_nome text,
  check (emissao is null or emissao <= validade)
);
-- PDF da validação feita no site do emissor (no FGTS, o histórico do empregador); fica no mesmo bucket
alter table public.certidoes add column if not exists validacao text;
alter table public.certidoes drop constraint if exists certidoes_validacao_check;
alter table public.certidoes add constraint certidoes_validacao_check check (validacao ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$');
create index if not exists certidoes_validade_idx on public.certidoes (validade);
create index if not exists certidoes_credor_idx on public.certidoes (public.norm_credor(credor));

create or replace function public.pode_certidoes() returns boolean
language sql stable security definer set search_path = public as $$ select public.sou_admin() or public.meu_setor() is not null $$;

create or replace function public.certidoes_antes() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.credor := btrim(regexp_replace(coalesce(new.credor, ''), '\s+', ' ', 'g'));
  new.cnpj := regexp_replace(coalesce(new.cnpj, ''), '\D', '', 'g');
  new.descricao := btrim(coalesce(new.descricao, ''));
  if norm_credor(new.credor) = '' then raise exception 'Informe o credor.'; end if;
  if new.validade < date '2000-01-01' or new.validade > date '2100-01-01' then raise exception 'Validade inválida.'; end if;
  if tg_op = 'INSERT' then
    new.criado_em := now(); new.criado_por_nome := nome_usuario();
  else
    new.id := old.id; new.criado_em := old.criado_em; new.criado_por_nome := old.criado_por_nome;
  end if;
  new.alterado_em := now(); new.alterado_por_nome := nome_usuario();
  return new;
end $$;
drop trigger if exists certidoes_antes on public.certidoes;
create trigger certidoes_antes before insert or update on public.certidoes for each row execute function public.certidoes_antes();

revoke all on public.certidoes from anon;
grant select, insert, update, delete on public.certidoes to authenticated;
do $$ begin
  grant all on public.certidoes to service_role;
exception when undefined_object then null; end $$;
revoke execute on function public.pode_certidoes(), public.certidoes_antes() from public, anon;
revoke execute on function public.certidoes_antes() from authenticated;
grant execute on function public.pode_certidoes() to authenticated;
alter table public.certidoes enable row level security;
drop policy if exists "logados leem" on public.certidoes;
drop policy if exists "setores incluem" on public.certidoes;
drop policy if exists "setores alteram" on public.certidoes;
drop policy if exists "setores excluem" on public.certidoes;
create policy "logados leem"     on public.certidoes for select to authenticated using (true);
create policy "setores incluem"  on public.certidoes for insert to authenticated with check (public.pode_certidoes());
create policy "setores alteram"  on public.certidoes for update to authenticated using (public.pode_certidoes()) with check (public.pode_certidoes());
create policy "setores excluem"  on public.certidoes for delete to authenticated using (public.pode_certidoes());
do $$ begin alter publication supabase_realtime add table public.certidoes; exception when duplicate_object then null; end $$;

-- PDFs das certidões (privados, só para logados): <uuid>.pdf de até 10 MB
insert into storage.buckets (id, name, public) values ('certidoes', 'certidoes', false)
  on conflict (id) do nothing;
update storage.buckets set file_size_limit = 10485760, allowed_mime_types = array['application/pdf'] where id = 'certidoes';
drop policy if exists "certidoes: logados leem" on storage.objects;
drop policy if exists "certidoes: setores enviam" on storage.objects;
drop policy if exists "certidoes: setores excluem" on storage.objects;
create policy "certidoes: logados leem" on storage.objects for select to authenticated using (bucket_id = 'certidoes');
create policy "certidoes: setores enviam" on storage.objects for insert to authenticated
  with check (bucket_id = 'certidoes' and public.pode_certidoes()
              and name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$');
create policy "certidoes: setores excluem" on storage.objects for delete to authenticated
  using (bucket_id = 'certidoes' and public.pode_certidoes()
         and not exists (select 1 from public.certidoes c where c.arquivo = storage.objects.name or c.validacao = storage.objects.name));

-- ============ Notificações no celular (Web Push) ============
-- Fila (notificacoes) → função notify (Edge Function, a cada minuto pelo agendamento de
-- supabase/notificacoes.sql) → serviço de push da Apple/Google → aparelho.
-- Tipos de aviso: 'setor' (processo chegou ao meu setor), 'mensal' (resumo das mensalidades
-- atrasadas, dias úteis às 8h; só Compras e administrador) e 'teste'.
-- O app só usa as funções push_*; as tabelas não são acessíveis pela API.
create table if not exists public.push_inscricoes (
  endpoint     text primary key check (endpoint ~ '^https://' and length(endpoint) <= 2000),
  usuario      uuid not null references public.perfis(id) on delete cascade,
  p256dh       text not null check (length(p256dh) between 20 and 200),
  auth         text not null check (length(auth) between 8 and 100),
  avisos       text[] not null default '{}' check (avisos <@ array['setor', 'mensal']),
  atualizado_em timestamptz not null default now()
);
create index if not exists push_inscricoes_usuario_idx on public.push_inscricoes (usuario);

create table if not exists public.notificacoes (
  id          bigint generated always as identity primary key,
  usuario     uuid not null references public.perfis(id) on delete cascade,
  tipo        text not null check (tipo in ('setor', 'mensal', 'teste')),
  processo_id uuid references public.processos(id) on delete cascade,
  titulo      text not null,
  corpo       text not null default '',
  url         text not null default './',
  criado_em   timestamptz not null default now(),
  enviado_em  timestamptz
);
create index if not exists notificacoes_pendentes_idx on public.notificacoes (id) where enviado_em is null;

alter table public.push_inscricoes enable row level security;
alter table public.notificacoes enable row level security;
revoke all on public.push_inscricoes, public.notificacoes from anon, authenticated;
-- Só a função notify (chave do servidor) mexe nelas. Projetos novos do Supabase não dão isso sozinhos.
do $$ begin
  grant select, update on public.notificacoes to service_role;
  grant select, delete on public.push_inscricoes to service_role;
exception when undefined_object then null; end $$;

-- A pessoa tem algum aparelho que quer este tipo de aviso.
create or replace function public.quer_aviso(p_usuario uuid, p_tipo text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from push_inscricoes where usuario = p_usuario and p_tipo = any (avisos))
$$;

-- Linha do processo no aviso: credor, valor e referente.
create or replace function public.linha_aviso(p public.processos) returns text
language sql stable set search_path = public as $$
  select coalesce(nullif(btrim(left(p.credor, 80)), ''), '(sem credor)')
    || coalesce(' · R$ ' || translate(to_char(p.valor, 'FM999,999,990.00'), ',.', '.,'), '')
    || case when coalesce(p.referente, 'N/D') in ('', 'N/D') then '' else ' · ' || left(p.referente, 80) end
$$;

-- Liga este aparelho à pessoa conectada (ou atualiza o que ela quer receber).
create or replace function public.push_inscrever(p_endpoint text, p_p256dh text, p_auth text, p_avisos text[])
returns void language plpgsql security definer set search_path = public as $$
declare pode_mensal boolean := public.sou_admin() or public.meu_setor() = 'compras';
begin
  if auth.uid() is null then raise exception 'Faça login.' using errcode = '42501'; end if;
  p_avisos := array(select distinct a from unnest(coalesce(p_avisos, '{}')) a
                    where a = 'setor' or (pode_mensal and a = 'mensal') order by a);
  insert into push_inscricoes (endpoint, usuario, p256dh, auth, avisos)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, p_avisos)
  on conflict (endpoint) do update
    set usuario = excluded.usuario, p256dh = excluded.p256dh, auth = excluded.auth,
        avisos = excluded.avisos, atualizado_em = now();
end $$;

create or replace function public.push_cancelar(p_endpoint text) returns void
language sql security definer set search_path = public as $$
  delete from push_inscricoes where endpoint = p_endpoint and usuario = auth.uid()
$$;

-- Aviso de teste para os aparelhos da própria pessoa (no máximo um por minuto).
create or replace function public.push_teste() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not exists (select 1 from push_inscricoes where usuario = auth.uid())
     or exists (select 1 from notificacoes where usuario = auth.uid() and tipo = 'teste'
                and criado_em > now() - interval '1 minute') then
    return false;
  end if;
  insert into notificacoes (usuario, tipo, titulo, corpo)
  values (auth.uid(), 'teste', 'Notificações ativadas', 'Este aparelho vai receber os avisos do Protocolo de Pagamento.');
  return true;
end $$;

-- Processo passou para outro setor: avisa as pessoas desse setor (menos quem moveu).
create or replace function public.avisar_setor() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  destino text := public.setor_responsavel(new.para);
  p processos;
  titulo text;
  corpo text;
begin
  if new.de is null or destino is null or destino is not distinct from public.setor_responsavel(new.de) then
    return null;
  end if;
  select * into p from processos where id = new.processo_id;
  if p.id is null then return null; end if;
  titulo := case
    when coalesce(new.obs, '') like 'Desfeito%' then 'Passo desfeito: processo voltou ao seu setor'
    when new.para = 'correcao' then 'Processo devolvido para correção'
    when new.para = 'controle_corrigido' then 'Processo corrigido chegou ao Controle'
    when new.para = 'controle' then 'Processo chegou ao Controle Interno'
    else 'Processo chegou ao seu setor' end;
  corpo := public.linha_aviso(p)
    || case when new.para = 'correcao' and coalesce(btrim(new.obs), '') <> '' then E'\nMotivo: ' || left(btrim(new.obs), 200) else '' end
    || coalesce(E'\nPor ' || nullif(new.por_nome, ''), '');
  insert into notificacoes (usuario, tipo, processo_id, titulo, corpo)
  select pf.id, 'setor', p.id, titulo, corpo
  from perfis pf
  where pf.setor = destino and pf.id is distinct from new.por and public.quer_aviso(pf.id, 'setor');
  return null;
end $$;
drop trigger if exists avisar_setor on public.status_historico;
create trigger avisar_setor after insert on public.status_historico
  for each row execute function public.avisar_setor();

-- Nº do contrato comparável, palavra por palavra (igual ao app): "Nº 050/2023-FMUS" → " n 50 2023 fmus "
create or replace function public.tok_contrato(t text) returns text
language sql immutable as $$
  select ' ' || btrim(regexp_replace(
           regexp_replace(
             regexp_replace(lower(translate(coalesce(t, ''),
               'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝáàâãäéèêëíìîïóòôõöúùûüçñýÿ',
               'AAAAAEEEEIIIIOOOOOUUUUCNYaaaaaeeeeiiiiooooouuuucnyy')),
               '(^|[^0-9])0+([0-9])', '\1\2', 'g'),
             '([0-9]+)', ' \1 ', 'g'),
           '[^a-z0-9]+', ' ', 'g')) || ' '
$$;
-- O número só vale se não for de outro documento: em "NF 10/2026 do contrato 25/2026", 10/2026 é a nota (igual ao app)
create or replace function public.contrato_bate(referente text, contrato text) returns boolean
language plpgsql immutable set search_path = public as $$
declare t text := tok_contrato(contrato); r text := tok_contrato(referente); ini int := 0; p int; antes text[];
begin
  if btrim(t) = '' then return true; end if;
  loop
    p := position(t in substr(r, ini + 1));
    if p = 0 then return false; end if;
    ini := ini + p;  -- posição (1…) do trecho em r
    antes := array(select w from unnest(string_to_array(substr(r, 1, ini - 1), ' ')) with ordinality as x(w, k)
                   where w <> '' and w !~ '^(n|no|numero|nro|do|da|de)$' order by k);
    if coalesce(antes[cardinality(antes)], '') !~ '^(nf|nfe|nfse|nota|fiscal|fatura|empenho|ne|processo|proc|oficio|of|ordem|memorando|memo|parcela|medicao)$' then
      return true;
    end if;
  end loop;
end $$;

-- Mensalidades do mês que já passaram do dia combinado sem processo (mesma regra da aba Mensais):
-- o mês do processo é o da data de recebimento (sem ela, o do lançamento); as mensalidades de contrato mais
-- específico escolhem primeiro e cada processo conta para uma só mensalidade.
-- A solicitada continua disputando o processo do mês, mas não entra como atrasada.
create or replace function public.mensais_atrasadas(p_dia date default (now() at time zone 'America/Sao_Paulo')::date)
returns setof public.mensais language plpgsql stable security definer set search_path = public as $$
declare
  v_mes date := date_trunc('month', p_dia)::date;
  v_ultimo int := extract(day from v_mes + interval '1 month - 1 day')::int;
  m mensais; v_pid uuid; usados uuid[] := '{}';
begin
  for m in select x.* from mensais x
           where x.inicio <= v_mes and (x.fim is null or x.fim >= v_mes)
             and not exists (select 1 from mensais_meses e where e.mensal_id = x.id and e.mes = v_mes and not e.solicitada)
           order by btrim(tok_contrato(x.contrato)) = '', length(tok_contrato(x.contrato)) desc, x.id
  loop
    select p.id into v_pid from processos p
    where not p.diarias and p.credor <> 'Diárias' and p.leitura = 'ok'
      and norm_credor(p.credor) <> '' and norm_credor(p.credor) = norm_credor(m.credor)
      and date_trunc('month', coalesce(p.data_recebimento, (p.criado_em at time zone 'America/Sao_Paulo')::date))::date = v_mes
      and contrato_bate(p.referente, m.contrato)
      and not exists (select 1 from mensais_meses v where v.processo_id = p.id)
      and p.id <> all (usados)
    order by coalesce(p.data_recebimento, (p.criado_em at time zone 'America/Sao_Paulo')::date), p.criado_em
    limit 1;
    if v_pid is not null then usados := usados || v_pid;
    elsif m.dia is not null and p_dia > v_mes + (least(m.dia, v_ultimo) - 1)
      and not exists (select 1 from mensais_meses e where e.mensal_id = m.id and e.mes = v_mes and e.solicitada) then return next m;
    end if;
  end loop;
end $$;

-- Resumo dos dias úteis (agendado em supabase/notificacoes.sql), para o Compras e o administrador.
-- Também apaga avisos com mais de 30 dias.
create or replace function public.fila_resumo_diario(p_dia date default (now() at time zone 'America/Sao_Paulo')::date)
returns integer language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  delete from notificacoes where criado_em < now() - interval '30 days';
  with a as (select * from public.mensais_atrasadas(p_dia)),
       t as (select count(*) as n, string_agg(a.credor || case when a.contrato <> '' then ' (' || a.contrato || ')' else '' end,
                                               ' · ' order by a.credor) as lista from a)
  insert into notificacoes (usuario, tipo, titulo, corpo)
  select pf.id, 'mensal',
    case when t.n = 1 then '1 mensalidade atrasada' else t.n || ' mensalidades atrasadas' end,
    left(t.lista, 500)
  from perfis pf cross join t
  where t.n > 0 and (pf.admin or pf.setor = 'compras') and public.quer_aviso(pf.id, 'mensal')
    and not exists (select 1 from notificacoes x where x.usuario = pf.id and x.tipo = 'mensal'
                    and x.criado_em > now() - interval '20 hours');
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function
  public.quer_aviso(uuid, text), public.linha_aviso(public.processos), public.avisar_setor(),
  public.mensais_atrasadas(date), public.fila_resumo_diario(date),
  public.push_inscrever(text, text, text, text[]), public.push_cancelar(text), public.push_teste()
  from public, anon, authenticated;
grant execute on function
  public.push_inscrever(text, text, text, text[]), public.push_cancelar(text), public.push_teste()
  to authenticated;
