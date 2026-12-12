// Service worker do Gestão LP.
// Proposito: deixar o sistema INSTALAVEL como app (PWA).
// Decisao de projeto: NAO guardar nada em cache. Tudo passa direto pela rede,
// sempre. Assim o app nunca serve uma versao velha presa (foi o problema de
// cache que travou o acesso do secretario). O app so funciona online, que e o
// uso real aqui.

self.addEventListener('install', () => self.skipWaiting())

self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()))

// Handler de fetch "vazio": existe (requisito para ser instalavel), mas nao
// intercepta nada — deixa o navegador buscar da rede normalmente.
self.addEventListener('fetch', () => {})
