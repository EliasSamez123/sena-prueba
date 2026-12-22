// Service worker de SENA: deja la app guardada en el celular para que abra aunque no haya señal.
// Es una plantilla: al armar la app (vite build) se completan la versión y la lista de archivos.
// Nunca guarda datos: los pedidos a /api, /subir y /archivos van siempre a la red.

const VERSION = "3a743be768bd";
const ARCHIVOS = ["assets/html2canvas-CWg5ikdc.js","assets/index-ConTvlGh.css","assets/index-h7Cvkaw2.js","assets/index.es-BwCDIzZJ.js","assets/inter-latin-400-normal-C38fXH4l.woff2","assets/inter-latin-500-normal-Cerq10X2.woff2","assets/inter-latin-600-normal-LgqL8muc.woff2","assets/inter-latin-700-normal-Yt3aPRUw.woff2","assets/inter-latin-ext-400-normal-C1nco2VV.woff2","assets/inter-latin-ext-500-normal-CV4jyFjo.woff2","assets/inter-latin-ext-600-normal-D2bJ5OIk.woff2","assets/inter-latin-ext-700-normal-Ca8adRJv.woff2","assets/jspdf.es.min-CoKWqPqL.js","assets/jspdf.plugin.autotable-BtKSFWL8.js","assets/local-UhxHzhMH.js","assets/logo-180-i_yf2Hng.png","assets/logo-192-CurkYr57.png","assets/montserrat-latin-700-normal-BdjcYUrC.woff2","assets/montserrat-latin-800-normal-axpkC1rd.woff2","assets/montserrat-latin-ext-700-normal-BOP2Nhf0.woff2","assets/montserrat-latin-ext-800-normal-BBvmbyWk.woff2","assets/purify.es-D0l3hBMH.js","iconos/icono-192.png","iconos/icono-512.png","iconos/icono-adaptable-512.png","iconos/insignia-96.png","index.html","manifest.webmanifest"];
const CACHE = `sena-${VERSION}`;
const ESPERA_RED_MS = 4000;
const NUNCA = /^(api|subir|archivos)(\/|$|\?)/;

const alcance = () => self.registration.scope;
const guardables = new Set(ARCHIVOS.map((a) => new URL(a, alcance()).href));
const pagina = () => new URL('index.html', alcance()).href;

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches
      .open(CACHE)
      .then((c) => c.addAll(ARCHIVOS.map((a) => new Request(new URL(a, alcance()).href, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

// Al tomar el control, borra las versiones anteriores de la app (solo las suyas, que empiezan con «sena-»).
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((ks) => Promise.all(ks.filter((k) => k.startsWith('sena-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

/** Abrir la app: primero la red (la versión más nueva); sin señal o si tarda, la guardada. */
async function abrir(req) {
  const c = await caches.open(CACHE);
  const red = fetch(req);
  red.catch(() => undefined);
  try {
    const r = await Promise.race([red, new Promise((ok) => setTimeout(() => ok(null), ESPERA_RED_MS))]);
    if (r && r.status < 500) return r;
  } catch {
    /* sin señal */
  }
  const guardada = await c.match(pagina(), { ignoreVary: true });
  return guardada ?? red;
}

/** Archivos de la app (llevan la versión en el nombre): los guardados, sin esperar a la red. */
async function archivo(req) {
  const c = await caches.open(CACHE);
  // Por la dirección: el navegador pide los módulos con otros encabezados que al guardarlos (Vary: Origin).
  return (await c.match(req.url, { ignoreVary: true, ignoreSearch: false })) ?? fetch(req);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !url.href.startsWith(alcance())) return;
  if (NUNCA.test(url.href.slice(alcance().length))) return;
  if (req.mode === 'navigate') return e.respondWith(abrir(req));
  url.hash = '';
  if (guardables.has(url.href)) e.respondWith(archivo(req));
});

// ---------- Notificaciones (también con la app cerrada) ----------
// Llegan cifradas desde el servidor: { t: título, c: cuerpo, i: id del aviso, s: cómo suena, g: grupo, n: sin leer }.
// Un cartel por cada una: los celulares le sacan el permiso a la app que recibe un aviso y no muestra nada.

const ventanas = () => self.clients.matchAll({ type: 'window', includeUncontrolled: true });

function mostrar(a) {
  const silencio = a.s === 'silencio';
  const fuerte = a.s === 'fuerte';
  return self.registration.showNotification(a.t || 'SENA', {
    body: a.c || 'Tenés un aviso nuevo.',
    tag: a.g || a.i || 'aviso',
    // Si reemplaza a otro del mismo viaje, que vuelva a sonar.
    renotify: !silencio,
    silent: silencio,
    requireInteraction: fuerte,
    ...(silencio ? {} : { vibrate: fuerte ? [400, 150, 400, 150, 400] : [200] }),
    icon: new URL('iconos/icono-192.png', alcance()).href,
    badge: new URL('iconos/insignia-96.png', alcance()).href,
    data: { i: a.i || '' },
  });
}

self.addEventListener('push', (e) => {
  let a = {};
  try {
    a = e.data.json();
  } catch {
    /* sin contenido: se avisa igual que hay algo */
  }
  const numero = typeof a.n === 'number' && self.navigator.setAppBadge ? self.navigator.setAppBadge(a.n).catch(() => undefined) : undefined;
  // Si la app está abierta, que traiga ya lo nuevo.
  const traer = ventanas().then((vs) => vs.forEach((v) => v.postMessage({ tipo: 'sincronizar' })));
  e.waitUntil(Promise.all([mostrar(a), traer, numero]));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const i = String((e.notification.data && e.notification.data.i) || '');
  e.waitUntil(
    ventanas().then(async (vs) => {
      const v = vs.find((x) => x.url.startsWith(alcance()));
      if (!v) return self.clients.openWindow(new URL(/^[\w-]{1,60}$/.test(i) ? `./?aviso=${i}` : './', alcance()).href);
      v.postMessage({ tipo: 'abrir-aviso', id: i });
      return v.focus().catch(() => undefined);
    }),
  );
});
