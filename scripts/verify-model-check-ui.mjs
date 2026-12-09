// Actual Electron/preload/backend, synthetic model protocol only.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
const home = mkdtempSync(join(tmpdir(), 'kona-model-check-ui-')), command = join(home, 'claude-fixture')
copyFileSync(join(root, 'tests/fixtures/model-check-agent.mjs'), command); chmodSync(command, 0o755)
mkdirSync(join(root, '.verification'), { recursive: true })
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const errors = [], prefix = process.env.KONA_EXECUTABLE ? 'packaged-model-check' : 'model-check'
const report = { date: new Date().toISOString(), packaged: Boolean(process.env.KONA_EXECUTABLE), evidence: 'Electron + protocol fixture; not real model evidence', passed: false }
const mode = value => writeFileSync(join(home, 'mode'), value)
const card = () => page.getByRole('region', { name: 'Claude Code 设置', exact: true })
async function launch() {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
}
async function open() {
  await page.getByRole('button', { name: '设置', exact: true }).click()
  await page.getByRole('navigation', { name: '设置分类' }).getByRole('button', { name: 'Agent', exact: true }).click()
  await page.locator('.agent-setting').filter({ has: page.getByText('Claude Code', { exact: true }) }).locator('button[aria-expanded]').first().click()
}
async function result(status) { await expect.poll(() => page.evaluate(async () => { const a = (await window.desktop.snapshot()).agents.find(a => a.id === 'claude'); return !a.modelCheckRunning && a.modelCheck?.status }), { timeout: 10000 }).toBe(status) }
try {
  await launch(); await page.evaluate(command => window.desktop.configureAgent('claude', command), command); await open()
  await card().getByText('验证会发送一条测试消息，可能消耗模型额度。', { exact: true }).waitFor()
  mode('success'); await card().getByRole('button', { name: '验证默认模型', exact: true }).click(); await result('passed')
  await card().getByRole('status').filter({ hasText: '默认模型已完成一次测试回复' }).waitFor()
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await card().scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ colorScheme: 'light' }); await card().scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 })
  mode('error'); await card().getByRole('button', { name: '验证默认模型', exact: true }).click(); await result('failed')
  await card().getByRole('status').filter({ hasText: '模型调用未完成' }).waitFor()
  assert(!(await page.locator('body').innerText()).includes('SYNTHETIC_CREDENTIAL'))
  mode('hold'); await card().getByRole('button', { name: '验证默认模型', exact: true }).click()
  await card().getByRole('button', { name: '取消模型验证' }).waitFor()
  const owner = pid
  await app.close(); app = undefined; await launch(); assert.equal(pid, owner); await open()
  await card().getByRole('button', { name: '取消模型验证' }).click(); await result('cancelled')
  await card().getByRole('status').filter({ hasText: '模型验证已取消' }).waitFor()
  const snapshot = await page.evaluate(() => window.desktop.snapshot())
  assert.equal(snapshot.sessions.length, 0); assert.equal(snapshot.projects.length, 0)
  assert(!JSON.stringify(snapshot).includes('KONA_CHECK_')); assert(!JSON.stringify(snapshot).includes('SYNTHETIC_CREDENTIAL'))
  assert.deepEqual(errors, []); report.passed = true
  report.checks = ['explicit model request separate from protocol check', 'pass/fail/cancel states', 'no raw error or answer persisted', 'no Kona sessions created', 'window reconnect can cancel active check', 'desktop/dark/narrow']
} finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 100; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  if (pid) throw new Error(`Backend still running; retained ${home}`)
  writeFileSync(join(root, `.verification/${prefix}-ui.json`), JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
console.log('PASS: Electron model-check controls and result states; protocol fixture, not real model.')
