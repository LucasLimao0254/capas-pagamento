-- ProCont: Pareceres de despesa (Controle Interno).
-- Rode inteiro no SQL Editor do Supabase, DEPOIS do schema.sql e do contratos.sql. Pode rodar de novo quantas vezes quiser: não apaga nada
-- e não troca textos, assinantes nem regras já gravados.
--
-- rascunho → emitido (ganha número, vira documento fechado) → cancelado (com motivo; o número não é reaproveitado)
-- A situação e o número só mudam pelas funções par_…; o app grava direto apenas os dados do rascunho.

create table if not exists public.par_config (chave text primary key, d jsonb not null);
create table if not exists public.par_sequencia (exercicio int primary key, ultimo int not null check (ultimo >= 0));
create table if not exists public.pareceres (
  id                 uuid primary key default gen_random_uuid(),
  exercicio          int,
  numero             int,
  status             text not null default 'rascunho' check (status in ('rascunho', 'emitido', 'cancelado')),
  processo_id        uuid references public.processos (id) on delete set null,
  vinculado          boolean not null default false,  -- nasceu de um processo (continua verdadeiro se o processo for excluído)
  d                  jsonb not null default '{}' check (jsonb_typeof(d) = 'object' and length(d::text) <= 40000),
  base               jsonb,                            -- como estava o processo na última gravação
  snapshot           jsonb,                            -- o documento emitido, fechado
  justificativa      text not null default '',
  motivo             text not null default '',
  emitido_em         timestamptz,
  emitido_por_nome   text,
  criado_em          timestamptz not null default now(),
  criado_por_nome    text,
  alterado_em        timestamptz not null default now(),
  alterado_por_nome  text,
  unique (exercicio, numero)
);
-- O processo voltou da correção depois deste parecer: é preciso analisar de novo e emitir outro
alter table public.pareceres add column if not exists refazer boolean not null default false;
create unique index if not exists pareceres_um_por_processo on public.pareceres (processo_id) where processo_id is not null and status <> 'cancelado';
create table if not exists public.par_historico (
  id          bigint generated always as identity primary key,
  parecer_id  uuid not null,                           -- sem ligação: o registro de um rascunho excluído permanece
  o_que       text not null,
  obs         text not null default '',
  em          timestamptz not null default now(),
  por_nome    text
);
create index if not exists par_historico_parecer_idx on public.par_historico (parecer_id, id);

-- Textos, checklist, dados da Prefeitura e regras. Só entram se ainda não existirem.
insert into public.par_config (chave, d) values
  ('modelos', $j${"intro": "O Órgão Municipal de Controle Interno de {{municipio}}, atendendo o previsto nos arts. 31 e 74 da Constituição Federal, art. 59 da Lei Complementar nº 101/2000 (LRF), Lei nº 4.320/1964, {{leis}}, bem como na Lei Municipal nº {{leiMunicipal}}, e demais normas que regulam as atribuições do Sistema de Controle Interno dispostas pelo Tribunal de Contas da União e pelo Tribunal de Contas do Estado do Maranhão, referentes ao exercício de controle prévio e concomitante dos atos de gestão para análise quanto à legalidade e verificação das demais formalidades, no que tange ao Processo Administrativo, encaminhado pelo(a) {{orgao}} referente à solicitação de pagamento das despesas constantes na nota fiscal/fatura nº {{notaFiscal}}, em favor da empresa {{credor}}.", "fatos": "Veio ao conhecimento deste órgão de Controle do Município de {{municipioNome}}, o Processo de Pagamento referente a nota fiscal/fatura nº {{notaFiscal}}, relativo ao contrato nº {{contrato}}, que tem como credor a empresa {{credor}}, para análise quanto a legalidade e verificação das demais formalidades, a fim de executar o pagamento.", "apos": "Após verificação de todos os documentos anexados ao presente processo de pagamento e em conformidade com as normas da Lei nº 4.320/64, {{leisApos}} e LRF.", "ressalvas": "Ressalva-se que:\n\nI – a presente manifestação tem caráter opinativo e não vinculante, restringindo-se à análise formal dos documentos constantes nos autos até a presente data, não configurando homologação, aprovação ou responsabilização desta Controladoria pelo mérito técnico, pela execução do objeto contratado/serviço prestado, tampouco pela veracidade e autenticidade da documentação apresentada pelos setores competentes;\n\nII – a decisão final quanto ao pagamento, bem como a responsabilidade pelo ato ordenatório de despesa, é de competência exclusiva do(a) Ordenador(a) de Despesas/Gestor(a) responsável, a quem cabe a deliberação definitiva, nos termos da legislação vigente;\n\nIII – eventuais vícios, inconsistências ou irregularidades supervenientes, não identificáveis a partir dos documentos disponibilizados a esta Controladoria no momento da análise, não podem ser imputados a este órgão de controle interno;\n\nIV – permanece resguardado o dever desta Controladoria de, a qualquer tempo, revisar seu posicionamento e adotar as medidas cabíveis, inclusive a comunicação aos órgãos de controle externo, caso sobrevenham fatos que indiquem irregularidade no processo ora analisado.\n\nÉ o parecer, salvo melhor juízo.", "manif": {"F": "Diante do exposto, esta Controladoria Interna manifesta-se {{manifestacao}} ao prosseguimento do pagamento, por entender que o processo, à luz da documentação apresentada, {{criterio}} aos requisitos de legalidade, legitimidade, economicidade e regularidade formal, nos termos do art. 63 da Lei nº 4.320/1964 e demais normas aplicáveis.\n\n{{ressalvas}}", "R": "Diante do exposto, esta Controladoria Interna manifesta-se FAVORAVELMENTE, COM RESSALVAS, ao prosseguimento do pagamento, por entender que o processo, à luz da documentação apresentada, atende com ressalvas aos requisitos de legalidade, legitimidade, economicidade e regularidade formal, nos termos do art. 63 da Lei nº 4.320/1964, condicionado ao saneamento das pendências apontadas nas observações deste parecer.\n\n{{ressalvas}}", "C": "Diante do exposto, esta Controladoria Interna manifesta-se CONTRARIAMENTE ao prosseguimento do pagamento, por entender que o processo, à luz da documentação apresentada, não atende aos requisitos de legalidade, legitimidade, economicidade e regularidade formal exigidos pelo art. 63 da Lei nº 4.320/1964, em razão das pendências apontadas nas observações deste parecer, recomendando-se o retorno dos autos ao órgão requerente para saneamento.\n\n{{ressalvas}}"}, "leis": [{"id": "14133", "nome": "Lei nº 14.133/2021 (Nova Lei de Licitações)", "leis": "Lei nº 14.133/2021", "leisApos": "Lei nº 14.133/2021"}, {"id": "anterior", "nome": "Lei nº 8.666/1993 e Lei nº 10.520/2002 (Regime Anterior)", "leis": "Lei nº 10.520/2002, e subsidiamente pela Lei nº 8.666/1993", "leisApos": "Lei nº 8.666/93, Lei nº 10.520/2002"}]}$j$::jsonb),
  ('checklist', $j$["Nota de Empenho", "Solicitação de Pagamento", "Nota Fiscal/outro documento equivalente com atesto", "Validação do Danfe ou Confirmação de autenticidade da nota fiscal", "Ordem de Fornecimento/Serviço", "Medição dos Serviços, se houver", "Cópia do Contrato", "Cópia da Publicação do Contrato", "Cópia de aditivos, se houver", "Cópia da Portaria do Fiscal de Contrato", "Cópia da publicação da portaria do fiscal do contrato", "Certidão Negativa ou Positiva com Efeitos de Negativa Relativos a Débitos Junto à Receita Federal", "Confirmação da autenticidade da Certidão (Receita Federal)", "Certidão Negativa de Débitos Trabalhistas", "Certidão de Regularidade do FGTS", "Confirmação da autenticidade da Certidão (FGTS)", "Certidão Negativa de Débitos do Estado", "Confirmação da autenticidade da respectiva Certidão (Estado)", "Certidão Quanto a Dívida Ativa do Estado", "Confirmação da autenticidade da respectiva certidão (Dívida Ativa Estadual)", "Certidão Negativa de Débitos do Município", "Confirmação da autenticidade da respectiva certidão (Municipal)", "Certidão Negativa de Dívida Ativa Municipal", "Confirmação da autenticidade da respectiva certidão (Dívida Ativa Municipal)", "Consulta de opção pelo simples nacional"]$j$::jsonb),
  ('ente', $j${"estado": "ESTADO DO MARANHÃO", "prefeitura": "PREFEITURA MUNICIPAL DE MARACAÇUMÉ", "cnpj": "01.612.336/0001-78", "setor": "CONTROLADORIA GERAL", "endereco": "AV. DAYSE DE SOUSA, SN, CENTRO, MARACAÇUMÉ - MA", "nome": "Maracaçumé", "uf": "MA", "lei": "154/2023", "assina": "Prefeitura Municipal de Maracaçumé/MA", "destino": "Secretaria Municipal de Finanças"}$j$::jsonb),
  ('orgaos', $j${"SEMED": "Secretaria Municipal de Educação", "FUNDEB": "Fundo de Desenvolvimento da Educação Básica - FUNDEB", "FMUS": "Fundo Municipal de Saúde", "SEMUS": "Secretaria Municipal de Saúde", "SEMIO": "Secretaria Municipal de Infraestrutura e Obras", "SEMAD": "Secretaria Municipal de Administração", "FMAS": "Fundo Municipal de Assistência Social"}$j$::jsonb),
  ('regras', $j${"exige": true}$j$::jsonb),
  ('assinantes', $j$[]$j$::jsonb)
on conflict (chave) do nothing;

-- ---------- Apoio ----------
create or replace function public.par_pode() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(sou_admin() or meu_setor() = 'controle', false)
$$;
create or replace function public.par_registra(p_id uuid, p_o_que text, p_obs text default '') returns void
language sql security definer set search_path = public as $$
  insert into par_historico (parecer_id, o_que, obs, por_nome) values (p_id, p_o_que, left(coalesce(p_obs, ''), 2000), nome_usuario())
$$;
create or replace function public.par_num(d jsonb, k text) returns numeric
language sql immutable as $$ select case when jsonb_typeof(d->k) = 'number' then (d->>k)::numeric else 0 end $$;
create or replace function public.par_txt(d jsonb, k text) returns text
language sql immutable as $$ select btrim(coalesce(d->>k, '')) $$;
-- Nº do contrato escrito no referente (igual a parContrato no app). Datas não contam; número de nota, empenho, processo…
-- também não. Prefere o que vem depois da palavra "contrato".
create or replace function public.par_contrato(t text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  r text := regexp_replace(coalesce(t, ''), '\d{1,2}/\d{1,2}/\d{2,4}', ' ', 'g'); orgs jsonb := (select d from par_config where chave = 'orgaos');
  m text[]; s text[]; n int; w text[]; ant text := 'o'; tipo text; num text; outro text;
begin
  loop
    m := regexp_match(r, '(?<!\d)\d{1,4}/\d{4}(?!\d)');
    if m is null then return outro; end if;
    n := position(m[1] in r);
    w := array(select x from unnest(regexp_split_to_array(lower(translate(left(r, n - 1), 'ÁÀÂÃÉÊÍÓÔÕÚÇáàâãéêíóôõúç', 'AAAAEEIOOOUCaaaaeeiooouc')), '[^a-z0-9]+')) with ordinality as q(x, k)
               where x <> '' and x !~ '^(n|no|nos|nro|numero|numeros|de|da|do|das|dos|e|administrativo|fornecimento|servicos?)$' order by k);
    tipo := case when cardinality(w) = 0 then ant when w[cardinality(w)] ~ '^(contratos?|contratual|ct)$' then 'c'
      when w[cardinality(w)] ~ '^(nfs?|nfe|nfse|notas?|fiscal|fiscais|faturas?|recibos?|empenhos?|ne|processos?|proc|oficio|of|ordem|os|memorando|memo|parcelas?|medicao|pregao|pe|dispensa|inexigibilidade|lei|portaria|decreto)$' then 'x' else 'o' end;
    r := substr(r, n + length(m[1])); num := m[1];
    -- A sigla: "-SEMAD" colada, "– FMUS" em maiúsculas, ou solta se for de um órgão conhecido
    s := regexp_match(r, '^\s*([-–—]?)\s*([[:alpha:]]+)');
    if s is not null and (coalesce(orgs ? upper(s[2]), false) or r ~ '^[-–—][[:alpha:]]' or (s[1] <> '' and s[2] = upper(s[2]) and length(s[2]) between 2 and 6)) then num := num || '-' || upper(s[2]); end if;
    if tipo = 'c' then return num; end if;
    if tipo = 'o' and outro is null then outro := num; end if;
    ant := tipo;
  end loop;
end $$;
-- O que o parecer recebe do processo. Tudo fica travado, menos o contrato, que a pessoa pode corrigir;
-- liquido_processo só serve para perceber que o processo mudou.
create or replace function public.par_do_processo(p public.processos) returns jsonb
language sql stable set search_path = public as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'credor', nullif(btrim(p.credor), ''), 'empenho', nullif(btrim(p.empenho), ''), 'contrato', par_contrato(p.referente),
    'bruto', coalesce(p.valor, p.valor_liquido + coalesce(p.iss_valor, 0) + coalesce(p.irrf_valor, 0)), 'liquido_processo', p.valor_liquido,
    'iss_modo', 'R$', 'iss', coalesce(p.iss_valor, 0), 'irrf_modo', 'R$', 'irrf', coalesce(p.irrf_valor, 0)))
$$;
-- Retenções em % e valor líquido: a conta que vale é esta
create or replace function public.par_contas(d jsonb) returns jsonb
language plpgsql immutable set search_path = public as $$
declare b numeric := round(par_num(d, 'bruto'), 2); iss numeric; ir numeric;
begin
  iss := case when d->>'iss_modo' = '%' then round(b * par_num(d, 'iss_pct') / 100, 2) else round(par_num(d, 'iss'), 2) end;
  ir := case when d->>'irrf_modo' = '%' then round(b * par_num(d, 'irrf_pct') / 100, 2) else round(par_num(d, 'irrf'), 2) end;
  return d || jsonb_build_object('bruto', b, 'iss', iss, 'irrf', ir,
    'liquido', b - iss - ir - round(par_num(d, 'inss'), 2) - round(par_num(d, 'consig'), 2) - round(par_num(d, 'sindical'), 2) - round(par_num(d, 'outros'), 2));
end $$;
-- ---------- Empenho e ressalvas (as mesmas contas de empNum, parEmpenho, empUsado e parPendencias no app) ----------
-- "NE 1.300/2026" → {1300, 2026}. Mais de um número no texto: nulo, porque não dá para saber qual é
create or replace function public.emp_num(t text) returns text[] language sql immutable set search_path = public as $$
  select regexp_match(regexp_replace(coalesce(t, ''), '[\s.]', '', 'g'), '^\D*0*([1-9]\d*)(?:[/-]((?:19|20)\d\d))?\D*$')
$$;
create or replace function public.par_mesmo_credor(a_doc text, a_nome text, b_doc text, b_nome text) returns boolean language sql immutable set search_path = public as $$
  select (length(regexp_replace(coalesce(a_doc, ''), '\D', '', 'g')) >= 11 and regexp_replace(coalesce(a_doc, ''), '\D', '', 'g') = regexp_replace(coalesce(b_doc, ''), '\D', '', 'g'))
    or (norm_credor(coalesce(a_nome, '')) <> '' and norm_credor(coalesce(a_nome, '')) = norm_credor(coalesce(b_nome, '')))
$$;
create or replace function public.par_ano(d jsonb) returns text language sql stable set search_path = public as $$
  select coalesce((emp_num(d->>'empenho'))[2], nullif(left(par_txt(d, 'data'), 4), ''), to_char(now() at time zone 'America/Sao_Paulo', 'YYYY'))
$$;
-- A nota de empenho deste pagamento em Contratos: mesmo número e mesmo credor. O contrato só desempata; se divergir, vale o empenho
create or replace function public.par_empenho(d jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_variable
declare n text[] := emp_num(d->>'empenho'); l jsonb; c jsonb;
begin
  if n is null then return null; end if;
  select coalesce(jsonb_agg(jsonb_build_object('valor', e.valor, 'numero', e.numero, 'contrato', k.contrato)), '[]') into l
    from cont_empenhos e join cont_contratos k on k.id = e.contrato_id
    where (emp_num(e.numero))[1] = n[1] and (n[2] is null or n[2] = coalesce((emp_num(e.numero))[2], to_char(e.data, 'YYYY')))
      and par_mesmo_credor(k.cnpj, k.credor, d->>'doc', d->>'credor');
  if jsonb_array_length(l) > 1 then
    select coalesce(jsonb_agg(x), '[]') into c from jsonb_array_elements(l) x where cont_num(x->>'contrato') = cont_num(d->>'contrato'); l := c;
  end if;
  return case when jsonb_array_length(l) = 1 then l->0 end;
end $$;
-- Quanto deste empenho já foi liberado em outros pagamentos: pareceres emitidos e processos pagos sem parecer
create or replace function public.par_empenho_usado(d jsonb, p_id uuid, p_processo uuid) returns numeric
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_variable
declare n text[] := emp_num(d->>'empenho'); ano text := par_ano(d);
begin
  if n is null then return 0; end if;
  return coalesce((select sum(par_num(x.d, 'bruto')) from pareceres x where x.status = 'emitido' and x.id is distinct from p_id and x.d->>'manif' <> 'C'
      and (emp_num(x.d->>'empenho'))[1] = n[1] and coalesce((emp_num(x.d->>'empenho'))[2], x.exercicio::text) = ano and par_mesmo_credor(x.d->>'doc', x.d->>'credor', d->>'doc', d->>'credor')), 0)
    + coalesce((select sum(coalesce(p.valor, p.valor_liquido + coalesce(p.iss_valor, 0) + coalesce(p.irrf_valor, 0), 0)) from processos p
      where p.status in ('pagamento', 'pos_pagamento', 'concluido') and not p.diarias and p.id is distinct from p_processo and (emp_num(p.empenho))[1] = n[1]
      and coalesce((emp_num(p.empenho))[2], to_char(coalesce(p.pago_em, p.data_recebimento, (p.criado_em at time zone 'America/Sao_Paulo')::date), 'YYYY')) = ano and par_mesmo_credor(null, p.credor, null, d->>'credor')
      and not exists (select 1 from pareceres x where x.processo_id = p.id and x.status = 'emitido')), 0);
end $$;
create or replace function public.par_reais(v numeric) returns text language sql immutable as $$ select 'R$ ' || translate(to_char(v, 'FM999,999,999,990.00'), ',.', '.,') $$;
-- O que obriga o parecer a sair com ressalva (ou contrário): certidão vencida e pagamento acima do empenho
create or replace function public.par_pendencias(d jsonb, p_id uuid, p_processo uuid) returns text[]
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_variable
declare f text[]; v numeric := coalesce((par_empenho(d)->>'valor')::numeric, par_num(d, 'empenho_valor')); s numeric := par_num(d, 'bruto') + par_empenho_usado(d, p_id, p_processo);
begin
  select coalesce(array_agg(format('Certidão %s vencida em %s', t.nome, to_char(c.validade, 'DD/MM/YYYY')) order by t.n), '{}') into f
    from (values (1, 'federal', 'Federal'), (2, 'fgts', 'FGTS'), (3, 'trabalhista', 'Trabalhista'), (4, 'estadual', 'Estadual'), (5, 'estadual_da', 'Estadual (dívida ativa)'),
      (6, 'municipal', 'Municipal'), (7, 'municipal_da', 'Municipal (dívida ativa)')) t(n, tipo, nome)
    join lateral (select max(validade) validade from certidoes x where x.tipo = t.tipo and norm_credor(x.credor) = norm_credor(d->>'credor')) c on true
    where norm_credor(coalesce(d->>'credor', '')) <> '' and c.validade < (now() at time zone 'America/Sao_Paulo')::date;
  if v > 0 and s > v then f := f || format('Pagamentos do empenho %s somam %s, acima do valor empenhado de %s', par_txt(d, 'empenho'), par_reais(s), par_reais(v)); end if;
  return f;
end $$;
-- Tudo o que falta para emitir, de uma vez (a tela mostra a mesma lista, na mesma ordem)
create or replace function public.par_faltas(d jsonb, p_vinculado boolean) returns text[]
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_variable
declare f text[] := '{}'; n int; sem int; nao int; it jsonb;
begin
  select x.d into it from par_config x where x.chave = 'checklist'; n := jsonb_array_length(it);
  if par_txt(d, 'credor') = '' then f := f || 'credor'::text; end if;
  if not par_doc_ok(d->>'doc') then f := f || 'CNPJ ou CPF válido do credor'::text; end if;
  if par_txt(d, 'contrato') = '' then f := f || 'contrato'::text; end if;
  if par_txt(d, 'orgao') = '' then f := f || 'órgão requerente'::text; end if;
  if par_txt(d, 'nf') = '' then f := f || 'nota fiscal'::text; end if;
  if par_txt(d, 'empenho') = '' then f := f || 'empenho'::text; end if;
  if par_num(d, 'empenho_valor') <= 0 then f := f || 'valor do empenho'::text; end if;
  if par_txt(d, 'objeto') = '' then f := f || 'objeto'::text; end if;
  if par_num(d, 'bruto') <= 0 then f := f || 'valor bruto maior que zero'::text; end if;
  if par_num(d, 'liquido') < 0 then f := f || 'valor líquido que não seja negativo'::text; end if;
  if par_num(d, 'outros') > 0 and par_txt(d, 'outros_desc') = '' then f := f || 'descrição dos outros descontos'::text; end if;
  if par_txt(d, 'unidade') = '' or par_txt(d, 'funcional') = '' or par_txt(d, 'elemento') = '' or par_txt(d, 'fonte') = '' then f := f || 'dotação completa'::text; end if;
  select count(*) filter (where coalesce(d->'check'->>(i::text), '') not in ('S', 'N', 'A')), count(*) filter (where d->'check'->>(i::text) = 'N')
    into sem, nao from generate_series(1, n) i;
  if sem > 0 then f := f || format('resposta em %s %s da verificação', sem, case when sem = 1 then 'item' else 'itens' end); end if;
  if coalesce(d->>'manif', '') not in ('F', 'R', 'C') then f := f || 'manifestação'::text;
  elsif nao > 0 and d->>'manif' = 'F' then f := f || format('manifestação com ressalvas ou contrária, porque há %s com "Não"', case when nao = 1 then '1 item' else nao || ' itens' end); end if;
  if not exists (select 1 from par_config c, jsonb_array_elements(c.d) a where c.chave = 'assinantes' and a->>'id' = d->>'assinante' and coalesce((a->>'ativo')::boolean, true)) then f := f || 'assinante'::text; end if;
  if not p_vinculado and (par_txt(d, 'data') !~ '^20' or not tomb_data_ok(par_txt(d, 'data')) or par_txt(d, 'data') > to_char(now() at time zone 'America/Sao_Paulo', 'YYYY-MM-DD')) then f := f || 'data do documento, que exista e não seja futura'::text; end if;
  return f;
end $$;

-- ---------- Rascunho ----------
create or replace function public.pareceres_antes() returns trigger
language plpgsql security definer set search_path = public as $$
declare p processos; b jsonb; e jsonb; k text; outro_ct boolean := true;
begin
  if current_setting('app.parecer', true) = 'sim' then return new; end if; -- emissão e cancelamento
  if tg_op = 'UPDATE' and old.status <> 'rascunho' then raise exception 'Este parecer já foi emitido e não pode ser alterado.'; end if;
  foreach k in array array['bruto', 'iss', 'iss_pct', 'irrf', 'irrf_pct', 'inss', 'consig', 'sindical', 'outros', 'empenho_valor'] loop
    if new.d ? k and jsonb_typeof(new.d->k) not in ('number', 'null') then raise exception 'Valor inválido em %.', k; end if;
    if par_num(new.d, k) < 0 then raise exception 'Os valores não podem ser negativos.'; end if;
  end loop;
  if coalesce(jsonb_typeof(new.d->'check'), 'object') <> 'object' or exists (select 1 from jsonb_each_text(coalesce(new.d->'check', '{}')) where value not in ('S', 'N', 'A')) then raise exception 'Resposta inválida na verificação.'; end if;
  if tg_op = 'INSERT' then
    new.exercicio := null; new.numero := null; new.status := 'rascunho'; new.snapshot := null; new.justificativa := ''; new.motivo := ''; new.emitido_em := null; new.emitido_por_nome := null; new.base := null;
    new.vinculado := new.processo_id is not null; new.criado_em := now(); new.criado_por_nome := nome_usuario();
  else
    new.processo_id := old.processo_id; new.vinculado := old.vinculado;
  end if;
  if new.vinculado then
    select * into p from processos where id = new.processo_id;
    if p.id is null then raise exception 'O processo deste parecer foi excluído.'; end if;
    if tg_op = 'INSERT' then
      if p.status not in ('controle', 'controle_corrigido') then raise exception 'O processo precisa estar no Controle Interno.'; end if;
      if p.diarias then raise exception 'Processo de diárias não usa o parecer de despesa.'; end if;
      if exists (select 1 from pareceres where processo_id = p.id and status <> 'cancelado') then raise exception 'Este processo já tem parecer.'; end if;
      new.d := new.d || '{"check": {}}';
    end if;
    b := par_do_processo(p);
    -- mudou o credor ou o contrato: o que foi conferido antes não vale mais
    outro_ct := tg_op = 'INSERT' or par_txt(new.d, 'contrato') = '' or old.base->>'contrato' is distinct from b->>'contrato';
    if tg_op = 'UPDATE' and (old.base->>'credor' is distinct from b->>'credor' or old.base->>'contrato' is distinct from b->>'contrato') then
      new.d := (new.d - array['unidade', 'funcional', 'elemento', 'fonte', 'doc']) || '{"check": {}}';
      if not b ? 'contrato' then new.d := new.d - 'contrato'; end if;
    end if;
    -- o que está em branco no processo também fica em branco aqui; o contrato só é trocado se mudou no processo
    new.d := (new.d - array['data', 'credor', 'empenho', 'bruto']) || (b - 'liquido_processo' - case when outro_ct then '' else 'contrato' end);
    if tg_op = 'UPDATE' and old.base->>'empenho' is distinct from b->>'empenho' then new.d := new.d - 'empenho_valor'; end if;
    new.base := b;
  end if;
  -- O valor do empenho vem de Contratos quando a nota está lá; senão, é o que a pessoa leu na nota. As ressalvas são escritas ao emitir
  new.d := new.d - array['empenho_de', 'pendencias']; e := par_empenho(new.d);
  if e is not null then new.d := new.d || jsonb_build_object('empenho_valor', e->'valor', 'empenho_de', e->'contrato'); end if;
  new.d := par_contas(new.d); new.alterado_em := clock_timestamp(); new.alterado_por_nome := nome_usuario();
  return new;
end $$;
drop trigger if exists pareceres_antes on public.pareceres;
create trigger pareceres_antes before insert or update on public.pareceres for each row execute function public.pareceres_antes();
create or replace function public.pareceres_depois() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then perform par_registra(new.id, 'Rascunho criado', coalesce(new.d->>'origem', ''));
  elsif new.status = 'rascunho' and old.d is distinct from new.d then
    perform par_registra(new.id, 'Rascunho alterado', (select string_agg(coalesce(n.key, o.key), ', ' order by coalesce(n.key, o.key)) from jsonb_each(new.d) n full join jsonb_each(old.d) o on o.key = n.key where n.value is distinct from o.value));
  end if;
  return null;
end $$;
drop trigger if exists pareceres_depois on public.pareceres;
create trigger pareceres_depois after insert or update on public.pareceres for each row execute function public.pareceres_depois();

-- ---------- Emitir ----------
-- Nº da nota comparável: "NF 8.1234", "0081234" e "81234-1" (série) são "81234"; "A1" e "B1" são notas diferentes. Sem algarismos, vale o texto
create or replace function public.par_nf(t text) returns text language sql immutable as $$
  select case when v !~ '\d' then v else ltrim(regexp_replace(regexp_replace(v, '^((NOTAS?|FISCAL|ELETR[OÔ]NICA|DANFE|NFS?C?(-?E)?|N([UÚ]MERO)?)|[^A-Z0-9])+(?=[A-Z]?\d)', ''), '^((?!(19|20)\d\d-)\d{2,})(-\d|S[EÉ]RIE\d+)$', '\1'), '0') end
  from (select upper(regexp_replace(coalesce(t, ''), '[\s.]', '', 'g')) v) x
$$;
drop function if exists public.par_emitir(uuid, boolean, text);
-- p_versao: o alterado_em do rascunho que a pessoa conferiu na tela. Se outra gravou depois, não emite
create or replace function public.par_emitir(p_id uuid, p_conferiu boolean default false, p_justificativa text default '', p_versao timestamptz default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r pareceres; p processos; c jsonb; f text[]; n int; v_ano int; v_data date; dup text; av text[] := '{}'; ass jsonb; md jsonb; tx jsonb; pend text[]; e jsonb; nd jsonb;
begin
  if not par_pode() then raise exception 'Só o Controle Interno emite parecer.'; end if;
  select * into r from pareceres where id = p_id for update;
  if r.id is null then raise exception 'Parecer não encontrado.'; end if;
  if r.status <> 'rascunho' then raise exception 'Este parecer já foi emitido.'; end if;
  if p_versao is distinct from r.alterado_em then raise exception 'Este rascunho mudou depois que você o abriu. Confira o conteúdo e emita de novo.'; end if;
  if r.vinculado then
    select * into p from processos where id = r.processo_id for update;
    if p.id is null then raise exception 'O processo deste parecer foi excluído.'; end if;
    if p.status not in ('controle', 'controle_corrigido') then raise exception 'O processo precisa estar no Controle Interno para emitir o parecer.'; end if;
    if par_do_processo(p) is distinct from r.base then raise exception 'O processo mudou depois da última gravação. Salve o rascunho para atualizar e confira de novo.'; end if;
  end if;
  perform pg_advisory_xact_lock(hashtext('par_empenho')); -- uma emissão por vez: dois pareceres não usam o mesmo saldo
  e := par_empenho(r.d); if e is not null then r.d := r.d || jsonb_build_object('empenho_valor', e->'valor', 'empenho_de', e->'contrato'); end if;
  pend := par_pendencias(r.d, r.id, r.processo_id); f := par_faltas(r.d, r.vinculado);
  if cardinality(pend) > 0 and r.d->>'manif' = 'F' and not exists (select 1 from unnest(f) x where x like 'manifestação%') then
    f := f || format('manifestação com ressalvas ou contrária (%s)', array_to_string(pend, '; '));
  end if;
  if cardinality(f) > 0 then raise exception 'Para emitir, falta: %.', array_to_string(f, '; '); end if;
  if r.vinculado and p_conferiu is distinct from true then raise exception 'Confirme que conferiu cada item da verificação com os documentos do processo.'; end if;
  select coalesce('nº ' || lpad(x.numero::text, 3, '0') || '/' || x.exercicio, 'emitido') into dup from pareceres x
    where x.status = 'emitido' and x.id <> r.id and par_nf(x.d->>'nf') = par_nf(r.d->>'nf') and regexp_replace(x.d->>'doc', '\D', '', 'g') = regexp_replace(r.d->>'doc', '\D', '', 'g') limit 1;
  if dup is not null and length(btrim(coalesce(p_justificativa, ''))) < 10 then
    raise exception using errcode = 'PD001', message = format('A nota fiscal %s deste credor já está no parecer %s. Para emitir assim, escreva uma justificativa de pelo menos 10 caracteres.', btrim(r.d->>'nf'), dup);
  end if;
  if exists (select 1 from pareceres x where x.status = 'emitido' and x.id <> r.id and upper(btrim(x.d->>'empenho')) = upper(btrim(r.d->>'empenho')) and x.d->>'doc' = r.d->>'doc') then av := av || format('O empenho %s já aparece em outro parecer deste credor.', btrim(r.d->>'empenho')); end if;
  v_data := case when r.vinculado then (now() at time zone 'America/Sao_Paulo')::date else (r.d->>'data')::date end; v_ano := extract(year from v_data);
  insert into par_sequencia (exercicio, ultimo) values (v_ano, 0) on conflict do nothing;
  perform 1 from par_sequencia where exercicio = v_ano for update; -- uma emissão por vez: número e data seguem a mesma ordem
  if exists (select 1 from pareceres where exercicio = v_ano and d->>'data' > v_data::text) then
    raise exception 'O último parecer de % é de %. Use essa data ou uma posterior, para os números seguirem a ordem das datas.', v_ano, (select to_char(max((d->>'data')::date), 'DD/MM/YYYY') from pareceres where exercicio = v_ano);
  end if;
  insert into par_sequencia as s (exercicio, ultimo) values (v_ano, 1) on conflict (exercicio) do update set ultimo = s.ultimo + 1 returning ultimo into n;
  select jsonb_object_agg(chave, x.d) into c from par_config x;
  select a into ass from jsonb_array_elements(c->'assinantes') a where a->>'id' = r.d->>'assinante';
  select a into md from jsonb_array_elements(c->'modelos'->'leis') a where a->>'id' = r.d->>'modelo'; md := coalesce(md, c->'modelos'->'leis'->0);
  tx := jsonb_build_object('intro', coalesce(r.d->'textos'->>'intro', c->'modelos'->>'intro'), 'fatos', coalesce(r.d->'textos'->>'fatos', c->'modelos'->>'fatos'),
    'apos', coalesce(r.d->'textos'->>'apos', c->'modelos'->>'apos'), 'manif', coalesce(r.d->'textos'->>'manif', c->'modelos'->'manif'->>(r.d->>'manif')), 'ressalvas', c->'modelos'->>'ressalvas');
  nd := r.d || jsonb_build_object('data', v_data) || case when cardinality(pend) > 0 then jsonb_build_object('pendencias', to_jsonb(pend)) else '{}' end;
  perform set_config('app.parecer', 'sim', true);
  update pareceres set status = 'emitido', exercicio = v_ano, numero = n, emitido_em = now(), emitido_por_nome = nome_usuario(), justificativa = left(btrim(coalesce(p_justificativa, '')), 1000),
    d = nd, alterado_em = clock_timestamp(), alterado_por_nome = nome_usuario(),
    snapshot = jsonb_build_object('d', nd, 'numero', n, 'exercicio', v_ano, 'ente', c->'ente', 'itens', c->'checklist', 'assinante', ass, 'modelo', md, 'textos', tx)
    where id = p_id returning * into r;
  perform set_config('app.parecer', '', true);
  perform par_registra(p_id, format('Emitido com o nº %s/%s', lpad(n::text, 3, '0'), v_ano), concat_ws(' ', case when r.vinculado then 'Verificações conferidas com os documentos do processo.' end, case when dup is not null then 'Nota fiscal repetida (parecer ' || dup || '): ' || r.justificativa end));
  return jsonb_build_object('parecer', to_jsonb(r), 'avisos', to_jsonb(av));
end $$;

create or replace function public.par_cancelar(p_id uuid, p_motivo text) returns public.pareceres
language plpgsql security definer set search_path = public as $$
declare r pareceres;
begin
  if not par_pode() then raise exception 'Só o Controle Interno cancela parecer.'; end if;
  if length(btrim(coalesce(p_motivo, ''))) < 5 then raise exception 'Escreva o motivo do cancelamento (pelo menos 5 caracteres).'; end if;
  select * into r from pareceres where id = p_id for update;
  if r.id is null then raise exception 'Parecer não encontrado.'; end if;
  if r.status <> 'emitido' then raise exception 'Só um parecer emitido pode ser cancelado.'; end if;
  if r.processo_id is not null and (select status from processos where id = r.processo_id for update) in ('pagamento', 'pos_pagamento', 'concluido') then
    raise exception 'O processo já foi liberado para pagamento. Desfaça o envio para pagamento antes de cancelar o parecer.';
  end if;
  perform set_config('app.parecer', 'sim', true);
  update pareceres set status = 'cancelado', motivo = left(btrim(p_motivo), 1000), alterado_em = clock_timestamp(), alterado_por_nome = nome_usuario() where id = p_id returning * into r;
  perform set_config('app.parecer', '', true);
  perform par_registra(p_id, 'Cancelado', r.motivo);
  return r;
end $$;
create or replace function public.par_excluir(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r pareceres;
begin
  if not sou_admin() then raise exception 'Só o administrador exclui rascunho.'; end if;
  delete from pareceres where id = p_id and status = 'rascunho' returning * into r;
  if r.id is null then raise exception 'Só rascunho pode ser excluído.'; end if;
  perform par_registra(p_id, 'Rascunho excluído', concat_ws(', ', nullif(par_txt(r.d, 'credor'), ''), nullif(par_txt(r.d, 'nf'), '')));
end $$;
-- Continuar a numeração de outro sistema: diz qual foi o último número usado no ano
create or replace function public.par_ultimo_numero(p_ano int, p_ultimo int) returns int
language plpgsql security definer set search_path = public as $$
declare m int;
begin
  if not sou_admin() then raise exception 'Só o administrador ajusta a numeração.'; end if;
  if p_ano is null or p_ano not between 2020 and 2100 or p_ultimo is null or p_ultimo not between 0 and 99999 then raise exception 'Número inválido.'; end if;
  insert into par_sequencia (exercicio, ultimo) values (p_ano, 0) on conflict do nothing;
  perform 1 from par_sequencia where exercicio = p_ano for update;
  select coalesce(max(numero), 0) into m from pareceres where exercicio = p_ano;
  if p_ultimo < m then raise exception 'Já existe o parecer nº %/%. O último número não pode ser menor.', lpad(m::text, 3, '0'), p_ano; end if;
  update par_sequencia set ultimo = p_ultimo where exercicio = p_ano;
  return p_ultimo;
end $$;

-- ---------- Ligação com o processo ----------
-- Só vai para pagamento com parecer favorável (com ou sem ressalvas) emitido sobre os dados atuais do processo.
-- Para desligar: update public.par_config set d = '{"exige": false}' where chave = 'regras';
create or replace function public.par_libera() returns trigger
language plpgsql security definer set search_path = public as $$
declare r pareceres;
begin
  if new.diarias or not coalesce((select (d->>'exige')::boolean from par_config where chave = 'regras'), false) then return new; end if;
  select * into r from pareceres where processo_id = new.id and status = 'emitido';
  if r.id is null then raise exception 'Falta emitir o parecer do Controle Interno.'; end if;
  if r.d->>'manif' = 'C' then raise exception 'O parecer do Controle Interno é contrário ao pagamento.'; end if;
  if r.refazer then raise exception 'O processo voltou da correção depois do parecer. Cancele o parecer e faça outro.'; end if;
  if par_do_processo(new) is distinct from r.base then raise exception 'O processo mudou depois do parecer. Cancele o parecer e faça outro.'; end if;
  return new;
end $$;
drop trigger if exists par_libera on public.processos;
create trigger par_libera before update of status on public.processos for each row
  when (new.status = 'pagamento' and old.status in ('controle', 'controle_corrigido')) execute function public.par_libera();
-- Corrigido pelo Compras: o parecer emitido antes não serve mais (desfazer uma devolução feita por engano não conta)
create or replace function public.par_processo_corrigido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.obs', true), '') = 'Desfeito: volta para a etapa anterior' then return null; end if;
  perform set_config('app.parecer', 'sim', true);
  update pareceres set refazer = true, alterado_em = clock_timestamp() where processo_id = new.id and status = 'emitido' and not refazer;
  perform set_config('app.parecer', '', true);
  return null;
end $$;
drop trigger if exists par_processo_corrigido on public.processos;
create trigger par_processo_corrigido after update of status on public.processos for each row
  when (old.status = 'correcao' and new.status = 'controle_corrigido') execute function public.par_processo_corrigido();
-- Só a grafia do credor mudou (renomear_credor): o parecer continua valendo e o rascunho não perde as respostas
create or replace function public.par_credor_renomeado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(current_setting('app.renomeando', true), '') <> 'sim' then return null; end if;
  perform set_config('app.parecer', 'sim', true);
  update pareceres set base = jsonb_set(base, '{credor}', to_jsonb(btrim(new.credor))),
    d = case when status = 'rascunho' then jsonb_set(d, '{credor}', to_jsonb(btrim(new.credor))) else d end, alterado_em = clock_timestamp()
    where processo_id = new.id and status <> 'cancelado' and base->>'credor' = btrim(old.credor);
  perform set_config('app.parecer', '', true);
  return null;
end $$;
drop trigger if exists par_credor_renomeado on public.processos;
create trigger par_credor_renomeado after update of credor on public.processos for each row
  when (old.credor is distinct from new.credor) execute function public.par_credor_renomeado();
create or replace function public.par_processo_sai() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from pareceres where processo_id = old.id and status = 'emitido') then raise exception 'Este processo tem parecer emitido. Cancele o parecer antes de excluir.'; end if;
  delete from pareceres where processo_id = old.id and status = 'rascunho';
  perform set_config('app.parecer', 'sim', true); -- os cancelados continuam guardados, sem a ligação
  update pareceres set processo_id = null where processo_id = old.id;
  perform set_config('app.parecer', '', true);
  return old;
end $$;
drop trigger if exists par_processo_sai on public.processos;
create trigger par_processo_sai before delete on public.processos for each row execute function public.par_processo_sai();

-- Um texto ou assinante gravado em formato errado travaria todas as emissões
create or replace function public.par_config_antes() returns trigger
language plpgsql set search_path = public as $$
declare ok boolean;
begin
  new.chave := old.chave;
  if jsonb_typeof(new.d) is distinct from jsonb_typeof(old.d) then raise exception 'Formato inválido em "%".', new.chave; end if;
  if new.chave = 'assinantes' then
    select coalesce(bool_and(coalesce(jsonb_typeof(a) = 'object' and coalesce(btrim(a->>'id'), '') <> '' and coalesce(btrim(a->>'nome'), '') <> ''
      and coalesce(jsonb_typeof(a->'ativo'), 'boolean') = 'boolean', false)), true) into ok from jsonb_array_elements(new.d) a;
  elsif new.chave = 'checklist' then
    select count(*) between 1 and 99 and bool_and(jsonb_typeof(a) = 'string' and btrim(a #>> '{}') <> '') into ok from jsonb_array_elements(new.d) a;
  elsif new.chave = 'regras' then ok := jsonb_typeof(new.d->'exige') = 'boolean';
  elsif new.chave = 'modelos' then ok := jsonb_typeof(new.d->'leis') = 'array' and jsonb_typeof(new.d->'manif') = 'object' and new.d ?& array['intro', 'fatos', 'apos', 'ressalvas'];
  end if;
  if ok is false or (ok is null and new.chave in ('regras', 'modelos')) then raise exception 'Formato inválido em "%".', new.chave; end if;
  return new;
end $$;
drop trigger if exists par_config_antes on public.par_config;
create trigger par_config_antes before update on public.par_config for each row execute function public.par_config_antes();

-- Tombamento: pelo empenho, traz só fornecedor, nota e contrato da compra, para quem cadastra bens
create or replace function public.tomb_compra(p_empenho text, p_fornecedor text default '') returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare n text[] := emp_num(p_empenho); r jsonb;
begin
  if not pode_ver('tombamento') or not (tomb_sou_adm() or coalesce(cardinality(tomb_minhas_uns()), 0) > 0) then raise exception 'Você não cadastra bens no Tombamento.'; end if;
  if n is null then return '[]'; end if;
  select coalesce(jsonb_agg(distinct jsonb_build_object('forn', q.forn, 'nf', q.nf, 'proc', q.proc)), '[]') into r from (
    select x.d->>'credor' forn, par_txt(x.d, 'nf') nf, par_txt(x.d, 'contrato') proc from pareceres x
      where x.status = 'emitido' and (emp_num(x.d->>'empenho'))[1] = n[1] and (n[2] is null or n[2] = coalesce((emp_num(x.d->>'empenho'))[2], x.exercicio::text))
    union all
    select k.credor, '', k.contrato from cont_empenhos e join cont_contratos k on k.id = e.contrato_id
      where (emp_num(e.numero))[1] = n[1] and (n[2] is null or n[2] = coalesce((emp_num(e.numero))[2], to_char(e.data, 'YYYY')))
        and not exists (select 1 from pareceres x where x.status = 'emitido' and (emp_num(x.d->>'empenho'))[1] = n[1] and par_mesmo_credor(x.d->>'doc', x.d->>'credor', k.cnpj, k.credor))
  ) q where btrim(coalesce(p_fornecedor, '')) = '' or norm_credor(q.forn) = norm_credor(p_fornecedor);
  return r;
end $$;

-- ---------- Acesso ----------
alter table public.par_config enable row level security;
alter table public.par_sequencia enable row level security;
alter table public.pareceres enable row level security;
alter table public.par_historico enable row level security;
revoke all on public.par_config, public.par_sequencia, public.pareceres, public.par_historico from anon, authenticated;
grant select on public.par_config, public.par_sequencia, public.pareceres, public.par_historico to authenticated;
grant insert (processo_id, d), update (d) on public.pareceres to authenticated;
grant update (d) on public.par_config to authenticated;
do $$ declare t text; begin
  foreach t in array array['par_config', 'par_sequencia', 'pareceres', 'par_historico'] loop
    execute format('drop policy if exists "divisao pagamento le" on public.%I', t);
    execute format('create policy "divisao pagamento le" on public.%I for select to authenticated using ((select public.pode_ver(''pagamento'')))', t);
  end loop;
end $$;
drop policy if exists "controle cria" on public.pareceres;
create policy "controle cria" on public.pareceres for insert to authenticated with check ((select public.par_pode()));
drop policy if exists "controle altera" on public.pareceres;
create policy "controle altera" on public.pareceres for update to authenticated using ((select public.par_pode()) and status = 'rascunho') with check ((select public.par_pode()));
drop policy if exists "assinantes: controle; resto: admin" on public.par_config;
create policy "assinantes: controle; resto: admin" on public.par_config for update to authenticated
  using ((select public.sou_admin()) or (chave = 'assinantes' and (select public.par_pode()))) with check ((select public.sou_admin()) or (chave = 'assinantes' and (select public.par_pode())));
revoke execute on function public.par_registra(uuid, text, text), public.pareceres_antes(), public.pareceres_depois(), public.par_libera(), public.par_processo_sai(), public.par_processo_corrigido(), public.par_credor_renomeado(), public.par_config_antes(), public.par_contrato(text), public.par_faltas(jsonb, boolean),
  public.par_emitir(uuid, boolean, text, timestamptz), public.par_cancelar(uuid, text), public.par_excluir(uuid), public.par_ultimo_numero(int, int), public.par_pode(),
  public.par_empenho(jsonb), public.par_empenho_usado(jsonb, uuid, uuid), public.par_pendencias(jsonb, uuid, uuid), public.tomb_compra(text, text) from public, anon, authenticated;
grant execute on function public.tomb_compra(text, text), public.par_pode(), public.par_emitir(uuid, boolean, text, timestamptz), public.par_cancelar(uuid, text), public.par_excluir(uuid), public.par_ultimo_numero(int, int) to authenticated;
do $$ declare t text; begin
  foreach t in array array['pareceres', 'par_config'] loop
    begin execute format('alter publication supabase_realtime add table public.%I', t); exception when duplicate_object then null; end;
  end loop;
end $$;
