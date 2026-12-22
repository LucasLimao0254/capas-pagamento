// Service worker: deixa a tela do app abrir mesmo sem internet.
// Só guarda os arquivos do próprio app e as bibliotecas; nunca os dados do servidor.
const CACHE = 'capas-v35';
const BIBLIOTECAS = [
  'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.118.0/dist/umd/supabase.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js',
];
// app.js leva a versão no endereço (igual ao index.html): o aparelho nunca junta a tela de uma versão com o código de outra
const SHELL = ['./', 'index.html', 'app.js?v=35', 'config.js', 'manifest.webmanifest', 'icon-180.png', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png', ...BIBLIOTECAS];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL.map(u => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Notificações enviadas pela função notify do Supabase (supabase/functions/notify).
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data?.json() || {}; } catch { d = { body: e.data?.text() || '' }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Protocolo de Pagamento', {
    body: d.body || '', icon: 'icon-192.png', badge: 'icon-192.png', tag: d.tag, data: { url: d.url || './' },
  }));
});
// Tocar no aviso abre o app (ou traz para a frente o que já está aberto).
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = new URL(e.notification.data?.url || './', self.registration.scope).href;
  e.waitUntil((async () => {
    const [aberto] = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (!aberto) return self.clients.openWindow(url);
    await aberto.focus();
  })());
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const u = new URL(e.request.url);
  const doApp = u.origin === self.location.origin || BIBLIOTECAS.includes(u.href);
  if (!doApp) return; // Supabase e demais: direto na rede, sem guardar
  // rede primeiro (para receber atualizações); sem rede, usa o que está guardado
  e.respondWith(
    // no app, confere com o site se mudou (sem isso o navegador usa a cópia de até 10 minutos)
    (u.origin === self.location.origin ? fetch(e.request, { cache: 'no-cache' }) : fetch(e.request)).then(r => {
      if (r.ok) { const cp = r.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
