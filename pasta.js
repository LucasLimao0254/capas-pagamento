'use strict';
/* Entrada de processos pela pasta do computador (divisão Compras). O app lê, só em leitura e neste aparelho, as pastas
   "Empresa - DD-MM-AAAA" dos processos montados, mostra um processo por nota e lança o que a pessoa confirmar.
   LEITOR_PASTA só interpreta texto (não usa a tela); o resto usa o que o app.js já tem ($, esc, sb, criarProcesso…). */

/* ===================== Leitura dos textos ===================== */
const LEITOR_PASTA = (() => {
  const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  const semAc = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const linha = t => String(t || '').replace(/\s+/g, ' ').trim();
  const VAL = '(\\d{1,3}(?:\\s?\\.\\s?\\d{3})+\\s?,\\s?\\d\\s?\\d|\\d+\\s?,\\s?\\d\\s?\\d)(?!\\d)', DIN = 'R\\$\\s*' + VAL;
  const valor = s => { const v = Number(String(s).replace(/[\s.]/g, '').replace(',', '.')); return v > 0 ? Math.round(v * 100) / 100 : null; };
  const cent = v => Math.round((v || 0) * 100);
  // "020/2023- SEMIO", "010 1 /2026 - SEMIO" → { num: '020/2023-SEMIO', chave: '20/2023-SEMIO' }
  const SIGLA = 'SEMAGRI|SEMAD|SEMIO|SEMED|SEMUS|SEMAS|SEFIN|FUNDE[BS]|FMUS|FMAS|PNAE';
  const CT = `(\\d(?:\\s?\\d){0,3})\\s?/\\s?(20\\s?\\d\\s?\\d)(?:\\s?[-–—]?\\s?(${SIGLA})\\b)?`;
  const contrato = m => { if (!m) return null; const n = m[1].replace(/\s/g, ''), a = m[2].replace(/\s/g, ''), s = (m[3] || '').toUpperCase().replace('FUNDES', 'FUNDEB'); return { num: `${n}/${a}${s ? '-' + s : ''}`, chave: `${+n}/${a}${s ? '-' + s : ''}` }; };
  const RX_CT = new RegExp('contrato(?:\\s+original)?\\s*(?:n\\s?[º°o.]{0,3}\\s*)?' + CT, 'i'), RX_CT_G = new RegExp(RX_CT.source, 'gi');
  // Entre as citações do trecho, a mais repetida; empatou, a que tem a sigla do fundo ou secretaria
  function contratoDe(t) {
    const m = new Map(); for (const x of t.matchAll(RX_CT_G)) { const c = contrato(x); const v = m.get(c.chave) || { ...c, n: 0 }; v.n += c.num.includes('-') ? 1.1 : 1; m.set(c.chave, v); }
    for (const v of m.values()) if (!v.num.includes('-')) for (const w of m.values()) if (w.num.includes('-') && w.chave.startsWith(v.chave + '-')) { w.n += v.n; v.n = 0; break; }
    const l = [...m.values()].sort((a, b) => b.n - a.n)[0]; return l ? { num: l.num, chave: l.chave } : null;
  }
  const semZero = n => String(n).replace(/\D/g, '').replace(/^20\d\d0{4,}(?=\d)/, '').replace(/^0+(?=\d)/, '');
  const nomeEmp = s => linha(s).replace(/\s+([,.])/g, '$1').replace(/[\s,;.–-]+$/, '');
  const mesDoTexto = t => {
    const u = semAc(t).toLowerCase(), i = MESES.map(semAc), m = new RegExp(`(?:referente a|competencia|mensal \\(|mes de|^)\\s*(${i.join('|')}|${i.map(x => x.slice(0, 3)).join('|')})\\s*(?:de\\s*|/\\s*)(20\\d\\d)`).exec(u);
    return m ? MESES[i.findIndex(x => x.startsWith(m[1].slice(0, 3)))] : '';
  };
  // Chave de acesso da NF-e: 44 algarismos com dígito verificador; o número da nota e o CNPJ do emitente estão dentro dela
  function chaveNfe(t) {
    for (const m of t.matchAll(/(?<!\d)(?=((?:\d{4}\s?){10}\d{4}))/g)) {
      const c = m[1].replace(/\D/g, ''); if (c.slice(20, 22) !== '55') continue;
      let s = 0, p = 2; for (let i = 42; i >= 0; i--) { s += c[i] * p; p = p === 9 ? 2 : p + 1; } if ((s % 11 < 2 ? 0 : 11 - s % 11) === +c[43]) return c;
    }
    return '';
  }
  const cnpjs = t => [...t.matchAll(/(\d\s?){2}\.\s?(\d\s?){3}\.\s?(\d\s?){3}\/\s?(\d\s?){4}-\s?\d\s?\d/g)].map(m => m[0].replace(/\D/g, '')).filter(c => c.length === 14);
  const daPrefeitura = c => /^(01612336|01614392|11452644)/.test(c);

  /* ---- Demonstrativo de retenções: uma linha por nota. O que é ISS e o que é IRRF sai do título das colunas ---- */
  function retencoes(t) {
    const cab = /valor\s+bruto(.*?)valor\s+l[íi]quido/i.exec(t); if (!cab) return [];
    const cols = [...cab[1].matchAll(/\b(IRRF|ISS(?:QN)?|INSS)\b/gi)].map(m => m[1].toUpperCase().replace('ISSQN', 'ISS')), dep = t.slice(cab.index + cab[0].length);
    const corpo = dep.split(/\bTotal\s+(?=R\$)/)[0], out = [], n = cols.length + 2;
    const rx = new RegExp(`(\\d{1,17})\\s+(\\d\\d/\\d\\d/20\\d\\d)\\s+(.{0,90}?)\\s*(?<!\\d)(\\d{1,4})/(20\\d\\d)(?:\\s?-\\s?(${SIGLA}))?((?:\\s*(?:${DIN}|[-–—](?=\\s))){${n}})`, 'g');
    const emp = /RETEN[ÇC][ÕO]ES\s+(.+?)\s+[–—-]\s+CNPJ\s*([\d.\/\s-]{14,24}\d)/i.exec(t);
    for (const m of corpo.matchAll(rx)) {
      const vs = [...m[7].matchAll(new RegExp(`${DIN}|[-–—](?=\\s|$)`, 'g'))].map(x => x[1] ? valor(x[1]) : 0);
      if (vs.length !== n) continue;
      const soma = k => cols.reduce((s, c, i) => s + (c === k ? cent(vs[i + 1]) : 0), 0) / 100;
      out.push({ nf: semZero(m[1]), contrato: contrato([, m[4], m[5], m[6]]), valor: vs[0], iss: soma('ISS'), irrf: soma('IRRF'), inss: soma('INSS'), liquido: vs[n - 1], mes: mesDoTexto(m[3]), credor: emp ? nomeEmp(emp[1].replace(/\s*\(.*\)$/, '')) : '', cnpj: emp ? emp[2].replace(/\D/g, '') : '' });
    }
    return out;
  }

  /* ---- Despachos: Compras (empresa, notas, contrato) → Secretaria (valor) → Contabilidade (empenho) ---- */
  const RX_NOTA = /(?:NF(?:S|A)?-?\s?e?|notas?\s+fisca(?:l|is)[^;:\d]{0,45}?|faturas?(?:\s+de\s+loca[çc][ãa]o)?[^;:\d]{0,25}?)\s*n\s?[º°o.]{0,3}s?\s*((?:\d[\d.]*(?:\/20\d\d)?)(?:\s*(?:,|e)\s*\d[\d.]*(?:\/20\d\d)?)*)/gi;
  const notasDe = t => { const s = new Set(); for (const m of t.matchAll(RX_NOTA)) for (const x of m[1].split(/\s*(?:,|\be\b)\s*/)) { const n = semZero(x.replace(/\/20\d\d$/, '')); if (n && n !== '0') s.add(n); } return [...s]; };
  const empresaDe = t => { const m = /em\s+favor\s+da\s+empresa\s+(.{3,120}?)\s*(?:,\s*tendo\s+por\s+objeto|\.\s*A\s+despesa\s+tem)/i.exec(t); return m ? nomeEmp(m[1]) : ''; };
  const objetoDe = t => { const m = /(?:tendo\s+por\s+objeto|tem\s+por\s+objeto|cujo\s+objeto\s+é)\s+(?:o\s+|a\s+)?(.+?)\s*,?\s*conforme\s+(?:o\s+|a\s+|estabelecido)/i.exec(t); return m ? linha(m[1]) : ''; };
  function despachos(paginas) {
    const docs = []; let junta = null;
    for (const p of paginas) {
      const t = linha(p), s = semAc(t);
      const k = /valor total da despesa/i.test(s) ? 'M2' : /empenho n.{0,4}\s*[\d.\/-]*.{0,20}cujo objeto/i.test(s) || /CONTROLADORIA GERAL/i.test(s) && /empenho/i.test(s) ? 'M3' : /devidamente instruido com os seguintes documentos|vistas ao regular prosseguimento/i.test(s) ? 'M1' : '';
      if (k) docs.push(junta = { k, t }); else if (/ESTADO DO MARANHAO/i.test(s.slice(0, 60))) junta = null; else if (junta && t.length < 1800) junta.t += ' ' + t; // continuação da folha anterior
    }
    const itens = []; let a = null;
    for (const d of docs) {
      const ct = contratoDe(d.t);
      if (d.k === 'M1') itens.push(a = { credor: empresaDe(d.t), nfs: notasDe(d.t.split(/instru[íi]do\s+com\s+os\s+seguintes/i)[1]?.split(/Dados\s+banc/i)[0] || ''), contrato: ct, objeto: objetoDe(d.t), mes: mesDoTexto(objetoDe(d.t)) });
      else if (d.k === 'M2') {
        if (!a || a.valor != null || (ct && a.contrato && ct.chave !== a.contrato.chave)) itens.push(a = { credor: empresaDe(d.t), nfs: [], contrato: ct, objeto: objetoDe(d.t), mes: mesDoTexto(objetoDe(d.t)) });
        const v = new RegExp('valor\\s+total\\s+da\\s+despesa\\s+[ée]\\s+de\\s+' + DIN, 'i').exec(d.t); a.valor = v ? valor(v[1]) : null; a.contrato ||= ct; a.credor ||= empresaDe(d.t);
      } else {
        const e = /empenho\s+n\s?[º°o.]{0,3}\s*([\d][\d.\/-]{2,15}\d)/i.exec(d.t)?.[1] || '';
        if (a && a.empenho == null && !(ct && a.contrato && ct.chave !== a.contrato.chave)) a.empenho = e;
        else if (e) itens.push({ solto: true, credor: '', nfs: [], contrato: ct, objeto: objetoDe(d.t), empenho: e }); // despacho da Contabilidade que veio num arquivo só dele
      }
    }
    return itens;
  }

  /* ---- Sem despacho: pedido de pagamento e nota, no próprio arquivo de impressão ---- */
  function nota(p) {
    const t = linha(p), s = semAc(t), cab = s.slice(0, 2500), acha = (...rx) => { for (const r of rx) { const m = r.exec(s); if (m) return m[1]; } return ''; };
    const v = (...r) => { const x = acha(...r.map(a => new RegExp(a, 'i'))); return x ? valor(x) : null; };
    if (/DANFSe|Documento Auxiliar da NFS-e/i.test(cab)) {
      const nome = /PRESTADOR\s*\/\s*FORNECEDOR.*?Nome\s*\/\s*Nome\s+Empresarial\s+(.+?)\s+Munic[íi]pio/i.exec(t)?.[1] || /EMITENTE DA NFS-e.*?Nome\s*\/\s*Nome\s+Empresarial\s+(.+?)\s+(?:E-mail|Munic)/i.exec(t)?.[1];
      return { tipo: 'NFS-e', nf: semZero(/(?<!\d)\d{50}(?!\d)/.exec(cab)?.[0].slice(23, 36) || acha(/NUMERO DA NFS-?e\s+(\d+)/i)), valor: v('VALOR DO SERVICO\\s+(?:.{0,160}?)' + DIN, 'VALOR (?:TOTAL )?D[AO]S? (?:OPERACAO|SERVICOS?)[^\\d]{0,200}' + DIN), liquido: v('VALOR LIQUIDO DA NFS-?e\\s*(?:.{0,160}?)' + DIN), credor: nome && !/CNPJ|Endere/.test(nome) ? nomeEmp(nome) : '' };
    }
    if (/DANFE|Documento Auxiliar da\s+Nota\s+Fiscal\s+Eletr/i.test(cab)) {
      const chave = chaveNfe(cab);
      return { tipo: 'NF-e', nf: chave.length === 44 ? semZero(chave.slice(25, 34)) : semZero(acha(/N\s?[º°o.]{0,3}\s*(\d{3}\.\d{3}\.\d{3})/)), valor: v('VALOR TOTAL\\s*:?\\s*(?:R\\$\\s*)?' + VAL, VAL + '\\s+VALOR TOTAL DA NOTA', 'VALOR TOTAL DA NOTA[^\\d]{0,40}' + VAL), credor: nomeEmp(/RECEBEMOS\s+DE\s+(.+?)\s*,?\s+OS\s+PRODUTOS/i.exec(t)?.[1] || ''), cnpj: chave.slice(6, 20) };
    }
    if (/FATURA DE SERVICOS DE COMUNICACAO/i.test(cab)) return { tipo: 'NFCom', nf: semZero(acha(/NOTA FISCAL FATURA N.{0,3}\s*(\d+)/i)), valor: v('VALOR NFF\\s+' + DIN, 'TOTAL A PAGAR\\s*:?\\s*' + DIN), credor: nomeEmp(/COMUNICA[ÇC][ÃA]O ELETR[ÔO]NICA\s+(.+?)\s+CNPJ/i.exec(t)?.[1] || '') };
    if (/FATURA DE LOCACAO/i.test(cab) && /VALOR DA FATURA/i.test(s)) return { tipo: 'Fatura', nf: semZero(acha(/FATURA DE LOCACAO\s+(?:N.{0,3}\s*)?(\d+)/i)), valor: v('VALOR DA FATURA.{0,80}?' + DIN), credor: nomeEmp(/RAZÃO SOCIAL\s+(.+?)\s+DATA DE EMISS/i.exec(t)?.[1] || '') };
    return null;
  }
  const ehPedido = p => { const s = semAc(linha(p)); return s.length < 3800 && /(solicit|requer|pleite|encaminhamos).{0,220}pagamento|pagamento.{0,60}(solicit|nota fiscal)/i.test(s) && !/CLAUSULA|CERTIDAO NEGATIVA/i.test(s); };
  function impressao(paginas) {
    const segs = []; let a = null; const vistas = new Set();
    paginas.forEach((p, i) => {
      const n = nota(p), ped = !n && ehPedido(p) && !/DEMONSTRATIVO DE RETEN/i.test(p);
      if (ped && (!a || a.nota)) segs.push(a = { ini: i, pedido: linha(p), pags: [] });
      else if (n?.nf && !(a?.nota && a.nota.nf === n.nf) && !vistas.has(n.tipo + n.nf)) { if (!a || a.nota) segs.push(a = { ini: i, pedido: '', pags: [] }); a.nota = n; vistas.add(n.tipo + n.nf); }
      else if (n && a?.nota && n.nf === a.nota.nf) for (const k of ['valor', 'liquido', 'credor', 'cnpj']) a.nota[k] ||= n[k]; // outras folhas da mesma nota
      if (a) a.pags.push(p);
    });
    return segs.map(s => {
      const t = s.pedido, n = s.nota || {}, din = [...t.matchAll(new RegExp(DIN, 'g'))].map(m => valor(m[1])).filter(Boolean);
      const perto = contratoDe(linha(s.pags.slice(0, 12).join(' '))); let ct = contratoDe(t) || perto;
      if (ct && !ct.num.includes('-')) { const u = new RegExp(`\\b0*${ct.num.replace(/^0+/, '').replace('/', '\\s?/\\s?')}\\s?[-–—]?\\s?(${SIGLA})\\b`, 'i').exec(linha(s.pags.join(' '))); if (u) ct = contrato([, ...ct.num.split('/'), u[1]]); }
      const iss = new RegExp('ISS(?:QN)?\\s+retido[^\\d]{0,30}(?:\\(\\d+%\\)\\s*:?\\s*)?' + DIN, 'i').exec(t), liq = new RegExp('valor\\s+l[íi]quido[^\\d]{0,20}' + DIN, 'i').exec(t);
      const maior = din.length ? Math.max(...din) : null;
      const nf = n.nf ? [n.nf] : notasDe(t);
      // valor do pedido e da nota têm de ser o mesmo; se não forem, vale a nota e a pessoa confere
      return { credor: n.credor || nomeEmp(/empresa\s+(.+?)\s*,?\s*(?:inscrita|pessoa\s+jur)/i.exec(t)?.[1] || ''), cnpj: n.cnpj || cnpjs(t).find(c => !daPrefeitura(c)) || '', nfs: nf, contrato: ct, valor: n.valor ?? maior, objeto: '', mes: mesDoTexto(t), iss: iss ? valor(iss[1]) : null, liquido: (liq && valor(liq[1])) || n.liquido || null, daNota: true, diverge: !!(n.valor && maior && cent(n.valor) !== cent(maior)) };
    }).filter(x => x.valor && (x.nfs.length || x.contrato));
  }

  // arquivos: [{ nome, paginas }] de uma pasta → [{ credor, cnpj, contrato, nfs, valor, iss, irrf, liquido, mes, objeto, empenho, avisos }]
  function lerPasta(arquivos) {
    const de = rx => arquivos.filter(a => rx.test(a.nome)), desp = [], ret = [], pags = arquivos.flatMap(a => a.paginas);
    const fontes = de(/^despachos?\b|^despachos?_/i), impr = de(/^impress[ãa]o/i);
    for (const a of fontes) desp.push(...despachos(a.paginas));
    if (!desp.some(x => !x.solto)) for (const a of impr) desp.push(...despachos(a.paginas).filter(x => !x.solto)); // os despachos podem estar só no arquivo de impressão
    for (const p of pags) if (/DEMONSTRATIVO\s+DE\s+RETEN/i.test(p)) for (const r of retencoes(linha(p))) if (!ret.some(q => q.nf === r.nf && cent(q.valor) === cent(r.valor))) ret.push(r);
    let itens = desp.filter(x => !x.solto);
    if (!itens.length) { for (const a of impr) itens.push(...impressao(a.paginas)); }
    // o mesmo despacho pode estar em dois arquivos
    const vistos = new Set(); itens = itens.filter(x => { const k = [x.contrato?.chave, x.nfs.join(), cent(x.valor)].join('|'); if (vistos.has(k)) return false; vistos.add(k); return true; });
    // empenho que chegou depois, num arquivo à parte: vai para o processo de mesmo contrato, se só houver um possível
    const soltos = desp.filter(x => x.solto), empAvulsos = [];
    for (const s of soltos) {
      if (itens.some(x => x.empenho === s.empenho)) continue;
      const pos = itens.filter(x => x.contrato && s.contrato && x.contrato.chave === s.contrato.chave), iguais = soltos.filter(q => q.contrato?.chave === s.contrato?.chave);
      if (pos.length === iguais.length && pos.length) { const alvo = pos[iguais.indexOf(s)]; alvo.empenho = s.empenho; if (pos.length > 1) alvo.empOrdem = true; } else empAvulsos.push(s.empenho);
    }
    if (itens.length === 1 && !itens[0].nfs.length) { const m = /NF(?:S|A)?e?[ _-]?(\d+)(?![\d-])/i.exec(arquivos.map(a => a.nome).join(' ')); if (m) itens[0].nfs = [semZero(m[1])]; }
    for (const x of itens) {
      const mesmaNota = ret.filter(r => x.nfs.includes(r.nf)), r = mesmaNota.length > 1 && mesmaNota.length === x.nfs.length ? { ...mesmaNota[0], ...Object.fromEntries(['valor', 'iss', 'irrf', 'inss', 'liquido'].map(k => [k, mesmaNota.reduce((s, q) => s + cent(q[k]), 0) / 100])) }
        : mesmaNota[0] || ret.find(q => cent(q.valor) === cent(x.valor) && (!x.contrato || q.contrato?.chave === x.contrato.chave));
      x.avisos = [];
      if (r) {
        if (x.valor == null || (x.daNota && x.nfs.includes(r.nf))) { x.valor = r.valor; x.diverge = false; } // na leitura da nota, vale o demonstrativo
        if (cent(r.valor) !== cent(x.valor)) x.avisos.push('valor'); 
        else { x.iss = r.iss || null; x.irrf = r.irrf || null; x.liquido = r.liquido; x.demonstrativo = true; if (cent(r.valor) - cent(r.iss) - cent(r.irrf) !== cent(r.liquido)) x.avisos.push('conta'); }
        x.mes ||= r.mes; x.cnpj ||= r.cnpj; x.credor ||= r.credor; x.contrato ||= r.contrato; if (!x.nfs.length) x.nfs = [r.nf];
      }
      if (x.liquido == null) x.liquido = x.valor; // sem demonstrativo de retenções, não há retenção
      if (cent(x.valor) - cent(x.iss) - cent(x.irrf) !== cent(x.liquido) && !x.avisos.includes('conta')) x.avisos.push('conta');
      if (x.diverge) x.avisos.push('valor'); if (x.daNota) x.avisos.push('nota'); if (x.empOrdem) x.avisos.push('empenho');
      if (!x.contrato) x.avisos.push('contrato');
      x.contrato = x.contrato?.num || ''; x.empenho ||= ''; x.cnpj ||= ''; x.iss ??= null; x.irrf ??= null;
      for (const k of ['daNota', 'diverge', 'empOrdem', 'solto']) delete x[k];
    }
    return itens;
  }
  // "Empresa Exemplo - 21-12-2026" → { empresa, data }
  function nomePasta(nome) {
    const m = /^(.+?)\s*-\s*(\d{2})-(\d{2})-(20\d{2})$/.exec(linha(nome)); if (!m) return null;
    const d = new Date(+m[4], +m[3] - 1, +m[2]); return d.getDate() === +m[2] && d.getMonth() === +m[3] - 1 ? { empresa: m[1], data: `${m[4]}-${m[3]}-${m[2]}` } : null;
  }
  return { lerPasta, nomePasta, retencoes, despachos, impressao, nota, contratoDe, notasDe, mesDoTexto };
})();

/* ===================== Tela: processos novos da pasta ===================== */
const PP_DIAS = 60;          // pastas mais antigas que isso já foram tratadas: não são lidas
const PP_PERTO = 12;         // dias entre a data da pasta e a do processo para ser o mesmo pagamento (contratos mensais repetem o valor)
const PP_LEITOR = 1;         // muda quando a leitura melhora: as pastas são lidas de novo
let ppDir = null;            // acesso à pasta (Chrome e Edge)
let ppPastas = new Map();    // nome da pasta → { empresa, data, itens, semTexto }
let ppLendo = false, ppInfo = '', ppProg = '', ppAberta = false, ppLancando = false;
const ppForm = new Map();    // item → o que a pessoa corrigiu; ppMarca: item → marcado ou não por ela
const ppMarca = new Map(), ppEdita = new Set();
const ppCent = v => Math.round((Number(v) || 0) * 100);
const ppCtNum = s => { const m = /(\d{1,4})\s*\/\s*(20\d\d)/.exec(String(s || '')); return m ? `${+m[1]}/${m[2]}` : ''; };
const ppPode = () => podeLancar() && lancaAqui();
const ppTem = () => pc && (temPasta() || temPastaManual());
const ppIgnorados = () => new Set(ls.get('procPastaIgnorados', []));
const ppDistancia = (a, b) => Math.abs(Math.round((Date.parse(a) - Date.parse(b)) / 864e5));

// Texto do PDF inteiro. cada = chamado a cada folha, para mostrar o andamento
async function ppTexto(arquivo, cada) {
  const lib = await carregarPdfJs(), doc = await lib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise, out = [];
  try {
    for (let i = 1; i <= doc.numPages; i++) {
      const pg = await doc.getPage(i), c = await pg.getTextContent(); let t = '';
      for (const x of c.items) t += x.str + (x.hasEOL ? '\n' : ' ');
      out.push(t); pg.cleanup();
      if (i % 8 === 0) { cada?.(i, doc.numPages); await new Promise(r => setTimeout(r)); } // devolve a vez à tela
    }
  } finally { doc.destroy(); }
  return out;
}
// Despachos e demonstrativo bastam, e são pequenos. O arquivo de impressão (centenas de folhas) só é lido quando falta um dos dois
async function ppLerPasta(arqs, cada) {
  const lidos = [], ler = async l => { for (const f of l) lidos.push({ nome: f.name, paginas: await ppTexto(f, cada) }); };
  const de = rx => arqs.filter(f => rx.test(f.name)), impr = de(/^impress[ãa]o/i);
  await ler(de(/^(despachos?|reten[çc][õo]es)(?![a-z])/i));
  let itens = LEITOR_PASTA.lerPasta(lidos);
  if (impr.length && (!itens.length || itens.some(x => x.valor == null) || !lidos.some(a => a.paginas.some(p => /DEMONSTRATIVO\s+DE\s+RETEN/i.test(p))))) { await ler(impr); itens = LEITOR_PASTA.lerPasta(lidos); }
  return { itens, semTexto: !itens.length };
}
// grupos: Map nome da pasta → arquivos. Só lê o que mudou desde a última vez (o resultado fica guardado neste aparelho)
async function ppLer(grupos) {
  if (ppLendo) return; ppLendo = true; const quem = usuario?.id, guardado = ls.get('procPastaLidos', {}), novo = {}, saiu = new Map();
  let falhas = 0, copiando = 0;
  try {
    const lista = [...grupos].map(([nome, arqs]) => ({ nome, arqs, ...LEITOR_PASTA.nomePasta(nome) })).filter(g => g.data && ppDistancia(g.data, hojeISO()) <= PP_DIAS).sort((a, b) => b.data.localeCompare(a.data) || a.nome.localeCompare(b.nome));
    const mudou = g => { g.sinal = PP_LEITOR + '|' + g.arqs.map(f => `${f.name}|${f.size}|${f.lastModified}`).sort().join('/'); return guardado[g.nome]?.sinal !== g.sinal; };
    const ler = new Set(lista.filter(mudou)); let i = 0;
    for (const g of lista) {
      if (ler.has(g)) {
        i++; if (g.arqs.some(f => Date.now() - f.lastModified < 10000)) { copiando++; continue; } // ainda sendo gravada: fica para a próxima
        const passo = (a, b) => { ppProg = `Lendo ${i} de ${ler.size}: ${g.empresa}${b > 40 ? ` (folha ${a} de ${b})` : ''}`; ppAndamento(); }; passo(0, 0);
        try { const r = await ppLerPasta(g.arqs, passo); guardado[g.nome] = { sinal: g.sinal, ...r }; } catch (e) { console.warn('pasta', g.nome, e); falhas++; continue; }
        if (usuario?.id !== quem) return;
      }
      novo[g.nome] = guardado[g.nome]; saiu.set(g.nome, { empresa: g.empresa, data: g.data, ...guardado[g.nome] });
    }
    ls.set('procPastaLidos', novo); ppPastas = saiu;
    ppInfo = `conferida às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}` + (copiando ? `, ${plu(copiando, 'pasta ainda sendo gravada', 'pastas ainda sendo gravadas')}` : '') + (falhas ? `, ${plu(falhas, 'pasta não abriu', 'pastas não abriram')}` : '');
  } finally { ppLendo = false; ppProg = ''; geracao++; if (usuario?.id === quem) { ppRender(); renderProcessos(); } }
}
async function ppGrupos(dir) {
  const out = new Map();
  for await (const h of dir.values()) {
    if (h.kind !== 'directory' || !LEITOR_PASTA.nomePasta(h.name)) continue;
    const l = []; for await (const f of h.values()) if (f.kind === 'file' && /\.pdf$/i.test(f.name) && !/^[.~]/.test(f.name)) { try { l.push(await f.getFile()); } catch (e) { console.warn('pasta', f.name, e); } }
    if (l.length) out.set(h.name, l);
  }
  return out;
}
async function ppVerificar(manual) {
  if (!ppDir || ppLendo || !usuario || !podeLancar() || carga !== 'ok') return;
  try {
    let p = await ppDir.queryPermission({ mode: 'read' });
    if (p !== 'granted' && manual) p = await ppDir.requestPermission({ mode: 'read' });
    if (p !== 'granted') { ppInfo = 'clique em Verificar agora para liberar o acesso'; ppRender(); renderProcessos(); return; }
    const g = await ppGrupos(ppDir);
    if (!g.size) { ppInfo = 'nenhuma pasta no formato "Empresa - DD-MM-AAAA"'; ppRender(); return; }
    await ppLer(g);
  } catch (e) { console.warn('pasta', e); ppInfo = e.name === 'NotFoundError' ? 'pasta não encontrada: escolha de novo' : 'não foi possível ler'; ppRender(); renderProcessos(); }
}
async function ppEscolher() {
  if (!temPasta()) { $('ppArq').click(); return; }
  let h; try { h = await window.showDirectoryPicker({ id: 'processos', mode: 'read' }); } catch (e) { if (e.name !== 'AbortError') toast(msgErro(e), 4000); return; }
  ppDir = h; ppPastas = new Map(); await kvPasta('readwrite', s => s.put(h, 'processos')).catch(e => console.warn('pasta', e));
  ppAbrir(); await ppVerificar(true);
}
async function ppIniciar() {
  if (!podeLancar() || !ppTem()) return;
  if (temPasta()) { ppDir = await kvPasta('readonly', s => s.get('processos')).catch(() => null) || null; ppVerificar(false); }
}
async function ppDesligar() {
  if (!await confirmar('Desligar a pasta?', 'O app deixa de procurar processos novos neste computador. Os já lançados continuam, e a pasta não muda.', 'Desligar')) return;
  ppDir = null; ppPastas = new Map(); ppInfo = ''; await kvPasta('readwrite', s => s.delete('processos')).catch(() => { }); ppFechar(); renderProcessos();
}
function ppLimpar() { ppDir = null; ppPastas = new Map(); ppForm.clear(); ppMarca.clear(); ppEdita.clear(); ppInfo = ppProg = ''; ppAberta = false; $('ppSheet').classList.remove('on'); $('ppCorpo').innerHTML = $('ppFaixa').innerHTML = $('ppFaixa')._html = ''; $('ppFaixa').hidden = true; }

/* ---- Compara o que está na pasta com o que está no app ---- */
const ppChave = (nome, x, i) => [nome, x.nfs.join('+') || '#' + i, ppCtNum(x.contrato), ppCent(x.valor)].join('|');
// Nome cadastrado do credor. certo = igual ao cadastrado (ou mesmo CNPJ nas certidões); senão a pessoa confere
function ppCredor(x, empresa) {
  const nomes = [x.credor, empresa].filter(Boolean), pelaCert = x.cnpj && [...certidoes.values()].find(c => c.cnpj === x.cnpj)?.credor;
  const certo = credorCadastrado(x.credor) || (pelaCert && (credorCadastrado(pelaCert) || pelaCert)) || (x.credor && credorAbreviado(x.credor)) || credorCadastrado(empresa);
  if (certo) return { nome: certo, certo: true };
  for (const n of nomes) { const c = credorParecido(n); if (c) return { nome: c, parecido: x.credor || empresa }; }
  return { nome: x.credor || empresa, novo: true };
}
function ppComparar() {
  const itens = [];
  for (const [nome, g] of ppPastas) g.itens.forEach((x, i) => { if (x.valor > 0) itens.push({ k: ppChave(nome, x, i), pasta: nome, data: g.data, ...x, cred: ppCredor(x, g.empresa) }); });
  // Cada processo do app vale para um item só. Primeiro os pares mais certos: mesma nota, mesmo contrato, data mais perto
  const pares = [], porValor = new Map();
  for (const p of processos.values()) if (!p.diarias && p.leitura === 'ok') for (const v of new Set([ppCent(p.valor), ppCent(montante(p))])) if (v) { if (!porValor.has(v)) porValor.set(v, []); porValor.get(v).push(p); }
  for (const x of itens) for (const p of porValor.get(ppCent(x.valor)) || []) {
    const nfsApp = LEITOR_PASTA.notasDe(p.nota || ''), nota = x.nfs.some(n => nfsApp.includes(n)); if (nfsApp.length && x.nfs.length && !nota) continue; // mesma empresa e valor, outra nota
    const ct = !!ppCtNum(x.contrato) && ppCtNum(x.contrato) === ppCtNum(p.referente), cred = norm(p.credor) === norm(x.cred.nome); if (!cred && !ct) continue;
    const dias = ppDistancia(p.data_recebimento || dataLocal(p.criado_em), x.data);
    if (dias > 45 && !nota) continue;
    pares.push({ x, p, pontos: (nota ? 1000 : 0) + (dias <= PP_PERTO ? 100 : 0) + (ct ? 40 : 0) + (cred ? 20 : 0) - dias, certo: nota || dias <= PP_PERTO });
  }
  const usado = new Set();
  for (const r of pares.filter(r => r.certo).sort((a, b) => b.pontos - a.pontos)) if (!r.x.proc && !usado.has(r.p.id)) { r.x.proc = r.p; usado.add(r.p.id); }
  for (const r of pares.sort((a, b) => b.pontos - a.pontos)) if (!r.x.proc && !r.x.talvez && !usado.has(r.p.id)) r.x.talvez = r.p;
  const emp = new Map(); itens.forEach(x => { if (x.empenho) emp.set(x.empenho, (emp.get(x.empenho) || 0) + 1); }); itens.forEach(x => x.empRepete = emp.get(x.empenho) > 1);
  const fora = ppIgnorados();
  return { novos: itens.filter(x => !x.proc && !fora.has(x.k)), ignorados: itens.filter(x => !x.proc && fora.has(x.k)), lancados: itens.filter(x => x.proc),
    empenhos: itens.filter(x => x.proc && x.empenho && !String(x.proc.empenho || '').trim() && podeMexer(x.proc) && !['pagamento', 'pos_pagamento', 'concluido'].includes(x.proc.status)),
    semTexto: [...ppPastas].filter(([, g]) => g.semTexto).map(([n]) => n) };
}
const ppAgora = () => umaVez('pasta|' + [...ppPastas.keys()].length + ppInfo + ls.get('procPastaIgnorados', []).length, ppComparar);
// O que vai ser gravado: o lido, com o que a pessoa corrigiu por cima
function ppDados(x) {
  return { credor: x.cred.nome, contrato: x.contrato, nf: x.nfs.join(' e '), empenho: x.empRepete ? '' : x.empenho, mes: x.mes, data: '', /* não está nos PDFs: fica em branco até alguém preencher */ valor: x.valor, iss: x.iss, irrf: x.irrf, liquido: x.liquido, ...ppForm.get(x.k) };
}
// O que a pessoa precisa olhar antes de lançar
function ppAvisos(x, d) {
  const f = ppForm.get(x.k) || {}, a = [];
  if (x.talvez) a.push(`Pode já estar no app: ${esc(x.talvez.credor)}, recebido em ${dataDia(x.talvez.data_recebimento || dataLocal(x.talvez.criado_em))}.`);
  if (!('credor' in f)) { if (x.cred.parecido) a.push(`Na pasta está "${esc(x.cred.parecido)}". Confira se é o mesmo credor.`); else if (x.cred.novo) a.push('Credor ainda não cadastrado: entra na lista com este nome.'); }
  if (x.avisos.includes('nota')) a.push('Esta pasta não tem despacho: os dados vieram do pedido e da nota. Confira todos.');
  if (x.avisos.includes('valor')) a.push('O valor não é o mesmo em todos os documentos.');
  if (!d.contrato) a.push('Contrato não encontrado.');
  if (x.empRepete) a.push(`O empenho ${esc(x.empenho)} está em mais de uma nota: ficou em branco.`);
  else if (x.avisos.includes('empenho') && d.empenho) a.push('O empenho foi ligado pela ordem dos despachos. Confira.');
  const c = checar({ valor: d.valor, iss_valor: d.iss, irrf_valor: d.irrf, valor_liquido: d.liquido }).filter(p => p.grave).map(p => esc(p.t));
  return { lista: [...a, ...c], erro: !d.credor.trim() ? 'Preencha o credor.' : !(d.valor > 0) ? 'Preencha o valor.' : dataRuim(d.data) ? 'Confira a data: ela não pode ser futura.' : c.length ? c[0] : '' };
}
const ppMarcado = (x, av) => ppMarca.get(x.k) ?? !av.lista.length;

function ppAndamento() { const e = $('ppProg'); if (e) { e.hidden = !ppProg; e.querySelector('span:last-child').textContent = ppProg; } }
// Aviso na aba Processos: quantos novos há na pasta
function ppFaixaRender() {
  if (ppAberta && !document.activeElement?.dataset?.ppf) ppRender(); // mudou no app: a lista aberta acompanha, sem apagar o que está sendo digitado
  const f = $('ppFaixa'); if (!ppPode() || !ppTem() || !ppDir && !ppPastas.size) { f.hidden = true; return; }
  const r = ppAgora(), t = [r.novos.length && plu(r.novos.length, 'processo novo', 'processos novos'), r.empenhos.length && plu(r.empenhos.length, 'empenho para completar', 'empenhos para completar')].filter(Boolean);
  const parada = /liberar|não encontrada/.test(ppInfo); f.hidden = !t.length && !parada; if (f.hidden) return;
  porHtml(f, `<span class="cpnome">${ic('pasta')}<span>${t.length ? `Na pasta: <b>${listaE(t)}</b>` : `Pasta dos processos: ${esc(ppInfo)}`}</span></span><span class="cpbot"><button class="btn sec peq" data-ppabrir>Conferir</button></span>`);
}
const PP_CAMPOS = [['credor', 'Credor', 'g2x'], ['contrato', 'Contrato'], ['nf', 'Nota fiscal'], ['empenho', 'Empenho'], ['data', 'Recebido em'], ['valor', 'Valor'], ['iss', 'ISS'], ['irrf', 'IRRF'], ['liquido', 'Valor líquido']];
const PP_NUM = ['valor', 'iss', 'irrf', 'liquido'];
function ppItemHtml(x) {
  const d = ppDados(x), av = ppAvisos(x, d), ed = ppEdita.has(x.k), id = 'pp' + x.k.replace(/[^a-zA-Z0-9]/g, '_');
  const dados = [d.contrato && `Contrato ${esc(d.contrato)}`, d.nf && `NF ${esc(d.nf)}`, d.empenho && `empenho ${esc(d.empenho)}`, d.iss && `ISS ${fmt(d.iss)}`, d.irrf && `IRRF ${fmt(d.irrf)}`, d.liquido != null && d.liquido !== d.valor && `líquido ${fmt(d.liquido)}`].filter(Boolean).join(' · ');
  return `<div class="ppit" data-ppk="${esc(x.k)}"><label class="ppck"><input type="checkbox" data-ppm ${ppMarcado(x, av) && !av.erro ? 'checked' : ''} ${av.erro ? 'disabled' : ''} aria-label="Lançar ${esc(d.credor)}, ${fmt(d.valor)}"></label><div class="ppc">
    <div class="t"><span>${esc(d.credor || '(sem credor)')}</span><span>${fmt(d.valor)}</span></div><div class="d">${dados}</div><div class="d">${d.data ? `Recebido em ${dataDia(d.data)}` : 'Sem data de recebimento'}</div>
    ${av.lista.map(a => `<div class="aviso am">${a}</div>`).join('')}${av.erro && !av.lista.includes(av.erro) ? `<div class="aviso">${av.erro}</div>` : ''}
    ${ed ? `<div class="ppform">${PP_CAMPOS.map(([k, r, cls]) => `<div class="${cls || ''}"><label for="${id}_${k}">${r}</label><input id="${id}_${k}" data-ppf="${k}" ${k === 'data' ? `type="date" max="${hojeISO()}"` : `type="text" ${k === 'credor' ? 'list="listaCredores"' : PP_NUM.includes(k) ? 'inputmode="decimal"' : ''}`} autocomplete="off" value="${esc(PP_NUM.includes(k) ? fmtIn(d[k]) : d[k] || '')}"></div>`).join('')}</div>` : ''}
    <div class="ppac"><button class="lnk" data-pped aria-expanded="${ed}">${ed ? 'Fechar' : 'Corrigir'}</button><button class="lnk" data-ppign>Não lançar</button></div></div></div>`;
}
function ppRender() {
  if (!ppAberta) return;
  const r = ppAgora(), porPasta = new Map(); r.novos.forEach(x => { if (!porPasta.has(x.pasta)) porPasta.set(x.pasta, []); porPasta.get(x.pasta).push(x); });
  const nomeDir = ppDir?.name || '', difer = r.lancados.map(x => {
    const p = x.proc, l = []; if (ppCtNum(x.contrato) && x.contrato.includes('-') && /-\s*[A-Z]/i.test(p.referente || '') && tokContrato(x.contrato) !== tokContrato(parContrato(p.referente) || p.referente)) l.push(`contrato: app ${esc(p.referente)}, pasta ${esc(x.contrato)}`);
    if (x.demonstrativo && (ppCent(p.iss_valor) !== ppCent(x.iss) || ppCent(p.irrf_valor) !== ppCent(x.irrf))) l.push(`retenções: app ISS ${fmt(p.iss_valor)} e IRRF ${fmt(p.irrf_valor)}, pasta ISS ${fmt(x.iss)} e IRRF ${fmt(x.irrf)}`);
    if (x.empenho && String(p.empenho || '').trim() && tokContrato(p.empenho) !== tokContrato(x.empenho)) l.push(`empenho: app ${esc(p.empenho)}, pasta ${esc(x.empenho)}`);
    return l.length ? { x, l } : null; }).filter(Boolean);
  const foco = document.activeElement?.id, el = $('ppCorpo'), rolou = $('ppSheet').firstElementChild.scrollTop;
  porHtml(el, `<div class="cpasta"><span class="cpnome">${ic('pasta')}<span>${nomeDir ? `Pasta <b>${esc(nomeDir)}</b>` : ppPastas.size ? 'Pasta escolhida' : 'Nenhuma pasta escolhida'}${ppInfo ? ` <span class="muted">· ${esc(ppInfo)}</span>` : ''}</span></span><span class="cpbot">${ppDir ? `<button class="btn sec peq" data-ppver ${ppLendo ? 'disabled' : ''}>Verificar agora</button>` : ''}<button class="lnk" data-pptroca>${ppDir || ppPastas.size ? 'Trocar' : 'Escolher a pasta'}</button>${ppDir ? '<button class="lnk per" data-ppdesl>Desligar</button>' : ''}</span></div>
    <p class="clendo" id="ppProg" role="status" ${ppProg ? '' : 'hidden'}><span class="spin"></span> <span>${esc(ppProg)}</span></p>
    ${r.novos.length ? `<h3>${plu(r.novos.length, 'processo novo', 'processos novos')}</h3><p class="muted">Os que não deixam dúvida já estão marcados. A data de recebimento não está nos PDFs: fica em branco, e você preenche em Corrigir ou depois, no processo.</p>
      ${[...porPasta].map(([n, l]) => `<section class="card ppg"><div class="pptop"><b>${esc(n)}</b>${l.length > 1 ? `<span class="ppac"><button class="lnk" data-pptds="${esc(n)}">Marcar todos</button><button class="lnk" data-ppnenhum="${esc(n)}">Não lançar nenhum</button></span>` : ''}</div>${l.map(ppItemHtml).join('')}</section>`).join('')}`
      : ppLendo ? '' : `<div class="vazio">${ppPastas.size ? 'Nenhum processo novo: tudo o que está na pasta já foi lançado.' : 'Escolha a pasta "processos montados". O app só lê: nada é alterado nela.'}</div>`}
    ${r.empenhos.length ? `<h3>${plu(r.empenhos.length, 'empenho para completar', 'empenhos para completar')}</h3><p class="muted">Processos já lançados sem o número do empenho, que agora está no despacho da Contabilidade.</p><section class="card ppg">${r.empenhos.map(x => { const dv = x.empRepete || x.avisos.includes('empenho'); return `<div class="ppit" data-ppe="${x.proc.id}"><label class="ppck"><input type="checkbox" data-ppem ${ppMarca.get('e' + x.proc.id) ?? !dv ? 'checked' : ''} aria-label="Completar o empenho de ${esc(x.proc.credor)}"></label><div class="ppc"><div class="t"><span>${esc(x.proc.credor)}</span><span>${fmt(montante(x.proc))}</span></div><div class="d">${esc(x.proc.referente || '')} · empenho <b>${esc(x.empenho)}</b></div>${dv ? `<div class="aviso am">${x.empRepete ? 'O mesmo empenho está em mais de uma nota da pasta.' : 'Ligado pela ordem dos despachos.'} Confira antes.</div>` : ''}</div></div>`; }).join('')}<div class="row mt"><button class="btn cont peq" data-ppemp>Completar os marcados</button></div></section>` : ''}
    ${difer.length ? `<details class="card ppg"><summary>${plu(difer.length, 'processo lançado está diferente', 'processos lançados estão diferentes')} da pasta</summary>${difer.map(({ x, l }) => `<div class="ppit"><div class="ppc"><div class="t"><span>${esc(x.proc.credor)}</span><span>${fmt(montante(x.proc))}</span></div>${l.map(t => `<div class="aviso am">${t}</div>`).join('')}<div class="ppac"><button class="lnk" data-ppproc="${x.proc.id}">Abrir processo</button></div></div></div>`).join('')}</details>` : ''}
    ${r.ignorados.length ? `<details class="card ppg"><summary>${plu(r.ignorados.length, 'marcado para não lançar', 'marcados para não lançar')}</summary>${r.ignorados.map(x => `<div class="ppit" data-ppk="${esc(x.k)}"><div class="ppc"><div class="t"><span>${esc(x.cred.nome)}</span><span>${fmt(x.valor)}</span></div><div class="d">${esc(x.pasta)}</div><div class="ppac"><button class="lnk" data-ppvolta>Mostrar de novo</button></div></div></div>`).join('')}</details>` : ''}
    ${r.semTexto.length ? `<div class="aviso am">Sem dados para ler (PDF digitalizado ou fora do padrão): ${r.semTexto.map(esc).join('; ')}. Lance pela foto ou à mão.</div>` : ''}
    ${r.lancados.length ? `<p class="muted">${plu(r.lancados.length, 'processo da pasta já está', 'processos da pasta já estão')} no app.</p>` : ''}`);
  $('ppSheet').firstElementChild.scrollTop = rolou; if (/^pp.*_/.test(foco || '')) $(foco)?.focus({ preventScroll: true }); ppBotao(r);
}
const ppVao = (r = ppAgora()) => r.novos.filter(x => { const av = ppAvisos(x, ppDados(x)); return !av.erro && ppMarcado(x, av); });
function ppBotao(r) { const n = ppVao(r).length; $('ppPe').hidden = !(r || ppAgora()).novos.length; $('ppOk').disabled = !n || ppLancando || ppLendo; $('ppOk').textContent = ppLancando ? 'Lançando…' : n ? `Lançar ${plu(n, 'processo', 'processos')}` : 'Marque os que vão ser lançados'; }
function ppAbrir() { if (!ppPode()) return; ppAberta = true; $('ppErro').textContent = ''; $('ppSheet').classList.add('on'); ppRender(); }
function ppFechar() { ppAberta = false; ppEdita.clear(); $('ppSheet').classList.remove('on'); }

/* ---- Lançar ---- */
// O número do processo sai dos dados dele: dois computadores lançando a mesma nota não criam dois processos
async function ppId(x) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('procont-pasta|' + x.k))).slice(0, 16); h[6] = h[6] & 15 | 64; h[8] = h[8] & 63 | 128;
  const s = [...h].map(b => b.toString(16).padStart(2, '0')).join(''); return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}
async function ppLancar() {
  if (ppLancando || !ppPode()) return; const l = ppVao(); if (!l.length) return;
  ppLancando = true; $('ppErro').textContent = ''; ppBotao(); const quem = usuario?.id, falhou = []; let ok = 0, ja = 0;
  try {
    for (const x of l) {
      if (usuario?.id !== quem) return;
      const d = ppDados(x), credor = credorCadastrado(d.credor) || d.credor.trim(), id = await ppId(x);
      if (processos.has(id)) { ja++; continue; }
      const linha = { id, credor, empenho: d.empenho.trim(), mes: d.mes, referente: d.contrato.trim() ? (/^\d/.test(d.contrato.trim()) ? 'Nº ' : '') + d.contrato.trim() : 'N/D', nota: d.nf.trim() ? `NF nº ${d.nf.trim()}` : '', data_recebimento: d.data || null,
        valor: d.valor, iss_valor: d.iss || null, irrf_valor: d.irrf || null, valor_liquido: d.liquido, diarias: false, leitura: 'ok' };
      try { const p = await criarProcesso(linha); processos.set(p.id, normalizar(p)); ppForm.delete(x.k); ppMarca.delete(x.k); ppEdita.delete(x.k); ok++; }
      catch (e) { console.warn('pasta', e); falhou.push(`${credor}: ${msgErro(e)}`); if (semRede(e)) break; }
    }
    if (falhou.length) $('ppErro').textContent = `Não ${falhou.length === 1 ? 'foi lançado' : 'foram lançados'}: ${falhou.join('; ')}`;
    if (ok || ja) toast([ok && plu(ok, 'processo lançado', 'processos lançados'), ja && `${ja} já ${ja === 1 ? 'estava' : 'estavam'} no app`].filter(Boolean).join(', ') + '.', 4000);
  } finally { ppLancando = false; if (usuario?.id === quem) { render(); ppRender(); if (ppAberta && ok && !falhou.length && !ppAgora().novos.length && !ppAgora().empenhos.length) ppFechar(); } }
}
// Só preenche o empenho que ainda está em branco: o que alguém digitou nunca é trocado
async function ppCompletar() {
  const l = ppAgora().empenhos.filter(x => ppMarca.get('e' + x.proc.id) ?? !(x.empRepete || x.avisos.includes('empenho'))); if (!l.length || ppLancando) { if (!l.length) toast('Marque os empenhos que vão ser completados.'); return; }
  ppLancando = true; let ok = 0; const falhou = [];
  try {
    for (const x of l) {
      try {
        const { data, error } = await sb.from('processos').update({ empenho: x.empenho }).eq('id', x.proc.id).eq('empenho', '').select(); if (error) throw error;
        if (data.length) { processos.set(data[0].id, normalizar(data[0])); ok++; } else await relerProcesso(x.proc.id);
      } catch (e) { falhou.push(`${x.proc.credor}: ${msgErro(e)}`); }
    }
    $('ppErro').textContent = falhou.length ? 'Empenho não gravado: ' + falhou.join('; ') : ''; toast(ok ? plu(ok, 'empenho completado', 'empenhos completados') + '.' : 'Nenhum empenho foi alterado.');
  } finally { ppLancando = false; render(); ppRender(); }
}
function ppIgnorar(ks, sim) { const s = ppIgnorados(); for (const k of [].concat(ks)) if (sim) s.add(k); else s.delete(k); ls.set('procPastaIgnorados', [...s]); geracao++; ppRender(); ppFaixaRender(); }

/* ---- Cliques (chamado pelo app.js depois que a página existe) ---- */
function ppLigar() {
  $('ppX').onclick = ppFechar; $('ppOk').onclick = ppLancar;
  $('ppSheet').addEventListener('click', e => { if (e.target === $('ppSheet')) ppFechar(); });
  $('ppFaixa').onclick = e => { if (e.target.closest('[data-ppabrir]')) ppAbrir(); };
  $('ppArq').onchange = async e => {
    const g = new Map(); for (const f of e.target.files) { const p = (f.webkitRelativePath || '').split('/'), n = p[p.length - 2]; if (/\.pdf$/i.test(f.name) && n && LEITOR_PASTA.nomePasta(n)) { if (!g.has(n)) g.set(n, []); g.get(n).push(f); } }
    e.target.value = ''; if (!g.size) { toast('Não achei pastas no formato "Empresa - DD-MM-AAAA".', 4000); return; } ppAbrir(); await ppLer(g);
  };
  const c = $('ppCorpo'), k = e => e.target.closest('[data-ppk]')?.dataset.ppk;
  c.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; const dt = b.dataset;
    if ('ppver' in dt) ppVerificar(true); else if ('pptroca' in dt) ppEscolher(); else if ('ppdesl' in dt) ppDesligar(); else if ('ppemp' in dt) ppCompletar();
    else if ('pped' in dt) { const x = k(e); if (!ppEdita.delete(x)) ppEdita.add(x); ppRender(); if (ppEdita.has(x)) c.querySelector(`[data-ppk="${CSS.escape(x)}"] [data-ppf]`)?.focus(); }
    else if ('ppign' in dt) ppIgnorar(k(e), true); else if ('ppvolta' in dt) ppIgnorar(k(e), false);
    else if ('pptds' in dt) { ppAgora().novos.filter(x => x.pasta === dt.pptds).forEach(x => ppMarca.set(x.k, true)); ppRender(); }
    else if ('ppnenhum' in dt) ppIgnorar(ppAgora().novos.filter(x => x.pasta === dt.ppnenhum).map(x => x.k), true);
    else if ('ppproc' in dt) { ppFechar(); abrirEditor(dt.ppproc); }
  });
  c.addEventListener('change', e => {
    const t = e.target, x = k(e);
    if ('ppm' in t.dataset) { ppMarca.set(x, t.checked); ppBotao(); }
    else if ('ppem' in t.dataset) ppMarca.set('e' + t.closest('[data-ppe]').dataset.ppe, t.checked);
    else if (t.dataset.ppf) {
      const c1 = t.dataset.ppf, num = PP_NUM.includes(c1); if (num && (valorInvalido(t.value) || parseNum(t.value) < 0)) { toast('Confira o valor digitado. Exemplo: 1.250,00', 4000); c._html = null; ppRender(); return; }
      ppForm.set(x, { ...ppForm.get(x), [c1]: num ? parseNum(t.value) : t.value.trim() }); ppMarca.set(x, true); c._html = null; setTimeout(ppRender); // depois que o foco já foi para o próximo campo
    }
  });
}
