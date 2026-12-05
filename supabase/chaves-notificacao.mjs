// Gera o par de chaves das notificações (VAPID). Uso, na pasta do app:
//   node supabase/chaves-notificacao.mjs          (só se ainda não houver chave)
//   node supabase/chaves-notificacao.mjs --nova   (troca a chave: desliga os aparelhos já ativados)
// A pública vai para config.js; a privada aparece UMA vez, para ser colada nos segredos da função
// notify no Supabase. Ela não é gravada em arquivo: nunca a coloque no repositório nem no app.
import { readFile, writeFile } from 'node:fs/promises';

const CONFIG = new URL('../config.js', import.meta.url);
const LINHA = /vapidPublicKey: '([^']*)',/;
const b64u = bytes => Buffer.from(bytes).toString('base64url');

const texto = await readFile(CONFIG, 'utf8');
if (!LINHA.test(texto)) { console.error('Não achei "vapidPublicKey" no config.js.'); process.exit(1); }
if (LINHA.exec(texto)[1] && !process.argv.includes('--nova')) {
  console.error('O config.js já tem uma chave de notificação. Trocar a chave desliga as notificações de todos os\n' +
    'aparelhos (cada pessoa precisa ativar de novo). Para trocar mesmo assim: node supabase/chaves-notificacao.mjs --nova');
  process.exit(1);
}
const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign']);
const publica = b64u(new Uint8Array(await crypto.subtle.exportKey('raw', par.publicKey)));
const privada = (await crypto.subtle.exportKey('jwk', par.privateKey)).d;
await writeFile(CONFIG, texto.replace(LINHA, `vapidPublicKey: '${publica}',`));
console.log(`Chave pública gravada no config.js.

No Supabase: Edge Functions → Secrets → Add new secret, crie os dois segredos:

  VAPID_PUBLIC_KEY   ${publica}
  VAPID_PRIVATE_KEY  ${privada}

A chave privada não fica salva em lugar nenhum: copie agora. Não a coloque no repositório nem no chat.`);
