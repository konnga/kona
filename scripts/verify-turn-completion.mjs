// Inspect current Vue source with seeded turn metadata; no build, cloud model or new native capability claimed.
import { _electron, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
const root = process.cwd(), require = createRequire(import.meta.url), home = mkdtempSync(join(tmpdir(), 'kona-turn-footer-')), data = join(home, 'data'), project = join(home, 'project')
mkdirSync(project); mkdirSync('.verification', { recursive: true })
const store = new Store(data), p = store.addProject(project), session = store.createSession(p.id, 'dsh', '', { cwd: project, baseCommit: null, worktree: false }, 'local')
store.rename(session.id, '轮次统计验证')
const endedAt = Date.now() - 5000
const usage = { input: 3800000, output: 100000, total: 3900000, cacheRead: 200000, cacheWrite: 0 }
const run = store.startRun(session.id, '整理状态栏信息')
store.put({ id: 'first-answer', sessionId: session.id, runId: run, kind: 'assistant', state: 'done', title: '', text: '已完成调整，每轮结束后显示用量、结束时间和耗时。', createdAt: Date.now() + 1 })
store.put({ id: 'first-end', sessionId: session.id, runId: run, kind: 'notice', presentation: 'turn-end', state: 'done', title: '本轮完成', text: '', createdAt: Date.now() + 2, turn: { status: 'completed', endedAt, durationMs: 90000, tokens: usage, tokenScope: 'main' } })
store.endRun(run, 'completed'); store.state(session.id, 'idle')
const other = store.createSession(p.id, 'dsh', '', undefined, 'local'); store.rename(other.id, '缺失统计与失败')
for (const [index, status] of ['completed', 'failed', 'cancelled'].entries()) {
  const id = store.startRun(other.id, '查看状态 ' + index)
  store.put({ id: `${id}:end`, sessionId: other.id, runId: id, kind: 'notice', presentation: 'turn-end', title: status === 'completed' ? '本轮完成' : status === 'failed' ? '运行失败' : '已停止', text: status === 'failed' ? '测试错误详情仍可展开。' : '', state: status === 'failed' ? 'error' : 'done', createdAt: Date.now() + index + 2, turn: { status, endedAt, durationMs: index ? 3700000 : 0 } })
  store.endRun(id, status); store.state(other.id, 'idle')
}
store.close()
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid, vite
const errors = [], report = { passed: false, evidence: 'current Vue source and real Electron with explicitly seeded per-turn metadata; no model requests', checks: [] }
const shot = async name => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: `.verification/turn-completion-${name}.png`, animations: 'disabled' }) }
try {
  vite = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen(); env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${vite.httpServer.address().port}/`
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).sessions.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.getByRole('button', { name: '轮次统计验证', exact: true }).click()
  const footer = page.getByRole('group', { name: '本轮完成统计', exact: true })
  await expect(footer).toContainText('用量 3.9M tok'); await expect(footer).toContainText('1 分 30 秒')
  await expect(footer.locator('time')).toHaveAttribute('datetime', new Date(endedAt).toISOString())
  await shot('light')
  await footer.getByRole('button', { name: '本轮用量 3,900,000 token', exact: true }).click(); await expect(page.getByRole('dialog', { name: '本轮用量', exact: true })).toContainText('3,800,000'); await shot('details'); await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('dark')
  await page.getByRole('textbox', { name: '消息', exact: true }).focus(); await page.setViewportSize({ width: 390, height: 844 }); await expect(footer).toBeVisible(); await shot('narrow')
  await page.setViewportSize({ width: 1440, height: 960 }); await page.getByRole('button', { name: '缺失统计与失败', exact: true }).click()
  await expect(page.getByRole('button', { name: '本轮用量 未提供', exact: true })).toHaveCount(3)
  const failed = page.getByRole('group', { name: '运行失败统计', exact: true }); await failed.getByRole('button', { name: '运行失败', exact: true }).click(); await expect(failed).toContainText('测试错误详情仍可展开。'); await expect(failed).toContainText('1 小时 1 分 40 秒')
  await shot('unavailable-failed')
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['per-turn token badge', 'fixed exact ending timestamp', 'minutes and hours duration', 'usage details and missing values', 'failure text retained', 'desktop dark and narrow']
} catch (error) { report.error = String(error); if (page) await shot('failure').catch(() => {}); throw error }
finally { if (app) await app.close(); if (vite) await vite.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; writeFileSync('.verification/turn-completion.json', JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: turn usage badge, ending time, elapsed time, unknown and failed states, three layouts')
