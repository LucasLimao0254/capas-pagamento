// Service worker: deixa a tela do app abrir mesmo sem internet.
// Só guarda os arquivos do próprio app e as bibliotecas; nunca os dados do servidor.
const CACHE = 'capas-v47';
const BIBLIOTECAS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
];
// app.js leva a versão no endereço (igual ao index.html): o aparelho nunca junta a tela de uma versão com o código de outra
const SHELL = ['./', 'index.html', 'app.js?v=47', 'pasta.js?v=47', 'pareceres.js?v=47', 'contabilidade.js?v=47', 'ficha-timbre.png', 'ficha-carimbo.png', 'tombamento.html', 'tombamento.js?v=47', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', 'fontes/archivo.woff2', 'fontes/mono.woff2', 'marca/logo.svg', 'marca/logo-escuro.svg', 'marca/aba.svg'];
self.addEventListener('install', e => {
  // As bibliotecas vêm de outros sites: se um deles falhar, a versão nova entra assim mesmo e a biblioteca é guardada no primeiro uso
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))).then(() => Promise.allSettled(BIBLIOTECAS.map(u => c.add(u))))).then(() => self.skipWaiting()));
});
// Só apaga as versões antigas deste app: outros sites do mesmo endereço (github.io) guardam as cópias deles no mesmo lugar
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k.startsWith('capas-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Notificações enviadas pela função notify do Supabase (supabase/functions/notify).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data?.json() || {}; } catch { d = { body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'ProCont', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-aviso-96.png', tag: d.tag, data: { url: d.url || './' },
  }));
});
// Tocar no aviso abre o app no processo (ou na aba) do aviso. Com o app já aberto, traz para a frente e avisa o que mostrar.
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const abertos = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).filter(c => c.url.startsWith(self.registration.scope));
    const app = abertos.find(c => c.focused) || abertos.find(c => c.visibilityState === 'visible') || abertos[0];
    if (!app) return self.clients.openWindow(url);
    await app.focus().catch(() => { });
    if (new URL(url).search) app.postMessage({ abrir: url });
  })());
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url), pagina = e.request.mode === 'navigate' && e.request.destination === 'document'; // o quadro do Tombamento também é 'navigate', mas não é a página do app
  const doApp = u.origin === self.location.origin || BIBLIOTECAS.includes(u.href);
  if (!doApp) return; // Supabase e demais: direto na rede, sem guardar
  // rede primeiro (para receber atualizações); sem rede, usa o que está guardado
  e.respondWith(
    // no app, confere com o site se mudou (sem isso o navegador usa a cópia de até 10 minutos)
    (u.origin === self.location.origin ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request)).then(r => {
      // a página é guardada uma vez só, sem o "?processo=…" do aviso
      if (r.ok) { const cp = r.clone(); e.waitUntil(caches.open(CACHE).then(c => c.put(pagina ? './' : e.request, cp))); }
      return r;
    }).catch(async () => {
      const c = await caches.open(CACHE);
      return (await c.match(e.request, { ignoreSearch: true })) || (pagina && (await c.match('./'))) || Response.error();
    })
  );
});
