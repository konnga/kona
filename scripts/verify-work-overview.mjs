// Real Electron, service, SQLite and concurrent child processes; Agent messages are protocol fixtures.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-overview-ui-')))
const projects = [join(home, 'Website'), join(home, 'Research')]
for (const path of projects) mkdirSync(path)
const claude = join(home, 'claude'), acp = join(home, 'agy')
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), claude); chmodSync(claude, 0o755)
copyFileSync(join(root, 'tests/fixtures/acp-runtime-agent.mjs'), acp); chmodSync(acp, 0o755)
writeFileSync(join(projects[1], '.acp-runtime-fixture.json'), JSON.stringify({ scenario: 'hold' }))
// Existing research document, not attributed to a fixture Agent.
writeFileSync(join(projects[1], 'Findings.md'), '# Research\n\nA document for result preview verification.\n')
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-work-overview' : 'work-overview'
const report = { date: new Date().toISOString(), evidence: 'real Electron/service/SQLite/concurrent CLI processes; synthetic Agent protocols, no model request', passed: false, checks: [] }
const errors = []
let app, page, pid
async function launch() {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
}
async function stopService() {
  if (!pid) return
  try { process.kill(pid, 'SIGTERM') } catch {}
  await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 15000 }).toBe(false)
  pid = undefined
}
try {
  await launch()
  const sessions = await page.evaluate(async ({ projects, claude, acp }) => {
    await window.desktop.configureAgent('claude', claude)
    await window.desktop.configureAgent('antigravity', acp)
    const first = await window.desktop.addProject(projects[0]), second = await window.desktop.addProject(projects[1])
    const one = await window.desktop.createSession({ projectId: first.id, agentId: 'claude', historyMode: 'local' })
    const two = await window.desktop.createSession({ projectId: second.id, agentId: 'antigravity', historyMode: 'local' })
    await window.desktop.rename(one.id, '准备交付')
    await window.desktop.rename(two.id, '收集资料')
    await window.desktop.send(one.id, '检查输出')
    await window.desktop.send(two.id, 'hold')
    return [one, two]
  }, { projects, claude, acp })
  await expect.poll(() => page.evaluate(async () => (await window.desktop.snapshot()).sessions.map(session => session.state).sort())).toEqual(['awaiting', 'running'])
  let nav = page.locator('.navigation')
  await expect(nav.getByRole('region', { name: '项目 Website', exact: true })).toContainText('Claude Code')
  await expect(nav.getByRole('region', { name: '项目 Research', exact: true })).toContainText('Antigravity')
  await nav.getByRole('button', { name: '准备交付', exact: true }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('保留给第一个 Agent 的草稿')
  await page.getByRole('textbox', { name: '消息', exact: true }).press('Enter')
  assert.equal(await page.evaluate(async () => (await window.desktop.snapshot()).latestRuns.length), 2)
  await nav.getByRole('button', { name: '收集资料', exact: true }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('另一个项目的草稿')
  await nav.getByRole('button', { name: '总览', exact: true }).click()
  const overview = page.getByRole('region', { name: '工作总览', exact: true })
  const one = overview.getByRole('article', { name: 'Website · 准备交付 · Claude Code', exact: true })
  const two = overview.getByRole('article', { name: 'Research · 收集资料 · Antigravity', exact: true })
  await expect(one).toContainText('等待确认')
  await expect(two).toContainText('正在执行')
  for (const [name, size, scheme] of [
    ['desktop', { width: 1440, height: 900 }, 'light'],
    ['dark', { width: 1180, height: 800 }, 'dark'],
    ['narrow', { width: 390, height: 844 }, 'dark'],
  ]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme })
    await expect(one.getByRole('button', { name: '处理确认', exact: true })).toBeInViewport()
    await expect(two.getByRole('button', { name: '停止', exact: true })).toBeInViewport()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), animations: 'disabled' })
  }
  await overview.getByRole('combobox', { name: '总览 Agent' }).click()
  await page.getByRole('option', { name: 'Antigravity', exact: true }).click()
  await expect(one).toHaveCount(0)
  await two.getByRole('button', { name: '停止', exact: true }).click()
  await expect(two).toContainText('已停止')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, sessions[0].id)).toBe('awaiting')
  await overview.getByRole('combobox', { name: '总览 Agent' }).click()
  await page.getByRole('option', { name: '所有 Agent', exact: true }).click()
  await overview.getByRole('combobox', { name: '总览项目' }).click()
  await page.getByRole('option', { name: 'Website', exact: true }).click()
  await one.getByRole('button', { name: '处理确认', exact: true }).press('Enter')
  await expect(page.locator('.pending-request')).toBeFocused()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('保留给第一个 Agent 的草稿')
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, sessions[0].id)).toBe('idle')
  await page.getByRole('button', { name: '返回总览', exact: true }).click()
  await expect(overview.getByRole('combobox', { name: '总览项目' })).toContainText('Website')
  await expect(one).toContainText('本轮已结束')
  await one.getByRole('button', { name: '检查结果', exact: true }).click()
  const result = page.getByRole('region', { name: '执行结果', exact: true })
  await expect(result).toBeFocused()
  await expect(result).toContainText('本轮执行已结束')
  await result.getByRole('button', { name: '工作目录文件', exact: true }).click()
  await expect(result.getByRole('button', { name: '工作目录文件', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await result.getByRole('region', { name: '工作目录文件', exact: true }).getByRole('button', { name: 'approved.txt', exact: true }).click()
  await expect(page.locator('.file-panel-embedded')).toContainText('approved')
  await page.getByRole('button', { name: '返回结果', exact: true }).click()
  await expect(result).toBeVisible()
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await expect(page.getByRole('article', { name: '助手消息' })).toContainText('你好，Kona')
  await app.close(); app = undefined
  await launch()
  nav = page.locator('.navigation')
  await expect(page.locator('.conversation-heading h1')).toHaveText('准备交付')
  await expect(page.getByRole('article', { name: '助手消息' })).toContainText('你好，Kona')
  await page.setViewportSize({ width: 1180, height: 800 })
  await nav.getByRole('button', { name: '在 Research 新建会话', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '项目', exact: true })).toContainText('Research')
  await nav.getByRole('button', { name: '总览', exact: true }).click()
  await app.close(); app = undefined
  await stopService()
  await launch()
  await expect(page.getByRole('region', { name: '工作总览', exact: true })).toBeVisible()
  await expect(page.getByRole('article', { name: 'Research · 收集资料 · Antigravity', exact: true })).toContainText('已停止')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  const mobile = page.getByRole('dialog', { name: '会话', exact: true })
  await expect(mobile.getByRole('region', { name: '项目 Website', exact: true })).toContainText('Claude Code')
  await expect(mobile.getByRole('region', { name: '项目 Research', exact: true })).toContainText('Antigravity')
  await mobile.getByRole('button', { name: '任务', exact: true }).click()
  await page.setViewportSize({ width: 1180, height: 800 })
  await page.getByRole('button', { name: '新建任务', exact: true }).click()
  const form = page.getByRole('dialog', { name: '新建任务', exact: true })
  await form.getByRole('textbox', { name: '目标与验收要求', exact: true }).fill('核对文档产物')
  await form.getByRole('combobox', { name: '执行 Agent', exact: true }).click()
  await page.getByRole('option', { name: 'Claude Code', exact: true }).click()
  await form.getByRole('button', { name: '执行设置', exact: true }).click()
  await form.getByRole('combobox', { name: '历史保存', exact: true }).click()
  await page.getByRole('option', { name: '同时保留 Kona 运行记录', exact: true }).click()
  await form.getByRole('button', { name: '开始执行', exact: true }).click()
  await expect(page.locator('.pending-request')).toBeVisible()
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(() => page.evaluate(async () => (await window.desktop.snapshot()).tasks.find(task => task.title === '核对文档产物')?.latestRun?.status)).toBe('completed')
  await page.locator('.navigation').getByRole('button', { name: '总览', exact: true }).click()
  const taskCard = page.getByRole('region', { name: '工作总览', exact: true }).getByRole('article', { name: /核对文档产物 · Claude Code$/ })
  const taskResult = page.getByRole('region', { name: '执行结果', exact: true })
  await taskCard.getByRole('button', { name: '检查结果', exact: true }).click()
  await expect(taskResult).toContainText('核对文档产物')
  await expect(taskResult.getByRole('button', { name: '提交验收', exact: true })).toBeEnabled()
  await taskResult.getByRole('button', { name: '本轮回复', exact: true }).click()
  await expect(taskResult.locator('.result-answer')).toContainText('你好，Kona')
  await taskResult.getByRole('button', { name: '工作目录文件', exact: true }).click()
  await taskResult.getByRole('region', { name: '工作目录文件', exact: true }).getByRole('button', { name: 'Findings.md', exact: true }).click()
  await page.getByRole('button', { name: '预览 Markdown', exact: true }).click()
  await expect(page.locator('.file-panel-embedded').getByRole('heading', { name: 'Research', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '返回结果', exact: true }).click()
  for (const [name, size, scheme] of [
    ['desktop', { width: 1440, height: 900 }, 'light'],
    ['dark', { width: 1180, height: 800 }, 'dark'],
    ['narrow', { width: 390, height: 844 }, 'dark'],
  ]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme })
    await expect(taskResult.getByRole('button', { name: '提交验收', exact: true })).toBeInViewport()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: join(root, `.verification/${prefix}-results-${name}.png`), animations: 'disabled' })
  }
  await page.setViewportSize({ width: 1180, height: 800 })
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('准备继续核对文档')
  await page.getByRole('button', { name: '工作区', exact: true }).click()
  await taskResult.getByRole('button', { name: '提交验收', exact: true }).click()
  await taskResult.getByRole('button', { name: '接受结果', exact: true }).click()
  await expect(taskResult).toContainText('已接受')
  await taskResult.getByRole('button', { name: '继续修改', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeFocused()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeEnabled()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('准备继续核对文档')
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('继续核对文档')
  await page.getByRole('button', { name: '工作区', exact: true }).click()
  await expect(taskResult).toBeVisible()
  assert.equal(await page.evaluate(async () => (await window.desktop.snapshot()).tasks.find(task => task.title === '核对文档产物')?.status), 'in_progress')
  assert.deepEqual(errors, [])
  report.passed = true
  report.checks = ['two Agent processes in independent projects', 'project navigation identifies the execution agent', 'overview separates live requests and execution', 'stop affects only the selected session', 'filters select the agent and project and survive returning', 'exact approval and result navigation', 'busy drafts cannot send with Enter', 'per-session drafts survive switches', 'last session/project and overview restore', 'service restart retains cancelled/completed run metadata', 'goal-only task creation starts execution', 'actual file preview returns to results', 'existing Markdown document and loaded reply can be inspected', 'explicit review and acceptance from results', 'reopen returns to the unchanged focused draft', 'desktop/dark/narrow overview and results, mobile project navigation']
} catch (cause) {
  report.error = String(cause)
  if (page) await page.screenshot({ path: join(root, `.verification/${prefix}-failure.png`) }).catch(() => {})
  throw cause
} finally {
  if (app) await app.close()
  await stopService()
  mkdirSync(join(root, '.verification'), { recursive: true })
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2))
  if (!pid) rmSync(home, { recursive: true, force: true })
}
console.log('PASS: multiple Agent projects, overview, scoped stop, approvals, goal-only start, file/reply results, explicit acceptance, drafts and restart; synthetic Agent protocols.')
