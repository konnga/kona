// Real Electron/preload/backend; quota values are synthetic protocol fixtures.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'

const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-status-bar-'))), data = join(home, 'data'), project = join(home, 'Kona'), command = join(home, 'usage-agent')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/agent-usage-agent.mjs'), command); chmodSync(command, 0o755)
const store = new Store(data)
store.setSetting('agent.codex.command', command); store.setSetting('agent.antigravity.command', command); store.setSetting('agent.claude.command', join(home, 'missing-claude')); store.close()
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1', KONA_USAGE_FIXTURE_HOME: home, CLAUDE_CONFIG_DIR: join(home, 'claude') }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const errors = [], report = { date: new Date().toISOString(), evidence: 'real Electron/preload/backend; synthetic quota protocol, no cloud model', passed: false, checks: [] }
const shot = name => page.screenshot({ path: join(root, `.verification/agent-status-${name}.png`), animations: 'disabled', scale: 'css' })
async function geometry() {
  const result = await page.evaluate(() => {
    const bar = document.querySelector('.agent-status-bar').getBoundingClientRect()
    const main = document.querySelector('.conversation')
    return { left: bar.left, right: bar.right, bottom: bar.bottom, height: bar.height, width: innerWidth, viewport: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth, mainBottom: main?.getBoundingClientRect().bottom }
  })
  assert.equal(result.left, 0); assert.equal(result.right, result.width); assert.equal(result.bottom, result.viewport); assert.equal(result.overflow, false)
  if (result.mainBottom) assert(result.mainBottom <= result.viewport - result.height + 1)
}
async function hoverFitsFooter(button) {
  await button.hover()
  const spacing = await button.evaluate(element => {
    const item = element.getBoundingClientRect(), footer = element.closest('.agent-status-bar').getBoundingClientRect()
    return { top: item.top - footer.top, bottom: footer.bottom - item.bottom }
  })
  assert(spacing.top <= 1 && spacing.bottom <= 1, `hover background leaves footer gaps: ${JSON.stringify(spacing)}`)
}
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message))
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.show(); window.focus() })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  await page.evaluate(async project => { localStorage.setItem('kona.lastAgent', 'codex'); await window.desktop.addProject(project) }, project)
  await page.reload()
  const bar = page.getByRole('contentinfo', { name: 'Agent 状态栏' }), agy = bar.locator('[data-agent="antigravity"]'), codex = bar.locator('[data-agent="codex"]')
  await expect(agy).toContainText('87%'); await expect(agy).toContainText('66%'); await expect(codex).toContainText('88%')
  const quotaCalls = () => readFileSync(join(home, 'calls'), 'utf8').trim().split('\n').map(line => JSON.parse(line)).filter(call => call.args?.includes('/usage')).length
  const initialCalls = quotaCalls()
  await page.evaluate(() => window.desktop.agentUsage('antigravity', undefined, true))
  assert.equal(quotaCalls(), initialCalls + 1, 'manual refresh bypasses a freshly successful reading')
  const beforeFocus = quotaCalls()
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.hide(); window.show(); window.focus() })
  await expect.poll(() => page.evaluate(() => window.desktop.runtimeStatus())).toMatchObject({ state: 'connected' })
  assert.equal(quotaCalls(), beforeFocus, 'native activation keeps a fresh reading')
  await page.setViewportSize({ width: 1440, height: 900 }); await geometry(); await shot('desktop')
  await hoverFitsFooter(agy); await shot('hover-desktop')
  await agy.click()
  const details = page.getByRole('dialog', { name: 'Antigravity', exact: true })
  await expect(details).toContainText('Gemini Models'); await expect(details).toContainText('Claude/GPT')
  await expect(details.locator('.agent-usage-header [data-agent-icon="antigravity"]')).toBeVisible()
  await expect(details).not.toContainText('剩余额度')
  await expect(details.getByRole('meter', { name: '5h', exact: true })).toHaveCount(2)
  await expect(details.getByRole('meter', { name: '1w', exact: true })).toHaveCount(2)
  const resetLabel = await page.evaluate(() => `${new Date('2027-01-01T08:00:00Z').toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 重置`)
  await expect(details.locator('.agent-usage-window-detail').first()).toContainText(`87% · ${resetLabel}`)
  const refreshButton = details.getByRole('button', { name: '刷新额度', exact: true }), closeButton = details.getByRole('button', { name: '关闭', exact: true })
  assert((await refreshButton.boundingBox()).x < (await closeButton.boundingBox()).x, 'refresh icon sits immediately before close')
  await shot('quota'); await page.keyboard.press('Escape'); await expect(agy).toBeFocused()
  await agy.press('Enter'); await refreshButton.click(); await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'dark' }); await geometry(); await hoverFitsFooter(agy); await shot('dark')
  await page.setViewportSize({ width: 390, height: 844 }); await geometry(); await hoverFitsFooter(agy); await shot('narrow')
  await agy.scrollIntoViewIfNeeded(); await agy.click(); await expect(details).toBeVisible()
  const box = await details.boundingBox(); assert(box.x >= 0 && box.x + box.width <= 390); assert(box.y >= 0 && box.y + box.height <= 844)
  await shot('narrow-quota'); await page.keyboard.press('Escape')
  await page.setViewportSize({ width: 1440, height: 900 }); await page.emulateMedia({ colorScheme: 'light' })
  const sessions = await page.evaluate(async () => {
    const project = (await window.desktop.snapshot()).projects[0]
    const original = await window.desktop.createSession({ projectId: project.id, agentId: 'codex', historyMode: 'local' })
    await window.desktop.rename(original.id, '原生额度会话')
    const profile = await window.desktop.createAgentProfile({ agentId: 'codex', name: '独立 API', kind: 'api', endpoint: 'https://example.invalid/v1', model: 'fixture-model', apiKey: 'synthetic-test-key' })
    await window.desktop.selectAgentProfile('codex', profile.id)
    const next = await window.desktop.createSession({ projectId: project.id, agentId: 'codex', historyMode: 'local' })
    await window.desktop.rename(next.id, 'API 额度会话')
    return { original: original.id, next: next.id, profileId: profile.id }
  })
  await page.getByRole('button', { name: /^原生额度会话/ }).click(); await expect(codex).toContainText('88%')
  assert.equal((await page.evaluate(id => window.desktop.agentUsage('codex', id), sessions.original)).profileId, '')
  await page.getByRole('button', { name: /^API 额度会话/ }).click(); await expect(codex).toContainText('API'); await expect(codex).not.toContainText('%')
  assert.equal((await page.evaluate(id => window.desktop.agentUsage('codex', id), sessions.next)).profileId, sessions.profileId)
  await geometry(); await shot('api-account')
  writeFileSync(join(home, 'mode'), 'login')
  const held = await page.evaluate(() => window.desktop.agentUsage('antigravity', undefined, true))
  assert.equal(held.automaticPaused, true); await expect(agy).toContainText('需登录')
  await agy.click(); await expect(page.getByRole('dialog', { name: 'Antigravity', exact: true })).toContainText('自动读取已暂停'); await shot('login-paused'); await page.keyboard.press('Escape')
  const heldCalls = quotaCalls()
  await page.evaluate(() => window.desktop.agentUsage('antigravity'))
  assert.equal(quotaCalls(), heldCalls, 'automatic reads do not launch a second login flow')
  writeFileSync(join(home, 'mode'), '')
  await page.evaluate(() => window.desktop.agentUsage('antigravity', undefined, true)); await expect(agy).toContainText('87%')
  await page.getByRole('button', { name: '设置', exact: true }).click(); await geometry(); await expect(bar).toBeVisible()
  // Exercise a real old preload against the current renderer, as in a window
  // left open while renderer HMR introduces a new native method.
  await app.close(); app = undefined
  const legacy = join(home, 'legacy-app')
  mkdirSync(legacy); cpSync(join(root, 'out'), join(legacy, 'out'), { recursive: true }); symlinkSync(join(root, 'node_modules'), join(legacy, 'node_modules'), 'dir')
  writeFileSync(join(legacy, 'package.json'), JSON.stringify({ name: 'kona', version: '0.1.0', main: 'out/main/index.js' }))
  const preload = join(legacy, 'out/preload/index.cjs'), source = readFileSync(preload, 'utf8')
  assert.equal((source.match(/\bagentUsage:/g) ?? []).length, 1)
  writeFileSync(preload, source.replace(/\bagentUsage:/, 'legacyAgentUsage:'))
  app = await _electron.launch({ executablePath: require('electron'), args: [legacy], env })
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  assert.equal(await page.evaluate(() => typeof window.desktop.agentUsage), 'undefined')
  const legacyBar = page.getByRole('contentinfo', { name: 'Agent 状态栏' }), legacyAgy = legacyBar.locator('[data-agent="antigravity"]')
  await expect(legacyAgy).toContainText('需重启'); await expect(legacyBar).not.toContainText('读取失败')
  await legacyAgy.click()
  await expect(page.getByRole('dialog', { name: 'Antigravity', exact: true })).toContainText('重新启动 Kona')
  await shot('old-preload')
  assert.deepEqual(errors, [])
  report.passed = true; report.checks = ['full-width footer stays at viewport bottom; content is unobscured', 'desktop/dark/narrow screenshots and no page overflow', 'horizontal access to all local agents', 'separate model groups and 5h/1w meters', 'keyboard open/Escape returns focus; manual refresh', 'narrow quota popover fits viewport', 'session-bound profile remains correct after changing default', 'API profile never shows native subscription quota', 'status bar remains visible in settings', 'real old preload without agentUsage shows restart instructions rather than provider failure', 'immediate manual refresh invokes the CLI again', 'native hide/show/focus reuses a fresh sample', 'interactive login pauses automatic CLI reads; manual refresh recovers; background updates reach the UI']
} catch (error) { report.error = String(error); throw error }
finally { if (app) await app.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; writeFileSync(join(root, '.verification/agent-status.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: Agent status bar, quota details, account isolation, desktop/dark/narrow; synthetic quota protocol only.')
