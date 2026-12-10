// IMPORTANTE: sube este número en CADA despliegue que toque cualquier archivo
// de SHELL_FILES (css, js, html, manifest, íconos). Si no se sube, los
// navegadores y el PWA instalado siguen sirviendo los archivos viejos desde
// caché indefinidamente, aunque el código fuente ya haya cambiado.
const APP_VERSION = '1.9.1';

const CACHE_NAME = `correspondencia-shell-v${APP_VERSION}`;
const RUNTIME_CACHE = `correspondencia-runtime-v${APP_VERSION}`;

const SHELL_FILES = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/styles.css',
  './icons/icon.svg',
  './js/app.js',
  './js/config.js',
  './js/supabaseClient.js',
  './js/auth.js',
  './js/session.js',
  './js/theme.js',
  './js/state.js',
  './js/router.js',
  './js/tourSteps.js',
  './js/utils/dom.js',
  './js/utils/format.js',
  './js/utils/toast.js',
  './js/utils/validation.js',
  './js/utils/dropzone.js',
  './js/utils/fileType.js',
  './js/utils/tour.js',
  './js/api/areas.js',
  './js/api/perfiles.js',
  './js/api/radicados.js',
  './js/api/adjuntos.js',
  './js/views/login.js',
  './js/views/registro.js',
  './js/views/dashboard.js',
  './js/views/radicarForm.js',
  './js/views/listado.js',
  './js/views/detalle.js',
  './js/views/administracion.js',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;

  const url = new URL(event.request.url);

  // Las llamadas a Supabase (datos, auth, storage) siempre van directo a la red.
  if (url.hostname.endsWith('supabase.co')) return;

  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(event.request).then((cached) => cached || fetch(event.request))
    );
    return;
  }

  // Recursos externos (ej. supabase-js servido desde esm.sh): network-first,
  // cacheados en runtime para que el shell siga funcionando offline tras la primera visita.
  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(RUNTIME_CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request))
  );
});
