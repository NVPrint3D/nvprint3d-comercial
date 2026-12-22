/* Service worker simples: deixa o app abrir offline depois da primeira visita. */
const CACHE = 'nvprint3d-comercial-v26';
const ARQUIVOS = ['./', './index.html', './styles.css', './app.js', './drive-sync.js', './manifest.json', './icon.svg', './sobre.html', './privacidade.html', './termos.html', './manual.html'];
self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
});
self.addEventListener('fetch', e => {
  // rede primeiro (código novo chega na hora); cache só como reserva offline
  e.respondWith(fetch(e.request).then(r => {
    const copia = r.clone();
    caches.open(CACHE).then(c => c.put(e.request, copia)).catch(() => {});
    return r;
  }).catch(() => caches.match(e.request).then(r => r || caches.match('./index.html'))));
});
