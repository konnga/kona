// Electron, preload, backend and protocol fixture; synthetic inputs only.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'kona-private-ui-')), project = join(home, 'project'), command = join(home, 'codex-fixture')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/codex-runtime-agent.mjs'), command); chmodSync(command, 0o755)
copyFileSync(join(root, 'tests/fixtures/mcp-form-schema.mjs'), join(home, 'mcp-form-schema.mjs'))
const env = { ...process.env, KONA_HOME: home, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-private-input' : 'private-input'
const secret = 'KONA_SYNTHETIC_PRIVATE_UI', unsubmitted = 'KONA_UNSUBMITTED_PRIVATE_UI'
let app, page, pid
const errors = []
const report = { date: new Date().toISOString(), environment: 'real Electron/backend + Codex protocol fixture; synthetic inputs', packaged: Boolean(process.env.KONA_EXECUTABLE), passed: false }
async function launch() {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')).pid
}
async function select(title) { await page.getByRole('button', { name: new RegExp(`^${title}`) }).click() }
const card = () => page.getByRole('region', { name: '需要私密输入', exact: true })
const field = () => card().getByLabel('Secret', { exact: true })
const calls = () => readFileSync(join(project, '.codex-runtime-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
async function idle(id) { await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, id)).toBe('idle') }
try {
  await launch()
  const { one, other } = await page.evaluate(async ({ project, command }) => {
    await window.desktop.configureAgent('codex', command)
    const p = await window.desktop.addProject(project)
    const one = await window.desktop.createSession({ projectId: p.id, agentId: 'codex', historyMode: 'local' })
    const other = await window.desktop.createSession({ projectId: p.id, agentId: 'codex', historyMode: 'local' })
    await window.desktop.rename(one.id, '私密输入验证'); await window.desktop.rename(other.id, '另一个会话')
    await window.desktop.send(one.id, 'secret-replay')
    return { one, other }
  }, { project, command })
  await select('私密输入验证'); await field().waitFor()
  await expect(field()).toHaveAttribute('type', 'password')
  await expect(field()).toHaveAttribute('autocomplete', 'off')
  await expect(card().getByRole('button', { name: '提交回答' })).toBeDisabled()
  await field().fill(unsubmitted)
  // A same-state backend refresh must preserve a draft.
  await page.evaluate(id => window.desktop.rename(id, '私密输入验证（刷新）'), one.id)
  await page.getByRole('heading', { name: '私密输入验证（刷新）', exact: true }).waitFor()
  await expect(field()).toHaveValue(unsubmitted)
  await select('另一个会话'); await select('私密输入验证'); await expect(field()).toHaveValue('')
  await field().fill(unsubmitted)
  const beforeRestart = pid
  await app.close(); app = undefined; await launch(); assert.equal(pid, beforeRestart)
  await select('私密输入验证'); await expect(field()).toHaveValue('')
  await field().fill(secret); await card().getByLabel('Context', { exact: true }).fill('public test context')
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await card().scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: 'light' })
  await card().getByRole('button', { name: '提交回答' }).scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await card().getByRole('button', { name: '提交回答' }).click(); await idle(one.id)
  await expect(field()).toHaveValue(''); await expect(field()).toBeDisabled()
  const replies = calls().filter(frame => frame.id === 'secret' && frame.result)
  assert.equal(replies.length, 1); assert.deepEqual(replies[0].result.answers.password.answers, [secret])
  await page.setViewportSize({ width: 1180, height: 800 })
  for (const action of ['skip', 'stop']) {
    const target = await page.evaluate(async ({ projectId, action }) => {
      const s = await window.desktop.createSession({ projectId, agentId: 'codex', historyMode: 'local' })
      await window.desktop.rename(s.id, `私密输入 ${action}`); await window.desktop.send(s.id, action === 'stop' ? 'secret-stop' : 'secret')
      return s
    }, { projectId: one.projectId, action })
    await select(`私密输入 ${action}`); await field().fill(unsubmitted)
    if (action === 'skip') await card().getByRole('button', { name: '跳过', exact: true }).click()
    else await page.getByRole('button', { name: '停止生成', exact: true }).click()
    await idle(target.id); await expect(field()).toHaveValue(''); await expect(field()).toBeDisabled()
  }
  const detail = await page.evaluate(id => window.desktop.session(id), one.id)
  assert(!JSON.stringify(detail).includes(secret)); assert(!JSON.stringify(calls()).includes(unsubmitted))
  const allReplies = calls().filter(frame => frame.id === 'secret' && frame.result)
  assert.deepEqual(allReplies.at(-2).result.answers.password.answers, [])
  assert.deepEqual(allReplies.at(-1).result.answers, {})
  assert(!await page.evaluate(value => JSON.stringify(localStorage).includes(value), secret))
  assert.deepEqual(errors, [])
  report.passed = true
  report.checks = ['password control', 'empty private input blocked', 'same-state refresh preserves draft', 'session switch clears draft', 'window reconnect clears draft while task survives', 'single-use submit', 'decline sends no draft', 'stop expires input', 'no input values in returned conversation or SQLite', 'desktop/dark/narrow']
} finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 100; i++) {
    try { process.kill(pid, 0) } catch { pid = undefined; break }
    await new Promise(resolve => setTimeout(resolve, 50))
  }
  if (pid) throw new Error(`Verification backend still running; retained ${home}`)
  for (const name of ['kona.sqlite', 'kona.sqlite-wal']) if (existsSync(join(home, name))) {
    const bytes = readFileSync(join(home, name)); assert(!bytes.includes(Buffer.from(secret))); assert(!bytes.includes(Buffer.from(unsubmitted)))
  }
  writeFileSync(join(root, `.verification/${prefix}-ui.json`), JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
console.log('PASS: private input UI, draft lifecycle, masked desktop/dark/narrow and no SQLite input persistence; protocol fixture only.')
