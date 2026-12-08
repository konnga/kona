// Real Electron/preload with the Codex app-server protocol fixture; no model call.
import { _electron, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'

const root = process.cwd(), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-session-activity-')), project = join(home, 'project'), command = join(home, 'codex')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/codex-runtime-agent.mjs'), command); chmodSync(command, 0o755)
copyFileSync(join(root, 'tests/fixtures/mcp-form-schema.mjs'), join(home, 'mcp-form-schema.mjs'))
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, vite, pid
const errors = [], report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron and runtime with Codex protocol fixture; no model call' }
const shot = async name => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: join(root, '.verification/session-activity-' + name + '.png'), animations: 'disabled', scale: 'css' }) }
try {
  vite = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen()
  env.ELECTRON_RENDERER_URL = 'http://127.0.0.1:' + vite.httpServer.address().port + '/'
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => (await window.desktop.snapshot()).agents.length).catch(() => 0), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ project, command }) => {
    await window.desktop.configureAgent('codex', command)
    const workspace = await window.desktop.addProject(project)
    const session = await window.desktop.createSession({ projectId: workspace.id, agentId: 'codex', historyMode: 'local' })
    await window.desktop.rename(session.id, '运行指示验证')
    return session
  }, { project, command })
  await page.getByRole('button', { name: '运行指示验证', exact: true }).click()
  await page.evaluate(id => window.desktop.send(id, 'tool-hold'), session.id)
  await expect.poll(async () => {
    const detail = await page.evaluate(id => window.desktop.session(id), session.id)
    if (detail.session.state === 'error') throw new Error(JSON.stringify(detail.items.slice(-3).map(item => ({ title: item.title, text: item.text, state: item.state }))))
    return detail.session.state
  }).toBe('running')
  const row = page.locator('.navigation').getByRole('button', { name: '运行指示验证', exact: true })
  await expect(row.locator('.au-spinner')).toBeVisible()
  await expect(row.getByRole('status', { name: '正在执行', exact: true })).toBeVisible()
  await expect(row.locator('.activity-dot')).toHaveCount(0)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  assert.equal(await row.locator('.au-spinner > span').first().evaluate(element => getComputedStyle(element).animationName), 'au-content-spin')
  await page.setViewportSize({ width: 1440, height: 900 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' }); await row.hover(); await shot('desktop')
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('dark')
  await page.setViewportSize({ width: 390, height: 844 })
  if (await page.getByRole('button', { name: '关闭工作区', exact: true }).isVisible()) await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  const mobileRow = page.getByRole('dialog', { name: '会话', exact: true }).getByRole('button', { name: '运行指示验证', exact: true })
  await expect(mobileRow.locator('.au-spinner')).toBeVisible(); await shot('narrow')
  await page.evaluate(id => window.desktop.stop(id), session.id)
  await expect.poll(() => page.evaluate(id => window.desktop.session(id).then(value => value.session.state), session.id)).toBe('idle')
  await expect(row.locator('.au-spinner')).toHaveCount(0)
  await expect(row.locator('.activity-dot')).toHaveCount(0)
  await expect(mobileRow.locator('.au-spinner')).toHaveCount(0)
  assert.deepEqual(errors, []); report.passed = true
} finally {
  if (app) await app.close(); if (vite) await vite.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  writeFileSync(join(root, '.verification/session-activity.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: active local session spinner, stop cleanup, desktop/dark/narrow layouts; Codex fixture only.')
