// Real Electron/service/database/Git. Agent execution is an explicit CLI protocol fixture.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-tasks-ui-'))), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(project)
const fixture = readFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), 'utf8')
const requestStart = '    waiting = true\n'
assert(fixture.includes(requestStart))
const extraRequests = [
  { request_id: 'native-question', tool_name: 'AskUserQuestion', input: { questions: [{ question: '需要检查哪个目录？' }] } },
  { request_id: 'preview-notes', tool_name: 'Write', input: { file_path: join(project, 'design', 'notes.md'), content: 'REQUEST_BODY_MARKER' } },
  { request_id: 'preview-duplicate', tool_name: 'Write', input: { path: 'approved.txt', content: 'DUPLICATE_BODY_MARKER' } },
].map(({ request_id, ...request }) => JSON.stringify({ type: 'control_request', request_id, request: { subtype: 'can_use_tool', ...request } }))
writeFileSync(command, fixture.replace(requestStart, requestStart + extraRequests.map(frame => `    send(${frame})\n`).join('')))
chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
git(['init', '-q']); writeFileSync(join(project, 'baseline.txt'), 'baseline'); git(['add', '.']); git(['commit', '-qm', 'baseline'])
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-tasks' : 'tasks'
const report = { date: new Date().toISOString(), evidence: 'real Electron/service/database/Git; Agent protocol fixture, not a cloud model', packaged: !!process.env.KONA_EXECUTABLE, passed: false, checks: [] }
const errors = []; let app, page, pid
async function launch() {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
}
async function snapshot() { return page.evaluate(() => window.desktop.snapshot()) }
async function stopService() {
  if (!pid) return
  try { process.kill(pid, 'SIGTERM') } catch {}
  for (let i = 0; i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; return }; await new Promise(resolve => setTimeout(resolve, 50)) }
  throw new Error('Backend did not stop; test files retained')
}
try {
  await launch()
  await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); await window.desktop.addProject(project) }, { command, project })
  await page.locator('.navigation .task-nav').click()
  await expect(page.locator('.task-board')).toBeVisible()
  await expect(page.locator('.task-column')).toHaveCount(4)
  await page.getByRole('button', { name: '新建任务', exact: true }).click()
  const create = page.getByRole('dialog', { name: '新建任务', exact: true })
  await create.getByRole('textbox', { name: '任务名称', exact: true }).fill('完善任务验收流程')
  await create.getByRole('textbox', { name: '目标与验收要求', exact: true }).fill('创建 approved.txt，保留其他文件；完成后由用户验收。')
  await create.getByRole('button', { name: '更多选项', exact: true }).click()
  await page.getByRole('dialog', { name: '任务选项', exact: true }).getByRole('button', { name: '计划', exact: true }).click()
  await create.getByRole('textbox', { name: '计划', exact: true }).fill('1. 检查工作目录\n2. 修改文件\n3. 核对结果')
  await create.getByRole('button', { name: '更多选项', exact: true }).click()
  await page.getByRole('dialog', { name: '任务选项', exact: true }).getByRole('button', { name: '执行设置', exact: true }).click()
  await create.getByRole('combobox', { name: '历史保存', exact: true }).click()
  await page.getByRole('option', { name: '同时保留 Kona 运行记录', exact: true }).click()
  await create.getByRole('button', { name: '创建任务', exact: true }).click()
  const detail = page.getByRole('dialog', { name: '任务详情', exact: true }).or(page.getByRole('tabpanel', { name: '任务', exact: true }))
  await expect(detail.getByRole('button', { name: '执行任务', exact: true })).toBeEnabled()
  let task = (await snapshot()).tasks[0]
  assert.equal(task.latestRun, null); assert.equal(task.status, 'todo')
  await detail.getByRole('button', { name: '编辑任务', exact: true }).click()
  await detail.getByRole('textbox', { name: '计划', exact: true }).fill('先审批，再写入；最后人工验收。')
  await detail.getByRole('button', { name: '保存任务', exact: true }).click()
  await expect(detail).toContainText('先审批，再写入；最后人工验收。')
  await expect.poll(async () => (await snapshot()).tasks[0].plan).toBe('先审批，再写入；最后人工验收。')
  await expect(page.getByRole('combobox', { name: '待处理类型', exact: true })).toHaveCount(0)
  await detail.getByRole('button', { name: '执行任务', exact: true }).click()
  await expect(page.getByRole('button', { name: '允许此次操作', exact: true })).toHaveCount(3)
  await page.locator('.navigation .task-nav').click()
  await page.getByRole('button', { name: '待处理 4', exact: true }).click()
  const notesRow = page.getByRole('button', { name: '等待确认 完善任务验收流程 Write · design/notes.md', exact: true })
  const duplicateRow = page.getByRole('button', { name: '等待确认 完善任务验收流程 Write · approved.txt · 第 1 条', exact: true })
  const approvalRow = page.getByRole('button', { name: '等待确认 完善任务验收流程 Write · approved.txt · 第 2 条', exact: true })
  const inbox = page.getByRole('region', { name: '任务工作区', exact: true })
  const typeFilter = inbox.getByRole('combobox', { name: '待处理类型', exact: true })
  const questionRow = inbox.getByRole('button', { name: '待回答 完善任务验收流程 需要你补充', exact: true })
  async function filterByType(name) {
    await typeFilter.click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  await expect(inbox).not.toContainText('REQUEST_BODY_MARKER')
  await expect(inbox).not.toContainText('DUPLICATE_BODY_MARKER')
  for (const [name, size, scheme] of [
    ['desktop', { width: 1180, height: 800 }, 'light'],
    ['dark', { width: 1180, height: 800 }, 'dark'],
    ['narrow', { width: 390, height: 844 }, 'dark'],
  ]) {
    await page.setViewportSize(size)
    await page.emulateMedia({ colorScheme: scheme })
    await expect(notesRow).toBeInViewport()
    await expect(duplicateRow).toBeInViewport()
    await expect(approvalRow).toBeInViewport()
    await page.screenshot({ path: join(root, `.verification/${prefix}-pending-approvals-${name}.png`), animations: 'disabled' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  const projectFilter = page.getByRole('combobox', { name: '任务项目' })
  const taskSearch = page.getByRole('searchbox', { name: '搜索任务', exact: true })
  const returnToPending = page.getByRole('button', { name: '返回待处理', exact: true })
  await typeFilter.press('Enter')
  await expect(page.getByRole('listbox').getByRole('option')).toHaveCount(6)
  await page.screenshot({ path: join(root, `.verification/${prefix}-pending-types-narrow.png`), animations: 'disabled' })
  await page.keyboard.press('Escape')
  await projectFilter.click()
  await page.getByRole('option', { name: 'project', exact: true }).click()
  await taskSearch.fill('notes.md')
  await filterByType('运行失败')
  await expect(inbox.getByText('没有符合筛选条件的待处理事项。')).toBeVisible()
  const clearFilters = inbox.getByRole('button', { name: '清除筛选', exact: true })
  for (const [name, size, scheme] of [
    ['desktop', { width: 1180, height: 800 }, 'light'],
    ['dark', { width: 1180, height: 800 }, 'dark'],
    ['narrow', { width: 390, height: 844 }, 'dark'],
  ]) {
    await page.setViewportSize(size)
    await page.emulateMedia({ colorScheme: scheme })
    await expect(clearFilters).toBeInViewport()
    await page.screenshot({ path: join(root, `.verification/${prefix}-clear-filters-${name}.png`), animations: 'disabled' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  await clearFilters.press('Enter')
  await expect(projectFilter).toContainText('所有项目')
  await expect(typeFilter).toContainText('全部类型')
  await expect(taskSearch).toHaveValue('')
  await expect(page.getByRole('button', { name: '待处理 4', exact: true })).toBeFocused()
  await expect(questionRow).toBeVisible()
  await expect(clearFilters).toHaveCount(0)
  await filterByType('审批')
  await expect(questionRow).toHaveCount(0)
  await projectFilter.click()
  await page.getByRole('option', { name: 'project', exact: true }).click()
  await taskSearch.fill('notes.md')
  await expect(approvalRow).toHaveCount(0)
  await notesRow.press('Enter')
  const originalNotes = page.locator('.pending-request').filter({ hasText: 'REQUEST_BODY_MARKER' })
  await expect(originalNotes).toBeFocused()
  for (const [name, size, scheme] of [
    ['desktop', { width: 1180, height: 800 }, 'light'],
    ['dark', { width: 1180, height: 800 }, 'dark'],
    ['narrow', { width: 390, height: 844 }, 'dark'],
  ]) {
    await page.setViewportSize(size)
    await page.emulateMedia({ colorScheme: scheme })
    await expect(returnToPending).toBeInViewport()
    await page.screenshot({ path: join(root, `.verification/${prefix}-return-pending-${name}.png`), animations: 'disabled' })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  }
  await originalNotes.getByRole('button', { name: '拒绝', exact: true }).click()
  await returnToPending.press('Enter')
  await expect(projectFilter).toContainText('project')
  await expect(typeFilter).toContainText('审批')
  await expect(taskSearch).toHaveValue('notes.md')
  await expect(page.getByRole('button', { name: '待处理 0', exact: true })).toBeFocused()
  await taskSearch.fill('')
  await expect(page.getByRole('button', { name: '待处理 2', exact: true })).toHaveAttribute('aria-pressed', 'true')
  await duplicateRow.press('Enter')
  const originalDuplicate = page.locator('.pending-request').filter({ hasText: 'DUPLICATE_BODY_MARKER' })
  await expect(originalDuplicate).toBeFocused()
  await originalDuplicate.getByRole('button', { name: '拒绝', exact: true }).click()
  await returnToPending.press('Enter')
  await expect(approvalRow).toBeFocused()
  await filterByType('待回答')
  await expect(approvalRow).toHaveCount(0)
  await questionRow.press('Enter')
  const question = page.locator('.pending-request').filter({ hasText: '需要检查哪个目录？' })
  await expect(question).toBeFocused()
  await question.getByRole('button', { name: '跳过', exact: true }).click()
  await returnToPending.press('Enter')
  await expect(typeFilter).toContainText('待回答')
  await expect(page.getByRole('button', { name: '待处理 0', exact: true })).toBeFocused()
  await filterByType('全部类型')
  await approvalRow.press('Enter')
  const approval = page.locator('.pending-request').filter({ hasText: 'approved.txt' })
  await expect(approval).toBeFocused()
  await expect(approval.getByRole('button', { name: '允许此次操作', exact: true })).toBeInViewport()
  assert(!await page.evaluate(async id => (await window.desktop.session(id)).items.some(item => item.kind === 'approval' && item.state === 'approved'), task.currentSessionId))
  await approval.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(async () => (await snapshot()).tasks[0].latestRun?.status).toBe('completed')
  task = (await snapshot()).tasks[0]; assert.equal(task.status, 'in_progress'); assert.equal(readFileSync(join(project, 'approved.txt'), 'utf8'), 'approved')
  await page.setViewportSize({ width: 1180, height: 800 })
  await page.locator('.navigation .task-nav').click()
  await page.getByRole('button', { name: '待处理 0', exact: true }).click()
  await expect(inbox.getByText('没有待处理事项。', { exact: true })).toBeVisible()
  await expect(clearFilters).toHaveCount(0)
  await page.locator('.navigation').getByRole('button', { name: task.title, exact: true }).click()
  await page.locator('.task-session-bar').getByRole('button', { name: '目标与计划', exact: true }).click()
  await expect(detail.getByRole('button', { name: '提交验收', exact: true })).toBeEnabled()
  await detail.getByRole('button', { name: '提交验收', exact: true }).click()
  await expect(detail.getByRole('button', { name: '接受结果', exact: true })).toBeEnabled()
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-review-light.png`), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-review-dark.png`), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(root, `.verification/${prefix}-review-narrow.png`), animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  writeFileSync(join(project, 'baseline.txt'), 'external edit')
  await detail.getByRole('textbox', { name: '验收备注', exact: true }).fill('人工核对了文件与运行结果')
  await detail.getByRole('button', { name: '接受结果', exact: true }).click()
  await expect(detail.getByRole('alert')).toContainText('验收期间')
  await expect(detail.getByRole('textbox', { name: '验收备注', exact: true })).toHaveValue('人工核对了文件与运行结果')
  await detail.getByRole('button', { name: '重新提交验收', exact: true }).click()
  await expect(detail.getByRole('button', { name: '接受结果', exact: true })).toBeEnabled()
  await detail.getByRole('button', { name: '接受结果', exact: true }).click()
  await expect.poll(async () => (await snapshot()).tasks[0].status).toBe('accepted')
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await expect(page.getByRole('button', { name: '发送消息', exact: true })).toBeDisabled()
  await page.locator('.task-session-bar').getByRole('button', { name: '目标与计划', exact: true }).click()
  await detail.getByRole('button', { name: '继续修改', exact: true }).click()
  await expect.poll(async () => (await snapshot()).tasks[0].status).toBe('in_progress')
  // A stale editor must retain draft text without overwriting an external edit.
  await detail.getByRole('button', { name: '编辑任务', exact: true }).click()
  await detail.getByRole('textbox', { name: '计划', exact: true }).fill('尚未保存的计划草稿')
  task = (await snapshot()).tasks[0]
  await page.evaluate(task => window.desktop.editTask(task.id, task.revision, { title: task.title, goal: task.goal, plan: '外部保存的计划' }), task)
  await expect(detail.getByRole('alert')).toContainText('草稿已保留')
  await expect(detail.getByRole('textbox', { name: '计划', exact: true })).toHaveValue('尚未保存的计划草稿')
  await expect(detail.getByRole('button', { name: '保存任务', exact: true })).toBeDisabled()
  await detail.getByRole('button', { name: '取消编辑', exact: true }).click()
  await expect(detail).toContainText('外部保存的计划')
  await page.keyboard.press('Escape')
  await page.locator('.navigation .task-nav').click()
  await expect(page.locator('.task-board')).toBeVisible()
  await page.screenshot({ path: join(root, `.verification/${prefix}-board-light.png`), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-board-dark.png`), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(root, `.verification/${prefix}-board-narrow.png`), animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  assert(await page.locator('.task-scroll > .au-scroll-area-viewport').evaluate(node => node.scrollWidth > node.clientWidth), 'narrow swimlanes remain horizontally scrollable')
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click(); await page.getByRole('dialog', { name: '会话', exact: true }).waitFor(); await page.keyboard.press('Escape')
  await app.close(); app = undefined; await stopService(); await launch()
  task = (await snapshot()).tasks[0]; assert.equal(task.plan, '外部保存的计划'); assert.equal(task.status, 'in_progress')
  const stored = await page.evaluate(id => window.desktop.task(id), task.id)
  assert(stored.events.some(event => event.kind === 'accept')); assert(stored.events.some(event => event.kind === 'reopen'))
  assert.equal((await snapshot()).sessions.find(session => session.id === task.currentSessionId).nativeId, 'fixture-native')
  assert.deepEqual(errors, [])
  report.checks = ['UI task creation does not run Agent', 'plan edit persists', 'explicit execution and approvals inbox', 'run completion is not acceptance', 'Git change invalidates acceptance', 're-review and explicit accept', 'accepted task blocks messages', 'reopen and stale edit draft preservation', 'task and native identity survive backend restart', 'desktop/dark/narrow list/board/detail and narrow navigation']
  report.passed = true
} finally {
  if (app) await app.close()
  await stopService()
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
console.log('PASS: task creation, plan, execution, inbox, reviewed acceptance, reopen, persistence and desktop/dark/narrow; Agent model is a protocol fixture.')
