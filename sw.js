/* Service worker simples: deixa o app abrir offline depois da primeira visita. */
const CACHE = 'nvprint3d-comercial-v5';
const ARQUIVOS = ['./', './index.html', './styles.css', './app.js', './drive-sync.js', './manifest.json', './icon.svg', './sobre.html', './privacidade.html', './termos.html'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener('fetch', e => {
  e.respondWith(caches.match(e.request).then(r => r || fetch(e.request).catch(() => caches.match('./index.html'))));
});
