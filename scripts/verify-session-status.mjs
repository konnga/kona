// Real Electron/preload/service/Git; clearly synthetic Claude usage for UI assertions. No cloud model.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer } from 'vite'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = process.cwd(), require = createRequire(import.meta.url), home = mkdtempSync(join(tmpdir(), 'kona-session-status-')), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
let fixture = readFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), 'utf8')
fixture = fixture.replace("is_error: false, result: '你好，Kona'", "is_error: false, result: '你好，Kona', modelUsage: { 'claude-fixture': { inputTokens: 48000, outputTokens: 2000, cacheReadInputTokens: 12000, cacheCreationInputTokens: 0, contextWindow: 200000 } }")
fixture = fixture.replace("message: { id: 'message-1', content:", "message: { id: 'message-1', model: 'claude-fixture', usage: { input_tokens: 48000, output_tokens: 2000, cache_read_input_tokens: 12000, cache_creation_input_tokens: 0 }, content:")
writeFileSync(command, fixture); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
git(['init', '-qb', 'main']); writeFileSync(join(project, 'main.ts'), 'export const value = 1\n'); writeFileSync(join(project, 'deleted.txt'), 'remove me'); writeFileSync(join(project, 'before-name.txt'), 'renamed content'); git(['add', '.']); git(['commit', '-qm', 'initial']); unlinkSync(join(project, 'deleted.txt')); git(['mv', 'before-name.txt', 'after-name.txt']); writeFileSync(join(project, 'added.txt'), 'staged new'); git(['add', 'added.txt']); writeFileSync(join(project, 'main.ts'), 'export const value = 2\n'); writeFileSync(join(project, 'new.txt'), 'new')
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid, vite
const prefix = process.env.KONA_VERIFY_DEV === '1' ? 'session-status-development' : 'session-status', errors = []
const report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron, service, SQLite and Git; synthetic usage protocol for UI only; native runtime validation is verify-session-metrics-native', checks: [] }
const shot = async name => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), animations: 'disabled' }) }
async function launch() {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }).catch(() => 0), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
}
try {
  if (process.env.KONA_VERIFY_DEV === '1') { vite = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen(); env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${vite.httpServer.address().port}/` }
  await launch(); await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  const ids = await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const first = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); const second = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(first.id, '状态栏验证'); await window.desktop.rename(second.id, '空会话'); return { first: first.id, second: second.id } }, { command, project })
  await page.getByRole('button', { name: '状态栏验证', exact: true }).click()
  let bar = page.getByRole('group', { name: '会话状态栏', exact: true })
  await expect(bar).toBeVisible(); await expect(bar).toContainText('main'); await expect(bar).toContainText('M1'); await expect(bar).toContainText('?1'); await expect(bar.locator('.session-context-value')).toHaveText('—'); await expect(bar.locator('.session-context-fill')).toHaveCount(0)
  for (const label of ['M1', 'A1', 'D1', 'R1', '?1']) await expect(bar).toContainText(label)
  await expect(bar.getByRole('button', { name: '查看 Git 状态', exact: true })).toHaveAttribute('title', /修改 1.*新增 1.*删除 1.*重命名 1.*未跟踪 1/)
  writeFileSync(join(project, 'manual-refresh.txt'), 'external')
  await bar.getByRole('button', { name: '查看 Git 状态', exact: true }).click()
  await page.getByRole('dialog', { name: '工作目录 Git', exact: true }).getByRole('button', { name: '刷新', exact: true }).click()
  await expect(bar).toContainText('M1'); await expect(bar).toContainText('?2')
  unlinkSync(join(project, 'manual-refresh.txt'))
  await page.getByRole('dialog', { name: '工作目录 Git', exact: true }).getByRole('button', { name: '刷新', exact: true }).click()
  await expect(bar).toContainText('M1'); await expect(bar).toContainText('?1'); await page.keyboard.press('Escape')
  const before = readFileSync(join(project, '.git/index'))
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('验证状态信息')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await page.getByRole('button', { name: '允许此次操作', exact: true }).waitFor()
  await expect(bar.getByRole('button', { name: '查看执行时长', exact: true })).toContainText('执行中')
  await expect.poll(async () => (await page.evaluate(id => window.desktop.sessionMetrics(id), ids.first)).timing.activeStartedAt).toBeGreaterThan(0)
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect(bar).toContainText('30%'); await expect(bar).toContainText('62.0k tok'); await expect(bar).toContainText('M1'); await expect(bar).toContainText('?2')
  const barBox = await bar.boundingBox(), composerBox = await page.locator('.composer-container .au-composer').boundingBox(); assert(barBox.y + barBox.height <= composerBox.y + 1)
  await shot('light')
  await bar.getByRole('button', { name: '查看 Git 状态', exact: true }).click(); await expect(page.getByRole('dialog', { name: '工作目录 Git', exact: true })).toContainText('A · 新增'); await shot('git-details'); await page.keyboard.press('Escape')
  const usageTrigger = bar.getByRole('button', { name: '查看上下文与 token 用量', exact: true })
  await usageTrigger.click()
  const usage = page.getByRole('dialog', { name: 'Claude Code · 会话用量', exact: true }); await expect(usage).toContainText('60,000'); await expect(usage).toContainText('62,000'); await expect(usage).not.toContainText('最近一次模型请求'); await expect(usage).not.toContainText('累计用量采用')
  await expect(bar.locator('.session-context-fill')).toHaveAttribute('stroke-dasharray', '30 100')
  const refreshUsage = usage.getByRole('button', { name: '刷新会话用量', exact: true }), closeUsage = usage.getByRole('button', { name: '关闭', exact: true })
  const usageHeading = usage.getByRole('heading'), refreshHint = page.getByRole('tooltip', { name: '刷新', exact: true })
  await expect(usageHeading).toBeFocused()
  await expect(refreshHint).toHaveCount(0)
  await shot('usage-details')
  await refreshUsage.hover()
  await expect(refreshHint).toBeVisible()
  const refreshBox = await refreshUsage.boundingBox(), closeBox = await closeUsage.boundingBox(); assert(refreshBox.x + refreshBox.width <= closeBox.x + 1); assert(Math.abs(refreshBox.y - closeBox.y) < 2)
  await expect(refreshUsage).toHaveText(''); await refreshUsage.click(); await expect(refreshUsage).toBeEnabled(); await expect(usage).toContainText('62,000')
  await closeUsage.click(); await expect(usage).toHaveCount(0); await expect(usageTrigger).toBeFocused()
  await usageTrigger.press('Enter')
  await expect(usageHeading).toBeFocused()
  await expect(refreshHint).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(refreshUsage).toBeFocused()
  await expect(refreshHint).toBeVisible()
  await page.keyboard.press('Tab')
  await expect(closeUsage).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(usage).toHaveCount(0)
  await expect(usageTrigger).toBeFocused()
  await bar.getByRole('button', { name: '查看执行时长', exact: true }).click(); await expect(page.getByRole('dialog', { name: '执行时长', exact: true })).toContainText('排除轮次之间的空闲'); await page.keyboard.press('Escape')
  await bar.getByRole('button', { name: '查看 Git 状态', exact: true }).click()
  await page.getByRole('dialog', { name: '工作目录 Git', exact: true }).getByRole('button', { name: '查看改动', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: '改动', exact: true }).getByRole('radio', { name: '提交', exact: true })).toHaveAttribute('aria-checked', 'true')
  assert.deepEqual(readFileSync(join(project, '.git/index')), before)
  await page.getByRole('button', { name: '空会话', exact: true }).click(); await expect(bar.locator('.session-context-value')).toHaveText('—'); await expect(bar.locator('.session-context-fill')).toHaveCount(0); await expect(bar).toContainText('— tok'); await expect(bar).not.toContainText('62.0k')
  await page.getByRole('button', { name: '状态栏验证', exact: true }).click(); await expect(bar).toContainText('62.0k tok')
  const metrics = await page.evaluate(id => window.desktop.sessionMetrics(id), ids.first); assert.equal(metrics.usage.tokens.total, 62000)
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('dark')
  await bar.getByRole('button', { name: '查看上下文与 token 用量', exact: true }).click(); await expect(usage).toBeVisible(); await shot('usage-details-dark'); await page.keyboard.press('Escape')
  await page.getByRole('textbox', { name: '消息', exact: true }).focus(); await page.setViewportSize({ width: 390, height: 844 }); await expect(bar).toBeVisible(); await shot('narrow')
  await bar.getByRole('button', { name: '查看上下文与 token 用量', exact: true }).click(); await expect(page.getByRole('dialog', { name: 'Claude Code · 会话用量', exact: true })).toBeVisible(); await shot('narrow-details'); await page.keyboard.press('Escape')
  await app.close(); app = undefined
  // Explicit service stop validates persistence, not just an in-memory renderer reconnect.
  process.kill(pid, 'SIGTERM'); for (let i = 0; i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 25)) }
  assert.equal(pid, undefined)
  await launch(); await page.getByRole('button', { name: '状态栏验证', exact: true }).click(); bar = page.getByRole('group', { name: '会话状态栏', exact: true }); await expect(bar).toContainText('62.0k tok')
  const restored = await page.evaluate(id => window.desktop.sessionMetrics(id), ids.first); assert.equal(restored.usage.tokens.total, 62000); assert.equal(restored.timing.executionMs, metrics.timing.executionMs)
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['HUD above composer', 'real Git counts with untouched index', 'context and tokens from protocol, unknown stays unknown', 'context occupancy ring', 'header refresh before close with restored focus', 'concise usage details', 'running and finished timing', 'metric detail popovers and Git navigation', 'session switch has no cross-session metrics', 'backend restart preserves native usage metadata and timing', 'light/dark/narrow']
} catch (cause) { report.error = String(cause); console.error(errors); if (page) await shot('failure').catch(() => {}); throw cause }
finally { if (app) await app.close(); if (vite) await vite.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: composer status bar, native usage presentation, Git, timing, scope and restart')
