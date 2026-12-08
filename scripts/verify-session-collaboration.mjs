// Real Electron/service/SQLite/Git worktrees; synthetic Agent protocols, no cloud model.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-collaboration-ui-'))), project = join(home, 'project'), data = join(home, 'data'), claude = join(home, 'claude'), acp = join(home, 'agy')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), claude); chmodSync(claude, 0o755)
copyFileSync(join(root, 'tests/fixtures/acp-runtime-agent.mjs'), acp); chmodSync(acp, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, encoding: 'utf8', stdio: 'pipe' })
git(['init', '-qb', 'main']); writeFileSync(join(project, 'base.txt'), 'base\n'); writeFileSync(join(project, '.acp-runtime-fixture.json'), JSON.stringify({ scenario: 'activity' })); git(['add', '.']); git(['commit', '-qm', 'baseline'])
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const report = { date: new Date().toISOString(), evidence: 'real Electron/service/SQLite/Git and independent worktrees; synthetic Agent protocols; no model request', passed: false, checks: [] }
let app, page, pid
const errors = []
async function launch() {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(20000)
  page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
}
async function close() {
  if (app) { await app.close(); app = undefined }
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {}; await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 20000 }).toBe(false); pid = undefined }
}
try {
  await launch()
  const { parent, children } = await page.evaluate(async ({ project, claude, acp }) => {
    await window.desktop.configureAgent('claude', claude); await window.desktop.configureAgent('antigravity', acp)
    const p = await window.desktop.addProject(project)
    const parent = await window.desktop.createTask({ projectId: p.id, agentId: 'claude', title: '发布导航改进', goal: '整合开发、验证和文档结果', plan: '完成各子任务后检查交付', historyMode: 'local' })
    const children = []
    for (const [title, agentId] of [['实现导航', 'claude'], ['检查导航', 'antigravity'], ['补充说明', 'claude']]) {
      const current = (await window.desktop.task(parent.id)).task
      const plan = await window.desktop.prepareDelegation(parent.id, current.revision, { title, goal: `${title}并核对结果`, plan: '', agentId, model: '', historyMode: 'local' })
      children.push(await window.desktop.applyDelegation(parent.id, plan.id))
    }
    await window.desktop.setTaskDependencies(children[2].id, children[2].revision, [children[0].id])
    await window.desktop.send(children[0].currentSessionId, '执行实现'); await window.desktop.send(children[1].currentSessionId, '持续检查')
    return { parent, children }
  }, { project, claude, acp })
  const nav = page.locator('.navigation')
  await nav.getByRole('button', { name: '发布导航改进', exact: true }).click()
  const composer = page.getByRole('textbox', { name: '消息', exact: true })
  await composer.fill('父任务已有待补充要求')
  const group = page.getByRole('region', { name: '任务协作', exact: true })
  const first = group.getByRole('article', { name: '协作 实现导航', exact: true })
  const second = group.getByRole('article', { name: '协作 检查导航', exact: true })
  const third = group.getByRole('article', { name: '协作 补充说明', exact: true })
  await expect(first).toContainText('等待确认'); await expect(second).toContainText('读取 src/navigation.ts'); await expect(third).toContainText('等待 实现导航 验收并回传')
  for (const [name, size, scheme] of [['desktop', { width: 1440, height: 900 }, 'light'], ['dark', { width: 1180, height: 820 }, 'dark'], ['narrow', { width: 390, height: 844 }, 'dark']]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme })
    await expect(first.getByRole('button', { name: '处理确认', exact: true })).toBeInViewport(); await expect(composer).toBeInViewport()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: join(root, `.verification/session-collaboration-${name}.png`), animations: 'disabled' })
  }
  await second.locator('.collaboration-title').click()
  await expect(page.getByRole('button', { name: '返回父任务', exact: true })).toBeInViewport()
  await page.getByRole('button', { name: '返回父任务', exact: true }).click()
  await expect(second.locator('.collaboration-title')).toBeFocused(); await expect(composer).toHaveValue('父任务已有待补充要求')
  await group.getByRole('button', { name: '子任务 · 3', exact: true }).click()
  await expect(first).toHaveCount(0)
  await group.getByRole('button', { name: '子任务 · 3', exact: true }).click()
  await page.setViewportSize({ width: 1180, height: 820 })
  await page.getByRole('button', { name: '目标与计划', exact: true }).click()
  await first.getByRole('button', { name: '处理确认', exact: true }).press('Enter')
  await expect(page.locator('.pending-request')).toBeFocused(); await expect(page.getByRole('button', { name: '返回父任务', exact: true })).toBeVisible()
  await composer.fill('子任务独立草稿')
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, children[0].currentSessionId)).toBe('idle')
  await page.getByRole('button', { name: '返回父任务', exact: true }).click()
  await expect(first.locator('.collaboration-title')).toBeFocused(); await expect(composer).toHaveValue('父任务已有待补充要求')
  await expect(page.getByRole('tab', { name: '任务', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(first).toContainText('待检查'); await expect(second).toContainText('正在执行')
  await first.getByRole('button', { name: '检查结果', exact: true }).click()
  const results = page.getByRole('region', { name: '执行结果', exact: true })
  await expect(results).toBeVisible(); await expect(composer).toHaveValue('子任务独立草稿')
  await results.getByRole('button', { name: '提交验收', exact: true }).click(); await results.getByRole('button', { name: '接受结果', exact: true }).click()
  await page.getByRole('button', { name: '返回父任务', exact: true }).click(); await expect(first).toContainText('待回传')
  await first.getByRole('button', { name: '回传结果', exact: true }).click()
  const workspace = page.getByRole('complementary', { name: '会话工作区', exact: true })
  await workspace.getByRole('button', { name: '回传结果', exact: true }).click()
  const returnDialog = page.getByRole('dialog', { name: '回传子任务结果', exact: true })
  await returnDialog.getByRole('textbox', { name: '结果摘要', exact: true }).fill('导航实现已核对，approved.txt 可供父任务检查。')
  await returnDialog.getByRole('button', { name: '检查结果', exact: true }).click(); await returnDialog.getByRole('button', { name: '确认回传', exact: true }).click()
  await expect(returnDialog).toBeHidden(); await page.getByRole('button', { name: '返回父任务', exact: true }).click()
  await expect(first).toContainText('已回传'); await expect(third).toContainText('待开始')
  await first.getByRole('button', { name: '详情', exact: true }).click()
  await expect(first.getByRole('region', { name: '实现导航的目标与结果', exact: true })).toContainText('approved.txt')
  await page.screenshot({ path: join(root, '.verification/session-collaboration-result.png'), animations: 'disabled' })
  await first.getByRole('button', { name: '检查并加入草稿', exact: true }).click()
  await expect(composer).toBeFocused(); await expect(composer).toHaveValue(/父任务已有待补充要求[\s\S]*导航实现已核对/)
  await expect(first).toContainText('已加入草稿'); assert.equal(await page.evaluate(async id => (await window.desktop.sessionRuns(id)).length, parent.currentSessionId), 0)
  const withResult = await composer.inputValue(); await composer.fill('父任务已有待补充要求')
  await expect(first).toContainText('已回传'); await expect(first.getByRole('button', { name: '检查并加入草稿', exact: true })).toBeEnabled(); await composer.fill(withResult)
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await second.locator('.collaboration-title').scrollIntoViewIfNeeded()
  const scroll = group.locator('.au-scroll-area-viewport'), previousTop = await scroll.evaluate(element => element.scrollTop)
  await second.locator('.collaboration-title').click(); await composer.fill('检查任务独立草稿')
  await page.getByRole('button', { name: '返回父任务', exact: true }).click()
  await expect(second.locator('.collaboration-title')).toBeFocused(); assert(Math.abs(await scroll.evaluate(element => element.scrollTop) - previousTop) < 2)
  await expect(composer).toHaveValue(withResult)
  await second.getByRole('button', { name: '停止', exact: true }).click(); await expect(second).toContainText('已停止')
  const parentState = await page.evaluate(async id => (await window.desktop.task(id)).task, parent.id); assert.equal(parentState.latestRun, null)
  // Reopening a child invalidates its previously returned result in the parent card.
  await page.evaluate(async id => { const task = (await window.desktop.task(id)).task; await window.desktop.transitionTask(id, task.revision, 'reopen') }, children[0].id)
  await expect(first).toContainText('结果已过期'); await expect(first.getByRole('button', { name: '检查并加入草稿', exact: true })).toHaveCount(0)
  await expect(third).toContainText('等待 实现导航 验收并回传')
  assert.equal(existsSync(join(project, 'approved.txt')), false)
  await close(); await launch(); await page.setViewportSize({ width: 1180, height: 820 })
  await page.locator('.navigation').getByRole('button', { name: '发布导航改进', exact: true }).click()
  await expect(page.getByRole('article', { name: '协作 实现导航', exact: true })).toContainText('结果已过期')
  await expect(page.getByRole('article', { name: '协作 检查导航', exact: true })).toContainText('已停止')
  await page.locator('.navigation').getByRole('button', { name: '实现导航', exact: true }).click()
  await expect(page.getByRole('button', { name: '父任务：发布导航改进', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '父任务：发布导航改进', exact: true }).click()
  await expect(page.locator('.conversation-heading h1')).toHaveText('发布导航改进')
  assert.deepEqual(errors, [])
  report.checks = ['parent conversation shows independent children, live activity and dependencies', 'exact pending request navigation', 'parent workspace/focus/scroll/draft restored', 'child draft remains independent', 'explicit result review/acceptance/return', 'checked result appended without sending or running parent', 'draft inclusion is cleared when text is removed', 'scoped stop and stale result propagation', 'relations and returned result state survive restart', 'direct child has a parent entry', 'collapsed group and expanded result details', 'desktop/dark/390px layouts and narrow roundtrip']; report.passed = true
  console.log('PASS: collaboration cards, child requests/results, explicit return, drafts/navigation and restart; synthetic Agent protocols.')
} catch (error) { report.error = String(error); if (page) await page.screenshot({ path: join(root, '.verification/session-collaboration-failure.png') }).catch(() => {}); throw error }
finally { await close(); writeFileSync(join(root, '.verification/session-collaboration.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
