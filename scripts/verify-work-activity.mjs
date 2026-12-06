// Real Electron/service/SQLite and concurrent CLI processes; explicit protocol fixtures, no model request.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-activity-ui-'))), data = join(home, 'data')
const claude = join(home, 'claude'), acp = join(home, 'agy')
const claudeFixture = readFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), 'utf8')
const requestLine = claudeFixture.split('\n').find(line => line.includes("send({ type: 'control_request', request_id: 'native-permission'"))
assert(requestLine)
const question = { type: 'control_request', request_id: 'overview-question', request: { subtype: 'can_use_tool', tool_name: 'AskUserQuestion', input: { questions: [{ question: '产物保存为哪种格式？', options: [{ label: 'Markdown' }, { label: '纯文本' }] }] } } }
writeFileSync(claude, claudeFixture.replace(requestLine, `${requestLine}\n    send(${JSON.stringify(question)})`)); chmodSync(claude, 0o755)
copyFileSync(join(root, 'tests/fixtures/acp-runtime-agent.mjs'), acp); chmodSync(acp, 0o755)
const projects = ['Website', 'Research', 'Failure'].map(name => join(home, name))
for (const path of projects) mkdirSync(path)
writeFileSync(join(projects[1], '.acp-runtime-fixture.json'), JSON.stringify({ scenario: 'activity' }))
writeFileSync(join(projects[2], '.acp-runtime-fixture.json'), JSON.stringify({ stopReason: 'max_tokens' }))
mkdirSync(join(root, '.verification'), { recursive: true })
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const report = { date: new Date().toISOString(), evidence: 'real Electron/service/SQLite/concurrent child processes; synthetic Agent protocols; not a model integration test', passed: false, checks: [] }
let app, page, pid
const errors = []
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  const ids = await page.evaluate(async ({ projects, claude, acp }) => {
    await window.desktop.configureAgent('claude', claude); await window.desktop.configureAgent('antigravity', acp)
    const ids = []
    for (const [i, path] of projects.entries()) {
      const project = await window.desktop.addProject(path)
      const session = await window.desktop.createSession({ projectId: project.id, agentId: i ? 'antigravity' : 'claude', historyMode: 'local' })
      await window.desktop.rename(session.id, ['等待写入确认', '检查导航文件', '处理模型失败'][i])
      await window.desktop.send(session.id, 'fixture task')
      ids.push(session.id)
    }
    return ids
  }, { projects, claude, acp })
  await expect.poll(() => page.evaluate(async () => (await window.desktop.snapshot()).workActivities.length)).toBe(3)
  const nav = page.locator('.navigation')
  await nav.getByRole('button', { name: '等待写入确认', exact: true }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('保留审批会话草稿')
  await nav.getByRole('button', { name: '总览', exact: true }).click()
  const overview = page.getByRole('region', { name: '工作总览', exact: true })
  const one = overview.locator(`[data-session-id="${ids[0]}"]`)
  const two = overview.locator(`[data-session-id="${ids[1]}"]`)
  const failure = overview.locator(`[data-session-id="${ids[2]}"]`)
  await expect(one.locator('.overview-activity')).toHaveText('Write · approved.txt')
  await expect(two.locator('.overview-activity')).toContainText('读取 src/navigation.ts')
  await expect(failure.locator('.overview-activity')).not.toHaveText('')
  await expect(two.getByRole('button', { name: '移交', exact: true })).toHaveCount(0)
  await expect(failure.getByRole('button', { name: '移交', exact: true })).toBeEnabled()
  assert(!(await overview.innerText()).includes('PRIVATE_TOOL_BODY'))
  for (const [name, size, scheme] of [
    ['desktop', { width: 1440, height: 900 }, 'light'],
    ['dark', { width: 1180, height: 800 }, 'dark'],
    ['narrow', { width: 390, height: 844 }, 'dark'],
  ]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme })
    await expect(one.getByRole('button', { name: '处理确认', exact: true })).toBeInViewport()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: join(root, `.verification/work-activity-${name}.png`), animations: 'disabled' })
  }
  await page.setViewportSize({ width: 1180, height: 800 })
  const search = overview.getByRole('searchbox', { name: '搜索工作', exact: true })
  await search.fill('navigation.ts'); await expect(two).toBeVisible(); await expect(one).toHaveCount(0)
  await search.fill('')
  await one.getByRole('button', { name: '其他待处理（1）', exact: true }).click()
  await one.getByRole('button', { name: '回答问题', exact: true }).press('Enter')
  await expect(page.locator('.pending-request').filter({ has: page.getByRole('heading', { name: '需要你补充', exact: true }) })).toBeFocused()
  await page.getByRole('combobox', { name: '产物保存为哪种格式？', exact: true }).click()
  await page.getByRole('option', { name: 'Markdown', exact: true }).click()
  await page.getByRole('button', { name: '提交回答', exact: true }).click()
  await page.getByRole('button', { name: '返回总览', exact: true }).click()
  await expect(one.locator('.overview-title')).toBeFocused()
  await expect(one.getByRole('button', { name: '其他待处理（1）', exact: true })).toHaveCount(0)
  await expect(two.locator('.overview-activity')).toContainText('读取 src/navigation.ts')
  await one.getByRole('button', { name: '处理确认', exact: true }).press('Enter')
  await expect(page.locator('.pending-request')).toBeFocused()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('保留审批会话草稿')
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, ids[0])).toBe('idle')
  await page.getByRole('button', { name: '返回总览', exact: true }).click()
  await expect(one.locator('.overview-title')).toBeFocused()
  await expect(one.locator('.overview-activity')).toHaveCount(0)
  await expect(two.locator('.overview-activity')).toContainText('读取 src/navigation.ts')
  // Add history rows to exercise scroll restoration on a dense overview.
  await page.evaluate(async id => {
    const source = (await window.desktop.session(id)).session
    for (let i = 0; i < 15; i++) {
      const item = await window.desktop.createSession({ projectId: source.projectId, agentId: 'claude', historyMode: 'local' })
      await window.desktop.rename(item.id, `历史工作 ${i}`)
    }
  }, ids[0])
  await overview.getByRole('combobox', { name: '总览项目' }).click()
  await page.getByRole('option', { name: 'Website', exact: true }).click()
  await one.locator('.overview-title').scrollIntoViewIfNeeded()
  const viewport = overview.locator('.overview-scroll .au-scroll-area-viewport')
  const previousTop = await viewport.evaluate(element => element.scrollTop)
  await one.locator('.overview-title').click()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue('保留审批会话草稿')
  await page.getByRole('button', { name: '返回总览', exact: true }).click()
  await expect(one.locator('.overview-title')).toBeFocused()
  assert(Math.abs(await viewport.evaluate(element => element.scrollTop) - previousTop) < 2)
  await expect(overview.getByRole('combobox', { name: '总览项目' })).toContainText('Website')
  await overview.getByRole('combobox', { name: '总览项目' }).click()
  await page.getByRole('option', { name: '所有项目', exact: true }).click()
  await failure.getByRole('button', { name: '移交', exact: true }).click()
  const handoff = page.getByRole('dialog', { name: '移交任务', exact: true })
  await expect(handoff).toBeVisible()
  await handoff.getByRole('combobox', { name: '接手 Agent', exact: true }).click()
  await page.getByRole('option', { name: 'Claude Code', exact: true }).click()
  await handoff.getByRole('textbox', { name: '补充要求', exact: true }).fill('检查已有结果后继续')
  await handoff.getByRole('button', { name: '移交并继续', exact: true }).click()
  await expect(handoff).toBeHidden()
  await expect(page.locator('.pending-request').first()).toBeVisible()
  const transferred = await page.evaluate(async id => (await window.desktop.snapshot()).sessions.find(session => session.handoffFrom === id), ids[2])
  assert(transferred); assert.equal(transferred.agentId, 'claude')
  assert.equal(await page.evaluate(async id => (await window.desktop.session(id)).session.state, ids[1]), 'running')
  await page.getByRole('button', { name: '返回总览', exact: true }).click()
  await expect(two.locator('.overview-activity')).toContainText('读取 src/navigation.ts')
  await two.getByRole('button', { name: '停止', exact: true }).click()
  await expect(two).toContainText('已停止')
  await expect(two.locator('.overview-activity')).toHaveCount(0)
  assert.equal(await page.evaluate(async id => (await window.desktop.session(id)).session.state, transferred.id), 'awaiting')
  await page.evaluate(async id => window.desktop.stop(id), transferred.id)
  assert.deepEqual(errors, [])
  report.checks = ['current tool and exact approval target visible', 'failure summary and contextual handoff', 'activity searchable without tool body', 'multiple requests expand and focus the selected question', 'answering one request leaves the other actionable', 'approval navigation and focused return', 'filters/scroll/draft retained', 'handoff starts selected Agent in source workspace', 'other Agent keeps working during approval and handoff', 'scoped stop removes current activity', 'desktop/dark/390px layouts']; report.passed = true
  console.log('PASS: overview activities, approval, handoff, concurrent isolation and navigation; protocol fixtures.')
} catch (error) {
  report.error = String(error)
  if (page) await page.screenshot({ path: join(root, '.verification/work-activity-failure.png') }).catch(() => {})
  throw error
} finally {
  if (app) await app.close()
  if (pid) {
    try { process.kill(pid, 'SIGTERM') } catch {}
    await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 20000 }).toBe(false)
  }
  writeFileSync(join(root, '.verification/work-activity.json'), JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
