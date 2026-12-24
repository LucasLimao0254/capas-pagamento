// Função "diario" (Supabase Edge Function).
// Recebe { contrato: "192/2026" } e procura o extrato no Diário Oficial de Maracaçumé (busca pública do site).
// Existe porque o site da Prefeitura não deixa outra página ler o conteúdo direto do navegador.
// Só consulta o endereço abaixo; não precisa de nenhum segredo novo.
import { createClient } from "npm:@supabase/supabase-js@2.118.0";

const SITE = "https://www.maracacume.ma.gov.br/diariooficial.php";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, "content-type": "application/json" } });

const LETRAS: Record<string, string> = { acute: "\u0301", grave: "\u0300", circ: "\u0302", tilde: "\u0303", cedil: "\u0327", uml: "\u0308" };
const SINAIS: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " ", ordm: "º", ordf: "ª", deg: "°", ndash: "–", mdash: "—", ldquo: "“", rdquo: "”", lsquo: "‘", rsquo: "’", sect: "§", bull: "•", hellip: "…" };
export function texto(html: string): string {
  return html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)[\s\S]*?<\/\1>/gi, "").replace(/<\/(p|div|tr|li|h\d)>|<br[^>]*>|<p>/gi, "\n").replace(/<[^>]+>/g, "")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&([A-Za-z])(acute|grave|circ|tilde|cedil|uml);/g, (_, l, a) => (l + LETRAS[a]).normalize("NFC")).replace(/&([a-z]+);/g, (t, n) => SINAIS[n] ?? t)
    .replace(/\u0000/g, "").replace(/[ \t\r]+/g, " ").replace(/ ?\n[ \n]*/g, "\n").trim();
}
const MESES = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"];
// Edições achadas pela busca. O botão "Edição atual" aparece em toda página e não é resultado
export function edicoes(html: string): string[] {
  const i = html.indexOf("Lista de diários");
  return i < 0 ? [] : [...new Set([...html.slice(i).matchAll(/diariooficial\.php\?id=(\d+)'[^>]*>\s*<i[^>]*><\/i>\s*Visualizar edi/g)].map((m) => m[1]))];
}
// Cada publicação da edição tem um título como "SECRETARIA - LICITAÇÃO - EXTRATO DE CONTRATO: 192/2026"
export function extrato(html: string, n: number, ano: string): { edicao: string; data: string; texto: string } | null {
  const t = texto(html), ed = t.match(/Di[áa]rio oficial n\S* ?(\d+\/20\d\d)[\s\S]{0,120}? de (\d{1,2}) de ([A-Za-zç]+) de (20\d\d)/i);
  const mes = ed ? MESES.indexOf(ed[3].toLowerCase().slice(0, 3)) + 1 : 0;
  const m = t.match(new RegExp(`EXTRATO DE CONTRATO: ?0*${n} ?/ ?${ano}[^\\d]`, "i"));
  if (!m || !ed || !mes) return null;
  const resto = t.slice(m.index! + m[0].length), fim = resto.search(/ - LICITA[ÇC][ÃA]O - |\n[^\n]{0,80} - (?:PORTARIA|EXTRATO)[^\n]{0,30}: ?\d/i);
  return { edicao: ed[1], data: `${ed[2].padStart(2, "0")}/${String(mes).padStart(2, "0")}/${ed[4]}`, texto: resto.slice(0, fim > 0 ? Math.min(fim, 6000) : 6000).trim() };
}

async function abrir(url: string): Promise<string> {
  const r = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { "accept": "text/html" } });
  if (!r.ok) throw new Error("o site do Diário Oficial respondeu com erro " + r.status);
  return await r.text();
}
function chaveServidor(): string {
  try {
    const novas = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}"), k = novas.default ?? Object.values(novas)[0];
    if (typeof k === "string" && k) return k;
  } catch { /* usa a antiga */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ erro: "Use POST." }, 405);
  // Só quem abre a divisão Contabilidade
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, chaveServidor(), { auth: { persistSession: false } });
  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  const { data: { user } } = token ? await admin.auth.getUser(token) : { data: { user: null } };
  if (!user) return json({ erro: "Faça login de novo." }, 401);
  const { data: p } = await admin.from("perfis").select("admin, dono, divisoes").eq("id", user.id).maybeSingle();
  if (!p || !(p.admin || p.dono || (p.divisoes ?? []).includes("contabilidade"))) return json({ erro: "Sem acesso à Contabilidade." }, 403);

  let corpo: { contrato?: string }; try { corpo = await req.json(); } catch { return json({ erro: "Pedido inválido." }, 400); }
  const m = String(corpo.contrato ?? "").match(/^(\d{1,4})\/(20\d\d)$/);
  if (!m) return json({ erro: "Número de contrato inválido." }, 400);
  try {
    const ids = edicoes(await abrir(`${SITE}?descr=${m[1]}/${m[2]}`)).slice(0, 8);
    for (const id of ids) { // da mais nova para a mais antiga; uma edição pode citar o número por outro motivo
      const e = extrato(await abrir(`${SITE}?id=${id}`), +m[1], m[2]);
      if (e) return json({ achou: true, ...e, link: `${SITE}?id=${id}` });
    }
    return json({ achou: false });
  } catch (e) {
    return json({ erro: e instanceof Error && e.name === "TimeoutError" ? "o site do Diário Oficial demorou demais" : e instanceof Error ? e.message : String(e) }, 502);
  }
});
