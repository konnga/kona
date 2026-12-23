import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { spawn } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-upgrade-desktop-')), project = join(home, 'project'), fixture = join(home, 'fixture-claude')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), fixture); chmodSync(fixture, 0o755)
const source = join(home, 'old-service.mjs')
writeFileSync(source, `import {register} from ${JSON.stringify(import.meta.resolve('tsx/esm/api'))}; register(); globalThis.__KONA_RUNTIME_BUILD__='desktop-old'; await import(${JSON.stringify(pathToFileURL(join(root, 'packages/service/src/index.ts')).href)});`)
const env = { ...process.env, KONA_HOME: home, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, old
const logs = [], errors = []
function descriptor() { try { return JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')) } catch { return null } }
async function until(read, timeout = 30000) {
  const deadline = Date.now() + timeout
  while (Date.now() < deadline) { const value = await read(); if (value) return value; await new Promise(resolve => setTimeout(resolve, 50)) }
  throw new Error('Desktop upgrade verification timed out')
}
async function rpc(d, body) {
  const response = await fetch(`http://127.0.0.1:${d.port}/rpc`, { method: 'POST', headers: { Authorization: `Bearer ${d.token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  const value = await response.json(); if (value.error) throw new Error(value.error); return value.result
}
try {
  old = spawn(process.execPath, [source], { env, stdio: ['ignore', 'ignore', 'pipe'] })
  old.stderr.on('data', data => logs.push(data.toString()))
  const first = await until(descriptor)
  await rpc(first, { method: 'agents.configure', id: 'claude', command: fixture })
  const p = await rpc(first, { method: 'projects.add', path: project })
  const session = await rpc(first, { method: 'sessions.create', projectId: p.id, agentId: 'claude' })
  await rpc(first, { method: 'sessions.send', id: session.id, text: '升级时保留此任务' })
  await until(async () => (await rpc(first, { method: 'sessions.get', id: session.id })).session.state === 'awaiting')
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  const page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message))
  await page.locator('.runtime-banner').filter({ hasText: '上一版本' }).waitFor()
  await expect(page.getByRole('contentinfo', { name: 'Agent 状态栏' })).toContainText('等待更新')
  await expect(page.getByRole('contentinfo', { name: 'Agent 状态栏' })).not.toContainText('读取失败')
  assert.equal(descriptor().pid, first.pid)
  assert.equal(await page.getByRole('button', { name: '发送消息', exact: true }).isDisabled(), true)
  await page.getByRole('button', { name: /^升级时保留此任务/ }).click()
  await page.getByRole('button', { name: '允许此次操作', exact: true }).waitFor()
  await page.screenshot({ path: join(root, '.verification/runtime-upgrade-pending.png'), scale: 'css', animations: 'disabled' })
  await page.getByRole('button', { name: '停止生成', exact: true }).click()
  await until(() => { const next = descriptor(); return next && next.pid !== first.pid })
  await expect.poll(() => page.evaluate(async () => (await window.desktop.runtimeStatus()).state), { timeout: 30000 }).toBe('connected')
  assert.notEqual(descriptor().pid, first.pid)
  await page.locator('.runtime-banner').waitFor({ state: 'hidden' })
  assert.equal(await page.locator('.runtime-banner').count(), 0)
  await page.waitForFunction(() => !document.querySelector('.error-banner'))
  const recovered = await page.evaluate(id => window.desktop.session(id), session.id)
  assert.equal(recovered.session.state, 'idle')
  assert.equal(recovered.items.filter(item => item.kind === 'user').length, 1)
  assert.equal(recovered.items.filter(item => item.state === 'pending').length, 0)
  assert.equal(await page.getByRole('textbox', { name: '消息', exact: true }).isEnabled(), true)
  await page.screenshot({ path: join(root, '.verification/runtime-upgrade-complete.png'), scale: 'css', animations: 'disabled' })
  assert.deepEqual(errors, [])
  writeFileSync(join(root, '.verification', process.env.KONA_EXECUTABLE ? 'packaged-runtime-upgrade.json' : 'runtime-upgrade-desktop.json'), JSON.stringify({ date: new Date().toISOString(), passed: true, packaged: !!process.env.KONA_EXECUTABLE, model: 'protocol fixture', checks: ['old busy service preserved', 'new prompt blocked', 'stop from actual UI', 'idle service automatically replaced', 'history and expired permissions preserved'] }, null, 2))
  console.log('PASS: Electron upgrade UI preserves busy service, accepts stop, automatically upgrades idle service and restores history. No model called.')
} catch (error) { console.error(logs.join('').slice(-2000)); throw error }
finally {
  if (app) await app.close()
  const current = descriptor()
  if (current) { try { process.kill(current.pid, 'SIGTERM') } catch {} }
  if (old?.exitCode === null && old.signalCode === null) old.kill('SIGTERM')
  await until(() => { if (!current) return true; try { process.kill(current.pid, 0); return false } catch { return true } }, 10000)
  rmSync(home, { recursive: true, force: true })
}
