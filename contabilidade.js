'use strict';
/* Divisão Contabilidade: a CPL insere o contrato, a ficha "Encaminhamento CPL / Contabilidade" é preenchida pela leitura
   dos arquivos, a CPL confere e encaminha, e a Contabilidade anexa a nota de empenho.
   Usa o que o app.js já tem ($, esc, ic, toast, sb, textosDoPdf…). Tabelas cont_… no schema.sql. */

/* ===================== Leitura dos arquivos (roda neste aparelho, sem enviar nada para fora) ===================== */
const LEITOR = (() => {
  const MES = { janeiro: 1, fevereiro: 2, marco: 3, abril: 4, maio: 5, junho: 6, julho: 7, agosto: 8, setembro: 9, outubro: 10, novembro: 11, dezembro: 12 };
  const semAc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const z = (n, t) => String(n).padStart(t, '0');
  const N = '(?:n|N)\\s?[º°ºo.]{0,3}\\s*'; // nº, n°, n.º, N., No
  const NUM = '(\\d{1,4})\\s*/\\s*(20\\d\\d)';
  const DIN = 'R[$S]\\s*((?:\\d[\\s.]{0,4})+,\\s*\\d\\s?\\d)'; // tolera espaços que a digitalização põe no meio
  // Espaços duplicados e sobras de digitalização; mantém as quebras de linha
  const limpar = t => t.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\bL ?T[O0]A\b/g, 'LTDA');
  const linha = t => t.replace(/\s+/g, ' ').replace(/ ([,;.])(?=\s|$)/g, '$1').trim();
  const dinheiro = s => { const v = Number(s.replace(/[\s.]/g, '').replace(',', '.')); return v > 0 ? v : null; };
  function data(s) {
    let m = s.match(/(\d{1,2})\s?[º°]? de ([a-zç]+)(?: de)? (20\d\d)/i), d, k, a;
    if (m) { d = +m[1]; k = MES[semAc(m[2]).toLowerCase()]; a = m[3]; }
    else { m = s.match(/(\d{1,2})\/(\d{1,2})\/(20\d\d)/); if (!m) return ''; d = +m[1]; k = +m[2]; a = m[3]; }
    return k >= 1 && k <= 12 && d >= 1 && d <= new Date(+a, k, 0).getDate() ? `${z(d, 2)}/${z(k, 2)}/${a}` : ''; // 31/02 não existe
  }
  const DATA = '(\\d{1,2}\\s?[º°]? de [A-Za-zç]+(?: de)? 20\\d\\d|\\d{1,2}/\\d{1,2}/20\\d\\d)';
  // "Maracaçumé - MA, 10 de dezembro de 2026"
  const local = new RegExp('Mara[a-zç]{3,6}m[ée]\\s*[-–—/]?\\s*MA\\s*[,.]\\s*' + DATA, 'gi');
  function cnpjOk(c) {
    if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
    const dv = n => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += c[i] * p--; if (p < 2) p = 9; } const r = s % 11; return r < 2 ? 0 : 11 - r; };
    return dv(12) === +c[12] && dv(13) === +c[13];
  }
  const CNPJ = '((?:\\d\\s?){2}\\.?\\s?(?:\\d\\s?){3}\\.?\\s?(?:\\d\\s?){3}/\\s?(?:\\d\\s?){4}-\\s?\\d\\s?\\d)';

  const MODAL = [
    [/preg[ãa]o\s+eletr[ôo]nico(\s+srp)?/i, m => 'Pregão Eletrônico' + (m[1] ? ' SRP' : '')], [/preg[ãa]o\s+presencial/i, () => 'Pregão Presencial'], [/preg[ãa]o/i, () => 'Pregão'],
    [/concorr[êe]ncia\s+eletr[ôo]nica(\s+srp)?/i, m => 'Concorrência Eletrônica' + (m[1] ? ' SRP' : '')], [/concorr[êe]ncia/i, () => 'Concorrência'],
    [/dispensa\s+eletr[ôo]nica/i, () => 'Dispensa Eletrônica'], [/dispensa(\s+de\s+licita[çc][ãa]o)?/i, () => 'Dispensa de Licitação'],
    [/inexigibilidade(\s+de\s+licita[çc][ãa]o)?/i, () => 'Inexigibilidade de Licitação'], [/chamada\s+p[úu]blica/i, () => 'Chamada Pública'],
    [/ades[ãa]o(?:\s+[àa]\s+ata(?:\s+de\s+registro\s+de\s+pre[çc]os)?)?/i, () => 'Adesão à Ata de Registro de Preços'], [/tomada\s+de\s+pre[çc]os/i, () => 'Tomada de Preços'],
  ];
  function modalidade(t) {
    let melhor = null;
    for (const [re, nome] of MODAL) {
      const m = t.match(new RegExp(re.source + '\\s*,?\\s*' + N + NUM, 'i'));
      if (m && (!melhor || m.index < melhor.i)) melhor = { i: m.index, v: `${nome(m)} nº ${z(m[m.length - 2], 3)}/${m[m.length - 1]}` };
    }
    return melhor?.v || '';
  }
  // Classificação: 02.04.12.361.0186.2999.0000 (com ou sem o órgão na frente) e 3.3.90.30.00
  function dotacao(t) {
    const re = /(?<![\d.])((?:\d[\s.]{0,3}){16,20}\d|[34][\s.]{1,3}\d[\s.]{1,3}\d\d[\s.]{1,3}\d\d[\s.]{1,3}\d\d)(?![\d.]*\d)/g, ach = []; let m;
    while ((m = re.exec(t))) {
      const c = m[1].replace(/\D/g, ''); let cod = '';
      if (c.length === 8) cod = c.replace(/(\d)(\d)(\d\d)(\d\d)(\d\d)/, '$1.$2.$3.$4.$5');
      else if (c.length === 17) cod = c.replace(/(\d\d)(\d{3})(\d{4})(\d{4})(\d{4})/, '$1.$2.$3.$4.$5');
      else if (c.length === 21) cod = c.replace(/(\d\d)(\d\d)(\d\d)(\d{3})(\d{4})(\d{4})(\d{4})/, '$1.$2.$3.$4.$5.$6.$7');
      if (cod) ach.push({ cod, i: m.index, f: m.index + m[1].length, el: c.length === 8, torto: c.length === 17 && !/^\d\d\s*\.\s*\d{3}\s*\.\s*\d{4}\s*\.\s*\d{4}\s*\.\s*\d{4}$/.test(m[1].trim()) });
    }
    const vistos = new Set(), out = []; let torto = false;
    ach.forEach((a, k) => {
      let d = t.slice(a.f, Math.min(a.f + 160, ach[k + 1]?.i ?? Infinity)).replace(/^[\s\-–—.:]+/, '');
      d = d.split(/;|\.?\s*\n\s*(?=\d|CL[ÁA]US|[A-Z]{4,}[^a-z])|\bSIGNAT|\bTranscrito|\bRuzinaldo|\bFonte ?N|\bFonte de|\bPrograma de|\bElemento de|\s[-–—]\s*(?=$|\d)|\s\d{2}\.\d{2}\s/)[0];
      d = linha(d).replace(/[^\p{L}\p{N})%]+$/u, '');
      if (vistos.has(a.cod)) return; vistos.add(a.cod); torto ||= a.torto;
      out.push([a.cod, d]);
    });
    return { itens: out, v: out.length, torto, completa: ach.some(a => a.el) && ach.some(a => !a.el) };
  }

  /* docs: [{ nome, paginas: [texto] }] → { d: { campo: { v, de, duvida } }, avisos: [] }
     ficha: { processo, modalidade } da ficha já aberta, para aproveitar documentos que não citam o número do contrato */
  function lerFicha(docs, ficha) {
    const D = docs.map(x => ({ nome: x.nome, pg: x.paginas.map(limpar) })), r = {}, avisos = [];
    const por = (k, v, de, duvida = '') => { if (v && !r[k]) r[k] = { v, de, duvida }; };
    // 1. Qual é o contrato: o título "CONTRATO Nº 192/2026 - SEMED" (o Diário Oficial traz também outros contratos)
    const tit = new RegExp('CONTRATO(?: DE [A-ZÇÃÕÁÉÍÓÚÂÊÔ ]{3,60}?)? ?N ?[º°ºoO.]{0,3} ?' + NUM + '(?: ?[-–—] ?([A-Z]{3,8}))?', 'g');
    let nums = [];
    for (const x of D) x.pg.forEach((t, i) => { for (const m of t.matchAll(tit)) {
      const ini = t.slice(Math.max(0, m.index - 14), m.index), ext = /EXTRATO D[OE] $/.test(ini);
      if (/ADITIVO AO $|AO $/.test(ini) || (!ext && !/(^|\n)[^\n]{0,6}$/.test(ini))) continue;
      nums.push({ n: +m[1], a: m[2], s: m[3] || '', ext, x, i, p: m.index });
    } });
    const conv = D.flatMap(x => x.pg.map(t => ({ x, m: t.match(new RegExp('assinatura do contrato ' + N + NUM, 'i')) }))).find(c => c.m);
    const alvo = nums.find(n => !n.ext) || (conv && { n: +conv.m[1], a: conv.m[2], s: '', x: conv.x }) || nums[0];
    if (!alvo && !(ficha?.processo || ficha?.modalidade)) return { d: r, avisos: ['Não encontrei o número do contrato nos arquivos. Preencha a ficha à mão.'] };
    if (!alvo) { avulsos(D, '', { proc: ficha.processo, mod: ficha.modalidade }, por); return { d: r, avisos }; }
    const igual = n => n.n === alvo.n && n.a === alvo.a, sigla = alvo.s || nums.find(n => igual(n) && n.s)?.s || '';
    const outros = [...new Set(nums.filter(n => !n.ext && !igual(n)).map(n => `${z(n.n, 3)}/${n.a}`))];
    if (outros.length) avisos.push(`Os arquivos têm mais de um contrato (${outros.join(', ')}). A ficha foi preenchida com o ${z(alvo.n, 3)}/${alvo.a}.`);
    por('contrato', `${z(alvo.n, 3)}/${alvo.a}${sigla ? '-' + sigla : ''}`, alvo.x.nome);

    // 2. Trechos: corpo do contrato, extrato deste contrato e convocação
    let corpo = '', corpoDe = '';
    const t0 = nums.find(n => !n.ext && igual(n));
    if (t0) {
      corpo = t0.x.pg.slice(t0.i).map((t, k) => k ? t : t.slice(t0.p)).join('\n'); corpoDe = 'contrato';
      const fim = corpo.search(/EXTRATO D[OE] CONTRATO|LICITA[ÇC][ÃA]O ?[-–—·•]+ ?(?:AVISO|EXTRATO|PORTARIA)|\nAVISO DE LICITA|DI[ÁA]RIO OFICIAL - N|\nREFER[ÊE]NCIA:|\nPORTARIA N/); if (fim > 0) corpo = corpo.slice(0, fim);
    }
    let ext = '', extDe = 'extrato'; const diarios = [];
    for (const n of nums.filter(n => n.ext && igual(n))) {
      const t = n.x.pg[n.i], resto = t.slice(n.p) + '\n' + (n.x.pg[n.i + 1] || '');
      const corte = resto.slice(30).search(/Transcrito em|\nPORTARIA N|EXTRATO D[OE] CONTRATO|LICITA[ÇC][ÃA]O - PORTARIA/);
      const e = corte < 0 ? resto.slice(0, 3000) : resto.slice(0, corte + 30);
      if (e.length > ext.length) ext = e;
      const dia = t.match(/DI[ÁA]RIO OFICIAL ?- ?N[ÚU]MERO: ?(\d+\/\d+) ?- ?(\d\d\/\d\d\/20\d\d)/i), pe = t.match(/Data: ?(\d\d\/\d\d\/20\d\d) ?- ?IP/);
      if (dia || pe) diarios.push({ v: dia ? dia[2] : pe[1], n: dia?.[1] });
    }
    const cv = conv && +conv.m[1] === alvo.n ? conv.m.input : '';

    // 3. Campos
    const F = [[corpo, corpoDe], [ext, extDe], [cv, 'convocação']].filter(f => f[0]);
    const achar = (k, re, f = m => m[1], fontes = F) => { for (const [t, de] of fontes) { const m = t.match(re), v = m && f(m); if (v) { por(k, v, de); return; } } };
    achar('processo', new RegExp('processo(?: administrativo)?(?: ' + N + '| de ' + N + '|[:º°\\s]+)' + NUM, 'i'), m => `${z(m[1], 3)}/${m[2]}`);
    // A mesma licitação pode aparecer como "Pregão" num lugar e "Pregão Eletrônico SRP" em outro: fica o nome mais completo
    const mods = F.map(([t, de]) => [modalidade(t), de]).filter(m => m[0]), numM = v => v.split(' nº ')[1];
    if (mods.length) { const m = mods.filter(x => numM(x[0]) === numM(mods[0][0])).sort((a, b) => b[0].length - a[0].length)[0]; por('modalidade', ...m); }
    // Objeto: o do extrato é mais limpo; senão, a cláusula 1.1
    let ob = ext.match(/OBJETO:\s*([\s\S]+?)\.?\s*(?:BASE LEGAL|FUNDAMENTO LEGAL|VALOR|VIG[ÊE]NCIA)/i), obDe = 'extrato';
    if (!ob) { ob = corpo.match(/(?:tem por objeto|objeto do presente contrato [ée])\s*:?\s*([\s\S]{20,900}?)(?:,?\s*conforme (?:as )?(?:especifica|condi|quantit)|,?\s*independentemente|\.\s*\n?\s*1\.[12]|\n1\.[12])/i); obDe = 'contrato, cláusula do objeto'; }
    if (!ob && cv) { ob = cv.match(/objetivando\s+(?:a |o )?([\s\S]{20,600}?)\.\s/i); obDe = 'convocação'; }
    if (ob) { const v = linha(ob[1]).replace(/^(a|o) (?=[a-zç])/i, ''); por('objeto', v[0].toUpperCase() + v.slice(1).replace(/[.,;]$/, '') + '.', obDe); }
    // Valor: confere o que está na cláusula com o extrato e a tabela
    const vals = [];
    for (const [t, de] of F) for (const m of t.matchAll(new RegExp('(?:presente contrato o valor de|valor (?:total|global)[^$]{0,90}?|\\bVALOR:?)\\s*' + DIN, 'gi'))) { const v = dinheiro(m[1]); if (v) vals.push({ v, de, mensal: /mensal/i.test(m[0]) }); }
    const vs = vals.filter(v => !v.mensal);
    if (vs.length) { const dif = [...new Set(vs.map(v => v.v))]; por('valor', vs[0].v, vs[0].de, dif.length > 1 ? 'Os arquivos trazem valores diferentes: ' + dif.map(v => 'R$ ' + v.toLocaleString('pt-BR', { minimumFractionDigits: 2 })).join(' e ') + '.' : ''); }
    // Licitante e CNPJ (o dígito verificador confirma a leitura)
    const quem = [
      [cv, 'convocação', new RegExp('licitante\\s+([\\s\\S]{3,140}?),\\s*inscrita[\\s\\S]{0,40}?' + CNPJ, 'i')],
      [corpo, 'contrato', new RegExp('CONTRATANTE[^\\n]{0,40}?(?:e|lado),?\\s+a(?: empresa)?\\s+([\\s\\S]{3,140}?),\\s*(?:pessoa jur[íi]dica[\\s\\S]{0,40}?,\\s*)?inscrita[\\s\\S]{0,40}?' + CNPJ, 'i')],
      [corpo, 'contrato', new RegExp('(?:a empresa|de outro lado,? a)\\s+([\\s\\S]{3,140}?),\\s*(?:pessoa jur[íi]dica[\\s\\S]{0,40}?,\\s*)?inscrita[\\s\\S]{0,40}?' + CNPJ, 'i')],
      [ext, 'extrato', new RegExp('CONTRATADA:\\s*([\\s\\S]{3,140}?),\\s*CNPJ[\\s\\S]{0,20}?' + CNPJ, 'i')],
    ];
    let nome = '', cnpj = '', duvC = 'O CNPJ lido não passa na conferência dos dígitos. Compare com o contrato.';
    for (const [t, de, re] of quem) {
      const m = t && t.match(re); if (!m) continue;
      const c = m[2].replace(/\D/g, ''); por('credor', linha(m[1]), de); nome = nome || linha(m[1]);
      if (cnpjOk(c)) { delete r.cnpj; por('cnpj', c, de); cnpj = c; break; }
      if (!cnpj) { cnpj = c; por('cnpj', c, de, duvC); }
    }
    if (!r.credor) { const m = ext.match(/e a empresa\s+([\s\S]{3,140}?)\.\s*REFER/i); if (m) por('credor', linha(m[1]), 'extrato'); }
    // Assinatura: o último "Maracaçumé - MA, data" do contrato
    const ass = [...corpo.matchAll(local)].pop(), assE = ext.match(new RegExp('DATA D[AE] ASSINATURA:\\s*' + DATA, 'i'));
    if (ass) por('assinatura', data(ass[1]), 'contrato'); if (assE) por('assinatura', data(assE[1]), 'extrato');
    if (!r.assinatura) { const e = [...(ext + (cv || '')).matchAll(local)].pop(); if (e) por('assinatura', data(e[1]), 'extrato ou convocação', 'Data do extrato ou da convocação: confira com o contrato.'); }
    // Vigência
    let vg = ext.match(/VIG[ÊE]NCIA:\s*([\s\S]+?)[;,.]?\s*(?:FONTE DE|DATA D[AE] ASSINATURA|DOTA[ÇC][ÃA]O|SIGNAT)/);
    if (vg) por('vigencia', linha(vg[1])[0].toUpperCase() + linha(vg[1]).slice(1), 'extrato');
    const c1 = linha(corpo);
    vg = c1.match(/ter[áa] vig[êe]ncia (at[ée] [\s\S]{4,220}?)(?:, prorrog|\. )/i) || c1.match(/(?:prazo de )?vig[êe]ncia (?:d[eo] (?:presente |deste )?contrato |deste contrato )?(?:é de|ser[áa] de|é|ser[áa]|de|at[ée])\s*([\s\S]{4,200}?)(?:, (?:na forma|observad|prorrog|conforme|com base|cessando)|\.\s)/i) || c1.match(/ter[áa] vig[êe]ncia (?:de )?([\s\S]{4,200}?)(?:, (?:na forma|observad|prorrog|conforme)|\.\s)/i);
    if (vg) por('vigencia', linha(vg[1])[0].toUpperCase() + linha(vg[1]).slice(1), 'contrato, cláusula de vigência');
    // Dotação: a primeira fonte que traz programa e elemento
    const cd = corpo.search(/dota[çc][ãa]o\s*(?:or[çc]ament[áa]ria)?\s*:|(?:DOTA[ÇC][ÃA]O|RECURSOS) OR[ÇC]AMENT/i);
    const dots = [[ext.slice(Math.max(0, ext.search(/DOTA[ÇC][ÃA]O|FONTE DE/i))), 'extrato'], [cd < 0 ? '' : corpo.slice(cd, cd + 2600), 'contrato, cláusula da dotação']].filter(x => x[0]).map(([t, de]) => ({ ...dotacao(t), de })).filter(x => x.v);
    const dt = dots.find(x => x.completa) || dots[0];
    // descrição que a quebra de página cortou numa fonte pode estar na outra
    if (dt) for (const it of dt.itens) it[1] ||= dots.flatMap(x => x.itens).find(o => o[1] && it[0].endsWith(o[0]))?.[1] || '';
    if (dt) por('dotacao', dt.itens.map(i => i.filter(Boolean).join(' – ')).join('\n'), dt.de, dt.torto ? 'O código estava com os pontos fora do lugar no contrato e foi ajustado. Confira.' : dt.completa ? '' : 'Falta o programa de trabalho ou o elemento de despesa.');
    if (diarios.length) por('publicacao', diarios[0].v, 'Diário Oficial' + (diarios[0].n ? ' nº ' + diarios[0].n : ''));

    avulsos(D, corpo, { proc: r.processo?.v, mod: r.modalidade?.v }, por);
    return { d: r, avisos };
  }
  // Aviso, edital, termo de referência, autuação e homologação
  function avulsos(D, corpo, ref, por) {
    const txt = D.map(x => ({ nome: x.nome, t: x.pg.join('\n') })), mod = (ref.mod || '').match(/(\d+)\/(20\d\d)$/);
    // Um documento de outra licitação não vale: tem de citar este processo ou esta modalidade
    const meu = t => !mod || new RegExp(`0*${+mod[1]}\\s*/\\s*${mod[2]}`).test(t) || (ref.proc && t.includes(ref.proc));
    const reg = [[corpo, 'contrato'], ...txt.filter(x => meu(x.t) && /TERMO DE REFER|AVISO DE|EDITAL/i.test(x.t.slice(0, 1500))).map(x => [x.t, x.nome])].filter(x => x[0]).map(x => [linha(x[0]), x[1]]);
    for (const [t, de] of reg) {
      const cs = [...t.matchAll(/crit[ée]rio de julgamento[^.]{0,80}?((?:menor pre[çc]o|maior desconto|melhor t[ée]cnica|t[ée]cnica e pre[çc]o|maior lance|maior retorno econ[ôo]mico)(?:\s+(?:por\s+(?:item|lote|grupo)|global|unit[áa]rio))?)/gi)];
      let m = cs.sort((x, y) => y[1].length - x[1].length)[0]; if (m) por('criterio', cap(linha(m[1])), de);
      m = t.match(/(empreitada por pre[çc]o (?:global|unit[áa]rio)|empreitada integral|contrata[çc][ãa]o (?:semi-?)?integrada)/i); if (m) por('regime', cap(linha(m[1])), de);
      m = t.match(/fornecimento (?:ser[áa] (?:realizado|efetuado|feito) )?(?:em |de forma )?(parcela [úu]nica|parcelad[ao]|integral|cont[íi]nuo)/i) || t.match(/aquisi[çc][ãa]o (parcelada)/i);
      if (m) por('regime', /[úu]nica/i.test(m[1]) ? 'Fornecimento em parcela única' : 'Fornecimento ' + linha(m[1]).toLowerCase().replace(/a$/, 'o'), de, 'Sugestão pela forma de fornecimento. Confira com o Termo de Referência.');
    }
    for (const x of txt.filter(x => meu(x.t))) {
      const topo = x.t.slice(0, 1800); let m;
      if (/TERMO DE (?:ABERTURA|AUTUA)|AUTUA[ÇC][ÃA]O/i.test(topo) && (m = x.t.match(new RegExp('(?:autu|abert)[\\s\\S]{0,200}?' + DATA, 'i')) || x.t.match(new RegExp(DATA)))) por('autuacao', data(m[1]), x.nome);
      if (/HOMOLOGA|RATIFICA/i.test(topo) && !/^\s*CONTRATO/m.test(topo) && (m = [...x.t.matchAll(local)].pop() || x.t.match(new RegExp('homologa[\\s\\S]{0,200}?' + DATA, 'i')))) por('homologacao', data(m[1]), x.nome);
      if (/AVISO DE (?:DISPENSA|CONTRATA|LICITA)|\bEDITAL\b/i.test(topo) && !/CONTRATO QUE ENTRE SI/i.test(topo)) {
        if ((m = [...x.t.matchAll(local)][0])) por('edital', data(m[1]), x.nome);
        const pz = x.t.match(new RegExp('In[íi]cio:?\\s*' + DATA + '[\\s\\S]{0,25}?T[ée]rmino:?\\s*' + DATA + '(?:\\D{0,12}(\\d{1,2})\\s?[h:]\\s?(\\d{2})?)?', 'i'));
        if (pz) { por('periodo', `${data(pz[1])} a ${data(pz[2])}`, x.nome); if (pz[3]) por('horario', `Até ${z(pz[3], 2)}h${pz[4] || '00'}`, x.nome); }
        m = x.t.match(new RegExp('propostas?[\\s\\S]{0,160}?' + DATA + '[\\s\\S]{0,60}?(?:a|at[ée]|[-–])[\\s\\S]{0,40}?' + DATA, 'i')); if (m) por('periodo', `${data(m[1])} a ${data(m[2])}`, x.nome, 'Confira com o aviso.');
        const h = [...x.t.matchAll(/(\d{1,2})\s?(?:h|:)\s?(\d{2})?(?:\s?min)?/g)].filter(h => /propost|sess[ãa]o|abertura|hor[áa]rio/i.test(x.t.slice(Math.max(0, h.index - 160), h.index)) && +h[1] < 24);
        if (h.length) por('horario', h.slice(0, 2).map(q => `${z(q[1], 2)}h${q[2] || '00'}`).filter((v, i, a) => a.indexOf(v) === i).join(' às '), x.nome, 'Confira com o aviso.');
      }
    }
  }
  const cap = s => s[0].toUpperCase() + s.slice(1).toLowerCase();

  /* ---- .docx e .zip: o navegador já sabe descompactar ---- */
  async function abrirZip(buf) {
    const v = new DataView(buf), u = new Uint8Array(buf); let e = u.length - 22;
    while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('arquivo danificado');
    const itens = []; let p = v.getUint32(e + 16, true);
    for (let i = 0, n = v.getUint16(e + 10, true); i < n; i++) {
      const nl = v.getUint16(p + 28, true), ini = v.getUint32(p + 42, true), bruto = u.subarray(p + 46, p + 46 + nl);
      const metodo = v.getUint16(p + 10, true), tam = v.getUint32(p + 20, true), nome = new TextDecoder().decode(bruto);
      itens.push({ nome, tam: v.getUint32(p + 24, true), ler: async () => {
        const de = ini + 30 + v.getUint16(ini + 26, true) + v.getUint16(ini + 28, true), b = u.slice(de, de + tam);
        return metodo ? new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : b;
      } });
      p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    }
    return itens;
  }
  async function textoDocx(buf) {
    const x = (await abrirZip(buf)).find(i => i.nome === 'word/document.xml'); if (!x) throw new Error('não é um documento do Word');
    const xml = new TextDecoder().decode(await x.ler());
    return xml.replace(/<w:p[ >][\s\S]*?<\/w:p>/g, p => p.replace(/<w:(tab|br)\b[^>]*\/>/g, ' ') + '\n').replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, '').replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
  }
  return { lerFicha, textoDocx, abrirZip, cnpjOk };
})();

/* ===================== Dados ===================== */
const CONT_SIT = {
  ficha:         { nome: 'Conferir ficha', com: 'cpl', tag: 'Ficha em conferência' },
  devolvido:     { nome: 'Devolvidos', com: 'cpl', tag: 'Devolvido à CPL' },
  contabilidade: { nome: 'Aguardando empenho', com: 'contabilidade', tag: 'Aguardando empenho' },
  empenhado:     { nome: 'Empenhados', com: null, tag: 'Empenhado' },
};
// [chave, rótulo da ficha, onde costuma estar, aceita "Não se aplica"]
const CONT_FICHA = [
  ['I — IDENTIFICAÇÃO DO PROCESSO', [['processo', 'Processo Administrativo', 'contrato ou extrato'], ['modalidade', 'Modalidade e N° da Ordem', 'contrato ou extrato'], ['id_contrato', 'ID do Contrato', 'SINC-CONTRATA'],
    ['contrato', 'Nº do Contrato', 'contrato'], ['criterio', 'Critério de Julgamento', 'aviso, edital ou Termo de Referência', 1], ['regime', 'Regime de Execução', 'Termo de Referência', 1]]],
  ['II — DATAS E PRAZOS', [['autuacao', 'Data de Autuação', 'capa ou termo de autuação'], ['edital', 'Data do Edital', 'edital ou aviso', 1], ['periodo', 'Período de Lançamento da Proposta', 'edital ou aviso', 1], ['horario', 'Horário de Recebimento das Propostas', 'edital ou aviso', 1],
    ['homologacao', 'Data da Homologação', 'termo de homologação', 1], ['assinatura', 'Data de Assinatura do Contrato', 'fim do contrato'], ['vigencia', 'Vigência do Contrato', 'contrato ou extrato'], ['publicacao', 'Data de Publicação', 'Diário Oficial']]],
  ['III — PARTES E VALOR', [['credor', 'Licitante Vencedor', 'contrato'], ['cnpj', 'CNPJ', 'contrato'], ['valor', 'Valor do Contrato', 'contrato'], ['dotacao', 'Dotação Orçamentária', 'contrato ou extrato']]],
];
const CONT_CAMPOS = [['objeto', 'Objeto', 'contrato ou extrato'], ...CONT_FICHA.flatMap(g => g[1])];
// Nº do contrato comparável, como cont_num no banco: "01/2026 – semed" = "1/2026-SEMED"
const contNum = s => String(s || '').replace(/[–—]/g, '-').replace(/\s/g, '').toUpperCase().replace(/^0+(\d)/, '$1');
const contDataOk = s => { const m = /^\s*(\d\d)\/(\d\d)\/(\d{4})\s*$/.exec(s || ''); return !!m && !!isoDe(m[1], m[2], m[3]); };
// O que está no banco é o que acabei de mandar? (a resposta pode ter se perdido)
const contIgual = (c, l) => !!c && c.contrato === l.contrato.replace(/\s+/g, ' ') && c.credor === l.credor.replace(/\s+/g, ' ') && c.cnpj === l.cnpj && n2(c.valor) === l.valor && c.arquivos.map(x => x.p).join() === l.arquivos.map(x => x.p).join()
  && CONT_CAMPOS.every(([k]) => (c.d?.[k] || '') === (l.d[k] || ''));
const CONT_COLUNAS = ['contrato', 'credor', 'cnpj', 'valor'], CONT_OBRIG = ['objeto', 'processo', 'contrato', 'assinatura', 'credor', 'cnpj', 'valor', 'dotacao'];
const CONT_MAX = 25 * 1024 * 1024;
let contratos = new Map(), contEmp = new Map(), contCanal = null, contFalha = '', contLendoArq = false;
let contF = null, contBusca = '', contLim = 100;            // filtro e busca da lista
let contAb = null;                            // ficha aberta: { id (nulo = nova), v, lido, arqs: [{ p, n, blob }], avisos, mudou, hist }
let contEmpArq = null;                        // arquivo escolhido na janela do empenho
const contPapel = p => souAdmin() || (podeAbrir('contabilidade') && meuPerfil().cont_papel === p);
const contEdita = c => contPapel('cpl') && ['ficha', 'devolvido'].includes(c.situacao);
const contCnpj = c => /^\d{14}$/.test(c || '') ? c.replace(/(\d\d)(\d{3})(\d{3})(\d{4})(\d\d)/, '$1.$2.$3/$4-$5') : c || '';
const contVal = (c, k) => k === 'valor' ? n2(c.valor) : CONT_COLUNAS.includes(k) ? c[k] : (c.d || {})[k] || '';
const contTexto = (c, k) => { const v = contVal(c, k); return k === 'valor' ? (v == null ? '' : fmt(v)) : k === 'cnpj' ? contCnpj(v) : v; };
const contEmpDe = id => [...contEmp.values()].filter(e => e.contrato_id === id).sort((a, b) => (a.data + a.criado_em).localeCompare(b.data + b.criado_em));
const contDias = c => { const d = Math.floor((Date.now() - new Date(c.situacao_em).getTime()) / 86400000); return d <= 0 ? 'desde hoje' : d === 1 ? 'há 1 dia' : `há ${d} dias`; };

// Carga: junto com o resto do app (buscarTudo). Se só os contratos falharem, o aviso fica na aba e o resto do app continua.
async function contBuscar() {
  if (!podeAbrir('contabilidade') && !temPagamento()) return null; // Compras e Controle só consultam: preenche o processo e o parecer
  contAssinar(); // antes da busca: nada que mude no meio se perde
  try {
    const [a, b] = await Promise.all([todasLinhas('cont_contratos'), todasLinhas('cont_empenhos')]);
    return a && b ? { a, b } : { falha: 'Os contratos ainda não foram ligados no banco. Fale com quem administra o app.' };
  } catch (e) { console.warn('contratos', e); return { falha: 'Não foi possível carregar os contratos: ' + msgErro(e) }; }
}
function contGuardar(r) {
  if (!r) return; contFalha = r.falha || ''; if (r.falha) return; // o que já estava na tela continua
  contratos = new Map(r.a.map(c => [c.id, c])); contEmp = new Map(r.b.map(e => [e.id, e])); contConferirAberto();
}
async function contCarregar() { contGuardar(await contBuscar()); render(); }
function contAssinar() {
  if (contCanal) return;
  const muda = (mapa, ev) => { mudouNaCarga = true; if (ev.eventType === 'DELETE') mapa.delete(ev.old.id); else mapa.set(ev.new.id, ev.new); agendarRender(); contConferirAberto(); };
  contCanal = sb.channel('contabilidade')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cont_contratos' }, ev => muda(contratos, ev))
    .on('postgres_changes', { event: '*', schema: 'public', table: 'cont_empenhos' }, ev => muda(contEmp, ev)).subscribe();
}
function contLimpar() {
  contratos = new Map(); contEmp = new Map(); contF = null; contBusca = ''; contFalha = ''; contLendoArq = false; contLim = 100;
  if (contCanal) { sb.removeChannel(contCanal); contCanal = null; }
  contFechar(true); for (const i of ['contLista', 'contAbas', 'contCorpo', 'contBotoes', 'contTit', 'ceQuem', 'contErro']) { $(i).innerHTML = ''; $(i)._html = null; }
  $('contLendo').hidden = true; $('contBusca').value = ''; $('navCont').hidden = true;
}

/* ===================== Lista ===================== */
// O que está com o meu setor: número no menu
function contSelo() { const n = [...contratos.values()].filter(c => CONT_SIT[c.situacao].com && contPapel(CONT_SIT[c.situacao].com)).length; $('navCont').textContent = n || ''; $('navCont').hidden = !n; }
const contBranco = c => CONT_CAMPOS.filter(([k]) => !contTexto(c, k)).length;
function contRender() {
  const L = [...contratos.values()], n = s => L.filter(c => c.situacao === s).length, cpl = contPapel('cpl');
  // Cada um começa pelo que está com o seu setor
  const f = contF || (contPapel('contabilidade') && (n('contabilidade') || !cpl) ? 'contabilidade' : cpl && n('devolvido') ? 'devolvido' : cpl ? 'ficha' : 'todos');
  const pronto = carga === 'ok' && !contFalha;
  porHtml($('contAbas'), !pronto ? '' : [...['ficha', 'devolvido', 'contabilidade', 'empenhado'].map(k => [k, CONT_SIT[k].nome, n(k)]), ['todos', 'Todos', L.length]]
    .map(([k, t, q]) => `<button data-cf="${k}" class="${k === f ? 'on' : ''}" aria-pressed="${k === f}">${t} <small>${q}</small></button>`).join(''));
  if (!pronto) { porHtml($('contLista'), contFalha ? `<div class="vazio" role="alert">${esc(contFalha)}</div>` : semCarga()); return; }
  const q = paraBusca(contBusca).trim(), qn = q.replace(/\D/g, '');
  const vis = L.filter(c => (q || f === 'todos' || c.situacao === f) && (!q || paraBusca([c.contrato, c.credor, c.d.objeto, c.d.processo, c.d.modalidade, ...contEmpDe(c.id).map(e => e.numero)].join(' ')).includes(q) || (qn.length > 5 && c.cnpj.includes(qn))))
    .sort((a, b) => ['contabilidade', 'ficha', 'devolvido'].includes(a.situacao) && a.situacao === b.situacao ? a.situacao_em.localeCompare(b.situacao_em) : b.situacao_em.localeCompare(a.situacao_em));
  const vazio = { contabilidade: 'Nenhuma ficha aguardando empenho.', ficha: 'Nenhuma ficha para conferir.', devolvido: 'Nenhuma ficha devolvida.', empenhado: 'Nenhum contrato empenhado ainda.', todos: 'Nenhum contrato inserido ainda.' };
  const nome = c => `<button type="button" class="abrir${pc ? ' t1' : ''}" data-cont="${c.id}">${esc(c.contrato || 'Contrato sem número')}</button>`;
  const pend = c => { const b = c.situacao === 'empenhado' ? 0 : contBranco(c); return b ? plu(b, 'campo em branco', 'campos em branco') : ''; };
  const emps = c => contEmpDe(c.id).map(e => 'Empenho ' + esc(e.numero)).join(', '), quando = c => c.situacao === 'empenhado' ? emps(c) : contDias(c);
  const motivo = c => c.situacao === 'devolvido' ? `<div class="aviso">${esc(c.motivo)}</div>` : '';
  porHtml($('contLista'), !vis.length ? `<div class="vazio">${q ? 'Nenhum contrato encontrado.' : vazio[f]}</div>` : (pc
    ? `<table class="tproc"><thead><tr><th>Contrato</th><th class="num">Valor</th><th>Situação</th></tr></thead><tbody>${vis.slice(0, contLim).map(c => `<tr data-cont="${c.id}"><td class="cred">${nome(c)}<div class="sub">${esc(c.credor || 'Sem licitante')}</div><div class="sub contobj">${esc(c.d.objeto || '')}</div>${motivo(c)}</td><td class="num">${fmt(n2(c.valor))}</td><td class="nw">${CONT_SIT[c.situacao].tag}<div class="sub">${[quando(c), pend(c)].filter(Boolean).join(', ')}</div></td></tr>`).join('')}</tbody></table>`
    : vis.slice(0, contLim).map(c => `<div class="proc" data-cont="${c.id}"><div class="t">${nome(c)}<span>${fmt(n2(c.valor))}</span></div><div class="d">${esc(c.credor || 'Sem licitante')}</div><div class="linha2"><span>${CONT_SIT[c.situacao].tag}</span><span>${[quando(c), pend(c)].filter(Boolean).join(', ')}</span></div>${motivo(c)}</div>`).join(''))
    + (vis.length > contLim ? '<div class="row mt"><button class="btn sec" data-cmais>Mostrar mais</button></div>' : ''));
}

/* ===================== Inserir contrato e ler os arquivos ===================== */
async function contTextoPdf(arquivo) {
  const lib = await carregarPdfJs(), pg = [];
  const doc = await lib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 60); i++) {
      const c = await (await doc.getPage(i)).getTextContent(); let t = '';
      for (const it of c.items) t += it.str + (it.hasEOL ? '\n' : ''); // os espaços já vêm como itens próprios
      pg.push(t);
    }
  } finally { doc.destroy(); }
  return pg;
}
// Lê os arquivos escolhidos: PDF e Word entram na leitura; só os PDFs ficam guardados
async function contLer(arquivos, ficha) {
  const docs = [], arqs = [], avisos = [], fila = [];
  for (const f of arquivos) {
    if (!/\.zip$/i.test(f.name)) { fila.push(f); continue; }
    try { for (const i of await LEITOR.abrirZip(await f.arrayBuffer())) if (/\.(pdf|docx)$/i.test(i.nome) && !/(^|\/)(~\$|\.|__MACOSX)/.test(i.nome) && i.tam <= CONT_MAX) fila.push(new File([await i.ler()], i.nome.split('/').pop())); }
    catch (e) { avisos.push(`${f.name}: não foi possível abrir (${msgErro(e)}).`); }
  }
  const fora = [];
  for (const f of fila) {
    if (f.size > CONT_MAX) { avisos.push(`${f.name}: maior que 25 MB, não foi incluído.`); continue; }
    try {
      if (/\.pdf$/i.test(f.name)) {
        const paginas = await contTextoPdf(f); arqs.push({ p: null, n: f.name.slice(0, 160), blob: f });
        if (paginas.join('').replace(/\s/g, '').length < 100) avisos.push(`${f.name}: é uma imagem sem texto. Preencha à mão ou envie a versão com texto.`); else docs.push({ nome: f.name, paginas });
      } else if (/\.docx$/i.test(f.name)) docs.push({ nome: f.name, paginas: [await LEITOR.textoDocx(await f.arrayBuffer())] });
      else if (/\.(rar|7z)$/i.test(f.name)) avisos.push(`${f.name}: extraia a pasta no computador e envie os arquivos de dentro dela (ou um .zip).`);
      else fora.push(f.name);
    } catch (e) { console.warn(f.name, e); avisos.push(`${f.name}: não foi possível ler (${msgErro(e)}).`); }
  }
  if (fora.length) avisos.push(`Não usados na leitura: ${fora.join(', ')}. São lidos PDF e Word (.docx).`);
  return { ...(docs.length ? LEITOR.lerFicha(docs, ficha) : { d: {}, avisos: [] }), arqs, avisosArq: avisos };
}
async function contReceber(arquivos) {
  if (!arquivos.length) return;
  if (!contPapel('cpl')) { toast('Só a CPL insere contratos.'); return; }
  if (contAb && !contAb.edita) { toast('Feche a ficha aberta antes de inserir outro contrato.'); return; }
  if (contAb?.lendo || contLendoArq) return;
  const ab = contAb; contLendoArq = true; renderAcao(); if (ab) { ab.lendo = true; contPintar(); }
  $('contLendo').hidden = false; $('contLendo').textContent = arquivos.length === 1 ? 'Lendo o arquivo…' : `Lendo ${arquivos.length} arquivos…`;
  let r; try { r = await contLer(arquivos, ab?.v); } catch (e) { r = { d: {}, avisos: [], arqs: [], avisosArq: [msgErro(e)] }; }
  $('contLendo').hidden = true; contLendoArq = false; renderAcao();
  if (!usuario || contAb !== ab) return;
  if (ab) { // ficha já aberta: os novos arquivos só completam o que está em branco
    ab.lendo = false; ab.sincVisto = false; contGuardarCampos(); let n = 0;
    const outro = r.d.contrato && ab.v.contrato && r.d.contrato.v.split('-')[0] !== String(ab.v.contrato).replace(/\s/g, '').split('-')[0];
    if (outro) ab.avisos = [`Os arquivos são do contrato ${r.d.contrato.v}, e esta ficha é do ${ab.v.contrato}. Nada foi preenchido nem anexado.`];
    else {
      for (const [k, x] of Object.entries(r.d)) if (!String(ab.v[k] ?? '').trim()) { ab.v[k] = contMostrar(k, x.v); ab.lido[k] = [x.de, x.duvida]; n++; }
      ab.arqs.push(...r.arqs); ab.avisos = [...r.avisosArq, n ? `${n} ${n > 1 ? 'campos preenchidos' : 'campo preenchido'} com os novos arquivos.` : 'Nenhum campo em branco foi encontrado nesses arquivos.']; ab.mudou = true;
    }
    contPintar(); return;
  }
  const v = {}, lido = {}; for (const [k, x] of Object.entries(r.d)) { v[k] = contMostrar(k, x.v); lido[k] = [x.de, x.duvida]; }
  const ja = v.contrato && [...contratos.values()].find(c => contNum(c.contrato) === contNum(v.contrato));
  if (ja) { toast(`O contrato ${v.contrato} já está cadastrado.`, 4000); contAbrir(ja.id); return; }
  contAb = { id: null, v, lido, arqs: r.arqs, avisos: [...r.avisos, ...r.avisosArq], edita: true, mudou: true, hist: [] };
  contPintar(); contAbrirJanela(); contPncp();
}
// Pode soltar arquivos aqui agora? Devolve o texto mostrado ao arrastar
const contRecebe = () => $('contEmp').classList.contains('on') ? 'Soltar a nota de empenho' : contPapel('cpl') && !contFalha && (!contAb || contAb.edita) ? 'Soltar documentos do contrato' : '';
const contMostrar = (k, v) => k === 'valor' ? fmtIn(v) : k === 'cnpj' ? contCnpj(v) : v;

/* ===================== SINC-CONTRATA (TCE-MA) e Diário Oficial ===================== */
// Mural público do SINC-CONTRATA, sem senha: https://sinc-contrata.apps.tcema.tc.br/mural/contrato
const SINC = 'https://sinc-contrata-api.apps.tcema.tc.br/', SINC_ENTE = 2106326; // código do município no mural
const SINC_TIPO = [[/preg[ãa]o/i, 'PE'], [/concorr/i, 'CP'], [/dispensa/i, 'DP'], [/inexig/i, 'IN'], [/chamada|credenc/i, 'CR'], [/ades[ãa]o/i, 'AA']];
async function sincLer(caminho) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 30000);
  try { const r = await fetch(`${SINC}${caminho}&enteId=${SINC_ENTE}&page=0&size=100`, { signal: c.signal }); if (!r.ok) throw new Error('erro ' + r.status); return (await r.json()).content || []; }
  finally { clearTimeout(t); }
}
/* → { contrato, processo } do mural (nulos se não achou) */
async function sincBuscar(v) {
  const alvo = numAno(v.contrato), lic = numAno(v.modalidade), cn = String(v.cnpj || '').replace(/\D/g, ''); if (!alvo) return null;
  const serve = c => c.cnpjEnvio === PNCP_ORGAO && c.anoContrato === alvo.a && parseInt(c.numeroContrato, 10) === alvo.n; // a Câmara usa a mesma numeração
  let ct = (await sincLer(`contrato/filtrar/mural?numeroContrato=${String(alvo.n).padStart(3, '0')}&anoContrato=${alvo.a}`)).find(serve);
  if (!ct && cn) ct = (await sincLer(`contrato/filtrar/mural?contratado=${cn}&anoContrato=${alvo.a}`)).find(serve); // número digitado de outro jeito no SINC
  const tipo = SINC_TIPO.find(([re]) => re.test(v.modalidade || ''))?.[1]; let pr = null;
  if (ct?.idProcedimento) pr = (await sincLer(`procedimento/filtrar/mural?idProcedimento=${encodeURIComponent(ct.idProcedimento)}`)).find(p => p.idProcedimento === ct.idProcedimento);
  else if (lic && tipo) pr = (await sincLer(`procedimento/filtrar/mural?numeroProcedimento=${lic.n}&anoProcedimento=${lic.a}`)).find(p => p.cnpjEnvio === PNCP_ORGAO && p.tipoProcedimento === tipo);
  return { contrato: ct || null, processo: pr || null };
}
async function diarioBuscar(v) {
  const n = numAno(v.contrato); if (!n) return null;
  const { data, error } = await sb.functions.invoke('diario', { body: { contrato: `${String(n.n).padStart(3, '0')}/${n.a}` } });
  if (error || !data) throw new Error('consulta indisponível'); if (data.erro) throw new Error(data.erro);
  return data;
}

/* ===================== PNCP ===================== */
// Consulta pública, sem senha, direto do aparelho. Completa só o que está em branco e nunca troca o que alguém preencheu.
const PNCP = 'https://pncp.gov.br/api/', PNCP_ORGAO = '01612336000178'; // o PNCP reúne todas as secretarias e fundos no CNPJ da Prefeitura
const PNCP_MODAL = [[/preg[ãa]o eletr/i, 6], [/preg[ãa]o/i, 7], [/concorr[êe]ncia eletr/i, 4], [/concorr/i, 5], [/dispensa/i, 8], [/inexig/i, 9]];
async function pncpLer(caminho, como = 'json') {
  let erro; // o PNCP às vezes leva mais de 30 segundos ou falha na primeira tentativa
  for (let k = 0; k < 2; k++) {
    const c = new AbortController(), t = setTimeout(() => c.abort(), 60000);
    try {
      const x = await fetch(PNCP + caminho, { signal: c.signal });
      if (x.status === 404 || x.status === 204) return null;
      if (!x.ok) throw new Error('o PNCP respondeu com erro ' + x.status);
      return como === 'json' ? await x.json() : await x.blob();
    } catch (e) { erro = e.name === 'AbortError' ? new Error('o PNCP demorou demais para responder') : e instanceof TypeError ? new Error('sem conexão com o PNCP') : e; } finally { clearTimeout(t); }
  }
  throw erro;
}
async function pncpLista(caminho) {
  const L = []; for (let p = 1; p <= 10; p++) { const j = await pncpLer(`${caminho}&pagina=${p}&tamanhoPagina=50`); if (!j?.data) break; L.push(...j.data); if (p >= j.totalPaginas) break; }
  return L;
}
const numAno = t => { const m = String(t || '').match(/(\d+)\s*\/\s*(20\d\d)/); return m ? { n: +m[1], a: +m[2] } : null; };
const pncpDia = d => d.toISOString().slice(0, 10).replace(/-/g, '');
/* compraSinc: licitação no PNCP informada pelo SINC-CONTRATA, que dispensa a parte lenta da busca
   v: { contrato, processo, modalidade, assinatura, cnpj, valor } → { achados: { campo: [valor, origem, dúvida] }, avisos: [] } */
async function pncpBuscar(v, compraSinc) {
  const alvo = numAno(v.contrato), lic = numAno(v.modalidade), achados = {}, avisos = [], por = (k, x, de, d = '') => { if (x && !achados[k]) achados[k] = [x, de, d]; };
  const dia = s => s ? s.slice(0, 10).split('-').reverse().join('/') : '', hora = s => s ? s.slice(11, 16).replace(':', 'h') : '';
  const m = String(v.assinatura || '').match(/(\d\d)\/(\d\d)\/(\d{4})/), ass = m ? new Date(Date.UTC(+m[3], m[2] - 1, +m[1])) : alvo ? new Date(Date.UTC(alvo.a, 0, 1)) : null;
  if (!alvo || !ass) return { achados, avisos: ['Para buscar no PNCP, preencha o número do contrato e a data de assinatura.'] };
  const soma = (d, n) => new Date(d.getTime() + n * 86400000), hj = new Date(), fim = soma(ass, 360) < hj ? soma(ass, 360) : hj;
  // 1. O contrato, pela data de publicação (nunca antes da assinatura)
  const cs = ass <= hj ? await pncpLista(`consulta/v1/contratos?dataInicial=${pncpDia(ass)}&dataFinal=${pncpDia(fim)}&cnpjOrgao=${PNCP_ORGAO}`) : [];
  const ct = cs.find(c => c.anoContrato === alvo.a && +(String(c.numeroContratoEmpenho).match(/\d+/) || [])[0] === alvo.n);
  let compra = compraSinc || ct && (ct.numeroControlePncpCompra || ct.numeroControlePNCPCompra);
  if (ct) {
    por('publicacao', dia(ct.dataPublicacaoPncp), 'PNCP', 'Data em que o contrato entrou no PNCP. A do Diário Oficial pode ser outra.');
    por('assinatura', dia(ct.dataAssinatura), 'PNCP');
    const val = parseNum(v.valor), cn = String(v.cnpj || '').replace(/\D/g, '');
    if (val && ct.valorGlobal && Math.abs(val - ct.valorGlobal) > 0.009) avisos.push(`O valor no PNCP é ${fmt(ct.valorGlobal)}, diferente do da ficha.`);
    if (cn && ct.niFornecedor && cn !== ct.niFornecedor) avisos.push(`O fornecedor no PNCP é ${contCnpj(ct.niFornecedor)}, diferente do CNPJ da ficha.`);
    if (m && ct.dataAssinatura && dia(ct.dataAssinatura) !== m[0]) avisos.push(`A assinatura no PNCP está como ${dia(ct.dataAssinatura)}, diferente da ficha.`);
  } else avisos.push(`O contrato ${v.contrato} ainda não aparece no PNCP.`);
  // 2. Sem o contrato, procura a licitação pelo número (ou por outro contrato do mesmo processo)
  if (!compra && v.processo) { const p = numAno(v.processo), irmao = p && cs.find(c => { const q = numAno(c.processo); return q && q.n === p.n && q.a === p.a; }); compra = irmao && (irmao.numeroControlePncpCompra || irmao.numeroControlePNCPCompra); }
  const cod = PNCP_MODAL.find(([re]) => re.test(v.modalidade || ''))?.[1];
  if (!compra && lic && cod) for (const [de, ate] of [[120, 0], [360, 121]]) {
    const L = await pncpLista(`consulta/v1/contratacoes/publicacao?dataInicial=${pncpDia(soma(ass, -de))}&dataFinal=${pncpDia(ate ? soma(ass, -ate) : fim)}&codigoModalidadeContratacao=${cod}&cnpj=${PNCP_ORGAO}`);
    compra = L.find(c => c.anoCompra === lic.a && +(String(c.numeroCompra).match(/\d+/) || [])[0] === lic.n)?.numeroControlePNCP; if (compra) break;
  }
  const k = String(compra || '').match(/^(\d{14})-1-(\d+)\/(\d{4})$/);
  if (!k) { avisos.push('Não encontrei a licitação deste contrato no PNCP.'); return { achados, avisos }; }
  // 3. Dados e documentos da licitação
  const base = `orgaos/${k[1]}/compras/${k[3]}/${+k[2]}`;
  const [c, itens, arqs] = await Promise.all([pncpLer('consulta/v1/' + base), pncpLer(`pncp/v1/${base}/itens?pagina=1&tamanhoPagina=500`), pncpLer(`pncp/v1/${base}/arquivos`)]);
  const docs = [];
  for (const a of (arqs || []).filter(a => a.statusAtivo !== false && /edital|aviso|autoriza|homolog|ratific|refer[êe]ncia/i.test(a.tipoDocumentoNome + ' ' + a.titulo)).slice(0, 5)) {
    try { // o aviso ou edital traz o período, o horário e o critério completos
      const b = await pncpLer(`pncp/v1/${base}/arquivos/${a.sequencialDocumento}`, 'blob'); if (!b || b.size > CONT_MAX) continue;
      const ini = new TextDecoder('latin1').decode(await b.slice(0, 5).arrayBuffer()), nome = `${a.tipoDocumentoNome} (PNCP)`;
      if (ini.startsWith('%PDF')) docs.push({ nome, paginas: await contTextoPdf(b) });
      else if (ini.startsWith('PK')) for (const i of (await LEITOR.abrirZip(await b.arrayBuffer())).filter(i => /\.pdf$/i.test(i.nome) && i.tam <= CONT_MAX).slice(0, 5)) docs.push({ nome, paginas: await contTextoPdf(new Blob([await i.ler()])) });
    } catch (e) { console.warn('PNCP, documento', a.titulo, e); }
  }
  if (docs.length) for (const [campo, x] of Object.entries(LEITOR.lerFicha(docs, v).d)) if (['criterio', 'regime', 'edital', 'periodo', 'horario', 'homologacao', 'autuacao'].includes(campo)) por(campo, x.v, x.de, x.duvida);
  const cr = [...new Set((itens || []).map(i => i.criterioJulgamentoNome).filter(Boolean))]; if (cr.length === 1) por('criterio', cr[0], 'PNCP');
  if (c?.dataAberturaProposta && c.dataEncerramentoProposta) { por('periodo', `${dia(c.dataAberturaProposta)} a ${dia(c.dataEncerramentoProposta)}`, 'PNCP'); por('horario', `Até ${hora(c.dataEncerramentoProposta)}`, 'PNCP'); }
  if (c && !/inexig/i.test(c.modalidadeNome)) por('edital', dia(c.dataPublicacaoPncp), 'PNCP', 'Data em que o edital ou aviso entrou no PNCP. A do documento pode ser outra.');
  const it = (itens || []).find(i => i.temResultado);
  if (it) { const rs = await pncpLer(`pncp/v1/${base}/itens/${it.numeroItem}/resultados`); por('homologacao', dia(rs?.[0]?.dataResultado), 'PNCP', 'Data do resultado informada no PNCP. Confira com o termo de homologação.'); }
  else avisos.push('O resultado desta licitação ainda não foi lançado no PNCP, por isso não há data de homologação.');
  return { achados, avisos };
}
// Busca em segundo plano: a pessoa continua conferindo a ficha enquanto os sites respondem
async function contPncp() {
  const a = contAb; if (!a?.edita || a.pncp) return;
  contGuardarCampos(); a.pncp = 'Buscando no SINC-CONTRATA e no Diário Oficial…'; contPncpMostrar();
  const novos = [], avisos = [], aqui = () => contAb === a && a.edita, erro = (onde, e) => avisos.push(`${onde}: não foi possível consultar agora (${e?.name === 'AbortError' ? 'demorou demais' : e instanceof TypeError ? 'sem conexão' : msgErro(e)}).`);
  // Completa o que está em branco. Uma sugestão da leitura (com dúvida) dá lugar ao dado oficial quando "troca" é verdadeiro
  const usar = (k, v, de, duv = '', troca = false) => {
    if (!v || !aqui()) return; contGuardarCampos();
    if (String(a.v[k] || '').trim() && !(troca && a.lido[k]?.[1])) return;
    a.v[k] = v; a.lido[k] = [de, duv]; a.mudou = true; const rot = CONT_CAMPOS.find(c => c[0] === k)[1]; if (!novos.includes(rot)) novos.push(rot);
    const x = $('cf_' + k); if (x) { x.value = v; $('contCorpo').querySelector(`[data-dica="${k}"]`).innerHTML = contDica(k, v, a.lido[k]); }
  };
  const [si, di] = await Promise.allSettled([sincBuscar({ ...a.v }), diarioBuscar({ ...a.v })]);
  if (!aqui()) { a.pncp = ''; return; }
  const s = si.value, d = di.value, S = 'SINC-CONTRATA';
  if (si.status === 'rejected') erro(S, si.reason);
  else if (s) {
    const c = s.contrato, dia = t => t ? t.slice(0, 10).split('-').reverse().join('/') : '';
    a.sinc = c ? { achou: true, id: c.idContrato.trim(), status: c.statusMuralStr || '', em: dia(c.dataEnvio) } : { achou: false };
    if (c) {
      usar('id_contrato', c.idContrato.trim(), S);
      const val = parseNum(a.v.valor), cn = String(a.v.cnpj || '').replace(/\D/g, '');
      if (val && c.valor && Math.abs(val - c.valor) > 0.009) avisos.push(`O valor no ${S} é ${fmt(c.valor)}, diferente do da ficha.`);
      if (cn && c.contratado && cn !== c.contratado) avisos.push(`O contratado no ${S} é ${contCnpj(c.contratado)}, diferente do CNPJ da ficha.`);
      if (a.v.assinatura && c.dataAssinatura && dia(c.dataAssinatura) !== a.v.assinatura.trim()) avisos.push(`A assinatura no ${S} está como ${dia(c.dataAssinatura)}, diferente da ficha.`);
    }
    const rg = s.processo?.nomeRegimeExecucao; if (rg && !/outros|nenhum/i.test(rg)) usar('regime', rg, S, '', true);
  }
  if (di.status === 'rejected') erro('Diário Oficial', di.reason);
  else if (d?.achou) {
    const de = 'Diário Oficial' + (d.edicao ? ' nº ' + d.edicao : ''); usar('publicacao', d.data, de);
    const n = numAno(a.v.contrato); for (const [k, x] of Object.entries(LEITOR.lerFicha([{ nome: de, paginas: [`EXTRATO DO CONTRATO Nº ${n.n}/${n.a}\n${d.texto}`] }], a.v).d)) if (k !== 'contrato') usar(k, contMostrar(k, x.v), de, x.duvida);
  } else if (d) avisos.push('Não encontrei o extrato deste contrato no Diário Oficial.');
  a.pncp = 'Buscando no PNCP… pode levar até um minuto.'; contPncpMostrar();
  try { const r = await pncpBuscar({ ...a.v }, s?.processo?.idContratacaoPncp); for (const [k, [v, de, duv]] of Object.entries(r.achados)) usar(k, v, de, duv); avisos.push(...r.avisos); }
  catch (e) { erro('PNCP', e); }
  const pr = s?.processo;
  if (pr) { if (pr.nomeCriterio && !/nenhum|outros/i.test(pr.nomeCriterio)) usar('criterio', pr.nomeCriterio, S); if (pr.dataPublicacao && !/inexig/i.test(a.v.modalidade || '')) usar('edital', pr.dataPublicacao.split('-').reverse().join('/'), S, 'Data de publicação do edital ou aviso. A do documento pode ser outra.'); }
  a.pncp = ''; if (!aqui()) return;
  a.pncpInfo = [novos.length ? `Preenchido pela busca: ${novos.join(', ')}.` : 'A busca não trouxe nada novo para a ficha.', ...avisos];
  contPncpMostrar();
}
function contPncpMostrar() {
  const a = contAb, b = $('contPncp'); if (!a || !b) return;
  b.disabled = !!a.pncp; b.innerHTML = a.pncp ? '<span class="spin"></span>&nbsp;Buscando…' : 'Buscar no SINC, PNCP e Diário';
  $('contPncpInfo').innerHTML = (a.pncp ? [a.pncp] : a.pncpInfo || []).map(t => `<p>${esc(t)}</p>`).join('');
  if (a.sinc && !a.pncp) {
    const q = a.sinc, bom = q.achou && /aceita/i.test(q.status);
    if (bom && !a.sincVisto) { $('contSinc').checked = true; a.sincVisto = true; }
    $('contSincInfo').className = 'cdica' + (bom ? '' : ' am');
    $('contSincInfo').innerHTML = bom ? `Conferido no mural do SINC-CONTRATA: ${esc(q.id)}, enviado em ${esc(q.em)}.` : (q.achou ? `O contrato está no SINC-CONTRATA com a situação "${esc(q.status)}".` : 'Este contrato ainda não aparece no mural do SINC-CONTRATA.');
  }
  const n = CONT_CAMPOS.filter(([k]) => !String(a.v[k] || '').trim()).length; $('contFalta').textContent = n ? `${n} de ${CONT_CAMPOS.length} campos em branco` : 'completa';
}

/* ===================== Ficha aberta ===================== */
function contDica(k, val, lido) {
  const [, , onde, na] = CONT_CAMPOS.find(c => c[0] === k), [de, duv] = lido || [];
  return duv ? `<span class="cdica am">${esc(duv)}</span>` : de && val ? `<span class="cdica">Lido em: ${esc(de)}</span>`
    : !val ? `<span class="cdica">Não encontrado. Costuma estar em: ${esc(onde)}.${na ? ` <button type="button" class="link" data-na="${k}">Não se aplica</button>` : ''}</span>` : '';
}
function contAbrirJanela() { $('contSheet').classList.add('on'); $('contCorpo').scrollTo(0, 0); }
async function contAbrir(id) {
  const c = contratos.get(id); if (!c) return;
  const v = {}; for (const [k] of CONT_CAMPOS) v[k] = contMostrar(k, contVal(c, k) ?? '');
  contAb = { id, v, lido: c.d.lido || {}, arqs: c.arquivos.map(a => ({ ...a })), avisos: [], edita: contEdita(c), mudou: false, base: c.alterado_em, sit: c.situacao, hist: null };
  contPintar(); contAbrirJanela(); contHistorico(id);
}
async function contHistorico(id) {
  const { data } = await sb.from('cont_historico').select('*').eq('contrato_id', id).order('em');
  if (contAb?.id !== id) return;
  contAb.hist = data || [];
  $('contHist').innerHTML = contAb.hist.length ? `<b>Histórico</b><ul class="hist">${contAb.hist.map(h => `<li>${dataHora(h.em)}: ${esc(h.o_que)}${h.obs ? ': ' + esc(h.obs) : ''} (${esc(h.por_nome || '?')})</li>`).join('')}</ul>` : '';
}
function contFechar(jogaFora) {
  if (!jogaFora && contAb?.mudou) { confirmar('Fechar sem salvar?', 'O que foi preenchido nesta ficha será perdido.', 'Fechar sem salvar', true).then(ok => { if (ok) contFechar(true); }); return; }
  contAb = null; $('contSheet').classList.remove('on'); contFecharEmp();
}
// Alguém mexeu no contrato que está aberto aqui
function contConferirAberto() {
  if (!contAb?.id || contAb.gravando || contAb.pncp) return;
  const c = contratos.get(contAb.id);
  if (!c) { contFechar(true); toast('Este contrato foi excluído por outra pessoa.'); return; }
  if (contAb.mudou && c.alterado_em !== contAb.base) { $('contErro').textContent = `${c.alterado_por_nome || 'Outra pessoa'} alterou esta ficha agora. Feche e abra de novo para ver a versão atual.`; return; }
  if (!contAb.mudou) contAbrirMesmo();
}
function contAbrirMesmo() { const { id, sinc, sincVisto, pncpInfo } = contAb, y = $('contCorpo').scrollTop; contAb = null; contAbrir(id); if (contAb) { Object.assign(contAb, { sinc, sincVisto, pncpInfo }); contPncpMostrar(); } $('contCorpo').scrollTo(0, y); }
function contPintar() {
  const a = contAb, c = a.id ? contratos.get(a.id) : null, s = c && CONT_SIT[c.situacao], cont = contPapel('contabilidade');
  $('contTit').textContent = a.id ? `Contrato ${c.contrato || 'sem número'}` : 'Novo contrato';
  const campo = ([k, rot]) => {
    const id = 'cf_' + k, val = a.v[k] || '', longo = ['objeto', 'dotacao', 'vigencia'].includes(k), dica = contDica(k, val, a.lido[k]);
    return `<div class="${longo ? 'cheia' : ''}"><label for="${id}">${esc(rot)}${CONT_OBRIG.includes(k) ? ' <span class="sr">(obrigatório)</span>' : ''}</label>${longo
      ? `<textarea id="${id}" data-c="${k}" rows="${{ vigencia: 2, dotacao: 3 }[k] || 4}" maxlength="4000">${esc(val)}</textarea>` : `<input type="text" id="${id}" data-c="${k}" value="${esc(val)}" maxlength="${k === 'contrato' ? 60 : 200}" autocomplete="off" ${['valor', 'cnpj'].includes(k) ? 'inputmode="decimal"' : ''}>`}<div data-dica="${k}">${dica}</div></div>`;
  };
  const arqs = a.arqs.map((x, i) => `<li><button type="button" class="link" data-ver="${i}">${esc(x.n)}</button>${a.edita ? `<button type="button" class="lnk per" data-tira="${i}" aria-label="Remover ${esc(x.n)}">Remover</button>` : ''}</li>`).join('');
  const emps = c ? contEmpDe(c.id) : [], total = r2(emps.reduce((t, e) => t + Number(e.valor), 0));
  $('contCorpo').innerHTML =
    (s ? `<p class="contsit"><b class="${c.situacao === 'devolvido' ? 'ruim' : ''}">${s.tag}</b>, ${contDias(c)}</p>` : '') +
    (c?.situacao === 'devolvido' ? `<div class="aviso" role="alert">Motivo da devolução: ${esc(c.motivo)}</div>` : '') +
    (a.avisos.length ? `<div class="contav" role="status">${a.avisos.map(t => `<p>${esc(t)}</p>`).join('')}</div>` : '') +
    (emps.length || c?.situacao === 'contabilidade' ? `<h3 class="ajh">Nota de empenho</h3>` + (emps.map(e => `<div class="ret contemp"><div><b>Nº ${esc(e.numero)}</b><div class="d">${dataDia(e.data)}, ${fmt(n2(e.valor))}, anexada por ${esc(e.criado_por_nome || '?')}</div></div><div class="row"><button type="button" class="btn sec" data-vemp="${e.id}">Abrir</button>${cont ? `<button type="button" class="btn per" data-temp="${e.id}">Retirar</button>` : ''}</div></div>`).join('') || '<p class="muted">Ainda não anexada.</p>') +
      (emps.length > 1 || (emps.length && total !== n2(c.valor)) ? `<p class="muted">Total empenhado: ${fmt(total)} de ${fmt(n2(c.valor))}.</p>` : '') : '') +
    `<h3 class="ajh">Documentos</h3>${arqs ? `<ul class="contarq">${arqs}</ul>` : '<p class="muted">Nenhum PDF anexado.</p>'}` +
    (a.edita ? `<div class="contmais"><button type="button" class="btn sec peq" id="contMais" ${a.lendo ? 'disabled' : ''}>${a.lendo ? '<span class="spin"></span>&nbsp;Lendo…' : 'Enviar mais documentos'}</button> <button type="button" class="btn sec peq" id="contPncp"></button></div><div id="contPncpInfo" class="dica-campo" role="status"></div><p class="dica-campo">Aviso, homologação, Termo de Referência e Diário Oficial completam os campos em branco.</p>` : '') +
    (a.edita ? `<h3 class="ajh">Ficha <span class="muted" id="contFalta"></span></h3>${campo(CONT_CAMPOS[0])}` + CONT_FICHA.map(([t, L]) => `<h4 class="contsec">${t}</h4><div class="contg">${L.map(campo).join('')}</div>`).join('') +
      '<label class="check contsinc"><input type="checkbox" id="contSinc"> <span>Este contrato já está cadastrado no SINC-CONTRATA</span></label><span id="contSincInfo"></span><p class="dica-campo">A ficha afirma esse cadastro. Marque só depois de feito; é exigido para encaminhar.</p>'
      : `<h3 class="ajh">Ficha</h3><dl class="contdl"><div><dt>Objeto</dt><dd>${esc(a.v.objeto)}</dd></div>${CONT_FICHA.map(([t, L]) => `<div class="contsec">${t}</div>` + L.map(([k, r]) => `<div><dt>${r}</dt><dd>${esc(contTexto(c, k)) || '<span class="muted">em branco</span>'}</dd></div>`).join('')).join('')}</dl>`) +
    `<div id="contHist" class="mt"></div>` + (c && a.edita ? '<button type="button" class="link-per" id="contExcluir">Excluir contrato…</button>' : '');
  const b = [];
  if (c) b.push(`<button type="button" class="btn sec" id="contPdf">Ficha em PDF</button>`);
  if (a.edita) b.push('<button type="button" class="btn sec" id="contSalvar">Salvar</button>', '<button type="button" class="btn" id="contEnc">Encaminhar à Contabilidade</button>');
  if (c?.situacao === 'contabilidade' && contPapel('cpl')) b.push('<button type="button" class="btn sec" id="contRec">Recolher para corrigir</button>');
  if (c?.situacao === 'contabilidade' && cont) b.push('<button type="button" class="btn per" id="contDev">Devolver à CPL</button>');
  if (cont && ['contabilidade', 'empenhado'].includes(c?.situacao)) b.push(`<button type="button" class="btn${emps.length ? ' sec' : ''}" id="contAnexar">${emps.length ? 'Anexar outro empenho' : 'Anexar nota de empenho'}</button>`);
  $('contBotoes').innerHTML = b.join(''); $('contBotoes').hidden = !b.length; $('contErro').textContent = '';
  contPncpMostrar();
  if (a.hist?.length) contHistorico(a.id);
}
function contGuardarCampos() { if (contAb?.edita) $('contCorpo').querySelectorAll('[data-c]').forEach(x => contAb.v[x.dataset.c] = x.value); }
function contErroCampo(k, t) { $('contErro').textContent = t; const x = $('cf_' + k); if (x) { x.focus(); x.scrollIntoView({ block: 'center' }); } return null; }
async function contSalvar() {
  const a = contAb; if (!a?.edita || a.gravando || a.lendo) return null;
  contGuardarCampos(); $('contErro').textContent = '';
  const v = Object.fromEntries(Object.entries(a.v).map(([k, x]) => [k, String(x || '').trim()]));
  if (!v.contrato) return contErroCampo('contrato', 'Informe o número do contrato.');
  if (valorInvalido(v.valor)) return contErroCampo('valor', 'Valor inválido. Use o formato 31.520,50.');
  const cnpj = (v.cnpj || '').replace(/\D/g, '');
  if (cnpj && !(LEITOR.cnpjOk(cnpj) || cnpj.length === 11)) return contErroCampo('cnpj', 'O CNPJ não passa na conferência dos dígitos. Compare com o contrato.');
  a.gravando = true; contTravar(true); const subidos = [];
  try {
    if (!a.id && a.novoId && a.tentou) { // a tentativa anterior pode ter gravado sem a resposta chegar: continua a mesma ficha
      const { data, error } = await sb.from('cont_contratos').select('*').eq('id', a.novoId); if (error) throw error;
      if (data[0]) { a.id = data[0].id; a.base = data[0].alterado_em; a.sit = data[0].situacao; contratos.set(a.id, data[0]); }
    }
    for (const x of a.arqs) if (!x.p && !x.novo) {
      const p = `contratos/${crypto.randomUUID()}.pdf`, up = await sb.storage.from('contabilidade').upload(p, x.blob, { contentType: 'application/pdf', upsert: false });
      if (up.error) throw up.error; subidos.push(p); x.novo = p;
    }
    const d = { lido: {} }; for (const [k] of CONT_CAMPOS) { if (!CONT_COLUNAS.includes(k) && v[k]) d[k] = v[k]; if (v[k] && a.lido[k]) d.lido[k] = a.lido[k]; }
    const linha = { contrato: v.contrato, credor: v.credor || '', cnpj, valor: parseNum(v.valor), d, arquivos: a.arqs.map(x => ({ p: x.p || x.novo, n: x.n })) };
    const antes = a.id ? contratos.get(a.id)?.arquivos || [] : [];
    const id = a.id || (a.novoId ||= crypto.randomUUID()); a.tentou = true;
    let { data, error } = a.id ? await sb.from('cont_contratos').update(linha).eq('id', id).eq('alterado_em', a.base).select() : await sb.from('cont_contratos').insert({ id, ...linha }).select();
    if (error ? semRede(error) : !data.length) { const g = (await sb.from('cont_contratos').select('*').eq('id', id)).data?.[0]; if (contIgual(g, linha)) { data = [g]; error = null; } }
    if (error) throw error;
    if (!data.length) throw new Error('Outra pessoa alterou esta ficha agora. Feche e abra de novo para ver a versão atual.');
    const c = data[0]; contratos.set(c.id, c);
    for (const x of a.arqs) if (x.novo) { x.p = x.novo; delete x.novo; delete x.blob; }
    const tirados = antes.map(x => x.p).filter(p => !c.arquivos.some(y => y.p === p)); if (tirados.length) sb.storage.from('contabilidade').remove(tirados).catch(() => { });
    a.id = c.id; a.base = c.alterado_em; a.sit = c.situacao; a.mudou = false; a.avisos = [];
    render(); return c;
  } catch (e) {
    // Sem internet, a ficha pode ter sido gravada: os PDFs enviados ficam e são usados na próxima tentativa
    if (!semRede(e)) { if (subidos.length) sb.storage.from('contabilidade').remove(subidos).catch(() => { }); a.arqs.forEach(x => delete x.novo); }
    if (contAb === a) $('contErro').textContent = 'Não foi salvo: ' + msgErro(e); return null;
  } finally { a.gravando = false; contTravar(false); }
}
function contTravar(t) { $('contBotoes').querySelectorAll('button').forEach(b => b.disabled = t); }
async function contRpc(fn, args, aviso) {
  const a = contAb; if (!a || a.gravando) return false;
  a.gravando = true; contTravar(true); $('contErro').textContent = '';
  try {
    const { data, error } = await sb.rpc(fn, args); if (error) throw error;
    contratos.set(data.id, data); render(); toast(aviso, 3500); return true;
  } catch (e) { $('contErro').textContent = msgErro(e); return false; } finally { a.gravando = false; contTravar(false); }
}
async function contEncaminhar() {
  contGuardarCampos(); const a = contAb, faltaO = CONT_OBRIG.filter(k => !String(a.v[k] || '').trim());
  if (faltaO.length) { contErroCampo(faltaO[0], 'Falta preencher: ' + faltaO.map(k => CONT_CAMPOS.find(c => c[0] === k)[1]).join(', ') + '.'); return; }
  if (!contDataOk(a.v.assinatura)) { contErroCampo('assinatura', 'A data de assinatura não existe. Escreva como 05/03/2026.'); return; }
  if (!a.arqs.length) { $('contErro').textContent = 'Anexe o PDF do contrato antes de encaminhar.'; return; }
  if (!$('contSinc').checked) { $('contErro').textContent = 'Marque a confirmação do cadastro no SINC-CONTRATA.'; $('contSinc').focus(); return; }
  if (a.sinc && !a.sinc.achou && !await confirmar('Encaminhar sem o cadastro no SINC-CONTRATA?', 'A ficha vai afirmar que o contrato já está no SINC-CONTRATA, mas ele não aparece no mural público.', 'Encaminhar assim', true)) return;
  const br = CONT_CAMPOS.filter(([k]) => !String(a.v[k] || '').trim()).map(c => c[1]);
  if (br.length && !await confirmar('Encaminhar com campos em branco?', br.join('\n'), 'Encaminhar assim')) return;
  if (contAb !== a || !await contSalvar()) return;
  if (await contRpc('cont_encaminhar', { p_id: a.id, p_sinc: true }, 'Ficha encaminhada à Contabilidade.')) contFechar(true);
}
async function contVerArquivo(caminho, blob) {
  if (blob) { window.open(URL.createObjectURL(blob), '_blank'); return; }
  const w = window.open('', '_blank'); // abre já no clique (senão o navegador bloqueia a janela)
  const { data } = await sb.storage.from('contabilidade').createSignedUrl(caminho, 600);
  if (!data) { if (w) w.close(); toast('Não foi possível abrir o arquivo.'); return; }
  if (w) w.location.href = data.signedUrl; else location.href = data.signedUrl;
}

/* ===================== Nota de empenho ===================== */
function contAbrirEmp() {
  const c = contratos.get(contAb.id), ja = contEmpDe(c.id).reduce((t, e) => t + Number(e.valor), 0), resta = r2(n2(c.valor) - ja);
  contEmpArq = null; $('ceNum').value = ''; $('ceData').value = hojeISO(); $('ceData').max = hojeISO(); $('ceValor').value = resta > 0 ? fmtIn(resta) : ''; $('ceArqNome').textContent = 'Nenhum arquivo escolhido'; $('ceErro').textContent = '';
  $('ceQuem').textContent = `Contrato ${c.contrato}, ${c.credor}`; $('contEmp').classList.add('on'); setTimeout(() => $('ceNum').focus(), 50);
}
function contFecharEmp() { contEmpArq = null; $('contEmp').classList.remove('on'); }
function contArqEmp(f) {
  if (!f) return; const ext = (f.name.match(/\.(pdf|jpe?g|png)$/i) || [])[1];
  if (!ext) { $('ceErro').textContent = 'Envie a nota em PDF, JPG ou PNG.'; return; }
  if (f.size > CONT_MAX) { $('ceErro').textContent = 'O arquivo passa de 25 MB.'; return; }
  contEmpArq = { f, ext: ext.toLowerCase().replace('jpeg', 'jpg') }; $('ceArqNome').textContent = f.name; $('ceErro').textContent = '';
}
async function contGravarEmp() {
  const a = contAb, c = contratos.get(a?.id), num = $('ceNum').value.trim(), val = parseNum($('ceValor').value), dia = $('ceData').value, er = t => { $('ceErro').textContent = t; };
  if (!c || $('ceOk').disabled) return;
  if (!num) return er('Informe o número do empenho.'); if (!dia) return er('Informe a data do empenho.'); if (dataRuim(dia)) return er('Confira a data do empenho: ela não pode ser futura.'); if (!val || val <= 0) return er('Informe o valor do empenho. Exemplo: 31.520,50.'); if (!contEmpArq) return er('Escolha o arquivo da nota de empenho.');
  const total = r2(contEmpDe(c.id).reduce((t, e) => t + Number(e.valor), 0) + val);
  if (total > n2(c.valor) && !await confirmar('Empenho maior que o contrato?', `O total empenhado ficaria em ${fmt(total)}, e o contrato é de ${fmt(n2(c.valor))}.`, 'Anexar assim')) return;
  if (contAb !== a || !contEmpArq) return;
  $('ceOk').disabled = true; er('');
  const p = `empenhos/${crypto.randomUUID()}.${contEmpArq.ext}`;
  try {
    const up = await sb.storage.from('contabilidade').upload(p, contEmpArq.f, { contentType: { pdf: 'application/pdf', jpg: 'image/jpeg', png: 'image/png' }[contEmpArq.ext], upsert: false }); if (up.error) throw up.error;
    const { data, error } = await sb.rpc('cont_empenhar', { p_id: c.id, p_numero: num, p_data: dia, p_valor: val, p_arquivo: p });
    if (error) { // a resposta pode ter se perdido depois de gravar: só apaga o arquivo se a nota não entrou
      const g = semRede(error) ? await sb.from('cont_empenhos').select('*').eq('arquivo', p) : null;
      if (!g?.data?.length) { if (g && !g.error || !semRede(error)) sb.storage.from('contabilidade').remove([p]).catch(() => { }); throw error; }
    }
    if (data) contratos.set(data.id, data); contFecharEmp(); toast('Nota de empenho anexada.', 3500); await contCarregar(); if (contAb === a) contAbrirMesmo();
  } catch (e) { er('Não foi salvo: ' + msgErro(e)); } finally { $('ceOk').disabled = false; }
}
async function contTirarEmp(id) {
  const e = contEmp.get(id); if (!e || !await confirmar('Retirar a nota de empenho?', `Nº ${e.numero}, ${fmt(n2(e.valor))}. O arquivo é apagado e a retirada fica no histórico.`, 'Retirar', true)) return;
  if (!await contRpc('cont_tirar_empenho', { p_empenho: id }, 'Nota de empenho retirada.')) return;
  contEmp.delete(id); sb.storage.from('contabilidade').remove([e.arquivo]).catch(() => { }); render(); if (contAb) contAbrirMesmo();
}

/* ===================== Ficha em PDF, no modelo da CPL ===================== */
let contTimbre = null;
const contImagem = n => fetch(n).then(r => { if (!r.ok) throw new Error('imagem'); return r.blob(); }).then(b => new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(b); }));
async function contGerarPdf(c) {
  contTimbre ||= await Promise.all([contImagem('ficha-timbre.png'), contImagem('ficha-carimbo.png')]).catch(() => null);
  const { jsPDF } = window.jspdf, M = 20, W = 170;
  const AZ = [31, 78, 121], CL = [189, 215, 238], PAR = [242, 248, 252], OBJ = [234, 243, 252], LIN = [157, 195, 230], ROT = [31, 56, 100], NUM = [46, 117, 182];
  const montar = tam => {
    const doc = new jsPDF({ unit: 'mm', format: 'a4' }), meio = 105;
    if (contTimbre) { doc.addImage(contTimbre[0], 'PNG', 66, 4, 68, 20.3); doc.addImage(contTimbre[1], 'PNG', 168, 6, 25, 24); }
    doc.setTextColor(0); doc.setFont('times', 'normal'); doc.setFontSize(10.5);
    doc.text('CNPJ nº. 01.612.336/0001-78', meio, 29, { align: 'center' }); doc.text('Av. Dayse de Sousa, s/n, Centro, Maracaçumé – MA, CEP: 65289-000', meio, 34, { align: 'center' });
    doc.setFontSize(20); doc.text('Comissão Permanente de Licitação - CPL', meio, 42, { align: 'center' }); doc.setLineWidth(0.3); doc.line(M, 45, M + W, 45);
    doc.setFont('helvetica', 'bold'); doc.setFontSize(10); doc.text('ENCAMINHAMENTO CPL / CONTABILIDADE', M, 52);
    doc.setFont('helvetica', 'normal'); doc.setFontSize(9.5);
    const tx = doc.splitTextToSize('A Comissão Permanente de Licitação – CPL encaminha a presente ficha contendo as principais informações do contrato administrativo para fins de acompanhamento e controle contábil. Informa-se que o respectivo contrato já foi devidamente cadastrado e encontra-se disponível no Sistema de Informações para Controle de Contratações Públicas – SINC-CONTRATA, estando apto para consulta e demais procedimentos pertinentes no âmbito desta Administração.', W);
    doc.text(tx, M, 58, { align: 'justify', maxWidth: W, lineHeightFactor: 1.25 });
    let n = 0; const linhas = [[{ content: 'DADOS DO PROCESSO', colSpan: 3, styles: { fillColor: AZ, textColor: 255, fontStyle: 'bold', halign: 'center', fontSize: 12, cellPadding: 3 } }],
      [{ content: 'Objeto: ' + contTexto(c, 'objeto'), colSpan: 3, styles: { fillColor: OBJ, textColor: ROT } }]];
    for (const [t, L] of CONT_FICHA) {
      linhas.push([{ content: t, colSpan: 3, styles: { fillColor: CL, textColor: AZ, fontStyle: 'bold' } }]);
      for (const [k, rot] of L) { n++; const fill = n % 2 ? [255, 255, 255] : PAR;
        linhas.push([{ content: String(n), styles: { halign: 'center', textColor: NUM, fontStyle: 'bold', fillColor: fill } }, { content: rot, styles: { textColor: ROT, fontStyle: 'bold', fillColor: fill } }, { content: contTexto(c, k), styles: { fillColor: fill } }]); }
    }
    doc.autoTable({ startY: 58 + tx.length * 4.2 + 2, margin: { left: M, right: M, top: 15, bottom: 14 }, tableWidth: W, theme: 'grid', body: linhas, rowPageBreak: 'avoid', columnStyles: { 0: { cellWidth: 12 }, 1: { cellWidth: 62 }, 2: { cellWidth: 96 } },
      styles: { font: 'helvetica', fontSize: tam, textColor: [25, 25, 25], lineColor: LIN, lineWidth: 0.2, cellPadding: { top: tam > 8.5 ? 1.7 : 1.1, bottom: tam > 8.5 ? 1.7 : 1.1, left: 2.6, right: 2.6 }, valign: 'middle', overflow: 'linebreak' } });
    const y = Math.min(doc.lastAutoTable.finalY + 6, 291); doc.setFontSize(8.5); doc.setTextColor(120);
    doc.text(`Documento gerado nos termos da Lei Federal nº 14.133/2021 | emitido e enviado em ${c.enviado_em ? dataCurta(c.enviado_em) : '____/____/______'}`, meio, y, { align: 'center' });
    return doc;
  };
  let doc; for (const t of [9, 8.5, 8, 7.5]) { doc = montar(t); if (doc.getNumberOfPages() === 1) break; } // objeto ou dotação longos: letra um pouco menor antes de ir para a 2ª página
  return doc;
}
async function contBaixarPdf() {
  if (contAb.edita && contAb.mudou && !await contSalvar()) return;
  const c = contratos.get(contAb.id), nome = `Encaminhamento CPL Contabilidade - Contrato ${c.contrato.replace(/[\\/:*?"<>|]/g, '-')}.pdf`;
  try { await carregarJsPdf(); } catch (e) { toast(msgErro(e), 4000); return; }
  try { const blob = (await contGerarPdf(c)).output('blob'); if (await entregarArquivo(blob, nome, new File([blob], nome, { type: 'application/pdf' })) === 'baixou') toast('PDF baixado: ' + nome); }
  catch (e) { console.error(e); toast('Erro ao gerar o PDF.'); }
}

/* ===================== Eventos ===================== */
// Esc: fecha a janela de cima. Devolve true se havia alguma aberta
function contEsc() { if ($('contEmp').classList.contains('on')) { contFecharEmp(); return true; } if (contAb) { contFechar(); return true; } return false; }
document.addEventListener('DOMContentLoaded', () => { // o app.js, carregado depois deste arquivo, já rodou
  const escolher = () => $('contArqs').click();
  $('contArqs').onchange = e => { const f = [...e.target.files]; e.target.value = ''; contReceber(f); };
  $('contBusca').oninput = e => { contBusca = e.target.value; contLim = 100; contRender(); };
  $('contAbas').onclick = e => { const b = e.target.closest('[data-cf]'); if (b) { contF = b.dataset.cf; contLim = 100; contRender(); } };
  $('contLista').onclick = e => { if (e.target.closest('[data-cmais]')) { contLim += 100; contRender(); return; } const b = e.target.closest('[data-cont]'); if (b) contAbrir(b.dataset.cont); };
  $('contX').onclick = () => contFechar(); $('ceX').onclick = contFecharEmp;
  $('contSheet').addEventListener('click', e => { if (e.target === $('contSheet')) contFechar(); });
  $('contCorpo').addEventListener('input', e => { const k = e.target.dataset?.c; if (!k || !contAb) return; contAb.mudou = true; contAb.v[k] = e.target.value; delete contAb.lido[k]; $('contCorpo').querySelector(`[data-dica="${k}"]`).innerHTML = ''; });
  $('contCorpo').addEventListener('click', async e => {
    const b = e.target.closest('button'), a = contAb; if (!b || !a) return;
    if (b.id === 'contMais') { contGuardarCampos(); escolher(); }
    else if (b.id === 'contPncp') contPncp();
    else if (b.dataset.na) { contGuardarCampos(); a.v[b.dataset.na] = 'Não se aplica'; a.mudou = true; $('cf_' + b.dataset.na).value = 'Não se aplica'; b.closest('[data-dica]').innerHTML = ''; }
    else if (b.dataset.ver) { const x = a.arqs[+b.dataset.ver]; contVerArquivo(x.p, x.blob); }
    else if (b.dataset.tira) { contGuardarCampos(); a.arqs.splice(+b.dataset.tira, 1); a.mudou = true; const y = $('contCorpo').scrollTop, s = $('contSinc').checked; contPintar(); $('contSinc').checked = s; $('contCorpo').scrollTo(0, y); }
    else if (b.dataset.vemp) contVerArquivo(contEmp.get(b.dataset.vemp).arquivo);
    else if (b.dataset.temp) contTirarEmp(b.dataset.temp);
    else if (b.id === 'contExcluir') {
      const c = contratos.get(a.id); if (!await confirmar('Excluir este contrato?', `${c.contrato}, ${c.credor}. A ficha, os PDFs e o histórico são apagados.`, 'Excluir', true)) return;
      const { data, error } = await sb.from('cont_contratos').delete().eq('id', c.id).select();
      if (error || !data.length) { $('contErro').textContent = 'Não foi excluído: ' + (error ? msgErro(error) : 'sem permissão.'); return; }
      if (c.arquivos.length) sb.storage.from('contabilidade').remove(c.arquivos.map(x => x.p)).catch(() => { });
      contratos.delete(c.id); contFechar(true); render(); toast('Contrato excluído.');
    }
  });
  $('contBotoes').addEventListener('click', async e => {
    const id = e.target.closest('button')?.id, a = contAb; if (!id || !a) return;
    if (id === 'contPdf') contBaixarPdf();
    else if (id === 'contSalvar') { const s = $('contSinc').checked; if (await contSalvar()) { toast('Ficha salva.'); if (contAb === a && !a.pncp) { contAbrirMesmo(); $('contSinc').checked = s; } } }
    else if (id === 'contEnc') contEncaminhar();
    else if (id === 'contRec') { if (await contRpc('cont_recolher', { p_id: a.id }, 'Ficha recolhida para correção.') && contAb === a) contAbrirMesmo(); }
    else if (id === 'contDev') { const m = await pedir({ titulo: 'Devolver à CPL', texto: 'A ficha volta para a CPL corrigir.', rotulo: 'O que precisa ser corrigido', ok: 'Devolver', obrigatorio: true }); if (m && contAb === a && await contRpc('cont_devolver', { p_id: a.id, p_motivo: m }, 'Ficha devolvida à CPL.')) contFechar(true); }
    else if (id === 'contAnexar') contAbrirEmp();
  });
  $('ceArq').onchange = e => { contArqEmp(e.target.files[0]); e.target.value = ''; }; $('ceEsc').onclick = () => $('ceArq').click();
  $('fEmp').onsubmit = e => { e.preventDefault(); contGravarEmp(); };
});
