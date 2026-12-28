/* 美股三大指数 PWA 离线缓存 */
var CACHE_NAME = 'us-indices-v3';
var APP_SHELL = [
  './',
  './index.html',
  './style.css',
  './app.js',
  './manifest.webmanifest',
  './icon-192.png',
  './icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        return Promise.all(APP_SHELL.map(function (url) {
          var abs = new URL(url, self.registration.scope).href;
          return fetch(new Request(abs, { cache: 'reload' }))
            .then(function (res) {
              if (res && res.ok) return cache.put(abs, res);
            })
            .catch(function () {});
        }));
      })
      .then(function () { return self.skipWaiting(); })
  );
});

self.addEventListener('activate', function (event) {
  event.waitUntil(
    caches.keys()
      .then(function (keys) {
        return Promise.all(keys.filter(function (k) { return k.indexOf('us-indices-') === 0 && k !== CACHE_NAME; })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;
  // 只接管本站页面资源，行情接口（跨域）直接走网络
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf('/us/') === -1) return;

  if (req.mode === 'navigate') {
    event.respondWith(
      fetch(req).then(function (response) {
        if (response && response.ok) {
          var copy = response.clone();
          var key = new URL('./index.html', self.registration.scope).href;
          caches.open(CACHE_NAME).then(function (cache) { cache.put(key, copy); });
        }
        return response;
      }).catch(function () {
        var key = new URL('./index.html', self.registration.scope).href;
        return caches.match(key).then(function (cached) {
          return cached || caches.match(new URL('./', self.registration.scope).href);
        });
      })
    );
    return;
  }

  event.respondWith(
    caches.match(req).then(function (cached) {
      if (cached) return cached;
      return fetch(req).then(function (response) {
        if (response && response.status === 200 && response.type === 'basic') {
          var copy = response.clone();
          caches.open(CACHE_NAME).then(function (cache) { cache.put(req, copy); });
        }
        return response;
      }).catch(function () {
        return caches.match(new URL('./index.html', self.registration.scope).href);
      });
    })
  );
});
