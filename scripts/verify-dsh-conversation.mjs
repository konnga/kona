// Real Electron and current renderer with seeded display records. No model call.
import { _electron, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { sampleWorkspace } from '../src/service/run-results.ts'
import { runFileChangeSummary } from '../src/shared/run-results.ts'

const root = process.cwd(), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-dsh-display-')), project = join(home, 'project'), data = join(home, 'data')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
const store = new Store(data), p = store.addProject(project)
const session = store.createSession(p.id, 'dsh', '', undefined, 'local')
store.rename(session.id, 'DSH 展示验证')
const runId = store.startRun(session.id, '验证工具重试与文件概要'), start = Date.now()
const item = (id, kind, title, text, state = 'done', extra = {}) => store.put({ id, sessionId: session.id, runId, kind, title, text, state, createdAt: start + 1, ...extra })
const before = await sampleWorkspace(project)
store.runResults.baseline(runId, before.sample)
writeFileSync(join(project, 'report.md'), '# Report\nActual file content\n')
const after = await sampleWorkspace(project)
store.runResults.finish(runId, after.sample, after.bytes)
const error = "SyntaxError: Identifier 'jid' has already been declared"
item('failed', 'tool', 'run_code', error, 'error', { tool: { phase: 'complete', status: 'error', output: error } })
item('retry', 'tool', 'run_code', 'Retry succeeded', 'done', { tool: { phase: 'complete', status: 'done', output: 'Retry succeeded' } })
item('reply', 'assistant', '', '已完成，文件已写入。')
const summary = { status: 'completed', endedAt: Date.now(), durationMs: 1000, fileChanges: runFileChangeSummary(store.runResults.report(runId).artifacts) }
item('end', 'notice', '本轮完成', '', 'done', { presentation: 'turn-end', turn: summary })
store.runResults.turnSummary(runId, summary)
store.endRun(runId, 'completed'); store.state(session.id, 'idle')
const native = store.createSession(p.id, 'dsh', '', undefined, 'local')
store.rename(native.id, 'DSH 缺失概要')
const nativeRun = store.startRun(native.id, '导入记录的边界')
store.put({ id: 'native:missing-end', sessionId: native.id, runId: nativeRun, kind: 'notice', title: '原生历史尚未记录轮次结束', text: 'interrupted', state: 'done', createdAt: Date.now(), presentation: 'turn-end', turn: { status: 'unknown', fileChangesUnavailable: true } })
store.endRun(nativeRun, 'completed'); store.state(native.id, 'idle'); store.close()

let app, page, vite, pid
const errors = [], report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron, renderer and sampled files; seeded conversation records; no model call' }
const shot = async name => { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: join(root, '.verification/dsh-conversation-' + name + '.png'), animations: 'disabled', scale: 'css' }) }
async function hoverFitsFooter(button) {
  await button.hover()
  const spacing = await button.evaluate(element => {
    const item = element.getBoundingClientRect(), footer = element.closest('.agent-status-bar').getBoundingClientRect()
    return { top: item.top - footer.top, bottom: footer.bottom - item.bottom }
  })
  assert(spacing.top <= 1 && spacing.bottom <= 1, `hover background leaves footer gaps: ${JSON.stringify(spacing)}`)
}
try {
  vite = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen()
  const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1', ELECTRON_RENDERER_URL: 'http://127.0.0.1:' + vite.httpServer.address().port + '/' }; delete env.ELECTRON_RUN_AS_NODE
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).sessions.length } catch { return 0 } }), { timeout: 30000 }).toBe(2)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.getByRole('button', { name: 'DSH 展示验证', exact: true }).click()
  if (await page.getByRole('button', { name: '关闭工作区', exact: true }).count()) await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  const transcript = page.locator('.transcript')
  const fold = transcript.getByRole('button', { name: '本轮过程 · 2 次工具调用 · 1 次工具失败', exact: true })
  const footerButton = page.locator('.agent-status-item').first()
  await hoverFitsFooter(footerButton)
  await expect(fold).toBeVisible(); await expect(transcript.getByRole('alert')).not.toBeVisible(); await expect(transcript).toContainText('已完成，文件已写入。')
  const files = transcript.getByRole('region', { name: '本轮文件修改概要', exact: true })
  await expect(files).toContainText('改动 1 个文件')
  await expect(files).toContainText('report.md'); await expect(files).toContainText('新增')
  await expect(files.locator('.turn-change-counts')).toHaveCount(0)
  await shot('light'); await fold.click(); await expect(transcript.getByRole('alert')).toContainText("Identifier 'jid'"); await fold.click()
  await transcript.getByRole('button', { name: '打开文件 report.md', exact: true }).click()
  await expect(page.locator('.file-panel:visible .cm-content')).toContainText('Actual file content')
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.emulateMedia({ colorScheme: 'dark' }); await hoverFitsFooter(footerButton); await shot('dark')
  await page.setViewportSize({ width: 390, height: 844 }); await hoverFitsFooter(footerButton); await shot('narrow')
  await page.setViewportSize({ width: 1440, height: 960 }); await page.getByRole('button', { name: 'DSH 缺失概要', exact: true }).click()
  await expect(transcript).toContainText('原生历史未保存文件列表与增删行数'); await expect(transcript).toContainText('原生历史尚未记录轮次结束')
  await expect(transcript.locator('.turn-completion-metrics')).toHaveCount(0); await expect(transcript.getByRole('alert')).toHaveCount(0)
  await shot('unavailable'); assert.deepEqual(errors, []); report.passed = true
} finally {
  if (app) await app.close(); if (vite) await vite.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  writeFileSync(join(root, '.verification/dsh-conversation.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: completed-turn tool failures, file summary, file navigation, missing native summary and light/dark/narrow layouts')
