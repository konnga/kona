// Official gh executable with an isolated local HTTPS API fixture. No live account.
import { GitHub } from '../src/service/github.ts'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer as httpServer } from 'node:http'
import { createServer as httpsServer } from 'node:https'
import { connect } from 'node:net'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
const command = process.env.KONA_GH_EXECUTABLE
if (!command) throw new Error('Set KONA_GH_EXECUTABLE to an official gh executable; a CLI fixture is not accepted here.')
const home = mkdtempSync(join(tmpdir(), 'kona-gh-api-')), cert = join(home, 'cert.pem'), key = join(home, 'key.pem')
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=api.github.com', '-addext', 'subjectAltName=DNS:api.github.com'], { stdio: 'pipe' })
const version = execFileSync(command, ['--version'], { encoding: 'utf8' }).split('\n')[0]; assert.match(version, /^gh version /)
const calls = [], connections = new Set(), secret = 'SYNTHETIC_GH_TOKEN', tip = 'a'.repeat(40), base = 'b'.repeat(40)
let dropPost = false
const pull = { number: 4, html_url: 'https://github.com/test/demo/pull/4', title: 'title', state: 'open', draft: true, base: { repo: { full_name: 'test/demo' }, ref: 'main', sha: base }, head: { repo: { full_name: 'test/demo' }, ref: 'feature', sha: tip } }
const api = httpsServer({ cert: readFileSync(cert), key: readFileSync(key) }, async (request, response) => {
  let data = ''; for await (const chunk of request) data += chunk
  assert.equal(request.headers.authorization, `token ${secret}`)
  const body = data ? JSON.parse(data) : null, url = new URL(request.url, 'https://api.github.com'); calls.push({ method: request.method, path: url.pathname, body })
  response.setHeader('Content-Type', 'application/json')
  if (request.method === 'POST') { if (dropPost) { request.socket.destroy(); return }; response.statusCode = 201; response.end(JSON.stringify(pull)); return }
  let result
  if (url.pathname === '/user') result = { id: 1, login: 'test' }
  else if (url.pathname === '/repos/test/demo') result = { id: 2, full_name: 'test/demo', default_branch: 'main', permissions: { push: true } }
  else if (url.pathname.includes('/branches/')) { const name = decodeURIComponent(url.pathname.split('/branches/')[1]); result = { name, commit: { sha: name === 'feature' ? tip : base } } }
  else if (url.pathname === '/repos/test/demo/pulls') result = []
  else if (url.pathname === '/repos/test/demo/pulls/4') result = pull
  else { response.statusCode = 404; result = { message: 'not found' } }
  response.end(JSON.stringify(result))
})
await new Promise(resolve => api.listen(0, '127.0.0.1', resolve))
const proxy = httpServer(); proxy.on('connect', (request, client, head) => {
  if (request.url !== 'api.github.com:443') { client.destroy(); return }
  connections.add(client); client.on('close', () => connections.delete(client)); const upstream = connect(api.address().port, '127.0.0.1', () => { client.write('HTTP/1.1 200 Connection Established\r\n\r\n'); if (head.length) upstream.write(head); client.pipe(upstream); upstream.pipe(client) }); upstream.on('error', () => client.destroy()); client.on('error', () => upstream.destroy()); client.on('close', () => upstream.destroy())
}); await new Promise(resolve => proxy.listen(0, '127.0.0.1', resolve))
for (const key of ['GH_TOKEN', 'GITHUB_TOKEN', 'GH_ENTERPRISE_TOKEN', 'GITHUB_ENTERPRISE_TOKEN', 'GH_HOST', 'GH_REPO', 'HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'NO_PROXY', 'http_proxy', 'https_proxy', 'all_proxy', 'no_proxy']) delete process.env[key]
Object.assign(process.env, { GH_TOKEN: secret, GH_CONFIG_DIR: home, SSL_CERT_FILE: cert, HTTPS_PROXY: `http://127.0.0.1:${proxy.address().port}`, NO_PROXY: '' })
const report = { date: new Date().toISOString(), evidence: 'official gh executable; local isolated TLS GitHub API fixture and synthetic token; no live account or online mutation', version, passed: false, checks: [] }
try {
  const gh = await GitHub.open(command, home); assert.equal((await gh.actor()).login, 'test'); assert.equal((await gh.repository('test/demo')).id, 2); assert.equal(await gh.branch('test/demo', 'feature'), tip); assert.deepEqual(await gh.existing('test/demo', 'test/demo', 'feature', 'main'), [])
  const body = { title: 'title', body: 'line one\n`literal` $(not shell)', head: 'test:feature', head_repo: 'demo', base: 'main', draft: true, maintainer_can_modify: false }
  assert.equal(gh.parsePull('test/demo', await gh.api('repos/test/demo/pulls', body)).number, 4); assert.deepEqual(calls.find(call => call.method === 'POST').body, body); assert.equal((await gh.pull('test/demo', 4)).headOid, tip)
  dropPost = true; const count = calls.length; await assert.rejects(() => gh.api('repos/test/demo/pulls', body), error => error instanceof Error && !error.message.includes(secret)); assert.equal(calls.slice(count).filter(call => call.method === 'POST').length, 1)
  report.passed = true; report.checks = ['official gh version and REST invocation', 'local TLS proxy prevents external network', 'actor/repository/ref/list/detail JSON', 'exact multiline stdin JSON and one POST', 'dropped POST response not retried by gh', 'synthetic credential never appears in surfaced error']
} finally {
  for (const client of connections) client.destroy(); api.closeAllConnections(); await Promise.all([new Promise(resolve => api.close(resolve)), new Promise(resolve => proxy.close(resolve))]); mkdirSync('.verification', { recursive: true }); writeFileSync('.verification/github-cli.json', JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: official gh through local TLS API fixture; not a live GitHub account test.')
