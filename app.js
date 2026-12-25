'use strict';
/* ===================== Versão ===================== */
// O mesmo número fica em 3 lugares, trocados juntos a cada publicação: aqui, no index.html (data-versao e app.js?v=)
// e no sw.js. O GitHub Pages guarda os arquivos por até 10 minutos: se o aparelho juntar uma tela antiga com este
// app.js novo, busca a tela de novo e recarrega (uma vez só, para nunca ficar em laço).
const VERSAO = '47';
if (document.documentElement.dataset.versao !== VERSAO) {
  let ja = true; try { ja = sessionStorage.getItem('recarregou') === VERSAO; sessionStorage.setItem('recarregou', VERSAO); } catch { }
  if (!ja) {
    fetch(location.pathname, { cache: 'reload' }).catch(() => { }).then(() => location.reload());
    throw new Error('Tela de outra versão: recarregando.');
  }
}
/* ===================== Fluxo do processo ===================== */
// setor = quem pode mexer no processo nesta etapa (o administrador pode tudo)
const ETAPAS = [
// Compras monta → Contabilidade → (devolve ao Compras) → Controle Interno → pagamento
  { id: 'montagem', n: 1, label: 'Montagem (capa)', setor: 'compras', onde: 'Compras' },
  { id: 'enc_contabilidade', n: 2, label: 'Encaminhado à Contabilidade', setor: 'compras', onde: 'Contabilidade' },
  { id: 'contabilidade', n: 3, label: 'Devolvido pela Contabilidade', setor: 'compras', onde: 'Compras' },
  { id: 'controle', n: 4, label: 'No Controle Interno', setor: 'controle', onde: 'Controle Interno' },
  { id: 'correcao', n: 5, label: 'Devolvido ao Compras p/ correção', setor: 'compras', onde: 'Compras (correção)' },
  { id: 'controle_corrigido', n: 6, label: 'No Controle (corrigido)', setor: 'controle', onde: 'Controle Interno' },
  { id: 'pagamento', n: 7, label: 'Encaminhado p/ pagamento', setor: 'controle', onde: 'Financeiro' },
  { id: 'pos_pagamento', n: 8, label: 'No Controle após pagamento', setor: 'controle', onde: 'Controle Interno' },
  { id: 'concluido', n: 9, label: 'Encaminhado à Contabilidade (final)', setor: null, onde: 'Contabilidade (concluído)' },
];
// As sete paradas do caminho normal. A devolução para corrigir (5) e o corrigido (6) ficam na parada do Controle.
const TRILHA = ['montagem', 'enc_contabilidade', 'contabilidade', 'controle', 'pagamento', 'pos_pagamento', 'concluido'];
const paradaDe = st => Math.max(0, TRILHA.indexOf(['correcao', 'controle_corrigido'].includes(st) ? 'controle' : st));
const trilhaHtml = (st, cls = 'tri') => { const n = paradaDe(st); return `<span class="${cls}${st === 'correcao' ? ' volta' : st === 'concluido' ? ' fim' : ''}" aria-hidden="true">${TRILHA.map((_, i) => `<i${i < n ? ' class="f"' : i === n ? ' class="a"' : ''}></i>`).join('')}</span>`; };
const TRI = Object.fromEntries(ETAPAS.map(e => [e.id, trilhaHtml(e.id)]));
const etInfo = id => ETAPAS.find(e => e.id === id) || ETAPAS[0];
const SETORES = { compras: 'Compras', controle: 'Controle Interno' };
// Botões de cada etapa: para onde vai e o que pedir
const PASSOS = {
  montagem: [{ para: 'enc_contabilidade', txt: 'Encaminhar à Contabilidade', curto: 'Encaminhar' }],
  enc_contabilidade: [{ para: 'contabilidade', txt: 'Devolvido pela Contabilidade', curto: 'Registrar volta', mini: 'Voltou' }],
  contabilidade: [{ para: 'controle', txt: 'Encaminhar ao Controle Interno', curto: 'Encaminhar' }],
  controle: [{ para: 'pagamento', txt: 'Encaminhado p/ pagamento / foto enviada', curto: 'Enviar para pagamento', mini: 'Enviar', forma: true }, { para: 'correcao', txt: 'Devolver ao Compras p/ correção', curto: 'Devolver', motivo: true, perigo: true }],
  controle_corrigido: [{ para: 'pagamento', txt: 'Encaminhado p/ pagamento / foto enviada', curto: 'Enviar para pagamento', mini: 'Enviar', forma: true }, { para: 'correcao', txt: 'Devolver ao Compras p/ correção', curto: 'Devolver', motivo: true, perigo: true }],
  correcao: [{ para: 'controle_corrigido', txt: 'Devolver ao Controle corrigido', curto: 'Devolver corrigido', mini: 'Corrigido' }],
  pagamento: [{ para: 'pos_pagamento', txt: 'Pago, voltou ao Controle', curto: 'Registrar pagamento', mini: 'Pago', data: true }],
  pos_pagamento: [{ para: 'concluido', txt: 'Encaminhar à Contabilidade (final)', curto: 'Encaminhar' }],
  concluido: [],
};
const CAMPOS_NUM = ['valor', 'iss_valor', 'irrf_valor', 'valor_liquido'];

/* ===================== Utilidades ===================== */
const $ = id => document.getElementById(id);
const ic = n => `<svg class="ic" aria-hidden="true"><use href="#i-${n}"/></svg>`; // ícones definidos no index.html
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const r2 = n => Math.round(n * 100) / 100;
const n2 = v => v == null || v === '' ? null : r2(Number(v)); // numeric do Postgres chega como texto/número
// Um formatador só para todos: criar um a cada valor era boa parte do tempo de desenho
const NUM2 = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }), DIA = new Intl.DateTimeFormat('pt-BR');
const fmt = v => v == null ? '-' : 'R$ ' + NUM2.format(Number(v));
const fmtIn = v => v == null ? '' : NUM2.format(Number(v));
const hoje = () => new Date().toLocaleDateString('pt-BR');
let hojeGuardado = '', hojeAte = 0; // vale por 1 segundo: é pedido milhares de vezes em cada desenho
const hojeISO = () => { const t = Date.now(); if (t < hojeAte && t > hojeAte - 1001) return hojeGuardado; const d = new Date(t); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); hojeAte = t + 1000; return hojeGuardado = d.toISOString().slice(0, 10); };
// Guarda o que se calcula de cada linha enquanto ela não muda (a linha que muda chega como objeto novo)
const porLinha = f => { const m = new WeakMap(); return o => { let v = m.get(o); if (v === undefined) m.set(o, v = f(o)); return v; }; };
// Os dados do app: qualquer mudança neles vence o que foi calculado com "umaVez"
let geracao = 0;
class Dados extends Map { constructor(x) { super(); geracao++; if (x) for (const [k, v] of x) super.set(k, v); } set(k, v) { geracao++; return super.set(k, v); } delete(k) { geracao++; return super.delete(k); } }
const contas = new Map(); let contasDe = '';
function umaVez(nome, f) { const g = geracao + '|' + hojeISO(); if (g !== contasDe) { contas.clear(); contasDe = g; } if (!contas.has(nome)) contas.set(nome, f()); return contas.get(nome); }
const dataHora = s => s ? new Date(s).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
const dataCurta = s => s ? DIA.format(new Date(s)) : '';
const dataDia = s => s ? s.split('-').reverse().join('/') : ''; // 'aaaa-mm-dd' -> 'dd/mm/aaaa'
// Texto para comparar na busca: sem acento e em minúsculas ("construcoes" acha "Construções")
const paraBusca = s => semAcento(String(s ?? '').normalize('NFC')).toLowerCase();
const listaE = l => l.length < 2 ? l.join('') : l.slice(0, -1).join(', ') + ' e ' + l[l.length - 1];
// Desenha só se o conteúdo mudou, e devolve o foco ao mesmo botão: o redesenho de cada minuto (ou de cada mudança da
// equipe) não fecha uma lista aberta nem tira o lugar de quem usa o teclado.
const chaveFoco = e => e.id ? '#' + CSS.escape(e.id) : [...e.attributes].filter(x => x.name.startsWith('data-')).map(x => `[${x.name}="${CSS.escape(x.value)}"]`).join('') || null;
function porHtml(el, html) {
  if (el._html === html) return;
  el._itens = null;
  const f = el.contains(document.activeElement) && document.activeElement !== el ? chaveFoco(document.activeElement) : null;
  el.innerHTML = el._html = html;
  if (f) el.querySelector(f)?.focus({ preventScroll: true });
}
// Lista com chave: troca só as linhas que mudaram e põe na ordem. itens: [{ id, html }]
const molde = document.createElement('template');
const criar = html => { molde.innerHTML = html; return molde.content.firstElementChild; };
function porItens(el, itens) {
  const antes = el._itens;
  if (!antes || !antes.size) { el.innerHTML = itens.map(i => i.html).join(''); el._itens = new Map(itens.map((x, i) => [x.id, { html: x.html, el: el.children[i] }])); return; }
  const f = el.contains(document.activeElement) && document.activeElement !== el ? chaveFoco(document.activeElement) : null, novos = new Map();
  for (const x of itens) { const v = antes.get(x.id); if (v && v.html === x.html) novos.set(x.id, v); else { const n = criar(x.html); if (v) v.el.replaceWith(n); novos.set(x.id, { html: x.html, el: n }); } }
  for (const [id, v] of antes) if (!novos.has(id)) v.el.remove();
  let aqui = el.firstElementChild;
  for (const v of novos.values()) { if (v.el === aqui) aqui = aqui.nextElementSibling; else el.insertBefore(v.el, aqui); }
  el._itens = novos;
  if (f && !el.contains(document.activeElement)) el.querySelector(f)?.focus({ preventScroll: true });
}
/* ---- Movimento: só para mostrar o que mudou. Quem pediu menos movimento no aparelho não vê nada disso ---- */
const calmo = matchMedia('(prefers-reduced-motion: reduce)');
// Desenha de novo e leva cada cartão do lugar antigo ao novo
function comMovimento(desenhar) {
  if (calmo.matches || document.hidden || abaAtual !== 'processos') return desenhar();
  const alvos = () => [...document.querySelectorAll('#pLista [data-id], #pQuadro [data-id]')].slice(0, 160), alto = innerHeight, antes = new Map();
  for (const e of alvos()) { const r = e.getBoundingClientRect(); if (r.bottom > 0 && r.top < alto) antes.set(e.dataset.id, r); }
  const y = desenhar();
  for (const e of alvos()) {
    const a = antes.get(e.dataset.id); if (!a) continue;
    const r = e.getBoundingClientRect(), dx = a.left - r.left, dy = a.top - r.top;
    if (Math.abs(dx) + Math.abs(dy) > 1 && r.top < alto && r.bottom > 0) e.animate([{ transform: `translate(${dx}px,${dy}px)`, zIndex: 3 }, { transform: 'none', zIndex: 3 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
  }
  return y;
}
const mudados = new Set(); // o que outra pessoa acabou de mudar: pisca uma vez no próximo desenho
function piscar() { for (const id of mudados) document.querySelectorAll(`#pLista [data-id="${CSS.escape(id)}"], #pQuadro [data-id="${CSS.escape(id)}"]`).forEach(e => { e.classList.remove('mudou'); void e.offsetWidth; e.classList.add('mudou'); }); mudados.clear(); }
const montante = p => p.valor != null ? p.valor : (p.valor_liquido || 0);
// Sem acentos com a mesma tabela do banco (norm_credor e tok_contrato), para app e aviso das 8h darem o mesmo resultado
const ACENTOS = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑÝáàâãäéèêëíìîïóòôõöúùûüçñýÿ', SEM_ACENTO = 'AAAAAEEEEIIIIOOOOOUUUUCNYaaaaaeeeeiiiiooooouuuucnyy';
const semAcento = s => String(s || '').replace(/[^\x00-\x7f]/g, c => { const i = ACENTOS.indexOf(c); return i < 0 ? c : SEM_ACENTO[i]; });
const RX_SA = /\bs(\. ?| )a\b(?=\.? *($|[^a-z0-9 .]))/g; // "S.A.", "S. A." e "S A" no fim do nome (iniciais no meio continuam)
const normas = new Map(); // o mesmo nome é comparado centenas de vezes por desenho
const norm = s => { let v = normas.get(s); if (v === undefined) { if (normas.size > 9000) normas.clear(); normas.set(s, v = semAcento(s).toLowerCase().replace(/\b(ltda|me|epp|eireli|s\/?a)\b/g, '').replace(RX_SA, '').replace(/[^a-z0-9]/g, '')); } return v; };
const ehDiarias = credor => norm(credor) === 'diarias'; // "DIÁRIAS", "diarias"… (no banco fica sempre "Diárias")
// Valor em reais: "1.250" e "1.250,00" são mil duzentos e cinquenta; "1250.5" também vale. O que deixa dúvida
// (ex.: "1,250.00") devolve null: quem chama usa valorInvalido para avisar em vez de gravar em branco.
const limpaNum = s => String(s ?? '').replace(/[R$\s]/g, '');
function parseNum(s) {
  if (typeof s === 'number') return Number.isFinite(s) ? r2(s) : null;
  s = limpaNum(s);
  if (/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d{0,2})?$/.test(s)) return r2(Number(s.replace(/\./g, '').replace(',', '.')));
  return /^-?\d+\.\d{1,2}$/.test(s) ? r2(Number(s)) : null;
}
const valorInvalido = s => !!limpaNum(s) && parseNum(s) == null;
let toastT;
// acao: { txt, f } põe um botão no aviso (ex.: Desfazer)
function toast(msg, ms = 2800, acao = null) {
  const t = $('toast'); t.textContent = msg; t.style.display = 'none'; void t.offsetWidth; t.style.display = 'flex';
  if (acao) { const b = document.createElement('button'); b.type = 'button'; b.textContent = acao.txt; b.onclick = () => { t.style.display = 'none'; acao.f(); }; t.append(b); }
  clearTimeout(toastT); toastT = setTimeout(() => t.style.display = 'none', ms);
}
// Janela de pergunta do próprio app (no lugar do prompt/confirm do navegador). Devolve o texto digitado, ou null se cancelou.
let pdFim = null;
function pedir({ titulo, texto = '', rotulo = '', valor = '', tipo = 'text', ok = 'OK', perigo = false, campo = true, obrigatorio = false }) {
  fecharPedido(null);
  $('pdTit').textContent = titulo; $('pdTexto').textContent = texto; $('pdTexto').hidden = !texto;
  $('pdCampo').hidden = !campo; $('pdRot').textContent = rotulo; $('pdValor').type = tipo; $('pdValor').value = valor;
  $('pdOk').textContent = ok; $('pdOk').classList.toggle('per', perigo); $('pdErro').textContent = '';
  $('pedido').classList.add('on');
  setTimeout(() => (campo ? $('pdValor') : perigo ? $('pdCanc') : $('pdOk')).focus(), 50);
  return new Promise(res => { pdFim = { res, campo, obrigatorio }; });
}
const confirmar = (titulo, texto = '', ok = 'Confirmar', perigo = false) => pedir({ titulo, texto, ok, perigo, campo: false }).then(v => v != null);
function fecharPedido(v) { const f = pdFim; pdFim = null; $('pedido').classList.remove('on'); if (f) f.res(v); }
const ls = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { } },
};
/* ---- Aparência: clara (padrão), escura ou a do aparelho ---- */
const mqClaro = matchMedia('(prefers-color-scheme: light)');
function aplicarTema() {
  const t = ls.get('tema', 'claro'), claro = t === 'claro' || (t === 'auto' && mqClaro.matches);
  document.documentElement.dataset.tema = claro ? 'claro' : 'escuro';
  document.querySelector('meta[name=color-scheme]').content = claro ? 'light' : 'dark';
  $('tombQuadro').contentWindow?.tombTema?.();
}
aplicarTema(); mqClaro.addEventListener('change', aplicarTema);

/* ---- Celular: puxar a janela para baixo fecha (o mesmo que tocar no X) ---- */
function puxarParaFechar(j) {
  const cx = j.firstElementChild; let y0 = null, dy = 0;
  cx.addEventListener('touchstart', e => { y0 = !pc && cx.scrollTop <= 0 && e.touches.length === 1 && (e.touches[0].clientY - cx.getBoundingClientRect().top < 64) && !e.target.closest('button,input,select,textarea') ? e.touches[0].clientY : null; dy = 0; }, { passive: true });
  cx.addEventListener('touchmove', e => { if (y0 == null) return; dy = Math.max(0, e.touches[0].clientY - y0); cx.style.transition = 'none'; cx.style.transform = `translateY(${dy}px)`; }, { passive: true });
  const fim = () => { if (y0 == null) return; y0 = null; cx.style.transition = 'transform .2s'; cx.style.transform = ''; if (dy > 90) cx.querySelector('h2 button')?.click(); };
  cx.addEventListener('touchend', fim); cx.addEventListener('touchcancel', () => { dy = 0; fim(); });
}
/* ---- Janelas: foco e teclado ---- */
// Ao abrir, o foco vai para a janela e o resto da tela fica fora do alcance do Tab; ao fechar, volta para onde estava.
const JANELAS = ['ppSheet', 'sheet', 'contSheet', 'contEmp', 'acesso', 'mover', 'credSel', 'divSel', 'novoSel', 'parAss', 'pedido']; // de baixo para cima
const focoAntes = new Map(); // janela aberta → quem tinha o foco
function arrumarJanelas() {
  const on = i => $(i).classList.contains('on'), topo = JANELAS.filter(on).pop(), foco = document.activeElement;
  const abriu = JANELAS.filter(i => on(i) && !focoAntes.has(i)), fechou = JANELAS.filter(i => !on(i) && focoAntes.has(i));
  abriu.forEach(i => focoAntes.set(i, { el: foco, chave: foco && foco !== document.body ? chaveFoco(foco) : null }));
  for (const el of [document.querySelector('header'), $('faixa'), $('rolagem'), $('nav')]) el.inert = !!topo;
  JANELAS.forEach(i => $(i).inert = !!topo && i !== topo);
  if (abriu.includes(topo) && !$(topo).contains(document.activeElement)) $(topo).querySelector('h2 span')?.focus({ preventScroll: true });
  if (fechou.length) {
    const v = focoAntes.get(fechou[0]); fechou.forEach(i => focoAntes.delete(i));
    const alvo = v.el?.isConnected && v.el !== document.body ? v.el : v.chave && document.querySelector(v.chave);
    if (alvo && !alvo.closest('[inert]')) alvo.focus({ preventScroll: true });
  }
}
JANELAS.forEach(i => { new MutationObserver(arrumarJanelas).observe($(i), { attributes: true, attributeFilter: ['class'] }); puxarParaFechar($(i)); });
// O que o navegador e o servidor dizem em inglês vira uma frase que diz o que fazer; as mensagens do nosso banco já vêm prontas
const ERROS = [[/failed to fetch|networkerror|load failed|network request|fetch failed|timeout|timed out/i, 'Sem conexão com o servidor. Verifique a internet e tente de novo.'],
  [/invalid login/i, 'E-mail ou senha incorretos.'], [/email not confirmed/i, 'Este e-mail ainda não foi confirmado.'], [/rate limit|too many requests/i, 'Muitas tentativas seguidas. Espere um minuto e tente de novo.'],
  [/jwt|refresh token|session.*missing/i, 'A sua entrada venceu. Saia e entre de novo.'], [/row-level security|permission denied/i, 'Você não tem permissão para fazer isso.'],
  [/duplicate key/i, 'Isso já está cadastrado.'], [/violates .*constraint|invalid input syntax|out of range/i, 'Algum dado não é aceito. Confira os campos.'], [/payload too large|exceeded the maximum/i, 'O arquivo é grande demais.']];
const semRede = e => ERROS[0][0].test(e?.message || String(e)); // pode ter gravado mesmo assim: só a resposta se perdeu
const msgErro = e => { const m = (e && (e.message || e.error_description)) || String(e); return ERROS.find(([rx]) => rx.test(m))?.[1] || m; };

/* ===================== Servidor (Supabase) ===================== */
const CFG = window.CAPAS_CONFIG || {};
let sb = null, usuario = null;
let processos = new Dados(); // id -> processo
let perfis = new Dados();    // id -> perfil
let credores = new Dados();  // id -> { id, nome } (nomes padronizados)
let mensais = new Dados();   // id -> mensalidade (credor + contrato que chega todo mês)
let mensaisMeses = new Dados(); // 'id|aaaa-mm' -> exceção do mês (dispensada, processo vinculado ou fatura solicitada)
let canal = null;
const meuPerfil = () => (usuario && perfis.get(usuario.id)) || { setor: null, admin: false, dono: false, divisoes: ['pagamento'], nome: '' };
// Só o dono do app define setor, administrador e divisões de cada pessoa (mesma regra do banco, que é quem garante)
const souDono = () => !!meuPerfil().dono;
// No banco, 'pagamento' libera os processos e o setor diz de qual das duas divisões a pessoa é.
// Sem setor, ela só consulta e abre as duas. Os processos são os mesmos: o que muda é a fila e o que dá para mexer.
const DIV_PAG = ['compras', 'controle'];
const temPagamento = () => { const p = meuPerfil(); return !!p.admin || (p.divisoes || []).includes('pagamento'); };
const podeAbrir = k => {
  const p = meuPerfil(); if (p.admin) return true;
  return DIV_PAG.includes(k) ? temPagamento() && (!p.setor || p.setor === k) : (p.divisoes || []).includes(k);
};
const minhasDivisoes = () => Object.keys(DIVISOES).filter(podeAbrir);
const souAdmin = () => !!meuPerfil().admin;
const tombAdm = () => souAdmin() || (podeAbrir('tombamento') && !!meuPerfil().tomb_adm); // administrador do patrimônio
const meuSetor = () => temPagamento() ? meuPerfil().setor : null; // o setor só vale para quem abre os processos
const podeMexer = p => souAdmin() || (!!meuSetor() && meuSetor() === etInfo(p.status).setor);
// Excluir apaga o histórico: o Compras só exclui na Montagem; depois disso, só o administrador (mesma regra do banco).
const podeExcluir = p => souAdmin() || (meuSetor() === 'compras' && p.status === 'montagem');
const podeLancar = () => souAdmin() || meuSetor() === 'compras';
const lancaAqui = () => podeLancar() && divisao !== 'controle'; // processo novo entra pela divisão Compras
const setorDaTela = () => divisao === 'controle' ? 'controle' : 'compras';
const podeRecolher = () => souAdmin() || meuSetor() === 'controle';

function normalizar(p) {
  const o = { ...p };
  CAMPOS_NUM.forEach(k => o[k] = n2(p[k]));
  o.duvida_campos = Array.isArray(p.duvida_campos) ? p.duvida_campos : [];
  return o;
}
// Tabela inteira: o servidor devolve no máximo 1.000 linhas por vez. null = banco ainda sem a tabela (versão antiga)
async function todasLinhas(tabela, ordem = ['id'], colunas = '*', filtro = q => q) {
  const todas = [];
  for (let de = 0; ; de += 1000) {
    let q = filtro(sb.from(tabela).select(colunas)); for (const c of ordem) q = q.order(c);
    const { data, error } = await q.range(de, de + 999);
    if (error) { if (/^(42P01|PGRST205)$/.test(error.code || '')) { console.warn(tabela, error); return null; } throw error; }
    todas.push(...data); if (data.length < 1000) return todas;
  }
}
async function carregarPerfis() { perfis = new Dados((await todasLinhas('perfis', ['criado_em', 'id'])).map(p => [p.id, p])); }
// Uma carga por vez. Se algo mudar no meio (ou alguém pedir outra), busca de novo antes de terminar: nada se perde.
let carga = 'nao';        // 'nao' | 'lendo' | 'ok' | 'erro'
let cargaAtual = null, mudouNaCarga = false;
function carregarTudo() {
  if (cargaAtual) { mudouNaCarga = true; return cargaAtual; }
  const esta = cargaAtual = buscarTudo().finally(() => { if (cargaAtual === esta) cargaAtual = null; }); // quem entrar depois não herda a carga de quem saiu
  return esta;
}
async function buscarTudo() {
  const quem = usuario?.id; let d;
  for (let i = 0; i < 3; i++) {
    mudouNaCarga = false;
    d = await Promise.all([todasLinhas('perfis', ['criado_em', 'id']), todasLinhas('credores', ['nome', 'id'], 'id, nome'), todasLinhas('mensais'),
      todasLinhas('mensais_meses', ['mensal_id', 'mes']), todasLinhas('certidoes'), todasLinhas('processos', ['criado_em', 'id']), parBuscar(), contBuscar(),
      todasLinhas('status_historico', ['id'], 'processo_id, para', q => q.is('de', null).neq('para', 'montagem'))]);
    if (!usuario || usuario.id !== quem) return; // saiu da conta no meio
    if (!mudouNaCarga) break;
  }
  const mapa = (l, k, f = x => x) => new Dados((l || []).map(x => [k(x), f(x)]));
  perfis = mapa(d[0], x => x.id); credores = mapa(d[1], x => x.id); mensais = mapa(d[2], x => x.id, normMensal);
  mensaisMeses = mapa(d[3], x => chaveMes(x.mensal_id, x.mes)); certidoes = mapa(d[4], x => x.id); processos = mapa(d[5], x => x.id, normalizar); parReceber(d[6]); contGuardar(d[7]);
  entrouEm = new Map((d[8] || []).map(h => [h.processo_id, h.para]));
  carga = 'ok'; faixa('');
  if (mudouNaCarga) { clearTimeout(recarregarT); recarregarT = setTimeout(recarregarTudo, 3000); } // equipe mexendo sem parar
  podarSelecao(); atualizarListaCredores(); render(); renderAjustes();
  limparVazios();
}
// Aviso que não some sozinho, no alto da tela
function faixa(txt) { $('faixa').hidden = !txt; $('faixaTxt').textContent = txt; }
// No lugar da lista enquanto os dados não chegam: nunca parece que "não há nada"
const semCarga = () => carga === 'ok' ? '' : `<div class="vazio">${carga === 'erro' ? 'Os dados não foram carregados.<br>Use <b>Tentar de novo</b>, no alto da tela.' : '<span class="spin"></span> Carregando…'}</div>`;
// "Preencher à mão" grava o processo ao abrir o editor; se o app fechou antes de salvar, sobra um processo em branco.
// Apaga os em branco lançados por mim há mais de 30 minutos (ainda na Montagem, sem foto e sem nenhum dado).
const emBranco = p => p.leitura === 'ok' && !p.foto_path && p.status === 'montagem' && !p.empenho && !p.mes && !p.nota && !p.data_recebimento
  && (!p.referente || p.referente === 'N/D') && (!p.credor || p.credor === 'Diárias') && CAMPOS_NUM.every(k => p[k] == null);
async function limparVazios() {
  const velhos = [...processos.values()].filter(p => p.criado_por === usuario?.id && p.id !== editId && emBranco(p)
    && Date.now() - new Date(p.criado_em).getTime() > 30 * 60000 && podeExcluir(p));
  for (const p of velhos) await excluir(p.id, false).catch(() => { });
}
// O processo aberto no editor foi excluído, movido ou alterado por outra pessoa
function conferirEditorAberto() {
  if (!editId) return;
  const c = processos.get(editId);
  if (!c) { fecharEditor(); toast('Este processo foi excluído por outra pessoa.', 5000); return; }
  const { trocados, conflitos } = juntarMudancas(c), quem = c.alterado_por_nome || 'Outra pessoa', msg = [];
  if (c.status !== editEtapa) msg.push(`${c.status_por_nome || 'outra pessoa'} moveu este processo para "${etInfo(c.status).n}. ${etInfo(c.status).label}".`);
  if (conflitos.length) msg.push(`${quem} também mudou ${listaE(conflitos.map(k => ROT_CAMPO[k]))}. Ao salvar, você escolhe o que fica.`);
  if (msg.length) $('edErro').textContent = `Atenção: ${msg.join(' ')}${temDigitado() ? ' O que você digitou ainda não foi salvo.' : ''}`;
  else if (trocados.length) toast(`${quem} mudou ${listaE(trocados.map(k => ROT_CAMPO[k]))}. O editor já mostra o novo.`, 4500);
  editEtapa = c.status; aplicarEstadoEditor(c);
}
// Busca tudo de novo: na entrada, depois de ficar sem conexão (o tempo real não reenvia o que perdeu) e em "Tentar de novo".
// Se falhar, avisa no alto da tela e continua tentando, cada vez mais espaçado.
let recarregarT, jaIniciou = false;
async function recarregarTudo(tentativa = 1) {
  clearTimeout(recarregarT);
  if (!usuario || $('nav').hidden) return; // nas telas de nome e de espera não há o que carregar
  const acesso = acessoAtual(), quem = usuario.id;
  if (carga !== 'ok') { carga = 'lendo'; render(); }
  try {
    await carregarTudo(); if (usuario?.id !== quem) return;
    if (jaIniciou && acessoAtual() !== acesso) { aplicarAcesso(); return; } // o dono mudou o meu acesso enquanto eu estava sem conexão
    conferirEditorAberto();
    if (!jaIniciou) { jaIniciou = true; aposPrimeiraCarga(); }
  } catch (e) {
    console.warn('recarregar', e); if (usuario?.id !== quem) return;
    const tinha = carga === 'ok'; if (!tinha) { carga = 'erro'; render(); }
    faixa(`${navigator.onLine === false ? 'Sem internet. ' : ''}${tinha ? 'Não foi possível atualizar: o que aparece pode estar desatualizado.' : 'Não foi possível carregar os dados.'}`);
    recarregarT = setTimeout(() => recarregarTudo(tentativa + 1), Math.min(60, 5 * tentativa) * 1000);
  }
}
// Horário do banco sem o fuso, para comparar como texto: "…15.245" vem antes de "…15.245004"
const instante = s => String(s || '').replace(/(Z|[+-]\d\d(:?\d\d)?)$/, '');
function assinarTempoReal() {
  if (canal) { const velho = canal; canal = null; sb.removeChannel(velho); }
  let jaEntrou = false; // conectou uma vez: a próxima conexão é a volta de uma queda
  const ch = canal = sb.channel('processos');
  // mudança no meio de uma carga: a carga busca de novo
  const ouvir = (table, f) => ch.on('postgres_changes', { event: '*', schema: 'public', table }, ev => { mudouNaCarga = true; f(ev); });
  ouvir('processos', ev => {
      if (ev.eventType === 'DELETE') processos.delete(ev.old.id);
      else {
        if (instante(ev.new.alterado_em) < instante(processos.get(ev.new.id)?.alterado_em)) return; // aviso atrasado: a tela já tem coisa mais nova
        processos.set(ev.new.id, normalizar(ev.new)); if (carga === 'ok' && ev.new.alterado_por_nome !== meuPerfil().nome) mudados.add(ev.new.id);
      }
      podarSelecao(); agendarRender();
      if (editId && (ev.new?.id || ev.old?.id) === editId) conferirEditorAberto();
    });
  ouvir('perfis', ev => {
      const antes = acessoAtual();
      if (ev.eventType === 'DELETE') perfis.delete(ev.old.id); else perfis.set(ev.new.id, ev.new);
      if (acessoAtual() !== antes) { aplicarAcesso(); return; } // o dono mudou o que eu posso abrir
      $('tombQuadro').contentWindow?.tombEquipe?.();
      agendarRender(); renderAjustes();
      if (editId && processos.get(editId)) aplicarEstadoEditor(processos.get(editId)); // mudou o setor de alguém
    });
  ouvir('credores', ev => {
      if (ev.eventType === 'DELETE') credores.delete(ev.old.id); else credores.set(ev.new.id, ev.new);
      atualizarListaCredores();
    });
  ouvir('mensais', ev => {
      if (ev.eventType === 'DELETE') {
        mensais.delete(ev.old.id); // o banco apaga em cascata as dispensas e vínculos dela
        for (const k of [...mensaisMeses.keys()]) if (k.startsWith(ev.old.id + '|')) mensaisMeses.delete(k);
      } else mensais.set(ev.new.id, normMensal(ev.new));
      agendarRender();
    });
  ouvir('certidoes', ev => {
      if (ev.eventType === 'DELETE') certidoes.delete(ev.old.id); else certidoes.set(ev.new.id, ev.new);
      idxCert = null; agendarRender();
    });
  ouvir('mensais_meses', ev => {
      if (ev.eventType === 'DELETE') mensaisMeses.delete(chaveMes(ev.old.mensal_id, ev.old.mes));
      else mensaisMeses.set(chaveMes(ev.new.mensal_id, ev.new.mes), ev.new);
      agendarRender();
    });
  parOuvir(ouvir);
  ch.subscribe(st => {
      if (canal !== ch) return; // canal antigo, já trocado ou de quem saiu
      $('hInfo').innerHTML = `<span class="ponto off"></span>Reconectando…`; if (st === 'SUBSCRIBED') $('hInfo').textContent = ''; // só aparece quando a conexão cai
      // só a partir daqui as mudanças chegam sozinhas: a carga feita antes (ou em andamento) é repetida
      if (st === 'SUBSCRIBED') { mudouNaCarga = true; if (jaEntrou || !cargaAtual) recarregarTudo(); jaEntrou = true; }
    });
}
async function atualizar(id, campos) {
  const { data, error } = await sb.from('processos').update(campos).eq('id', id).select();
  if (error) throw error;
  if (!data.length) throw new Error('Este processo não está com o seu setor.');
  processos.set(id, normalizar(data[0])); comMovimento(render);
  return data[0];
}
async function chamar(fn, args) {
  const { data, error } = await sb.rpc(fn, args);
  if (error) throw error;
  if (data && data.id) { processos.set(data.id, normalizar(data)); comMovimento(render); }
  return data;
}

// A internet pode cair depois de gravar e antes da resposta: antes de dizer que falhou, confere no banco
async function relerProcesso(id) {
  const { data } = await sb.from('processos').select('*').eq('id', id); const p = data?.[0]; if (!p) return null;
  processos.set(id, normalizar(p)); comMovimento(render); return p;
}
async function moverNoBanco(args) {
  try { return await chamar('mover_processo', args); }
  catch (e) { if (semRede(e) && (await relerProcesso(args.p_id).catch(() => null))?.status === args.p_para) return processos.get(args.p_id); throw e; }
}
async function desfazerNoBanco(id) {
  const de = processos.get(id)?.status;
  try { return await chamar('desfazer_movimento', { p_id: id }); }
  catch (e) { const p = semRede(e) && await relerProcesso(id).catch(() => null); if (p && p.status !== de) return p; throw e; }
}
// linha.id é escolhido aqui: repetir com o mesmo número nunca cria um segundo processo
async function criarProcesso(linha) {
  const { data, error } = await sb.from('processos').insert(linha).select(); if (!error) return data[0];
  const p = (semRede(error) || error.code === '23505') && await sb.from('processos').select('*').eq('id', linha.id).then(r => r.data?.[0], () => null);
  if (p) return p; throw error;
}

/* ===================== Checagens e alertas ===================== */
const IRRF_OK = [4.8, 1.2, 0.24, 6.0, 5.04, 1.44];
const ISS_OK = [2, 2.5, 3, 4, 5];
const perto = (p, lista) => lista.some(x => Math.abs(p - x) <= 0.02);
function checar(c) {
  const p = [];
  let contaFecha = false;
  const neg = CAMPOS_NUM.filter(k => c[k] < 0); if (neg.length) p.push({ t: 'Valor negativo: ' + neg.map(k => ROT_CAMPO[k]).join(', '), grave: true });
  if (c.valor != null && c.valor_liquido != null) {
    const esp = r2(c.valor - (c.iss_valor || 0) - (c.irrf_valor || 0));
    contaFecha = Math.abs(esp - c.valor_liquido) <= 0.009;
    if (!contaFecha) p.push({ t: `Líquido esperado ${fmt(esp)} × escrito ${fmt(c.valor_liquido)}`, grave: true });
  }
  if (c.valor) {
    if (c.irrf_valor != null) {
      const pc = c.irrf_valor / c.valor * 100;
      if (!perto(pc, IRRF_OK)) p.push({ t: `IRRF = ${pc.toFixed(2).replace('.', ',')}% do valor (padrão 4,8 / 1,2 / 0,24%)` });
    }
    if (c.iss_valor != null) {
      const pc = c.iss_valor / c.valor * 100;
      if (!perto(pc, ISS_OK)) p.push({ t: `ISS = ${pc.toFixed(2).replace('.', ',')}% do valor (padrão 5%)` });
    }
  }
  // Dúvida só sobre valores some quando a conta fecha: a própria conta confirma os números.
  if (c.duvida) {
    const campos = Array.isArray(c.duvida_campos) && c.duvida_campos.length ? c.duvida_campos : null;
    const soValores = campos ? campos.every(k => CAMPOS_NUM.includes(k)) : true;
    if (!(contaFecha && soValores)) p.push({ t: 'Dúvida na leitura: ' + c.duvida });
  }
  return p;
}
// Duplicatas: mesma foto, ou mesmo credor + mesmo valor + mesmo empenho/referente.
// Usa um índice montado uma vez por desenho da tela (comparar todos com todos ficava lento com muitos processos).
let idxDup = null;
const chaveDados = q => norm(q.credor) + '|' + montante(q);
let idxDupDe = -1;
function montarIndiceDup() {
  const porFoto = new Map(), porDados = new Map();
  const add = (m, k, q) => { const l = m.get(k); if (l) l.push(q); else m.set(k, [q]); };
  for (const q of processos.values()) {
    if (q.leitura === 'lendo') continue;
    if (q.foto_hash) add(porFoto, q.foto_hash, q);
    if (q.leitura === 'ok' && norm(q.credor) && montante(q)) add(porDados, chaveDados(q), q);
  }
  idxDup = { porFoto, porDados }; idxDupDe = geracao;
}
function duplicatasDe(p) {
  if (p.leitura === 'lendo') return [];
  if (!idxDup) montarIndiceDup();
  const out = [], vistos = new Set();
  for (const q of (p.foto_hash && idxDup.porFoto.get(p.foto_hash)) || []) {
    if (q.id !== p.id) { out.push({ q, foto: true }); vistos.add(q.id); }
  }
  if (p.leitura !== 'ok' || !norm(p.credor) || !montante(p)) return out;
  for (const q of idxDup.porDados.get(chaveDados(p)) || []) {
    if (q.id === p.id || vistos.has(q.id)) continue;
    const mesmoEmp = tokContrato(p.empenho) === tokContrato(q.empenho); // "010/2026" = "10/2026"
    const mesmaRef = tokContrato(p.referente) === tokContrato(q.referente) || norm(p.referente) === norm(q.referente);
    if (p.credor === 'Diárias' ? mesmoEmp : (mesmoEmp && mesmaRef)) out.push({ q, foto: false });
  }
  return out;
}
// Capa que ficou "lendo" por mais de 5 minutos (app fechou no envio ou a leitura falhou sem responder)
const travada = p => p.leitura === 'lendo' && Date.now() - new Date(p.alterado_em || p.criado_em).getTime() > 5 * 60000; // o servidor libera a releitura depois de 5 minutos
const lendoDeVerdade = p => p.leitura === 'lendo' && !travada(p);
const textoDup = d => `${d.foto ? 'Mesma foto já enviada' : 'Possível duplicata'}: lançado por ${d.q.criado_por_nome || '?'} em ${dataCurta(d.q.criado_em)}`;
const haDias = n => n <= 0 ? 'desde hoje' : n === 1 ? 'há 1 dia' : `há ${n} dias`;
// Dias do calendário (de ontem à noite para hoje cedo já é 1 dia), como as pessoas contam
const diaDaEtapa = porLinha(p => Date.parse(dataLocal(p.status_em)));
const diasNaEtapa = p => Math.max(0, Math.round((Date.parse(hojeISO()) - diaDaEtapa(p)) / 864e5));
let diasParadoVal = Number(ls.get('diasParado', 3));
const diasParado = () => diasParadoVal;
const parado = p => p.status !== 'concluido' && !lendoDeVerdade(p) && diasNaEtapa(p) >= diasParado();
// Retenção a recolher: processo pago com ISS/IRRF retido ainda não recolhido
const retPendentes = p => !p.pago_em ? [] : [
  ...(p.iss_valor > 0 && !p.iss_recolhido_em ? ['iss'] : []),
  ...(p.irrf_valor > 0 && !p.irrf_recolhido_em ? ['irrf'] : []),
];

/* ===================== Filtros ===================== */
const filtros = { p: { f: 'comigo', busca: '' }, l: { f: 'todos', busca: '' } };
// "Onde está": com quem o processo está na prática. Os já pagos ficam à parte: não esperam pagamento, só o arquivamento.
const ONDES = [
  { k: 'compras', nome: 'Compras', et: ['montagem', 'contabilidade', 'correcao'] },
  { k: 'contab', nome: 'Contabilidade', et: ['enc_contabilidade'] },
  { k: 'controle', nome: 'Controle Interno', curto: 'Controle', et: ['controle', 'controle_corrigido'] },
  { k: 'financeiro', nome: 'Financeiro', et: ['pagamento'] },
  { k: 'pagos', nome: 'Pagos, no Controle', curto: 'Pagos', et: ['pos_pagamento'] },
];
function passaFiltro(c, f) {
  if (f === 'todos') return true;
  if (f.startsWith('em:')) return !!ONDES.find(o => o.k === f.slice(3))?.et.includes(c.status);
  if (f === 'comigo') return etInfo(c.status).setor === setorDaTela() && c.status !== 'concluido'; // a fila da divisão aberta
  if (f === 'parados') return parado(c);
  if (f === 'retencoes') return retPendentes(c).length > 0;
  if (f === 'abertos') return c.status !== 'concluido';
  if (f === 'foto_enviada') return c.status === 'pagamento' && c.forma_envio === 'foto'; // 7.1: subetapa do 7
  return c.status === f;
}
function filtrar(fl) {
  // todas as palavras, em qualquer ordem e sem acento; também acha pelo valor ("1.250,00") e pela data
  const ps = paraBusca(fl.busca).replace(/r\$/g, ' ').split(/\s+/).filter(Boolean);
  return emOrdem().filter(c => { if (!passaFiltro(c, fl.f) || (fl.q && !passaFiltro(c, fl.q))) return false; if (!ps.length) return true; const t = textoBusca(c); return ps.every(p => t.includes(p)); });
}
const textoBusca = porLinha(c => paraBusca([c.credor, c.empenho, c.referente, c.nota, c.mes, c.criado_por_nome, fmtIn(c.valor), fmtIn(c.valor_liquido), dataDia(c.data_recebimento)].join(' ')));
// Todos, do lançado por último para o primeiro; os que falharam na leitura vêm antes. Datas do banco comparam como texto.
const emOrdem = () => umaVez('ordem', () => [...processos.values()].sort((a, b) => falhou(b) - falhou(a) || (b.criado_em > a.criado_em ? 1 : b.criado_em < a.criado_em ? -1 : 0)));
const quantos = f => umaVez('n:' + f + '|' + (f === 'comigo' ? setorDaTela() : ''), () => { let n = 0; for (const c of processos.values()) if (passaFiltro(c, f)) n++; return n; });
const falhou = c => c.leitura === 'erro' || travada(c);
function chipsHtml(fl, extras) {
  const n = quantos;
  const cor = { parados: 'ruim', retencoes: 'at' }; // o que pede atenção: número em vermelho ou âmbar
  const chip = (f, txt) => `<button data-f="${f}" class="${fl.f === f ? 'on' : ''}">${txt} <b${cor[f] && n(f) ? ` class="${cor[f]}"` : ''}>${n(f)}</b></button>`;
  const etapa = ETAPAS.some(e => e.id === fl.f) || fl.f === 'foto_enviada';
  const opc = (v, t) => `<option value="${v}"${fl.f === v ? ' selected' : ''}>${t} (${n(v)})</option>`;
  return chip('todos', 'Todos') + extras.map(([f, t]) => chip(f, t)).join('') +
    `<select class="chip-sel${etapa ? ' on' : ''}" data-fsel aria-label="Filtrar por etapa"><option value="">Por etapa…</option>${ETAPAS.map(e => opc(e.id, `${e.n}. ${esc(e.label)}`) +
      (e.id === 'pagamento' ? opc('foto_enviada', `${e.n}.1. Foto enviada`) : '')).join('')}</select>`;
}

/* ===================== Renderização: Processos ===================== */
// Para sair do Compras (etapas 1 e 5) o processo precisa de credor, valor e data de recebimento (mesma regra do banco)
const FALTA_CAMPO = { credor: 'o credor', valor: 'o valor', data_recebimento: 'a data de recebimento', data_errada: 'corrigir a data de recebimento' };
// Data que não pode ser: futura ou de outro século (ano digitado errado)
const dataRuim = d => !!d && (d < '2000-01-01' || d > hojeISO());
// No Controle, o valor e o credor continuam exigidos para liberar o pagamento
const faltaPara = c => c.leitura !== 'ok' || !(exigeReceb(c) || ['controle', 'controle_corrigido'].includes(c.status)) ? [] : [!String(c.credor || '').trim() && 'credor', !(montante(c) > 0) && 'valor',
  exigeReceb(c) && (!c.data_recebimento ? 'data_recebimento' : dataRuim(c.data_recebimento) && 'data_errada')].filter(Boolean);
const etapaPill = p => { const e = etInfo(p.status); return `<span class="etapa">${TRI[e.id]}<span>${e.n}. ${esc(e.label)}</span></span>`; };
// De quais etapas se chega a cada uma (o contrário de PASSOS)
const ANTES = Object.fromEntries(ETAPAS.map(e => [e.id, ETAPAS.map(x => x.id).filter(x => PASSOS[x].some(s => s.para === e.id))]));
// Processo importado já numa etapa adiante: enquanto está nela, não há passo para devolver
let entrouEm = new Map();
const semAnterior = p => entrouEm.get(p.id) === p.status;
const SEM_PASSO = { avancar: null, devolver: null };
// Avançar: o passo normal. Devolver: no Controle, volta ao Compras com motivo; nas outras, volta uma etapa, e só quem fez o passo (ou o administrador) pode.
function passosDe(p) {
  if (p.leitura !== 'ok') return SEM_PASSO;
  const l = podeMexer(p) ? PASSOS[p.status] || [] : [], motivo = l.find(s => s.perigo);
  return { avancar: parPasso(p, l.find(s => !s.perigo) || null), devolver: motivo || (!semAnterior(p) && ANTES[p.status].some(a => souAdmin() || (meuSetor() && meuSetor() === etInfo(a).setor)) ? { volta: true, txt: 'Devolver para a etapa anterior', curto: 'Devolver' } : null) };
}
const alvoPasso = (p, s) => s.parecer ? `data-parecer="${p.id}"` : s.volta ? `data-volta="${p.id}"` : `data-mv="${p.id}" data-para="${s.para}"`;
// Na lista e no quadro, a palavra curta num contorno fino; o nome inteiro aparece ao passar o mouse e na janela que confirma
function passosHtml(p, mini = false) {
  const { avancar, devolver } = passosDe(p), b = (s, cls) => s ? `<button type="button" class="passo ${cls}" ${alvoPasso(p, s)} title="${esc(s.txt)}" aria-label="${esc(s.txt)}, ${esc(p.credor || 'processo')}">${esc((mini && s.mini) || s.curto)}</button>` : '';
  return avancar || devolver ? `<span class="ps">${b(devolver, 'volta')}${b(avancar, 'vai')}</span>` : '';
}
// No editor cabe o nome por extenso
function botoesPassos(p) {
  const { avancar, devolver } = passosDe(p);
  return (devolver ? `<button class="btn sec volta" ${alvoPasso(p, devolver)} title="${esc(devolver.txt)}">Devolver</button>` : '') + (avancar ? `<button class="btn sec vai" ${alvoPasso(p, avancar)}>${esc(avancar.txt)}</button>` : '');
}
const diasHtml = p => `<span class="${parado(p) ? 'ruim' : ''}">${haDias(diasNaEtapa(p))}</span>`;
// Avisos do processo: duplicata, conta que não fecha, dúvida da leitura, data que falta, retenção a recolher
function avisosHtml(c, comReceb) {
  const ret = retPendentes(c), falta = faltaPara(c).filter(k => comReceb || k !== 'data_recebimento'); // na tabela, a data que falta já aparece na coluna dela
  return duplicatasDe(c).map(d => `<div class="aviso">${esc(textoDup(d))}</div>`).join('') +
    checar(c).map(x => `<div class="aviso ${x.grave ? '' : 'am'}">${esc(x.t)}</div>`).join('') +
    (falta.length ? `<div class="aviso am">Falta ${listaE(falta.map(k => FALTA_CAMPO[k]))}${falta.join() === 'data_recebimento' && c.foto_path ? ' (não estava na capa)' : ''}.</div>` : '') +
    (ret.length ? `<div class="aviso am">A recolher: ${ret.map(r => r.toUpperCase()).join(' e ')}</div>` : '') +
    empAviso(c) + avisosCert(c);
}
function renderProcessos() {
  $('boxSetor').hidden = podeLancar() || !!meuPerfil().setor;
  $('boxSetor').textContent = 'Você ainda não tem setor definido: pode ver os processos, mas não alterá-los. Peça ao administrador para definir o seu setor.';
  renderAcao(); renderSituacao(); ppFaixaRender();
  if (idxDupDe !== geracao) idxDup = null;
  const vis = filtrar(filtros.p), todos = [...processos.values()];
  const lendo = todos.filter(lendoDeVerdade).length, erros = todos.filter(falhou).length;
  const linhas = [];
  const pl = (n, um, varios) => n === 1 ? um : varios.replace('#', n);
  if (envio.total) linhas.push(`<span class="spin"></span><span>Enviando fotos: ${envio.feitas} de ${envio.total}</span>`);
  if (lendo) linhas.push(`<span class="spin"></span><span>${pl(lendo, 'Lendo 1 capa…', 'Lendo # capas…')}</span>`);
  if (erros) linhas.push(`<span style="color:var(--err)">${pl(erros, '1 capa não foi lida', '# capas não foram lidas')}: ${pc ? 'clique na linha' : 'toque no cartão'} para tentar de novo.</span>`);
  renderOnde();
  if (carga === 'ok' && vis.length) { // o que está na tela, numa frase
    const n = vis.filter(parado).length;
    linhas.push(`${plu(vis.length, 'processo', 'processos')}, ${fmtCurto(vis.reduce((s, c) => s + montante(c), 0))}${n && filtros.p.q !== 'parados' ? `. <a href="#" data-ir="parados">${plu(n, 'parado', 'parados')} há ${diasParado()} dias ou mais</a>` : ''}`);
  }
  porHtml($('pResumo'), linhas.map(l => `<p>${l}</p>`).join(''));
  const vazio = semCarga() || `<div class="vazio">${processos.size ? (filtros.p.f === 'comigo' && !filtros.p.q && !filtros.p.busca.trim() ? `Nenhum processo na fila do ${SETORES[setorDaTela()]} agora.<br><button class="link" data-limpa>Ver todos</button>` : 'Nenhum processo neste filtro.<br><button class="link" data-limpa>Limpar filtros</button>') : (lancaAqui() ? `Nenhum processo ainda.<br>${pc ? 'Clique em <b>Novo processo</b> ou arraste as fotos para esta janela.' : 'Toque em <b>Novo</b> para enviar as fotos das capas.'}` : 'Nenhum processo ainda.')}</div>`;
  renderLote(vis);
  const quadro = visao === 'quadro' && carga === 'ok' && processos.size > 0;
  $('pLista').hidden = quadro; $('pQuadro').hidden = !quadro;
  document.querySelectorAll('#pVisoes button').forEach(b => { b.classList.toggle('on', b.dataset.vis === visao); b.setAttribute('aria-pressed', b.dataset.vis === visao); });
  if (quadro) { renderQuadro(vis); piscar(); return; }
  if (!vis.length) { porHtml($('pLista'), vazio); return; }
  // Computador: tabela ordenável; celular: cartões. Só as linhas que mudaram são trocadas
  const lista = $('pLista'), casca = pc ? tabelaHtml() : '<div class="plis"></div>';
  if (lista._casca !== casca || !lista._itens) { lista._html = null; lista.innerHTML = casca + '<div class="pmais"></div>'; lista._casca = casca; lista._itens = new Map(); }
  porItens(lista.querySelector(pc ? 'tbody' : '.plis'), (pc ? ordenar(vis) : vis).slice(0, limites.p).map(c => ({ id: c.id, html: (pc ? linhaHtml : cartaoHtml)(c) })));
  porHtml(lista.querySelector('.pmais'), botaoMais('p', vis.length));
  piscar();
}
function cartaoHtml(c) {
  const abrir = t => `<button type="button" class="abrir" data-abrir="${c.id}">${t}</button>`;
  let corpo;
  if (lendoDeVerdade(c)) corpo = `<div class="t"><span><span class="spin"></span> Lendo capa…</span></div><div class="d">Enviada por ${esc(c.criado_por_nome || '')}</div>`;
  else if (travada(c)) corpo = `<div class="t">${abrir('A leitura não terminou')}</div><div class="aviso">A foto não chegou a ser lida (o app pode ter sido fechado durante o envio). ${podeMexer(c) ? 'Toque para ler de novo ou preencher.' : ''}</div>`;
  else if (c.leitura === 'erro') corpo = `<div class="t">${abrir('Não foi possível ler')}</div><div class="aviso">${esc(c.leitura_erro)} ${podeMexer(c) ? 'Toque para tentar de novo ou preencher.' : ''}</div>`;
  else {
    const ret = [c.iss_valor != null && `ISS ${fmt(c.iss_valor)}`, c.irrf_valor != null && `IRRF ${fmt(c.irrf_valor)}`].filter(Boolean).join(', ');
    corpo = `<div class="t">${abrir(esc(c.credor || '(sem credor)'))}<span>${fmt(montante(c))}</span></div>
      <div class="linha2">${etapaPill(c)}${diasHtml(c)}</div>${c.nota ? `<div class="d">${esc(c.nota)}</div>` : ''}${ret ? `<div class="d">${ret}</div>` : ''}${avisosHtml(c, true)}
      <div class="pe"><div class="d">${refHtml(c)}</div>${lote ? '' : passosHtml(c)}</div>`;
  }
  return `<div class="proc${lote?.has(c.id) ? ' marcado' : ''}" data-id="${c.id}"><div class="topo">${caixaLote(c)}<div class="c">${corpo}</div></div></div>`;
}
const refHtml = c => `${c.credor === 'Diárias' ? 'Beneficiário: ' : ''}${[c.empenho, c.referente || 'N/D', c.mes].filter(Boolean).map(esc).join(', ')}`;

const fmtCurto = v => v >= 1e6 ? 'R$ ' + (v / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' mi' : 'R$ ' + Math.round(v).toLocaleString('pt-BR');
// Abas do alto: onde o processo está. No quadro, os lugares já são as colunas
function renderOnde() {
  const abas = [['comigo', `Fila do ${SETORES[setorDaTela()]}`], ['todos', 'Todos'], ...(visao === 'quadro' ? [] : [...ONDES.map(o => ['em:' + o.k, o.nome]), ['concluido', 'Concluídos']])];
  $('pOnde').hidden = abas.length < 2 || carga !== 'ok';
  porHtml($('pOnde'), abas.map(([f, t]) => `<button data-onde="${f}" class="${filtros.p.f === f ? 'on' : ''}" aria-pressed="${filtros.p.f === f}">${t} <small>${quantos(f)}</small></button>`).join(''));
}
function renderSituacao() {
  const q = filtros.p.q || '', op = (v, t) => `<option value="${v}"${q === v ? ' selected' : ''}>${t}${v ? ` (${quantos(v)})` : ''}</option>`;
  $('pSit').hidden = carga !== 'ok';
  porHtml($('pSit'), op('', 'Qualquer situação') + op('parados', `Parados há ${diasParado()} dias ou mais`) + op('retencoes', 'ISS ou IRRF a recolher') +
    `<optgroup label="Etapa">${ETAPAS.map(e => op(e.id, `${e.n}. ${esc(e.label)}`) + (e.id === 'pagamento' ? op('foto_enviada', '7.1. Foto enviada') : '')).join('')}</optgroup>`);
}
$('pSit').onchange = e => { filtros.p.q = e.target.value; if (filtros.p.q === 'concluido' && filtros.p.f !== 'todos') filtros.p.f = 'todos'; limites.p = POR_PAGINA; quadroAbrir = true; if (filtros.p.q === 'concluido' && visao === 'quadro') mudarVisao('lista'); else renderProcessos(); }; // no quadro, os concluídos são só um número

/* ===================== Botão do alto: a ação principal da aba ===================== */
const ACOES = {
  processos: { txt: () => pc ? 'Novo processo' : 'Novo', pode: () => lancaAqui(), op: () => [
    ['Fotos das capas', 'Uma ou várias. O app lê os dados', () => { $('chkDiarias').checked = false; $('fotos').click(); }],
    ['Fotos de diárias', 'O credor fica como Diárias', () => { $('chkDiarias').checked = true; $('fotos').click(); }],
    ...(ppTem() ? [['Da pasta do computador', 'Lê os PDFs dos processos montados', () => ppDir || ppPastas.size ? ppAbrir() : ppEscolher()]] : []),
    ['Preencher à mão', 'Sem foto', () => { $('chkDiarias').checked = false; lancarManual(); }]] },
  mensais: { txt: () => pc ? 'Nova mensalidade' : 'Nova', pode: () => podeMensais() && mFormId === undefined, f: () => abrirFormMensal(null) },
  certidoes: { txt: () => pc ? 'Adicionar certidões' : 'Adicionar', pode: () => podeCertidoes(), op: () => [
    ['Enviar PDFs', 'Validade e CNPJ são lidos do arquivo', () => $('cArq').click()],
    ...($('bCertPasta').hidden ? [] : [[$('bCertPastaTxt').textContent, 'Confere uma pasta do computador', () => $('bCertPasta').click()]]),
    ['Cadastrar à mão', 'Sem PDF', () => novaCertidaoManual()]] },
  pareceres: { txt: () => pc ? 'Parecer avulso' : 'Avulso', pode: () => parPode() && !parAb, f: () => parNovo() },
  contabilidade: { txt: () => pc ? 'Inserir contrato' : 'Inserir', pode: () => contPapel('cpl') && !contFalha && !contLendoArq, f: () => $('contArqs').click() },
};
function renderAcao() {
  const a = $('nav').hidden ? null : ACOES[abaAtual]; $('bNovo').hidden = !a || !usuario || carga !== 'ok' || !a.pode();
  if (!$('bNovo').hidden) $('bNovo').textContent = a.txt();
}
let nvOp = [];
$('bNovo').onclick = () => {
  const a = ACOES[abaAtual]; if (!a) return; if (a.f) { a.f(); return; }
  nvOp = a.op(); $('nvTit').textContent = a.txt(); $('nvLista').innerHTML = nvOp.map(([t, d], i) => `<button class="dvop" data-nv="${i}"><span><b>${esc(t)}</b><small>${d}</small></span></button>`).join('');
  $('novoSel').classList.add('on');
};
const fecharNovo = () => $('novoSel').classList.remove('on');
$('nvX').onclick = fecharNovo;
$('novoSel').addEventListener('click', e => { if (e.target === $('novoSel')) { fecharNovo(); return; } const b = e.target.closest('[data-nv]'); if (b) { fecharNovo(); nvOp[b.dataset.nv][2](); } });

/* ===================== Quadro: uma coluna por lugar ===================== */
let visao = ls.get('visao', 'lista') === 'quadro' ? 'quadro' : 'lista';
const POR_COLUNA = 30, maisColuna = {}; let quadroAbrir = true;
const ondeDe = st => ONDES.find(o => o.et.includes(st))?.k || 'arquivo';
const colunaDoPasso = p => ondeDe(p.para);
function cartaoQuadro(c) {
  const passo = podeMexer(c) && c.leitura === 'ok' ? (PASSOS[c.status] || [])[0] : null;
  if (c.leitura !== 'ok') return `<div class="qc" data-id="${c.id}">${lendoDeVerdade(c) ? '<span class="spin"></span> Lendo capa…' : `<button type="button" class="abrir" data-abrir="${c.id}">${travada(c) ? 'A leitura não terminou' : 'Não foi possível ler'}</button><div class="aviso">Abra para ler de novo ou preencher.</div>`}</div>`;
  const falta = faltaPara(c), etapas = ONDES.find(o => o.et.includes(c.status))?.et || [];
  return `<div class="qc${passo ? ' pega' : ''}${lote?.has(c.id) ? ' marcado' : ''}" data-id="${c.id}">
    <button type="button" class="abrir" data-abrir="${c.id}">${esc(c.credor || '(sem credor)')}</button><div class="qv">${fmt(montante(c))}</div>
    <div class="d">${refHtml(c)}</div>${etapas.length > 1 ? `<div class="d">${esc(etInfo(c.status).label)}</div>` : ''}
    ${falta.length ? `<div class="aviso am">Falta ${listaE(falta.map(k => FALTA_CAMPO[k]))}</div>` : ''}${duplicatasDe(c).length ? '<div class="aviso">Possível duplicata</div>' : ''}
    <div class="qpe">${diasHtml(c)}${lote ? caixaLote(c) : passosHtml(c, true)}</div>
  </div>`;
}
function renderQuadro(vis) {
  const q = $('pQuadro'), casca = [...ONDES, { k: 'arquivo', nome: 'Arquivo' }].map(o => o.k).join();
  if (q._casca !== casca || !q.firstElementChild) {
    q._casca = casca;
    q.innerHTML = `<div class="qua" tabindex="-1">${[...ONDES, { k: 'arquivo', nome: 'Arquivo' }].map(o => `<section class="qcol${o.k === 'arquivo' ? ' arq' : ''}" data-col="${o.k}" aria-label="${o.nome}"><div class="qtop"></div><div class="qlis"></div><div class="qsol"><span></span></div></section>`).join('')}</div>`;
  }
  const por = {}; for (const c of vis) (por[c.leitura === 'ok' ? ondeDe(c.status) : 'compras'] ||= []).push(c);
  const itens = ONDES.map(o => ({ ...o, l: (por[o.k] || []).sort((a, b) => falhou(b) - falhou(a) || diasNaEtapa(b) - diasNaEtapa(a)) }));
  for (const o of itens) {
    const s = q.querySelector(`[data-col="${o.k}"]`), lim = maisColuna[o.k] || POR_COLUNA, sobra = o.l.length - lim;
    porHtml(s.firstElementChild, `<b>${o.curto || o.nome}</b><small>${o.l.length}${o.l.length ? ', ' + fmtCurto(o.l.reduce((t, c) => t + montante(c), 0)) : ''}</small>`);
    porItens(s.children[1], o.l.length ? [...o.l.slice(0, lim).map(c => ({ id: c.id, html: cartaoQuadro(c) })), ...(sobra > 0 ? [{ id: '+', html: `<button class="btn sec peq" data-qmais="${o.k}">Mostrar mais (${sobra})</button>` }] : [])] : [{ id: '0', html: '<div class="vazio">Nenhum processo aqui.</div>' }]);
  }
  // no celular aparece uma coluna por vez: abre na primeira em que há algo para a pessoa fazer
  if (quadroAbrir) { quadroAbrir = false; const alvo = itens.find(o => o.l.some(podeMexer)) || itens.find(o => o.l.length); if (!pc && alvo) { const f = q.firstElementChild, s = q.querySelector(`[data-col="${alvo.k}"]`); f.scrollLeft = s.offsetLeft - f.firstElementChild.offsetLeft; } }
  const arq = q.querySelector('.arq'), n = quantos('concluido');
  porHtml(arq.firstElementChild, `<b>Concluídos</b><small>${n}</small>`);
  porHtml(arq.children[1], n ? '<button class="link" data-qarq>Ver na lista</button>' : 'Nenhum ainda.');
}
$('pQuadro').addEventListener('click', e => {
  if (arrastei) return;
  const m = e.target.closest('[data-mv]'); if (m) { abrirMover(m.dataset.mv, m.dataset.para); return; }
  const v = e.target.closest('[data-volta]'); if (v) { abrirVolta(v.dataset.volta); return; }
  const k = e.target.closest('[data-qmais]')?.dataset.qmais; if (k) { maisColuna[k] = (maisColuna[k] || POR_COLUNA) + 60; renderProcessos(); return; }
  if (e.target.closest('[data-qarq]')) { filtros.p.f = 'concluido'; mudarVisao('lista'); return; }
  const it = e.target.closest('.qc'); if (!it) return;
  if (lote) marcarLote(it.dataset.id); else abrirEditor(it.dataset.id);
});
function mudarVisao(v) {
  if (v === 'quadro') { if (filtros.p.f.startsWith('em:') || filtros.p.f === 'concluido') filtros.p.f = 'todos'; if (filtros.p.q === 'concluido') filtros.p.q = ''; } // no quadro, o lugar é a coluna
  ls.set('visao', visao = v); quadroAbrir = true; renderProcessos();
}
$('pVisoes').addEventListener('click', e => { const b = e.target.closest('[data-vis]'); if (b) mudarVisao(b.dataset.vis); });
// Arrastar com o mouse: só acendem as colunas para onde o processo pode ir. No toque, usa-se o botão do cartão.
let arr = null, arrastei = false;
$('pQuadro').addEventListener('pointerdown', e => {
  const it = e.target.closest('.qc.pega'); if (!it || e.pointerType === 'touch' || e.button || lote || e.target.closest('.ps')) return;
  arr = { it, id: it.dataset.id, x: e.clientX, y: e.clientY, r: it.getBoundingClientRect() };
});
addEventListener('pointermove', e => {
  if (!arr) return;
  if (!arr.fant) {
    if (Math.hypot(e.clientX - arr.x, e.clientY - arr.y) < 6) return;
    const c = processos.get(arr.id); if (!c) { arr = null; return; }
    arr.passos = PASSOS[c.status] || []; arr.fant = arr.it.cloneNode(true); arr.fant.removeAttribute('data-id'); arr.fant.className = 'qc qfant'; arr.fant.style.width = arr.r.width + 'px';
    document.body.append(arr.fant); arr.it.classList.add('sai'); document.body.classList.add('arrasta'); getSelection()?.removeAllRanges();
    for (const s of $('pQuadro').querySelectorAll('.qcol')) { const p = arr.passos.find(x => colunaDoPasso(x) === s.dataset.col); s.classList.toggle('vai', !!p); s.classList.toggle('dela', s.contains(arr.it)); if (p) s.querySelector('.qsol span').textContent = p.txt; }
  }
  arr.fant.style.transform = `translate(${arr.r.left + e.clientX - arr.x}px,${arr.r.top + e.clientY - arr.y}px) rotate(1.5deg)`;
  const col = document.elementFromPoint(e.clientX, e.clientY)?.closest('.qcol.vai') || null;
  if (col !== arr.col) { arr.col?.classList.remove('sobre'); col?.classList.add('sobre'); arr.col = col; }
});
function largar(soltou) {
  if (!arr) return; const a = arr; arr = null; if (!a.fant) return;
  arrastei = true; setTimeout(() => arrastei = false, 0); // o clique que vem junto não abre o processo
  a.fant.remove(); a.it.classList.remove('sai'); document.body.classList.remove('arrasta');
  $('pQuadro').querySelectorAll('.vai,.dela,.sobre').forEach(s => s.classList.remove('vai', 'dela', 'sobre'));
  const p = soltou && a.col && a.passos.find(x => colunaDoPasso(x) === a.col.dataset.col); if (!p) return;
  const c = processos.get(a.id); if (!c) return;
  if (p.motivo || p.data || p.forma || faltaPara(c).length) abrirMover(a.id, p.para); else moverDireto(a.id, p); // o que precisa de motivo, data ou forma pergunta antes
}
addEventListener('pointerup', () => largar(true)); addEventListener('pointercancel', () => largar(false));
addEventListener('keydown', e => { if (e.key === 'Escape' && arr?.fant) { e.stopImmediatePropagation(); largar(false); } }, true);
// Move na hora na tela e confirma no banco; se o banco recusar, volta para onde estava e diz por quê
async function moverDireto(id, passo) {
  const antes = processos.get(id), de = antes.status;
  const novo = { ...antes, status: passo.para, status_em: new Date().toISOString() };
  processos.set(id, novo); comMovimento(render);
  try { await moverNoBanco({ p_id: id, p_para: passo.para, p_obs: '', p_pago_em: null }); avisarMovido(id, passo.para); }
  catch (e) { if (processos.get(id) === novo) processos.set(id, antes); comMovimento(render); toast(`Não foi movido: ${msgErro(e)}`, 5000); }
}
const avisarMovido = (id, para) => toast(`Movido para: ${etInfo(para).n}. ${etInfo(para).label}`, 6000, { txt: 'Desfazer', f: () => desfazerJa(id, para) });
async function desfazerJa(id, para) {
  if (processos.get(id)?.status !== para) { toast('Este processo já foi movido de novo.', 4000); return; }
  try { await desfazerNoBanco(id); toast('Voltou para: ' + etInfo(processos.get(id).status).n + '. ' + etInfo(processos.get(id).status).label); if (editId === id) { editEtapa = processos.get(id).status; aplicarEstadoEditor(processos.get(id)); } }
  catch (e) { toast(msgErro(e), 4000); }
}

/* ===================== Mover vários de uma vez ===================== */
// Só processos da mesma etapa, que a pessoa pode mover e sem nada faltando. Cada um passa pela mesma função do banco
// (mover_processo): as regras são as mesmas, cada um ganha a sua linha no histórico e pode ser desfeito sozinho.
let lote = null, loteEt = null; // null = desligado; Set com os ids marcados, etapa do primeiro marcado
const passosLote = st => (PASSOS[st] || []).filter(s => !s.motivo); // devolver exige um motivo para cada processo
const podeLote = c => c.leitura === 'ok' && podeMexer(c) && passosLote(c.status).length > 0 && !faltaPara(c).length && !parFalta(c);
const etapaLote = () => lote?.size ? loteEt : null;
function podarLote() { // alguém moveu, mudou ou excluiu um dos marcados
  if (!lote) return;
  const st = loteEt; for (const id of lote) { const c = processos.get(id); if (!c || c.status !== st || !podeLote(c)) lote.delete(id); }
}
const caixaLote = c => { if (!lote) return ''; const st = etapaLote(), ok = podeLote(c) && (!st || st === c.status);
  return `<input type="checkbox" class="cxlote" data-lote="${c.id}" ${lote.has(c.id) ? 'checked' : ''} ${ok ? '' : 'disabled'} aria-label="Marcar ${esc(c.credor || 'processo')}, ${fmt(montante(c))}">`; };
function renderLote(vis) {
  podarLote();
  const pode = vis.some(podeLote); if (lote && !usuario) lote = null;
  $('pLoteBar').hidden = !lote && !pode; $('pLoteBar').classList.toggle('on', !!lote);
  const st = etapaLote(), da = st ? vis.filter(c => c.status === st && podeLote(c)) : [];
  porHtml($('pLoteBar'), !lote ? `<button class="btn sec peq" data-lon>Mover vários</button>`
    : `<span class="muted">${st ? `Etapa ${etInfo(st).n}. ${esc(etInfo(st).label)}` : 'Marque os processos. O primeiro define a etapa.'}</span><span class="racoes">${st && da.some(c => !lote.has(c.id)) ? `<button class="btn sec peq" data-ltodos>Marcar os ${da.length} desta etapa</button>` : ''}<button class="btn sec peq" data-loff>Cancelar</button></span>`);
  const L = [...lote || []].map(id => processos.get(id)).filter(Boolean);
  $('barraLote').hidden = !L.length || abaAtual !== 'processos';
  document.body.classList.toggle('combarra', (!$('barraLote').hidden) || (abaAtual === 'lista' && !$('barra').hidden));
  porHtml($('barraLote'), L.length ? `<div class="info"><b>${L.length}</b> marcado${L.length > 1 ? 's' : ''}, <span class="nw">${fmt(r2(L.reduce((s, c) => s + montante(c), 0)))}</span></div>${passosLote(st).map(s => `<button class="btn" data-lmover="${s.para}">${esc(s.txt)}</button>`).join('')}` : '');
}
function marcarLote(id) {
  const c = processos.get(id), st = etapaLote(); if (!lote || !c) return;
  if (lote.has(id)) lote.delete(id);
  else if (!podeLote(c)) { const f = faltaPara(c); toast(!podeMexer(c) ? 'Este processo não está com o seu setor.' : f.length ? `Falta ${listaE(f.map(k => FALTA_CAMPO[k]))} neste processo.` : parFalta(c) ? 'Falta emitir o parecer deste processo.' : 'Este processo não pode ser movido em lote.', 3500); return; }
  else if (st && st !== c.status) { toast('Só dá para mover juntos processos da mesma etapa.', 3500); return; }
  else { if (!lote.size) loteEt = c.status; lote.add(id); }
  renderProcessos();
}
function abrirMoverLote(para) {
  const st = etapaLote(), passo = passosLote(st).find(s => s.para === para), L = [...lote].map(id => processos.get(id)).filter(Boolean); if (!passo || !L.length) return;
  if (L.length === 1) { abrirMover(L[0].id, para); return; }
  mv = { ids: L.map(c => c.id), passo, de: st };
  $('mvTit').textContent = passo.txt;
  $('mvDesc').innerHTML = `<b>${L.length} processos</b>, ${fmt(r2(L.reduce((s, c) => s + montante(c), 0)))}${trilhaAnda(st, para)}
    <ul class="lolista">${L.map(c => `<li><span>${esc(c.credor || '(sem credor)')}</span><span>${fmt(montante(c))}</span></li>`).join('')}</ul>`;
  camposMover(passo); andarTrilha(para); $('mvLblObs').textContent = 'Observação para todos (opcional)';
}
async function confirmarLote(obs) {
  const { ids, passo, de } = mv, pago = passo.data ? $('mvData').value : null, erros = []; let ok = 0;
  $('mvOk').disabled = $('mvX').disabled = true;
  try {
    for (const [i, id] of ids.entries()) {
      $('mvErro').textContent = `Movendo ${i + 1} de ${ids.length}…`;
      const c = processos.get(id);
      try {
        if (!c || c.status !== de) throw new Error('outra pessoa já moveu ou excluiu.');
        const { data, error } = await sb.rpc('mover_processo', { p_id: id, p_para: passo.para, p_obs: obs, p_pago_em: pago });
        if (error && !(semRede(error) && (await relerProcesso(id).catch(() => null))?.status === passo.para)) throw error;
        if (data?.id) processos.set(data.id, normalizar(data)); ok++; lote?.delete(id);
      } catch (e) { erros.push(`${c?.credor || 'Processo'}: ${msgErro(e)}`); }
    }
  } finally { $('mvOk').disabled = $('mvX').disabled = false; }
  if (erros.length) { // os que falharam continuam marcados, com o motivo
    render(); $('mvErro').textContent = `${plu(ok, 'movido', 'movidos')}. ${plu(erros.length, 'ficou', 'ficaram')} como ${erros.length === 1 ? 'estava' : 'estavam'}:\n${erros.slice(0, 8).join('\n')}${erros.length > 8 ? `\n… e mais ${erros.length - 8}.` : ''}`;
    mv.ids = mv.ids.filter(id => processos.get(id)?.status === de); $('mvOk').hidden = !mv.ids.length; $('mvOk').textContent = 'Tentar de novo'; return;
  }
  fecharMover(); lote = null; render(); toast(`${ok} processos movidos para: ${etInfo(passo.para).n}. ${etInfo(passo.para).label}`, 4000);
}

/* ===================== Computador: tabela de processos ===================== */
const mqPC = matchMedia('(min-width: 1000px)');
let pc = mqPC.matches;
let ordem = ls.get('ordemPC', { col: 'lancado', asc: false });
const CHAVES = {
  credor: porLinha(c => norm(c.credor) || '~'),
  valor: c => montante(c),
  etapa: c => etInfo(c.status).n * 1e5 - diasNaEtapa(c), // por etapa; na mesma etapa, o mais parado primeiro
  recebido: c => c.data_recebimento || '',
  lancado: c => c.criado_em,
};
function ordenar(lista) {
  const k = CHAVES[ordem.col] || CHAVES.lancado, sinal = ordem.asc ? 1 : -1;
  return [...lista].sort((a, b) => { const x = k(a), y = k(b); return falhou(b) - falhou(a) || (x > y ? 1 : x < y ? -1 : 0) * sinal || b.criado_em.localeCompare(a.criado_em); });
}
const COLUNAS = [['credor', 'Credor'], ['valor', 'Valor'], ['etapa', 'Etapa'], ['recebido', 'Recebido em'], ['lancado', 'Lançado'], [null, 'Ações']];
function tabelaHtml() {
  const cab = COLUNAS.map(([k, t]) => !k ? `<th><span class="sr">${t}</span></th>`
    : `<th${k === 'valor' ? ' class="num"' : ''} aria-sort="${ordem.col === k ? (ordem.asc ? 'ascending' : 'descending') : 'none'}"><button data-ord="${k}">${t}${ordem.col === k ? (ordem.asc ? ' ▲' : ' ▼') : ''}</button></th>`).join('');
  return `<table class="tproc"><thead><tr>${cab}</tr></thead><tbody></tbody></table>`;
}
function linhaHtml(c) {
  let cred, valor = '';
  if (lendoDeVerdade(c)) cred = `<span class="spin"></span> Lendo capa…<div class="sub">Enviada por ${esc(c.criado_por_nome || '')}</div>`;
  else if (travada(c)) cred = `<button type="button" class="abrir t1" data-abrir="${c.id}">A leitura não terminou</button><div class="aviso">A foto não chegou a ser lida. ${podeMexer(c) ? 'Clique para ler de novo ou preencher.' : ''}</div>`;
  else if (c.leitura === 'erro') cred = `<button type="button" class="abrir t1" data-abrir="${c.id}">Não foi possível ler</button><div class="aviso">${esc(c.leitura_erro)} ${podeMexer(c) ? 'Clique para tentar de novo ou preencher.' : ''}</div>`;
  else {
    cred = `<button type="button" class="abrir t1" data-abrir="${c.id}">${esc(c.credor || '(sem credor)')}</button>
      <div class="sub">${refHtml(c)}</div>${c.nota ? `<div class="sub">${esc(c.nota)}</div>` : ''}${avisosHtml(c, false)}`;
    valor = `<div class="t1">${fmt(montante(c))}</div>` + (c.iss_valor != null ? `<div class="sub">ISS ${fmt(c.iss_valor)}</div>` : '') + (c.irrf_valor != null ? `<div class="sub">IRRF ${fmt(c.irrf_valor)}</div>` : '');
  }
  const receb = c.data_recebimento ? dataDia(c.data_recebimento) : (exigeReceb(c) && c.leitura === 'ok' ? '<span class="aviso am">falta</span>' : '');
  return `<tr class="${lote?.has(c.id) ? 'marcado' : ''}" data-id="${c.id}">
    <td class="cred">${lote ? `<div class="comcx">${caixaLote(c)}<div>${cred}</div></div>` : cred}</td>
    <td class="num">${valor}</td>
    <td>${etapaPill(c)}<div class="sub etd">${diasHtml(c)}</div></td>
    <td class="nw">${receb}</td>
    <td class="nw" title="${esc(c.criado_por_nome || '')}">${dataCurta(c.criado_em)}</td>
    <td class="acts">${lote ? '' : passosHtml(c)}</td>
  </tr>`;
}
// Foto da capa: no computador, ao lado dos campos; no celular, acima deles
function posicionarFoto() {
  const lado = $('edLado'), foto = $('edFoto'), dica = $('edDica');
  if (pc) lado.append(foto, dica); else $('edErro').after(foto, dica);
  dica.textContent = pc ? 'Clique na foto para ampliar.' : 'Toque na foto para ampliar.';
  lado.hidden = !pc || foto.hidden;
}
// Desenha 100 por vez (desenhar milhares de cartões deixava o celular lento)
const POR_PAGINA = 100;
const limites = { p: POR_PAGINA, l: POR_PAGINA };
const botaoMais = (k, total) => total > limites[k]
  ? `<div class="row" style="margin:10px 0"><button class="btn sec" data-mais="${k}">Mostrar mais (${total - limites[k]} restantes)</button></div>` : '';
let renderPendente = false;
function agendarRender() { // junta várias mudanças seguidas (tempo real) num só desenho
  if (renderPendente) return;
  renderPendente = true;
  requestAnimationFrame(() => { renderPendente = false; comMovimento(render); });
}

/* ===================== Renderização: Lista (seleção → PDF) ===================== */
let selecao = new Set(ls.get('selecao', []));
function salvarSelecao() { ls.set('selecao', [...selecao]); }
function podarSelecao() {
  let mudou = false;
  for (const id of selecao) if (!processos.has(id) || processos.get(id).leitura !== 'ok') { selecao.delete(id); mudou = true; }
  if (mudou) salvarSelecao();
}
// Relatório: período (pela data de lançamento) e ordem, guardados no aparelho
let relPer = ls.get('relPer', 'todos'), relOrd = ls.get('relOrd', 'recente');
const PERIODOS = [['todos', 'Qualquer data'], ['7d', 'Últimos 7 dias'], ['30d', 'Últimos 30 dias'], ['mes', 'Este mês'], ['mesant', 'Mês passado'], ['ano', 'Este ano']];
const ORDENS = [['recente', 'Mais recentes'], ['antigo', 'Mais antigos'], ['credor', 'Credor (A a Z)'], ['maior', 'Maior valor'], ['menor', 'Menor valor']];
function noPeriodo(c, per) {
  if (per === 'todos') return true;
  const d = dataLocal(c.criado_em), hj = hojeISO();
  if (per === '7d' || per === '30d') { const x = new Date(hj + 'T12:00'); x.setDate(x.getDate() - (per === '7d' ? 6 : 29)); return d >= x.toISOString().slice(0, 10); }
  if (per === 'mes') return d.slice(0, 7) === hj.slice(0, 7);
  if (per === 'ano') return d.slice(0, 4) === hj.slice(0, 4);
  const x = new Date(hj.slice(0, 7) + '-15T12:00'); x.setMonth(x.getMonth() - 1);
  return d.slice(0, 7) === x.toISOString().slice(0, 7); // mês passado
}
const dataLocal = iso => { const d = new Date(iso); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
function visLista() {
  const vis = filtrar(filtros.l).filter(c => c.leitura === 'ok' && noPeriodo(c, relPer));
  const cmp = {
    recente: (a, b) => b.criado_em.localeCompare(a.criado_em),
    antigo: (a, b) => a.criado_em.localeCompare(b.criado_em),
    credor: (a, b) => (a.credor || '~').localeCompare(b.credor || '~', 'pt-BR') || b.criado_em.localeCompare(a.criado_em),
    maior: (a, b) => montante(b) - montante(a) || b.criado_em.localeCompare(a.criado_em),
    menor: (a, b) => montante(a) - montante(b) || b.criado_em.localeCompare(a.criado_em),
  }[relOrd] || ((a, b) => b.criado_em.localeCompare(a.criado_em));
  return vis.sort(cmp);
}
const selHtml = (attr, id, rot, val, opcoes, ativo) => `<div class="rcampo"><label for="${id}">${rot}</label><select id="${id}" class="${ativo ? 'on' : ''}" ${attr}>${opcoes.map(([v, t]) => `<option value="${v}"${val === v ? ' selected' : ''}>${t}</option>`).join('')}</select></div>`;
function renderLista() {
  porHtml($('lChips'), chipsHtml(filtros.l, [['abertos', 'Em andamento']]));
  const mexido = relPer !== 'todos' || relOrd !== 'recente' || filtros.l.f !== 'todos';
  porHtml($('lOrdem'), selHtml('data-lper', 'lPer', 'Lançados em', relPer, PERIODOS, relPer !== 'todos') +
    selHtml('data-lord', 'lOrd', 'Ordenar por', relOrd, ORDENS, relOrd !== 'recente') +
    (mexido ? '<button class="rlimpar" data-lpad>Limpar filtros</button>' : ''));
  const vis = visLista();
  const nMarc = vis.filter(c => selecao.has(c.id)).length;
  $('lConta').textContent = vis.length ? `${vis.length} processo${vis.length > 1 ? 's' : ''}` : ''; // os marcados aparecem na barra de baixo
  $('bSelVis').disabled = !vis.length || nMarc === vis.length;
  $('bLimpar').disabled = !selecao.size;
  // agrupado por credor, como sai no PDF, com quantos estão marcados e o subtotal marcado;
  // os grupos seguem a ordem escolhida (pelo primeiro processo de cada credor nessa ordem)
  const grupos = new Map();
  for (const c of vis.slice(0, limites.l)) {
    const k = nomeGrupo(c);
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(c);
  }
  porHtml($('lLista'), vis.length ? [...grupos].map(([credor, itens]) => {
    const marc = itens.filter(c => selecao.has(c.id));
    const sub = r2(marc.reduce((s, c) => s + montante(c), 0));
    return `<section class="grupo" aria-label="${esc(credor)}">
      <div class="gtopo"><span>${esc(credor)}</span><span>${marc.length} de ${itens.length}${marc.length ? `, <b>${fmt(sub)}</b>` : ''}</span></div>
      ${itens.map(c => {
        const m = selecao.has(c.id);
        return `<label class="sel ${m ? 'marcado' : ''}" data-lid="${c.id}">
        <input type="checkbox" ${m ? 'checked' : ''} data-chk="${c.id}">
        <div class="c" style="flex:1;min-width:0">
          <div class="t"><span>${refHtml(c)}</span><span>${fmt(montante(c))}</span></div>
          <div class="d linha">${etapaPill(c)}<span>lançado em ${dataCurta(c.criado_em)}</span></div>
        </div></label>`;
      }).join('')}
    </section>`;
  }).join('') + botaoMais('l', vis.length) : semCarga() || `<div class="vazio">Nenhum processo lido neste filtro${relPer !== 'todos' ? ' e período' : ''}.</div>`);
  const sel = [...selecao].map(id => processos.get(id)).filter(Boolean);
  $('barra').hidden = !sel.length;
  document.body.classList.toggle('combarra', (!!sel.length && abaAtual === 'lista') || !$('barraLote').hidden); // o aviso sobe para não cobrir a barra
  $('barraInfo').innerHTML = `<b>${sel.length}</b> selecionado${sel.length > 1 ? 's' : ''}, ${fmt(r2(sel.reduce((s, c) => s + montante(c), 0)))}`;
}
// Desenha só a aba aberta; as outras são desenhadas ao abrir (irPara). Os números do menu valem sempre.
const DESENHAR = { processos: () => renderProcessos(), lista: () => renderLista(), mensais: () => renderMensais(), certidoes: () => renderCertidoes(), pareceres: () => renderPareceres(), contabilidade: () => contRender(), ajustes: () => renderCredores() };
function render() { if (!usuario) return; idxDup = null; idxCert = null; selosMenu(); parSelo(); contSelo(); podarLote(); DESENHAR[secaoDe(abaAtual)]?.(); renderAcao(); }
function selosMenu() {
  const m = atrasadasAgora(), c = umaVez('selo', () => vigentes().filter(c => stCert(c) !== 'ok').length);
  $('navMensais').textContent = m || ''; $('navMensais').hidden = !m; $('navCert').textContent = c || ''; $('navCert').hidden = !c;
}

/* ===================== Leitura do texto das certidões ===================== */
// Os PDFs oficiais (Receita/PGFN, Caixa, TST, SEFAZ, Prefeituras) trazem texto: o app tira dali o tipo,
// a validade, a emissão, o CNPJ e o nome. Tudo no aparelho, sem enviar a nenhum serviço.
const TIPOS_CERT = {
  federal: 'Federal (Receita/PGFN)',
  fgts: 'FGTS (CRF)',
  trabalhista: 'Trabalhista (CNDT)',
  estadual: 'Estadual (débitos)',
  estadual_da: 'Estadual (dívida ativa)',
  municipal: 'Municipal (débitos)',
  municipal_da: 'Municipal (dívida ativa)',
  outra: 'Outra',
};
const RX_DATA = '(\\d{2})\\/(\\d{2})\\/(\\d{4})';
const RX_CNPJ = '(\\d{2}\\.?\\d{3}\\.?\\d{3}\\/?\\d{4}-?\\d{2})(?!\\d)';
const isoDe = (d, m, a) => {
  const dt = new Date(Date.UTC(+a, +m - 1, +d));
  return dt.getUTCDate() === +d && dt.getUTCMonth() === +m - 1 && +a > 1990 && +a < 2100 ? `${a}-${m}-${d}` : null;
};
// primeira data válida que casa com um dos padrões (o grupo da data é o último do padrão)
function dataPor(texto, padroes) {
  for (const p of padroes) {
    const m = new RegExp(p, 'i').exec(texto);
    if (m) { const g = m.slice(-3); const iso = isoDe(...g); if (iso) return iso; }
  }
  return null;
}
const textoCert = t => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ');
// Quem emite aparece no alto; mais abaixo o texto pode citar a Receita, o Estado ou a dívida ativa sem ser deles
function tipoCertidao(t) {
  const u = textoCert(t), onde = rx => { const i = u.search(rx); return i < 0 ? Infinity : i; };
  const da = /CERTIDAO (?:CONJUNTA )?(?:(?:NEGATIVA|POSITIVA)(?: COM EFEITOS? (?:DE )?(?:CERTIDAO )?NEGATIVA)? )?(?:(?:E|DE|DA|DO|DOS|QUANTO|RELATIV[AO]S?|A|AOS?|DEBITOS?|INSCRITOS?|INSCRICAO|EM|NA|TRIBUTOS?|ESTADUAL|MUNICIPAL|ESTADUAIS|MUNICIPAIS) )*DIVIDA ATIVA(?! DA UNIAO)/.test(u);
  if (/DEBITOS TRABALHISTAS|CNDT|ACOES TRABALHISTAS/.test(u)) return 'trabalhista';
  if (/FGTS|REGULARIDADE DO EMPREGADOR/.test(u)) return 'fgts';
  if (/TRIBUTOS FEDERAIS E A DIVIDA ATIVA DA UNIAO/.test(u)) return 'federal';
  const mun = onde(/PREFEITURA|SECRETARIA MUNICIPAL|FAZENDA MUNICIPAL|TRIBUTOS MUNICIPAIS|DEBITOS MUNICIPAIS/);
  const est = Math.min(onde(/SECRETARIA DE ESTADO|GOVERNO DO ESTADO|SEFAZ|TRIBUTOS ESTADUAIS/), mun < Infinity ? Infinity : onde(/SECRETARIA DA FAZENDA/));
  const fed = onde(/RECEITA FEDERAL|TRIBUTOS FEDERAIS|DIVIDA ATIVA DA UNIAO|PGFN/), menor = Math.min(mun, est, fed);
  if (menor === Infinity) return /MUNICIPA/.test(u) ? (da ? 'municipal_da' : 'municipal') : 'outra';
  return menor === fed ? 'federal' : menor === est ? (da ? 'estadual_da' : 'estadual') : da ? 'municipal_da' : 'municipal';
}
// Positiva (com débito): não vale como regularidade. "Positiva com efeito de negativa" vale.
function certidaoPositiva(t) {
  const u = textoCert(t), pos = u.replace(/POSITIVA\b[^.;:]{0,120}?\bCOM EFEITOS? (?:DE )?(?:CERTIDAO )?NEGATIVA/g, m => 'NEGATIVA'.padEnd(m.length)).search(/\bPOSITIVA\b/);
  if (pos < 0) return false;
  const neg = u.search(/\bNEGATIVA\b|POSITIVA\b[^.;:]{0,120}?\bCOM EFEITOS? (?:DE|NEGATIVA)/); return neg < 0 || pos < neg; // só o título conta: a negativa pode citar a positiva nas observações
}
const soDigitos = s => String(s || '').replace(/\D/g, '');
const CNPJ_PREFEITURA = '01612336000178'; // quem emite, nunca o fornecedor
function cnpjCertidao(t) {
  for (const p of [`CPF\\/CNPJ\\s+${RX_CNPJ}`, `CPF\\/CNPJ:[\\s\\S]{0,80}?\\b${RX_CNPJ}`, `sob o\\s+(?:CNPJ|n[ºo°.]+)\\W*${RX_CNPJ}`, `Inscri[çc][ãa]o:\\s*${RX_CNPJ}`,
    `Nome:[^\\n]*\\n?\\s*CNPJ:\\s*${RX_CNPJ}`,
    `CNPJ:\\s*${RX_CNPJ}\\s+Inscri[çc][ãa]o Municipal`, // São Luís: o nº da certidão (14 dígitos) vem antes do CNPJ
    `\\b${RX_CNPJ}`]) {
    const solto = p === `\\b${RX_CNPJ}`; // sem rótulo: pode ser o do órgão, no cabeçalho
    for (const m of t.matchAll(new RegExp(p, 'gi'))) {
      const c = soDigitos(m[1]); if (c.length !== 14 || c === CNPJ_PREFEITURA) continue;
      const linha = solto && t.slice(t.lastIndexOf('\n', m.index) + 1, m.index + m[0].length + 1).trim() === c && !DOC_RUIM(c); // número sozinho na linha: SEFAZ-MA, dívida ativa
      if (solto && !linha && /PREFEITURA|MUNICIPIO|SECRETARIA|GOVERNO/.test(textoCert(t.slice(Math.max(0, m.index - 90), m.index)).split(/CONTRIBUINTE|EMPRESA|RAZAO|NOME/).pop())) continue;
      return c;
    }
  }
  return '';
}
function nomeCertidao(t) {
  for (const p of [/Nome:\s*([^\n]+)/, /Raz[ãa]o\s*Social:\s*([^\n]+)/i, /^Raz[ãa]o (?!Social)([A-ZÀ-Ú0-9][^\n]+)/m, /CPF\/CNPJ \d{14}\s*\n([A-ZÀ-Ú0-9][^\n]+)/, /Contribuinte:\s*CPF\/CNPJ:\s*([A-ZÀ-Ú][^\n\d]+?)\s+\d{11,14}/,
    /interessad[ao]\s+([A-ZÀ-Ú0-9][^,]{2,120}?)\s*,/, /empresa\s+([A-ZÀ-Ú0-9][^,]{2,120}?)\s*,/]) {
    const m = p.exec(t);
    if (m) {
      const n = m[1].replace(/\((MATRIZ|FILIAL)[^)]*\)/gi, '').replace(/\s+/g, ' ').trim();
      if (n.length >= 3 && !/^(CPF|CNPJ)/i.test(n)) return n;
    }
  }
  return '';
}
function lerCertidao(texto) {
  const t = String(texto || '').replace(/[ \t\u00a0]+/g, ' ');
  const validade = dataPor(t, [
    `Validade:\\s*${RX_DATA}\\s*a\\s*${RX_DATA}`,                // FGTS: "Validade: 21/04/2026 a 20/05/2026"
    `V[áa]lida at[ée]\\s*(?:o dia\\s*)?${RX_DATA}`,               // Receita/PGFN
    `validade at[ée]\\s*(?:o dia\\s*)?${RX_DATA}`,                // Prefeituras
    `Validade da Certid[ãa]o:[^\\n]{0,40}?${RX_DATA}`,            // SEFAZ: "90 (noventa) dias: 26/05/2026"
    `Validade:\\s*${RX_DATA}`,                                    // TST
    `v[áa]lida por \\d+ dias[^\\n]*\\n\\s*${RX_DATA}`,               // "válida por 090 dias…" com a data embaixo
    `${RX_DATA}\\s+\\d{2}:\\d{2}(?::\\d{2})?\\s+${RX_DATA}`,      // tabela "emissão hora validade"
  ]);
  const emissao = dataPor(t, [
    `Emitida [àa]s [\\d:]+ do dia\\s*${RX_DATA}`, `Expedi[çc][ãa]o:\\s*${RX_DATA}`, `Validade:\\s*${RX_DATA}\\s*a\\s`,
    `Data da\\s+\\S+\\s+${RX_DATA}`, `${RX_DATA}\\s+\\d{2}:\\d{2}:\\d{2}`,
    `Emitid[ao]\\s*(?:em|no dia)?\\s*:?\\s*${RX_DATA}`, `Data d[ae] (?:emiss[ãa]o|expedi[çc][ãa]o)[^\\d\\n]{0,20}${RX_DATA}`, `Emiss[ãa]o\\s*:\\s*${RX_DATA}`,
  ]);
  return { tipo: tipoCertidao(t), validade, emissao: emissao && validade && emissao > validade ? null : emissao, cnpj: cnpjCertidao(t), nome: nomeCertidao(t), positiva: certidaoPositiva(t), comTexto: t.replace(/\s/g, '').length > 40 };
}

/* ===================== Calendário de certidões ===================== */
// Validade das certidões de cada credor. A vigente de credor + tipo é a de validade mais longe; as outras
// ficam como renovadas. Compras, Controle Interno e administrador cadastram (mesma regra do banco).
const podeCertidoes = () => souAdmin() || !!meuSetor();
const TIPOS_PRINC = ['federal', 'fgts', 'trabalhista', 'estadual', 'estadual_da', 'municipal', 'municipal_da'];
const PDF_JS = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
let certidoes = new Dados();
let idxCert = null;      // credor (norm) → certidões vigentes
// (estado da tela de certidões: veja cVisao, cFiltro e cAberta mais abaixo)
let cFila = [], cSeq = 0; // certidões esperando revisão (lidas dos PDFs ou em edição)

const diasAte = d => Math.round((Date.parse(d) - Date.parse(hojeISO())) / 864e5);
const AVISO_DIAS = 7; // "vence em breve": faltam até 7 dias
const stCert = c => { const d = diasAte(c.validade); return d < 0 ? 'vencida' : d <= AVISO_DIAS ? 'vence' : 'ok'; };
const nomeTipo = c => c.tipo === 'outra' ? (c.descricao || 'Outra certidão') : TIPOS_CERT[c.tipo].replace(/ \(.*\)$/, '') + (/_da$/.test(c.tipo) ? ' (dívida ativa)' : '');
const chaveVig = c => norm(c.credor) + '|' + c.tipo + (c.tipo === 'outra' ? '|' + norm(c.descricao) : '');
function vigentes() {
  const m = new Map();
  for (const c of certidoes.values()) {
    const k = chaveVig(c), a = m.get(k);
    if (!a || c.validade > a.validade || (c.validade === a.validade && c.id > a.id)) m.set(k, c);
  }
  return [...m.values()];
}
// As outras da mesma empresa e tipo, já substituídas: o histórico, da mais nova para a mais antiga
const anteriores = c => [...certidoes.values()].filter(x => x.id !== c.id && chaveVig(x) === chaveVig(c)).sort((p, q) => q.validade.localeCompare(p.validade) || q.id - p.id);
function indiceCert() {
  if (idxCert) return idxCert;
  idxCert = new Map();
  for (const c of vigentes()) { const k = norm(c.credor); if (!idxCert.has(k)) idxCert.set(k, []); idxCert.get(k).push(c); }
  return idxCert;
}
const ehVigente = c => (indiceCert().get(norm(c.credor)) || []).some(x => x.id === c.id);
// Aviso no processo: certidão do credor vencida ou vencendo (até o pagamento)
function avisosCert(p) {
  if (p.diarias || p.credor === 'Diárias' || ['pos_pagamento', 'concluido'].includes(p.status) || !certidoes.size) return '';
  const lst = indiceCert().get(norm(p.credor)) || [];
  const venc = lst.filter(c => stCert(c) === 'vencida'), vence = lst.filter(c => stCert(c) === 'vence');
  return (venc.length ? `<div class="aviso">Certidão vencida: ${venc.map(c => `${esc(nomeTipo(c))} (${dataDia(c.validade)})`).join(', ')}</div>` : '') +
    (vence.length ? `<div class="aviso am">Certidão vence em breve: ${vence.map(c => `${esc(nomeTipo(c))} (${quandoVence(c)})`).join(', ')}</div>` : '');
}
function quandoVence(c) {
  const d = diasAte(c.validade);
  return d < -1 ? `venceu há ${-d} dias` : d === -1 ? 'venceu ontem' : d === 0 ? 'vence hoje' : d === 1 ? 'vence amanhã' : `vence em ${d} dias`;
}

/* ---- Leitura dos PDFs (pdf.js carregado só quando precisa; roda nesta página, sem enviar o arquivo) ---- */
let pdfJsCarregando = null, jsPdfCarregando = null;
const js = (src, sri, oque = 'o leitor de PDF') => new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src; s.integrity = sri; s.crossOrigin = 'anonymous'; s.onload = ok;
    s.onerror = () => { s.remove(); no(new Error(`Não foi possível carregar ${oque}. Verifique a internet.`)); };
    document.head.appendChild(s);
  });
// Gerador do PDF do relatório: 400 KB que só são baixados quando a aba Relatório é aberta (ficam guardados para uso sem internet)
function carregarJsPdf() {
  if (window.jspdf?.jsPDF?.API?.autoTable) return Promise.resolve();
  return jsPdfCarregando ||= js('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js', 'sha384-JcnsjUPPylna1s1fvi1u12X5qjY5OL56iySh75FdtrwhO/SWXgMjoVqcKyIIWOLk', 'o gerador de PDF')
    .then(() => js('https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js', 'sha384-fCAW/rDWORTbQXSiB7mOg0QtQ5c+r0f544y6XoKjuVva0nMBlCpNUjiFeG5iMdS3', 'o gerador de PDF'))
    .then(() => window.jspdf.jsPDF.API.events.push(['initialized', function () { pdfSeguro(this); }]))
    .catch(e => { jsPdfCarregando = null; throw e; });
}
// As letras do PDF são as do Windows ocidental: o que está fora delas (≥, ş, emoji) estragava a linha inteira. Aqui vira o equivalente ou sai.
const PDF_TROCA = { '≥': '>=', '≤': '<=', '≠': '<>', '≈': '~', '−': '-', '‐': '-', '‑': '-', '‒': '-', '―': '-', '→': '->', '←': '<-', '✓': 'x', '✔': 'x', '☑': '[x]', '☐': '[ ]', '′': "'", '″': '"', '⁄': '/', '₂': '2', '₃': '3', '\u2028': '\n', '\u2029': '\n', 'ı': 'i', 'ł': 'l', 'Ł': 'L', 'đ': 'd', 'Đ': 'D', '●': '•', '▪': '•', '■': '•' };
const RX_PDF_FORA = /[^\t\n\r\x20-\x7e\xa0-\xff€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/gu;
const pdfTexto = s => Array.isArray(s) ? s.map(pdfTexto) : typeof s !== 'string' ? s : s.normalize('NFC').replace(RX_PDF_FORA, c => PDF_TROCA[c] ?? (/\s/.test(c) ? ' ' : c.normalize('NFKD').replace(/[^\x20-\x7e]/g, '')));
function pdfSeguro(doc) { for (const f of ['text', 'splitTextToSize', 'getTextWidth', 'getStringUnitWidth']) { const o = doc[f]; if (o) doc[f] = function (s, ...r) { return o.call(this, pdfTexto(s), ...r); }; } }
function carregarPdfJs() {
  if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
  // o "worker" carregado como script roda na própria página (a CSP só permite workers do próprio site)
  return pdfJsCarregando ||= js(PDF_JS + 'pdf.worker.min.js', 'sha384-SnzOobpRMLXZ52iJvZm/C0fYw0OQemTXzTjIsdsfMcrCtCEe9qgzxTd3RSklO5x2')
    .then(() => js(PDF_JS + 'pdf.min.js', 'sha384-/1qUCSGwTur9vjf/z9lmu/eCUYbpOTgSjmpbMQZ1/CtX2v/WcAIKqRv+U1DUCG6e'))
    .then(() => window.pdfjsLib)
    .catch(e => { pdfJsCarregando = null; throw e; });
}
async function textosDoPdf(arquivo) {
  const lib = await carregarPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(await arquivo.arrayBuffer()), isEvalSupported: false, disableFontFace: true, verbosity: 0 }).promise;
  const paginas = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, 40); i++) {
      const c = await (await doc.getPage(i)).getTextContent();
      let t = ''; for (const it of c.items) t += it.str + (it.hasEOL ? '\n' : ' ');
      paginas.push(t);
    }
  } finally { doc.destroy(); }
  return paginas;
}
// Um PDF pode juntar várias certidões: cada página com validade é uma (a página anterior sem validade entra junto)
function certidoesDoPdf(paginas) {
  const achadas = []; let antes = '', iniAntes = 0;
  paginas.forEach((t, i) => {
    const r = lerCertidao(antes + '\n' + t);
    if (r.validade && (r.tipo !== 'outra' || /certid/i.test(t))) { achadas.push({ ...r, pagina: antes ? iniAntes : i + 1 }); antes = ''; }
    else { antes = t; iniAntes = i + 1; }
  });
  if (!achadas.length) achadas.push({ ...lerCertidao(paginas.join('\n')), pagina: null });
  if (paginas.length === 1) achadas.forEach(a => a.pagina = null);
  return achadas;
}
// Nomes que podem ser da mesma empresa: um começa com o outro ou são quase iguais
const nomesCombinam = (a, b) => { const x = norm(a), y = norm(b); return !x || !y || x.startsWith(y) || y.startsWith(x) || 1 - distancia(x, y) / Math.max(x.length, y.length) >= 0.8; };
function credorDaCertidao(r) {
  if (r.cnpj) for (const c of certidoes.values()) if (c.cnpj === r.cnpj && nomesCombinam(c.credor, r.nome)) return c.credor; // CNPJ já visto em outra certidão
  return credorCadastrado(r.nome) || credorParecido(r.nome) || '';
}
// Validações enviadas ou arrastadas: acha a certidão pelo nome do arquivo
async function anexarProvas(arqs) {
  let ok = 0, falhou = 0; const ligadas = ls.get('certPastaEmpresas', {});
  for (const f of arqs) {
    const n = lerNomeCert(certDaProva(f.name) + '.pdf'); let c = null;
    if (n && !n.ignorar) {
      const credor = empresaDaPasta(norm(n.ap), [{ ...n, r: { cnpj: '', nome: '', comTexto: false } }], ligadas).credor;
      if (credor) c = certIgual(credor, n) || certIgual(credor, { tipo: 'outra', descricao: n.txt.slice(0, 80), validade: n.validade });
    }
    if (!c) { falhou++; continue; }
    try { await gravarValidacao(c.id, f); ok++; } catch (e) { console.warn('validação', e); falhou++; }
  }
  toast([ok && plu(ok, 'validação anexada', 'validações anexadas'), falhou && `${falhou} sem certidão correspondente: abra a empresa e use "Anexar validação"`].filter(Boolean).join('. ') + '.', 5000);
}
async function lerPdfsCertidoes(arquivos) {
  if (!podeCertidoes()) { toast('Só o Compras, o Controle Interno e o administrador cadastram certidões.'); return; }
  const pdfs = arquivos.filter(f => f.type === 'application/pdf' || /\.pdf$/i.test(f.name));
  if (pdfs.length < arquivos.length) toast('Só arquivos PDF são lidos aqui.', 3500);
  if (pdfs.some(f => certDaProva(f.name))) await anexarProvas(pdfs.filter(f => certDaProva(f.name)));
  const certs = pdfs.filter(f => !certDaProva(f.name)); pdfs.splice(0, pdfs.length, ...certs);
  if (!pdfs.length) return;
  $('cLendo').hidden = false; $('cLendo').textContent = `Lendo ${pdfs.length === 1 ? 'o PDF' : pdfs.length + ' PDFs'}…`;
  for (const f of pdfs) {
    const arq = { blob: f, nome: f.name, path: null };
    if (f.size > 10 * 1024 * 1024) { toast(`${f.name}: maior que 10 MB.`, 4000); continue; }
    let achadas;
    try { achadas = certidoesDoPdf(await textosDoPdf(f)); }
    catch (e) { console.warn(e); achadas = [{ tipo: 'outra', validade: null, emissao: null, cnpj: '', nome: '', comTexto: false, pagina: null, falhou: msgErro(e) }]; }
    for (const r of achadas) {
      const credor = credorDaCertidao(r);
      const dup = [...certidoes.values()].find(c => credor && norm(c.credor) === norm(credor) && c.tipo === r.tipo && c.validade === r.validade);
      cFila.push({
        k: ++cSeq, id: null, arq, pagina: r.pagina, credor, lido: r.nome, cnpj: r.cnpj, tipo: r.tipo, descricao: '',
        validade: r.validade || '', emissao: r.emissao || '', positiva: r.positiva,
        aviso: r.falhou ? `Não foi possível ler este PDF (${r.falhou}). Preencha à mão.`
          : !r.comTexto ? 'Este PDF não tem texto (parece digitalizado): preencha os campos à mão.'
          : !r.validade ? 'Não achei a validade no PDF: confira e preencha.' : dup ? 'Esta certidão já está cadastrada (mesmo credor, tipo e validade).' : '',
      });
    }
    renderCertidoes();
  }
  $('cLendo').hidden = true; renderCertidoes();
  $('cRev').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function editarCertidao(id) {
  const c = certidoes.get(id); if (!c) return;
  cFila = cFila.filter(x => x.id !== id);
  cFila.unshift({ k: ++cSeq, id, arq: null, arquivo: c.arquivo, pagina: c.pagina, credor: c.credor, lido: '', cnpj: c.cnpj, tipo: c.tipo, descricao: c.descricao,
    validade: c.validade, emissao: c.emissao || '', aviso: '' });
  renderCertidoes(); $('cRev').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
function novaCertidaoManual(credor = '') {
  cFila.unshift({ k: ++cSeq, id: null, arq: null, pagina: null, credor, lido: '', cnpj: '', tipo: 'federal', descricao: '', validade: '', emissao: '', aviso: '' });
  renderCertidoes(); $('cRev').scrollIntoView({ block: 'start', behavior: 'smooth' });
}
const DOC_RUIM = d => d && !(d.length === 11 || d.length === 14 ? parDocOk(d) : false);
const AVISO_POSITIVA = 'Esta certidão é positiva (com débito): não comprova regularidade.';
async function salvarCertidao(it, silencioso) {
  if (it.salvando) return false; // já está sendo salva (Salvar e Salvar todas ao mesmo tempo)
  const box = document.querySelector(`[data-ck="${it.k}"] [data-cerro]`);
  const erro = !norm(it.credor) ? 'Escolha o credor.' : !/^\d{4}-\d{2}-\d{2}$/.test(it.validade) ? 'Informe a validade.'
    : it.emissao > hojeISO() ? 'A emissão não pode ser futura.' : it.emissao && it.emissao > it.validade ? 'A emissão não pode ser depois da validade.'
    : it.tipo === 'outra' && !it.descricao.trim() ? 'Diga qual é a certidão (descrição).'
    : soDigitos(it.cnpj) && ![11, 14].includes(soDigitos(it.cnpj).length) ? 'CNPJ com 14 dígitos (ou CPF com 11), ou em branco.'
    : DOC_RUIM(soDigitos(it.cnpj)) ? 'O CNPJ ou CPF não passa na conferência dos dígitos. Compare com a certidão, ou deixe em branco.' : it.positiva && silencioso ? AVISO_POSITIVA : '';
  it.erro = erro;
  if (erro) { if (box) box.textContent = erro; return false; }
  if (it.positiva && !await confirmar('Salvar mesmo sendo positiva?', AVISO_POSITIVA + '\nSalva, ela aparece no app como regular. Só continue se o PDF disser "positiva com efeitos de negativa" ou se a leitura errou.', 'Salvar mesmo assim', true)) return false;
  try {
    it.salvando = true;
    if (it.arq && !it.arq.path) {
      const path = crypto.randomUUID() + '.pdf';
      const up = await sb.storage.from('certidoes').upload(path, it.arq.blob, { contentType: 'application/pdf', upsert: false });
      if (up.error) throw up.error;
      it.arq.path = path;
    }
    const d = {
      credor: credorCadastrado(it.credor) || it.credor.trim().replace(/\s+/g, ' '), cnpj: soDigitos(it.cnpj), tipo: it.tipo,
      descricao: it.tipo === 'outra' ? it.descricao.trim() : '', validade: it.validade, emissao: it.emissao || null,
      arquivo: it.arq ? it.arq.path : it.arquivo || null, pagina: it.pagina || null,
    };
    let { data, error } = await (it.id ? sb.from('certidoes').update(d).eq('id', it.id).select() : sb.from('certidoes').insert(d).select());
    if (error && !it.id && (semRede(error) || error.code === 'PD002')) { // já entrou: a resposta se perdeu, ou outra pessoa cadastrou a mesma
      const l = (await sb.from('certidoes').select('*').eq('tipo', d.tipo).eq('validade', d.validade)).data || [], ja = l.find(x => chaveVig(x) === chaveVig(d));
      if (ja && (silencioso || (d.arquivo ? ja.arquivo === d.arquivo : semRede(error) || it.tentou))) { data = [ja]; error = null; }
    }
    if (error) { it.tentou ||= semRede(error); throw error; }
    if (!data?.length) throw new Error('Sem permissão para salvar esta certidão.');
    certidoes.set(data[0].id, data[0]); idxCert = null;
    cFila = cFila.filter(x => x !== it);
    if (it.chave) marcarFeitos([it.chave]); // veio da pasta: não importa de novo, mesmo se for excluída depois
    if (!silencioso) toast(it.id ? 'Certidão alterada.' : 'Certidão salva.');
    agendarRender(); return true;
  } catch (e) {
    it.erro = msgErro(e); if (box) box.textContent = it.erro; return false;
  } finally { it.salvando = false; }
}
async function salvarTodasCertidoes() {
  let ok = 0; $('cSalvarTodas').disabled = true;
  for (const it of [...cFila]) if (await salvarCertidao(it, true)) ok++;
  $('cSalvarTodas').disabled = false;
  toast(plu(ok, 'certidão salva', 'certidões salvas') + (cFila.length ? '. Confira as que ficaram.' : '.'), 3500);
  renderCertidoes();
}
async function excluirCertidao(id) {
  const c = certidoes.get(id); if (!c) return;
  const volta = ehVigente(c) && anteriores(c)[0];
  if (!await confirmar('Excluir certidão?', `${nomeTipo(c)} de ${c.credor}, válida até ${dataDia(c.validade)}.${volta ? `\nAtenção: a anterior, válida até ${dataDia(volta.validade)}, volta a aparecer como a atual.` : ''}`, 'Excluir', true)) return;
  const { error } = await sb.from('certidoes').delete().eq('id', id);
  if (error) { toast(msgErro(error), 4000); return; }
  certidoes.delete(id); idxCert = null;
  if (c.validacao) sb.storage.from('certidoes').remove([c.validacao]).catch(() => { });
  if (c.arquivo && ![...certidoes.values()].some(x => x.arquivo === c.arquivo)) sb.storage.from('certidoes').remove([c.arquivo]).catch(() => { });
  toast('Certidão excluída.'); renderCertidoes();
}
async function verPdfCertidao(path, pagina, blob) {
  const pg = pagina ? '#page=' + pagina : '';
  if (blob) { window.open(URL.createObjectURL(blob) + pg, '_blank'); return; }
  const w = window.open('', '_blank'); // abre já no clique (senão o navegador bloqueia a janela)
  const { data } = await sb.storage.from('certidoes').createSignedUrl(path, 600);
  if (!data) { if (w) w.close(); toast('Não foi possível abrir o PDF.'); return; }
  if (w) w.location.href = data.signedUrl + pg; else location.href = data.signedUrl + pg;
}

/* ---- Pasta do computador: importa sozinho as certidões novas ---- */
// Chrome e Edge guardam o acesso à pasta (só leitura) e o app confere enquanto está aberto; nos outros navegadores do
// computador a pasta é escolhida a cada vez. O nome do arquivo diz empresa, tipo e validade
// ("Empresa - CND estadual - val 25-12-2026.pdf") e o texto do PDF confirma. Só é salvo sozinho o que não deixa dúvida.
const temPasta = () => 'showDirectoryPicker' in window;
const temPastaManual = () => pc && !temPasta() && 'webkitdirectory' in document.createElement('input') && !matchMedia('(pointer: coarse)').matches;
let pasta = null;              // acesso à pasta escolhida (Chrome e Edge)
let pastaArqs = [];            // últimos arquivos lidos (para importar depois de confirmar as empresas)
let pastaLendo = false, pastaInfo = '', pastaPend = []; // pastaPend: empresas que falta confirmar
const kvPasta = (modo, f) => new Promise((ok, no) => {
  const r = indexedDB.open('certidoes-pasta', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onerror = () => no(r.error);
  r.onsuccess = () => {
    const tx = r.result.transaction('kv', modo); let q; try { q = f(tx.objectStore('kv')); } catch (e) { r.result.close(); no(e); return; }
    tx.oncomplete = () => { r.result.close(); ok(q.result); }; tx.onerror = tx.onabort = () => { r.result.close(); no(tx.error); };
  };
});
const chaveArq = f => f.name.normalize('NFC') + '|' + f.size;
const feitosPasta = () => new Set(ls.get('certPastaFeitos', []));
function marcarFeitos(chaves) { const s = feitosPasta(); chaves.forEach(k => s.add(k)); ls.set('certPastaFeitos', [...s]); }

// Nome do arquivo → { ap (empresa), tipo, descricao, validade, variante, socio }, { ignorar }, null (fora do padrão)
function lerNomeCert(nome) {
  const base = nome.normalize('NFC').replace(/\.pdf$/i, '').trim(), p = base.split(/\s+-\s+/), u = semAcento(base).toLowerCase();
  if (/simples nacional|sicaf/.test(u) || /^(validacao|historico do empregador|comprovante)/.test(semAcento(p[p.length - 1]).toLowerCase())) return { ignorar: true };
  const i = p.findIndex(x => /^val(idade)?\.?\s*\d{2}[-./]\d{2}[-./]\d{4}/i.test(x));
  if (i < 2) return null;
  const [, d, m, a] = /(\d{2})[-./](\d{2})[-./](\d{4})/.exec(p[i]), validade = isoDe(d, m, a);
  if (!validade) return null;
  const txt = p.slice(1, i).join(' - '), t = semAcento(txt).toLowerCase(), da = /^cnda\b|divida ativa/.test(t), socio = /\bsocio/.test(t);
  const tipo = socio || /falencia|acoes trabalhistas|nao tributaria/.test(t) ? 'outra' : /federal/.test(t) ? 'federal' : /cndt|trabalhista/.test(t) ? 'trabalhista'
    : /fgts|\bcrf\b/.test(t) ? 'fgts' : /estadual/.test(t) ? (da ? 'estadual_da' : 'estadual') : /municipal/.test(t) ? (da ? 'municipal_da' : 'municipal') : 'outra';
  return { ap: p[0].trim(), tipo, descricao: tipo === 'outra' ? txt.slice(0, 80) : '', validade, txt, socio, variante: tipo === 'municipal' ? t.replace(/^.*municipal\s*/, '') : '' };
}
function cnpjOk(c) {
  if (!/^\d{14}$/.test(c) || /^(\d)\1+$/.test(c)) return false;
  const dv = n => { let s = 0, p = n - 7; for (let i = 0; i < n; i++) { s += c[i] * p--; if (p < 2) p = 9; } return s % 11 < 2 ? 0 : 11 - s % 11; };
  return dv(12) === +c[12] && dv(13) === +c[13];
}
// Validação (conferência feita no site do emissor): tem o mesmo nome da certidão, com " - validação" no fim; no FGTS é o
// "histórico do empregador". Devolve o nome da certidão a que pertence, ou null.
const certDaProva = nome => /^(.+?)\s+-\s+(?:valida[çc][ãa]o|hist[óo]rico do empregador)\.pdf$/i.exec(nome.normalize('NFC'))?.[1] || null;
// Separa certidões de comprovantes. De cada empresa e tipo, a de validade mais longe é a atual; as outras são o histórico (antiga)
function separarArquivos(arqs) {
  const itens = [], semPadrao = [], provas = new Map(); let comprovantes = 0;
  for (const f of arqs) {
    const n = lerNomeCert(f.name), prova = certDaProva(f.name)?.toLowerCase();
    if (prova) { if (!provas.has(prova) || /valida[çc][ãa]o\.pdf$/i.test(f.name.normalize('NFC'))) provas.set(prova, f); }
    else if (n?.ignorar) comprovantes++; else if (n) itens.push({ f, ...n, k: norm(n.ap) || n.ap }); else semPadrao.push({ f });
  }
  // Municipal de nome composto (ISSQN, mobiliária…): vale como a municipal se for a única; senão entra como "outra"
  const porEmp = new Map(); itens.forEach(x => { if (!porEmp.has(x.k)) porEmp.set(x.k, []); porEmp.get(x.k).push(x); });
  for (const l of porEmp.values()) {
    const mun = l.filter(x => x.tipo === 'municipal'), principal = ['', 'mobiliaria', 'do contribuinte', 'issqn', 'iptu'].find(v => mun.some(x => x.variante === v)) ?? mun[0]?.variante;
    mun.filter(x => x.variante !== principal).forEach(x => { x.tipo = 'outra'; x.descricao = x.txt.slice(0, 80); });
  }
  const atual = new Map(), cada = new Map();
  for (const x of itens) {
    const k = x.k + '|' + x.tipo + '|' + norm(x.descricao), a = atual.get(k); if (!a || x.validade > a.validade) atual.set(k, x);
    if (!cada.has(k + '|' + x.validade)) cada.set(k + '|' + x.validade, x);
  }
  const unicos = [...cada.values()], atuais = new Set(atual.values()); unicos.forEach(x => x.antiga = !atuais.has(x));
  for (const x of unicos) x.prova = provas.get(x.f.name.normalize('NFC').replace(/\.pdf$/i, '').trim().toLowerCase()) || null;
  return { itens: unicos, semPadrao, comprovantes, antigas: unicos.length - atual.size };
}
// Texto do PDF (guardado no aparelho para não ler o mesmo arquivo de novo). null = arquivo que não abriu agora
async function lerArqPasta(f, lidos) {
  const k = chaveArq(f); if (lidos[k] && 'positiva' in lidos[k]) return lidos[k]; // leitura antiga não dizia se é positiva
  let buf; try { buf = await f.arrayBuffer(); } catch (e) { console.warn('pasta', e); return null; }
  let r; try { r = lerCertidao((await textosDoPdf(new Blob([buf]))).join('\n')); } catch (e) { console.warn('pdf', e); r = { tipo: 'outra', validade: null, emissao: null, cnpj: '', nome: '', positiva: false, comTexto: false }; }
  return lidos[k] = r;
}
// Mesmo nome com alguma palavra só na inicial: "J Exemplo Silva" = "João Exemplo Silva" (pelo menos duas palavras inteiras iguais)
function credorAbreviado(nome) {
  const pal = s => semAcento(s).toLowerCase().replace(/&/g, ' e ').replace(/\b(ltda|me|epp|eireli)\b/g, ' ').split(/[^a-z0-9]+/).filter(w => w && w !== 'e');
  const a = pal(nome);
  const l = [...credores.values()].filter(c => {
    const b = pal(c.nome); if (b.length !== a.length) return false;
    let iguais = 0;
    return a.every((w, i) => w === b[i] ? (w.length > 1 && iguais++, true) : (w.length === 1 || b[i].length === 1) && w[0] === b[i][0]) && iguais >= 2;
  });
  return l.length === 1 ? l[0].nome : null;
}
// De quem são os arquivos com este nome de empresa: a ligação já confirmada, o CNPJ já visto em outra certidão, ou um credor
// cadastrado com o nome que está nos documentos. Nome e CNPJ nos documentos e nenhum credor parecido: fornecedor novo.
// Na dúvida (nome só parecido com o de um cadastrado), pergunta.
function empresaDaPasta(k, l, ligadas) {
  const conta = campo => { const m = new Map(); l.forEach(x => { const v = !x.socio && x.r[campo]; if (v) m.set(v, (m.get(v) || 0) + 1); }); return [...m].sort((a, b) => b[1] - a[1]).map(x => x[0]); };
  l.forEach(x => { if (!cnpjOk(x.r.cnpj)) x.r = { ...x.r, cnpj: '' }; });
  const cnpj = conta('cnpj')[0] || '', nomes = conta('nome'), nome = nomes[0] || '', ap = l[0].ap, lig = ligadas[k];
  if (lig) return lig.ignorar ? { ignorar: true } : { cnpj, nome, credor: credores.get(lig.id)?.nome || credorCadastrado(lig.nome) || lig.nome };
  const visto = cnpj && [...certidoes.values()].find(c => c.cnpj === cnpj), achar = g => { for (const n of [...nomes, ap]) { const c = g(n); if (c) return c; } return null; };
  const credor = visto?.credor || achar(credorCadastrado) || achar(n => credorCadastrado(n.replace(/&/g, ' e '))) || achar(credorAbreviado);
  if (credor) return { cnpj, nome, credor };
  // sugestão: o único credor cadastrado que começa com o nome usado na pasta, ou um de nome parecido
  const ini = norm(ap), comecam = ini.length > 3 ? [...credores.values()].filter(c => norm(c.nome).startsWith(ini)) : [];
  // todos os PDFs dela são imagem: vale o nome da pasta, se só um credor começa com essas mesmas palavras (o resumo mostra a ligação)
  const palavras = s => ' ' + semAcento(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  if (comecam.length === 1 && l.every(x => !x.r.comTexto) && palavras(comecam[0].nome).startsWith(palavras(ap))) return { cnpj, nome, credor: comecam[0].nome, peloNome: true };
  const parecido = (comecam.length === 1 && comecam[0].nome) || achar(credorParecido);
  if (!parecido && nome && cnpj && podeLancar()) return { cnpj, nome, credor: nome, novo: true };
  return { cnpj, nome, sug: parecido || nome || ap };
}
const certIgual = (credor, x) => [...certidoes.values()].filter(c => chaveVig(c) === chaveVig({ credor, tipo: x.tipo, descricao: x.descricao }) && c.validade === x.validade).sort((p, q) => q.id - p.id)[0];
// Guarda o PDF da validação junto da certidão (e apaga o anterior, se havia). arquivo null = tira a validação
async function gravarValidacao(id, arquivo) {
  const velho = certidoes.get(id)?.validacao; let path = null;
  if (arquivo) {
    if (arquivo.size > 10 * 1024 * 1024) throw new Error('PDF maior que 10 MB.');
    path = crypto.randomUUID() + '.pdf';
    const up = await sb.storage.from('certidoes').upload(path, arquivo, { contentType: 'application/pdf', upsert: false });
    if (up.error) throw up.error;
  }
  const { data, error } = await sb.from('certidoes').update({ validacao: path }).eq('id', id).select();
  if (error || !data?.length) {
    if (path) sb.storage.from('certidoes').remove([path]).catch(() => { });
    throw error || new Error('Sem permissão para alterar esta certidão.');
  }
  certidoes.set(id, data[0]); idxCert = null;
  if (velho) sb.storage.from('certidoes').remove([velho]).catch(() => { });
  agendarRender();
}
// Todos os arquivos da pasta com este nome de empresa (já importados ou não), lidos: juntos dizem melhor de quem são
async function grupoDaPasta(sep, k, lidos) {
  const out = []; for (const x of sep.itens) if (x.k === k) { x.r ||= await lerArqPasta(x.f, lidos); if (x.r) out.push(x); }
  return out;
}
// Validações da pasta que ainda não estão no app: [{ x, credor }]
async function validacoesDaPasta(sep, feitos, lidos, ligadas) {
  const grupos = new Map(), out = [];
  for (const x of sep.itens) { if (!grupos.has(x.k)) grupos.set(x.k, []); grupos.get(x.k).push(x); }
  for (const [k, l] of grupos) {
    const faltam = l.filter(x => x.prova && !feitos.has(chaveArq(x.prova)) && Date.now() - x.prova.lastModified > 10000);
    if (!faltam.length) continue;
    const lidas = await grupoDaPasta(sep, k, lidos);
    const e = lidas.length ? empresaDaPasta(k, lidas, ligadas) : {};
    if (e.credor) faltam.forEach(x => out.push({ x, credor: e.credor }));
  }
  return out;
}
async function importarDaPasta(arqs, { perguntar = true } = {}) {
  if (pastaLendo || !podeCertidoes()) return null;
  pastaLendo = true; pastaArqs = arqs;
  const quem = usuario?.id, avisar = t => { $('cLendo').hidden = !t; $('cLendo').textContent = t || ''; };
  const n = { salvas: 0, conferir: 0, iguais: 0, falhas: 0, abertas: 0 };
  try {
    const feitos = feitosPasta(), sep = separarArquivos(arqs), lidos = ls.get('certPastaLidos', {}), ligadas = ls.get('certPastaEmpresas', {});
    n.comprovantes = sep.comprovantes; n.antigas = sep.antigas;
    const todos = [...sep.itens, ...sep.semPadrao], novos = todos.filter(x => !feitos.has(chaveArq(x.f)));
    // arquivo ainda sendo copiado para a pasta: fica para a próxima conferência
    const prontos = novos.filter(x => Date.now() - x.f.lastModified > 10000);
    let i = 0;
    for (const x of prontos) {
      avisar(`Lendo a pasta: ${++i} de ${prontos.length}…`);
      x.r = await lerArqPasta(x.f, lidos); if (!x.r) n.abertas++;
      if (usuario?.id !== quem) return null;
    }
    const usados = new Set(todos.map(x => chaveArq(x.f)));
    ls.set('certPastaLidos', Object.fromEntries(Object.entries(lidos).filter(([k]) => usados.has(k))));
    const grupos = new Map();
    for (const x of prontos.filter(x => x.r)) { const k = x.k || '#' + chaveArq(x.f); if (!grupos.has(k)) grupos.set(k, []); grupos.get(k).push(x); }
    const salvar = [], conferir = [], prontosJa = [], cadastrar = new Map(), peloNome = []; pastaPend = [];
    for (const [k, l] of grupos) {
      if (!l[0].k) { // nome fora do padrão: vale só o que o PDF diz
        const x = l[0], r = x.r, credor = (cnpjOk(r.cnpj) && [...certidoes.values()].find(c => c.cnpj === r.cnpj)?.credor) || credorCadastrado(r.nome) || '';
        Object.assign(x, { tipo: r.tipo, descricao: '', validade: r.validade || '', credor, cnpj: cnpjOk(r.cnpj) ? r.cnpj : '' });
        if (credor && r.validade && r.tipo !== 'outra' && !r.positiva) (certIgual(credor, x) ? prontosJa : salvar).push(x);
        else { x.credor ||= credorParecido(r.nome) || ''; x.aviso = !r.comTexto ? 'Este PDF não tem texto (parece digitalizado): preencha os campos à mão.' : 'Não reconheci esta certidão com segurança: confira os campos.'; conferir.push(x); }
        continue;
      }
      const e = empresaDaPasta(k, await grupoDaPasta(sep, k, lidos), ligadas);
      if (e.ignorar) continue;
      if (e.novo) cadastrar.set(norm(e.credor), e.credor);
      if (e.peloNome) peloNome.push(`${l[0].ap} = ${e.credor}`);
      if (!e.credor) { pastaPend.push({ k, ap: l[0].ap, n: l.length, ...e }); continue; }
      for (const x of l) {
        x.credor = e.credor; x.cnpj = x.socio ? '' : e.cnpj;
        if (certIgual(e.credor, x)) prontosJa.push(x);
        else if (x.r.positiva) conferir.push(x);
        else if (x.r.validade && x.r.validade !== x.validade) { x.aviso = `O nome do arquivo diz ${dataDia(x.validade)} e o PDF diz ${dataDia(x.r.validade)}: confira a validade.`; conferir.push(x); }
        // matriz e filial têm a mesma raiz de CNPJ; em algumas municipais o CNPJ lido é o da prefeitura, mas o nome confere
        else if (!x.socio && x.r.cnpj && e.cnpj && x.r.cnpj.slice(0, 8) !== e.cnpj.slice(0, 8) && norm(x.r.nome) !== norm(e.nome) && norm(x.r.nome) !== norm(e.credor)) { x.aviso = `O CNPJ deste PDF (${fmtCnpj(x.r.cnpj)}) é diferente do das outras certidões da empresa: confira.`; x.cnpj = x.r.cnpj; conferir.push(x); }
        else salvar.push(x);
      }
    }
    // a mesma empresa pode ter dois nomes na pasta: a mesma certidão (tipo e validade) entra uma vez só
    const unica = new Map(); salvar.forEach(x => { const k = chaveVig(x) + '|' + x.validade; if (!unica.has(k)) unica.set(k, x); });
    prontosJa.push(...salvar.filter(x => unica.get(chaveVig(x) + '|' + x.validade) !== x)); salvar.splice(0, salvar.length, ...unica.values());
    const maisNova = new Map(); [...vigentes(), ...salvar].forEach(x => { const k = chaveVig(x); if (!(maisNova.get(k) > x.validade)) maisNova.set(k, x.validade); });
    n.historico = salvar.filter(x => x.validade < maisNova.get(chaveVig(x))).length;
    n.iguais = prontosJa.length; marcarFeitos(prontosJa.map(x => chaveArq(x.f)));
    const provas = await validacoesDaPasta(sep, feitos, lidos, ligadas), vaoEntrar = new Set(salvar.map(x => chaveVig(x) + '|' + x.validade));
    const nProvas = provas.filter(({ x, credor }) => { const c = certIgual(credor, x); return c ? !c.validacao : vaoEntrar.has(chaveVig({ ...x, credor }) + '|' + x.validade); }).length;
    avisar('');
    const item = x => ({ k: ++cSeq, id: null, arq: { blob: x.f, nome: x.f.name, path: null }, pagina: null, credor: x.credor, lido: x.r.nome || '', cnpj: x.cnpj, tipo: x.tipo, descricao: x.descricao,
      validade: x.validade, emissao: x.r.emissao && x.r.emissao <= x.validade && x.r.emissao <= hojeISO() ? x.r.emissao : '', positiva: x.r.positiva, aviso: x.aviso || '', chave: chaveArq(x.f) });
    if ((salvar.length || nProvas) && perguntar) {
      const emps = new Set(salvar.map(x => norm(x.credor))).size;
      if (!await confirmar('Importar certidões da pasta?', [salvar.length && `${plu(salvar.length, 'certidão', 'certidões')} de ${plu(emps, 'empresa', 'empresas')} ${salvar.length === 1 ? 'será salva' : 'serão salvas'}.`,
        nProvas && `${plu(nProvas, 'validação será anexada', 'validações serão anexadas')} às certidões.`,
        cadastrar.size && `${plu(cadastrar.size, 'fornecedor novo será cadastrado', 'fornecedores novos serão cadastrados')}: ${[...cadastrar.values()].join('; ')}.`,
        peloNome.length && `Ligadas pelo nome do arquivo (PDFs sem texto): ${peloNome.join('; ')}.`,
        conferir.length && `${plu(conferir.length, 'fica', 'ficam')} para você conferir.`, pastaPend.length && `${plu(pastaPend.length, 'empresa precisa', 'empresas precisam')} ser confirmada${pastaPend.length === 1 ? '' : 's'}.`,
        n.historico && `${plu(n.historico, 'delas é antiga, já substituída, e vai', 'delas são antigas, já substituídas, e vão')} para o histórico.`].filter(Boolean).join('\n'), 'Importar')) { pastaInfo = 'importação cancelada'; return null; }
    }
    for (const [k, nome] of cadastrar) {
      try { const { data: c, error } = await sb.rpc('criar_credor', { p_nome: nome }); if (error) throw error; credores.set(c.id, c); n.novos = (n.novos || 0) + 1; }
      catch (e) { // sem o cadastro, as certidões dela ficam para a próxima conferência
        console.warn('credor', e); const l = salvar.filter(x => norm(x.credor) === k); l.forEach(x => salvar.splice(salvar.indexOf(x), 1)); n.falhas += l.length;
      }
    }
    if (cadastrar.size) atualizarListaCredores();
    n.copiando = novos.length - prontos.length;
    if (!n.copiando) ls.set('certPastaAtiva', true); // daqui em diante confere sozinho
    const fila = salvar.map(item), total = fila.length; let feitas = 0;
    const trabalhar = async () => {
      for (let it; (it = fila.shift());) {
        if (usuario?.id !== quem) return;
        // outra pessoa pode ter cadastrado a mesma enquanto isto rodava
        if (certIgual(it.credor, it)) { n.iguais++; marcarFeitos([it.chave]); } else if (await salvarCertidao(it, true)) n.salvas++; else { n.falhas++; it.aviso ||= 'Não foi possível salvar sozinho.'; if (!cFila.some(q => q.chave === it.chave)) cFila.push(it); }
        avisar(`Importando: ${++feitas} de ${total}…`);
      }
    };
    await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
    // validações: só depois das certidões, para achar também as que acabaram de entrar
    n.validadas = 0; const filaV = [...provas]; let iv = 0;
    const anexar = async () => {
      for (let p; (p = filaV.shift());) {
        if (usuario?.id !== quem) return;
        const c = certIgual(p.credor, p.x); if (!c) continue;
        if (!c.validacao) {
          avisar(`Anexando validações: ${++iv} de ${nProvas}…`);
          try { await gravarValidacao(c.id, p.x.prova); n.validadas++; } catch (e) { console.warn('validação', e); n.falhas++; continue; }
        }
        marcarFeitos([chaveArq(p.x.prova)]);
      }
    };
    await Promise.all([anexar(), anexar(), anexar()]);
    for (const x of conferir) if (!cFila.some(q => q.chave === chaveArq(x.f))) { cFila.push(item(x)); n.conferir++; }
    pastaInfo = `conferida às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;
    const partes = [n.salvas && plu(n.salvas, 'importada', 'importadas') + (n.historico ? ` (${n.historico} no histórico)` : ''), n.validadas && plu(n.validadas, 'validação anexada', 'validações anexadas'), n.novos && plu(n.novos, 'fornecedor novo cadastrado', 'fornecedores novos cadastrados'), n.conferir && `${n.conferir} para conferir`, n.falhas && plu(n.falhas, 'não salva', 'não salvas'), pastaPend.length && plu(pastaPend.length, 'empresa a confirmar', 'empresas a confirmar'),
      n.copiando && `${plu(n.copiando, 'arquivo ainda sendo copiado, verifique', 'arquivos ainda sendo copiados, verifique')} de novo em instantes`, n.abertas && plu(n.abertas, 'arquivo não abriu', 'arquivos não abriram')].filter(Boolean);
    if (partes.length || perguntar) toast('Pasta: ' + (partes.join(', ') || 'nada novo') + '.', 5000);
    return n;
  } catch (e) { console.warn('pasta', e); pastaInfo = 'não foi possível ler'; toast('Pasta: ' + msgErro(e), 4000); return null; }
  finally { pastaLendo = false; avisar(''); renderCertidoes(); }
}
async function arquivosDaPasta(dir) {
  const out = [];
  for await (const h of dir.values()) {
    if (/^[.~]/.test(h.name)) continue;
    if (h.kind === 'directory') out.push(...await arquivosDaPasta(h));
    else if (/\.pdf$/i.test(h.name)) { try { out.push(await h.getFile()); } catch (e) { console.warn('pasta', h.name, e); } }
  }
  return out;
}
// manual = clique no botão: pode pedir a permissão. Sozinho, só confere se o navegador já deixa e se a primeira importação foi confirmada
async function verificarPasta(manual) {
  if (!pasta || pastaLendo || !usuario || !podeCertidoes()) return;
  if (!manual && !ls.get('certPastaAtiva', false)) return;
  try {
    let p = await pasta.queryPermission({ mode: 'read' });
    if (p !== 'granted' && manual) p = await pasta.requestPermission({ mode: 'read' });
    if (p !== 'granted') { pastaInfo = 'clique em Verificar agora para liberar o acesso'; renderCertidoes(); return; }
    await importarDaPasta(await arquivosDaPasta(pasta), { perguntar: manual });
  } catch (e) {
    pastaInfo = e.name === 'NotFoundError' ? 'pasta não encontrada: escolha de novo' : 'não foi possível ler'; renderCertidoes();
    if (manual) toast('Pasta: ' + pastaInfo + '.', 4000);
  }
}
async function escolherPasta() {
  if (!temPasta()) { $('cPastaArq').click(); return; }
  let h; try { h = await window.showDirectoryPicker({ id: 'certidoes', mode: 'read' }); } catch (e) { if (e.name !== 'AbortError') toast(msgErro(e), 4000); return; }
  if (!pasta || !await pasta.isSameEntry(h).catch(() => false)) { ls.set('certPastaFeitos', []); ls.set('certPastaAtiva', false); }
  pasta = h; await kvPasta('readwrite', s => s.put(h, 'pasta')).catch(e => console.warn('pasta', e));
  renderCertidoes(); await verificarPasta(true);
}
async function desligarPasta() {
  if (!await confirmar('Desligar a pasta?', 'O app deixa de importar sozinho neste computador. As certidões já importadas continuam no app, e a pasta não muda.', 'Desligar')) return;
  pasta = null; pastaPend = []; pastaInfo = ''; ls.set('certPastaAtiva', false);
  await kvPasta('readwrite', s => s.delete('pasta')).catch(() => { }); renderCertidoes();
}
async function iniciarPasta() {
  if (!temPasta() || !podeCertidoes()) return;
  pasta = await kvPasta('readonly', s => s.get('pasta')).catch(() => null) || null;
  renderCertidoes(); verificarPasta(false);
}
function ligarEmpresaPasta(p, dados) {
  const l = ls.get('certPastaEmpresas', {}); l[p.k] = dados; ls.set('certPastaEmpresas', l);
  pastaPend = pastaPend.filter(x => x !== p); renderPasta();
  if (!pastaPend.length) importarDaPasta(pastaArqs, { perguntar: false });
}
const confirmarEmpresaPasta = p => { const c = [...credores.values()].find(c => norm(c.nome) === norm(p.sug)); ligarEmpresaPasta(p, { id: c?.id ?? null, nome: c?.nome || p.sug }); };
function renderPasta() {
  const pode = podeCertidoes();
  $('bCertPasta').hidden = !pode || !!pasta || !(pc && temPasta() || temPastaManual());
  $('bCertPastaTxt').textContent = temPasta() ? 'Ligar pasta' : 'Importar pasta';
  $('cPasta').hidden = !pode || !pasta;
  if (pasta) $('cPasta').innerHTML = `<span class="cpnome">${ic('pasta')}<span>Pasta <b>${esc(pasta.name)}</b>${pastaInfo ? ` <span class="muted">· ${esc(pastaInfo)}</span>` : ''}</span></span>
    <span class="cpbot"><button class="btn sec peq" data-cpver ${pastaLendo ? 'disabled' : ''}>Verificar agora</button><button class="lnk" data-cptroca>Trocar</button><button class="lnk per" data-cpdesl>Desligar</button></span>`;
  $('cPastaEmp').innerHTML = !pode || !pastaPend.length ? '' : `<div class="card ajg"><div class="ajl"><div class="ajt"><b>Confirme ${pastaPend.length === 1 ? 'a empresa' : `as ${pastaPend.length} empresas`} da pasta</b><p class="muted">Só na primeira vez. Escolha o credor de cada uma; as que não interessam podem ser ignoradas.</p></div>
      ${pastaPend.length > 1 ? '<div class="ajc"><button class="btn" data-cptodas>Confirmar todas</button></div>' : ''}</div>` + pastaPend.map((p, i) => `<div class="ajl" data-cpi="${i}">
      <div class="ajt"><b>${esc(p.ap)}</b><p class="muted">${[p.nome && esc(p.nome), p.cnpj && 'CNPJ ' + fmtCnpj(p.cnpj), plu(p.n, 'certidão', 'certidões')].filter(Boolean).join(', ')}</p></div>
      <div class="ajc cpemp"><button type="button" class="campo-sel" data-cpesc aria-haspopup="dialog"><span>${esc(p.sug)}${credorCadastrado(p.sug) ? '' : ' <small class="muted">(nova)</small>'}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
        <button class="btn cont" data-cpok>Confirmar</button><button class="btn sec" data-cpign>Ignorar</button></div></div>`).join('') + '</div>';
}

/* ---- Tela: monitoramento das certidões por empresa ---- */
// Toda empresa deve ter as 5 certidões básicas. As de dívida ativa (estadual e municipal) são opcionais:
// nem todo órgão emite separado. A situação da empresa é a pior das certidões dela.
const BASICAS = ['federal', 'fgts', 'trabalhista', 'estadual', 'municipal'];
const COLS_CERT = [['federal', 'Federal', 'FED'], ['fgts', 'FGTS', 'FGTS'], ['trabalhista', 'Trabalhista', 'TRAB'], ['estadual', 'Estadual', 'CND<small>e</small>'],
  ['estadual_da', 'Estadual (dívida ativa)', 'CND<small>Ae</small>'], ['municipal', 'Municipal', 'CND<small>m</small>'], ['municipal_da', 'Municipal (dívida ativa)', 'CND<small>Am</small>']];
const ROT_EMP = { vencida: 'Irregular', vence: 'Vence em breve', falta: 'Incompleta', sem: 'Sem certidão', ok: 'Regular' };
const CLS_EMP = { vencida: 'atrasada', vence: 'pendente', falta: '', sem: '', ok: 'chegou' };
let cVisao = ls.get('cVisao', 'empresas'); // 'empresas' (grade), 'agenda' (vencimentos) ou 'data' (o que valia num dia)
let cFiltro = null, cAberta = null, cLimite = 100;
let cHist = null;                           // certidão com as anteriores abertas no detalhe (empresa + tipo)
let cData = ls.get('cData', '') || hojeISO(); // dia da consulta "Em uma data"
let cSemVal = false, cValId = null;        // só as que falta validar, certidão que vai receber a validação
const faltaValidar = c => stCert(c) !== 'vencida' && !c.validacao;
const plu = (n, um, varios) => `${n} ${n === 1 ? um : varios}`;
const nomeCol = k => (COLS_CERT.find(c => c[0] === k) || [k, TIPOS_CERT[k] || k])[1];

// Todas as empresas: as da lista de credores, as que têm processo em aberto e as que têm certidão
// (as sem nenhuma certidão também aparecem: são as que mais precisam de atenção)
function empresasCert() {
  const m = new Map();
  const empresa = nome => {
    const k = norm(nome); if (!k || k === 'diarias') return null;
    if (!m.has(k)) m.set(k, { k, nome, por: new Map(), outras: [], abertos: 0 });
    return m.get(k);
  };
  for (const c of credores.values()) empresa(c.nome);
  for (const p of processos.values()) {
    if (p.diarias || p.leitura !== 'ok' || ['pos_pagamento', 'concluido'].includes(p.status)) continue;
    const e = empresa(p.credor); if (e) e.abertos++;
  }
  for (const c of vigentes()) {
    const e = empresa(c.credor); if (!e) continue;
    if (c.tipo === 'outra') e.outras.push(c); else e.por.set(c.tipo, c);
  }
  for (const e of m.values()) {
    e.todas = [...e.por.values(), ...e.outras];
    e.nVenc = e.todas.filter(c => stCert(c) === 'vencida').length;
    e.nVence = e.todas.filter(c => stCert(c) === 'vence').length;
    e.faltam = BASICAS.filter(t => !e.por.has(t));
    e.st = e.nVenc ? 'vencida' : e.nVence ? 'vence' : !e.todas.length ? 'sem' : e.faltam.length ? 'falta' : 'ok';
    e.prox = e.todas.filter(c => stCert(c) !== 'vencida').sort((a, b) => a.validade.localeCompare(b.validade))[0] || null;
    e.cnpj = e.todas.find(c => c.cnpj)?.cnpj || '';
  }
  // a mais urgente primeiro; no mesmo nível, a que vence antes
  const ord = { vencida: 0, vence: 1, falta: 2, sem: 3, ok: 4 };
  return [...m.values()].sort((a, b) => ord[a.st] - ord[b.st] || (a.st === 'sem' && b.abertos - a.abertos) || (a.prox?.validade || '9').localeCompare(b.prox?.validade || '9') || a.nome.localeCompare(b.nome, 'pt-BR'));
}

// Em quais cartões do painel a empresa conta: uma irregular pode também ter certidão vencendo ou faltando
const noCartao = (e, st) => st === 'vencida' ? e.nVenc > 0 : st === 'vence' ? e.nVence > 0 : st === 'falta' ? !!e.todas.length && !!e.faltam.length : e.st === st;

function renderCertidoes() {
  if (!usuario) return;
  const pode = podeCertidoes(), vig = vigentes();
  const nAlerta = vig.filter(c => stCert(c) !== 'ok').length;
  $('navCert').textContent = nAlerta || ''; $('navCert').hidden = !nAlerta;
  if (abaAtual !== 'certidoes') return;
  $('cEntrada').hidden = !pode;
  renderPasta(); renderRevisao();
  const emps = empresasCert(), cont = {};
  for (const st of Object.keys(ROT_EMP)) cont[st] = emps.filter(e => noCartao(e, st)).length;
  // Abas: quantas empresas em cada situação
  const aba = (st, t, n) => `<button data-cfil="${st}" class="${(cFiltro || '') === st ? 'on' : ''}" aria-pressed="${(cFiltro || '') === st}">${t} <small>${n}</small></button>`;
  porHtml($('cPainel'), emps.length ? aba('', 'Todas', emps.length) + aba('vencida', 'Vencidas', cont.vencida) + aba('vence', 'Vencem logo', cont.vence) + aba('falta', 'Incompletas', cont.falta) + aba('sem', 'Sem certidão', cont.sem) + aba('ok', 'Em dia', cont.ok) : '');
  $('cVisoes').hidden = !emps.length;
  porHtml($('cVisoes'), [['empresas', 'Empresas'], ['agenda', 'Vencimentos'], ['data', 'Em uma data']]
    .map(([k, t]) => `<button data-cvis="${k}" class="${cVisao === k ? 'on' : ''}" aria-pressed="${cVisao === k}">${t}</button>`).join(''));
  const nSemVal = vig.filter(faltaValidar).length; if (!nSemVal) cSemVal = false;
  $('cSemVal').hidden = !emps.length || !nSemVal; $('cSemVal').textContent = `Falta validar ${nSemVal}`;
  $('cSemVal').classList.toggle('on', cSemVal); $('cSemVal').setAttribute('aria-pressed', cSemVal);
  $('cBusca').hidden = !emps.length;
  const q = norm($('cBusca').value);
  if (!emps.length) {
    $('cDataBox').hidden = $('cPainel').hidden = true;
    porHtml($('cLista'), semCarga() || `<div class="vazio">Nenhuma empresa cadastrada.${pode ? `<br>${pc ? 'Clique em <b>Adicionar certidões</b>' : 'Toque em <b>Adicionar</b>'}, no alto: o app acompanha a validade de cada certidão de cada empresa.` : ''}</div>`);
    return;
  }
  const naData = cVisao === 'data'; $('cPainel').hidden = cVisao !== 'empresas'; $('cSemVal').hidden ||= naData; $('cDataBox').hidden = !naData;
  if (document.activeElement !== $('cData')) $('cData').value = cData;
  if (naData) { porHtml($('cLista'), semEmissaoHtml(pode) + certNaDataHtml(emps.filter(e => !q || e.k.includes(q) || norm(e.nome).includes(q)))); return; }
  if (cVisao === 'agenda') { porHtml($('cLista'), agendaCertHtml(vig.filter(c => (!q || norm(c.credor).includes(q)) && (!cSemVal || faltaValidar(c))))); return; }
  const lst = emps.filter(e => (!cFiltro || noCartao(e, cFiltro)) && (!cSemVal || e.todas.some(faltaValidar)) && (!q || e.k.includes(q) || norm(e.nome).includes(q)));
  if (cAberta && !lst.some(e => e.k === cAberta)) cAberta = null;
  porHtml($('cLista'), (lst.length ? (pc ? gradeCertHtml : cartoesCertHtml)(lst.slice(0, cLimite), pode) +
    (lst.length > cLimite ? `<div class="row" style="margin:10px 0"><button class="btn sec" data-cmais>Mostrar mais (${lst.length - cLimite} restantes)</button></div>` : '')
    : `<div class="vazio">${q ? 'Nenhuma empresa com esse nome.' : 'Nenhuma empresa nesta situação.'}</div>`));
}

// Celular: um cartão por empresa. O que precisa de ação vem escrito por inteiro; o que está em dia, numa linha só
function cartoesCertHtml(emps, pode) {
  return emps.map(e => {
    const aberta = cAberta === e.k, por = st => e.todas.filter(c => stCert(c) === st).sort((a, b) => a.validade.localeCompare(b.validade)), emDia = por('ok');
    const linha = (cls, n, t) => `<span class="cl ${cls}"><b>${esc(n)}</b><span>${t}</span></span>`;
    return `<section class="cemp ${e.st}${aberta ? ' aberta' : ''}"><button class="cemp-top" data-cemp="${esc(e.k)}" aria-expanded="${aberta}">
      <span class="cemp-nome"><span>${esc(e.nome)}</span><span class="mst ${CLS_EMP[e.st]}">${ROT_EMP[e.st]}</span></span>
      ${por('vencida').map(c => linha('vencida', nomeTipo(c), `${quandoVence(c)}`)).join('')}${por('vence').map(c => linha('vence', nomeTipo(c), quandoVence(c))).join('')}
      ${e.todas.length && e.faltam.length ? linha('falta', 'Falta', e.faltam.map(nomeCol).join(', ')) : ''}
      ${emDia.length ? `<span class="cl-ok">Em dia: ${emDia.map(c => esc(nomeTipo(c))).join(', ')}</span>` : ''}
      ${e.st === 'sem' && e.abertos ? `<span class="cl-ok">${plu(e.abertos, 'processo em aberto', 'processos em aberto')}</span>` : ''}</button>
      ${aberta ? `<div class="cdet">${detEmpHtml(e, pode)}</div>` : ''}</section>`;
  }).join('');
}

// Grade: uma linha por empresa, uma coluna por tipo de certidão
function gradeCertHtml(emps, pode) {
  const temOutras = emps.some(e => e.outras.length);
  const cols = temOutras ? [...COLS_CERT, ['outra', 'Outras certidões', 'OUT']] : COLS_CERT;
  const linha = e => {
    const aberta = cAberta === e.k;
    return `<tbody class="${aberta ? 'aberta' : ''}"><tr class="crow ${e.st}"><th scope="row"><button class="mnome" data-cemp="${esc(e.k)}" aria-expanded="${aberta}">
      <span>${esc(e.nome)}</span><small>${resumoEmp(e)}</small></button></th>${cols.map(([k]) => celCert(e, k)).join('')}</tr>
      ${aberta ? `<tr class="cdet"><td colspan="${cols.length + 1}">${detEmpHtml(e, pode)}</td></tr>` : ''}</tbody>`;
  };
  return `<div class="card mgrd cgrd"><table class="mtab ctab">
    <colgroup><col>${cols.map(() => '<col class="cc-col">').join('')}</colgroup>
    <thead><tr><th class="mcol" scope="col">Empresa</th>${cols.map(([, nome, ab]) => `<th scope="col" title="${nome}"><span aria-hidden="true">${ab}</span><span class="sr">${nome}</span></th>`).join('')}</tr></thead>
    ${emps.map(linha).join('')}</table>
    <div class="mleg">Vermelho, vencida. Âmbar, vence em até ${AVISO_DIAS} dias. ✓ com validação anexada.</div></div>`;
}
function resumoEmp(e) {
  const nf = e.faltam.length, faltam = nf ? `, ${nf === 1 ? 'falta 1' : 'faltam ' + nf}` : '';
  if (e.st === 'sem') return e.abertos ? `Nenhuma certidão, ${plu(e.abertos, 'processo em aberto', 'processos em aberto')}` : 'Nenhuma certidão';
  if (e.st === 'vencida') return `<b class="cerr">${plu(e.nVenc, 'vencida', 'vencidas')}</b>${e.nVence ? `, ${plu(e.nVence, 'vence', 'vencem')} logo` : ''}${faltam}`;
  if (e.st === 'vence') return `<b class="cwarn">${esc(nomeTipo(e.prox))} ${quandoVence(e.prox)}</b>${faltam}`;
  if (e.st === 'falta') return `Falta: ${e.faltam.map(nomeCol).join(', ')}`;
  return e.prox ? `Próximo vencimento: ${dataDia(e.prox.validade)}` : '';
}
function celCert(e, k) {
  const lst = k === 'outra' ? e.outras : e.por.has(k) ? [e.por.get(k)] : [];
  if (!lst.length) {
    if (k === 'outra') return '<td></td>';
    const opc = !BASICAS.includes(k);
    return `<td><button class="cc falta${opc ? ' opc' : ''}" data-cemp="${esc(e.k)}" title="${nomeCol(k)}: ${opc ? 'não cadastrada (opcional)' : 'falta'}" aria-label="${esc(e.nome)}, ${nomeCol(k)}: ${opc ? 'não cadastrada, opcional' : 'falta'}"><small>${opc ? '–' : 'falta'}</small></button></td>`;
  }
  const c = lst.reduce((a, b) => (PIOR_ST[stCert(b)] < PIOR_ST[stCert(a)] || (stCert(b) === stCert(a) && b.validade < a.validade) ? b : a));
  const st = stCert(c), d = diasAte(c.validade);
  const marca = st === 'vencida' ? '!' : st === 'vence' ? (d === 0 ? 'H' : d) : ic('ok');
  const info = `${k === 'outra' ? esc(nomeTipo(c)) : nomeCol(k)}: ${ROT_ST[st].toLowerCase()}, válida até ${dataDia(c.validade)} (${quandoVence(c)})${lst.length > 1 ? `, ${lst.length} certidões` : ''}${c.validacao ? ', validada' : ''}`;
  return `<td><button class="cc ${st}${c.validacao ? ' val' : ''}" data-cemp="${esc(e.k)}" title="${info}" aria-label="${esc(e.nome)}, ${info}"><i>${marca}</i><small>${dataCurtaCert(c.validade)}</small></button></td>`;
}
const PIOR_ST = { vencida: 0, vence: 1, ok: 2 };
const dataCurtaCert = iso => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(2, 4)}`;
// Detalhe da empresa, aberto na própria grade
function detEmpHtml(e, pode) {
  const linkVal = c => c.validacao ? `<button class="lnk cval" data-cval="${c.id}">${ic('selo')}Ver validação</button>` : pode ? `<button class="lnk" data-canx="${c.id}">Anexar validação</button>` : '<span class="muted">· sem validação</span>';
  const renova = (k, c) => pode && (!c || stCert(c) !== 'ok') ? `<button class="lnk" data-cren="${k}">Renovar</button>` : '';
  const acoes = c => `<span class="ca">${c.arquivo ? `<button class="lnk" data-cver="${c.id}">PDF</button>` : ''}${pode ? `<button class="lnk" data-cedit="${c.id}">Editar</button><button class="lnk per" data-cdel="${c.id}">Excluir</button>` : ''}</span>`;
  const item = (k, c) => {
    if (!c) {
      const opc = !BASICAS.includes(k);
      return `<li class="${opc ? 'opc' : 'falta'}"><span class="cn">${nomeCol(k)}</span><span class="cv">${opc ? '<span class="muted">Não cadastrada (opcional)</span>' : '<span class="mst">Falta</span>'}</span><span class="ca">${opc ? '' : renova(k, null).replace('Renovar', 'Emitir')}</span></li>`;
    }
    const st = stCert(c);
    const ant = anteriores(c), aberto = cHist === chaveVig(c);
    return `<li class="${st}"><span class="cn">${esc(c.tipo === 'outra' ? nomeTipo(c) : nomeCol(k))}</span>
      <span class="cv"><span class="mst ${CLS_ST[st]}">${ROT_ST[st]}</span> até <b>${dataDia(c.validade)}</b> <span class="muted">· ${quandoVence(c)}${c.emissao ? `, emitida em ${dataDia(c.emissao)}` : ''}</span>
        <span class="cvl">${c.tipo === 'outra' ? '' : renova(k, c)}${linkVal(c)}${ant.length ? `<button class="lnk" data-chist="${esc(chaveVig(c))}" aria-expanded="${aberto}">${aberto ? 'Esconder anteriores' : `Ver anteriores (${ant.length})`}</button>` : ''}</span></span>
      ${acoes(c)}</li>` + (aberto ? ant.map(x => `<li class="ant"><span class="cn">Anterior</span>
      <span class="cv"><span class="mst">${diasAte(x.validade) < 0 ? 'Vencida' : 'Substituída'}</span> ${x.emissao ? `de ${dataDia(x.emissao)} ` : ''}até <b>${dataDia(x.validade)}</b> ${linkVal(x)}</span>
      ${acoes(x)}</li>`).join('') : '');
  };
  return `<div class="cdet-in" data-cdet="${esc(e.k)}">
    <div class="cdet-top"><div><span class="mst ${CLS_EMP[e.st]}">${ROT_EMP[e.st]}</span>${e.cnpj ? `<span class="muted"> CNPJ ${fmtCnpj(e.cnpj)}</span>` : ''}</div>
      <button class="fechar" data-cfechar aria-label="Fechar detalhe">${ic('x')}</button></div>
    <ul class="clist">${COLS_CERT.map(([k]) => item(k, e.por.get(k))).join('')}${e.outras.map(c => item('outra', c)).join('')}</ul>
    ${pode ? `<div class="acoes"><button class="btn cont peq" data-cnova="${esc(e.nome)}">${ic('mais')}Adicionar certidão desta empresa</button></div>` : ''}
  </div>`;
}
// Renovar: leva ao site do emissor com o CNPJ já copiado. A emissão é da pessoa: quase todos os sites têm captcha.
const RENOVAR = {
  fgts: { url: 'https://consulta-crf.caixa.gov.br/consulta-crf', dica: 'Aproveite e salve também o Histórico do Empregador: ele é a validação.' },
  federal: { url: 'https://servicos.receitafederal.gov.br/servico/certidoes/#/home/cnpj' },
  trabalhista: { url: 'https://cndt-certidao.tst.jus.br/inicio.faces' },
  estadual: { url: 'https://sistemas1.sefaz.ma.gov.br/certidoes/jsp/emissaoCertidaoNegativa/emissaoCertidaoNegativa.jsf', dica: 'Site da SEFAZ do Maranhão, opção "CPF/CNPJ". Empresa de outro estado: use o endereço que está no PDF atual.' },
  estadual_da: { url: 'https://sistemas1.sefaz.ma.gov.br/certidoes/jsp/emissaoCertidaoNegativa/emissaoCertidaoNegativa.jsf', dica: 'No Maranhão, a de dívida ativa fica no menu Certidões do portal da SEFAZ. Empresa de outro estado: use o endereço que está no PDF atual.' },
  municipal: { dica: 'A de Maracaçumé é pedida ao Setor Tributário. Nas outras cidades, use o endereço que está no PDF atual.' },
  municipal_da: { dica: 'A de Maracaçumé é pedida ao Setor Tributário. Nas outras cidades, use o endereço que está no PDF atual.' },
};
async function renovarCertidao(k, tipo) {
  const e = empresasCert().find(x => x.k === k), s = RENOVAR[tipo]; if (!e || !s) return;
  const texto = [e.nome, e.cnpj ? `CNPJ ${fmtCnpj(e.cnpj)}` : 'O CNPJ desta empresa não está no app.', s.dica].filter(Boolean).join('\n');
  const ok = [e.cnpj && 'Copiar CNPJ', s.url && (e.cnpj ? 'abrir o site' : 'Abrir o site')].filter(Boolean).join(' e ');
  if (!await confirmar(`${nomeCol(tipo)}: nova certidão`, texto, ok || 'Entendi')) return;
  let copiou = false;
  if (e.cnpj) try { await navigator.clipboard.writeText(e.cnpj); copiou = true; } catch { }
  if (s.url) window.open(s.url, '_blank', 'noopener');
  if (e.cnpj) toast(copiou ? `CNPJ copiado. Depois, ${pasta ? 'salve o PDF na pasta ligada' : 'use Adicionar, no alto'}.` : 'Não foi possível copiar o CNPJ. Copie do detalhe da empresa.', 4500);
}
// Certidões cadastradas sem a data de emissão: lê de novo os PDFs já guardados e completa as que trazem a data
const emissaoTentada = new Set(); let emissaoLendo = '';
const semEmissao = () => [...certidoes.values()].filter(c => !c.emissao && c.arquivo && !emissaoTentada.has(c.id));
function semEmissaoHtml(pode) {
  const n = semEmissao().length; if (!pode || (!n && !emissaoLendo)) return '';
  return `<div class="card cnota"><span>${emissaoLendo || `${plu(n, 'certidão está', 'certidões estão')} sem a data de emissão e ${n === 1 ? 'aparece' : 'aparecem'} com "?".`}</span>${emissaoLendo ? '' : '<button class="btn cont peq" data-cemi>Buscar a data nos PDFs</button>'}</div>`;
}
async function completarEmissao() {
  if (emissaoLendo) return;
  const porArq = new Map(); for (const c of semEmissao()) { if (!porArq.has(c.arquivo)) porArq.set(c.arquivo, []); porArq.get(c.arquivo).push(c); }
  const quem = usuario?.id; let i = 0, ok = 0, sem = 0, falhas = 0;
  try {
    for (const [arq, l] of porArq) {
      emissaoLendo = `Lendo os PDFs: ${++i} de ${porArq.size}…`; renderCertidoes();
      try {
        const { data, error } = await sb.storage.from('certidoes').download(arq); if (error) throw error;
        const achadas = certidoesDoPdf(await textosDoPdf(data));
        for (const c of l) {
          // só vale se a leitura confirma que é esta certidão: mesma validade e mesmo tipo (ou é a única do arquivo)
          const iguais = achadas.filter(a => a.validade === c.validade), r = iguais.find(a => a.tipo === c.tipo) || (achadas.length === 1 && iguais[0]);
          if (!r?.emissao || r.emissao > c.validade) { emissaoTentada.add(c.id); sem++; continue; }
          const u = await sb.from('certidoes').update({ emissao: r.emissao }).eq('id', c.id).select(); if (u.error || !u.data.length) throw u.error || new Error('sem permissão');
          certidoes.set(c.id, u.data[0]); ok++;
        }
      } catch (e) { console.warn('emissão', e); falhas += l.length; }
      if (usuario?.id !== quem) return;
    }
    toast(`${plu(ok, 'data de emissão preenchida', 'datas de emissão preenchidas')}${sem ? `. ${plu(sem, 'PDF não traz', 'PDFs não trazem')} a data em texto: use Editar` : ''}${falhas ? `. ${falhas} não abriram agora` : ''}.`, 6000);
  } finally { emissaoLendo = ''; idxCert = null; renderCertidoes(); }
}
// Em uma data: a certidão que valia naquele dia, contando o histórico. Sem a data de emissão no cadastro não dá para
// garantir que ela já existia no dia (aparece com "?").
function certNaData(lst, dia) {
  const valiam = lst.filter(c => c.validade >= dia && (!c.emissao || c.emissao <= dia)).sort((p, q) => !p.emissao - !q.emissao || q.validade.localeCompare(p.validade));
  if (valiam.length) return { c: valiam[0], st: valiam[0].emissao ? 'ok' : 'talvez' };
  const antes = lst.filter(c => c.validade < dia).sort((p, q) => q.validade.localeCompare(p.validade))[0], depois = lst.filter(c => c.emissao > dia).sort((p, q) => p.emissao.localeCompare(q.emissao))[0];
  return antes ? { c: antes, st: 'vencida' } : depois ? { c: depois, st: 'depois' } : { st: 'falta' };
}
function certNaDataHtml(emps) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(cData)) return '<div class="vazio">Escolha uma data.</div>';
  const por = new Map(); for (const c of certidoes.values()) { const k = norm(c.credor) + '|' + c.tipo; if (!por.has(k)) por.set(k, []); por.get(k).push(c); }
  const TXT = { ok: 'valia', talvez: 'talvez valesse: falta a data de emissão no cadastro', vencida: 'já estava vencida', depois: 'só foi emitida depois', falta: 'nenhuma no app' };
  const linhas = emps.map(e => ({ e, r: new Map(COLS_CERT.map(([k]) => [k, certNaData(por.get(e.k + '|' + k) || [], cData)])) })).sort((x, y) => x.e.nome.localeCompare(y.e.nome, 'pt-BR'));
  const cel = (e, k, r) => {
    const opc = !BASICAS.includes(k), info = `${nomeCol(k)}: ${TXT[r.st]}${r.c ? ` (${r.c.emissao ? `emitida em ${dataDia(r.c.emissao)}, ` : ''}válida até ${dataDia(r.c.validade)})` : ''}`;
    const cls = { ok: 'ok', talvez: 'vence', vencida: opc ? 'falta opc' : 'vencida', depois: 'falta' + (opc ? ' opc' : ''), falta: 'falta' + (opc ? ' opc' : '') }[r.st];
    const marca = r.st === 'ok' ? ic('ok') : r.st === 'talvez' ? '?' : r.st === 'vencida' && !opc ? '!' : '';
    return `<td><button class="cc ${cls}${r.c?.validacao && (r.st === 'ok' || r.st === 'talvez') ? ' val' : ''}" ${r.c?.arquivo && marca ? `data-cver="${r.c.id}"` : 'disabled'} title="${info}" aria-label="${esc(e.nome)}, ${info}">${marca ? `<i>${marca}</i><small>${dataCurtaCert(r.c.validade)}</small>` : ''}</button></td>`;
  };
  const resumo = r => { const n = st => BASICAS.filter(k => r.get(k).st === st).length, ok = n('ok'), tz = n('talvez'); return ok === BASICAS.length ? '<b class="cbom">As 5 básicas valiam</b>' : `${ok} de ${BASICAS.length} valiam${tz ? `, ${tz} sem data de emissão` : ''}`; };
  if (!pc && linhas.length) return linhas.map(({ e, r }) => {
    const l = COLS_CERT.map(([k]) => [k, r.get(k)]), nao = l.filter(([k, x]) => BASICAS.includes(k) && !['ok', 'talvez'].includes(x.st));
    return `<section class="cemp"><div class="cemp-top"><button class="cemp-nome" data-cemp-ag="${esc(e.k)}"><span>${esc(e.nome)}</span></button><small class="cres">${resumo(r)}</small>
      ${l.filter(([, x]) => ['ok', 'talvez'].includes(x.st)).map(([k, x]) => `<button class="cdia ${x.st}" ${x.c.arquivo ? `data-cver="${x.c.id}"` : 'disabled'}><b>${nomeCol(k)}</b><span>${x.st === 'talvez' ? 'sem data de emissão, ' : ''}até ${dataDia(x.c.validade)}</span></button>`).join('')}
      ${nao.map(([k, x]) => `<span class="cl ${x.st === 'vencida' ? 'vencida' : 'falta'}"><b>${nomeCol(k)}</b><span>${x.st === 'vencida' ? `já vencida (${dataDia(x.c.validade)})` : TXT[x.st]}</span></span>`).join('')}</div></section>`;
  }).join('');
  return linhas.length ? `<div class="card mgrd cgrd"><table class="mtab ctab"><colgroup><col>${COLS_CERT.map(() => '<col class="cc-col">').join('')}</colgroup>
    <thead><tr><th class="mcol" scope="col">Empresa</th>${COLS_CERT.map(([, nome, ab]) => `<th scope="col" title="${nome}"><span aria-hidden="true">${ab}</span><span class="sr">${nome}</span></th>`).join('')}</tr></thead>
    <tbody>${linhas.map(({ e, r }) => `<tr class="crow"><th scope="row"><button class="mnome" data-cemp-ag="${esc(e.k)}"><span>${esc(e.nome)}</span><small>${resumo(r)}</small></button></th>${COLS_CERT.map(([k]) => cel(e, k, r.get(k))).join('')}</tr>`).join('')}</tbody></table>
    <div class="mleg"><span><i class="cc ok">${ic('ok')}</i>Valia em ${dataDia(cData)}</span><span><i class="cc vence">?</i>Falta a data de emissão</span><span><i class="cc vencida">!</i>Já estava vencida</span><span><i class="cc falta"></i>Nenhuma no app para esse dia</span></div></div>`
    : '<div class="vazio">Nenhuma empresa com esse nome.</div>';
}
// Vencimentos: o que já venceu e o que vence nos próximos 60 dias, por faixa de urgência
function agendaCertHtml(vig) {
  const faixas = [['Vencidas', d => d < 0], [`Vencem em até ${AVISO_DIAS} dias`, d => d <= AVISO_DIAS], ['Vencem em até 30 dias', d => d <= 30], ['Vencem em até 60 dias', d => d <= 60]];
  const grupos = faixas.map(([t]) => ({ t, l: [] }));
  vig.slice().sort((a, b) => a.validade.localeCompare(b.validade) || a.credor.localeCompare(b.credor, 'pt-BR')).forEach(c => {
    const d = diasAte(c.validade), i = faixas.findIndex(([, f]) => f(d)); if (i >= 0) grupos[i].l.push(c);
  });
  const MES3 = iso => MESES[Number(iso.slice(5, 7)) - 1].slice(0, 3);
  const item = c => { const st = stCert(c); return `<button class="cag ${st}" data-cemp-ag="${esc(norm(c.credor))}">
    <span class="cdata"><b>${iso2d(c.validade)}</b><small>${MES3(c.validade)}</small></span>
    <span class="cinfo"><span>${esc(credorCadastrado(c.credor) || c.credor)}</span><small>${esc(nomeTipo(c))}</small></span>
    <span class="cq ${st}">${quandoVence(c)}</span></button>`; };
  const html = grupos.filter(g => g.l.length).map(g => `<section class="cfaixa"><h3>${g.t} <span class="muted">(${g.l.length})</span></h3><div class="card cagl">${g.l.map(item).join('')}</div></section>`).join('');
  return html || '<div class="vazio">Nenhuma certidão vence nos próximos 60 dias.</div>';
}
const iso2d = iso => iso.slice(8, 10);
const ROT_ST = { vencida: 'Vencida', vence: 'Vence logo', ok: 'Em dia' }, CLS_ST = { vencida: 'atrasada', vence: 'pendente', ok: 'chegou' };
const fmtCnpj = s => s.length === 14 ? s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5') : s.length === 11 ? s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4') : s;
function renderRevisao() {
  const box = $('cRev');
  if (!cFila.length) { box.innerHTML = ''; return; }
  // não redesenha o que está sendo digitado: só cartões novos ou que saíram
  const tem = new Set([...box.querySelectorAll('[data-ck]')].map(e => Number(e.dataset.ck)));
  const quer = cFila.map(it => it.k);
  if (quer.length === tem.size && quer.every(k => tem.has(k))) { atualizarTopoRev(); return; }
  box.innerHTML = `<div class="card crev-topo"><b id="cRevTit"></b><div class="row"><button class="btn" id="cSalvarTodas">Salvar todas</button><button class="btn sec" id="cDescartarTodas">Descartar todas</button></div></div>` +
    cFila.map(cartaoRev).join('');
  atualizarTopoRev();
}
function atualizarTopoRev() {
  const n = cFila.length;
  $('cRevTit').textContent = n === 1 ? (cFila[0].id ? 'Editar certidão' : 'Confira antes de salvar') : `Confira ${n} certidões antes de salvar`;
  $('cSalvarTodas').parentElement.hidden = n < 2;
}
function cartaoRev(it) {
  const id = s => `cf${it.k}_${s}`;
  const achou = it.credor && it.lido && norm(it.credor) !== norm(it.lido);
  return `<div class="card crev" data-ck="${it.k}">
    ${it.arq ? `<div class="crev-arq">${ic('doc')}${esc(it.arq.nome)}${it.pagina ? `, página ${it.pagina}` : ''}</div>` : ''}
    ${it.positiva ? `<div class="aviso">${ic('alerta')}${AVISO_POSITIVA} Confira antes de salvar.</div>` : ''}${it.aviso ? `<div class="aviso am">${esc(it.aviso)}</div>` : ''}
    <label for="${id('cred')}">Credor</label>
    <button type="button" class="campo-sel${it.credor ? '' : ' vazio'}" id="${id('cred')}" data-ccred aria-haspopup="dialog"><span>${esc(it.credor || 'Escolher credor…')}</span><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></button>
    ${it.lido && (!it.credor || achou) ? `<div class="dica-campo">No PDF: <b>${esc(it.lido)}</b>${!it.credor ? ` <button class="lnk" data-cusar>Usar este nome</button>` : ''}</div>` : ''}
    <div class="mgrade">
      <div><label for="${id('tipo')}">Tipo</label><select id="${id('tipo')}" data-cf="tipo">${Object.entries(TIPOS_CERT).map(([k, t]) => `<option value="${k}"${k === it.tipo ? ' selected' : ''}>${t}</option>`).join('')}</select></div>
      <div><label for="${id('val')}">Válida até</label><input type="date" id="${id('val')}" data-cf="validade" value="${it.validade}"></div>
      <div><label for="${id('emi')}">Emitida em</label><input type="date" id="${id('emi')}" data-cf="emissao" value="${it.emissao}"></div>
      <div><label for="${id('cnpj')}">CNPJ</label><input type="text" id="${id('cnpj')}" data-cf="cnpj" inputmode="numeric" value="${esc(it.cnpj ? fmtCnpj(it.cnpj) : '')}"></div>
    </div>
    <div data-cdesc ${it.tipo === 'outra' ? '' : 'hidden'}><label for="${id('desc')}">Qual certidão</label><input type="text" id="${id('desc')}" data-cf="descricao" maxlength="80" placeholder="ex.: Falência e concordata" value="${esc(it.descricao)}"></div>
    <div class="aviso" data-cerro role="alert">${esc(it.erro || '')}</div>
    <div class="row">
      <button class="btn" data-csalvar>Salvar</button>
      <button class="btn sec" data-cdescartar>${it.id ? 'Cancelar' : 'Descartar'}</button>
      ${it.arq || it.arquivo ? `<button class="btn sec" data-cverfila>Ver PDF</button>` : ''}
      ${it.id && certidoes.get(it.id)?.validacao ? `<button class="btn sec" data-canx="${it.id}">Trocar validação</button><button class="btn per" data-crmv="${it.id}">Remover validação</button>` : ''}
    </div>
  </div>`;
}
const itemFila = el => { const c = el.closest('[data-ck]'); return c && cFila.find(x => x.k === Number(c.dataset.ck)); };

/* ===================== Notificações no celular (Web Push) ===================== */
// Este aparelho se inscreve (push_inscrever) e diz o que quer receber; quem envia é a função
// "notify" do Supabase. No iPhone só funciona com o app instalado na Tela de Início (iOS 16.4+).
const AVISOS = {
  setor: { label: 'Processo chegou ao meu setor', dica: 'Quando outra pessoa manda um processo para o seu setor ou o devolve.' },
  mensal: { label: 'Mensalidades atrasadas', dica: 'Dias úteis, às 8h, se alguma mensalidade do mês passou do dia.', pode: () => podeMensais() },
  certidao: { label: 'Certidões vencendo', dica: 'Dias úteis, às 8h: 7 dias antes de vencer e de novo no dia.', pode: () => podeCertidoes() },
};
const avisosPossiveis = () => Object.keys(AVISOS).filter(k => !AVISOS[k].pode || AVISOS[k].pode());
function avisosEscolhidos() {
  const s = ls.get('avisos', null);
  return Array.isArray(s) ? avisosPossiveis().filter(k => s.includes(k)) : avisosPossiveis();
}
const pushSuportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ehIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const instalado = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
// 'semchave' | 'instalar' | 'naosuporta' | 'negado' | 'off' | 'on'
async function estadoPush() {
  if (!CFG.vapidPublicKey) return 'semchave';
  if (!pushSuportado()) return ehIOS() && !instalado() ? 'instalar' : 'naosuporta';
  if (Notification.permission === 'denied') return 'negado';
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ? 'on' : 'off';
}
const chaveBytes = b64 => {
  const t = b64.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), c => c.charCodeAt(0));
};
const mesmaChave = (buf, b64) => {
  if (!buf) return false;
  const a = new Uint8Array(buf), b = chaveBytes(b64);
  return a.length === b.length && a.every((x, i) => x === b[i]);
};
// Inscrição deste aparelho; refeita se a chave do servidor mudou.
async function inscricaoPush(criar) {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !mesmaChave(sub.options?.applicationServerKey, CFG.vapidPublicKey)) { await sub.unsubscribe(); sub = null; }
  if (!sub && criar) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: chaveBytes(CFG.vapidPublicKey) });
  return sub;
}
async function gravarInscricao(sub) {
  const { endpoint, keys } = sub.toJSON();
  const { error } = await sb.rpc('push_inscrever', { p_endpoint: endpoint, p_p256dh: keys.p256dh, p_auth: keys.auth, p_avisos: avisosEscolhidos() });
  if (error) throw error;
}
// Pede a permissão (tem de ser a primeira coisa depois do toque: nada de await antes) e liga o aparelho à conta.
function ativarPush() {
  return Notification.requestPermission().then(async perm => {
    if (perm !== 'granted') return perm === 'denied' ? 'negado' : 'off';
    ls.set('pushDesligado', false);
    await gravarInscricao(await inscricaoPush(true));
    return 'on';
  });
}
// Ao entrar no app e ao mudar as opções: confirma a inscrição no banco (se a pessoa não desligou).
async function sincronizarPush() {
  if (!CFG.vapidPublicKey || !pushSuportado() || Notification.permission !== 'granted' || ls.get('pushDesligado', false)) return;
  try { const sub = await inscricaoPush(true); if (sub) await gravarInscricao(sub); } catch (e) { console.warn('push', e); }
}
// Desliga neste aparelho. Sem conexão, o servidor descobre sozinho no próximo envio.
async function desativarPush() {
  if (!pushSuportado()) return;
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription(); if (!sub) return;
  try { await sb.rpc('push_cancelar', { p_endpoint: sub.endpoint }); } catch { }
  await sub.unsubscribe();
}
const TXT_PUSH = {
  semchave: 'As notificações ainda não foram configuradas no servidor (falta a chave no config.js).',
  instalar: 'No iPhone, as notificações só funcionam com o app instalado: no Safari, toque em Compartilhar → Adicionar à Tela de Início, e abra o app por lá.',
  naosuporta: 'Este navegador não recebe notificações.',
  negado: 'As notificações estão bloqueadas para este app. Libere nos Ajustes do aparelho (Notificações) e volte aqui.',
  off: 'Receba um aviso no aparelho, mesmo com o app fechado.',
  on: 'Ativadas neste aparelho.',
};
async function renderPush() {
  const st = await estadoPush().catch(() => 'naosuporta');
  $('pushEstado').textContent = TXT_PUSH[st];
  $('bPushAtivar').hidden = st !== 'off';
  $('bPushTeste').hidden = $('bPushDesativar').hidden = st !== 'on';
  const esc1 = avisosEscolhidos();
  $('pushAvisos').innerHTML = ['off', 'on'].includes(st) ? avisosPossiveis().map(k => `<label class="check aviso-op">
    <input type="checkbox" data-aviso="${k}" ${esc1.includes(k) ? 'checked' : ''}><span>${AVISOS[k].label}<small class="muted">${AVISOS[k].dica}</small></span></label>`).join('') : '';
}

/* ===================== Renderização: Ajustes ===================== */
function renderAjustes() {
  if (!usuario) return;
  renderCredores();
  const perf = meuPerfil();
  $('aEmail').textContent = `${usuario.email || ''}, ${perf.setor ? SETORES[perf.setor] : 'sem setor'}${perf.admin ? ', administrador' : ''}`;
  if (document.activeElement !== $('aNome')) $('aNome').value = perf.nome || '';
  $('boxAdmin').hidden = !perf.dono;
  renderEspera();
  $('boxModelo').hidden = !perf.admin;
  $('boxInstalar').hidden = !(ehIOS() && !instalado());
  renderPush();
  $('boxBackup').hidden = !podeLancar(); // importar cria processos, e só o Compras (ou o administrador) cria
  $('boxMensImp').hidden = !podeMensais();
  if (!perf.dono) return;
  // pendência: sem setor (só consulta) ou sem nome (vai preencher no primeiro acesso)
  const divs = p => p.divisoes || [];
  const pend = p => [!p.admin && divs(p).includes('pagamento') && !p.setor && 'Só consulta os processos: para mexer, precisa ser do Compras ou do Controle Interno.', !p.admin && divs(p).includes('tombamento') && !p.tomb_adm && !(p.tomb_uns || []).length && 'Em Tombamento, falta escolher as secretarias: toque em Mudar acesso.', !nomeValido(p.nome) && 'O nome é pedido no primeiro acesso.'].filter(Boolean);
  const nPend = [...perfis.values()].filter(p => !esperando(p) && pend(p).length).length;
  $('aPend').hidden = !nPend;
  $('aPend').textContent = `${nPend} pendência${nPend > 1 ? 's' : ''}`;
  $('aEquipe').innerHTML = [...perfis.values()].filter(p => !esperando(p)).sort((a, b) => !!b.dono - !!a.dono).map(p => { const pe = pend(p); return `<div class="pessoa${pe.length ? ' pend' : ''}">
    <div class="c"><b>${esc(p.nome || '(sem nome)')}</b><br><span class="muted">${esc(p.email || '')}</span><span class="res">${esc(resumoAcesso(p))}</span></div>
    ${p.dono ? '' : `<button class="btn sec peq" data-acesso="${p.id}" aria-label="Mudar acesso de ${esc(p.nome || p.email || 'pessoa')}">Mudar acesso</button>`}
    ${pe.length ? `<span class="pend-txt">${pe.join(' ')}</span>` : ''}
  </div>`; }).join('');
}
// ---- Acesso das pessoas: só o dono vê e muda (o banco confere)
const esperando = p => !p.dono && !p.admin && !(p.divisoes || []).length;
function resumoAcesso(p) {
  if (p.dono) return 'Dono do app, acesso total';
  if (p.admin) return 'Administrador do app, abre tudo';
  const d = p.divisoes || [], n = (p.tomb_uns || []).length;
  return [d.includes('pagamento') && (p.setor ? SETORES[p.setor] : 'Compras e Controle Interno (só consulta)'), d.includes('contabilidade') && `Contratos (${{ cpl: 'CPL', contabilidade: 'Contabilidade' }[p.cont_papel] || 'só consulta'})`,
    d.includes('tombamento') && `Tombamento (${p.tomb_adm ? 'administrador' : n === 1 ? '1 secretaria' : n + ' secretarias'})`].filter(Boolean).join(', ');
}
function renderEspera() {
  const L = souDono() ? [...perfis.values()].filter(esperando) : [];
  $('navAj').textContent = L.length || ''; $('navAj').hidden = !L.length;
  $('boxEspera').hidden = !L.length; $('esQtd').textContent = L.length;
  $('esLista').innerHTML = L.map(p => `<div class="pessoa"><div class="c"><b>${esc(p.nome || p.email || 'Conta nova')}</b><br><span class="muted">${esc(p.nome ? p.email || '' : 'Ainda não entrou no app')}</span></div>
    <button class="btn peq" data-acesso="${p.id}" aria-label="Liberar acesso de ${esc(p.nome || p.email || 'pessoa')}">Liberar acesso</button></div>`).join('');
}
let acId = null; // pessoa aberta na janela de acesso
async function abrirAcesso(id) {
  const p = perfis.get(id); if (!p || p.dono || !souDono()) return;
  acId = id; const d = p.divisoes || [], novo = esperando(p);
  $('acTit').textContent = novo ? 'Liberar acesso' : 'Mudar acesso'; $('acOk').textContent = novo ? 'Liberar' : 'Salvar'; $('acTirar').hidden = novo;
  $('acQuem').textContent = [p.nome, p.email].filter(Boolean).join(', ');
  $('acSetor').innerHTML = '<option value="">As duas, só consulta</option>' + Object.entries(SETORES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('');
  $('acSetor').value = p.setor || ''; $('acPag').checked = d.includes('pagamento'); $('acCon').checked = d.includes('contabilidade'); $('acConPapel').value = p.cont_papel || ''; $('acTom').checked = d.includes('tombamento');
  $('acPerfil').value = p.tomb_adm ? 'adm' : 'usu'; $('acErro').textContent = ''; $('acOk').disabled = true; // até a lista de secretarias chegar
  $('acUns').innerHTML = '<p class="muted">Carregando…</p>'; estadoAcesso(); $('acesso').classList.add('on'); $('acX').focus();
  let r; try { r = await sb.from('tomb_unidades').select('*'); } catch (e) { r = { error: e }; }
  if (acId !== id) return;
  $('acUns').dataset.ok = r.error ? '' : '1'; // sem a lista, salvar não mexe nas secretarias
  $('acUns').innerHTML = r.error ? '<p class="muted">Não foi possível carregar as secretarias. O resto pode ser salvo; feche e abra de novo para escolher.</p>'
    : r.data.length ? r.data.sort((a, b) => a.d.nome.localeCompare(b.d.nome)).map(u => `<label class="check"><input type="checkbox" value="${esc(u.id)}" ${(p.tomb_uns || []).includes(u.id) ? 'checked' : ''}> <span>${esc((u.d.sigla ? u.d.sigla + ', ' : '') + u.d.nome)}</span></label>`).join('')
      : '<p class="muted">Nenhuma secretaria cadastrada. Cadastre em Tombamento, Configuração, e depois volte aqui.</p>';
  $('acOk').disabled = false;
}
function estadoAcesso() {
  $('acPagSub').hidden = !$('acPag').checked; $('acConSub').hidden = !$('acCon').checked; $('acTomSub').hidden = !$('acTom').checked; $('acUnsBox').hidden = $('acPerfil').value === 'adm';
}
function fecharAcesso() { acId = null; $('acesso').classList.remove('on'); }
async function gravarAcesso(id, campos, aviso) {
  const { data, error } = await sb.from('perfis').update(campos).eq('id', id).select();
  if (error || !data.length) { $('acErro').textContent = 'Não foi salvo: ' + (error ? msgErro(error) : 'sem permissão.'); return; }
  perfis.set(id, data[0]); if (acId === id) fecharAcesso(); render(); renderAjustes(); toast(aviso);
}
// O app não cria administradores: o único é o dono (quem já fosse deixa de ser ao salvar)
async function salvarAcesso() {
  const id = acId, p = perfis.get(id); if (!p || $('acOk').disabled) return;
  const pag = $('acPag').checked, tom = $('acTom').checked, quem = p.nome || p.email || 'esta pessoa', novo = esperando(p);
  const divisoes = [pag && 'pagamento', $('acCon').checked && 'contabilidade', tom && 'tombamento'].filter(Boolean);
  if (!divisoes.length) { $('acErro').textContent = novo ? 'Marque pelo menos uma divisão.' : 'Marque pelo menos uma divisão ou toque em "Tirar todo o acesso".'; return; }
  const tadm = tom && $('acPerfil').value === 'adm', campos = { divisoes, admin: false, setor: pag ? $('acSetor').value || null : null, tomb_adm: tadm, cont_papel: $('acCon').checked ? $('acConPapel').value || null : null };
  if (!tom || tadm) campos.tomb_uns = []; else if ($('acUns').dataset.ok) campos.tomb_uns = [...$('acUns').querySelectorAll(':checked')].map(x => x.value);
  $('acOk').disabled = true;
  try { await gravarAcesso(id, campos, novo ? `Acesso liberado para ${quem}.` : 'Acesso atualizado.'); } catch (e) { $('acErro').textContent = 'Não foi salvo: ' + msgErro(e); } finally { $('acOk').disabled = false; }
}
async function tirarAcesso() {
  const id = acId, p = perfis.get(id); if (!p) return;
  if (!await confirmar('Tirar todo o acesso?', `${p.nome || p.email} deixa de abrir o app na hora e volta para a tela de espera. O que já registrou continua guardado.`, 'Tirar acesso', true)) return;
  await gravarAcesso(id, { divisoes: [], admin: false, setor: null, tomb_adm: false, tomb_uns: [], cont_papel: null }, 'Acesso retirado.').catch(e => { $('acErro').textContent = 'Não foi salvo: ' + msgErro(e); });
}

/* ===================== Credores (nomes padronizados) ===================== */
// Mesma regra da leitura no servidor: igual = mesmo nome sem acentos, LTDA/ME/EPP/EIRELI/S.A., espaços e pontuação.
function distancia(a, b) {
  let ant = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const atual = [i];
    for (let j = 1; j <= b.length; j++) atual[j] = Math.min(ant[j] + 1, atual[j - 1] + 1, ant[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    ant = atual;
  }
  return ant[b.length];
}
// Nome cadastrado com a mesma grafia "limpa" (ou null)
function credorCadastrado(nome) {
  const n = norm(nome); if (!n) return null;
  for (const c of credores.values()) if (norm(c.nome) === n) return c.nome;
  return null;
}
// Nome cadastrado parecido, que pode ser o mesmo credor escrito diferente (ou null)
function credorParecido(nome) {
  const n = norm(nome); if (n.length < 4) return null;
  let melhor = null, nota = 0;
  for (const c of credores.values()) {
    const m = norm(c.nome); if (!m) continue;
    const r = 1 - distancia(m, n) / Math.max(m.length, n.length);
    if (r > nota) { nota = r; melhor = c.nome; }
  }
  return nota >= 0.75 ? melhor : null;
}
function atualizarListaCredores() {
  $('listaCredores').innerHTML = [...credores.values()].map(c => `<option value="${esc(c.nome)}">`).join('');
  if (editId) dicaCredor();
  if (abaAtual === 'ajustes') renderCredores();
  renderSeletorCredor();
}
// Abaixo do campo Credor: avisa se o nome já existe escrito de outro jeito, ou se é parecido com um cadastrado
function dicaCredor() {
  const box = $('edCredorDica'), v = $('e_credor').value.trim();
  if (!v || ehDiarias(v) || $('e_credor').disabled || !credores.size) { box.hidden = true; return; }
  const cad = credorCadastrado(v);
  if (cad) {
    box.hidden = cad === v;
    box.innerHTML = `Cadastrado como <b>${esc(cad)}</b>: será salvo assim.`;
    return;
  }
  const p = credorParecido(v);
  box.innerHTML = p ? `Parecido com <b>${esc(p)}</b>, já cadastrado. <button type="button" class="link" data-usar="${esc(p)}">Usar este nome</button>`
    : 'Credor novo: entra na lista de credores ao salvar.';
  box.hidden = false;
}
// Ajustes → Credores cadastrados
function renderCredores() {
  if (!usuario) return;
  const q = norm($('crBusca').value), adm = souAdmin();
  const uso = new Map();
  for (const p of processos.values()) { const k = norm(p.credor); if (k) uso.set(k, (uso.get(k) || 0) + 1); }
  const lista = [...credores.values()].filter(c => !q || norm(c.nome).includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  $('cTotal').textContent = `${credores.size} nome${credores.size === 1 ? '' : 's'}`;
  $('crLista').innerHTML = lista.slice(0, 60).map(c => {
    const n = uso.get(norm(c.nome)) || 0;
    return `<div class="credor"><div class="c"><b>${esc(c.nome)}</b><br><span class="muted">${n} processo${n === 1 ? '' : 's'}</span></div>
      ${adm ? `<button class="btn sec peq" data-crren="${c.id}">Renomear</button><button class="btn per peq" data-crdel="${c.id}" aria-label="Remover ${esc(c.nome)} da lista">Remover</button>` : ''}</div>`;
  }).join('') +
    (lista.length > 60 ? `<p class="muted">Mostrando 60 de ${lista.length}. Use a busca.</p>` : '') +
    (!lista.length ? `<p class="muted">${credores.size ? 'Nenhum credor com esse nome.' : 'Nenhum credor cadastrado ainda.'}</p>` : '');
}

/* ===================== Seletor de credores (escolher, cadastrar, renomear, excluir) ===================== */
// Lista cadastrada numa janela com busca. Compras e administrador cadastram; só o administrador renomeia e exclui (mesma regra do banco).
let csAoEscolher = null, csAtual = '';
function abrirSeletorCredor(atual, aoEscolher) {
  csAoEscolher = aoEscolher; csAtual = atual || '';
  $('csBusca').value = ''; $('csErro').textContent = '';
  $('credSel').classList.add('on'); renderSeletorCredor();
  $('csLista').scrollTop = 0;
  if (pc) setTimeout(() => $('csBusca').focus(), 50); // no iPhone não abre o teclado sozinho
}
function fecharSeletorCredor() { csAoEscolher = null; $('credSel').classList.remove('on'); }
function renderSeletorCredor() {
  if (!csAoEscolher) return;
  const txt = $('csBusca').value.trim().replace(/\s+/g, ' '), q = norm(txt), adm = souAdmin();
  const uso = new Map();
  for (const p of processos.values()) { const k = norm(p.credor); if (k) uso.set(k, (uso.get(k) || 0) + 1); }
  const lista = [...credores.values()].filter(c => !q || norm(c.nome).includes(q)).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
  const existe = !!q && [...credores.values()].some(c => norm(c.nome) === q);
  $('csNovo').innerHTML = txt && q && !existe && podeLancar() ? `<button class="btn" data-csnovo>${ic('mais')}Cadastrar "${esc(txt)}"</button>` : '';
  $('csLista').innerHTML = lista.slice(0, 100).map(c => {
    const n = uso.get(norm(c.nome)) || 0;
    return `<div class="cs-item${csAtual && norm(c.nome) === norm(csAtual) ? ' on' : ''}">
      <button class="cs-nome" data-csesc="${c.id}"><b>${esc(c.nome)}</b><span class="muted">${n} processo${n === 1 ? '' : 's'}</span></button>
      ${adm ? `<button class="btn sec peq" data-csren="${c.id}" aria-label="Renomear ${esc(c.nome)}">Editar</button><button class="btn per peq" data-csdel="${c.id}" aria-label="Excluir ${esc(c.nome)}">Excluir</button>` : ''}
    </div>`;
  }).join('') +
    (lista.length > 100 ? `<p class="muted">Mostrando 100 de ${lista.length}. Use a busca.</p>` : '') +
    (!lista.length ? `<p class="muted">${credores.size ? 'Nenhum credor com esse nome.' : 'Nenhum credor cadastrado ainda.'}${txt && !podeLancar() ? ' Só o Compras e o administrador cadastram credores.' : ''}</p>` : '');
}
function escolherCredor(nome) { const f = csAoEscolher; fecharSeletorCredor(); if (f) f(nome); }
async function cadastrarCredor() {
  const txt = $('csBusca').value.trim().replace(/\s+/g, ' ');
  const { data, error } = await sb.rpc('criar_credor', { p_nome: txt });
  if (error) { $('csErro').textContent = msgErro(error); return; }
  credores.set(data.id, data); atualizarListaCredores();
  toast(data.nome === txt ? 'Credor cadastrado.' : `Já estava cadastrado como ${data.nome}.`, 3500);
  escolherCredor(data.nome);
}
// Credor do formulário de mensalidade
function definirCredorForm(nome) {
  $('f_credor').value = nome || '';
  $('f_credorTxt').textContent = nome || 'Escolher credor…';
  $('f_credorBtn').classList.toggle('vazio', !nome);
  sugerirContratos();
}

/* ===================== Mensalidades (processos que chegam todo mês) ===================== */
// Cada mensalidade é um credor + nº do contrato. A do mês "chegou" quando entra no mês um processo desse credor
// com esse contrato no Referente (ou o processo foi vinculado à mão). Mesmas permissões do banco: Compras e administrador alteram.
const podeMensais = () => souAdmin() || meuSetor() === 'compras';
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const mesAtual = () => hojeISO().slice(0, 7);                          // 'aaaa-mm'
const mesDe = d => d ? String(d).slice(0, 7) : null;                  // date do banco 'aaaa-mm-dd' → 'aaaa-mm'
const mesLocal = ts => { const d = new Date(ts); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const somaMes = (m, n) => { const [a, b] = m.split('-').map(Number); const d = new Date(a, b - 1 + n, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };
const nomeMes = m => { const [a, b] = m.split('-').map(Number); return `${MESES[b - 1]} de ${a}`; };
const chaveMes = (id, mes) => id + '|' + mesDe(mes);
const normMensal = m => ({ ...m, valor: n2(m.valor) });
const ativaEm = (m, mes) => mesDe(m.inicio) <= mes && (!m.fim || mes <= mesDe(m.fim));
// Nº do contrato comparável, palavra por palavra: "Nº 050/2023-FMUS" → " n 50 2023 fmus " (sem acentos nem zeros à esquerda)
const tokContrato = s => ' ' + semAcento(s).toLowerCase()
  .replace(/\d+/g, d => ' ' + d.replace(/^0+(?=\d)/, '') + ' ').replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
// O número só vale se não for de outro documento: em "NF 10/2026 do contrato 25/2026", 10/2026 é a nota, não o contrato
const RX_NAO_CONTRATO = /^(nf|nfe|nfse|nota|fiscal|fatura|empenho|ne|processo|proc|oficio|of|ordem|memorando|memo|parcela|medicao)$/;
const RX_LIGACAO = /^(n|no|numero|nro|do|da|de)$/;
function contratoBate(ref, contrato) {
  const t = tokContrato(contrato); if (!t.trim()) return true;
  const r = tokContrato(ref);
  for (let i = r.indexOf(t); i >= 0; i = r.indexOf(t, i + 1)) {
    const antes = r.slice(0, i).split(' ').filter(w => w && !RX_LIGACAO.test(w));
    if (!RX_NAO_CONTRATO.test(antes[antes.length - 1] || '')) return true;
  }
  return false;
}
const mesmoCredor = (m, p) => !p.diarias && p.credor !== 'Diárias' && p.leitura === 'ok' && !!norm(p.credor) && norm(p.credor) === norm(m.credor);
// Processos vinculados à mão a um mês: não contam no mês em que entraram
function vinculados() { const s = new Set(); for (const x of mensaisMeses.values()) if (x.processo_id) s.add(x.processo_id); return s; }

// Mês do processo: o da data de recebimento; sem ela, o do lançamento no app
const mesDoProc = p => p.data_recebimento ? mesDe(p.data_recebimento) : mesLocal(p.criado_em);
const diaLocal = ts => { const d = new Date(ts); return `${mesLocal(ts)}-${String(d.getDate()).padStart(2, '0')}`; };
const diaDoProc = p => p.data_recebimento || diaLocal(p.criado_em);
// Processo que chegou no mês para cada mensalidade (mesma regra de mensais_atrasadas no banco):
// as de contrato mais específico escolhem primeiro e cada processo conta para uma só mensalidade.
// Guardado só até o fim da tarefa atual (os dados não mudam no meio de um desenho da tela).
const cacheMes = new Map();
const mensaisDoMes = mes => [...mensais.values()].filter(m => { const ex = mensaisMeses.get(chaveMes(m.id, mes)); return ativaEm(m, mes) && (!ex || ex.solicitada); })
  .sort((a, b) => (!tokContrato(a.contrato).trim() - !tokContrato(b.contrato).trim()) || tokContrato(b.contrato).length - tokContrato(a.contrato).length || a.id - b.id);
function chegadasDoMes(mes) {
  if (cacheMes.has(mes)) return cacheMes.get(mes);
  if (!cacheMes.size) queueMicrotask(() => cacheMes.clear());
  const vinc = vinculados(), porCredor = new Map();
  for (const q of processos.values()) {
    if (vinc.has(q.id) || q.diarias || q.credor === 'Diárias' || q.leitura !== 'ok' || mesDoProc(q) !== mes) continue;
    const n = norm(q.credor); if (!n) continue;
    if (!porCredor.has(n)) porCredor.set(n, []); porCredor.get(n).push(q);
  }
  for (const l of porCredor.values()) l.sort((a, b) => diaDoProc(a).localeCompare(diaDoProc(b)) || a.criado_em.localeCompare(b.criado_em));
  // a solicitada continua esperando o processo do mês; dispensada e vinculada à mão não
  const ordem = mensaisDoMes(mes), usados = new Set(), res = new Map();
  for (const m of ordem) {
    const p = (porCredor.get(norm(m.credor)) || []).find(q => !usados.has(q.id) && contratoBate(q.referente, m.contrato));
    if (p) { usados.add(p.id); res.set(m.id, p); }
  }
  cacheMes.set(mes, res); return res;
}
function situacaoMensal(m, mes) {
  const ex = mensaisMeses.get(chaveMes(m.id, mes));
  if (ex?.dispensada) return { st: 'dispensada', ex };
  if (ex?.processo_id && processos.get(ex.processo_id)) return { st: 'chegou', p: processos.get(ex.processo_id), ex };
  const p = chegadasDoMes(mes).get(m.id);
  if (p) return { st: 'chegou', p };
  const [a, b] = mes.split('-').map(Number);
  // sem dia limite definido: nunca fica atrasada (fica pendente até chegar)
  const limite = m.dia ? `${mes}-${String(Math.min(m.dia, new Date(a, b, 0).getDate())).padStart(2, '0')}` : null;
  const hj = hojeISO(), dias = limite ? Math.round((new Date(hj) - new Date(limite)) / 864e5) : 0;
  // Fatura pedida à empresa: não conta como atrasada (já foi cobrada), mas o detalhe mostra se passou do dia
  if (ex?.solicitada) return { st: 'solicitada', ex, limite, venceu: !!limite && hj > limite, dias };
  if (mes > mesAtual()) return { st: 'futura', limite };
  return limite && hj > limite ? { st: 'atrasada', limite, dias: Math.round((new Date(hj) - new Date(limite)) / 864e5) } : { st: 'pendente', limite };
}
function faltasNoMes(mes) {
  let n = 0; for (const m of mensais.values()) if (ativaEm(m, mes) && situacaoMensal(m, mes).st === 'atrasada') n++;
  return n;
}
const atrasadasAgora = () => umaVez('atrasadas', () => faltasNoMes(mesAtual()));

let mMes = mesAtual();   // último mês da grade
let mFormId;             // undefined = formulário fechado, null = nova, número = editando
let mSel = null;         // célula aberta no detalhe: { id, mes }
let mVinc = false;       // escolha de processo aberta no detalhe
let mVincSel = '';       // processo já escolhido na lista (continua escolhido quando a tela se atualiza)
let mRecolhidos = new Set(ls.get('mRecolhidos', [])); // credores (norm) com a lista de contratos recolhida
const guardarRecolhidos = () => ls.set('mRecolhidos', [...mRecolhidos]);
// Resumo de um mês para o credor recolhido: a pior situação manda na cor
const PLUR_MST = { chegou: 'Chegaram', pendente: 'Pendentes', atrasada: 'Atrasadas', solicitada: 'Solicitadas', futura: 'A vencer', dispensada: 'Dispensadas' };
const PIOR_MST = ['atrasada', 'pendente', 'solicitada', 'futura', 'chegou', 'dispensada'];
const ROT_MST = { chegou: 'Chegou', pendente: 'Pendente', atrasada: 'Atrasada', solicitada: 'Solicitada', futura: 'A vencer', dispensada: 'Dispensada' };
const abrevMes = m => MESES[Number(m.slice(5)) - 1].slice(0, 3).replace(/^./, c => c.toUpperCase());
const nMesesGrade = () => pc ? 12 : 2; // celular: mês atual e o anterior
const mesesDaGrade = () => { const n = nMesesGrade(), l = []; for (let i = n - 1; i >= 0; i--) l.push(somaMes(mMes, -i)); return l; };
const valorDifere = (m, p) => m.valor != null && Math.abs(montante(p) - m.valor) > 0.009;

function renderMensais() {
  if (!usuario) return;
  const pode = podeMensais(), nAtras = atrasadasAgora(), hoje = mesAtual(), meses = mesesDaGrade();
  $('navMensais').textContent = nAtras || ''; $('navMensais').hidden = !nAtras;
  const [ini, fim] = [meses[0], meses[meses.length - 1]];
  $('mMes').textContent = ini.slice(0, 4) === fim.slice(0, 4) ? `${abrevMes(ini)} – ${abrevMes(fim)} de ${fim.slice(0, 4)}`
    : `${abrevMes(ini)} de ${ini.slice(0, 4)} – ${abrevMes(fim)} de ${fim.slice(0, 4)}`;
  $('mProx').disabled = mMes >= somaMes(hoje, 1);
  $('mHoje').hidden = mMes === hoje;
  $('bNovaMensal').hidden = !pode || mFormId !== undefined;
  $('mForm').hidden = mFormId === undefined; renderAcao();
  // Resumo: só o mês atual, em números
  const cont = {}; for (const m of mensais.values()) if (ativaEm(m, hoje)) { const st = situacaoMensal(m, hoje).st; cont[st] = (cont[st] || 0) + 1; }
  const partes = [['atrasada', 'atrasada', 'atrasadas'], ['pendente', 'pendente', 'pendentes'], ['solicitada', 'solicitada', 'solicitadas'], ['chegou', 'chegou', 'chegaram'], ['dispensada', 'dispensada', 'dispensadas']]
    .filter(([k]) => cont[k]).map(([k, um, vs]) => `<span class="mst ${k}">${cont[k]} ${cont[k] === 1 ? um : vs}</span>`);
  const faltas = []; // atrasadas em meses que ficaram fora da grade
  for (let i = 1; i <= 12; i++) { const mm = somaMes(hoje, -i), n = faltasNoMes(mm); if (n && mm < ini) faltas.push(`<a href="#" data-mes="${mm}">${nomeMes(mm)} (${n})</a>`); }
  porHtml($('mResumo'), (partes.length ? `<div class="mcont"><span class="muted">${nomeMes(hoje).replace(/ de \d+$/, '').replace(/^./, c => c.toUpperCase())}:</span>${partes.join('')}</div>` : '') +
    (faltas.length ? `<div class="mfaltas">Também não chegaram: ${faltas.join(', ')}</div>` : ''));
  if (editId) renderEdMensal(); // mensalidade criada/alterada: atualiza o quadro do editor aberto
  // Uma linha por mensalidade, agrupadas por credor (credor com vários contratos aparece uma vez só).
  // Atrasadas primeiro: dentro do grupo e entre os grupos.
  const atras = l => l.sts.some(s => s?.st === 'atrasada');
  const grupos = new Map();
  for (const m of mensais.values()) {
    if (!meses.some(mm => ativaEm(m, mm))) continue;
    const k = norm(m.credor); if (!grupos.has(k)) grupos.set(k, { credor: m.credor, linhas: [] });
    grupos.get(k).linhas.push({ m, sts: meses.map(mm => ativaEm(m, mm) ? situacaoMensal(m, mm) : null) });
  }
  const lg = [...grupos.values()];
  lg.forEach(g => { g.linhas.sort((x, y) => (!atras(x) - !atras(y)) || x.m.contrato.localeCompare(y.m.contrato, 'pt-BR', { numeric: true })); g.atras = g.linhas.filter(atras).length; });
  lg.sort((x, y) => (!x.atras - !y.atras) || x.credor.localeCompare(y.credor, 'pt-BR'));
  // aberto, a não ser que tenha sido recolhido; a célula escolhida no detalhe mantém o grupo aberto
  lg.forEach(g => { g.k = norm(g.credor); g.aberto = !mRecolhidos.has(g.k) || g.linhas.some(l => mSel && l.m.id === mSel.id); });
  const multi = lg.filter(g => g.linhas.length > 1), todosAbertos = multi.every(g => g.aberto);
  const linhas = lg.flatMap(g => g.linhas);
  const contratoTxt = m => m.contrato ? 'Contrato ' + esc(m.contrato) : 'Qualquer contrato';
  const linhaHtml = ({ m, sts }, sub) => `<tr><th scope="row"><button class="mnome${sub ? ' sub' : ''}" data-mlin="${m.id}">${sub
      ? `<span>${contratoTxt(m)}</span>${m.descricao ? `<small>${esc(m.descricao)}</small>` : ''}`
      : `<span>${esc(m.credor)}</span><small>${contratoTxt(m)}${m.descricao ? ', ' + esc(m.descricao) : ''}</small>`}</button></th>${sts.map((s, i) => celulaMensal(m, meses[i], s)).join('')}</tr>`;
  const resumoCel = (g, i) => {
    const sts = g.linhas.map(l => l.sts[i]).filter(Boolean); if (!sts.length) return '<td></td>';
    const n = {}; sts.forEach(s => n[s.st] = (n[s.st] || 0) + 1);
    const pior = PIOR_MST.find(k => n[k]);
    const txt = PIOR_MST.filter(k => n[k]).map(k => `${n[k]} ${(n[k] === 1 ? ROT_MST : PLUR_MST)[k].toLowerCase()}`).join(', ');
    const marca = pior === 'atrasada' ? n.atrasada : pior === 'chegou' ? ic('ok') : pior === 'solicitada' ? ic('solicitada') : pior === 'dispensada' ? '–' : '';
    return `<td><button class="mc ${pior}" data-mtog="${g.k}" aria-label="${esc(g.credor)}, ${nomeMes(meses[i])}: ${txt}. Expandir" title="${nomeMes(meses[i])}: ${txt}">${marca}</button></td>`;
  };
  const togHtml = (g, aberto) => `<button class="mtog" data-mtog="${g.k}" aria-expanded="${aberto}" aria-label="${aberto ? 'Recolher' : 'Expandir'} os contratos de ${esc(g.credor)}">${ic('abaixo')}<span><span class="mtn">${esc(g.credor)}</span><small>${g.linhas.length} contratos${g.atras ? `, <b>${g.atras} com atraso</b>` : ''}</small></span></button>`;
  const grupoHtml = g => g.linhas.length === 1 ? `<tbody>${linhaHtml(g.linhas[0], false)}</tbody>`
    : !g.aberto ? `<tbody class="mg rec"><tr class="mrec"><th scope="row">${togHtml(g, false)}</th>${meses.map((_, i) => resumoCel(g, i)).join('')}</tr></tbody>`
    : `<tbody class="mg"><tr class="mgrp"><th colspan="${meses.length + 1}" scope="rowgroup"><div class="mgtit">${togHtml(g, true)}${pode ? `<button class="btn cont peq" data-mnovo="${g.linhas[0].m.id}" aria-label="Novo contrato de ${esc(g.credor)}">${ic('mais')}Contrato</button>` : ''}</div></th></tr>${g.linhas.map(l => linhaHtml(l, true)).join('')}</tbody>`;
  if (mSel && !(mensais.get(mSel.id) && ativaEm(mensais.get(mSel.id), mSel.mes))) { mSel = null; mVinc = false; }
  porHtml($('mLista'), linhas.length ? `<div class="card mgrd">${multi.length ? `<div class="mtodos"><button class="btn sec peq" data-mtodos="${todosAbertos ? 'rec' : 'exp'}">${ic('abaixo')}${todosAbertos ? 'Recolher todas as empresas' : 'Expandir todas as empresas'}</button></div>` : ''}<table class="mtab">
    <colgroup><col>${meses.map(() => '<col class="mm">').join('')}</colgroup>
    <thead><tr><th class="mcol" scope="col">Credor</th>${meses.map((mm, i) => `<th scope="col"${mm === hoje ? ' class="hoje"' : ''}>${abrevMes(mm)}${i === 0 || mm.endsWith('-01') ? `<small>${mm.slice(2, 4)}</small>` : ''}</th>`).join('')}</tr></thead>
    ${lg.map(grupoHtml).join('')}</table>
    <div class="mleg"><span><i class="mc chegou">${ic('ok')}</i>Chegou</span><span><i class="mc chegou dif">${ic('ok')}</i>Valor diferente</span><span><i class="mc pendente"></i>Pendente</span><span><i class="mc atrasada">!</i>Atrasada</span><span><i class="mc solicitada">${ic('solicitada')}</i>Solicitada</span><span><i class="mc dispensada">–</i>Dispensada</span><span><i class="mc futura"></i>A vencer</span></div></div>`
    : semCarga() || `<div class="vazio">${mensais.size ? 'Nenhuma mensalidade nestes meses.' : 'Nenhuma mensalidade cadastrada.' + (pode ? `<br>${pc ? 'Clique' : 'Toque'} em <b>Nova mensalidade</b> para cadastrar um credor que manda processo todo mês.` : '')}</div>`);
  renderDetMensal();
}
function celulaMensal(m, mes, s) {
  if (!s) return '<td></td>';
  const dif = s.st === 'chegou' && valorDifere(m, s.p);
  const marca = s.st === 'chegou' ? ic('ok') : s.st === 'atrasada' ? '!' : s.st === 'solicitada' ? ic('solicitada') : s.st === 'dispensada' ? '–' : '';
  const sel = mSel && mSel.id === m.id && mSel.mes === mes;
  return `<td><button class="mc ${s.st}${dif ? ' dif' : ''}${sel ? ' sel' : ''}" data-mcel="${m.id}|${mes}" aria-pressed="${!!sel}"
    aria-label="${esc(m.credor)}, ${nomeMes(mes)}: ${ROT_MST[s.st]}${dif ? ', valor diferente' : ''}" title="${nomeMes(mes)}: ${ROT_MST[s.st]}${dif ? ' (valor diferente)' : ''}">${marca}</button></td>`;
}
// Detalhe da célula escolhida: situação do mês e as ações
function renderDetMensal() {
  const el = $('mDet'), m = mSel && mensais.get(mSel.id);
  if (!m) { el.hidden = true; porHtml(el, ''); return; }
  const pode = podeMensais(), mes = mSel.mes, s = situacaoMensal(m, mes);
  let st, acoes = '';
  if (s.st === 'chegou') {
    const p = s.p;
    st = `<div class="d"><span class="mst chegou">Chegou</span> em ${p.data_recebimento ? dataDia(p.data_recebimento) : dataCurta(p.criado_em)}${s.ex ? ' (vinculado à mão)' : ''}, ${fmt(montante(p))}</div>
      <div class="d">${etapaPill(p)}</div>${valorDifere(m, p) ? `<div class="aviso am">${ic('alerta')}Valor diferente do esperado (${fmt(m.valor)}).</div>` : ''}`;
    acoes = `<button class="btn sec peq" data-mabrir="${p.id}">Ver processo</button>` + (pode && s.ex ? `<button class="btn sec peq" data-mdesv="${m.id}">Desvincular</button>` : '');
  } else if (s.st === 'dispensada') {
    st = `<div class="d"><span class="mst dispensada">Dispensada</span>${s.ex.motivo ? ' ' + esc(s.ex.motivo) : ''}${s.ex.por_nome ? ` <span class="muted">· ${esc(s.ex.por_nome)}</span>` : ''}</div>`;
    if (pode) acoes = `<button class="btn sec peq" data-mdesv="${m.id}">Desfazer dispensa</button>`;
  } else if (s.st === 'solicitada') {
    st = `<div class="d"><span class="mst solicitada">${ic('solicitada')}Solicitada</span> à empresa em ${dataCurta(s.ex.em)}${s.ex.por_nome ? ` <span class="muted">· ${esc(s.ex.por_nome)}</span>` : ''}</div>
      ${s.ex.motivo ? `<div class="d">${esc(s.ex.motivo)}</div>` : ''}
      <div class="d">${s.venceu ? `Venceu em ${dataDia(s.limite)} (${haDias(s.dias)}). A fatura ainda não chegou.` : s.limite ? `Chega até ${dataDia(s.limite)}.` : 'Sem dia limite definido.'}</div>`;
    if (pode && !mVinc) acoes = `<button class="btn sec peq" data-mvinc="${m.id}">Vincular processo</button><button class="btn sec peq" data-mdesv="${m.id}">Desfazer solicitação</button>`;
  } else {
    const dm = s.limite ? 'até ' + dataDia(s.limite) : '· sem dia limite definido';
    st = `<div class="d">${s.st === 'atrasada' ? `<span class="mst atrasada">Atrasada</span> venceu em ${dataDia(s.limite)} (${haDias(s.dias)})`
      : s.st === 'futura' ? `<span class="mst futura">A vencer</span> ${dm}` : `<span class="mst pendente">Pendente</span> ${dm}`}</div>`;
    if (pode && !mVinc) acoes = `<button class="btn cont peq" data-msol="${m.id}">${ic('solicitada')}Marcar fatura solicitada</button><button class="btn sec peq" data-mvinc="${m.id}">Vincular processo</button><button class="btn sec peq" data-mdisp="${m.id}">Dispensar este mês</button>`;
  }
  el.hidden = false;
  porHtml(el, `<div class="t"><span>${esc(m.credor)}</span><span>${m.valor != null ? fmt(m.valor) : ''}</span>
      <button class="fechar" data-mfechar aria-label="Fechar detalhe">${ic('x')}</button></div>
    <div class="d">${m.contrato ? 'Contrato ' + esc(m.contrato) : 'Qualquer contrato'}${m.descricao ? ', ' + esc(m.descricao) : ''}${m.dia ? ', chega até o dia ' + m.dia : ', <b class="sem-dia">sem dia limite</b>'}</div>
    <h3>${nomeMes(mes).replace(/^./, c => c.toUpperCase())}</h3>
    ${st}${mVinc && pode && s.st !== 'chegou' && s.st !== 'dispensada' ? escolhaVinculo(m, mes) : ''}
    ${acoes || pode ? `<div class="acoes">${acoes}${pode ? `<button class="btn sec peq" data-medit="${m.id}">Editar mensalidade</button><button class="btn sec peq" data-mnovo="${m.id}">${ic('mais')}Outro contrato deste credor</button>` : ''}</div>` : ''}`);
}
// Escolher à mão o processo do mês (ex.: chegou com o contrato escrito diferente, ou o de outubro só entrou em novembro)
function escolhaVinculo(m, mes) {
  const v = vinculados();
  // Processo que já é o desta mensalidade no mês em que entrou: aparece por último, avisando que sai de lá
  const usado = p => { const mm = mesDoProc(p); return ativaEm(m, mm) && situacaoMensal(m, mm).p?.id === p.id ? mm : null; };
  const cands = [...processos.values()].filter(p => mesmoCredor(m, p) && !v.has(p.id)).map(p => ({ p, u: usado(p) }))
    .sort((a, b) => (!!a.u - !!b.u) || (contratoBate(b.p.referente, m.contrato) - contratoBate(a.p.referente, m.contrato)) || b.p.criado_em.localeCompare(a.p.criado_em)).slice(0, 40);
  if (!cands.some(x => x.p.id === mVincSel)) mVincSel = '';
  if (!cands.length) return `<div class="mvinc muted">Nenhum processo de ${esc(m.credor)} disponível para vincular.</div><div class="mvbot"><button class="btn sec peq" data-mvcanc="${m.id}">Voltar</button></div>`;
  return `<div class="mvinc"><label for="mvsel">Processo de ${esc(nomeMes(mes))}</label>
    <select id="mvsel" data-mvsel="${m.id}"><option value="">Escolha…</option>${cands.map(({ p, u }) =>
      `<option value="${p.id}"${p.id === mVincSel ? ' selected' : ''}>${p.data_recebimento ? dataDia(p.data_recebimento) : dataCurta(p.criado_em)}, ${esc(p.referente || 'N/D')}, ${fmt(montante(p))}${u ? ` (já conta em ${nomeMes(u)})` : ''}</option>`).join('')}</select>
    <div class="mvbot"><button class="btn peq" data-mvok="${m.id}"${mVincSel ? '' : ' disabled'}>Vincular</button><button class="btn sec peq" data-mvcanc="${m.id}">Cancelar</button></div></div>`;
}
// id = editar essa mensalidade, base = nova já com credor, dia e meses preenchidos (outro contrato do mesmo credor)
function abrirFormMensal(id, base) {
  const m = id == null ? null : mensais.get(id);
  mFormId = m ? m.id : null; mVinc = false;
  $('mFormTit').textContent = m ? 'Editar mensalidade' : base ? 'Novo contrato' : 'Nova mensalidade';
  $('f_contrato').value = m ? m.contrato : '';
  $('f_desc').value = m ? m.descricao : '';
  $('f_valor').value = m ? fmtIn(m.valor) : '';
  $('f_dia').value = m ? m.dia ?? '' : base ? base.dia ?? '' : 10;
  $('f_inicio').value = m ? mesDe(m.inicio) : base?.inicio || mesAtual();
  $('f_fim').value = m && m.fim ? mesDe(m.fim) : base?.fim || '';
  $('mExcluir').hidden = !m; $('mSalvarOutro').hidden = !!m; $('mErro').textContent = '';
  definirCredorForm(m ? m.credor : base?.credor || ''); renderMensais();
  $('mForm').scrollIntoView({ block: 'start', behavior: 'smooth' });
  if (base?.credor) setTimeout(() => $('f_contrato').focus({ preventScroll: true }), 300);
  else if (!m) abrirSeletorCredor('', definirCredorForm); // nova: já começa escolhendo o credor
}
// Outro contrato do credor desta mensalidade: repete o dia combinado; começa no mês atual
function novoContratoDoCredor(id) {
  const m = mensais.get(id); if (!m) return;
  abrirFormMensal(null, { credor: m.credor, dia: m.dia });
}
// Contratos já vistos nos processos desse credor, como sugestão no campo Contrato
function sugerirContratos() {
  const n = norm($('f_credor').value), vistos = new Set();
  if (n) for (const p of processos.values()) if (norm(p.credor) === n && p.referente && p.referente !== 'N/D') vistos.add(p.referente.replace(/^\s*(contrato\s*)?n[º°o.]?\s*/i, '').trim());
  $('listaContratos').innerHTML = [...vistos].sort().map(r => `<option value="${esc(r)}">`).join('');
}
async function salvarMensal(outro) {
  const mesOk = s => /^\d{4}-\d{2}$/.test(s);
  const d = {
    credor: $('f_credor').value.trim().replace(/\s+/g, ' '), contrato: $('f_contrato').value.trim(), descricao: $('f_desc').value.trim(),
    valor: parseNum($('f_valor').value), dia: $('f_dia').value.trim() === '' ? null : Number($('f_dia').value), inicio: $('f_inicio').value.trim(), fim: $('f_fim').value.trim(),
  };
  const erro = !d.credor ? 'Escolha o credor.' : valorInvalido($('f_valor').value) ? 'Valor não reconhecido. Escreva como 1.250,00.' : d.valor < 0 ? 'O valor não pode ser negativo.' : d.dia != null && !(d.dia >= 1 && d.dia <= 31 && Number.isInteger(d.dia)) ? 'O dia limite vai de 1 a 31, ou em branco.'
    : !mesOk(d.inicio) ? 'Informe o primeiro mês (aaaa-mm).' : d.fim && !mesOk(d.fim) ? 'Último mês no formato aaaa-mm, ou em branco.'
    : d.fim && d.fim < d.inicio ? 'O último mês não pode ser antes do primeiro.' : '';
  if (erro) { $('mErro').textContent = erro; return; }
  d.credor = credorCadastrado(d.credor) || d.credor; // mesma grafia da lista de credores
  d.inicio += '-01'; d.fim = d.fim ? d.fim + '-01' : null;
  const velha = mFormId && mensais.get(mFormId);
  const perdem = velha && norm(velha.credor) !== norm(d.credor)
    ? [...mensaisMeses.entries()].filter(([k, x]) => k.startsWith(velha.id + '|') && x.processo_id && norm(processos.get(x.processo_id)?.credor) !== norm(d.credor)) : [];
  if (perdem.length && !await confirmar('Trocar o credor?', `Esta mensalidade tem ${perdem.length === 1 ? '1 processo' : perdem.length + ' processos'} de ${velha.credor} vinculado${perdem.length === 1 ? '' : 's'} à mão (${perdem.map(([, x]) => nomeMes(mesDe(x.mes))).join(', ')}).\nAo trocar o credor para ${d.credor}, ${perdem.length === 1 ? 'esse vínculo é desfeito' : 'esses vínculos são desfeitos'}.`, 'Trocar credor')) return;
  $('mSalvar').disabled = $('mSalvarOutro').disabled = true;
  const { data, error } = await (mFormId ? sb.from('mensais').update(d).eq('id', mFormId).select() : sb.from('mensais').insert(d).select());
  $('mSalvar').disabled = $('mSalvarOutro').disabled = false;
  if (error || !data.length) { $('mErro').textContent = error ? msgErro(error) : 'Só o Compras e o administrador alteram as mensalidades.'; return; }
  mensais.set(data[0].id, normMensal(data[0])); mFormId = undefined;
  perdem.forEach(([k]) => mensaisMeses.delete(k)); // o banco já apagou (o tempo real confirma)
  render();
  if (outro) { // mesmo credor, dia e meses; só falta o próximo contrato
    abrirFormMensal(null, { credor: d.credor, dia: d.dia, inicio: mesDe(d.inicio), fim: d.fim ? mesDe(d.fim) : '' });
    toast(`${d.contrato ? 'Contrato ' + d.contrato : 'Mensalidade'} cadastrado. Preencha o próximo.`, 3000);
    return;
  }
  toast(perdem.length ? 'Mensalidade salva. Vínculos do credor antigo desfeitos.' : 'Mensalidade salva.');
}
async function excluirMensal() {
  const m = mensais.get(mFormId); if (!m) return;
  if (!await confirmar('Excluir mensalidade?', `${m.credor}${m.contrato ? ', contrato ' + m.contrato : ''}\nOs processos não mudam. Para só parar de cobrar, preencha o último mês.`, 'Excluir', true)) return;
  const { error } = await sb.from('mensais').delete().eq('id', m.id);
  if (error) { $('mErro').textContent = msgErro(error); return; }
  mensais.delete(m.id); for (const k of [...mensaisMeses.keys()]) if (k.startsWith(m.id + '|')) mensaisMeses.delete(k);
  mFormId = undefined; renderMensais(); render(); toast('Mensalidade excluída.');
}
// Exceção do mês: dispensada, ou processo escolhido à mão
async function gravarMes(id, mes, campos) {
  const { data, error } = await sb.from('mensais_meses').upsert({ mensal_id: id, mes: mes + '-01', motivo: '', ...campos }).select();
  if (error) throw error;
  if (!data.length) throw new Error('Só o Compras e o administrador alteram as mensalidades.');
  mensaisMeses.set(chaveMes(id, mes), data[0]); mVinc = false; render();
}
async function apagarMes(id, mes) {
  const { error } = await sb.from('mensais_meses').delete().eq('mensal_id', id).eq('mes', mes + '-01');
  if (error) throw error;
  mensaisMeses.delete(chaveMes(id, mes)); render();
}

/* ===================== Mensalidade no editor ===================== */
// Só informa: processo que já pertence a uma mensalidade mostra qual. Mensalidade se cadastra na aba Mensais ou por importação (Ajustes).
// É a mesma que a aba Mensais usa: a escolhida à mão, senão a do mês dele. Com os campos mudados no editor, a que passaria a valer.
function mensalDoProc(p) {
  for (const x of mensaisMeses.values()) if (x.processo_id === p.id) return mensais.get(x.mensal_id) || null;
  const mes = mesDoProc(p), g = processos.get(p.id);
  if (g && norm(g.credor) === norm(p.credor) && (g.referente || 'N/D') === p.referente && mesDoProc(g) === mes) { for (const [id, q] of chegadasDoMes(mes)) if (q.id === p.id) return mensais.get(id) || null; return null; }
  return mensaisDoMes(mes).find(m => mesmoCredor(m, p) && contratoBate(p.referente, m.contrato)) || null;
}
function renderEdMensal() {
  const box = $('edMensal'), c = editId && processos.get(editId);
  const p = c && { ...c, credor: $('e_credor').value.trim(), referente: $('e_referente').value.trim() || 'N/D', diarias: ehDiarias($('e_credor').value), data_recebimento: $('e_data_recebimento').value || null };
  const m = p && p.leitura === 'ok' && !p.diarias ? mensalDoProc(p) : null;
  box.innerHTML = m ? `<div class="ed-mensal ok"><span class="mst chegou">Mensal</span> ${esc(m.credor)}${m.contrato ? ', contrato ' + esc(m.contrato) : ''}${m.dia ? ', chega até o dia ' + m.dia : ''}</div>` : '';
  $('edEmpenho').innerHTML = empEditor(p && { ...p, empenho: $('e_empenho').value.trim(), valor: parseNum($('e_valor').value), valor_liquido: parseNum($('e_valor_liquido').value) });
}

/* ===================== Imagens ===================== */
async function reduzir(file, max, q) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Imagem inválida')); i.src = url; });
    const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise((ok, no) => cv.toBlob(b => b ? ok(b) : no(new Error('Não foi possível preparar a foto neste aparelho. Tente uma foto menor.')), 'image/jpeg', q));
  } finally { URL.revokeObjectURL(url); }
}
async function hashArquivo(file) {
  const h = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/* ===================== Envio e leitura ===================== */
const envio = { total: 0, feitas: 0 };
const fila = []; let ativos = 0;
function enfileirar(tarefa) { fila.push(tarefa); bombear(); }
function bombear() {
  while (ativos < 3 && fila.length) {
    const t = fila.shift(); ativos++;
    t().catch(e => { console.error(e); toast(msgErro(e) || 'Erro ao enviar.'); })
      .finally(() => { ativos--; envio.feitas++; if (!ativos && !fila.length) { envio.total = envio.feitas = 0; } render(); bombear(); });
  }
}
async function pedirLeitura(id) {
  const { error } = await sb.functions.invoke('ler-capa', { body: { id, modelo: ls.get('modelo', 'claude-opus-5-5') } });
  if (error) {
    let msg = 'Não foi possível pedir a leitura ao servidor.';
    try { const j = await error.context.json(); if (j.erro) msg = j.erro; } catch { }
    await atualizar(id, { leitura: 'erro', leitura_erro: msg }).catch(() => { });
  }
}
const envioFalhou = new Map(); // foto que falhou no meio → número do processo: escolher de novo continua o mesmo
async function enviarFoto(file, diarias, hash) {
  const id = envioFalhou.get(hash) || crypto.randomUUID(); envioFalhou.delete(hash);
  const blob = await reduzir(file, 2000, 0.85); let p;
  try { p = await criarProcesso({ id, diarias, credor: diarias ? 'Diárias' : '', leitura: 'lendo', foto_hash: hash }); } catch (e) { if (hash) envioFalhou.set(hash, id); throw e; }
  processos.set(p.id, normalizar(p)); render();
  const caminho = `${p.id}.jpg`;
  const up = await sb.storage.from('capas').upload(caminho, blob, { contentType: 'image/jpeg', upsert: false });
  if (up.error && !/already exists|duplicate/i.test(up.error.message || '')) { await atualizar(p.id, { leitura: 'erro', leitura_erro: 'Falha ao enviar a foto. Exclua e envie de novo.' }); return; }
  await atualizar(p.id, { foto_path: caminho });
  await pedirLeitura(p.id);
}
async function aoEscolherFotos(files) {
  if (!files.length) return;
  if (!podeLancar()) { toast('Só o Compras lança processos novos.'); return; }
  const diarias = $('chkDiarias').checked;
  const hashes = new Map(); // hash -> processo existente
  for (const p of processos.values()) if (p.foto_hash) hashes.set(p.foto_hash, p);
  const aceitas = [];
  for (const f of files) {
    let h = null; try { h = await hashArquivo(f); } catch { }
    if (h && hashes.has(h)) {
      const q = hashes.get(h);
      if (q === 'lote') { if (!await confirmar('Foto repetida', 'Você escolheu a mesma foto duas vezes neste envio. Enviar as duas?', 'Enviar as duas')) continue; }
      else if (!await confirmar('Foto já enviada', `Enviada por ${q.criado_por_nome || '?'} em ${dataCurta(q.criado_em)}${q.credor ? ` (${q.credor}, ${fmt(montante(q))})` : ''}. Enviar mesmo assim?`, 'Enviar mesmo assim')) continue;
    }
    if (h) hashes.set(h, 'lote');
    aceitas.push([f, h]);
  }
  if (!aceitas.length) return;
  envio.total += aceitas.length;
  toast(`${aceitas.length} foto(s) sendo enviada(s)…`);
  for (const [f, h] of aceitas) enfileirar(() => enviarFoto(f, diarias, h));
  render();
}
let manualId = null, lancando = false; // o mesmo número vale até dar certo
async function lancarManual() {
  if (!podeLancar()) { toast('Só o Compras lança processos novos.'); return; }
  const diarias = $('chkDiarias').checked;
  if (lancando) return; lancando = true; let data;
  try { data = await criarProcesso({ id: manualId ||= crypto.randomUUID(), diarias, credor: diarias ? 'Diárias' : '', leitura: 'ok' }); manualId = null; }
  catch (e) { if (!semRede(e)) manualId = null; toast('Erro: ' + msgErro(e)); return; } finally { lancando = false; }
  processos.set(data.id, normalizar(data)); render();
  editNovo = true; abrirEditor(data.id);
}
async function excluir(id, perguntar = true) {
  const c = processos.get(id); if (!c) return;
  if (perguntar && !await confirmar('Excluir processo?', `${c.credor || 'Processo sem credor'}${montante(c) ? ', ' + fmt(montante(c)) : ''}\nSai da lista de toda a equipe. Isso não pode ser desfeito.`, 'Excluir', true)) return false;
  const { data, error } = await sb.from('processos').delete().eq('id', id).select('id');
  if (error || !data.length) { toast(error ? 'Erro ao excluir: ' + msgErro(error) : 'Só dá para excluir na Montagem. Depois disso, peça ao administrador.'); return false; }
  if (c.foto_path) sb.storage.from('capas').remove([c.foto_path]).catch(() => { });
  processos.delete(id); selecao.delete(id); salvarSelecao(); comMovimento(render);
  if (perguntar) toast('Processo excluído.');
  return true;
}

/* ===================== Mover de etapa ===================== */
let mv = null; // { id, passo }
function abrirMover(id, para) {
  const p = processos.get(id); if (!p) return;
  const passo = (PASSOS[p.status] || []).find(s => s.para === para); if (!passo) return;
  if (para === 'pagamento' && parFalta(p)) { toast('Falta o parecer favorável do Controle Interno.', 4000); parDoProcesso(id); return; }
  // Sem credor, valor ou data de recebimento o processo não sai do Compras: abre o editor no campo que falta
  const falta = passo.motivo ? [] : faltaPara(editId === id ? { ...p, ...lerForm() } : p);
  if (falta.length) {
    toast(falta[0] === 'data_errada' ? 'Confira a data de recebimento: ela não pode ser futura.' : `Preencha ${listaE(falta.filter(k => k !== 'data_errada').map(k => FALTA_CAMPO[k]))} antes de encaminhar.`, 4000);
    if (editId !== id) abrirEditor(id);
    setTimeout(() => { if (falta.includes('data_recebimento')) $('edRecebAviso').hidden = false; $('e_' + falta[0].replace('data_errada', 'data_recebimento')).focus(); }, 100);
    return;
  }
  mv = { id, passo, de: p.status };
  $('mvTit').textContent = passo.txt;
  $('mvDesc').innerHTML = `<b>${esc(p.credor || '(sem credor)')}</b>, ${fmt(montante(p))}` + trilhaAnda(p.status, para);
  camposMover(passo); andarTrilha(para);
}
// Na janela de mover, a barra larga anda da parada atual para a próxima
const trilhaAnda = (de, para) => `<span style="display:block;margin-top:12px">${trilhaHtml(de, 'trg')}</span><span class="trgtxt"><span>${esc(etInfo(de).n + '. ' + etInfo(de).label)}</span><span>para <b>${esc(etInfo(para).n + '. ' + etInfo(para).label)}</b></span></span>`;
function andarTrilha(para) { setTimeout(() => { const t = $('mvDesc').querySelector('.trg'); if (!t || !mv) return; const novo = criar(trilhaHtml(para, 'trg')); t.className = novo.className; [...t.children].forEach((b, i) => b.className = novo.children[i].className); }, 260); }
// Devolver uma etapa: o destino sai do histórico (cada passo empilha, cada devolução desempilha; mesma conta do banco)
const VOLTOU = 'Desfeito: volta para a etapa anterior';
function etapaAnterior(hist, atual) {
  const pilha = []; for (const h of hist) { if (!h.de) pilha.length = 0; else if (h.obs === VOLTOU) pilha.pop(); else pilha.push(h.de); }
  return hist.length && hist[hist.length - 1].para === atual ? pilha.pop() || null : null;
}
let voltando = false;
async function abrirVolta(id) {
  if (voltando || !processos.get(id)) return; voltando = true;
  const { data, error } = await sb.from('status_historico').select('de, para, obs').eq('processo_id', id).order('id'); voltando = false;
  const p = processos.get(id); if (!p) return;
  if (error) { toast(msgErro(error), 4000); return; }
  const para = etapaAnterior(data, p.status);
  if (!para) { toast('Não há etapa anterior registrada para este processo.', 4000); return; }
  if (!souAdmin() && meuSetor() !== etInfo(para).setor) { toast('Só o setor que fez o último passo pode devolvê-lo.', 4000); return; }
  mv = { id, passo: { para, volta: true }, de: p.status };
  $('mvTit').textContent = 'Devolver uma etapa';
  $('mvDesc').innerHTML = `<b>${esc(p.credor || '(sem credor)')}</b>, ${fmt(montante(p))}` + trilhaAnda(p.status, para) + (p.status === 'pos_pagamento' ? '<span class="aviso am">A data do pagamento será apagada.</span>' : '');
  camposMover(mv.passo); andarTrilha(para);
}
function camposMover(passo) {
  $('mvLblObs').hidden = $('mvObs').hidden = !!passo.volta;
  $('mvBoxForma').hidden = !passo.forma;
  $('mvBoxData').hidden = !passo.data; $('mvData').value = hojeISO();
  $('mvLblObs').textContent = passo.motivo ? 'Motivo da devolução (obrigatório)' : 'Observação (opcional)';
  $('mvObs').value = ''; $('mvErro').textContent = ''; $('mvOk').hidden = false; $('mvOk').textContent = passo.volta ? 'Devolver' : 'Confirmar';
  $('mvOk').classList.toggle('per', !!passo.perigo); // devolução: botão vermelho, como o botão que abriu
  $('mover').classList.add('on');
  if (passo.motivo) setTimeout(() => $('mvObs').focus(), 50);
}
function fecharMover() { if ($('mvX').disabled) return; mv = null; $('mover').classList.remove('on'); }
async function confirmarMover() {
  if (!mv) return;
  const { id, passo } = mv;
  if (editId === id && valorErrado()) { fecharMover(); barrarValorErrado(); return; }
  let obs = $('mvObs').value.trim();
  if (passo.motivo && !obs) { $('mvErro').textContent = 'Informe o motivo da devolução.'; return; }
  if (passo.data && !$('mvData').value) { $('mvErro').textContent = 'Informe a data do pagamento.'; return; }
  if (passo.data && dataRuim($('mvData').value)) { $('mvErro').textContent = 'Confira a data do pagamento: ela não pode ser futura.'; return; }
  if (passo.data && !mv.ids && processos.get(id)?.data_recebimento > $('mvData').value) { $('mvErro').textContent = `A data do pagamento não pode ser antes do recebimento (${dataDia(processos.get(id).data_recebimento)}).`; return; }
  if (passo.forma) obs = [$('mvForma').value, obs].filter(Boolean).join(' — ');
  if (mv.ids) { await confirmarLote(obs); return; }
  if (processos.get(id)?.status !== mv.de) { fecharMover(); toast('Outra pessoa acabou de mover este processo. Confira a etapa antes de repetir.', 5000); return; }
  $('mvOk').disabled = true;
  try {
    // Movendo pelo editor com alterações não salvas: salva antes, para não perder o que foi digitado
    const c = processos.get(id);
    if (editId === id && c && podeMexer(c)) padronizarCredor();
    if (editId === id && c && podeMexer(c) && formMudou() && !await gravarEditor(id)) { fecharMover(); return; }
    if (passo.volta) { await desfazerNoBanco(id); fecharMover(); const e = etInfo(processos.get(id).status); toast(`Devolvido para: ${e.n}. ${e.label}`); }
    else { await moverNoBanco({ p_id: id, p_para: passo.para, p_obs: obs, p_pago_em: passo.data ? $('mvData').value : null }); fecharMover(); avisarMovido(id, passo.para); }
    if (editId === id) { editEtapa = processos.get(id).status; $('edErro').textContent = ''; aplicarEstadoEditor(processos.get(id)); }
  } catch (e) { $('mvErro').textContent = msgErro(e); }
  finally { $('mvOk').disabled = false; }
}
async function desfazer(id) {
  if (!await confirmar('Desfazer o último passo?', 'O processo volta para a etapa anterior.', 'Desfazer')) return;
  try {
    await desfazerNoBanco(id); toast('Passo desfeito.');
    if (editId === id) { editEtapa = processos.get(id).status; aplicarEstadoEditor(processos.get(id)); }
  }
  catch (e) { toast(msgErro(e), 4000); }
}
async function recolher(id, imposto, marcar) {
  let data = null;
  if (marcar) {
    data = await pedir({ titulo: `Recolhimento do ${imposto.toUpperCase()}`, rotulo: 'Data do recolhimento', tipo: 'date', valor: hojeISO(), ok: 'Registrar', obrigatorio: true });
    if (data == null) return;
    if (dataRuim(data)) { toast('Confira a data do recolhimento: ela não pode ser futura.', 4000); return; }
    if (data < processos.get(id)?.pago_em) { toast(`O recolhimento não pode ser antes do pagamento (${dataDia(processos.get(id).pago_em)}).`, 4500); return; }
  } else if (!await confirmar(`Desmarcar o recolhimento do ${imposto.toUpperCase()}?`, '', 'Desmarcar')) return;
  try { await chamar('marcar_recolhido', { p_id: id, p_imposto: imposto, p_data: data }); toast(marcar ? 'Recolhimento registrado.' : 'Recolhimento desmarcado.'); if (editId === id) aplicarEstadoEditor(processos.get(id)); }
  catch (e) { toast(msgErro(e), 4000); }
}

/* ===================== Editor ===================== */
let editId = null, editNovo = false, editEtapa = null;
let edBase = null; // como estavam os campos quando o editor abriu: é o que diz o que EU mudei e o que OUTRA pessoa mudou
const ROT_CAMPO = { credor: 'Credor', empenho: 'Empenho', data_recebimento: 'Data de recebimento', mes: 'Mês', valor: 'Valor', valor_liquido: 'Valor Líquido',
  iss_valor: 'ISS', irrf_valor: 'IRRF', referente: 'Referente', nota: 'Observação' };
const CAMPOS_ED = Object.keys(ROT_CAMPO);
const retrato = c => Object.fromEntries(CAMPOS_ED.map(k => [k, CAMPOS_NUM.includes(k) ? c[k] ?? null : k === 'data_recebimento' ? c[k] || null : k === 'referente' ? (c[k] || '').trim() || 'N/D' : (c[k] || '').trim()]));
const mostraCampo = (k, v) => v == null || v === '' ? 'em branco' : CAMPOS_NUM.includes(k) ? fmt(v) : k === 'data_recebimento' ? dataDia(v) : `"${v}"`;
const porCampo = (k, v) => $('e_' + k).value = CAMPOS_NUM.includes(k) ? fmtIn(v) : k === 'referente' && v === 'N/D' ? '' : v ?? '';
// Mudança de outra pessoa com o editor aberto: o que eu não mexi passa a mostrar o novo; o que nós dois mudamos fica para decidir ao salvar
function juntarMudancas(c) {
  const novo = retrato(c), form = lerForm(), trocados = [], conflitos = [];
  for (const k of CAMPOS_ED) {
    if (novo[k] === edBase[k]) continue;
    const estranho = CAMPOS_NUM.includes(k) && valorInvalido($('e_' + k).value);
    if (!estranho && form[k] === novo[k]) edBase[k] = novo[k];
    else if (!estranho && form[k] === edBase[k]) { porCampo(k, novo[k]); edBase[k] = novo[k]; trocados.push(k); }
    else conflitos.push(k);
  }
  if (trocados.length) { atualizarRotulos(); previaChecagem(); avisoReceb(); dicaCredor(); }
  return { trocados, conflitos };
}
// Grava só o que eu mudei, conferindo antes com o banco. Devolve false se a pessoa preferiu não passar por cima da mudança de outra.
async function gravarEditor(id, extras = {}) {
  for (let i = 0; i < 4; i++) {
    const { data: lido, error } = await sb.from('processos').select('*').eq('id', id);
    if (error) throw error;
    if (!lido.length) throw new Error('Este processo foi excluído por outra pessoa.');
    const atual = normalizar(lido[0]), agora = retrato(atual), form = lerForm();
    if (!podeMexer(atual)) throw new Error('Este processo não está mais com o seu setor.');
    const meus = CAMPOS_ED.filter(k => form[k] !== edBase[k] && form[k] !== agora[k]), conflitos = meus.filter(k => agora[k] !== edBase[k]);
    if (conflitos.length) {
      const texto = conflitos.map(k => `${ROT_CAMPO[k]}: está ${mostraCampo(k, agora[k])}; você digitou ${mostraCampo(k, form[k])}.`).join('\n');
      if (!await confirmar(`${atual.alterado_por_nome || 'Outra pessoa'} também mudou este processo`, `${texto}\nSe voltar, nada é gravado e você pode corrigir os campos.`, 'Salvar o que digitei')) return false;
      conflitos.forEach(k => edBase[k] = agora[k]);
    }
    const campos = Object.fromEntries(meus.map(k => [k, form[k]]));
    for (const [k, v] of Object.entries(extras)) if (JSON.stringify(atual[k]) !== JSON.stringify(v)) campos[k] = v;
    const diarias = ehDiarias(campos.credor ?? atual.credor); if (diarias && campos.credor) campos.credor = 'Diárias';
    if (diarias !== !!atual.diarias) campos.diarias = diarias;
    if (!Object.keys(campos).length) { processos.set(id, atual); return true; }
    // só grava se ninguém salvou desde a leitura acima; senão, confere de novo
    const r = await sb.from('processos').update(campos).eq('id', id).eq('alterado_em', atual.alterado_em).select();
    if (r.error) throw r.error;
    if (r.data.length) { const p = normalizar(r.data[0]); processos.set(id, p); if (editId === id) edBase = retrato(p); render(); return true; }
  }
  throw new Error('Outra pessoa está mudando este processo agora. Tente de novo.');
}
const CAMPOS_FORM = ['e_credor', 'e_empenho', 'e_data_recebimento', 'e_valor', 'e_valor_liquido', 'e_iss_valor', 'e_irrf_valor', 'e_mes', 'e_referente', 'e_nota'];
const CAMPOS_FECHADOS = ['e_credor', 'e_empenho', 'e_valor', 'e_valor_liquido', 'e_iss_valor', 'e_irrf_valor', 'e_referente']; // já foram conferidos no parecer
async function abrirEditor(id) {
  const c = processos.get(id); if (!c || lendoDeVerdade(c)) return;
  editId = id; editEtapa = c.status; edBase = retrato(c); $('edHist').innerHTML = '';
  $('edTit').textContent = editNovo ? 'Novo processo' : (c.credor || 'Processo');
  $('edErro').textContent = c.leitura === 'erro' ? 'Leitura falhou: ' + c.leitura_erro
    : travada(c) ? 'A leitura desta capa não terminou. Toque em "Ler de novo" ou preencha os campos e salve.' : '';
  preencherCampos(c);
  $('edFoto').hidden = true; $('edFoto').removeAttribute('src'); $('edFoto').classList.remove('zoom'); $('edDica').hidden = true; posicionarFoto();
  aplicarEstadoEditor(c);
  $('sheet').classList.add('on');
  if (c.foto_path) {
    sb.storage.from('capas').createSignedUrl(c.foto_path, 600).then(({ data }) => {
      if (data && editId === id) { $('edFoto').src = data.signedUrl; $('edFoto').hidden = false; $('edDica').hidden = false; posicionarFoto(); }
    });
  }
}
function preencherCampos(c) {
  $('e_credor').value = c.credor || ''; $('e_empenho').value = c.empenho || '';
  CAMPOS_NUM.forEach(k => porCampo(k, c[k]));
  $('e_mes').value = c.mes || ''; $('e_referente').value = c.referente === 'N/D' ? '' : (c.referente || '');
  $('e_nota').value = c.nota || '';
  $('e_data_recebimento').value = c.data_recebimento || '';
  atualizarRotulos(); previaChecagem(); avisoReceb(); dicaCredor();
}
// Data de recebimento: vem do carimbo da capa; sem carimbo, quem lança preenche à mão (obrigatória no lançamento).
const exigeReceb = c => !!c && ['montagem', 'correcao'].includes(c.status);
function avisoReceb() {
  const c = editId && processos.get(editId);
  $('edRecebAviso').textContent = c && c.foto_path ? 'Não havia carimbo de recebimento na capa: preencha a data. Dá para salvar sem ela, mas não encaminhar.' : 'Preencha a data em que o processo foi recebido. Dá para salvar sem ela, mas não encaminhar.';
  $('edRecebAviso').hidden = !!$('e_data_recebimento').value || !exigeReceb(c) || $('e_data_recebimento').disabled;
}
// Etapa, botões, permissões, retenções e histórico — sem mexer no que foi digitado nos campos
function aplicarEstadoEditor(c) {
  const id = c.id, pode = podeMexer(c), e = etInfo(c.status);
  $('edEtapa').innerHTML = `${trilhaHtml(c.status, 'trg')}<b>${e.n}. ${esc(e.label)}</b> <span class="com">com ${esc(e.onde)} ${diasHtml(c)}</span>` +
    (pode ? '' : `<p class="muted" style="margin:6px 0 0">Somente leitura: este processo está com ${e.setor ? SETORES[e.setor] : 'a Contabilidade (concluído)'}.</p>`);
  $('edAcoes').innerHTML = editNovo ? '' : botoesPassos(c);
  CAMPOS_FORM.forEach(k => $(k).disabled = !pode);
  $('edSalvar').hidden = !pode; $('edExcluir').hidden = !podeExcluir(c);
  const fechado = pode && ['pagamento', 'pos_pagamento', 'concluido'].includes(c.status) && !(souAdmin() && semAnterior(c));
  if (fechado) { CAMPOS_FECHADOS.forEach(k => $(k).disabled = true); $('edEtapa').insertAdjacentHTML('beforeend', '<p class="muted" style="margin:6px 0 0">Credor, empenho, referente e valores não mudam mais nesta etapa. Para corrigir, devolva o processo ao Controle Interno.</p>'); }
  $('edReler').hidden = !(pode && c.foto_path) || fechado;
  avisoReceb(); dicaCredor();
  // retenções (ISS/IRRF) — só faz sentido depois de pago
  const linhasRet = ['iss', 'irrf'].filter(k => c[k + '_valor'] > 0).map(k => {
    const quando = c[k + '_recolhido_em'];
    const btn = podeRecolher() && c.pago_em ? (quando ? `<button class="btn sec" data-rec="${k}" data-marcar="0">Desmarcar</button>` : `<button class="btn cont" data-rec="${k}" data-marcar="1">Marcar recolhido</button>`) : '';
    return `<div class="ret"><span>${k.toUpperCase()} ${fmt(c[k + '_valor'])}: ${quando ? `recolhido em ${dataDia(quando)}` : (c.pago_em ? '<b style="color:var(--warn)">a recolher</b>' : 'aguardando pagamento')}</span>${btn}</div>`;
  });
  $('edRet').innerHTML = parNoProcesso(c) + (linhasRet.length ? `<label>Retenções</label>${linhasRet.join('')}` : '');
  renderEdMensal();
  $('edInfo').innerHTML = `Lançado por ${esc(c.criado_por_nome || '?')} em ${dataHora(c.criado_em)}` +
    (c.pago_em ? `<br>Pago em ${dataDia(c.pago_em)}` : '') +
    (c.alterado_por_nome && c.alterado_em !== c.criado_em ? `<br>Última alteração: ${esc(c.alterado_por_nome)} em ${dataHora(c.alterado_em)}` : '');
  const pedido = ++edHistPedido; // só a resposta do último pedido vale: duas atualizações seguidas não repetem o histórico
  sb.from('status_historico').select('de, para, em, por_nome, obs').eq('processo_id', id).order('em').then(({ data }) => {
    if (!data || editId !== id || pedido !== edHistPedido || !data.length) return;
    $('edHist').innerHTML = `<b>Histórico</b><ul class="hist">${data.map(h => `<li>${dataHora(h.em)}: ${h.de ? '' : 'lançado em '}${esc(etInfo(h.para).n + '. ' + etInfo(h.para).label)} (${esc(h.por_nome || '?')})${h.obs ? `<br><i>“${esc(h.obs)}”</i>` : ''}</li>`).join('')}</ul>`;
    // "Desfazer" aparece para quem fez o último passo (o setor da etapa anterior) ou para o administrador
    const ult = data[data.length - 1], atual = processos.get(id);
    if (!editNovo && atual && ult.de && ult.para === atual.status && (PASSOS[ult.de] || []).some(s => s.para === ult.para) && (souAdmin() || (meuSetor() && meuSetor() === etInfo(ult.de).setor))
        && !$('edAcoes').querySelector('[data-desf], [data-volta]')) {
      $('edAcoes').insertAdjacentHTML('beforeend', `<button class="btn sec" data-desf="${id}" title="Volta para ${esc(etInfo(ult.de).n + '. ' + etInfo(ult.de).label)}">${ic('desfazer')}Desfazer último passo</button>`);
    }
  });
}
let edHistPedido = 0;
// Digitei alguma coisa que ainda não foi salva?
const formMudou = () => { const f = lerForm(); return CAMPOS_ED.some(k => f[k] !== edBase[k]); };
function atualizarRotulos() { $('lblEmp').textContent = ehDiarias($('e_credor').value) ? 'Beneficiário' : 'Empenho'; }
function lerForm() {
  const o = { credor: $('e_credor').value.trim(), empenho: $('e_empenho').value.trim(), mes: $('e_mes').value.trim(), referente: $('e_referente').value.trim() || 'N/D',
    data_recebimento: $('e_data_recebimento').value || null, nota: $('e_nota').value.trim() };
  CAMPOS_NUM.forEach(k => o[k] = parseNum($('e_' + k).value));
  return o;
}
function previaChecagem() {
  const pr = checar(lerForm());
  $('edChecagem').innerHTML = (valorErrado() ? `<div class="aviso">${ic('alerta')}Valor não reconhecido ou negativo. Escreva como 1.250,00.</div>` : '') + pr.map(x => `<div class="aviso ${x.grave ? '' : 'am'}">${ic('alerta')}${esc(x.t)}</div>`).join('');
}
// Fechar pelo X, por fora ou com Esc: se algo foi digitado e não foi salvo, pergunta antes de descartar
const CAMPOS_VALOR = CAMPOS_NUM.map(k => 'e_' + k);
const valorErrado = () => CAMPOS_VALOR.find(i => valorInvalido($(i).value) || parseNum($(i).value) < 0);
function temDigitado() {
  const c = editId && processos.get(editId);
  return !!c && podeMexer(c) && (formMudou() || !!valorErrado());
}
const confirmarDescarte = () => confirmar('Descartar o que você digitou?', editNovo ? 'Este processo novo ainda não foi salvo e será descartado.' : 'As alterações deste processo não foram salvas.', 'Descartar', true);
async function tentarFecharEditor() {
  const id = editId;
  if (temDigitado() && !await confirmarDescarte()) return;
  if (id && editId === id) await fecharEditor(true);
}
// Valor que não dá para entender: avisa e leva ao campo, em vez de gravar em branco
function barrarValorErrado() {
  const i = valorErrado(); if (!i) return false;
  toast('Confira o valor digitado. Exemplo: 1.250,00', 4000); $(i).focus(); return true;
}
async function fecharEditor(descartarNovo) {
  const id = editId, novo = editNovo;
  editId = null; editNovo = false; editEtapa = null; edBase = null; $('sheet').classList.remove('on');
  if (descartarNovo && novo && id) await excluir(id, false);
  render();
}
// Mesmo credor já cadastrado com outra grafia (acento, LTDA, espaços): usa o nome cadastrado. Devolve o nome, se trocou
function padronizarCredor() {
  const digitado = $('e_credor').value.trim(), cad = ehDiarias(digitado) ? 'Diárias' : credorCadastrado(digitado);
  if (!cad || cad === digitado) return ''; $('e_credor').value = cad; return cad;
}
async function salvarEditor() {
  const id = editId; if (!id || barrarValorErrado()) return;
  const c = processos.get(id), extras = { duvida: '', duvida_campos: [] };
  const cad = padronizarCredor();
  if (dataRuim($('e_data_recebimento').value) && (exigeReceb(c) || $('e_data_recebimento').value !== edBase.data_recebimento)) {
    $('edRecebAviso').hidden = false; $('edRecebAviso').textContent = 'Confira a data: ela não pode ser futura.'; $('e_data_recebimento').focus(); return;
  }
  if (c && c.leitura !== 'ok') { extras.leitura = 'ok'; extras.leitura_erro = ''; } // erro ou leitura travada: preenchido à mão
  $('edSalvar').disabled = true;
  try {
    if (!await gravarEditor(id, extras)) return;
    editNovo = false; if (editId === id) await fecharEditor(false);
    toast(cad ? `Salvo com o nome cadastrado: ${cad}.` : 'Salvo.');
  } catch (e) { $('edErro').textContent = 'Não foi salvo: ' + msgErro(e); $('edErro').scrollIntoView({ block: 'nearest' }); }
  finally { $('edSalvar').disabled = false; }
}

/* ===================== PDF ===================== */
// A mesma empresa com duas grafias (acento, LTDA) fica num grupo só, com o nome da lista de credores
const nomeGrupo = c => credorCadastrado(c.credor) || String(c.credor || '').trim() || '(sem credor)';
function grupos(lista) {
  const g = {};
  lista.forEach(c => (g[nomeGrupo(c)] ||= []).push(c));
  return Object.keys(g).sort((a, b) => a.localeCompare(b, 'pt-BR')).map(k => ({
    credor: k, itens: g[k], total: r2(g[k].reduce((s, c) => s + montante(c), 0)),
  }));
}
// O símbolo do ProCont em vetor (usado aqui e nas plaquetas do Tombamento). alt em mm; uma: tudo em grafite
function simboloPdf(doc, x, y, alt, uma = false) {
  const k = alt / 100, R = 33.57, cx = 58.71, arco = (a, b) => { const p = []; for (let i = 0; i <= 12; i++) { const X = a + (b - a) * i / 12; p.push([X, R - Math.sqrt(Math.max(0, R * R - (X - cx) ** 2))]); } return p; };
  const forma = (a, b) => { const c = arco(a, b), p = [...c, ...c.map(([X, Y]) => [X, 2 * R - Y]).reverse()]; doc.lines(p.slice(1).map(([X, Y], i) => [(X - p[i][0]) * k, (Y - p[i][1]) * k]), x + p[0][0] * k, y + p[0][1] * k, [1, 1], 'F', true); };
  doc.setFillColor(23, 24, 28); doc.rect(x, y, 28.57 * k, alt, 'F'); forma(cx, 64.86); doc.rect(x + 56.29 * k, y, 2.5 * k, 67.14 * k, 'F'); forma(69.43, 92.28);
  if (!uma) doc.setFillColor(255, 183, 0); doc.rect(x + 33.14 * k, y, 18.57 * k, 67.14 * k, 'F');
}
function gerarPDF(lista, titulo) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  const M = 16, W = 178, PH = 297;
  const PRI = [23, 24, 28], SEC = [23, 24, 28], PAR = [246, 247, 248], SUB = [228, 230, 235], TXT = [23, 24, 28], DEST = [122, 78, 0], AMA = [255, 183, 0];
  const caber = (t, tam, larg) => { doc.setFontSize(tam); while (tam > 7 && doc.getTextWidth(t) > larg) doc.setFontSize(tam -= 0.5); }; // nome comprido diminui em vez de sair da folha
  simboloPdf(doc, M + W - 11.1, M - 1, 12);
  doc.setFont('helvetica', 'bold'); doc.setFontSize(19); doc.setTextColor(...PRI);
  caber(titulo || 'Pagamento', 19, W - 16); doc.text(titulo || 'Pagamento', M, M + 6);
  doc.setFont('helvetica', 'normal'); doc.setFontSize(10); doc.setTextColor(...TXT);
  doc.text('Data: ' + hoje(), M, M + 13);
  let y = M + 20, num = 1; const gs = grupos(lista);
  for (const g of gs) {
    const diarias = g.credor === 'Diárias';
    const alt = 7 + (g.itens.length + 2) * 6.6 + 4;
    if (y + alt > PH - M && alt < PH - 2 * M) { doc.addPage(); y = M; }
    else if (y + 28 > PH - M) { doc.addPage(); y = M; }
    doc.setFillColor(...SEC); doc.rect(M, y, W, 7, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(255, 255, 255);
    caber(g.credor, 12, W - 6); doc.text(g.credor, M + 3, y + 5);
    const body = g.itens.map(c => [String(num++), c.empenho || '-', fmt(c.valor), fmt(c.iss_valor), fmt(c.irrf_valor), fmt(c.valor_liquido), c.mes || '-', c.referente || 'N/D']);
    const nItens = body.length;
    body.push(['', 'SUBTOTAL', fmt(g.total), '', '', '', '', '']);
    const w = diarias ? [10, 42, 26, 18, 18, 26, 16, 22] : [10, 20, 26, 18, 18, 26, 16, 44]; // nº de 3 dígitos e "12/2026" cabem numa linha
    const colStyles = {};
    w.forEach((x, i) => colStyles[i] = { cellWidth: x, halign: i === 0 || i === 6 ? 'center' : (i >= 2 && i <= 5 ? 'right' : 'left') });
    doc.autoTable({
      startY: y + 7, margin: { left: M, right: M, top: M, bottom: M }, tableWidth: W, theme: 'plain',
      head: [['Nº', diarias ? 'Beneficiário' : 'Empenho', 'Valor', 'ISS', 'IRRF', 'Valor Líquido', 'Mês', 'Referente']],
      body, columnStyles: colStyles,
      styles: { font: 'helvetica', fontSize: 8, textColor: TXT, cellPadding: { top: 1.5, bottom: 1.5, left: 2, right: 2 }, valign: 'middle', overflow: 'linebreak' },
      headStyles: { fillColor: SUB, textColor: TXT, fontStyle: 'bold' },
      didParseCell(d) {
        if (d.section === 'head') { d.cell.styles.halign = colStyles[d.column.index].halign; return; }
        if (d.row.index === nItens) { d.cell.styles.fontStyle = 'bold'; return; }
        if (d.row.index % 2 === 1) d.cell.styles.fillColor = PAR;
        const c = g.itens[d.row.index];
        if ((d.column.index === 3 && c.iss_valor != null) || (d.column.index === 4 && c.irrf_valor != null)) {
          d.cell.styles.fontStyle = 'bold'; d.cell.styles.textColor = DEST;
        }
      },
      didDrawCell(d) {
        if (d.section !== 'body') return;
        const sub = d.row.index === nItens;
        doc.setDrawColor(...(sub ? PRI : [216, 222, 227])); doc.setLineWidth(sub ? 0.35 : 0.15);
        if (sub) doc.line(d.cell.x, d.cell.y, d.cell.x + d.cell.width, d.cell.y);
        else if (d.row.index < nItens - 1) doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
      },
    });
    y = doc.lastAutoTable.finalY + 3.5;
  }
  if (gs.length > 1) { // com um credor só, o subtotal já é o total
    if (y + 9 > PH - M) { doc.addPage(); y = M; }
    doc.setFillColor(...AMA); doc.rect(M, y, W, 9, 'F');
    doc.setFont('helvetica', 'bold'); doc.setFontSize(12); doc.setTextColor(...TXT);
    doc.text(`TOTAL GERAL (${lista.length} processos)`, M + 3, y + 6.2);
    doc.text(fmt(r2(gs.reduce((s, g) => s + g.total, 0))), M + W - 3, y + 6.2, { align: 'right' });
  }
  const pgs = doc.getNumberOfPages();
  if (pgs > 1) for (let i = 1; i <= pgs; i++) {
    doc.setPage(i); doc.setFont('helvetica', 'normal'); doc.setFontSize(8); doc.setTextColor(92, 96, 106);
    doc.text(`Página ${i} de ${pgs}`, M + W, PH - 8, { align: 'right' });
  }
  return doc;
}
async function compartilharPDF() {
  const lista = [...selecao].map(id => processos.get(id)).filter(c => c && c.leitura === 'ok');
  if (!lista.length) { toast('Marque pelo menos um processo.'); return; }
  const titulo = $('titulo').value.trim() || 'Pagamento';
  try { await carregarJsPdf(); } catch (e) { toast(msgErro(e), 4000); return; }
  let doc; try { doc = gerarPDF(lista, titulo); } catch (e) { console.error(e); toast('Erro ao gerar o PDF.'); return; }
  const nome = `${titulo.replace(/[\\/:*?"<>|]/g, '')} ${hoje().replace(/\//g, '-')}.pdf`;
  const blob = doc.output('blob');
  const file = new File([blob], nome, { type: 'application/pdf' });
  if (await entregarArquivo(blob, nome, file) === 'baixou') toast('PDF baixado: ' + nome);
}
async function entregarArquivo(blob, nome, file) {
  // Celular e tablet (toque): abre o compartilhar (WhatsApp etc.). Computador (mouse): baixa direto,
  // pois o Windows também aceita compartilhar e abria a janela dele em vez de salvar o arquivo.
  const toque = matchMedia('(pointer: coarse)').matches;
  try {
    if (toque && navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: nome }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  baixar(blob, nome); return 'baixou';
}
function baixar(blob, nome) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nome;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/* ===================== Exportar / importar ===================== */
function exportarCSV() {
  const cols = [['credor', 'Credor'], ['empenho', 'Empenho'], ['valor', 'Valor'], ['iss_valor', 'ISS'], ['irrf_valor', 'IRRF'], ['valor_liquido', 'Valor Líquido'], ['mes', 'Mês'], ['referente', 'Referente'], ['data_recebimento', 'Recebido em'],
    ['etapa', 'Etapa'], ['dias', 'Dias na etapa'], ['pago_em', 'Pago em'], ['iss_recolhido_em', 'ISS recolhido em'], ['irrf_recolhido_em', 'IRRF recolhido em'], ['nota', 'Observação'], ['criado_por_nome', 'Lançado por'], ['criado_em', 'Lançado em']];
  // Texto que começa com = + - @ viraria fórmula no Excel: vai com um apóstrofo na frente.
  const cel = v => { const s = v == null ? '' : (typeof v === 'number' ? String(v).replace('.', ',') : String(v).replace(/^[=+\-@\t\r]/, "'$&")); return /[";\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const val = (c, k) => k === 'etapa' ? `${etInfo(c.status).n}. ${etInfo(c.status).label}` : k === 'dias' ? diasNaEtapa(c)
    : ['pago_em', 'iss_recolhido_em', 'irrf_recolhido_em', 'data_recebimento'].includes(k) ? dataDia(c[k]) : k === 'criado_em' ? dataHora(c[k]) : c[k];
  const linhas = [cols.map(c => c[1]).join(';'), ...[...processos.values()].filter(c => c.leitura === 'ok').map(c => cols.map(([k]) => cel(val(c, k))).join(';'))];
  const nome = `processos-${hoje().replace(/\//g, '-')}.csv`, blob = new Blob(['﻿' + linhas.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  return entregarArquivo(blob, nome, new File([blob], nome, { type: 'text/csv' })); // no iPhone, com o app instalado, baixar direto não funciona
}
const ETAPA_ANTIGA = { recebido: 'montagem', pendente_certidao: 'controle', pendente_pagamento: 'pagamento', pago: 'pos_pagamento', devolvido: 'correcao' };
const RX_UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// O mesmo processo já importado (backup sem o número dele): credor, empenho, referente, valor e data do lançamento iguais
const digital = c => [norm(c.credor), tokContrato(c.empenho), norm(c.referente), montante(c), c.criado_em ? Date.parse(c.criado_em) : ''].join('|');
const DO_BACKUP = c => {
  const status = ETAPA_ANTIGA[c.status] || (ETAPAS.some(e => e.id === c.status) ? c.status : 'montagem');
  return {
    credor: c.credor || '', empenho: c.empenho || '', mes: c.mes || '', referente: c.referente || 'N/D', nota: c.nota || '',
    valor: n2(c.valor), iss_valor: n2(c.iss_valor), irrf_valor: n2(c.irrf_valor), valor_liquido: n2(c.valor_liquido),
    status, diarias: ehDiarias(c.credor), leitura: 'ok',
    ...(RX_UUID.test(c.id || '') ? { id: c.id } : {}),
    ...Object.fromEntries(['pago_em', 'iss_recolhido_em', 'irrf_recolhido_em', 'data_recebimento', 'forma_envio'].filter(k => c[k]).map(k => [k, c[k]])),
    ...(c.criado_em || c.criadoEm ? { criado_em: new Date(c.criado_em || c.criadoEm).toISOString() } : {}),
  };
};
async function importarLista(capas) {
  let validas = capas.filter(c => !c.lendo && !c.erro && (c.credor || c.valor != null || c.valor_liquido != null)).map(DO_BACKUP);
  if (!validas.length) { toast('Nada para importar.'); return 0; }
  // Quem não é administrador só pode criar na Montagem
  if (!souAdmin()) validas = validas.map(({ pago_em, iss_recolhido_em, irrf_recolhido_em, forma_envio, ...v }) => ({ ...v, status: 'montagem' }));
  // Importar de novo não repete: confere com o que está no servidor agora
  const lidos = await todasLinhas('processos', ['criado_em', 'id'], 'id, credor, empenho, referente, valor, valor_liquido, criado_em'), ids = new Set(lidos.map(p => p.id)), ja = new Set(lidos.flatMap(p => [digital(normalizar(p)), digital({ ...normalizar(p), criado_em: '' })])), total = validas.length;
  validas = validas.filter(v => !(v.id && ids.has(v.id)) && !ja.has(digital(v)));
  if (!validas.length) { toast(`Nada novo: ${total === 1 ? 'o processo do arquivo já está' : `os ${total} processos do arquivo já estão`} no app.`, 4000); return 0; }
  validas = validas.map(v => ({ id: crypto.randomUUID(), ...v })); // todas as linhas com as mesmas colunas de número
  for (let i = 0; i < validas.length; i += 200) {
    const { error } = await sb.from('processos').insert(validas.slice(i, i + 200), { defaultToNull: false });
    if (error) throw error;
  }
  await carregarTudo();
  return validas.length;
}
// Processos salvos neste aparelho pela versão antiga (antes do servidor)
function lerLocalAntigo() {
  return new Promise(ok => {
    try {
      const r = indexedDB.open('capas-db', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('kv');
      r.onerror = () => ok(null);
      r.onsuccess = () => {
        try {
          const q = r.result.transaction('kv').objectStore('kv').get('state');
          q.onsuccess = () => ok(q.result && Array.isArray(q.result.capas) ? q.result : null); q.onerror = () => ok(null);
        } catch { ok(null); }
      };
    } catch { ok(null); }
  });
}
async function verificarLocalAntigo() {
  if (ls.get('localImportado', false)) return;
  const st = await lerLocalAntigo();
  const n = st ? st.capas.filter(c => !c.lendo && !c.erro).length : 0;
  $('boxLocal').hidden = !n || !podeLancar();
  if (n) $('bLocal').textContent = `Enviar ${n} processo(s) salvos só neste aparelho`;
}

/* ===================== Login e início ===================== */
function mostrar(tela) {
  $('telaConfig').hidden = tela !== 'config';
  $('telaLogin').hidden = tela !== 'login';
  $('telaNome').hidden = tela !== 'nome'; $('telaSemAcesso').hidden = tela !== 'semacesso';
  $('nav').hidden = $('bDiv').hidden = tela !== 'app';
  document.body.classList.toggle('semnav', tela !== 'app');
  if (tela !== 'app') $('bBusca').hidden = $('bNovo').hidden = true;
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', tela === 'app' && s.id === 'tab-' + secaoDe(abaAtual)));
  document.body.classList.toggle('comquadro', tela === 'app' && secaoDe(abaAtual) === 'tombamento');
}
// Divisões do app: cada uma tem as suas abas; Ajustes é comum a todas. Para dar uma função nova a uma divisão:
// 1) criar a <section class="tab" id="tab-xxx"> e o <button data-tab="xxx"> no index.html; 2) incluir 'xxx' em abas e em TITULOS.
// No banco, Compras e Controle Interno são 'pagamento' mais o setor (ver DIV_PAG), e Contratos continua 'contabilidade'.
const DIVISOES = {
  compras: { nome: SETORES.compras, marca: 0, dica: 'Lançar capas, montar os processos e mensalidades', abas: ['processos', 'mensais', 'certidoes', 'lista', 'ajustes'] },
  controle: { nome: SETORES.controle, marca: 1, dica: 'Conferir, emitir pareceres, enviar para pagamento e recolher retenções', get abas() { return ['processos', ...(parAba() ? ['pareceres'] : []), 'mensais', 'certidoes', 'lista', 'ajustes']; } },
  contabilidade: { nome: 'Contratos', marca: 2, dica: 'Contrato, ficha e nota de empenho', abas: ['contabilidade', 'ajustes'] },
  tombamento: { nome: 'Tombamento', marca: 3, dica: 'Bens, plaquetas, inventário e termos',
    get abas() { return [...(tombAdm() ? ['t-bens', 't-inventario', 't-relatorios', 't-normas', 't-configuracao'] : ['t-cadastrar', 't-lancamentos', 't-relatorios']), 'ajustes']; } },
};
// Código de cada divisão na identidade: a posição da barra larga (0 Compras, 1 Controle Interno, 2 Contratos, 3 Tombamento)
const marcaDiv = n => [0, 1, 2, 3].map(i => `<i${i === n ? ' class="a"' : ''}></i>`).join('');
const TITULOS = { processos: 'Processos', pareceres: 'Pareceres', mensais: 'Mensalidades', certidoes: 'Certidões', lista: 'Relatório', ajustes: 'Ajustes', contabilidade: 'Contratos',
  't-bens': 'Bens', 't-inventario': 'Inventário', 't-relatorios': 'Relatórios', 't-normas': 'Normas e rotina', 't-configuracao': 'Configuração', 't-cadastrar': 'Cadastrar bem', 't-lancamentos': 'Meus lançamentos' };
const secaoDe = tab => tab.startsWith('t-') ? 'tombamento' : tab; // as abas t-… são telas de tombamento.html, abertas no mesmo quadro
let divisao = Object.hasOwn(DIVISOES, ls.get('divisao', '')) ? ls.get('divisao') : 'compras'; // a última usada neste aparelho
const filtroDiv = {}; // filtro de Processos em Compras e em Controle; cada divisão começa na própria fila
const ultimaAba = {}; // aba aberta em cada divisão, para voltar a ela
let abaAtual = DIVISOES[divisao].abas[0];
function renderDivisao() {
  const d = DIVISOES[divisao];
  document.querySelectorAll('nav [data-tab]').forEach(b => b.hidden = !d.abas.includes(b.dataset.tab));
  $('divNome').textContent = $('divNomePc').textContent = d.nome; $('divMarca').innerHTML = $('divMarcaPc').innerHTML = marcaDiv(d.marca);
  const varias = minhasDivisoes().length > 1; // com uma só, não há o que trocar
  $('bDivPc').hidden = !varias; $('bDiv').hidden = !varias || $('nav').hidden;
  $('bDiv').setAttribute('aria-label', `Divisão: ${d.nome}. Trocar de divisão`); $('bDivPc').setAttribute('aria-label', `Divisão: ${d.nome}. Trocar de divisão`);
}
function trocarDivisao(k) {
  fecharDivisoes(); if (k === divisao || !podeAbrir(k)) return;
  irPara(DIVISOES[k].abas.includes(ultimaAba[k]) ? ultimaAba[k] : DIVISOES[k].abas[0], k);
}
function abrirDivisoes() {
  $('dvLista').innerHTML = Object.entries(DIVISOES).filter(([k]) => podeAbrir(k)).map(([k, d]) => `<button class="dvop${k === divisao ? ' on' : ''}" data-div="${k}" ${k === divisao ? 'aria-current="true"' : ''}><span class="mdiv" aria-hidden="true">${marcaDiv(d.marca)}</span><span><b>${d.nome}</b><small>${d.dica}</small></span>${k === divisao ? ic('ok') : ''}</button>`).join('');
  $('divSel').classList.add('on'); $('dvLista').querySelector('.on').focus();
}
const fecharDivisoes = () => $('divSel').classList.remove('on');
// div: em qual divisão abrir. Sem ela, fica na atual se a aba existir nela; senão vai para a divisão que tem a aba
function irPara(tab, div) {
  const k = div || (DIVISOES[divisao].abas.includes(tab) ? divisao : Object.keys(DIVISOES).find(k => podeAbrir(k) && DIVISOES[k].abas.includes(tab)));
  if (!k || !podeAbrir(k)) return;
  if (k !== divisao) {
    filtroDiv[divisao] = { f: filtros.p.f, q: filtros.p.q }; divisao = k; ls.set('divisao', k); lote = null;
    if (DIV_PAG.includes(k)) { Object.assign(filtros.p, filtroDiv[k] || { f: 'comigo', q: '' }); limites.p = POR_PAGINA; quadroAbrir = true; }
  }
  ultimaAba[divisao] = abaAtual = tab; renderDivisao();
  document.querySelectorAll('.tab').forEach(s => s.classList.toggle('on', s.id === 'tab-' + secaoDe(tab)));
  document.body.classList.toggle('comquadro', secaoDe(tab) === 'tombamento');
  document.querySelectorAll('nav button').forEach(b => { b.classList.toggle('on', b.dataset.tab === tab); if (b.dataset.tab === tab) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
  atualizarBusca();
  if (tab !== 'processos') lote = null; // sair da aba desmarca
  $('barraLote').hidden = true; if (tab === 'pareceres' && !parAba()) return irPara('processos'); if (usuario && tab === 'processos') renderProcessos();
  document.body.classList.toggle('combarra', (tab === 'lista' && !$('barra').hidden) || !$('barraLote').hidden);
  $('hTitulo').textContent = TITULOS[tab];
  if (usuario && tab !== 'processos') DESENHAR[secaoDe(tab)]?.(); renderAcao();
  if (tab === 'lista') carregarJsPdf().catch(() => { }); // já deixa pronto o gerador do PDF
  if (secaoDe(tab) === 'tombamento') tombAbrir(tab.slice(2));
  $("rolagem").scrollTo(0, 0);
}
// ---- Quadro do Tombamento (tombamento.html). As funções tomb… abaixo são chamadas por tombamento.js
function tombAbrir(tela) {
  const f = $('tombQuadro'), url = `tombamento.html?v=${VERSAO}#${tela}`;
  if (f.contentWindow.tombEquipe) { if (f.contentWindow.location.hash !== '#' + tela) f.contentWindow.location.replace(new URL(url, location.href)); } else f.src = url;
}
function tombFechar() { if ($('tombQuadro').getAttribute('src')) $('tombQuadro').src = 'about:blank'; tombJanela(false); tombSelo(0); }
// Entrega o login e o perfil de quem está no app
function tombLigacao() {
  if (!usuario || !podeAbrir('tombamento')) return null;
  return { sb, id: usuario.id, nome: meuPerfil().nome, adm: tombAdm(), dono: souDono(), fixo: id => { const p = perfis.get(id); return !!(p?.admin || p?.dono); } }; // fixo: acesso total, não se edita no Tombamento
}
function tombMudou(tela) { if (secaoDe(abaAtual) === 'tombamento' && abaAtual !== 't-' + tela) irPara('t-' + tela, 'tombamento'); }
function tombSelo(n) { $('navTomb').textContent = n; $('navTomb').hidden = !n; }
function tombJanela(aberta) { document.body.classList.toggle('tombjan', aberta); document.querySelector('header').inert = $('nav').inert = aberta; }
async function tombSalvar(blob, nome) {
  nome = nome.replace(/[\\/:*?"<>|]/g, '');
  const tipo = /\.pdf$/i.test(nome) ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  if (await entregarArquivo(blob, nome, new File([blob], nome, { type: tipo })) === 'baixou') toast('Arquivo baixado: ' + nome);
}
// Nome é obrigatório: pelo menos 3 letras (sem contar espaços).
const nomeValido = n => (n || '').replace(/\s/g, '').length >= 3;
async function entrouNoApp(user) {
  usuario = user;
  try { await carregarPerfis(); } catch { }
  if (perfis.size && !nomeValido(meuPerfil().nome)) { pedirNome(); return; }
  if (!minhasDivisoes().length) { semAcesso(); assinarTempoReal(); return; }
  mostrar('app'); abrirPermitida(); carga = 'lendo'; jaIniciou = false; render();
  assinarTempoReal(); // antes da carga: nenhuma mudança da equipe se perde entre uma coisa e outra
  await recarregarTudo();
}
function aposPrimeiraCarga() {
  if (!nomeValido(meuPerfil().nome)) { pedirNome(); return; }
  if (!minhasDivisoes().length) { semAcesso(); return; } // o perfil só chegou agora (a primeira tentativa falhou)
  if (!podeAbrir(divisao)) abrirPermitida();
  verificarLocalAntigo();
  sincronizarPush();
  iniciarPasta(); ppIniciar();
  if (linkPendente) { const l = linkPendente; linkPendente = null; abrirLink(l); }
}
// Endereço que vem no aviso do celular: ./?processo=<id>, ./?filtro=comigo, ./?aba=mensais
let linkPendente = null;
function abrirLink(url) {
  const q = new URL(url, location.href).searchParams, id = q.get('processo'), aba = q.get('aba');
  if (!usuario || !jaIniciou) { linkPendente = url; return; }
  if (temDigitado()) { toast('Salve ou feche o processo aberto para ver o do aviso.', 5000); return; }
  if (editId) fecharEditor(true);
  if (id) {
    irPara('processos');
    if (processos.has(id)) abrirEditor(id); else toast('Este processo não existe mais.', 4000);
  } else if (q.get('filtro') === 'comigo') { irPara('processos'); filtros.p.f = 'comigo'; filtros.p.q = ''; renderProcessos(); }
  else if (aba && $('tab-' + aba)) { irPara(aba); render(); }
}
// O que eu posso abrir mudou enquanto o app estava aberto
const acessoAtual = () => minhasDivisoes().join() + '|' + souAdmin() + '|' + tombAdm() + '|' + (meuPerfil().tomb_uns || []).join() + '|' + parPode() + '|' + meuPerfil().cont_papel;
function abrirPermitida() { if (podeAbrir(divisao)) irPara(DIVISOES[divisao].abas.includes(abaAtual) ? abaAtual : DIVISOES[divisao].abas[0], divisao); else { const k = minhasDivisoes()[0]; irPara(DIVISOES[k].abas[0], k); } }
function semAcesso() {
  limparDados(); jaIniciou = false; faixa(''); $('hTitulo').textContent = 'ProCont';
  $('esEmail').textContent = usuario.email || ''; $('esNome').textContent = meuPerfil().nome; $('esInfo').textContent = 'Avise quem administra que você já entrou.';
  mostrar('semacesso');
}
// O tempo real abre o app na hora; esta conferência cobre a conexão que caiu
let verificando = false;
async function verificarLiberacao(manual) {
  if (!usuario || $('telaSemAcesso').hidden || verificando) return;
  verificando = true; if (manual) { $('bEsVer').disabled = true; $('esInfo').textContent = 'Verificando…'; }
  try {
    await carregarPerfis();
    if (minhasDivisoes().length) { if (!$('telaSemAcesso').hidden) await aplicarAcesso(); }
    else if (manual) $('esInfo').textContent = `Ainda não liberado (verificado às ${new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}).`;
  } catch { if (manual) $('esInfo').textContent = 'Sem conexão. Tente de novo.'; }
  finally { verificando = false; $('bEsVer').disabled = false; }
}
setInterval(() => { if (!document.hidden) verificarLiberacao(false); }, 30000);
async function aplicarAcesso() {
  if (!nomeValido(meuPerfil().nome)) return; // ainda na tela do nome
  const esperava = !$('telaSemAcesso').hidden;
  fecharDivisoes(); fecharMover(); fecharAcesso(); if (editId) { editNovo = false; await fecharEditor(false); }
  tombFechar();
  if (!minhasDivisoes().length) { semAcesso(); return; }
  contLimpar(); if (!temPagamento()) limparDados();
  mostrar('app'); abrirPermitida(); renderAjustes(); toast(esperava ? 'Acesso liberado. Bem-vindo ao app.' : 'O seu acesso foi alterado.', 4000);
  await recarregarTudo();
}
function limparDados() {
  ppLimpar();
  contLimpar();
  processos = new Dados(); mensais = new Dados(); mensaisMeses = new Dados(); certidoes = new Dados(); credores = new Dados(); idxCert = null; idxDup = null;
  cFila = []; pasta = null; pastaArqs = []; pastaPend = []; mSel = null; mVinc = false; selecao.clear(); salvarSelecao();
  carga = 'nao'; limparTelas();
}
// Tudo o que mostra dados: nada fica na página para quem entrar depois (ou para quem perdeu o acesso)
function limparTelas() {
  for (const i of ['cRev', 'cPastaEmp', 'cPasta', 'crLista', 'cLista', 'cPainel', 'pLista', 'pResumo', 'lLista', 'mLista', 'mResumo', 'mDet', 'aEquipe', 'edInfo', 'edHist', 'edMensal', 'edEmpenho', 'edRet', 'edEtapa', 'edAcoes', 'edChecagem', 'csLista', 'mvDesc', 'pdTexto', 'edTit', 'edCredorDica', 'lOrdem', 'pSit', 'nvLista', 'lChips', 'esLista', 'acUns', 'acQuem', 'esEmail', 'esNome', 'pOnde', 'pLoteBar', 'barraLote', 'pQuadro']) { $(i).innerHTML = $(i)._html = ''; $(i)._itens = $(i)._casca = null; }
  lote = null; $('barra').hidden = $('barraLote').hidden = true; preencherCampos({}); definirCredorForm(''); atualizarListaCredores();
}
function pedirNome() {
  $('nErro').textContent = ''; $('nNome').value = '';
  $('hTitulo').textContent = 'ProCont';
  mostrar('nome'); $('nNome').focus();
}
async function salvarNome(nome) {
  nome = nome.trim().replace(/\s+/g, ' ');
  if (!nomeValido(nome)) return 'Escreva seu nome (pelo menos 3 letras).';
  const { data, error } = await sb.from('perfis').update({ nome }).eq('id', usuario.id).select();
  if (error || !data.length) return 'Erro: ' + (error ? msgErro(error) : 'perfil não encontrado');
  perfis.set(usuario.id, data[0]);
  return '';
}
function saiuDoApp() {
  fecharAcesso(); $('navAj').hidden = $('boxEspera').hidden = true; tombFechar(); for (const o of [ultimaAba, filtroDiv]) for (const k in o) delete o[k];
  filtros.p.f = 'comigo'; filtros.p.q = filtros.p.busca = filtros.l.busca = ''; $('pBusca').value = $('lBusca').value = $('cBusca').value = $('crBusca').value = ''; buscaAberta.p = buscaAberta.l = false;
  manualId = null; envioFalhou.clear();
  fecharDivisoes(); fecharMover(); editId = null; editNovo = false; editEtapa = null; edBase = null; $('sheet').classList.remove('on');
  clearTimeout(recarregarT); carga = 'nao'; cargaAtual = null; jaIniciou = false; faixa('');
  usuario = null; processos = new Dados(); entrouEm = new Map(); perfis = new Dados(); mensais = new Dados(); mensaisMeses = new Dados(); mFormId = undefined;
  // nada da conta anterior fica para quem entrar depois neste aparelho
  certidoes = new Dados(); credores = new Dados(); idxCert = null; idxDup = null; cFila = []; pasta = null; pastaArqs = []; pastaPend = []; pastaInfo = ''; mSel = null; mVinc = false;
  ppLimpar(); parLimparTudo(); contLimpar(); selecao.clear(); salvarSelecao(); fecharPedido(null); fecharSeletorCredor();
  limparTelas();
  if (canal) { const ch = canal; canal = null; sb.removeChannel(ch); }
  $('hInfo').textContent = ''; $('hTitulo').textContent = 'ProCont';
  abaAtual = 'processos'; // quem entrar depois começa pela primeira aba
  mostrar('login');
}

/* ===================== Eventos ===================== */
parLigar();
document.querySelector('nav').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) irPara(b.dataset.tab); });
$('bDiv').onclick = $('bDivPc').onclick = abrirDivisoes;
$('dvX').onclick = fecharDivisoes;
$('divSel').addEventListener('click', e => { if (e.target === $('divSel')) { fecharDivisoes(); return; } const b = e.target.closest('[data-div]'); if (b) trocarDivisao(b.dataset.div); });
$('fLogin').addEventListener('submit', async e => {
  e.preventDefault(); $('lErro').textContent = ''; $('bEntrar').disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email: $('lEmail').value.trim(), password: $('lSenha').value });
  $('bEntrar').disabled = false;
  if (error) { $('lErro').textContent = msgErro(error); $('lSenha').value = ''; $('lSenha').focus(); return; }
  $('lSenha').value = ''; // a entrada no app vem pelo aviso de login (onAuthStateChange)
});
$('fotos').onchange = e => { const f = [...e.target.files]; e.target.value = ''; aoEscolherFotos(f); };

function ligarFiltro(k, chips, busca, rend) {
  const usar = f => { filtros[k].f = f; limites[k] = POR_PAGINA; if (k === 'p') quadroAbrir = true; rend(); };
  $(chips).addEventListener('click', e => { const b = e.target.closest('button'); if (b) usar(b.dataset.f); });
  $(chips).addEventListener('change', e => { const s = e.target.closest('[data-fsel]'); if (s) usar(s.value || 'todos'); });
  $(busca).oninput = e => { filtros[k].busca = e.target.value; limites[k] = POR_PAGINA; rend(); };
}
document.addEventListener('click', e => {
  const b = e.target.closest('[data-mais]'); if (!b) return;
  e.preventDefault(); limites[b.dataset.mais] += POR_PAGINA; render();
});
$('pBusca').oninput = e => { filtros.p.busca = e.target.value; limites.p = POR_PAGINA; renderProcessos(); };
ligarFiltro('l', 'lChips', 'lBusca', renderLista);

// Busca escondida atrás da lupa do cabeçalho (sobra espaço para os cartões). Com texto digitado, fica sempre à mostra.
const buscaAberta = { p: false, l: false };
const abaBusca = () => ({ processos: 'p', lista: 'l' })[abaAtual];
function atualizarBusca() {
  const k = abaBusca();
  $('bBusca').hidden = !k || $('nav').hidden || pc;
  for (const [kk, id] of [['p', 'pBusca'], ['l', 'lBusca']]) $(id).hidden = !(pc || buscaAberta[kk] || filtros[kk].busca);
  const aberta = !!k && !$(k === 'p' ? 'pBusca' : 'lBusca').hidden;
  $('bBusca').classList.toggle('on', aberta);
  $('bBusca').setAttribute('aria-expanded', aberta);
}
$('bBusca').onclick = () => {
  const k = abaBusca(); if (!k) return;
  const inp = $(k === 'p' ? 'pBusca' : 'lBusca');
  buscaAberta[k] = inp.hidden;
  if (!buscaAberta[k] && filtros[k].busca) { inp.value = ''; filtros[k].busca = ''; limites[k] = POR_PAGINA; render(); }
  atualizarBusca();
  if (buscaAberta[k]) inp.focus();
};

$('bVerSenha').onclick = () => {
  const s = $('lSenha'), ver = s.type === 'password';
  s.type = ver ? 'text' : 'password';
  $('bVerSenha').setAttribute('aria-pressed', ver);
  $('bVerSenha').setAttribute('aria-label', ver ? 'Esconder senha' : 'Mostrar senha');
};

// Toque na foto da capa: amplia em tela cheia; toque de novo fecha.
$('edFoto').onclick = () => $('edFoto').classList.toggle('zoom');
$('pResumo').addEventListener('click', e => { const a = e.target.closest('[data-ir]'); if (!a) return; e.preventDefault(); filtros.p.q = a.dataset.ir; renderProcessos(); });

$('pLista').addEventListener('click', e => {
  if (e.target.closest('[data-limpa]')) { filtros.p = { f: 'todos', busca: '', q: '' }; $('pBusca').value = ''; limites.p = POR_PAGINA; atualizarBusca(); renderProcessos(); return; }
  const o = e.target.closest('[data-ord]');
  if (o) { const k = o.dataset.ord; ordem = { col: k, asc: ordem.col === k ? !ordem.asc : ['credor', 'etapa'].includes(k) }; ls.set('ordemPC', ordem); renderProcessos(); return; }
  const m = e.target.closest('[data-mv]'); if (m) { abrirMover(m.dataset.mv, m.dataset.para); return; }
  const v = e.target.closest('[data-volta]'); if (v) { abrirVolta(v.dataset.volta); return; }
  const it = e.target.closest('.proc, tr[data-id]'); if (!it) return;
  if (lote) { marcarLote(it.dataset.id); return; }
  abrirEditor(it.dataset.id);
});
$('pLoteBar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.hasAttribute('data-ltodos')) { const st = etapaLote(); filtrar(filtros.p).filter(c => c.status === st && podeLote(c)).forEach(c => lote.add(c.id)); }
  else lote = b.hasAttribute('data-lon') ? new Set() : null;
  renderProcessos();
});
$('barraLote').addEventListener('click', e => { const b = e.target.closest('[data-lmover]'); if (b) abrirMoverLote(b.dataset.lmover); });
$('pOnde').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  filtros.p.f = b.dataset.onde; if (filtros.p.f === 'concluido' || filtros.p.q === 'concluido') filtros.p.q = ''; limites.p = POR_PAGINA; quadroAbrir = true;
  renderProcessos();
});
$('lLista').addEventListener('change', e => {
  const c = e.target.closest('[data-chk]'); if (!c) return;
  if (c.checked) selecao.add(c.dataset.chk); else selecao.delete(c.dataset.chk);
  salvarSelecao(); renderLista();
});
$('bSelVis').onclick = () => { visLista().forEach(c => selecao.add(c.id)); salvarSelecao(); renderLista(); };
$('lOrdem').addEventListener('change', e => {
  const s = e.target;
  if (s.matches('[data-lper]')) ls.set('relPer', relPer = s.value);
  else if (s.matches('[data-lord]')) ls.set('relOrd', relOrd = s.value);
  else return;
  limites.l = POR_PAGINA; renderLista();
});
$('lOrdem').addEventListener('click', e => {
  if (!e.target.closest('[data-lpad]')) return;
  ls.set('relPer', relPer = 'todos'); ls.set('relOrd', relOrd = 'recente'); filtros.l.f = 'todos'; limites.l = POR_PAGINA; renderLista();
});
$('bLimpar').onclick = () => { selecao.clear(); salvarSelecao(); renderLista(); };
$('bPdf').onclick = compartilharPDF;
$('titulo').value = ls.get('titulo', 'Pagamento');
$('titulo').oninput = e => ls.set('titulo', e.target.value);

$('edX').onclick = tentarFecharEditor;
$('sheet').addEventListener('click', e => {
  if (e.target === $('sheet')) { tentarFecharEditor(); return; }
  const m = e.target.closest('[data-mv]'); if (m) { abrirMover(m.dataset.mv, m.dataset.para); return; }
  const v = e.target.closest('[data-volta]'); if (v) { abrirVolta(v.dataset.volta); return; }
  const d = e.target.closest('[data-desf]'); if (d) { desfazer(d.dataset.desf); return; }
  const u = e.target.closest('[data-usar]'); if (u) { $('e_credor').value = u.dataset.usar; atualizarRotulos(); dicaCredor(); return; }
  const r = e.target.closest('[data-rec]'); if (r && editId) { recolher(editId, r.dataset.rec, r.dataset.marcar === '1'); }
});
$('edSalvar').onclick = salvarEditor;
$('edExcluir').onclick = async () => { const id = editId, novo = editNovo; if (await excluir(id, !novo) !== false) { editNovo = false; fecharEditor(false); } };
$('edReler').onclick = async () => {
  const id = editId;
  if (processos.get(id)?.leitura === 'ok') { if (!await confirmar('Ler a capa de novo?', 'O que está nos campos, inclusive o que foi corrigido à mão, será trocado pela nova leitura.', 'Ler de novo')) return; }
  else if (temDigitado() && !await confirmarDescarte()) return;
  if (editId !== id) return;
  await fecharEditor(false);
  try { await atualizar(id, { leitura: 'lendo', leitura_erro: '' }); await pedirLeitura(id); } catch (e) { toast('Erro: ' + msgErro(e)); }
};
CAMPOS_VALOR.forEach(i => $(i).oninput = previaChecagem);
// Ao sair do campo, mostra como o valor foi entendido ("1.250" vira "1.250,00")
[...CAMPOS_VALOR, 'f_valor'].forEach(i => $(i).addEventListener('change', e => { const n = parseNum(e.target.value); if (n != null) e.target.value = fmtIn(n); }));
$('e_credor').oninput = () => { atualizarRotulos(); dicaCredor(); renderEdMensal(); };
$('e_referente').addEventListener('input', renderEdMensal);
for (const i of ['e_empenho', 'e_valor']) $(i).addEventListener('input', renderEdMensal);
$('edEmpenho').addEventListener('click', e => {
  const v = e.target.closest('[data-empver]'), u = e.target.closest('[data-empusar]'); if (v) return contVerArquivo(v.dataset.empver);
  if (!u || $('e_empenho').disabled) return; $('e_empenho').value = u.dataset.empusar; $('e_empenho').dispatchEvent(new Event('input', { bubbles: true }));
  if (!$('e_referente').value.trim() && u.dataset.empct) { $('e_referente').value = 'Contrato ' + u.dataset.empct; $('e_referente').dispatchEvent(new Event('input', { bubbles: true })); }
});
$('crBusca').oninput = renderCredores;
// Mensalidades
$('mAnt').onclick = () => { mMes = somaMes(mMes, -1); renderMensais(); };
$('mProx').onclick = () => { mMes = somaMes(mMes, 1); renderMensais(); };
$('mHoje').onclick = () => { mMes = mesAtual(); renderMensais(); };
$('bNovaMensal').onclick = () => abrirFormMensal(null);
$('mCancelar').onclick = () => { mFormId = undefined; renderMensais(); };
$('mSalvar').onclick = () => salvarMensal(false);
$('mSalvarOutro').onclick = () => salvarMensal(true);
$('mExcluir').onclick = excluirMensal;
// Atrasada fora da grade: leva a grade até aquele mês
$('mResumo').addEventListener('click', e => { const a = e.target.closest('[data-mes]'); if (a) { e.preventDefault(); const f = somaMes(a.dataset.mes, nMesesGrade() - 1); mMes = f < mesAtual() ? f : mesAtual(); renderMensais(); } });
// Célula da grade (ou nome do credor = mês atual, ou o último ativo da grade): abre o detalhe
function escolherCelula(id, mes) {
  mVinc = false;
  mSel = mSel && mSel.id === id && mSel.mes === mes ? null : { id, mes };
  renderMensais();
  if (mSel) $('mDet').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}
$('mLista').addEventListener('click', e => {
  const t = e.target.closest('[data-mtog]');
  if (t) {
    const k = t.dataset.mtog, abrir = mRecolhidos.has(k);
    if (abrir) mRecolhidos.delete(k); else { mRecolhidos.add(k); if (mSel && norm(mensais.get(mSel.id)?.credor) === k) { mSel = null; mVinc = false; } }
    guardarRecolhidos(); renderMensais();
    $('mLista').querySelector(`[data-mtog="${CSS.escape(k)}"].mtog`)?.focus({ preventScroll: true });
    return;
  }
  const td = e.target.closest('[data-mtodos]');
  if (td) {
    const ks = new Set([...mensais.values()].map(m => norm(m.credor)));
    if (td.dataset.mtodos === 'rec') { ks.forEach(k => mRecolhidos.add(k)); mSel = null; mVinc = false; } else mRecolhidos.clear();
    guardarRecolhidos(); renderMensais(); return;
  }
  const n = e.target.closest('[data-mnovo]'); if (n) { novoContratoDoCredor(Number(n.dataset.mnovo)); return; }
  const c = e.target.closest('[data-mcel]');
  if (c) { const [id, mes] = c.dataset.mcel.split('|'); escolherCelula(Number(id), mes); return; }
  const l = e.target.closest('[data-mlin]'); if (!l) return;
  const m = mensais.get(Number(l.dataset.mlin)); if (!m) return;
  const meses = mesesDaGrade().filter(mm => ativaEm(m, mm)), hoje = mesAtual();
  escolherCelula(m.id, meses.includes(hoje) ? hoje : meses.filter(mm => mm <= hoje).pop() || meses[0]);
});
$('mDet').addEventListener('click', async e => {
  const b = e.target.closest('button'); if (!b || !mSel) return;
  const id = mSel.id, mes = mSel.mes;
  try {
    if (b.hasAttribute('data-mfechar')) { mSel = null; mVinc = false; renderMensais(); }
    else if (b.dataset.mabrir) abrirEditor(b.dataset.mabrir);
    else if (b.dataset.mvcanc) { mVinc = false; renderDetMensal(); }
    else if (b.dataset.mvok) {
      const sel = $('mvsel'); if (!sel?.value) return;
      b.disabled = true;
      try { await gravarMes(id, mes, { dispensada: false, solicitada: false, processo_id: sel.value }); toast('Processo vinculado a ' + nomeMes(mes) + '.'); }
      finally { b.disabled = false; }
    }
    else if (b.dataset.medit) abrirFormMensal(id);
    else if (b.dataset.mnovo) novoContratoDoCredor(id);
    else if (b.dataset.mvinc) { mVinc = true; mVincSel = ''; renderDetMensal(); }
    else if (b.dataset.mdisp) {
      const motivo = await pedir({ titulo: `Dispensar em ${nomeMes(mes)}`, texto: mensais.get(id)?.credor || '', rotulo: 'Motivo (opcional)', ok: 'Dispensar' });
      if (motivo == null) return;
      await gravarMes(id, mes, { dispensada: true, solicitada: false, processo_id: null, motivo: motivo.trim() }); toast('Dispensada em ' + nomeMes(mes) + '.');
    } else if (b.dataset.msol) {
      const obs = await pedir({ titulo: 'Fatura solicitada', texto: `${mensais.get(id)?.credor || ''}, ${nomeMes(mes)}`, rotulo: 'Observação (opcional)', ok: 'Marcar solicitada' });
      if (obs == null) return;
      await gravarMes(id, mes, { dispensada: false, solicitada: true, processo_id: null, motivo: obs.trim() }); toast('Marcada como solicitada.');
    } else if (b.dataset.mdesv) { await apagarMes(id, mes); toast('Desfeito.'); }
  } catch (er) { toast(msgErro(er), 4000); }
});
// Certidões
$('bCertPdf').onclick = () => $('cArq').click();
$('cArq').onchange = e => { const f = [...e.target.files]; e.target.value = ''; lerPdfsCertidoes(f); };
$('bCertManual').onclick = () => novaCertidaoManual();
$('cValArq').onchange = async e => {
  const f = e.target.files[0], id = cValId; e.target.value = ''; cValId = null; if (!f || !certidoes.has(id)) return;
  try { await gravarValidacao(id, f); redesenharEdicao(id); toast('Validação anexada.'); } catch (er) { toast(msgErro(er), 4000); }
};
const redesenharEdicao = id => { const it = cFila.find(x => x.id === id); if (it) redesenharRev(it); };
async function removerValidacao(id) {
  if (!await confirmar('Remover a validação?', 'A certidão continua no app, só o PDF da validação é apagado.', 'Remover', true)) return;
  try { await gravarValidacao(id, null); redesenharEdicao(id); toast('Validação removida.'); } catch (er) { toast(msgErro(er), 4000); }
}
$('bCertPasta').onclick = escolherPasta;
$('cPastaArq').onchange = e => { const f = [...e.target.files].filter(x => /\.pdf$/i.test(x.name)); e.target.value = ''; if (f.length) importarDaPasta(f); else toast('Nenhum PDF nesta pasta.'); };
$('cData').onchange = e => { cData = e.target.value; ls.set('cData', cData); renderCertidoes(); };
$('cBusca').oninput = () => { cLimite = 100; renderCertidoes(); };
$('cVisoes').addEventListener('click', e => { const b = e.target.closest('[data-cvis]'); if (b) { cVisao = b.dataset.cvis; ls.set('cVisao', cVisao); renderCertidoes(); } });
const redesenharRev = it => { const el = document.querySelector(`[data-ck="${it.k}"]`); if (el) el.outerHTML = cartaoRev(it); };
$('tab-certidoes').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.cfil !== undefined) { cFiltro = b.dataset.cfil && cFiltro !== b.dataset.cfil ? b.dataset.cfil : null; cVisao = 'empresas'; ls.set('cVisao', cVisao); cAberta = null; cLimite = 100; renderCertidoes(); return; }
  if (b.dataset.cemp !== undefined) { cAberta = cAberta === b.dataset.cemp ? null : b.dataset.cemp; renderCertidoes(); return; }
  if (b.dataset.cempAg !== undefined) { cVisao = 'empresas'; ls.set('cVisao', cVisao); cFiltro = null; $('cBusca').value = ''; cAberta = b.dataset.cempAg; cSemVal = false; renderCertidoes();
    document.querySelector('.cdet')?.scrollIntoView({ block: 'center', behavior: 'smooth' }); return; }
  if (b.hasAttribute('data-cfechar')) { cAberta = null; renderCertidoes(); return; }
  if (b.hasAttribute('data-cmais')) { cLimite += 100; renderCertidoes(); return; }
  if (b.dataset.cren) { renovarCertidao(b.closest('[data-cdet]').dataset.cdet, b.dataset.cren); return; }
  if (b.hasAttribute('data-cemi')) { completarEmissao(); return; }
  if (b.dataset.cnova) { novaCertidaoManual(b.dataset.cnova); return; }
  if (b.dataset.cver) { const c = certidoes.get(Number(b.dataset.cver)); if (c) verPdfCertidao(c.arquivo, c.pagina); return; }
  if (b.id === 'cSemVal') { cSemVal = !cSemVal; cAberta = null; cLimite = 100; renderCertidoes(); return; }
  if (b.dataset.chist) { cHist = cHist === b.dataset.chist ? null : b.dataset.chist; renderCertidoes(); return; }
  if (b.dataset.cval) { const c = certidoes.get(Number(b.dataset.cval)); if (c?.validacao) verPdfCertidao(c.validacao); return; }
  if (b.dataset.canx) { cValId = Number(b.dataset.canx); $('cValArq').click(); return; }
  if (b.dataset.crmv) { removerValidacao(Number(b.dataset.crmv)); return; }
  if (b.dataset.cedit) { editarCertidao(Number(b.dataset.cedit)); return; }
  if (b.dataset.cdel) { excluirCertidao(Number(b.dataset.cdel)); return; }
  if (b.id === 'cSalvarTodas') { salvarTodasCertidoes(); return; }
  if (b.id === 'cDescartarTodas') { confirmar('Descartar as certidões não salvas?', '', 'Descartar', true).then(s => { if (s) { marcarFeitos(cFila.filter(x => x.chave).map(x => x.chave)); cFila = []; renderCertidoes(); } }); return; }
  if (b.hasAttribute('data-cpver')) { verificarPasta(true); return; }
  if (b.hasAttribute('data-cptroca')) { escolherPasta(); return; }
  if (b.hasAttribute('data-cpdesl')) { desligarPasta(); return; }
  if (b.hasAttribute('data-cptodas')) { [...pastaPend].forEach(confirmarEmpresaPasta); return; }
  const pe = pastaPend[b.closest('[data-cpi]')?.dataset.cpi];
  if (pe) {
    if (b.hasAttribute('data-cpok')) confirmarEmpresaPasta(pe);
    else if (b.hasAttribute('data-cpign')) ligarEmpresaPasta(pe, { ignorar: true });
    else if (b.hasAttribute('data-cpesc')) abrirSeletorCredor(pe.sug, nome => { pe.sug = nome; renderPasta(); });
    return;
  }
  const it = itemFila(b); if (!it) return;
  if (b.hasAttribute('data-csalvar')) { b.disabled = true; salvarCertidao(it).finally(() => { b.disabled = false; renderCertidoes(); }); }
  else if (b.hasAttribute('data-cdescartar')) { if (it.chave) marcarFeitos([it.chave]); cFila = cFila.filter(x => x !== it); renderCertidoes(); }
  else if (b.hasAttribute('data-cverfila')) verPdfCertidao(it.arq?.path || it.arquivo, it.pagina, it.arq && !it.arq.path ? it.arq.blob : null);
  else if (b.hasAttribute('data-ccred')) abrirSeletorCredor(it.credor, nome => { it.credor = nome; redesenharRev(it); });
  else if (b.hasAttribute('data-cusar')) { it.credor = credorCadastrado(it.lido) || it.lido; redesenharRev(it); }
});
const campoRev = e => {
  const f = e.target.dataset.cf, it = itemFila(e.target); if (!f || !it) return;
  it[f] = e.target.value;
  if (f === 'tipo') e.target.closest('[data-ck]').querySelector('[data-cdesc]').hidden = it.tipo !== 'outra';
};
$('cRev').addEventListener('input', campoRev);
$('cRev').addEventListener('change', campoRev);
// Seletor de credores
$('f_credorBtn').onclick = () => abrirSeletorCredor($('f_credor').value, definirCredorForm);
$('csX').onclick = fecharSeletorCredor;
$('credSel').addEventListener('click', e => { if (e.target === $('credSel')) fecharSeletorCredor(); });
$('csBusca').oninput = () => { $('csErro').textContent = ''; renderSeletorCredor(); };
$('csBusca').addEventListener('keydown', e => {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const novo = $('csNovo').querySelector('[data-csnovo]'), itens = $('csLista').querySelectorAll('[data-csesc]');
  if (itens.length === 1) itens[0].click(); else if (novo && !itens.length) novo.click();
});
$('csNovo').addEventListener('click', e => { if (e.target.closest('[data-csnovo]')) cadastrarCredor(); });
$('csLista').addEventListener('click', async e => {
  const b = e.target.closest('[data-csesc], [data-csren], [data-csdel]'); if (!b) return;
  const c = credores.get(Number(b.dataset.csesc || b.dataset.csren || b.dataset.csdel)); if (!c) return;
  if (b.dataset.csesc) { escolherCredor(c.nome); return; }
  try {
    if (b.dataset.csren) {
      const novo = await pedir({ titulo: 'Renomear credor', rotulo: 'Nome correto', valor: c.nome, ok: 'Renomear',
        texto: 'Os processos, mensalidades e certidões com este nome também são corrigidos. Se o nome já existir na lista, os dois viram um só.' });
      if (novo == null || !novo.trim() || novo.trim() === c.nome) return;
      await chamar('renomear_credor', { p_id: c.id, p_nome: novo.trim() });
      if (csAtual && norm(csAtual) === norm(c.nome)) csAtual = novo.trim();
      if (norm($('f_credor').value) === norm(c.nome)) definirCredorForm(novo.trim().replace(/\s+/g, ' '));
      await carregarTudo(); renderSeletorCredor(); toast('Credor renomeado.');
    } else {
      if (!await confirmar('Excluir da lista de credores?', `${c.nome}\nOs processos e mensalidades continuam com o nome como está.`, 'Excluir', true)) return;
      await chamar('excluir_credor', { p_id: c.id });
      credores.delete(c.id); atualizarListaCredores(); toast('Removido da lista.');
    }
  } catch (er) { $('csErro').textContent = msgErro(er); }
});
$('mDet').addEventListener('change', e => {
  const s = e.target.closest('[data-mvsel]'); if (!s) return;
  mVincSel = s.value; renderDetMensal();
});

$('crLista').addEventListener('click', async e => {
  const b = e.target.closest('[data-crren], [data-crdel]'); if (!b) return;
  const c = credores.get(Number(b.dataset.crren || b.dataset.crdel)); if (!c) return;
  try {
    if (b.dataset.crren) {
      const novo = await pedir({ titulo: 'Renomear credor', rotulo: 'Nome correto', valor: c.nome, ok: 'Renomear',
        texto: 'Os processos, mensalidades e certidões com este nome também são corrigidos. Se o nome já existir na lista, os dois viram um só.' });
      if (novo == null || !novo.trim() || novo.trim() === c.nome) return;
      await chamar('renomear_credor', { p_id: c.id, p_nome: novo.trim() });
      await carregarTudo(); toast('Credor renomeado.');
    } else {
      if (!await confirmar('Remover da lista de credores?', `${c.nome}\nOs processos continuam com o nome como está.`, 'Remover', true)) return;
      await chamar('excluir_credor', { p_id: c.id });
      credores.delete(c.id); atualizarListaCredores(); toast('Removido da lista.');
    }
  } catch (er) { toast(msgErro(er), 4000); }
});
$('e_data_recebimento').oninput = avisoReceb;

$('pdOk').onclick = () => {
  if (!pdFim) return;
  const v = pdFim.campo ? $('pdValor').value : '';
  if (pdFim.obrigatorio && !v.trim()) { $('pdErro').textContent = 'Preencha o campo.'; $('pdValor').focus(); return; }
  fecharPedido(v);
};
$('pdCanc').onclick = $('pdX').onclick = () => fecharPedido(null);
$('pedido').addEventListener('click', e => { if (e.target === $('pedido')) fecharPedido(null); });
$('pdValor').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); $('pdOk').click(); } });
$('mvX').onclick = fecharMover;
$('mover').addEventListener('click', e => { if (e.target === $('mover')) fecharMover(); });
$('mvOk').onclick = confirmarMover;

$('modelo').value = ls.get('modelo', 'claude-opus-5-5');
$('modelo').onchange = e => { ls.set('modelo', e.target.value); toast('Modelo salvo.'); };
$('tema').value = ls.get('tema', 'claro');
$('tema').onchange = e => { ls.set('tema', e.target.value); aplicarTema(); };
$('diasParado').value = String(diasParado());
$('diasParado').onchange = e => { ls.set('diasParado', diasParadoVal = Number(e.target.value)); geracao++; render(); toast('Alerta ajustado.'); };
$('bSalvarNome').onclick = async () => {
  const erro = await salvarNome($('aNome').value);
  if (erro) { toast(erro); return; }
  renderAjustes(); render(); toast('Nome salvo.');
};
$('fNome').addEventListener('submit', async e => {
  e.preventDefault(); $('nErro').textContent = ''; $('bNome').disabled = true;
  const erro = await salvarNome($('nNome').value);
  $('bNome').disabled = false;
  if (erro) { $('nErro').textContent = erro; $('nNome').focus(); return; }
  entrouNoApp(usuario);
});
// 'local': sai só deste aparelho. Sem isso, sair do celular derrubava também o computador
$('bNomeSair').onclick = () => sb.auth.signOut({ scope: 'local' });
$('bSairSem').onclick = () => sb.auth.signOut({ scope: 'local' });
$('tab-ajustes').addEventListener('click', e => { const b = e.target.closest('[data-acesso]'); if (b) abrirAcesso(b.dataset.acesso); });
$('acX').onclick = fecharAcesso; $('acTirar').onclick = tirarAcesso;
$('acesso').addEventListener('click', e => { if (e.target === $('acesso')) fecharAcesso(); });
$('fAcesso').addEventListener('change', () => { $('acErro').textContent = ''; estadoAcesso(); });
$('fAcesso').addEventListener('submit', e => { e.preventDefault(); salvarAcesso(); });
$('bEsVer').onclick = () => verificarLiberacao(true);
$('bEsNome').onclick = () => { pedirNome(); $('nNome').value = meuPerfil().nome || ''; };
// sair: este aparelho deixa de receber os avisos desta conta (quem entrar depois liga de novo)
$('bSair').onclick = async () => { if (await confirmar('Sair desta conta?', '', 'Sair', true)) { await desativarPush().catch(() => { }); await sb.auth.signOut({ scope: 'local' }); } };
// Notificações
$('bPushAtivar').onclick = () => {
  $('pushErro').textContent = '';
  ativarPush().then(st => { if (st === 'on') toast('Notificações ativadas.'); renderPush(); })
    .catch(e => { $('pushErro').textContent = 'Não foi possível ativar: ' + msgErro(e); renderPush(); });
};
$('bPushDesativar').onclick = async () => {
  ls.set('pushDesligado', true); $('pushErro').textContent = '';
  await desativarPush().catch(() => { }); renderPush(); toast('Notificações desativadas neste aparelho.');
};
$('bPushTeste').onclick = async () => {
  const { data, error } = await sb.rpc('push_teste');
  if (error) { $('pushErro').textContent = msgErro(error); return; }
  toast(data ? 'Teste enviado: deve chegar em até 1 minuto.' : 'Espere 1 minuto entre um teste e outro.', 3500);
};
$('pushAvisos').addEventListener('change', async () => {
  ls.set('avisos', [...$('pushAvisos').querySelectorAll('[data-aviso]:checked')].map(c => c.dataset.aviso));
  if (await estadoPush() === 'on') { await sincronizarPush(); toast('Preferência salva.'); }
});
$('bExport').onclick = exportarCSV;
$('bImport').onclick = () => $('fImport').click();
$('fImport').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const d = JSON.parse(await f.text());
    if (!Array.isArray(d.capas)) throw new Error('Arquivo de backup inválido.');
    if (!await confirmar('Importar backup?', `Enviar ${d.capas.length} processo(s) do backup para o servidor da equipe.`, 'Importar')) return;
    const n = await importarLista(d.capas); if (n) toast(n === d.capas.length ? `${n} processo(s) importado(s).` : `${n} processo(s) importado(s). ${d.capas.length - n} já estavam no app ou vieram em branco.`, 4500);
  } catch (er) { toast(msgErro(er) || 'Arquivo de backup inválido.'); }
};
/* Importar mensalidades (JSON): lista de { credor, contrato, descricao, valor, dia (1 a 31 ou null = sem dia limite), inicio: "aaaa-mm", fim: "aaaa-mm" ou null }.
   Tudo ou nada: com qualquer erro, nada é gravado. Credor + contrato que já existe é pulado. */
const MODELO_MENSAIS = { mensalidades: [
  { credor: 'Empresa Exemplo Ltda', contrato: '011/2026-SEMED', descricao: 'transporte escolar', valor: 15600, dia: 10, inicio: '2027-01', fim: null },
  { credor: 'Empresa Exemplo Ltda', contrato: '012/2026-SEMED', descricao: 'locação de veículos', valor: 4500.5, dia: 10, inicio: '2027-01', fim: '2027-12' },
] };
function lerMensaisJSON(txt) {
  let d; try { d = JSON.parse(txt); } catch { return { erros: ['O arquivo não é um JSON válido.'] }; }
  const lista = Array.isArray(d) ? d : Array.isArray(d?.mensalidades) ? d.mensalidades : null;
  if (!lista) return { erros: ['O arquivo precisa ter a lista "mensalidades" (veja o modelo).'] };
  if (!lista.length) return { erros: ['A lista "mensalidades" está vazia.'] };
  const mes = v => { const s = String(v ?? '').trim(); return /^\d{4}-(0[1-9]|1[0-2])(-\d{2})?$/.test(s) ? s.slice(0, 7) : null; };
  const chave = (c, k) => norm(c) + '|' + tokContrato(k);
  const ja = new Set([...mensais.values()].map(m => chave(m.credor, m.contrato)));
  const erros = [], novas = [], puladas = [], semCadastro = new Set();
  lista.forEach((x, i) => {
    const n = `Item ${i + 1}`;
    if (!x || typeof x !== 'object') { erros.push(`${n}: não é um objeto.`); return; }
    const credorTxt = String(x.credor ?? '').trim().replace(/\s+/g, ' ');
    const contrato = String(x.contrato ?? '').trim(), dia = x.dia == null || x.dia === '' ? null : Number(x.dia), inicio = mes(x.inicio);
    const fim = x.fim == null || x.fim === '' ? null : mes(x.fim);
    const valor = x.valor == null || x.valor === '' ? null : parseNum(x.valor);
    const e = [!credorTxt && 'falta o credor', dia != null && !(Number.isInteger(dia) && dia >= 1 && dia <= 31) && '"dia" deve ser de 1 a 31 ou null',
      !inicio && '"inicio" deve ser aaaa-mm', x.fim != null && x.fim !== '' && !fim && '"fim" deve ser aaaa-mm ou null',
      inicio && fim && fim < inicio && '"fim" antes do "inicio"', x.valor != null && x.valor !== '' && (valor == null || valor < 0) && '"valor" inválido'].filter(Boolean);
    if (e.length) { erros.push(`${n}${credorTxt ? ' (' + credorTxt + (contrato ? ', ' + contrato : '') + ')' : ''}: ${e.join(', ')}.`); return; }
    const credor = credorCadastrado(credorTxt) || credorTxt;
    if (!credorCadastrado(credorTxt)) semCadastro.add(credor);
    const k = chave(credor, contrato);
    if (ja.has(k)) { puladas.push(`${credor}${contrato ? ', ' + contrato : ''}`); return; }
    ja.add(k);
    novas.push({ credor, contrato, descricao: String(x.descricao ?? '').trim(), valor, dia, inicio: inicio + '-01', fim: fim ? fim + '-01' : null });
  });
  return { erros, novas, puladas, semCadastro: [...semCadastro] };
}
async function importarMensais(file) {
  const msg = $('mImpMsg'); msg.textContent = '';
  const r = lerMensaisJSON(await file.text());
  if (r.erros.length) { msg.textContent = 'Nada foi importado. Corrija o arquivo:\n' + r.erros.slice(0, 15).join('\n') + (r.erros.length > 15 ? `\n… e mais ${r.erros.length - 15}.` : ''); return; }
  if (!r.novas.length) { toast(`Nada novo: as ${r.puladas.length} mensalidade(s) do arquivo já estão cadastradas.`, 4000); return; }
  const txt = [`${r.novas.length} mensalidade(s) nova(s) serão cadastradas.`,
    r.puladas.length && `${r.puladas.length} já cadastrada(s), serão puladas.`,
    r.semCadastro.length && `Credor(es) fora da lista de credores: ${r.semCadastro.join(', ')}.`].filter(Boolean).join('\n');
  if (!await confirmar('Importar mensalidades?', txt, 'Importar')) return;
  const { data, error } = await sb.from('mensais').insert(r.novas).select();
  if (error || !data?.length) { msg.textContent = error ? msgErro(error) : 'Só o Compras e o administrador cadastram mensalidades.'; return; }
  data.forEach(m => mensais.set(m.id, normMensal(m)));
  render(); toast(`${data.length} mensalidade(s) importada(s). Veja na aba Mensais.`, 4000);
}
$('bMensImp').onclick = () => $('fMensImp').click();
$('fMensImp').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (f) await importarMensais(f); };
$('bMensModelo').onclick = () => baixar(new Blob([JSON.stringify(MODELO_MENSAIS, null, 2)], { type: 'application/json' }), 'mensalidades-modelo.json');
$('bLocal').onclick = async () => {
  const st = await lerLocalAntigo(); if (!st) return;
  if (!await confirmar('Enviar processos deste aparelho?', 'Os processos salvos só neste aparelho vão para o servidor da equipe.', 'Enviar')) return;
  try { const n = await importarLista(st.capas); ls.set('localImportado', true); $('boxLocal').hidden = true; if (n) toast(`${n} processo(s) enviado(s).`); }
  catch (er) { toast('Erro: ' + msgErro(er)); }
};
// Janela passou a ser larga ou estreita (ou o celular girou): troca o layout na hora
mqPC.addEventListener('change', ev => { pc = ev.matches; posicionarFoto(); atualizarBusca(); render(); });
// Teclado: Esc fecha; Ctrl+S salva o processo aberto; "/" vai para a busca
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    if (pdFim) { fecharPedido(null); return; }
    if ($('divSel').classList.contains('on')) { fecharDivisoes(); return; }
    if ($('novoSel').classList.contains('on')) { fecharNovo(); return; }
    if (acId) { fecharAcesso(); return; }
    if (contEsc()) return;
    if ($('edFoto').classList.contains('zoom')) { $('edFoto').classList.remove('zoom'); return; }
    if (csAoEscolher) { fecharSeletorCredor(); return; }
    if (mv) { fecharMover(); return; }
    if (editId) { tentarFecharEditor(); return; }
    if (ppAberta) { ppFechar(); return; }
    if (lote) { lote = null; renderProcessos(); return; }
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && editId && !$('edSalvar').hidden) { e.preventDefault(); salvarEditor(); return; }
  if (e.key === '/' && usuario && !document.querySelector('.sheet.on') && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) {
    const k = abaBusca(); if (!k) return;
    e.preventDefault(); buscaAberta[k] = true; atualizarBusca(); $(k === 'p' ? 'pBusca' : 'lBusca').focus();
  }
});
// Arrastar fotos das capas para a janela (computador)
let arrastando = 0;
const temArquivos = e => [...(e.dataTransfer?.types || [])].includes('Files');
window.addEventListener('dragenter', e => { if (!temArquivos(e)) return; e.preventDefault(); const con = divisao === 'contabilidade' && contRecebe(); if (usuario && (con || (DIV_PAG.includes(divisao) && (lancaAqui() || podeCertidoes())))) { arrastando++; $('solte').classList.toggle('certs', !lancaAqui()); $('solte').firstElementChild.textContent = con || (lancaAqui() ? 'Soltar como capas' : 'Soltar certidões'); $('solte').hidden = false; } });
const ladoDiarias = e => lancaAqui() && e.clientX > innerWidth / 2; // metade direita da janela = diárias
window.addEventListener('dragover', e => { if (!temArquivos(e)) return; e.preventDefault(); const [a, b] = $('solte').children, d = ladoDiarias(e); a.classList.toggle('on', !d); b.classList.toggle('on', d); }); // sem isso o navegador abriria a foto
window.addEventListener('dragleave', e => { if (temArquivos(e) && --arrastando <= 0) { arrastando = 0; $('solte').hidden = true; } });
window.addEventListener('drop', e => {
  if (!temArquivos(e)) return;
  e.preventDefault(); arrastando = 0; $('solte').hidden = true;
  if (!usuario) return;
  if (divisao === 'contabilidade') { irPara('contabilidade'); if ($('contEmp').classList.contains('on')) contArqEmp(e.dataTransfer.files[0]); else contReceber([...e.dataTransfer.files]); return; }
  if (!DIV_PAG.includes(divisao)) { toast('Fotos de capas são recebidas em Compras; certidões, em Compras ou Controle Interno.', 4000); return; }
  const pdfs = [...e.dataTransfer.files].filter(x => x.type === 'application/pdf' || /\.pdf$/i.test(x.name));
  if (pdfs.length) { irPara('certidoes'); lerPdfsCertidoes(pdfs); return; } // PDFs = certidões
  if (podeLancar() && !lancaAqui()) { toast('Para lançar capas, abra a divisão Compras.'); return; }
  if (!podeLancar()) { toast('Só o Compras lança processos novos.'); return; }
  if (editId || mv) { toast('Feche o processo aberto antes de lançar fotos.'); return; }
  const fotos = [...e.dataTransfer.files].filter(x => x.type.startsWith('image/'));
  if (!fotos.length) { toast('Arraste fotos das capas (JPG ou PNG).'); return; }
  irPara('processos'); $('chkDiarias').checked = ladoDiarias(e); aoEscolherFotos(fotos);
});
// Ao voltar ao app: o tempo real mantém tudo em dia; só recarrega tudo se ficou mais de 2 minutos fora (a conexão pode ter caído)
let saiuEm = 0;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { saiuEm = Date.now(); return; }
  verificarPasta(false); ppVerificar(false); verificarLiberacao(false);
  if (usuario && saiuEm && Date.now() - saiuEm > 120000) recarregarTudo();
});
// dias parados e leituras travadas mudam com o tempo: redesenha a cada minuto
setInterval(() => { geracao++; if (usuario && !document.hidden) agendarRender(); }, 60000);
// pastas das certidões e dos processos: confere a cada 5 minutos com o app aberto (mesmo atrás de outra janela)
setInterval(() => { verificarPasta(false); ppVerificar(false); }, 5 * 60000);
ppLigar();

(async () => {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => { });
    navigator.serviceWorker.addEventListener('message', e => { if (e.data?.abrir) abrirLink(e.data.abrir); }); // toque num aviso com o app aberto
  }
  if (/[?&](processo|filtro|aba)=/.test(location.search)) { linkPendente = location.href; history.replaceState(null, '', location.pathname); }
  $('bTentar').onclick = () => recarregarTudo();
  window.addEventListener('online', () => recarregarTudo());
  try { localStorage.removeItem('apiKey'); localStorage.removeItem('modo2'); } catch { } // chave antiga: agora fica só no servidor
  if (!CFG.supabaseUrl || !CFG.supabaseAnonKey || !window.supabase) { mostrar('config'); return; }
  sb = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
  // Não chamar o Supabase dentro deste aviso (pode travar): o início do app vai para depois.
  sb.auth.onAuthStateChange((ev, sessao) => {
    if (sessao?.user) {
      if (usuario && usuario.id !== sessao.user.id) saiuDoApp(); // outra conta entrou em outra aba deste navegador
      const novo = !usuario; usuario = sessao.user;
      if (novo) setTimeout(() => entrouNoApp(sessao.user), 0);
    } else if (usuario) saiuDoApp();
    else mostrar('login');
  });
})();
