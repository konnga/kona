// Actual Electron/preload/backend. Protocol fixture runs and a fake gh on PATH; no real GitHub request.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
mkdirSync(join(root, '.verification'), { recursive: true })
const shellGh = process.platform !== 'win32'
const errors = []
const report = { date: new Date().toISOString(), evidence: 'Electron + protocol fixture + fake gh; no real GitHub request', passed: false, checks: [] }
let app, page, pid

async function launch(home, gh) {
  // gh: null = not installed; true = star succeeds; false = star is refused.
  const env = { ...process.env, KONA_HOME: home, KONA_TEST_MODE: '1', CLAUDE_CONFIG_DIR: join(home, 'claude-config'), PI_CODING_AGENT_DIR: join(home, 'pi-config'), PI_OFFLINE: '1' }
  delete env.ELECTRON_RUN_AS_NODE
  if (gh !== null) {
    mkdirSync(join(home, 'bin'))
    writeFileSync(join(home, 'bin', 'gh'), `#!/bin/sh
printf '%s\\n' "$*" >> "${join(home, 'gh.log')}"
case "$*" in
  *" -X PUT "*) ${gh ? 'exit 0' : 'echo "gh: Forbidden (HTTP 403)" >&2; exit 1'} ;;
  *) echo "gh: Not Found (HTTP 404)" >&2; exit 1 ;;
esac
`)
    chmodSync(join(home, 'bin', 'gh'), 0o755)
    env.PATH = `${join(home, 'bin')}:${env.PATH ?? ''}`
  }
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')).pid
}
async function close() {
  if (app) { await app.close(); app = undefined }
  // The backend outlives its window by design; stop the one this launch started.
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 100; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  if (pid) throw new Error('Backend still running')
  pid = undefined
}

const starMessage = () => page.locator('[data-message-id="star-prompt"]')
const ghCalls = home => readFileSync(join(home, 'gh.log'), 'utf8').trim().split('\n')
const saved = home => JSON.parse(readFileSync(join(home, 'star-prompt.json'), 'utf8'))
const shot = name => page.screenshot({ path: join(root, `.verification/star-prompt-${name}.png`), scale: 'css', animations: 'disabled' })

/** Real runs through the protocol fixture, so the renderer observes genuine completions. */
async function completeRuns(home, count) {
  const project = join(home, 'Verification'), command = join(home, 'fixture-claude')
  mkdirSync(project)
  copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
  await expect.poll(() => page.evaluate(async command => { try { await window.desktop.configureAgent('claude', command); return true } catch { return false } }, command), { timeout: 45000 }).toBe(true)
  const projectId = await page.evaluate(async project => (await window.desktop.addProject(project)).id, project)
  const id = await page.evaluate(async projectId => (await window.desktop.createSession({ projectId, agentId: 'claude', historyMode: 'local' })).id, projectId)
  for (let i = 1; i <= count; i++) {
    await page.evaluate(async ({ id, i }) => { await window.desktop.send(id, `第 ${i} 次运行`) }, { id, i })
    await expect.poll(() => page.evaluate(async id => (await window.desktop.snapshot()).pending?.find(entry => entry.kind === 'approval' && entry.sessionId === id)?.request?.requestId ?? null, id), { timeout: 20000 }).not.toBeNull()
    const requestId = await page.evaluate(async id => (await window.desktop.snapshot()).pending.find(entry => entry.sessionId === id).request.requestId, id)
    await page.evaluate(async ({ id, requestId }) => { await window.desktop.answer({ sessionId: id, requestId, allowed: true }) }, { id, requestId })
    await expect.poll(() => page.evaluate(async id => (await window.desktop.snapshot()).sessions.find(session => session.id === id)?.state, id), { timeout: 20000 }).toBe('idle')
    if (i < count) { await page.waitForTimeout(2500); assert.equal(await starMessage().count(), 0, `prompt before completion ${count} (at ${i})`) }
  }
  await expect(starMessage()).toBeVisible({ timeout: 15000 })
}

async function scenario(name, gh, run) {
  if (gh !== null && !shellGh) { console.log(`SKIP ${name}: fake gh needs a POSIX shell`); return }
  const home = mkdtempSync(join(tmpdir(), 'kona-star-prompt-ui-'))
  try {
    await launch(home, gh)
    await run(home)
    report.checks.push(name)
  } finally {
    await close()
    rmSync(home, { recursive: true, force: true })
  }
}

try {
  await scenario('three real completions ask once, in-app star persists completion, desktop/dark/narrow', true, async home => {
    await completeRuns(home, 3)
    await page.getByRole('button', { name: '在 GitHub 上点 Star', exact: true }).waitFor()
    assert.equal(saved(home).completedRuns, 3)
    await shot('light')
    await page.setViewportSize({ width: 390, height: 844 }); await shot('narrow')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'dark' }); await page.waitForTimeout(400); await shot('dark')
    await page.emulateMedia({ colorScheme: 'light' })
    await page.getByRole('button', { name: '在 GitHub 上点 Star', exact: true }).click()
    await expect(page.locator('.au-message').filter({ hasText: '已 Star，感谢支持！' })).toBeVisible({ timeout: 10000 })
    await shot('starred')
    assert.equal(saved(home).completed, true)
    assert.deepEqual(ghCalls(home), ['api --hostname github.com user/starred/konnga/kona', 'api --hostname github.com -X PUT user/starred/konnga/kona'])
  })
  await scenario('closing the prompt doubles the distance and starts the cooldown', true, async home => {
    await completeRuns(home, 3)
    await starMessage().locator('.au-message-close').click()
    await expect(starMessage()).toHaveCount(0)
    const state = saved(home)
    assert.equal(state.baselineRuns, 3); assert.equal(state.step, 6); assert.equal(state.completed, false); assert.ok(state.deferredUntil > Date.now())
    assert.deepEqual(await page.evaluate(() => window.desktop.starPromptRunCompleted(6)), { prompt: false })
    await page.waitForTimeout(2500); assert.equal(await starMessage().count(), 0)
  })
  await scenario('without gh the prompt offers the browser instead', null, async home => {
    await completeRuns(home, 3)
    await expect(page.getByRole('button', { name: '打开 GitHub', exact: true })).toBeVisible({ timeout: 10000 })
    await shot('web')
    await starMessage().locator('.au-message-close').click()
    assert.equal(saved(home).completed, false)
  })
  await scenario('a refused direct star hands over to the browser button', false, async home => {
    await completeRuns(home, 3)
    await page.getByRole('button', { name: '在 GitHub 上点 Star', exact: true }).click()
    await expect(page.getByRole('button', { name: '打开 GitHub', exact: true })).toBeVisible({ timeout: 10000 })
    await expect(page.locator('.au-message').filter({ hasText: '正在 Star' })).toHaveCount(0)
    assert.equal(saved(home).completed, false)
  })
  assert.deepEqual(errors, []); report.passed = true
} finally { writeFileSync(join(root, '.verification/star-prompt-ui.json'), JSON.stringify(report, null, 2)) }
console.log(`PASS: star prompt (${report.checks.join('; ')}); protocol fixture and fake gh, no real GitHub request.`)
