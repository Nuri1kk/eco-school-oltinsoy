const APP_CACHE = 'eco-oltinsoy-shell-v2';
const META_CACHE = 'eco-oltinsoy-meta-v1';
const SEEN_META_URL = 'https://eco-meta.local/seen-events';

const SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_CACHE).then((cache) => cache.addAll(SHELL_ASSETS)).catch(() => {})
  );
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((k) => k !== APP_CACHE && k !== META_CACHE)
          .map((k) => caches.delete(k))
      )
    ).then(() => self.clients.claim())
  );
});

async function getStoredSeenIds() {
  try {
    const cache = await caches.open(META_CACHE);
    const res = await cache.match(SEEN_META_URL);
    if (!res) return null;
    const arr = await res.json();
    return Array.isArray(arr) ? arr : null;
  } catch (e) {
    return null;
  }
}

async function setStoredSeenIds(ids) {
  try {
    const cache = await caches.open(META_CACHE);
    await cache.put(
      SEEN_META_URL,
      new Response(JSON.stringify(Array.from(new Set(ids))), {
        headers: { 'Content-Type': 'application/json' }
      })
    );
  } catch (e) {
    // ignore storage errors
  }
}

function getCategoryPrefix(cat) {
  if (cat === 'project') return '🌍 Yangi loyiha';
  if (cat === 'lesson') return '📚 Yangi eko-dars';
  return '🌿 Yangi tadbir';
}

async function checkDataJsonForNewEvents() {
  try {
    const res = await fetch('./data.json?t=' + Date.now(), { cache: 'no-store' });
    if (!res.ok) return;
    const data = await res.json();
    if (!data || !Array.isArray(data.events)) return;

    const currentIds = data.events.map((ev) => String(ev.id)).filter(Boolean);
    const previousIds = await getStoredSeenIds();

    if (!previousIds) {
      await setStoredSeenIds(currentIds);
      return;
    }

    const prevSet = new Set(previousIds);
    const newItems = data.events.filter((ev) => ev && ev.id && !prevSet.has(String(ev.id)));

    if (newItems.length > 0) {
      await setStoredSeenIds([...previousIds, ...currentIds]);

      if (self.Notification && self.Notification.permission === 'granted') {
        for (const ev of newItems.slice(0, 3)) {
          const prefix = getCategoryPrefix(ev.category);
          const titleText = (ev.title && (ev.title.uz || ev.title.en)) || String(ev.title || 'Yangi e’lon');
          const descText = (ev.desc && (ev.desc.uz || ev.desc.en)) || 'Batafsil ko‘rish uchun bosing.';
          await self.registration.showNotification(`${prefix}: ${titleText}`, {
            body: descText,
            icon: './icon-192.png',
            badge: './icon-192.png',
            tag: 'eco-event-' + ev.id,
            vibrate: [180, 80, 180],
            data: { url: './index.html#events', eventId: ev.id }
          });
        }
      }
    }
  } catch (e) {
    // offline or data.json not created yet
  }
}

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  if (url.pathname.endsWith('/data.json') || url.pathname.endsWith('data.json')) {
    event.respondWith(
      fetch(req, { cache: 'no-store' })
        .then((res) => {
          const clone = res.clone();
          caches.open(APP_CACHE).then((c) => c.put('./data.json', clone)).catch(() => {});
          return res;
        })
        .catch(() => caches.match('./data.json'))
    );
    return;
  }

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res && res.status === 200) {
          const clone = res.clone();
          caches.open(APP_CACHE).then((c) => c.put(req, clone)).catch(() => {});
        }
        return res;
      })
      .catch(() => caches.match(req).then((cached) => cached || caches.match('./index.html')))
  );
});

self.addEventListener('message', (event) => {
  const msg = event.data;
  if (!msg || typeof msg !== 'object') return;

  if (msg.type === 'SYNC_SEEN_EVENTS' && Array.isArray(msg.ids)) {
    event.waitUntil(setStoredSeenIds(msg.ids));
  } else if (msg.type === 'SHOW_ECO_NOTIFICATION') {
    if (self.Notification && self.Notification.permission === 'granted') {
      event.waitUntil(
        self.registration.showNotification(msg.title || 'ECO school OLTINSOY', {
          body: msg.body || '',
          icon: './icon-192.png',
          badge: './icon-192.png',
          tag: msg.tag || ('eco-notif-' + Date.now()),
          vibrate: [180, 80, 180],
          data: { url: msg.url || './index.html#events' }
        })
      );
    }
  } else if (msg.type === 'CHECK_NEW_EVENTS_NOW') {
    event.waitUntil(checkDataJsonForNewEvents());
  }
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'eco-check-new-events') {
    event.waitUntil(checkDataJsonForNewEvents());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'eco-check-new-events') {
    event.waitUntil(checkDataJsonForNewEvents());
  }
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const targetUrl = (event.notification.data && event.notification.data.url) || './index.html#events';

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clientList) => {
      for (const client of clientList) {
        if ('focus' in client) {
          client.postMessage({ type: 'NAVIGATE_TO_EVENTS' });
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
    })
  );
});
