import { _electron, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'
import { mkdtemp, readFile, writeFile, realpath, lstat, rename, rm, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = await mkdtemp(join(tmpdir(), 'kona-hmr-')), nonce = randomUUID()
const link = join(root, 'node_modules/@buddy-ui/vue'), source = await realpath(join(link, 'src/components/BButton.vue'))
assert((await lstat(link)).isSymbolicLink())
assert.equal(source, await realpath(join(root, '../apple-ui/packages/vue/src/components/BButton.vue')))
const original = await readFile(source), mode = (await lstat(source)).mode
const blocks = ['first', 'second'].map(value => `\n<style>\n/* kona-hmr-${nonce} */\n.au-button { --kona-hmr-proof: ${value}; }\n</style>\n`)
const scratch = `${source}.kona-hmr-${nonce}.tmp`
let app, server, modified = false, cleaned = false
const report = { date: new Date().toISOString(), passed: false, realSymlink: true, firstUpdate: false, secondUpdate: false, draftPreserved: false, pageNotReloaded: false, sourceRestored: false, sourceSha256: createHash('sha256').update(original).digest('hex') }
async function edit(change) {
  const before = await readFile(source, 'utf8'), after = change(before)
  if (before === after) return
  await writeFile(scratch, after, { mode })
  try {
    if (await readFile(source, 'utf8') !== before) throw new Error('Buddy UI source changed concurrently; temporary edit was not applied')
    await rename(scratch, source)
  } finally { await rm(scratch, { force: true }) }
}
async function cleanup() {
  if (cleaned) return; cleaned = true
  try {
    if (modified) await edit(text => blocks.reduce((value, block) => value.replace(block, ''), text))
    report.sourceRestored = (await readFile(source)).equals(original)
  } finally {
    if (app) await app.close()
    if (server) await server.close()
    await rm(scratch, { force: true }); await rm(home, { recursive: true, force: true })
    await mkdir(join(root, '.verification'), { recursive: true })
    await writeFile(join(root, '.verification/buddy-hmr.json'), JSON.stringify(report, null, 2))
  }
}
const onSignal = () => { void cleanup().finally(() => process.exit(130)) }
process.once('SIGINT', onSignal); process.once('SIGTERM', onSignal)
try {
  server = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { port: 0, host: '127.0.0.1' } })
  await server.listen()
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`, env = { ...process.env, KONA_HOME: home, KONA_HMR_URL: url }
  delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ executablePath: require('electron'), args: [join(root, 'tests/fixtures/hmr-desktop.mjs')], env, timeout: 30000 })
  const page = await app.firstWindow({ timeout: 30000 }); page.setDefaultTimeout(30000)
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  const draft = page.getByRole('textbox', { name: '消息', exact: true })
  await draft.fill('HMR_DRAFT_MUST_SURVIVE')
  await page.evaluate(value => { window.__konaHmrMarker = value }, nonce)
  const proof = () => page.locator('.au-button').first().evaluate(element => getComputedStyle(element).getPropertyValue('--kona-hmr-proof').trim())
  assert.equal(await proof(), '')
  modified = true; await edit(text => text + blocks[0])
  await expect.poll(proof, { timeout: 30000 }).toBe('first'); report.firstUpdate = true
  await edit(text => { assert(text.includes(blocks[0])); return text.replace(blocks[0], blocks[1]) })
  await expect.poll(proof, { timeout: 30000 }).toBe('second'); report.secondUpdate = true
  assert.equal(await draft.inputValue(), 'HMR_DRAFT_MUST_SURVIVE'); report.draftPreserved = true
  assert.equal(await page.evaluate(() => window.__konaHmrMarker), nonce); report.pageNotReloaded = true
  await edit(text => text.replace(blocks[1], ''))
  await expect.poll(proof, { timeout: 30000 }).toBe('')
  assert((await readFile(source)).equals(original)); report.sourceRestored = true; modified = false
  assert.deepEqual(errors, []); report.passed = true
  console.log('PASS: real linked Buddy UI SFC updates twice without page reload or draft loss; original source bytes restored.')
} finally {
  await cleanup(); process.off('SIGINT', onSignal); process.off('SIGTERM', onSignal)
}
