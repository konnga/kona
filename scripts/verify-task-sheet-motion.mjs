// Real Electron, preload, service and persistence. No model request is sent.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-task-create-')), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }
delete env.ELECTRON_RUN_AS_NODE
const report = { evidence: 'real Electron, preload, service and database; synthetic Agent executable for configuration only; no model request', passed: false, cases: [], checks: [] }
let app, page, pid
const errors = []
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  await page.evaluate(async ({ project, command }) => {
    await window.desktop.configureAgent('claude', command)
    await window.desktop.addProject(project)
    await window.desktop.saveTaskTemplate(null, null, { name: '界面走查', title: '检查新建任务', goal: '检查桌面、窄屏与深色布局。', plan: '检查表单\n核对创建结果', agentId: 'claude', model: 'fixture-model', historyMode: 'local', isolated: false, roleId: null })
  }, { project, command })
  await page.locator('.navigation').getByRole('button', { name: '任务', exact: true }).click()
  const sheet = page.getByRole('dialog', { name: '新建任务', exact: true })
  const goal = sheet.getByRole('textbox', { name: '目标与验收要求', exact: true })
  const title = sheet.getByRole('textbox', { name: '任务名称', exact: true })
  const create = sheet.getByRole('button', { name: '创建任务', exact: true })
  async function choose(label, name) {
    await sheet.getByRole('combobox', { name: label, exact: true }).click()
    await page.getByRole('option', { name, exact: true }).click()
  }
  async function panel(name) {
    await sheet.getByRole('group', { name: '任务选项', exact: true }).getByRole('button', { name, exact: true }).click()
    await expect(sheet.getByRole('region', { name, exact: true })).toBeVisible()
  }
  for (const [name, width, scheme, motion] of [
    ['desktop', 1180, 'light', 'no-preference'], ['dark', 1180, 'dark', 'no-preference'],
    ['narrow', 390, 'dark', 'no-preference'], ['reduced', 1180, 'light', 'reduce'],
  ]) {
    await page.setViewportSize({ width, height: 800 })
    await page.emulateMedia({ colorScheme: scheme, reducedMotion: motion })
    await page.evaluate(() => {
      window.konaSheetFrames = []
      const start = performance.now()
      window.konaSheetSampling = new Promise(resolve => {
        let appeared = 0
        function sample() {
          const element = document.querySelector('.task-create-sheet[role="dialog"]')
          if (element) {
            appeared ||= performance.now()
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element)
            window.konaSheetFrames.push({ time: performance.now() - appeared, x: rect.x, y: rect.y, width: rect.width, height: rect.height, animation: style.animationName, duration: style.animationDuration })
          }
          if (appeared && performance.now() - appeared > 450 || performance.now() - start > 5000) resolve()
          else requestAnimationFrame(sample)
        }
        requestAnimationFrame(sample)
      })
    })
    await page.getByRole('button', { name: '新建任务', exact: true }).click()
    await expect(sheet).toBeVisible(); await expect(goal).toBeFocused(); await expect(create).toBeDisabled()
    const frames = await page.evaluate(async () => { await window.konaSheetSampling; return window.konaSheetFrames })
    report.cases.push({ name, frames })
    assert(frames.length > 2, 'must capture entrance frames')
    const settled = frames.at(-1)
    assert(Math.abs(settled.x + settled.width / 2 - width / 2) < 2, 'dialog stays horizontally centered')
    if (width >= 768) assert(Math.abs(settled.y + settled.height / 2 - 400) < 2, 'desktop dialog is vertically centered')
    else assert(Math.abs(settled.y + settled.height - 800) < 2, 'narrow sheet settles at the bottom')
    for (const frame of frames) {
      assert(Math.abs(frame.x - settled.x) < 2, 'entrance must stay on its vertical axis')
      assert(Math.abs(frame.y - settled.y) < 32, 'entrance must not jump')
      assert(Math.abs(frame.width - settled.width) < 2 && Math.abs(frame.height - settled.height) < 2, 'dialog dimensions remain stable')
    }
    if (motion === 'reduce') assert(frames.every(frame => frame.duration === '0s' || frame.animation === 'none'))
    else assert(frames.some(frame => frame.duration !== '0s' && frame.animation !== 'none'), 'normal motion stays enabled')
    await expect(sheet.getByRole('combobox', { name: '执行位置', exact: true })).toBeInViewport()
    await expect(create).toBeInViewport()
    await page.screenshot({ path: join(root, `.verification/task-create-${name}.png`), animations: 'disabled' })
    await goal.fill('整理任务创建流程\n保持项目与执行位置清晰。')
    await expect(title).toHaveAttribute('placeholder', '整理任务创建流程')
    await panel('计划'); await sheet.getByRole('textbox', { name: '计划', exact: true }).fill('检查表单与键盘操作')
    await sheet.getByRole('button', { name: '收起选项', exact: true }).click()
    await expect(sheet.getByRole('button', { name: '计划', exact: true })).toHaveAttribute('aria-pressed', 'false')
    await sheet.getByRole('button', { name: '放大弹窗', exact: true }).click()
    const expanded = await sheet.boundingBox()
    assert(expanded.height >= settled.height && expanded.width >= settled.width)
    await expect(goal).toHaveValue('整理任务创建流程\n保持项目与执行位置清晰。')
    await sheet.getByRole('button', { name: '还原弹窗', exact: true }).click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    // Test Escape in the form after leaving the resize button's hover/focus hint.
    await goal.hover(); await goal.focus()
    await expect(page.locator('.au-tooltip:visible')).toHaveCount(0)
    await goal.press('Escape'); await expect(page.locator('.task-create-sheet')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '新建任务', exact: true })).toBeFocused()
  }
  assert.equal(await page.evaluate(async () => (await window.desktop.snapshot()).tasks.length), 0)
  await page.getByRole('button', { name: '新建任务', exact: true }).click()
  await panel('角色与模板'); await choose('任务模板', '界面走查')
  await sheet.getByRole('button', { name: '载入', exact: true }).click()
  await expect(title).toHaveValue('检查新建任务'); await expect(goal).toHaveValue('检查桌面、窄屏与深色布局。')
  await panel('执行设置')
  const modelTrigger = sheet.getByRole('button', { name: '模型', exact: true })
  await expect(modelTrigger).toHaveText('fixture-model')
  await modelTrigger.click()
  const modelPopover = page.locator('.composer-model-popover:visible')
  await expect(modelPopover.locator('.composer-model-option[aria-pressed="true"]')).toContainText('fixture-model')
  await expect(modelPopover.locator('.composer-provider-manage, .composer-effort-scale, .composer-context-pills')).toHaveCount(0)
  await modelPopover.getByText('Claude Fixture', { exact: true }).click()
  await expect(modelPopover).toBeHidden()
  await expect(modelTrigger).toHaveText('Claude Fixture')
  await panel('计划'); await expect(sheet.getByRole('textbox', { name: '计划', exact: true })).toHaveValue('检查表单\n核对创建结果')
  await sheet.getByRole('button', { name: '收起选项', exact: true }).click()
  await sheet.getByRole('switch', { name: '创建更多', exact: true }).click()
  await create.click()
  await expect(sheet.getByRole('status')).toHaveText('已创建「检查新建任务」')
  await expect(goal).toBeFocused(); await expect(goal).toHaveValue(''); await expect(title).toHaveValue('')
  await expect(create).toBeDisabled(); await expect(sheet.getByRole('combobox', { name: '执行 Agent', exact: true })).toContainText('Claude Code')
  const first = await page.evaluate(async () => (await window.desktop.snapshot()).tasks[0])
  assert.equal(await page.evaluate(async id => (await window.desktop.session(id)).session.model, first.currentSessionId), 'claude-fixture')
  assert.equal(first.plan, '检查表单\n核对创建结果'); assert.equal(first.latestRun, null); assert(first.presets.template)
  await goal.fill('创建失败时保留草稿')
  await choose('执行位置', 'worktree'); await create.click()
  await expect(sheet.getByRole('alert')).toBeVisible(); await expect(goal).toHaveValue('创建失败时保留草稿')
  assert.equal(await page.evaluate(async () => (await window.desktop.snapshot()).tasks.length), 1)
  await choose('执行位置', '当前目录')
  await goal.press('Control+Enter')
  await expect(sheet.getByRole('status')).toHaveText('已创建「创建失败时保留草稿」')
  await expect(goal).toHaveValue(''); await expect(goal).toBeFocused()
  await sheet.getByRole('switch', { name: '创建更多', exact: true }).click()
  await goal.fill('最后一项任务'); await title.fill('自定义标题')
  await create.click(); await expect(sheet).toBeHidden()
  const tasks = await page.evaluate(async () => (await window.desktop.snapshot()).tasks)
  assert.equal(tasks.length, 3); assert(tasks.every(task => task.latestRun === null && task.status === 'todo'))
  const last = tasks.find(task => task.title === '自定义标题')
  assert(last); assert.equal(last.goal, '最后一项任务'); assert.equal(last.presets?.template ?? null, null)
  await expect(page.getByRole('dialog', { name: '任务详情', exact: true })).toContainText('自定义标题')
  assert.deepEqual(errors, [])
  report.checks = ['desktop/dark/narrow/reduced-motion and stable entrance', 'goal autofocus and close restores trigger', 'optional title from first goal line', 'plan disclosure and fullscreen preserve input', 'template carries goal/plan/model', 'continuous creation retains Agent and clears content', 'actual workspace failure retains draft and permits retry', 'Control+Enter saves only', 'three persisted todo tasks and no Agent execution']
  report.passed = true
} catch (cause) {
  report.error = String(cause)
  if (page) report.layers = await page.locator('[data-dismissable-layer]').evaluateAll(elements => elements.map(el => ({ html: el.outerHTML.slice(0, 1400), rect: el.getBoundingClientRect().toJSON() }))).catch(() => [])
  if (page) await page.screenshot({ path: join(root, '.verification/task-create-failure.png') }).catch(() => {})
  throw cause
} finally {
  if (app) await app.close()
  if (pid) {
    try { process.kill(pid, 'SIGTERM') } catch {}
    await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 15000 }).toBe(false)
  }
  writeFileSync(join(root, '.verification/task-sheet-motion.json'), JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
console.log('PASS: task creation layout, focus, motion, templates, continuous creation, failure recovery and persistence; no model request.')
