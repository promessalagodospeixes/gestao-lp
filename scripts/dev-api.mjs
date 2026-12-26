// Servidor local das funções /api, só para desenvolvimento (imita a Vercel).
// Uso: node scripts/dev-api.mjs   → sobe em http://localhost:5198
// A chave do banco vem do arquivo .env.local (nunca versionado).
import http from 'http'
import fs from 'fs'
import path from 'path'
import { fileURLToPath, pathToFileURL } from 'url'

const raiz = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
try {
  for (const linha of fs.readFileSync(path.join(raiz, '.env.local'), 'utf8').split(/\r?\n/)) {
    const m = linha.match(/^([A-Z_0-9]+)=(.*)$/)
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2]
  }
} catch { /* sem .env.local: as funções respondem "servidor sem chave" */ }

const PORTA = Number(process.env.PORT || 5198)

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost')
  const nome = url.pathname.replace(/^\/api\//, '').replace(/[^a-z0-9-]/gi, '')
  const arquivo = path.join(raiz, 'api', `${nome}.js`)
  if (!url.pathname.startsWith('/api/') || nome.startsWith('_') || !fs.existsSync(arquivo)) {
    res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"erro":"não existe"}')
  }
  const pedacos = []
  for await (const p of req) pedacos.push(p)
  const cru = Buffer.concat(pedacos).toString()
  let body = {}
  try { body = cru ? JSON.parse(cru) : {} } catch { body = Object.fromEntries(new URLSearchParams(cru)) }
  req.body = body
  req.query = Object.fromEntries(url.searchParams)
  res.status = (c) => { res.statusCode = c; return res }
  res.json = (o) => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(o)); return res }
  res.send = (o) => { res.end(o); return res }
  try {
    const mod = await import(pathToFileURL(arquivo).href)
    await mod.default(req, res)
  } catch (e) {
    console.error(nome, e)
    if (!res.writableEnded) { res.statusCode = 500; res.end('{"erro":"erro local"}') }
  }
}).listen(PORTA, () => console.log(`API local em http://localhost:${PORTA}`))
