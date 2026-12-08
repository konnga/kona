import { openWorkspace } from './workspace-ui.mjs'
// Electron/service/SQLite and actual local commands; synthetic Agent protocol, simulated save-dialog selection.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-run-results-ui-'))), project = join(home, 'Project'), data = join(home, 'data'), history = join(home, 'history'), command = join(home, 'codex')
mkdirSync(project); mkdirSync(join(home, 'export'))
writeFileSync(join(project, 'existing.md'), '# Existing\n')
copyFileSync(join(root, 'tests/fixtures/run-result-agent.mjs'), command); chmodSync(command, 0o755)
const env = { ...process.env, KONA_HOME: data, KONA_RUN_FIXTURE_HOME: history, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const report = { date: new Date().toISOString(), evidence: 'real Electron/service/SQLite/files/local commands; synthetic Codex protocol; native save dialog choice simulated', passed: false, checks: [] }
const errors = []
let app, page, pid, sessionId, taskId, firstRun, secondRun
async function launch() {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  await app.evaluate(({ dialog }, destinations) => { dialog.showSaveDialog = async (_window, options) => ({ canceled: false, filePath: destinations[options.defaultPath] }) }, { 'report.md': join(home, 'export/report.md'), 'bundle.bin': join(home, 'export/bundle.bin') })
}
async function stopService() {
  if (!pid) return
  try { process.kill(pid, 'SIGTERM') } catch {}
  await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 20000 }).toBe(false)
  pid = undefined
}
async function complete(text) {
  await page.evaluate(async ({ id, text }) => window.desktop.send(id, text), { id: sessionId, text })
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, sessionId)).toBe('idle')
  return await page.evaluate(async id => (await window.desktop.sessionRuns(id))[0].id, sessionId)
}
async function chooseRun(index) {
  await page.getByRole('combobox', { name: '执行记录', exact: true }).click()
  await page.getByRole('option').nth(index).click()
}
try {
  await launch()
  const task = await page.evaluate(async ({ project, command }) => {
    await window.desktop.configureAgent('codex', command)
    const p = await window.desktop.addProject(project)
    return window.desktop.createTask({ projectId: p.id, agentId: 'codex', title: '核对报告', goal: '确认报告内容和执行依据', plan: '写入报告并核对文件', historyMode: 'native' })
  }, { project, command })
  sessionId = task.currentSessionId; taskId = task.id
  firstRun = await complete('first')
  await page.locator('.navigation').getByRole('button', { name: '核对报告', exact: true }).click()
  await page.locator('.task-session-bar').getByRole('button', { name: '检查结果', exact: true }).click()
  let result = page.getByRole('region', { name: '执行结果', exact: true })
  await expect(result.getByRole('region', { name: '本轮文件', exact: true })).toContainText('report.md')
  await expect(result).not.toContainText('existing.md')
  await result.getByRole('button', { name: '执行依据', exact: true }).click()
  await expect(result).toContainText('退出 0')
  await result.getByRole('button', { name: '本轮回复', exact: true }).click()
  await expect(result.locator('.result-answer')).toContainText('PRIVATE_REPLY_first')
  await result.locator('.run-evidence').last().getByRole('button').first().click()
  await expect(result.locator('.run-evidence').last()).toContainText('VERIFIED')
  await page.setViewportSize({ width: 390, height: 844 })
  await result.focus()
  await page.keyboard.press('PageDown')
  await expect.poll(() => result.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  await expect(result.getByRole('button', { name: '提交验收', exact: true })).toBeInViewport()
  await result.getByRole('button', { name: '执行依据', exact: true }).click()
  await result.getByRole('button', { name: '本轮回复', exact: true }).click()
  for (const [name, size, scheme] of [['desktop', { width: 1440, height: 900 }, 'light'], ['dark', { width: 1180, height: 800 }, 'dark'], ['narrow', { width: 390, height: 844 }, 'dark']]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme })
    await expect(result.getByRole('button', { name: '提交验收', exact: true })).toBeInViewport()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await result.evaluate(element => { element.scrollTop = 0 })
    await page.screenshot({ path: join(root, `.verification/run-results-${name}.png`), animations: 'disabled' })
  }
  await result.getByRole('button', { name: '提交验收', exact: true }).click()
  await expect(result.getByRole('button', { name: '接受结果', exact: true })).toBeEnabled()
  writeFileSync(join(project, 'report.md'), 'external change\n')
  await result.getByRole('button', { name: '接受结果', exact: true }).click()
  await expect(result).toContainText('验收期间结果文件已变化')
  await result.getByRole('button', { name: '刷新结果', exact: true }).click()
  await expect(result.getByRole('region', { name: '本轮文件', exact: true })).toContainText('当前版本已变化')
  await result.locator('.result-artifacts').getByRole('button', { name: 'report.md', exact: true }).click()
  let preview = page.getByRole('dialog', { name: '文件快照：report.md', exact: true })
  await expect(preview).toContainText('version-one')
  await page.screenshot({ path: join(root, '.verification/run-artifact-narrow.png'), animations: 'disabled' })
  await preview.getByRole('button', { name: '保存副本', exact: true }).click()
  await expect(preview).toContainText('副本已保存')
  assert(readFileSync(join(home, 'export/report.md'), 'utf8').includes('version-one'))
  await preview.getByRole('button', { name: '关闭', exact: true }).click()
  secondRun = await complete('second')
  await page.setViewportSize({ width: 1180, height: 800 })
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.locator('.task-session-bar').getByRole('button', { name: '检查结果', exact: true }).click()
  await expect(result.locator('.result-artifacts')).toContainText('bundle.bin')
  await result.locator('.result-artifacts').getByRole('button', { name: 'bundle.bin', exact: true }).click()
  preview = page.getByRole('dialog', { name: '文件快照：bundle.bin', exact: true })
  await expect(preview).toContainText('超过文本预览上限')
  await preview.getByRole('button', { name: '保存副本', exact: true }).click()
  await expect(preview).toContainText('副本已保存')
  assert.deepEqual(readFileSync(join(home, 'export/bundle.bin')), Buffer.alloc(6 * 1024 * 1024, 42))
  await preview.getByRole('button', { name: '关闭', exact: true }).click()
  await chooseRun(1)
  await expect(result.getByRole('button', { name: '提交验收', exact: true })).toHaveCount(0)
  await result.locator('.result-artifacts').getByRole('button', { name: 'report.md', exact: true }).click()
  await expect(page.getByRole('dialog', { name: '文件快照：report.md' })).toContainText('version-one')
  await page.getByRole('dialog', { name: '文件快照：report.md' }).getByRole('button', { name: '关闭', exact: true }).click()
  await app.close(); app = undefined; await stopService(); await launch()
  result = page.getByRole('region', { name: '执行结果', exact: true })
  if (!await page.locator('.session-workspace').isVisible()) await page.getByRole('button', { name: '工作区', exact: true }).click()
  await openWorkspace(page, '结果')
  await expect(result.getByRole('button', { name: '提交验收', exact: true })).toHaveCount(0)
  await result.getByRole('button', { name: '本轮回复', exact: true }).click()
  await expect(result.locator('.result-answer')).toContainText('PRIVATE_REPLY_first')
  await result.getByRole('button', { name: '执行依据', exact: true }).click()
  await expect(result).toContainText('退出 0')
  await chooseRun(0)
  await expect(result.getByRole('button', { name: '提交验收', exact: true })).toBeEnabled()
  await result.getByRole('button', { name: '提交验收', exact: true }).click()
  await result.getByRole('button', { name: '接受结果', exact: true }).click()
  await expect(result).toContainText('已接受')
  const accepted = await page.evaluate(async ({ taskId, secondRun }) => window.desktop.taskResultReceipt(taskId, secondRun), { taskId, secondRun })
  assert.equal(accepted.state, 'accepted')
  await page.evaluate(async taskId => { const task = (await window.desktop.snapshot()).tasks.find(task => task.id === taskId); await window.desktop.transitionTask(task.id, task.revision, 'reopen') }, taskId)
  await complete('fail')
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.locator('.task-session-bar').getByRole('button', { name: '检查结果', exact: true }).click()
  const failedEvidence = result.getByRole('button', { name: '执行依据 · 1 项失败', exact: true })
  await expect(failedEvidence).toBeVisible()
  await expect(failedEvidence).toHaveAttribute('aria-expanded', 'false')
  await failedEvidence.click()
  await expect(result).toContainText('退出 7')
  await page.evaluate(async id => window.desktop.send(id, 'hold'), sessionId)
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, sessionId)).toBe('awaiting')
  const interrupted = await page.evaluate(async id => { const detail = await window.desktop.session(id); return { runId: (await window.desktop.sessionRuns(id))[0].id, requestId: detail.items.find(item => item.state === 'pending').requestId } }, sessionId)
  await app.close(); app = undefined
  process.kill(pid, 'SIGKILL')
  await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 20000 }).toBe(false)
  pid = undefined; await launch()
  const recovered = await page.evaluate(async ({ sessionId, runId }) => window.desktop.runResults(sessionId, runId), { sessionId, runId: interrupted.runId })
  assert.equal(recovered.run.status, 'failed'); assert.equal(recovered.report.state, 'interrupted')
  assert.equal(recovered.report.after, null); assert.equal(recovered.evidence[0].state, 'unknown')
  const expired = await page.evaluate(async ({ sessionId, requestId }) => { try { await window.desktop.answer({ sessionId, requestId, allowed: true }); return false } catch { return true } }, { sessionId, requestId: interrupted.requestId })
  assert.equal(expired, true)
  const preserved = await page.evaluate(async ({ taskId, receiptId }) => window.desktop.taskArtifact(taskId, receiptId, 'report.md'), { taskId, receiptId: accepted.id })
  assert.equal(preserved.kind, 'text'); assert(preserved.text.includes('version-two'))
  assert.deepEqual(errors, [])
  report.passed = true; report.checks = ['per-run files exclude unrelated pre-existing files', 'captured command exit and raw source', 'snapshot remains readable after external modification', 'non-Git acceptance rejects changed files', 'native save-dialog copy preserves exact old bytes', '6 MB binary snapshot export', 'historical run cannot accept current task', 'historical selection, snapshots, numeric evidence and native reply survive backend restart', 'latest result target and explicit acceptance', 'SIGKILL during approval preserves interrupted evidence without fabricating end files, expires approval and retains accepted snapshots', 'desktop/dark/narrow']
} catch (cause) { report.error = String(cause); if (page) await page.screenshot({ path: join(root, '.verification/run-results-failure.png') }).catch(() => {}); throw cause }
finally { if (app) await app.close(); await stopService(); mkdirSync(join(root, '.verification'), { recursive: true }); writeFileSync(join(root, '.verification/run-results.json'), JSON.stringify(report, null, 2)); if (!pid) rmSync(home, { recursive: true, force: true }) }
console.log('PASS: per-run artifacts, command evidence, frozen snapshots/export, stale acceptance, native restart and three layouts; synthetic Agent protocol.')
