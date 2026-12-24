'use strict';
/* ===================== Pareceres de despesa (Controle Interno) =====================
   Aba da divisão Pagamentos. O banco (supabase/pareceres.sql) é quem garante as regras: a tela só antecipa.
   Dois modos: do processo (o que vem dele fica travado) e avulso (tudo digitado).
   Depende do app.js, que é carregado depois: aqui em cima só há funções e estado, nada roda na carga. */
let pareceres = new Map();   // id → parecer (sem o documento fechado, que é buscado ao abrir)
let parCfg = {};             // textos, checklist, dados da Prefeitura, assinantes e regras (tabela par_config)
let parTem = false;          // o banco já tem as tabelas? Sem elas a aba não aparece e o processo segue como antes
let parAb = null;            // parecer aberto: { id (nulo = avulso ainda não gravado), r, d, salvo, conferiu, snap, hist, ver, txt, erros }
const parF = { aba: '', busca: '', ano: '', manif: '' };
let parMais = 100;
const PAR_COLUNAS = 'id, exercicio, numero, status, processo_id, vinculado, d, base, refazer, motivo, justificativa, emitido_em, emitido_por_nome, criado_em, criado_por_nome, alterado_em, alterado_por_nome';
const PAR_MANIF = { F: ['Favorável', 'FAVORAVELMENTE', 'atende', 'Atende'], R: ['Favorável com ressalvas', 'FAVORAVELMENTE, COM RESSALVAS', 'atende com ressalvas', 'Atende com ressalvas'], C: ['Contrária', 'CONTRARIAMENTE', 'não atende', 'Não atende'] };
const PAR_RESP = [['S', 'Sim'], ['N', 'Não'], ['A', 'N/A']];
const PAR_TEXTOS = [['intro', 'Introdução'], ['fatos', 'Dos fatos'], ['apos', 'Após a verificação'], ['manif', 'Manifestação']];
const PAR_NUM = ['bruto', 'iss', 'irrf', 'inss', 'consig', 'sindical', 'outros', 'empenho_valor'];
const PAR_ROT = { credor: 'Credor', contrato: 'Contrato', empenho: 'Empenho', bruto: 'Valor bruto', iss: 'ISS', irrf: 'IRRF', liquido_processo: 'Valor líquido' };
const PAR_TRAVADOS = ['credor', 'empenho', 'bruto', 'iss', 'irrf']; // vêm do processo; o contrato é lido do texto do referente e pode ser corrigido aqui
// Item da verificação → certidão do módulo Certidões (v = a validação dela)
const PAR_CERT = { 12: ['federal'], 13: ['federal', 'v'], 14: ['trabalhista'], 15: ['fgts'], 16: ['fgts', 'v'], 17: ['estadual'], 18: ['estadual', 'v'], 19: ['estadual_da'], 20: ['estadual_da', 'v'], 21: ['municipal'], 22: ['municipal', 'v'], 23: ['municipal_da'], 24: ['municipal_da', 'v'] };

const parPode = () => souAdmin() || meuSetor() === 'controle';
const parAba = () => parTem && parPode();
const parNome = r => `${String(r.numero).padStart(3, '0')}/${r.exercicio}`;
const parItens = () => parCfg.checklist || [];
const parCopia = o => JSON.parse(JSON.stringify(o));

/* ---------- Dados ---------- */
async function parBuscar() { return Promise.all([todasLinhas('pareceres', ['criado_em', 'id'], PAR_COLUNAS), todasLinhas('par_config', ['chave'])]); }
function parReceber([lista, cfg]) {
  const tinha = parAba(); parTem = !!lista && !!cfg;
  pareceres = new Map((lista || []).map(r => [r.id, r])); parCfg = Object.fromEntries((cfg || []).map(c => [c.chave, c.d])); parIdx = null;
  if (parAba() !== tinha) renderDivisao();
  parConferirAberto();
}
function parOuvir(ouvir) {
  ouvir('pareceres', ev => { if (ev.eventType === 'DELETE') pareceres.delete(ev.old.id); else { const { snapshot, ...r } = ev.new; pareceres.set(r.id, r); } parIdx = null; parConferirAberto(); agendarRender(); });
  ouvir('par_config', ev => { if (ev.new?.chave) parCfg[ev.new.chave] = ev.new.d; agendarRender(); if (parAb) parDesenhar(); });
}
function parLimparTudo() { pareceres = new Map(); parCfg = {}; parTem = false; parAb = null; parIdx = null; Object.assign(parF, { aba: '', busca: '', ano: '', manif: '' }); $('parAss').classList.remove('on'); $('parEd').hidden = true; $('parEd').innerHTML = $('parLista').innerHTML = ''; }
let parIdx = null; // processo → parecer em vigor (rascunho ou emitido)
const parDe = id => (parIdx ||= new Map([...pareceres.values()].filter(r => r.processo_id && r.status !== 'cancelado').map(r => [r.processo_id, r]))).get(id);

/* ---------- Empenho e ressalvas (as mesmas contas de emp_num, par_empenho, par_empenho_usado e par_pendencias no banco) ---------- */
// "NE 1.300/2026" → número e ano. Mais de um número no texto: nulo, porque não dá para saber qual é
const empNum = t => { const m = /^\D*0*([1-9]\d*)(?:[/-]((?:19|20)\d\d))?\D*$/.exec(String(t || '').replace(/[\s.]/g, '')); return m && { n: m[1], a: m[2] || '' }; };
const empDoc = t => String(t || '').replace(/\D/g, ''), empMesmo = (a, b) => (empDoc(a.doc).length >= 11 && empDoc(a.doc) === empDoc(b.doc)) || (!!norm(a.credor) && norm(a.credor) === norm(b.credor));
const empAno = d => empNum(d.empenho)?.a || String(d.data || hojeISO()).slice(0, 4);
let empIdx = null; // montado uma vez por desenho da tela
function empIndice() {
  if (empIdx) return empIdx;
  empIdx = { notas: new Map(), usos: new Map() }; queueMicrotask(() => { empIdx = null; });
  const add = (m, n, x) => { const l = m.get(n); if (l) l.push(x); else m.set(n, [x]); }, comParecer = new Set();
  for (const e of contEmp.values()) { const n = empNum(e.numero), c = contratos.get(e.contrato_id); if (n && c) add(empIdx.notas, n.n, { valor: Number(e.valor), numero: e.numero, arquivo: e.arquivo, contrato: c.contrato, credor: c.credor, doc: c.cnpj, a: n.a || e.data.slice(0, 4) }); }
  for (const r of pareceres.values()) {
    if (r.status !== 'emitido') continue; if (r.processo_id) comParecer.add(r.processo_id);
    const n = empNum(r.d.empenho); if (n && r.d.manif !== 'C') add(empIdx.usos, n.n, { a: n.a || String(r.exercicio), credor: r.d.credor, doc: r.d.doc, v: r.d.bruto || 0, par: r.id, total: r.d.empenho_valor });
  }
  for (const p of processos.values()) {
    if (!['pagamento', 'pos_pagamento', 'concluido'].includes(p.status) || p.diarias || comParecer.has(p.id)) continue;
    const n = empNum(p.empenho); if (n) add(empIdx.usos, n.n, { a: n.a || (p.pago_em || p.data_recebimento || dataLocal(p.criado_em)).slice(0, 4), credor: p.credor, v: parBase(p).bruto || 0, proc: p.id });
  }
  return empIdx;
}
// A nota de empenho deste pagamento em Contratos: mesmo número e mesmo credor. O contrato só desempata; se divergir, vale o empenho
function parEmpenho(d) {
  const n = empNum(d.empenho); if (!n) return null;
  let l = (empIndice().notas.get(n.n) || []).filter(e => (!n.a || n.a === e.a) && empMesmo(e, d));
  if (l.length > 1) l = l.filter(e => contNum(e.contrato) === contNum(d.contrato)); return l.length === 1 ? l[0] : null;
}
const empUsos = (d, id, proc) => { const n = empNum(d.empenho), a = empAno(d); return n ? (empIndice().usos.get(n.n) || []).filter(u => u.a === a && !(u.par && u.par === id) && !(u.proc && u.proc === proc) && empMesmo(u.par ? u : { credor: u.credor }, u.par ? d : { credor: d.credor })) : []; };
const empUsado = (d, id, proc) => r2(empUsos(d, id, proc).reduce((s, u) => s + u.v, 0));
const EMP_CERT = ['federal', 'fgts', 'trabalhista', 'estadual', 'estadual_da', 'municipal', 'municipal_da'];
// O que obriga o parecer a sair com ressalva (ou contrário): certidão vencida e pagamento acima do empenho
function parPendencias(d, id, proc) {
  const lst = norm(d.credor) ? indiceCert().get(norm(d.credor)) || [] : [], v = parEmpenho(d)?.valor ?? (d.empenho_valor || 0), s = r2((d.bruto || 0) + empUsado(d, id, proc)), rs = x => 'R$ ' + NUM2.format(x);
  const f = EMP_CERT.map(k => lst.find(c => c.tipo === k)).filter(c => c && stCert(c) === 'vencida').map(c => `Certidão ${nomeTipo(c)} vencida em ${dataDia(c.validade)}`);
  if (v > 0 && s > v) f.push(`Pagamentos do empenho ${String(d.empenho).trim()} somam ${rs(s)}, acima do valor empenhado de ${rs(v)}`);
  return f;
}
// Valor, já pago e saldo do empenho de um processo: vem de Contratos ou do último parecer com o mesmo empenho
function empDoProcesso(p) {
  const d = parBase(p), e = parEmpenho(d), usos = empUsos(d, parDe(p.id)?.id, p.id), valor = e?.valor ?? (parDe(p.id)?.d.empenho_valor || usos.find(u => u.total > 0)?.total); if (!(valor > 0)) return null;
  const usado = r2(usos.reduce((s, u) => s + u.v, 0)); return { e, d, valor, usado, saldo: r2(valor - usado), passa: r2((d.bruto || 0) + usado) > valor };
}
// Aviso nas listas e no editor, até o pagamento
function empAviso(p) {
  if (p.diarias || p.leitura !== 'ok' || ['pagamento', 'pos_pagamento', 'concluido'].includes(p.status)) return '';
  const x = empDoProcesso(p); return x?.passa ? `<div class="aviso">Passa do empenho ${esc(p.empenho)}: saldo de ${fmt(Math.max(0, x.saldo))}, processo de ${fmt(x.d.bruto || 0)}</div>` : '';
}
// No editor do processo: o empenho encontrado, ou os empenhos do credor para escolher com um toque
function empEditor(p) {
  if (!p || p.diarias || p.leitura !== 'ok') return ''; const x = empDoProcesso(p), ver = e => e?.arquivo ? ` <button type="button" class="link" data-empver="${esc(e.arquivo)}">Ver nota</button>` : '';
  if (x) return `<div class="ed-mensal ${x.passa ? '' : 'ok'}"><b>Empenho ${esc(p.empenho)}</b>: ${fmt(x.valor)}, já pago ${fmt(x.usado)}, saldo ${fmt(x.saldo)}${x.e?.contrato ? `, contrato ${esc(x.e.contrato)}` : ''}.${ver(x.e)}${x.passa ? '<br><span class="ruim">Este valor passa do saldo do empenho.</span>' : ''}</div>`;
  if (String(p.empenho || '').trim() || !norm(p.credor)) return '';
  const l = [...empIndice().notas.values()].flat().filter(e => empMesmo(e, { credor: p.credor })).map(e => ({ ...e, s: r2(e.valor - empUsado({ empenho: `${empNum(e.numero).n}/${e.a}`, credor: e.credor, doc: e.doc })) })).filter(e => e.s > 0).sort((a, b) => b.a.localeCompare(a.a) || b.s - a.s).slice(0, 6);
  return l.length ? `<div class="ed-mensal"><b>Empenhos deste credor</b><div class="row mt">${l.map(e => `<button type="button" class="btn sec peq" data-empusar="${empNum(e.numero).n}/${e.a}" data-empct="${esc(e.contrato)}">${empNum(e.numero).n}/${e.a}, saldo ${fmt(e.s)}, contrato ${esc(e.contrato)}</button>`).join('')}</div></div>` : '';
}
// Unidade, funcional e elemento da ficha do contrato. Se houver mais de um código, a pessoa escolhe
function parDotacao(t) {
  const f = [...String(t || '').matchAll(/(?<![\d.])(?:(\d\d\.\d\d)\.)?(\d\d\.\d{3}\.\d{4}\.\d{4}\.\d{4})(?![\d.]*\d)/g)], e = [...String(t || '').matchAll(/(?<![\d.])([34]\.\d\.\d\d\.\d\d(?:\.\d\d)?)(?![\d.]*\d)/g)], o = {};
  if (f.length === 1) { o.funcional = f[0][2]; if (f[0][1]) o.unidade = f[0][1]; } if (e.length === 1) o.elemento = e[0][1]; return o;
}
// Preenche o que o app já sabe. Só mexe no que está em branco; com revisa, troca "Sim" por "Não" na certidão que venceu
function parAuto(a, revisa = false) {
  const d = a.d, ck = d.check ||= {}, itens = parItens(), n0 = JSON.stringify(parLimpo(d)), e = parEmpenho(d); let n = 0;
  if (e) d.empenho_valor = e.valor; else if (!d.empenho_valor) { const u = empUsos(d, a.id, a.r?.processo_id).find(u => u.total > 0); if (u) d.empenho_valor = u.total; }
  const por = (i, v) => { if (v && (!ck[i] || (revisa && v === 'N' && ck[i] === 'S'))) { ck[i] = v; n++; } };
  if (/empenho/i.test(itens[0] || '')) por(1, e?.arquivo && 'S');
  if (/contrato/i.test(itens[6] || '')) por(7, [...contratos.values()].some(c => d.contrato && contNum(c.contrato) === contNum(d.contrato) && c.arquivos.length) && 'S');
  const lst = norm(d.credor) ? indiceCert().get(norm(d.credor)) || [] : [];
  for (const [i, [tipo, v]] of Object.entries(PAR_CERT)) { const c = lst.find(c => c.tipo === tipo); if (c && /certid|autenticidade/i.test(itens[i - 1] || '')) por(+i, v ? c.validacao && 'S' : stCert(c) === 'vencida' ? 'N' : 'S'); }
  if (d.manif === 'F' && parPendencias(d, a.id, a.r?.processo_id).length) { d.manif = 'R'; if (d.textos) delete d.textos.manif; }
  a.autoN = n; return JSON.stringify(parLimpo(d)) !== n0;
}

/* ---------- Ligação com o processo ---------- */
// Nº do contrato no texto do referente (a mesma regra de par_contrato no banco): datas, notas, empenhos e processos não contam
const PAR_LIGA = /^(n|no|nos|nro|numero|numeros|de|da|do|das|dos|e|administrativo|fornecimento|servicos?)$/;
const PAR_NAO_CT = /^(nfs?|nfe|nfse|notas?|fiscal|fiscais|faturas?|recibos?|empenhos?|ne|processos?|proc|oficio|of|ordem|os|memorando|memo|parcelas?|medicao|pregao|pe|dispensa|inexigibilidade|lei|portaria|decreto)$/;
function parContrato(t) {
  let r = String(t || '').replace(/\d{1,2}\/\d{1,2}\/\d{2,4}/g, ' '), ant = 'o', outro;
  for (;;) {
    const m = /(?<!\d)\d{1,4}\/\d{4}(?!\d)/.exec(r); if (!m) return outro;
    const w = semAcento(r.slice(0, m.index)).toLowerCase().split(/[^a-z0-9]+/).filter(x => x && !PAR_LIGA.test(x)).pop(), tipo = !w ? ant : /^(contratos?|contratual|ct)$/.test(w) ? 'c' : PAR_NAO_CT.test(w) ? 'x' : 'o';
    r = r.slice(m.index + m[0].length); let num = m[0];
    const s = /^\s*([-–—]?)\s*(\p{L}+)/u.exec(r); // a sigla: "-SEMAD" colada, "– FMUS" em maiúsculas, ou solta se for de um órgão conhecido
    if (s && (parCfg.orgaos?.[s[2].toUpperCase()] || /^[-–—]\p{L}/u.test(r) || (s[1] && s[2] === s[2].toUpperCase() && s[2].length >= 2 && s[2].length <= 6))) num += '-' + s[2].toUpperCase();
    if (tipo === 'c') return num; if (tipo === 'o') outro ??= num; ant = tipo;
  }
}
// O que o parecer recebe do processo (a mesma conta de par_do_processo no banco)
function parBase(p) {
  const o = { iss_modo: 'R$', iss: p.iss_valor || 0, irrf_modo: 'R$', irrf: p.irrf_valor || 0 }, ct = parContrato(p.referente);
  if ((p.credor || '').trim()) o.credor = p.credor.trim();
  if ((p.empenho || '').trim()) o.empenho = p.empenho.trim();
  if (ct) o.contrato = ct; if (p.valor_liquido != null) o.liquido_processo = p.valor_liquido;
  const b = p.valor ?? (p.valor_liquido == null ? null : r2(p.valor_liquido + o.iss + o.irrf)); if (b != null) o.bruto = b;
  return o;
}
const parMudancas = (base, p) => { const n = parBase(p); return Object.keys(PAR_ROT).filter(k => (base?.[k] ?? null) !== (n[k] ?? null)).map(k => ({ k, de: base?.[k], para: n[k] })); };
// O que impede o processo de ir para pagamento: '' (nada), 'sem', 'rascunho', 'contrario', 'voltou' (da correção) ou 'mudou'
function parFalta(p) {
  if (!parTem || !parCfg.regras?.exige || p.diarias || !['controle', 'controle_corrigido'].includes(p.status)) return '';
  const r = parDe(p.id); if (!r) return 'sem'; if (r.status === 'rascunho') return 'rascunho';
  return r.d.manif === 'C' ? 'contrario' : r.refazer ? 'voltou' : parMudancas(r.base, p).length ? 'mudou' : '';
}
const PAR_PASSO = { sem: ['Fazer o parecer', 'Fazer parecer'], rascunho: ['Continuar o parecer', 'Continuar parecer'], contrario: ['Ver o parecer contrário', 'Ver parecer'], mudou: ['Refazer o parecer: o processo mudou', 'Ver parecer'], voltou: ['Refazer o parecer: o processo voltou da correção', 'Ver parecer'] };
// Troca o passo "Enviar para pagamento" pelo parecer, enquanto ele não estiver emitido (chamada por passosDe)
function parPasso(p, passo) { const f = passo?.para === 'pagamento' && parFalta(p); return f ? { parecer: true, txt: PAR_PASSO[f][0], curto: PAR_PASSO[f][1], mini: 'Parecer' } : passo; }
// Linha do parecer dentro do processo
function parNoProcesso(p) {
  const r = parTem && parDe(p.id); if (!r) return '';
  return `<div class="ret"><span>Parecer ${r.status === 'emitido' ? `nº ${parNome(r)}: ${PAR_MANIF[r.d.manif][0].toLowerCase()}` : 'em rascunho'}</span>${r.status === 'emitido' ? `<button class="btn sec" data-parpdf="${r.id}">PDF</button>` : ''}</div>`;
}
let parAbrindo = false;
async function parDoProcesso(id) {
  if (parAbrindo) return;
  if (editId) { await tentarFecharEditor(); if (editId) return; }
  const p = processos.get(id), r = parDe(id); if (!p) return;
  if (!await parSair()) return;
  if (r) { irPara('pareceres'); parAbrir(r.id); return; }
  parAbrindo = true;
  try {
    const s = parSugerir(parBase(p).credor, parBase(p).contrato);
    const { data, error } = await sb.from('pareceres').insert({ processo_id: id, d: { ...s.d, manif: 'F' } }).select(PAR_COLUNAS); if (error) throw error;
    pareceres.set(data[0].id, data[0]); parIdx = null; irPara('pareceres'); parAbrir(data[0].id, s.nota); render();
  } catch (e) { toast(msgErro(e), 4500); } finally { parAbrindo = false; }
}
// Aproveita o que já se sabe do contrato: parecer anterior, divisão Contratos, certidões e a sigla do contrato
function parSugerir(credor, contrato) {
  const d = { modelo: parCfg.modelos?.leis?.[0]?.id || '', destino: parCfg.ente?.destino || '' }, ass = parAssinantes();
  d.assinante = (ass.find(a => a.controlador) || (ass.length === 1 ? ass[0] : null))?.id || '';
  const do_ = r => r.status !== 'cancelado' && norm(r.d.credor) === norm(credor);
  const ant = credor ? [...pareceres.values()].filter(do_).sort((a, b) => b.criado_em.localeCompare(a.criado_em)) : [], igual = ant.find(r => contrato && contNum(r.d.contrato) === contNum(contrato) && r.d.objeto);
  if (igual) {
    for (const k of ['doc', 'orgao', 'destino', 'procadm', 'objeto', 'unidade', 'funcional', 'elemento', 'fonte', 'modelo']) if (igual.d[k]) d[k] = igual.d[k];
    return { d, nota: `Órgão, objeto e dotação vieram do parecer ${igual.numero ? 'nº ' + parNome(igual) : 'em rascunho'} deste contrato. Confira a dotação.` };
  }
  const doc = ant.find(r => r.d.doc)?.d.doc || [...certidoes.values()].find(c => credor && c.cnpj && norm(c.credor) === norm(credor))?.cnpj; if (doc) d.doc = doc;
  const sg = /-([A-ZÀ-Ý]+)$/.exec(contrato || ''); if (sg && parCfg.orgaos?.[sg[1]]) d.orgao = parCfg.orgaos[sg[1]];
  const c = contrato && [...contratos.values()].find(x => contNum(x.contrato) === contNum(contrato));
  if (c) { if (c.cnpj) d.doc = c.cnpj; if (c.d?.objeto) d.objeto = c.d.objeto; if (c.d?.processo) d.procadm = c.d.processo; Object.assign(d, parDotacao(c.d?.dotacao)); return { d, nota: 'CNPJ, objeto, processo administrativo e dotação vieram de Contratos. Confira a dotação.' }; }
  return { d, nota: '' };
}
const parAssinantes = () => (parCfg.assinantes || []).filter(a => a.ativo !== false);

/* ---------- Contas e o que falta (a mesma lista do banco, na mesma ordem) ---------- */
function parDocOk(t) {
  const v = String(t || '').replace(/\D/g, ''), n = v.length; if (![11, 14].includes(n) || /^(\d)\1+$/.test(v)) return false;
  for (const lim of [n - 2, n - 1]) { let s = 0, p = 2; for (let i = lim - 1; i >= 0; i--) { s += v[i] * p; p = n === 14 && p === 9 ? 2 : p + 1; } const r = s % 11; if ((r < 2 ? 0 : 11 - r) !== +v[lim]) return false; }
  return true;
}
const parFmtDoc = t => { const v = String(t || '').replace(/\D/g, ''); return v.length === 14 ? v.replace(/(..)(...)(...)(....)(..)/, '$1.$2.$3/$4-$5') : v.length === 11 ? v.replace(/(...)(...)(...)(..)/, '$1.$2.$3-$4') : String(t || ''); };
const parPct = (bruto, pct) => Math.round(Math.round((bruto || 0) * 100) * Math.round((pct || 0) * 100) / 10000) / 100; // em centavos inteiros, meio para cima
function parContas(d) {
  if (d.iss_modo === '%') d.iss = parPct(d.bruto, d.iss_pct); if (d.irrf_modo === '%') d.irrf = parPct(d.bruto, d.irrf_pct);
  d.liquido = r2((d.bruto || 0) - ['iss', 'irrf', 'inss', 'consig', 'sindical', 'outros'].reduce((s, k) => s + (d[k] || 0), 0)); return d;
}
function parFaltas(d, vinculado) {
  const f = [], t = k => String(d[k] ?? '').trim(), quer = (ok, campo, txt) => { if (!ok) f.push({ campo, txt }); };
  const n = parItens().length, ck = d.check || {}, sem = [], nao = [];
  for (let i = 1; i <= n; i++) { if (!['S', 'N', 'A'].includes(ck[i])) sem.push(i); else if (ck[i] === 'N') nao.push(i); }
  quer(t('credor'), 'credor', 'credor'); quer(parDocOk(d.doc), 'doc', 'CNPJ ou CPF válido do credor'); quer(t('contrato'), 'contrato', 'contrato'); quer(t('orgao'), 'orgao', 'órgão requerente');
  quer(t('nf'), 'nf', 'nota fiscal'); quer(t('empenho'), 'empenho', 'empenho'); quer(d.empenho_valor > 0, 'empenho_valor', 'valor do empenho'); quer(t('objeto'), 'objeto', 'objeto');
  quer(d.bruto > 0, 'bruto', 'valor bruto maior que zero'); quer(!(d.liquido < 0), 'bruto', 'valor líquido que não seja negativo'); quer(!(d.outros > 0) || t('outros_desc'), 'outros_desc', 'descrição dos outros descontos');
  const dot = ['unidade', 'funcional', 'elemento', 'fonte'].find(k => !t(k)); quer(!dot, dot, 'dotação completa');
  quer(!sem.length, 'ck' + sem[0], `resposta em ${sem.length} ${sem.length === 1 ? 'item' : 'itens'} da verificação`);
  if (!PAR_MANIF[d.manif]) quer(false, 'manif', 'manifestação'); else quer(!(nao.length && d.manif === 'F'), 'manif', `manifestação com ressalvas ou contrária, porque há ${nao.length === 1 ? '1 item' : nao.length + ' itens'} com "Não"`);
  quer(parAssinantes().some(a => a.id === d.assinante), 'assinante', 'assinante'); quer(vinculado || (/^20\d\d-\d\d-\d\d$/.test(t('data')) && isoDe(...t('data').split('-').reverse()) && t('data') <= hojeISO()), 'data', 'data do documento, que exista e não seja futura');
  return f;
}

/* ---------- O documento: uma descrição só, usada pela prévia e pelo PDF ---------- */
const PAR_VAZIO = s => `\u0001${s}\u0002`; // dado que falta: aparece marcado na prévia e como linha no PDF
function parDadosDoc(a) { // emitido e cancelado leem só o documento fechado
  if (a.snap) return { ...a.snap, status: a.r.status };
  const m = parCfg.modelos || {}, d = a.d;
  return { d: { ...d, pendencias: d.manif === 'F' ? [] : parPendencias(d, a.id, a.r?.processo_id) }, ente: parCfg.ente || {}, itens: parItens(), assinante: parAssinantes().find(x => x.id === d.assinante), modelo: m.leis?.find(x => x.id === d.modelo) || m.leis?.[0] || {},
    textos: { intro: d.textos?.intro ?? m.intro, fatos: d.textos?.fatos ?? m.fatos, apos: d.textos?.apos ?? m.apos, manif: d.textos?.manif ?? m.manif?.[d.manif], ressalvas: m.ressalvas }, exercicio: (d.data || hojeISO()).slice(0, 4), status: 'rascunho' };
}
const PAR_MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const parExtenso = s => { const [a, m, d] = s.split('-'); return `${d} de ${PAR_MESES[m - 1]} de ${a}`; };
function parMontar(x) {
  const d = x.d, e = x.ente, ou = (v, r) => String(v ?? '').trim() || PAR_VAZIO(r), rs = v => 'R$ ' + NUM2.format(v || 0), man = PAR_MANIF[d.manif] || [];
  const marca = { municipio: `${e.nome}–${e.uf}`, municipioNome: e.nome, leiMunicipal: e.lei, orgao: ou(d.orgao, 'órgão requerente'), secretaria: ou(d.destino, 'secretaria de destino'), credor: ou(d.credor, 'credor'), cnpj: ou(parFmtDoc(d.doc), 'CNPJ'),
    contrato: ou(d.contrato, 'contrato'), processo: ou(d.procadm, 'processo'), notaFiscal: ou(d.nf, 'nota fiscal'), empenho: ou(d.empenho, 'empenho'), objeto: ou(d.objeto, 'objeto'), valorBruto: NUM2.format(d.bruto || 0), valorLiquido: NUM2.format(d.liquido || 0),
    leis: x.modelo?.leis, leisApos: x.modelo?.leisApos, manifestacao: man[1], criterio: man[2], ressalvas: x.textos.ressalvas };
  const troca = t => { for (let i = 0; i < 2; i++) t = String(t || '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => marca[k] ?? ''); return t.trim(); };
  const par = (t, sec, recuo = true) => troca(t).split(/\n+/).filter(Boolean).map(l => ({ t: 'p', sec, recuo, seg: [[l]] }));
  const num = x.numero ? `PARECER Nº ${String(x.numero).padStart(3, '0')}/${x.exercicio}` : `PARECER SEM NÚMERO (RASCUNHO)`, pct = k => d[k + '_modo'] === '%' && d[k + '_pct'] ? ` (${NUM2.format(d[k + '_pct'])}%)` : '';
  const N = s => [s, 1], outras = [['INSS', d.inss], ['Consignações', d.consig], ['Contribuição sindical', d.sindical], [`Outros descontos${d.outros_desc ? ` (${d.outros_desc})` : ''}`, d.outros]].filter(o => o[1] > 0);
  const manif = par(x.textos.manif, 'manif'); manif.forEach((b, i) => b.recuo = i === 0);
  return [
    { t: 'cab', linhas: [[e.estado, 1], [e.prefeitura, 1], ['CNPJ Nº ' + (e.cnpj || ''), 1], [e.setor, 1], [e.endereco, 0]] },
    { t: 'faixa', txt: `PARECER DO CONTROLE INTERNO NO PROCESSO DE DESPESA — ${num}` },
    { t: 'solto', linhas: ['À', ou(d.destino, 'secretaria de destino'), 'Nesta.'] },
    { t: 'quadro', sec: 'ident', linhas: [
      [[4, [N('ASSUNTO: '), ['Análise do Processo Administrativo referente ao contrato nº '], N(ou(d.contrato, 'contrato'))]]],
      [[1, [N('PROCESSO')]], [1, [[d.procadm || '-']]], [1, [N('VALOR BRUTO')]], [1, [[rs(d.bruto)]]]],
      [[1, [N('RETENÇÃO DE ISS' + pct('iss'))]], [1, [[rs(d.iss)]]], [1, [N('RETENÇÃO DE IMPOSTO DE RENDA SOBRE BENS E SERVIÇOS (IN 1234/2012)' + pct('irrf'))]], [1, [[rs(d.irrf)]]]],
      ...(outras.length ? [[[1, [N('OUTRAS RETENÇÕES:')]], [3, outras.flatMap(([r, v], i) => [[(i ? '; ' : '') + `${r}: ${rs(v)}`]])]]] : []),
      [[1, [N('VALOR LÍQUIDO')]], [1, [[rs(d.liquido)]]], [1, [N('CREDOR:')]], [1, [[ou(d.credor, 'credor')]]]],
      [[1, [N('CNPJ:')]], [3, [[ou(parFmtDoc(d.doc), 'CNPJ')]]]], [[1, [N('EMPENHO:')]], [3, [[ou(d.empenho, 'empenho')]]]], [[1, [N('OBJETO:')]], [3, [[ou(d.objeto, 'objeto')]]]],
      [[1, [N('DADOS ORÇAMENTÁRIOS:')]], [3, [N('Unidade Orçamentária: '), [ou(d.unidade, 'unidade') + '\n'], N('Funcional Programática: '), [ou(d.funcional, 'funcional') + '\n'], N('Elemento de Despesa: '), [ou(d.elemento, 'elemento') + '\n'], N('Fonte de Recursos: '), [ou(d.fonte, 'fonte')]]]]] },
    { t: 'solto', linhas: ['Senhor Secretário,', 'Segue;'] }, { t: 'sub', txt: 'Requerente: ' + ou(d.orgao, 'órgão requerente') },
    ...par(x.textos.intro, 'textos'), { t: 'sub', txt: 'Dos Fatos' }, ...par(x.textos.fatos, 'textos'), { t: 'sub', txt: 'Da Análise dos Documentos Anexados' },
    { t: 'p', recuo: true, seg: [['Verifica-se nos autos os documentos que embasaram o processo de pagamento, ora analisado, conforme segue:']] },
    { t: 'check', sec: 'check', itens: x.itens.map((n, i) => [String(i + 1).padStart(2, '0'), n, d.check?.[i + 1] || '']) },
    ...par(x.textos.apos, 'textos'), { t: 'p', recuo: true, seg: [[`Este Órgão Municipal de Controle de ${e.nome}, emite Parecer, conforme segue:`]] }, { t: 'faixa', txt: 'PARECER', sec: 'manif' }, ...manif,
    ...(d.pendencias?.length ? [{ t: 'p', sec: 'manif', recuo: false, seg: [N(d.manif === 'C' ? 'Pendências: ' : 'Ressalvas: '), [d.pendencias.join('; ') + '.']] }] : []),
    ...(String(d.obs || '').trim() ? String(d.obs).trim().split(/\n+/).map((l, i) => ({ t: 'p', sec: 'manif', recuo: false, seg: i ? [[l]] : [N('Observação: '), [l]] })) : []),
    { t: 'fim', data: `${e.nome} - ${e.uf}, ${d.data || x.status === 'rascunho' ? parExtenso(d.data || hojeISO()) : ''}.`, linhas: [[ou(x.assinante?.nome, 'assinante'), 1], [x.assinante?.cargo || 'Controladoria Geral', 0], ...(x.assinante?.portaria ? [['Portaria nº ' + x.assinante.portaria, 0]] : []), [e.assina, 0]] },
  ];
}
const parTx = s => esc(s).replace(/\u0001(.*?)\u0002/g, '<mark>$1</mark>').replace(/\n/g, '<br>'), parSeg = seg => seg.map(([t, b]) => b ? `<b>${parTx(t)}</b>` : parTx(t)).join('');
function parHtml(x) {
  const selo = { rascunho: 'Rascunho', cancelado: 'Cancelado' }[x.status];
  return `<div class="a4">${selo ? `<i class="a4selo">${selo}</i>` : ''}` + parMontar(x).map(b => {
    const s = b.sec ? ` data-psec="${b.sec}"` : '';
    if (b.t === 'cab') return `<div class="a4cab">${b.linhas.map(([t, n]) => `<div>${n ? `<b>${esc(t)}</b>` : esc(t)}</div>`).join('')}</div>`;
    if (b.t === 'faixa') return `<div class="a4faixa"${s}>${parTx(b.txt)}</div>`;
    if (b.t === 'solto') return `<div class="a4solto">${b.linhas.map(l => `<div>${parTx(l)}</div>`).join('')}</div>`;
    if (b.t === 'sub') return `<p class="a4sub">${parTx(b.txt)}</p>`;
    if (b.t === 'p') return `<p class="${b.recuo ? 'rec' : ''}"${s}>${parSeg(b.seg)}</p>`;
    if (b.t === 'quadro') return `<table${s}><colgroup><col style="width:25%"><col style="width:21%"><col style="width:30%"><col style="width:24%"></colgroup>${b.linhas.map(l => `<tr>${l.map(([n, seg]) => `<td colspan="${n}">${parSeg(seg)}</td>`).join('')}</tr>`).join('')}</table>`;
    if (b.t === 'check') return `<table class="a4ck"${s}><colgroup><col style="width:6%"><col><col style="width:7.5%"><col style="width:7.5%"><col style="width:12%"></colgroup><thead><tr><th rowspan="2">Nº</th><th rowspan="2">DISCRIMINAÇÃO</th><th colspan="3">APRESENTADA</th></tr><tr><th>SIM</th><th>NÃO</th><th>NÃO SE APLICA</th></tr></thead>${b.itens.map(([n, t, r]) => `<tr><td class="c">${n}</td><td>${esc(t)}</td>${['S', 'N', 'A'].map(k => `<td class="c">${r === k ? 'X' : ''}</td>`).join('')}</tr>`).join('')}</table>`;
    return `<div class="a4fim"><p>${esc(b.data)}</p><div>${b.linhas.map(([t, n], i) => `<div${i ? '' : ' class="lin"'}>${n ? `<b>${parTx(t)}</b>` : parTx(t)}</div>`).join('')}</div></div>`;
  }).join('') + '</div>';
}
// PDF em A4, com texto de verdade (dá para buscar e copiar)
function parPdf(x) {
  const doc = new window.jspdf.jsPDF({ unit: 'mm', format: 'a4' }), X = 25, W = 165, Y0 = 18, YF = 279, LH = .44; let y = Y0;
  doc.setProperties({ title: x.numero ? `Parecer nº ${String(x.numero).padStart(3, '0')}/${x.exercicio}` : 'Parecer (rascunho)', author: x.ente.setor || '' }); doc.setDrawColor(0); doc.setLineWidth(.25);
  const limpa = s => String(s).replace(/\u0001.*?\u0002/g, '__________'), fonte = (b, t) => { doc.setFont('helvetica', b ? 'bold' : 'normal'); doc.setFontSize(t); };
  // Quebra trechos (normais e em negrito) em linhas de palavras
  const quebrar = (seg, w, tam, recuo = 0) => {
    const linhas = [[]]; let u = recuo; fonte(0, tam); const esp = doc.getTextWidth(' ');
    for (const [t, b] of seg) limpa(t).split(/(\n| +)/).forEach(p => {
      if (!p) return; if (p === '\n') { linhas.at(-1).fim = true; linhas.push([]); u = 0; return; } const L = linhas.at(-1); if (/^ +$/.test(p)) { if (L.length) L.at(-1).esp = true; return; }
      fonte(b, tam);
      while (doc.getTextWidth(p) > w) { let n = p.length; while (n > 1 && doc.getTextWidth(p.slice(0, n)) > w) n--; if (linhas.at(-1).length) linhas.push([]); linhas.at(-1).push({ p: p.slice(0, n), b, l: doc.getTextWidth(p.slice(0, n)), esp: false }); linhas.push([]); u = 0; p = p.slice(n); }
      const l = doc.getTextWidth(p), ant = linhas.at(-1).at(-1), e = ant?.esp ? esp : 0;
      if (linhas.at(-1).length && u + e + l > w) { linhas.push([]); u = 0; linhas.at(-1).push({ p, b, l, esp: false }); u = l; } else { linhas.at(-1).push({ p, b, l, esp: false }); u += e + l; }
    });
    linhas.at(-1).fim = true; linhas.esp = esp; return linhas;
  };
  const escrever = (linhas, x0, y0, w, tam, { al = 'e', recuo = 0 } = {}) => linhas.forEach((L, i) => {
    const r = i ? 0 : recuo, vaos = L.filter((p, k) => p.esp && k < L.length - 1).length, larg = L.reduce((s, p) => s + p.l, 0), e = al === 'j' && !L.fim && vaos ? (w - r - larg) / vaos : linhas.esp; let px = x0 + r + (al === 'c' ? (w - larg - vaos * linhas.esp) / 2 : al === 'd' ? w - larg - vaos * linhas.esp : 0);
    L.forEach((p, k) => { fonte(p.b, tam); doc.text(p.p, px, y0 + tam * .33 + i * tam * LH); px += p.l + (p.esp && k < L.length - 1 ? e : 0); });
  });
  const cabe = h => { if (y + h > YF) { doc.addPage(); y = Y0; return true; } return false; };
  // Parágrafo: passa de uma página para outra, sem deixar uma linha sozinha
  const texto = (seg, { tam = 11, al = 'j', recuo = 0, depois = 2.4 } = {}) => {
    let L = quebrar(seg, W, tam, recuo), h = tam * LH, r = recuo;
    while (L.length) { let n = Math.floor((YF - y) / h); if (n >= L.length) n = L.length; else { if (L.length - n < 2) n--; if (n < 2) { doc.addPage(); y = Y0; continue; } } const parte = L.slice(0, n); parte.esp = L.esp; escrever(parte, X, y, W, tam, { al, recuo: r }); y += n * h; const resto = L.slice(n); resto.esp = L.esp; L = resto; r = 0; if (L.length) { doc.addPage(); y = Y0; } }
    y += depois;
  };
  const linhaTab = (cels, tam, pad = 1.3) => { // [{ w, seg, al }]
    const q = cels.map(c => quebrar(c.seg, c.w - 2 * pad - .4, tam)), max = Math.max(...q.map(l => l.length)), lh = tam * LH, h = max * lh + 2 * pad;
    if (h > YF - Y0) return { nova: false, desenha() { // maior que uma página: continua na seguinte, com as mesmas colunas
      for (let i = 0; i < max;) {
        const n = Math.min(Math.floor((YF - y - 2 * pad) / lh), max - i); if (n < 3 && n < max - i) { doc.addPage(); y = Y0; continue; }
        let cx = X; cels.forEach((c, k) => { doc.rect(cx, y, c.w, n * lh + 2 * pad); const parte = q[k].slice(i, i + n); parte.esp = q[k].esp; escrever(parte, cx + pad + .2, y + pad, c.w - 2 * pad - .4, tam, { al: c.al }); cx += c.w; });
        y += n * lh + 2 * pad; i += n; if (i < max) { doc.addPage(); y = Y0; }
      }
    } };
    let cx = X; const nova = cabe(h);
    return { nova, desenha() { cels.forEach((c, i) => { doc.rect(cx, y, c.w, h); escrever(q[i], cx + pad + .2, y + pad + (c.meio ? (h - 2 * pad - q[i].length * tam * LH) / 2 : 0), c.w - 2 * pad - .4, tam, { al: c.al }); cx += c.w; }); y += h; } };
  };
  const COL = [.25, .21, .30, .24].map(p => p * W);
  for (const b of parMontar(x)) {
    if (b.t === 'cab') { b.linhas.forEach(([t, n]) => { texto([[t, n]], { al: 'c', depois: 0 }); }); y += 3.5; }
    else if (b.t === 'faixa') { linhaTab([{ w: W, seg: [[b.txt, 1]], al: 'c' }], 11, 1.6).desenha(); y += 3; }
    else if (b.t === 'solto') { b.linhas.forEach(l => texto([[l]], { al: 'e', depois: 0 })); y += 3; }
    else if (b.t === 'sub') { cabe(16); texto([[b.txt, 1]], { al: 'e', depois: 1.6 }); }
    else if (b.t === 'p') texto(b.seg, { recuo: b.recuo ? 10 : 0 });
    else if (b.t === 'quadro') { for (const l of b.linhas) { let i = 0; linhaTab(l.map(([n, seg]) => { const w = COL.slice(i, i + n).reduce((a, c) => a + c, 0); i += n; return { w, seg }; }), 10.5).desenha(); } y += 3.5; }
    else if (b.t === 'check') {
      const c = [10, W - 10 - 12 - 12 - 19, 12, 12, 19], cab = () => { const h1 = 5.6, h2 = 8.6; let cx = X; const cel = (t, w, yy, h) => { doc.rect(cx, yy, w, h); const q = quebrar([[t, 1]], w - 1, 8.5); escrever(q, cx + .5, yy + (h - q.length * 8.5 * LH) / 2, w - 1, 8.5, { al: 'c' }); }; cel('Nº', c[0], y, h1 + h2); cx += c[0]; cel('DISCRIMINAÇÃO', c[1], y, h1 + h2); cx += c[1]; cel('APRESENTADA', c[2] + c[3] + c[4], y, h1); for (const [t, w] of [['SIM', c[2]], ['NÃO', c[3]], ['NÃO SE APLICA', c[4]]]) { cel(t, w, y + h1, h2); cx += w; } y += h1 + h2; };
      cabe(30); cab();
      for (const [n, t, r] of b.itens) { const l = linhaTab([{ w: c[0], seg: [[n]], al: 'c', meio: 1 }, { w: c[1], seg: [[t]], meio: 1 }, ...['S', 'N', 'A'].map((k, i) => ({ w: c[2 + i], seg: [[r === k ? 'X' : '']], al: 'c', meio: 1 }))], 9.5, 1); if (l.nova) cab(); l.desenha(); } y += 3;
    } else { cabe(46); y += 2; texto([[b.data]], { al: 'd', depois: 16 }); doc.line(X + W / 2 - 52, y, X + W / 2 + 52, y); y += 1.2; b.linhas.forEach(([t, n]) => texto([[t, n]], { al: 'c', depois: 0 })); }
  }
  const n = doc.getNumberOfPages(), selo = { rascunho: 'RASCUNHO', cancelado: 'CANCELADO' }[x.status];
  for (let i = 1; i <= n; i++) { doc.setPage(i); if (selo) { doc.saveGraphicsState(); doc.setGState(new doc.GState({ opacity: .1 })); fonte(1, 84); doc.setTextColor(0); doc.text(selo, 105, 165, { align: 'center', angle: 50 }); doc.restoreGraphicsState(); } fonte(0, 8); doc.setTextColor(90); doc.text(`Página ${i} de ${n}`, X + W, 289, { align: 'right' }); doc.setTextColor(0); }
  return doc;
}
async function parBaixar(a) {
  try { await carregarJsPdf(); } catch (e) { toast(msgErro(e), 4000); return; }
  if (a.r && a.r.status !== 'rascunho' && !a.snap) { a.snap = await parSnap(a.r.id); if (!a.snap) { toast('Não foi possível abrir o documento.', 4000); return; } }
  const x = parDadosDoc(a), nome = `Parecer ${x.numero ? parNome(x).replace('/', '-') : 'rascunho'} - ${(x.d.credor || 'sem credor').replace(/[\\/:*?"<>|]/g, '')}.pdf`, blob = parPdf(x).output('blob');
  if (await entregarArquivo(blob, nome, new File([blob], nome, { type: 'application/pdf' })) === 'baixou') toast('PDF baixado: ' + nome);
}
async function parSnap(id) { const { data, error } = await sb.from('pareceres').select('id, snapshot').eq('id', id); return error ? null : data[0]?.snapshot; }

/* ---------- Lista ---------- */
const parAno = r => String(r.exercicio || dataLocal(r.criado_em).slice(0, 4)), parAFazer = () => [...processos.values()].filter(p => ['sem', 'mudou', 'voltou'].includes(parFalta(p)) && p.leitura === 'ok').sort((a, b) => a.status_em.localeCompare(b.status_em));
function parSelo() { const n = parAba() ? parAFazer().length : 0; $('navPar').textContent = n || ''; $('navPar').hidden = !n; }
function renderPareceres() {
  if (parAb) { $('parListaBox').hidden = true; $('parEd').hidden = false; $('hTitulo').textContent = parTitulo(); if ($('parLiq')) parAtualizar(); return; }
  $('parListaBox').hidden = false; $('parEd').hidden = true; $('hTitulo').textContent = TITULOS.pareceres;
  const fazer = parAFazer(), todos = [...pareceres.values()], conta = s => todos.filter(r => r.status === s).length;
  if (!parF.aba && carga === 'ok') parF.aba = fazer.length ? 'fazer' : 'emitido';
  const ABAS = [['fazer', 'A fazer', fazer.length], ['rascunho', 'Rascunhos', conta('rascunho')], ['emitido', 'Emitidos', conta('emitido')], ['cancelado', 'Cancelados', conta('cancelado')]];
  porHtml($('parAbas'), carga === 'ok' ? ABAS.map(([k, t, n]) => `<button data-paba="${k}" class="${parF.aba === k ? 'on' : ''}" aria-pressed="${parF.aba === k}">${t} <small>${n}</small></button>`).join('') : '');
  const anos = [...new Set(todos.map(parAno))].sort().reverse(), op = (v, t, s) => `<option value="${v}"${s === v ? ' selected' : ''}>${t}</option>`;
  $('parFiltros').hidden = parF.aba === 'fazer'; $('parAno').hidden = anos.length < 2;
  porHtml($('parAno'), op('', 'Todos os anos', parF.ano) + anos.map(a => op(a, a, parF.ano)).join('')); porHtml($('parManif'), op('', 'Qualquer manifestação', parF.manif) + Object.entries(PAR_MANIF).map(([k, m]) => op(k, m[0], parF.manif)).join(''));
  const box = $('parLista'); if (carga !== 'ok') { porHtml(box, semCarga()); return; }
  if (parF.aba === 'fazer') {
    porHtml(box, !fazer.length ? '<div class="vazio">Nenhum processo esperando parecer.</div>' : pc
      ? `<table class="tproc"><thead><tr><th>Credor</th><th class="num">Valor</th><th>No Controle</th><th><span class="sr">Ações</span></th></tr></thead><tbody>${fazer.slice(0, parMais).map(p => `<tr data-pproc="${p.id}"><td class="cred"><button type="button" class="abrir t1" data-parecer="${p.id}">${esc(p.credor)}</button><div class="sub">${refHtml(p)}</div>${parAvisosProc(p)}</td><td class="num">${fmt(montante(p))}</td><td class="nw">${diasHtml(p)}</td><td class="acts"><button type="button" class="passo vai" data-parecer="${p.id}">${PAR_PASSO[parFalta(p)][1]}</button></td></tr>`).join('')}</tbody></table>`
      : fazer.slice(0, parMais).map(p => `<div class="proc" data-pproc="${p.id}"><div class="t"><button type="button" class="abrir" data-parecer="${p.id}">${esc(p.credor)}</button><span>${fmt(montante(p))}</span></div>${parAvisosProc(p)}<div class="pe"><div class="d">${refHtml(p)}, ${diasHtml(p)}</div><span class="ps"><button type="button" class="passo vai" data-parecer="${p.id}">${PAR_PASSO[parFalta(p)][1]}</button></span></div></div>`).join(''));
    if (fazer.length > parMais) box.insertAdjacentHTML('beforeend', `<div class="row mt"><button class="btn sec" data-pmais>Mostrar mais</button></div>`), box._html = null;
    return;
  }
  const b = paraBusca(parF.busca), vis = todos.filter(r => r.status === parF.aba && (!parF.ano || parAno(r) === parF.ano) && (!parF.manif || r.d.manif === parF.manif)
    && (!b || paraBusca([r.numero && parNome(r), r.d.credor, r.d.contrato, r.d.orgao, r.d.nf, r.d.empenho, r.d.objeto, parFmtDoc(r.d.doc)].join(' ')).includes(b))).sort((x, y) => (y.exercicio || 9999) - (x.exercicio || 9999) || (y.numero || 0) - (x.numero || 0) || y.criado_em.localeCompare(x.criado_em));
  const cor = r => r.d.manif === 'C' ? 'ruim' : r.d.manif === 'R' ? 'aten' : '', sit = r => r.status === 'rascunho' ? `Alterado por ${esc(r.alterado_por_nome || '?')} em ${dataCurta(r.alterado_em)}` : r.status === 'cancelado' ? `Cancelado: ${esc(r.motivo)}` : '';
  const tit = r => r.numero ? parNome(r) : 'Rascunho', sub = r => [r.d.contrato && 'Contrato ' + r.d.contrato, r.d.nf && 'NF ' + r.d.nf, !r.vinculado && 'avulso'].filter(Boolean).map(esc).join(', ');
  porHtml(box, (!vis.length ? `<div class="vazio">${parF.busca || parF.ano || parF.manif ? 'Nenhum parecer neste filtro.' : { rascunho: 'Nenhum rascunho.', emitido: 'Nenhum parecer emitido.', cancelado: 'Nenhum parecer cancelado.' }[parF.aba]}</div>` : pc
    ? `<table class="tproc"><thead><tr><th>Nº</th><th>Credor</th><th>Órgão</th><th>Data</th><th class="num">Valor bruto</th><th>Manifestação</th></tr></thead><tbody>${vis.slice(0, parMais).map(r => `<tr data-pabrir="${r.id}"><td class="nw"><button type="button" class="abrir t1" data-pabrir="${r.id}">${tit(r)}</button></td><td class="cred">${esc(r.d.credor || '(sem credor)')}<div class="sub">${sub(r)}</div>${sit(r) ? `<div class="sub">${sit(r)}</div>` : ''}</td><td class="mut">${esc(r.d.orgao || '')}</td><td class="nw">${dataDia(r.d.data || '') || dataCurta(r.criado_em)}</td><td class="num">${fmt(r.d.bruto || 0)}</td><td class="${cor(r)}">${PAR_MANIF[r.d.manif]?.[0] || ''}</td></tr>`).join('')}</tbody></table>`
    : vis.slice(0, parMais).map(r => `<div class="proc" data-pabrir="${r.id}"><div class="t"><button type="button" class="abrir" data-pabrir="${r.id}">${esc(r.d.credor || '(sem credor)')}</button><span>${fmt(r.d.bruto || 0)}</span></div><div class="linha2"><b>${tit(r)}</b><span class="${cor(r)}">${PAR_MANIF[r.d.manif]?.[0] || ''}</span><span>${dataDia(r.d.data || '') || dataCurta(r.criado_em)}</span></div><div class="d">${sub(r)}</div>${sit(r) ? `<div class="d">${sit(r)}</div>` : ''}</div>`).join(''))
    + (vis.length > parMais ? '<div class="row mt"><button class="btn sec" data-pmais>Mostrar mais</button></div>' : '') + '<p class="parpe"><button class="link" data-passn>Assinantes e numeração</button></p>');
}
const PAR_REFAZER = { mudou: 'O processo mudou depois do parecer. Cancele o parecer e faça outro.', voltou: 'O processo voltou da correção depois do parecer. Cancele o parecer e faça outro.' };
const parAvisosProc = p => { const m = PAR_REFAZER[parFalta(p)]; return (m ? `<div class="aviso">${m}</div>` : '') + avisosHtml(p, false); };

/* ---------- Editor ---------- */
const parTitulo = () => !parAb?.r?.numero ? (parAb?.id ? 'Rascunho de parecer' : 'Novo parecer avulso') : `Parecer nº ${parNome(parAb.r)}`;
const parRasc = () => !parAb?.r || parAb.r.status === 'rascunho', parEdita = () => parRasc() && parPode();
const parProc = () => parAb?.r?.processo_id && processos.get(parAb.r.processo_id);
const parSujo = () => !!parAb && parEdita() && JSON.stringify(parLimpo(parAb.d)) !== parAb.salvo;
const parLimpo = d => { const o = {}; for (const k of Object.keys(d).sort()) { const v = d[k]; if (v == null || v === '' || k === 'liquido' || (PAR_NUM.includes(k) && v === 0)) continue; o[k] = v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(x => x[1] != null && x[1] !== '').sort(([a], [b]) => a.localeCompare(b, 'en', { numeric: true }))) : v; if (o[k] && typeof o[k] === 'object' && !Object.keys(o[k]).length) delete o[k]; } return o; };
// Fechar ou trocar de parecer com algo digitado: pergunta antes
async function parSair() { if (parSujo() && !await confirmar('Descartar o que você digitou?', 'As alterações deste parecer não foram salvas.', 'Descartar', true)) return false; parAb = null; $('parEd').innerHTML = ''; return true; }
async function parFechar() { if (await parSair()) { renderPareceres(); renderAcao(); document.body.classList.remove('combarra'); $('rolagem').scrollTo(0, 0); } }
function parPor(r, resto = {}) { const d = parContas({ check: {}, iss_modo: 'R$', irrf_modo: 'R$', ...parCopia(r.d) }); parAb = { ver: matchMedia('(min-width:1200px)').matches, hist: [], conferiu: false, errosDig: {}, ...resto, id: r.id, r, d, salvo: '' }; parAb.pend = parEdita() && parAuto(parAb, !!resto.revisa); parAb.revisa = false; parAb.salvo = JSON.stringify(parLimpo(d)); }
async function parAbrir(id, nota = '') {
  const r = pareceres.get(id); if (!r) return;
  parPor(r, { nota, revisa: true }); if (parAb.autoN) parAb.nota = [nota, `O app respondeu ${plu(parAb.autoN, 'item', 'itens')} da verificação com o que está em Certidões e Contratos. Confira com os documentos.`].filter(Boolean).join(' '); parDesenhar(); renderAcao(); $('rolagem').scrollTo(0, 0); parHist(id);
  if (r.status !== 'rascunho') { const s = await parSnap(id); if (parAb?.id === id) { parAb.snap = s; parPrevia(); if (!s) parErro('Não foi possível abrir o documento. Verifique a internet.'); } }
}
async function parHist(id) { const { data } = await sb.from('par_historico').select('*').eq('parecer_id', id).order('id'); if (data && parAb?.id === id) { parAb.hist = data; $('parHist').innerHTML = parHistHtml(); } }
const parHistHtml = () => parAb.hist.length ? `<details><summary>Histórico</summary><ul class="hist">${parAb.hist.map(h => `<li>${dataHora(h.em)}: ${esc(h.o_que)} (${esc(h.por_nome || '?')})${h.obs && h.o_que !== 'Rascunho alterado' ? `<br><i>${esc(h.obs)}</i>` : ''}</li>`).join('')}</ul></details>` : '';
async function parNovo(de = null) {
  if (!await parSair()) return;
  const d = de ? parCopia(de.d) : { ...parSugerir('', '').d, manif: 'F' };
  if (de) { for (const k of ['nf', 'empenho', 'data', ...PAR_NUM, 'iss_pct', 'irrf_pct', 'liquido', 'outros_desc', 'obs']) delete d[k]; d.origem = `Copiado do parecer nº ${parNome(de)}`; if (!parAssinantes().some(a => a.id === d.assinante)) delete d.assinante; }
  else d.check = Object.fromEntries(parItens().map((_, i) => [i + 1, 'S']));
  d.data = hojeISO();
  parAb = { id: null, r: null, d: parContas({ iss_modo: 'R$', irrf_modo: 'R$', check: {}, ...d }), hist: [], conferiu: false, errosDig: {}, ver: matchMedia('(min-width:1200px)').matches, nota: de ? `${d.origem}. Nota, empenho, valores e data ficaram em branco.` : '' };
  parAb.salvo = JSON.stringify(parLimpo(parAb.d)); irPara('pareceres'); parDesenhar(); renderAcao();
}
function parCampo(k, rot, { cls = '', dica = '', area = 0, lista = '', modo = '', ph = '' } = {}) {
  const v = PAR_NUM.includes(k) ? (parAb.d[k] ? fmtIn(parAb.d[k]) : '') : k === 'doc' ? parFmtDoc(parAb.d.doc) : parAb.d[k] || '', at = `id="par_${k}" data-pk="${k}" ${parEdita() ? '' : 'disabled'} ${dica ? `aria-describedby="par_${k}_d"` : ''}`;
  return `<div class="${cls}"><label for="par_${k}">${rot}</label>${area ? `<textarea rows="${area}" ${at}>${esc(v)}</textarea>` : `<input type="${k === 'data' ? 'date' : 'text'}" ${at} ${lista ? `list="${lista}"` : ''} ${modo ? `inputmode="${modo}"` : ''} ${ph ? `placeholder="${ph}"` : ''} autocomplete="off" value="${esc(v)}">`}${dica ? `<div class="dica-campo" id="par_${k}_d">${dica}</div>` : ''}</div>`;
}
const parRet = (k, rot) => `<div><label for="par_${k}">${rot}</label><div class="parret"><select data-pmodo="${k}" aria-label="${rot} em reais ou porcentagem" ${parEdita() ? '' : 'disabled'}><option${parAb.d[k + '_modo'] !== '%' ? ' selected' : ''}>R$</option><option${parAb.d[k + '_modo'] === '%' ? ' selected' : ''}>%</option></select><input type="text" inputmode="decimal" id="par_${k}" data-pk="${k}" ${parEdita() ? '' : 'disabled'} placeholder="0,00" value="${parAb.d[k + '_modo'] === '%' ? fmtIn(parAb.d[k + '_pct']) : parAb.d[k] ? fmtIn(parAb.d[k]) : ''}"></div><div class="dica-campo" id="par_${k}_c"></div></div>`;
// O que o módulo Certidões sabe sobre o item. É só uma anotação: quem responde é a pessoa
function parDicaItem(i) {
  const m = PAR_CERT[i]; if (!m || !parEdita() || !parAb.d.credor) return '';
  const c = (indiceCert().get(norm(parAb.d.credor)) || []).find(x => x.tipo === m[0]); if (!c) return m[1] ? '' : '<span>Sem certidão cadastrada</span>';
  if (m[1]) return `<span>${c.validacao ? 'Validação guardada' : 'Sem validação guardada'}</span>`;
  const s = stCert(c); return `<span class="${s === 'vencida' ? 'ruim' : s === 'vence' ? 'aten' : ''}">${s === 'vencida' ? 'Venceu em' : 'Válida até'} ${dataDia(c.validade)}</span>`;
}
function parItemHtml(n, i) { const v = parAb.d.check?.[i]; return `<li id="par_ck${i}" class="${v ? '' : 'falta'}" data-pit="${i}" role="radiogroup" aria-labelledby="pckt${i}"><span class="pn">${String(i).padStart(2, '0')}</span><span class="pt"><span id="pckt${i}">${esc(n)}</span><small>${parDicaItem(i)}</small></span><span class="parops">${PAR_RESP.map(([k, t]) => `<label class="parop r${k}"><input type="radio" name="pck${i}" value="${k}" ${v === k ? 'checked' : ''} ${parEdita() ? '' : 'disabled'}><span>${t}</span></label>`).join('')}</span></li>`; }
function parTextosHtml() {
  const a = parAb, m = parCfg.modelos || {}, ed = parEdita();
  return `<label for="par_modelo">Regime legal</label><select id="par_modelo" data-pk="modelo" ${ed ? '' : 'disabled'}>${(m.leis || []).map(l => `<option value="${l.id}"${l.id === a.d.modelo ? ' selected' : ''}>${esc(l.nome)}</option>`).join('')}</select><ul class="partxs">` + PAR_TEXTOS.map(([k, t]) => {
    const meu = a.d.textos?.[k], padrao = k === 'manif' ? m.manif?.[a.d.manif] : m[k], aberto = a.txt === k;
    return `<li><div class="partxt"><b>${t}</b><span class="muted">${meu != null ? 'Alterado neste parecer' : 'Segue o modelo'}</span>${ed ? `<button class="lnk" data-ptx="${k}">${aberto ? 'Concluir' : 'Editar'}</button>${meu != null ? `<button class="lnk" data-ptxr="${k}">Restaurar o modelo</button>` : ''}` : ''}</div>${aberto ? `<textarea rows="8" data-ptxa="${k}" aria-label="${t}">${esc(meu ?? padrao ?? '')}</textarea><div class="dica-campo">Os trechos entre chaves, como {{credor}}, são trocados pelos dados do parecer.</div>` : ''}${k === 'manif' && /^\[RASCUNHO/.test(meu ?? padrao ?? '') && !a.snap ? '<div class="aviso am">Este texto ainda é um rascunho e espera a revisão do Controle Interno. Edite antes de emitir.</div>' : ''}</li>`;
  }).join('') + '</ul>';
}
function parDesenhar() {
  const a = parAb; if (!a) return; const d = a.d, r = a.r, ed = parEdita(), p = parProc(), vinc = !!r?.vinculado, ro = $('rolagem').scrollTop, foco = document.activeElement?.id;
  const trav = vinc && r.base ? PAR_TRAVADOS : [], solto = k => !trav.includes(k), ass = parAssinantes();
  const bt = (at, t, cls = 'sec') => `<button class="btn ${cls} peq" ${at}>${t}</button>`;
  const topo = `<div class="partopo"><button class="lnk" data-pvoltar>${ic('ant')}Pareceres</button><span class="paracoes">
      ${r?.status === 'emitido' && p && ['controle', 'controle_corrigido'].includes(p.status) && !parFalta(p) && podeMexer(p) ? bt(`data-ppag="${p.id}"`, 'Enviar para pagamento', '') : ''}
      ${ed ? bt('data-pver aria-pressed="' + a.ver + '"', a.ver ? 'Ocultar documento' : 'Ver documento') : ''}${bt('data-ppdf', 'PDF')}
      ${!parRasc() && !vinc && parPode() ? bt('data-pbase', 'Usar como base') : ''}${r?.status === 'emitido' && parPode() ? bt('data-pcanc', 'Cancelar parecer', 'per') : ''}${r?.status === 'rascunho' && souAdmin() ? bt('data-pexc', 'Excluir rascunho', 'per') : ''}</span></div>
    <div id="parErro" class="aviso" role="alert"></div><div id="parProcMudou"></div>
    ${r?.status === 'emitido' && p && PAR_REFAZER[parFalta(p)] ? `<p class="aviso">${PAR_REFAZER[parFalta(p)]}</p>` : ''}${r?.status === 'cancelado' ? `<p class="parnota"><b class="ruim">Cancelado</b> por ${esc(r.alterado_por_nome || '?')} em ${dataHora(r.alterado_em)}: ${esc(r.motivo)}</p>` : ''}${r?.status === 'emitido' ? `<p class="parnota muted">Emitido por ${esc(r.emitido_por_nome || '?')} em ${dataHora(r.emitido_em)}.${p ? ` <button class="link" data-pirproc="${p.id}">Abrir o processo</button>` : ''}${r.justificativa ? ` Nota fiscal repetida: ${esc(r.justificativa)}` : ''}</p>` : ''}`;
  if (!parRasc()) { // emitido ou cancelado: só o documento fechado, na largura de leitura
    $('parEd').innerHTML = topo + `<div class="parcorpo ver so"><aside class="parver" id="parVer" aria-label="Documento"></aside></div><div id="parHist" class="parhist">${parHistHtml()}</div>`;
    a.ver = true; document.body.classList.remove('combarra'); renderPareceres(); parPrevia(); $('rolagem').scrollTop = ro; return;
  }
  $('parEd').innerHTML = topo + `
    ${a.nota && ed ? `<p class="parnota muted">${esc(a.nota)}</p>` : ''}
    <div class="parcorpo${a.ver ? ' ver' : ''}"><div class="parform">
    ${trav.length ? `<section data-sec="ident"><h2 class="ajh">Do processo${p ? `<button class="lnk" data-pirproc="${p.id}">Abrir o processo</button>` : ''}</h2><dl class="partrav">${trav.map(k => `<div><dt>${PAR_ROT[k]}</dt><dd>${PAR_NUM.includes(k) && (d[k] || k !== 'bruto') ? fmt(d[k] || 0) : d[k] ? esc(d[k]) : '<span class="ruim">em branco no processo</span>'}</dd></div>`).join('')}</dl>${ed && p ? avisosHtml(p, false) : ''}</section>` : ''}
    <section data-sec="ident"><h2 class="ajh">Identificação</h2><div class="pargr">
      ${solto('credor') ? parCampo('credor', 'Credor', { cls: 'g2x', lista: 'listaCredores' }) : ''}${solto('contrato') ? parCampo('contrato', 'Contrato', { ph: '010/2026-SEMAD', lista: 'parContratos' }) : ''}${parCampo('doc', 'CNPJ ou CPF do credor', { modo: 'numeric' })}${parCampo('nf', 'Nota fiscal')}
      ${solto('empenho') ? parCampo('empenho', 'Empenho') : ''}${parCampo('empenho_valor', 'Valor do empenho (R$)', { modo: 'decimal', ph: '0,00', dica: '<span id="parEmp"></span>' })}${parCampo('procadm', 'Processo administrativo')}${parCampo('orgao', 'Órgão requerente', { cls: 'g2x', lista: 'parOrgaos' })}${parCampo('destino', 'Secretaria de destino', { cls: 'g2x' })}${parCampo('objeto', 'Objeto', { cls: 'gt', area: 3 })}</div></section>
    <section data-sec="ident"><h2 class="ajh">Valores</h2><div class="pargr">${solto('bruto') ? parCampo('bruto', 'Valor bruto (R$)', { modo: 'decimal', ph: '0,00' }) : ''}${solto('iss') ? parRet('iss', 'ISS') : ''}${solto('irrf') ? parRet('irrf', 'IRRF') : ''}</div>
      <details class="parmais" ${['inss', 'consig', 'sindical', 'outros'].some(k => d[k] > 0) ? 'open' : ''}><summary>Outras retenções</summary><div class="pargr">${parCampo('inss', 'INSS (R$)', { modo: 'decimal', ph: '0,00' })}${parCampo('consig', 'Consignações (R$)', { modo: 'decimal', ph: '0,00' })}${parCampo('sindical', 'Contribuição sindical (R$)', { modo: 'decimal', ph: '0,00' })}${parCampo('outros', 'Outros descontos (R$)', { modo: 'decimal', ph: '0,00' })}${parCampo('outros_desc', 'Descrição dos outros descontos', { cls: 'g2x' })}</div></details>
      <p class="parliq">Valor líquido <b id="parLiq"></b></p></section>
    <section data-sec="ident"><h2 class="ajh">Dotação orçamentária</h2><div class="pargr">${parCampo('unidade', 'Unidade orçamentária', { cls: 'g2x' })}${parCampo('funcional', 'Funcional programática')}${parCampo('elemento', 'Elemento de despesa')}${parCampo('fonte', 'Fonte de recursos', { cls: 'g2x' })}</div></section>
    <section data-sec="check"><h2 class="ajh">Documentos do processo <span class="muted" id="parCkn"></span></h2>${ed ? `<p class="muted parckd">${pc ? 'Com o item em foco, use as teclas S, N ou A. ' : ''}O app já responde o que encontra em Certidões e Contratos; você confere e pode mudar.</p>` : ''}<ol class="parck">${(a.snap?.itens || parItens()).map((n, i) => parItemHtml(n, i + 1)).join('')}</ol>
      ${vinc && ed ? `<label class="check parconf" id="par_conferiu"><input type="checkbox" id="parConf" ${a.conferiu ? 'checked' : ''}> <span>Conferi cada item com os documentos do processo. O que falta, mesmo justificado, não está marcado como "Sim".</span></label>` : ''}</section>
    <section data-sec="textos"><h2 class="ajh">Textos</h2><div id="parTextos">${parTextosHtml()}</div></section>
    <section data-sec="manif"><h2 class="ajh">Manifestação e assinatura</h2><div class="parman" id="par_manif" role="radiogroup" aria-label="Manifestação">${Object.entries(PAR_MANIF).map(([k, m]) => `<label class="check"><input type="radio" name="parman" value="${k}" ${d.manif === k ? 'checked' : ''} ${ed ? '' : 'disabled'}><span>${m[0]}<small>Critério: ${m[3].toLowerCase()}</small></span></label>`).join('')}</div><div class="aviso" id="parManAv"></div>
      <div class="pargr">${vinc && ed ? '' : parCampo('data', 'Data do documento')}<div class="g2x"><label for="par_assinante">Assinante</label><select id="par_assinante" data-pk="assinante" ${ed ? '' : 'disabled'}>${a.snap ? `<option>${esc(a.snap.assinante?.nome || '')}</option>` : `<option value="">Escolha…</option>${ass.map(x => `<option value="${esc(x.id)}"${x.id === d.assinante ? ' selected' : ''}>${esc(x.nome)}</option>`).join('')}`}</select>${ed ? `<div class="dica-campo">${vinc ? 'A data será a da emissão. ' : ''}<button class="link" data-passn>Cadastrar assinante</button></div>` : ''}</div>${parCampo('obs', 'Observação', { cls: 'gt', area: 3 })}</div></section>
    <div id="parHist" class="parhist">${parHistHtml()}</div></div>
    <aside class="parver" id="parVer" aria-label="Documento" tabindex="0"></aside></div>
    <datalist id="parOrgaos">${[...new Set([...Object.values(parCfg.orgaos || {}), ...[...pareceres.values()].map(x => x.d.orgao).filter(Boolean)])].map(o => `<option>${esc(o)}</option>`).join('')}</datalist><datalist id="parContratos">${solto('contrato') ? [...new Set([...[...pareceres.values()].map(x => x.d.contrato), ...[...processos.values()].map(x => parBase(x).contrato), ...[...contratos.values()].map(x => x.contrato)].filter(Boolean))].slice(0, 400).map(o => `<option>${esc(o)}</option>`).join('') : ''}</datalist>
    <div class="barra" id="parBarra" ${ed ? '' : 'hidden'}><button class="info parfal" data-pfalta></button><button class="btn sec" data-psalvar>Salvar</button><button class="btn" data-pemitir>Emitir</button></div>`;
  renderPareceres(); parPrevia(); $('rolagem').scrollTop = ro; if (foco?.startsWith('par')) $(foco)?.focus({ preventScroll: true });
}
function parErro(t) { const e = $('parErro'); if (e) e.textContent = t; if (t) $('rolagem').scrollTo({ top: 0, behavior: 'smooth' }); }
const parFaltaTudo = () => { const a = parAb, f = parFaltas(a.d, !!a.r?.vinculado); if (a.r?.vinculado && !a.conferiu) f.push({ campo: 'conferiu', txt: 'marcar que conferiu os documentos' });
  const p = a.d.manif === 'F' && !f.some(x => x.txt.startsWith('manifestação')) ? parPendencias(a.d, a.id, a.r?.processo_id) : []; if (p.length) f.push({ campo: 'manif', txt: `manifestação com ressalvas ou contrária (${p.join('; ')})` }); return f; };
// Depois de cada tecla: contas, o que falta, aviso de "Não" e a prévia. Não redesenha os campos
function parAtualizar() {
  const a = parAb; if (!a) return; parContas(a.d); const d = a.d;
  $('parLiq').textContent = fmt(d.liquido); $('parLiq').classList.toggle('ruim', d.liquido < 0);
  for (const k of ['iss', 'irrf']) if ($(`par_${k}_c`)) $(`par_${k}_c`).textContent = d[k + '_modo'] === '%' && d[k] ? fmt(d[k]) : '';
  const p = parProc(), dif = p && p.valor_liquido != null && Math.abs(p.valor_liquido - d.liquido) > .009 && parEdita(); $('parLiq').title = dif ? `No processo: ${fmt(p.valor_liquido)}` : '';
  if (dif) $('parLiq').textContent += `, no processo está ${fmt(p.valor_liquido)}`;
  if (!parEdita()) { $('parCkn').textContent = ''; return; }
  const n = parItens().length, sem = parItens().filter((_, i) => !d.check?.[i + 1]).length; $('parCkn').textContent = sem ? `${n - sem} de ${n} respondidos` : '';
  const nao = Object.values(d.check || {}).filter(v => v === 'N').length; $('parManAv').textContent = nao && d.manif === 'F' ? `Há ${nao === 1 ? '1 item' : nao + ' itens'} com "Não". O parecer precisa ser com ressalvas ou contrário.` : '';
  const pd = parPendencias(d, a.id, a.r?.processo_id); if (pd.length) $('parManAv').textContent = (d.manif === 'F' ? 'O parecer precisa ser com ressalvas ou contrário: ' : 'O parecer vai dizer: ') + pd.join('; ') + '.';
  const e = parEmpenho(d), us = empUsado(d, a.id, a.r?.processo_id), ce = $('par_empenho_valor'); if (e && d.empenho_valor !== e.valor) { d.empenho_valor = e.valor; ce.value = fmtIn(e.valor); } if (ce) ce.disabled = !!e;
  if ($('parEmp')) $('parEmp').textContent = [e ? `Vem de Contratos (${e.contrato}).` : 'Copie da nota de empenho.', d.empenho_valor > 0 && `Já pago: ${fmt(us)}. Saldo depois deste: ${fmt(r2(d.empenho_valor - us - (d.bruto || 0)))}.`, e && d.contrato && contNum(e.contrato) !== contNum(d.contrato) && 'O contrato do processo é outro; vale o empenho.'].filter(Boolean).join(' ');
  const m = p && parMudancas(a.r.base, p), v = (k, x) => x == null ? 'em branco' : typeof x === 'number' ? fmt(x) : x;
  porHtml($('parProcMudou'), m?.length ? `<div class="parmud"><p><b>O processo mudou.</b> ${m.map(x => `${PAR_ROT[x.k]}: ${esc(v(x.k, x.de))} → ${esc(v(x.k, x.para))}`).join('; ')}.${m.some(x => ['credor', 'contrato'].includes(x.k)) ? ' Como mudou o credor ou o contrato, a verificação e a dotação serão apagadas.' : ''}</p><button class="btn sec peq" data-psalvar>Atualizar o parecer</button></div>` : '');
  parBarra(); parPrevia();
}
function parBarra() {
  const b = $('parBarra'); if (!b || !parAb) return; document.body.classList.toggle('combarra', !b.hidden && abaAtual === 'pareceres'); if (b.hidden) return;
  const f = parFaltaTudo(), i = b.querySelector('.parfal'); i.innerHTML = f.length ? `<b>${f.length === 1 ? 'Falta' : 'Faltam ' + f.length}:</b> ${esc(f.map(x => x.txt).join('; '))}` : `Pronto para emitir${parSujo() || parAb.pend ? '' : ', tudo salvo'}`; i.disabled = !f.length;
  b.querySelector('[data-psalvar]').disabled = !!parAb.id && !parSujo() && !parAb.pend && !(parProc() && parMudancas(parAb.r.base, parProc()).length);
}
let parPrevT = 0;
function parPrevia() { if (!parAb?.ver) return; cancelAnimationFrame(parPrevT); parPrevT = requestAnimationFrame(() => { const v = $('parVer'); if (!parAb || !v) return; if (!parRasc() && !parAb.snap) { v.innerHTML = '<div class="vazio"><span class="spin"></span> Abrindo o documento…</div>'; return; } const y = v.scrollTop; v.innerHTML = parHtml(parDadosDoc(parAb)); v.scrollTop = y; }); }
// Vai até o que falta e deixa pronto para preencher
function parIr(campo) {
  const el = $('par_' + campo); if (!el) return; const c = el.closest('details'); if (c) c.open = true;
  if (parAb.ver && innerWidth < 1200) { parAb.ver = false; parDesenhar(); return parIr(campo); }
  $('par_' + campo).scrollIntoView({ block: 'center', behavior: calmo.matches ? 'auto' : 'smooth' }); const alvo = $('par_' + campo), f = alvo.matches('input,select,textarea') ? alvo : alvo.querySelector('input:checked') || alvo.querySelector('input'); f?.focus({ preventScroll: true });
}
function parResponder(i, v) {
  const a = parAb; (a.d.check ||= {})[i] = v; const li = $('par_ck' + i); li.classList.remove('falta'); li.querySelector(`input[value=${v}]`).checked = true; parAtualizar();
}

/* ---------- Gravar, emitir, cancelar ---------- */
let parOcupado = false;
async function parFazer(f) { if (parOcupado) return; parOcupado = true; document.querySelectorAll('#parBarra .btn').forEach(b => b.disabled = true); try { return await f(); } catch (e) { parErro(msgErro(e)); return false; } finally { parOcupado = false; parBarra(); document.querySelector('#parBarra [data-pemitir]')?.removeAttribute('disabled'); } }
async function parGravar() {
  const a = parAb, mal = Object.keys(a.errosDig)[0]; if (mal) { parIr(mal); throw new Error('Valor não reconhecido. Escreva como 1.250,00.'); }
  const d = { ...parLimpo(a.d), check: a.d.check || {} };
  let q = a.id ? await sb.from('pareceres').update({ d }).eq('id', a.id).eq('alterado_em', a.r.alterado_em).select(PAR_COLUNAS) : await sb.from('pareceres').insert({ d }).select(PAR_COLUNAS);
  if (!q.error && a.id && !q.data.length) { // alguém gravou antes: mostra quem e deixa escolher
    const { data } = await sb.from('pareceres').select(PAR_COLUNAS).eq('id', a.id), atual = data?.[0];
    if (!atual) throw new Error('Este parecer foi excluído por outra pessoa.'); if (atual.status !== 'rascunho') { pareceres.set(a.id, atual); parAbrir(a.id); throw new Error('Este parecer já foi emitido por outra pessoa.'); }
    if (!await confirmar(`${atual.alterado_por_nome || 'Outra pessoa'} também alterou este rascunho`, 'Se continuar, vale o que está na sua tela.', 'Gravar o meu', true)) return false;
    q = await sb.from('pareceres').update({ d }).eq('id', a.id).eq('alterado_em', atual.alterado_em).select(PAR_COLUNAS); if (!q.error && !q.data.length) throw new Error('Outra pessoa está alterando este parecer agora. Tente de novo.');
  }
  if (q.error) throw q.error;
  const r = q.data[0], apagou = Object.keys(d.check).length && !Object.keys(r.d.check || {}).length, mudou = a.r && JSON.stringify(a.r.base) !== JSON.stringify(r.base);
  pareceres.set(r.id, r); parIdx = null; if (parAb !== a) return true;
  parPor(r, { ...a, conferiu: a.conferiu && !mudou && !apagou, nota: a.nota }); parDesenhar(); parHist(r.id); if (apagou) toast('O credor ou o contrato mudou: responda a verificação e a dotação de novo.', 5000); return true;
}
async function parEmitir() {
  const f = parFaltaTudo(); if (f.length) { parErro(''); toast('Para emitir, falta: ' + f.map(x => x.txt).join('; ') + '.', 4000); parIr(f[0].campo); return; }
  await parFazer(async () => {
    parErro(''); if ((parSujo() || parAb.pend || !parAb.id || (parProc() && parMudancas(parAb.r.base, parProc()).length)) && !await parGravar()) return;
    const a = parAb, x = parDadosDoc(a), g = parFaltaTudo(); if (g.length) { parIr(g[0].campo); return; }
    if (!await confirmar('Emitir o parecer?', `${x.d.credor}, ${fmt(x.d.bruto)}. Manifestação: ${PAR_MANIF[x.d.manif][0].toLowerCase()}.\nEle recebe o número e não pode mais ser alterado.${Object.values(x.textos).some(t => /\[RASCUNHO/.test(t || '')) ? '\n\nAtenção: o texto da manifestação ainda está marcado como rascunho e sairá assim no documento.' : ''}`, 'Emitir')) return;
    let just = '', q;
    for (;;) {
      q = await sb.rpc('par_emitir', { p_id: a.id, p_conferiu: a.conferiu, p_justificativa: just, p_versao: a.r.alterado_em }); // só emite exatamente o que está na tela
      if (q.error?.code !== 'PD001') break;
      just = await pedir({ titulo: 'Nota fiscal repetida', texto: q.error.message, rotulo: 'Justificativa', valor: just, ok: 'Emitir assim', perigo: true, obrigatorio: true }); if (just == null) return;
    }
    if (q.error) { // o rascunho (ou o parecer) pode ter mudado sem o aviso ao vivo chegar: mostra o que está no banco
      const { data } = await sb.from('pareceres').select(PAR_COLUNAS).eq('id', a.id), novo = data?.[0];
      if (novo && novo.alterado_em !== a.r.alterado_em && parAb === a) { pareceres.set(novo.id, novo); parIdx = null; if (novo.status !== 'rascunho') { parAbrir(novo.id); render(); if (semRede(q.error) && novo.status === 'emitido') { toast(`Parecer nº ${parNome(novo)} emitido.`, 5000); return; } } else { parPor(novo, { ...a, conferiu: false }); parDesenhar(); parHist(novo.id); } }
      throw q.error;
    }
    const { snapshot, ...r } = q.data.parecer; pareceres.set(r.id, r); parIdx = null; parPor(r, { ver: true, snap: snapshot }); parDesenhar(); parHist(r.id); render(); $('rolagem').scrollTo(0, 0);
    const p = parProc(); toast(`Parecer nº ${parNome(r)} emitido.${q.data.avisos.length ? ' ' + q.data.avisos.join(' ') : ''}`, 7000, p && r.d.manif !== 'C' && podeMexer(p) ? { txt: 'Enviar para pagamento', f: () => abrirMover(p.id, 'pagamento') } : null);
  });
}
async function parCancelar() {
  const a = parAb, m = await pedir({ titulo: `Cancelar o parecer nº ${parNome(a.r)}?`, texto: 'O número não será usado de novo. Para corrigir, faça outro parecer.', rotulo: 'Motivo', ok: 'Cancelar o parecer', perigo: true, obrigatorio: true }); if (m == null) return;
  await parFazer(async () => { const { data, error } = await sb.rpc('par_cancelar', { p_id: a.id, p_motivo: m }); if (error) throw error; const { snapshot, ...r } = data; pareceres.set(r.id, r); parIdx = null; parPor(r, { ver: a.ver, snap: snapshot || a.snap }); parDesenhar(); parHist(r.id); render(); toast('Parecer cancelado.'); });
}
async function parExcluir() {
  const a = parAb; if (!await confirmar('Excluir este rascunho?', 'O que foi preenchido será perdido.', 'Excluir', true)) return;
  await parFazer(async () => { const { error } = await sb.rpc('par_excluir', { p_id: a.id }); if (error) throw error; pareceres.delete(a.id); parIdx = null; parAb = null; $('parEd').innerHTML = ''; document.body.classList.remove('combarra'); render(); toast('Rascunho excluído.'); });
}
// Outra pessoa mudou, emitiu ou excluiu o parecer que está aberto
function parConferirAberto() {
  const a = parAb; if (!a?.id || parOcupado) return; const r = pareceres.get(a.id);
  if (!r) { parAb = null; $('parEd').innerHTML = ''; toast('Este parecer foi excluído por outra pessoa.', 5000); return; }
  if (r.alterado_em === a.r.alterado_em) return;
  if (r.status !== a.r.status) { parAbrir(r.id); toast(`${r.alterado_por_nome || 'Outra pessoa'} ${r.status === 'emitido' ? 'emitiu' : 'cancelou'} este parecer.`, 5000); return; }
  if (!parSujo()) { parPor(r, { ...a, conferiu: false }); parDesenhar(); } else parErro(`${r.alterado_por_nome || 'Outra pessoa'} também alterou este rascunho. Ao salvar, você escolhe o que fica.`);
}

/* ---------- Assinantes e numeração ---------- */
let paEd = null; // assinante em edição: índice, ou -1 para um novo
async function parAssinar() { paEd = (parCfg.assinantes || []).length ? null : -1; $('parAss').classList.add('on'); parAssDes(); const { data } = await sb.from('par_sequencia').select('*').eq('exercicio', +hojeISO().slice(0, 4)); if ($('paUlt')) $('paUlt').value = data?.[0]?.ultimo ?? 0; }
function parAssDes() {
  const L = parCfg.assinantes || [], x = L[paEd] || {}, ano = hojeISO().slice(0, 4), ult = $('paUlt')?.value;
  $('paCorpo').innerHTML = `<div class="ajg">${L.map((a, i) => `<div class="pessoa"><span class="c">${esc(a.nome)}<span class="res">${esc([a.cargo, a.portaria && 'Portaria nº ' + a.portaria, a.controlador && 'sugerido nos novos pareceres', a.ativo === false && 'inativo'].filter(Boolean).join(', '))}</span></span><button class="btn sec peq" data-paed="${i}">Editar</button></div>`).join('') || '<p class="muted">Nenhum assinante cadastrado.</p>'}</div>
    ${paEd == null ? '<div class="row mt"><button class="btn sec" data-paed="-1">Novo assinante</button></div>' : `<form id="paForm"><label for="paNome">Nome</label><input type="text" id="paNome" maxlength="120" required value="${esc(x.nome || '')}"><div class="g2"><div><label for="paCargo">Como aparece embaixo do nome</label><input type="text" id="paCargo" maxlength="120" value="${esc(x.cargo ?? 'Controladoria Geral')}"></div><div><label for="paPort">Portaria</label><input type="text" id="paPort" maxlength="30" placeholder="003/2026" value="${esc(x.portaria || '')}"></div></div>
      <label class="check"><input type="checkbox" id="paCtl" ${x.controlador || !L.length ? 'checked' : ''}> <span>Sugerir nos novos pareceres</span></label><label class="check"><input type="checkbox" id="paAt" ${x.ativo === false ? '' : 'checked'}> <span>Pode assinar</span></label><div class="row mt"><button class="btn">Salvar assinante</button>${L.length ? '<button type="button" class="btn sec" data-paed="x">Voltar</button>' : ''}</div></form>`}
    ${souAdmin() ? `<h2 class="ajh">Numeração de ${ano}</h2><p class="muted">Se já houver pareceres numerados em outro sistema, informe o último número usado. O próximo continua dele.</p><div class="ajc"><input type="text" inputmode="numeric" id="paUlt" aria-label="Último número usado em ${ano}" value="${ult ?? ''}"><button class="btn sec" data-paseq>Salvar</button></div>` : ''}<div class="aviso" id="paErro" role="alert"></div>`;
}
async function parAssSalvar(e) {
  e.preventDefault(); const L = parCopia(parCfg.assinantes || []), a = { ...(L[paEd] || { id: crypto.randomUUID().slice(0, 8) }), nome: $('paNome').value.trim().replace(/\s+/g, ' '), cargo: $('paCargo').value.trim(), portaria: $('paPort').value.trim(), controlador: $('paCtl').checked, ativo: $('paAt').checked };
  if (a.nome.length < 3) { $('paErro').textContent = 'Informe o nome.'; return; } if (a.controlador) L.forEach(x => x.controlador = false); if (paEd >= 0) L[paEd] = a; else L.push(a);
  const { data, error } = await sb.from('par_config').update({ d: L }).eq('chave', 'assinantes').select(); if (error || !data.length) { $('paErro').textContent = error ? msgErro(error) : 'Só o Controle Interno e o administrador cadastram assinantes.'; return; }
  parCfg.assinantes = L; paEd = null; parAssDes(); if (parAb && parEdita()) { if (!parAb.d.assinante && a.ativo) parAb.d.assinante = a.id; parDesenhar(); } toast('Assinante salvo.');
}
async function parSeqSalvar() { const n = $('paUlt').value.trim(); if (!/^\d{1,5}$/.test(n)) { $('paErro').textContent = 'Informe um número.'; return; } const { error } = await sb.rpc('par_ultimo_numero', { p_ano: +hojeISO().slice(0, 4), p_ultimo: +n }); $('paErro').textContent = error ? msgErro(error) : ''; if (!error) toast(`O próximo parecer será o nº ${String(+n + 1).padStart(3, '0')}.`, 4000); }

/* ---------- Eventos (ligados pelo app.js, no fim da carga) ---------- */
function parLigar() {
  // Na captura: o clique no passo "Fazer parecer" não pode abrir o processo por baixo
  document.addEventListener('click', e => {
    const b = e.target.closest('[data-parecer]'); if (b) { e.preventDefault(); e.stopPropagation(); parDoProcesso(b.dataset.parecer); return; }
    const f = e.target.closest('[data-parpdf]'); if (f) { e.stopPropagation(); const r = pareceres.get(f.dataset.parpdf); if (r) parBaixar({ r, d: r.d }); }
  }, true);
  const tab = $('tab-pareceres');
  tab.addEventListener('click', e => {
    const at = n => e.target.closest(`[data-${n}]`), v = (n, k) => at(n)?.dataset[k]; let x;
    if ((x = v('paba', 'paba'))) { parF.aba = x; parMais = 100; renderPareceres(); } else if (at('pmais')) { parMais += 100; renderPareceres(); }
    else if (at('passn')) parAssinar(); else if ((x = v('pabrir', 'pabrir'))) parAbrir(x); else if (at('pvoltar')) parFechar();
    else if (at('pver')) { parAb.ver = !parAb.ver; parDesenhar(); } else if (at('ppdf')) parBaixar(parAb); else if (at('pbase')) parNovo(parAb.r); else if (at('pcanc')) parCancelar(); else if (at('pexc')) parExcluir();
    else if ((x = v('ppag', 'ppag'))) abrirMover(x, 'pagamento'); else if ((x = v('pirproc', 'pirproc'))) abrirEditor(x);
    else if (at('psalvar')) parFazer(async () => { parErro(''); if (await parGravar()) toast('Rascunho salvo.'); }); else if (at('pemitir')) parEmitir(); else if (at('pfalta')) { const f = parFaltaTudo()[0]; if (f) parIr(f.campo); }
    else if ((x = v('ptx', 'ptx'))) { parAb.txt = parAb.txt === x ? null : x; $('parTextos').innerHTML = parTextosHtml(); $('parTextos').querySelector('textarea')?.focus(); }
    else if ((x = v('ptxr', 'ptxr'))) { delete parAb.d.textos[x]; $('parTextos').innerHTML = parTextosHtml(); parAtualizar(); }
  });
  tab.addEventListener('input', e => {
    const t = e.target, a = parAb, k = t.dataset.pk;
    if (t.id === 'parBusca') { parF.busca = t.value; parMais = 100; renderPareceres(); return; }
    if (!a) return;
    if (k && (PAR_NUM.includes(k))) { const n = parseNum(t.value), mal = valorInvalido(t.value) || n < 0; if (mal) a.errosDig[k] = 1; else delete a.errosDig[k]; t.setAttribute('aria-invalid', !!mal); if (a.d[k + '_modo'] === '%') a.d[k + '_pct'] = n || 0; else a.d[k] = n || 0; }
    else if (k) a.d[k] = k === 'doc' ? t.value.replace(/\D/g, '') : t.value;
    else if (t.dataset.ptxa) { const q = t.dataset.ptxa, m = parCfg.modelos, pad = q === 'manif' ? m.manif[a.d.manif] : m[q]; a.d.textos ||= {}; if (t.value === pad) delete a.d.textos[q]; else a.d.textos[q] = t.value; }
    else return; parAtualizar();
  });
  tab.addEventListener('change', async e => {
    const t = e.target, a = parAb;
    if (t.id === 'parAno') { parF.ano = t.value; renderPareceres(); return; } if (t.id === 'parManif') { parF.manif = t.value; renderPareceres(); return; }
    if (!a) return;
    if (t.dataset.pmodo) { const k = t.dataset.pmodo; if (t.value === '%') { a.d[k + '_pct'] = a.d.bruto > 0 ? r2((a.d[k] || 0) / a.d.bruto * 100) : 0; } a.d[k + '_modo'] = t.value; parContas(a.d); $('par_' + k).value = t.value === '%' ? (a.d[k + '_pct'] ? fmtIn(a.d[k + '_pct']) : '') : a.d[k] ? fmtIn(a.d[k]) : ''; parAtualizar(); }
    else if (t.name?.startsWith('pck')) parResponder(+t.name.slice(3), t.value); else if (t.id === 'parConf') { a.conferiu = t.checked; parBarra(); }
    else if (t.name === 'parman') {
      if (a.d.textos?.manif != null && !await confirmar('Trocar a manifestação?', 'O texto da manifestação que você alterou volta ao modelo da nova escolha.', 'Trocar')) { document.querySelector(`[name=parman][value=${a.d.manif}]`).checked = true; return; }
      if (a.d.textos) delete a.d.textos.manif; a.d.manif = t.value; $('parTextos').innerHTML = parTextosHtml(); parAtualizar();
    } else if (PAR_NUM.includes(t.dataset.pk) && !a.errosDig[t.dataset.pk]) { const k = t.dataset.pk, n = a.d[k + '_modo'] === '%' ? a.d[k + '_pct'] : a.d[k]; t.value = n ? fmtIn(n) : ''; }
    else if (t.dataset.pk === 'doc') t.value = parFmtDoc(a.d.doc); else if (t.dataset.pk === 'modelo') $('parTextos').innerHTML = parTextosHtml();
    // Avulso: escolheu credor e contrato já usados antes, completa o que está em branco
    else if (['credor', 'contrato'].includes(t.dataset.pk) && a.d.credor) { const s = parSugerir(a.d.credor, (a.d.contrato || '').trim().replace(/\s*-\s*/g, '-').toUpperCase()); let n = 0; for (const [k, v] of Object.entries(s.d)) if (v && !a.d[k]) { a.d[k] = v; n++; } if (parAuto(a, true)) n++; if (n) { a.nota = s.nota || a.nota; parDesenhar(); } }
  });
  tab.addEventListener('keydown', e => { // S, N, A respondem e passam para o próximo sem resposta
    const li = e.target.closest?.('[data-pit]'), v = { s: 'S', n: 'N', a: 'A' }[e.key.toLowerCase()]; if (!li || !v || e.ctrlKey || e.metaKey || e.altKey || !parEdita()) return; e.preventDefault();
    const i = +li.dataset.pit; parResponder(i, v); const prox = document.querySelector(`#par_ck${i} ~ .falta`) || li.nextElementSibling; if (prox) { prox.querySelector('input:checked, input').focus({ preventScroll: true }); prox.scrollIntoView({ block: 'nearest' }); }
  });
  tab.addEventListener('focusin', e => { const s = e.target.closest('.parform section'); if (!s || !parAb?.ver || innerWidth < 1200) return; const v = $('parVer'), alvo = v.querySelector(`[data-psec="${s.dataset.sec}"]`); if (alvo && parAb.sec !== s.dataset.sec) { parAb.sec = s.dataset.sec; v.scrollTop = Math.max(0, alvo.offsetTop - 24); } });
  const fecha = () => $('parAss').classList.remove('on'); $('paX').onclick = fecha;
  $('parAss').addEventListener('click', e => { if (e.target === $('parAss')) { fecha(); return; } const b = e.target.closest('[data-paed]'); if (b) { paEd = b.dataset.paed === 'x' ? null : +b.dataset.paed; parAssDes(); $('paNome')?.focus(); } else if (e.target.closest('[data-paseq]')) parSeqSalvar(); });
  $('parAss').addEventListener('submit', parAssSalvar);
  document.addEventListener('keydown', e => { if (abaAtual !== 'pareceres' || !usuario) return; if (e.key === 'Escape' && $('parAss').classList.contains('on') && !pdFim) { e.stopImmediatePropagation(); fecha(); } if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && parAb && !editId) { e.preventDefault(); if (parEdita()) document.querySelector('#parBarra [data-psalvar]')?.click(); } }, true);
  addEventListener('beforeunload', e => { if (parSujo()) e.preventDefault(); });
}
