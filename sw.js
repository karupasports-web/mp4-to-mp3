// Only the static application shell is cached. Music never passes through fetch().
const PREFIX = 'mujk-shell-' + self.registration.scope + '-'
const CACHE = PREFIX + '1'
const url = path => new URL(path, self.registration.scope).href
const files = ['./', 'style.css', 'app.js', 'ui.js', 'storage.js', 'tags.js', 'import.js',
  'player.js', 'manifest.webmanifest', 'tape.webp', 'logo.svg', 'icon-180.png',
  'icon-192.png', 'icon-512.png'].map(url)

async function install() {
  const cache = await caches.open(CACHE)
  await cache.addAll(files.map(path => new Request(path, {cache: 'reload'})))
}
self.addEventListener('install', event => event.waitUntil(install().then(() => self.skipWaiting())))
self.addEventListener('activate', event => event.waitUntil((async () => {
  for (const key of await caches.keys()) {
    if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key)
  }
  await self.clients.claim()
})()))

self.addEventListener('message', event => {
  if (event.data !== 'verify') return
  event.waitUntil((async () => {
    try {
      const cache = await caches.open(CACHE)
      const keys = new Set((await cache.keys()).map(request => request.url))
      if (!files.every(file => keys.has(file))) await install()
      event.ports[0].postMessage(true)
    } catch { event.ports[0].postMessage(false) }
  })())
})

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return
  const requested = new URL(event.request.url)
  requested.search = ''
  requested.hash = ''
  const path = requested.href === url('index.html') ? url('./') : requested.href
  if (!files.includes(path)) return
  event.respondWith((async () => {
    const cache = await caches.open(CACHE)
    return (await cache.match(path, {ignoreVary:true})) || fetch(event.request)
  })())
})
