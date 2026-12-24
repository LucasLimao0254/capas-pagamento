// @ts-nocheck
// Função "notify" do Supabase: envia as notificações da fila (tabela notificacoes) para os
// aparelhos inscritos (tabela push_inscricoes), por Web Push (RFC 8291 e 8292), sem dependências.
// Chamada a cada minuto pelo agendamento de supabase/notificacoes.sql ("Verify JWT" desligado).
// Pode ser chamada por qualquer um sem causar dano: só envia o que já está na fila.
// Segredos: VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY (VAPID_SUBJECT é opcional). Passo a passo em CONFIGURAR.md.

const te = new TextEncoder();
const MAX_CORPO = 600; // o aviso inteiro precisa caber em um registro de 4096 bytes

export const b64u = bytes => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
export const fromB64u = s => {
  const t = s.replace(/-/g, '+').replace(/_/g, '/');
  return Uint8Array.from(atob(t + '='.repeat((4 - (t.length % 4)) % 4)), c => c.charCodeAt(0));
};
const concat = (...partes) => {
  const out = new Uint8Array(partes.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of partes) { out.set(p, at); at += p.length; }
  return out;
};

async function hkdf(salt, ikm, info, bytes) {
  const key = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, bytes * 8));
}

// Chave P-256 a partir do formato usual do Web Push (ponto público de 65 bytes e `d`).
const ecJwk = (publicKey, d) => {
  const pub = fromB64u(publicKey);
  return { kty: 'EC', crv: 'P-256', x: b64u(pub.slice(1, 33)), y: b64u(pub.slice(33, 65)), d, ext: true };
};

// Cifra a mensagem para o aparelho (aes128gcm, RFC 8291). `keys` e `salt` fixos só em teste.
export async function encrypt(payload, { p256dh, auth }, { keys, salt = crypto.getRandomValues(new Uint8Array(16)) } = {}) {
  const uaPublic = fromB64u(p256dh);
  const ec = { name: 'ECDH', namedCurve: 'P-256' };
  const local = keys
    ? {
        privateKey: await crypto.subtle.importKey('jwk', ecJwk(keys.publicKey, keys.privateKey), ec, false, ['deriveBits']),
        publicKey: fromB64u(keys.publicKey),
      }
    : await crypto.subtle.generateKey(ec, true, ['deriveBits']).then(async k => ({
        privateKey: k.privateKey,
        publicKey: new Uint8Array(await crypto.subtle.exportKey('raw', k.publicKey)),
      }));
  const uaKey = await crypto.subtle.importKey('raw', uaPublic, ec, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, local.privateKey, 256));
  const ikm = await hkdf(fromB64u(auth), shared, concat(te.encode('WebPush: info\0'), uaPublic, local.publicKey), 32);
  const cek = await hkdf(salt, ikm, te.encode('Content-Encoding: aes128gcm\0'), 16);
  const nonce = await hkdf(salt, ikm, te.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']);
  const data = typeof payload === 'string' ? te.encode(payload) : payload;
  // 0x02: último (e único) registro, sem preenchimento.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, concat(data, [2])));
  const header = new Uint8Array(21 + local.publicKey.length);
  header.set(salt);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = local.publicKey.length;
  header.set(local.publicKey, 21);
  return concat(header, sealed);
}

// Identificação do servidor perante o serviço de push (VAPID, RFC 8292).
export async function vapidAuth(endpoint, { publicKey, privateKey, subject }, now = Date.now()) {
  const key = await crypto.subtle.importKey('jwk', ecJwk(publicKey, privateKey), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const parte = o => b64u(te.encode(JSON.stringify(o)));
  const claims = { aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject };
  const unsigned = `${parte({ typ: 'JWT', alg: 'ES256' })}.${parte(claims)}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, te.encode(unsigned)));
  return `vapid t=${unsigned}.${b64u(sig)}, k=${publicKey}`;
}

const cortar = (t, max = MAX_CORPO) => (t.length > max ? t.slice(0, max - 1) + '…' : t);

// Um aviso por pessoa e tipo: vários processos que chegaram juntos viram um só.
export function compor(itens) {
  const ult = itens[itens.length - 1];
  if (itens.length === 1 || itens[0].tipo !== 'setor') {
    return { title: ult.titulo, body: cortar(ult.corpo), url: ult.url || './', tag: ult.processo_id ? `setor-${ult.processo_id}` : ult.tipo };
  }
  const linhas = itens.map(i => i.corpo.split('\n')[0]);
  return { title: `${itens.length} processos chegaram ao seu setor`, body: cortar(linhas.join('\n')), url: './?filtro=comigo', tag: `setor-${ult.id}` };
}

// Envia o que estiver na fila. Marca como enviado antes de enviar (duas execuções ao mesmo tempo
// não repetem o aviso) e apaga os aparelhos que o serviço de push não reconhece mais.
export async function run({ url, key, vapid, fetch: send = globalThis.fetch, now = Date.now() }) {
  const base = url.replace(/\/+$/, '');
  // Chaves novas (sb_secret_...) vão só em apikey; as antigas (JWT), também como Bearer.
  const auth = key.startsWith('sb_') ? {} : { Authorization: `Bearer ${key}` };
  const rest = async (path, init = {}) => {
    const res = await send(`${base}/rest/v1/${path}`, {
      ...init,
      headers: { apikey: key, ...auth, 'Content-Type': 'application/json', ...init.headers },
    });
    if (!res.ok) throw new Error(`${init.method || 'GET'} ${path.split('?')[0]}: ${res.status} ${await res.text()}`);
    return res.status === 204 ? null : res.json();
  };
  const desde = new Date(now - 24 * 3600 * 1000).toISOString();
  const fila = await rest(`notificacoes?enviado_em=is.null&criado_em=gt.${desde}&select=*`, {
    method: 'PATCH',
    headers: { Prefer: 'return=representation' },
    body: JSON.stringify({ enviado_em: new Date(now).toISOString() }),
  });
  const r = { notificacoes: fila.length, mensagens: 0, enviadas: 0, falhas: 0, removidos: 0 };
  if (!fila.length) return r;

  const usuarios = [...new Set(fila.map(n => n.usuario))];
  const insc = await rest(`push_inscricoes?usuario=in.(${usuarios.join(',')})&select=endpoint,usuario,p256dh,auth,avisos`);
  const grupos = new Map();
  for (const n of [...fila].sort((a, b) => a.id - b.id)) {
    const k = `${n.usuario}:${n.tipo}`;
    if (!grupos.has(k)) grupos.set(k, []);
    grupos.get(k).push(n);
  }
  const vencidos = [];
  const tarefas = [];
  for (const itens of grupos.values()) {
    const { usuario, tipo } = itens[0];
    const msg = JSON.stringify(compor(itens));
    for (const s of insc) {
      if (s.usuario !== usuario || (tipo !== 'teste' && !s.avisos.includes(tipo))) continue;
      r.mensagens++;
      tarefas.push((async () => {
        try {
          const res = await send(s.endpoint, {
            method: 'POST',
            headers: {
              Authorization: await vapidAuth(s.endpoint, vapid, now),
              'Content-Encoding': 'aes128gcm',
              'Content-Type': 'application/octet-stream',
              TTL: '86400',
              Urgency: 'normal',
            },
            body: await encrypt(msg, s),
          });
          if (res.ok) r.enviadas++;
          else {
            r.falhas++;
            // 404/410: a inscrição acabou (app removido, permissão retirada).
            if (res.status === 404 || res.status === 410) vencidos.push(s.endpoint);
            else console.error('push', res.status, await res.text().catch(() => ''));
          }
        } catch (e) {
          r.falhas++;
          console.error('push', e);
        }
      })());
    }
  }
  await Promise.all(tarefas);
  for (const endpoint of vencidos) {
    await rest(`push_inscricoes?endpoint=eq.${encodeURIComponent(endpoint)}`, { method: 'DELETE' });
    r.removidos++;
  }
  return r;
}

if (globalThis.Deno?.serve) {
  const env = n => Deno.env.get(n) || '';
  const chaveServidor = () => {
    if (env('SUPABASE_SERVICE_ROLE_KEY')) return env('SUPABASE_SERVICE_ROLE_KEY');
    try { return JSON.parse(env('SUPABASE_SECRET_KEYS')).default || ''; } catch { return ''; }
  };
  Deno.serve(async () => {
    const vapid = {
      publicKey: env('VAPID_PUBLIC_KEY'),
      privateKey: env('VAPID_PRIVATE_KEY'),
      // O serviço de push da Apple exige um contato: endereço https ou mailto.
      subject: env('VAPID_SUBJECT') || env('SUPABASE_URL'),
    };
    if (!vapid.publicKey || !vapid.privateKey) {
      return Response.json({ error: 'Faltam os segredos VAPID_PUBLIC_KEY e VAPID_PRIVATE_KEY.' }, { status: 500 });
    }
    try {
      return Response.json(await run({ url: env('SUPABASE_URL'), key: chaveServidor(), vapid }));
    } catch (e) {
      console.error(e);
      return Response.json({ error: String(e?.message || e) }, { status: 500 });
    }
  });
}
