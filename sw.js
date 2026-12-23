/* Service worker: app abre offline e atualiza sozinho ao sair/entrar.
   Versão nova assume na hora (skipWaiting + clients.claim); a página
   recarrega uma vez ao trocar de controlador (ver app.js). */
const CACHE = 'nvprint3d-comercial-v49';
const ARQUIVOS = ['./', './index.html', './styles.css', './app.js', './drive-sync.js', './manifest.json', './icon.svg', './sobre.html', './privacidade.html', './termos.html', './manual.html'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  const url = new URL(e.request.url);
  // Boot leve (v45): requisição de outro site (Google, CDNs, fotos) e
  // localhost vão direto para a rede, sem passar pelo cache do app.
  if (url.origin !== self.location.origin) return;
  if (url.hostname === 'localhost' || url.hostname === '127.0.0.1') return;
  // rede primeiro (código novo chega na hora); cache só como reserva offline.
  // HTML/JS/CSS sem cache HTTP para nunca servir versão velha.
  const codigo = url.origin === self.location.origin && /\.(html|js|css)$/.test(url.pathname);
  e.respondWith(fetch(e.request, codigo ? { cache: 'no-cache' } : undefined).then(r => {
    if (r && r.ok && url.origin === self.location.origin && ARQUIVOS.some(a=>url.pathname.endsWith(a.replace('./','/'))||url.pathname.endsWith('/'))) {
      const copia = r.clone();
      caches.open(CACHE).then(c => c.put(e.request, copia)).catch(() => {});
    }
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
