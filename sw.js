/**
 * 연결이 끊긴 채 앱을 새로 열 수 있게 화면 파일만 담아 둔다. 글과 로그인은 여기 담지 않는다.
 * 화면은 늘 서버 것을 먼저 쓰고, 못 받을 때만 담아 둔 것을 쓴다. 그래서 새 배포가 늦게 보이지 않는다.
 */
const CACHE = 'daily-write-shell-v1';
const HOME = new URL('./', self.registration.scope).href;

/** index.html과 그 화면이 부르는 파일을 한 벌로 담는다. 하나라도 못 받으면 앞서 담은 한 벌을 그대로 둔다. */
async function keepShell(response) {
  const html = await response.clone().text();
  const files = [...html.matchAll(/(?:src|href)="(\.\/[^"]+)"/g)].map((match) => new URL(match[1], HOME).href);
  if (!files.some((file) => file.includes('/assets/'))) return;
  const cache = await caches.open(CACHE);
  for (const file of files) {
    if (file.includes('/assets/') && await cache.match(file)) continue;
    const got = await fetch(file);
    if (!got.ok) throw new Error(`${got.status} ${file}`);
    await cache.put(file, got);
  }
  await cache.put(HOME, response);
  for (const request of await cache.keys()) {
    if (request.url !== HOME && !files.includes(request.url)) await cache.delete(request);
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(fetch(HOME, { cache: 'no-cache' }).then((response) => {
    if (!response.ok) throw new Error(`${response.status}`);
    return keepShell(response);
  }).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET' || !request.url.startsWith(HOME)) return;
  if (request.mode === 'navigate') {
    event.respondWith(fetch(request).then((response) => {
      if (response.ok && response.type === 'basic') event.waitUntil(keepShell(response.clone()).catch(() => {}));
      return response;
    }).catch(async (error) => {
      const kept = await caches.match(HOME);
      if (kept) return kept;
      throw error;
    }));
    return;
  }
  // 담아 둔 파일만 대신 준다. 이름에 해시가 든 파일은 바뀌지 않으므로 담아 둔 것을 먼저 쓴다.
  if (new URL(request.url).pathname.includes('/assets/')) {
    event.respondWith(caches.match(request).then((kept) => kept || fetch(request)));
    return;
  }
  event.respondWith(fetch(request).catch(async (error) => {
    const kept = await caches.match(request);
    if (kept) return kept;
    throw error;
  }));
});
