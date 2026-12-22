// 아이폰·브라우저용 웹앱(홈 화면에 추가) 서비스 워커
// 화면(index.html)은 항상 새로 받아 오고, 인터넷이 끊겼을 때만 저장해 둔 화면을 쓴다.
// 그래서 main 에 새 화면이 올라가면 다음에 앱을 열 때 바로 바뀐다.
const CACHE = 'qm-web-v1'
const SHELL = ['./', './manifest.webmanifest', './apple-touch-icon.png', './icon-192.png', './icon-512.png']

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()))
})
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()))
})
self.addEventListener('fetch', (e) => {
  const req = e.request
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin || req.url.endsWith('.wasm.gz')) return // 한글 뷰어 엔진은 src/hwp.js 가 따로 저장한다
  e.respondWith(
    fetch(req, { cache: 'no-cache' })
      .then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req.mode === 'navigate' ? './' : req, copy)) }
        return res
      })
      .catch(() => caches.match(req.mode === 'navigate' ? './' : req).then((r) => r || Response.error()))
  )
})
// 알림을 누르면 앱을 앞으로
self.addEventListener('notificationclick', (e) => {
  e.notification.close()
  e.waitUntil(self.clients.matchAll({ type: 'window' }).then((cs) => (cs[0] ? cs[0].focus() : self.clients.openWindow('./'))))
})
