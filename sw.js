/* 八字排盘 PWA 离线缓存 */
var CACHE_NAME = 'bazi-pwa-v64';
var APP_SHELL = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/style.css',
  './lib/lunar.js',
  './lib/jszip.min.js',
  './js/bazi.js',
  './js/storage.js',
  './js/word.js',
  './js/voice-date.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

self.addEventListener('install', function (event) {
  event.waitUntil(
    caches.open(CACHE_NAME)
      .then(function (cache) {
        // 逐个强制走网络拉取（cache: 'reload'），避免安装时拿到 HTTP 缓存里的旧文件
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
        return Promise.all(keys.filter(function (k) { return k !== CACHE_NAME; })
          .map(function (k) { return caches.delete(k); }));
      })
      .then(function () { return self.clients.claim(); })
  );
});

self.addEventListener('fetch', function (event) {
  var req = event.request;
  if (req.method !== 'GET') return;

  // 页面导航：网络优先，保证每次打开都是最新 HTML；断网时回退缓存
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

  // 其他静态资源：缓存优先，未命中走网络并写入缓存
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
