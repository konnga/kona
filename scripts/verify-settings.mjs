// Real Electron/preload/service/files. Native history is an explicit protocol fixture; no model request.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { openNativeSessions, openWorkspace } from './workspace-ui.mjs'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-settings-'))), command = join(home, 'codex-history')
const paths = ['Alpha', 'Beta', 'Gamma'].map(name => join(home, name))
paths.forEach(path => mkdirSync(path)); copyFileSync(join(root, 'tests/fixtures/codex-history-agent.mjs'), command); chmodSync(command, 0o755)
const threads = paths.slice(0, 2).map((cwd, i) => ({ id: `native-${i}`, cwd, name: `${i ? 'Beta' : 'Alpha'} 原生任务`, preview: '', createdAt: 1796227200, updatedAt: 1796227201, status: { type: 'idle' } }))
for (const path of paths) writeFileSync(join(path, '.native-history-fixture.json'), JSON.stringify({ threads, items: { 'native-0': [{ turnId: 'a', item: { id: 'a', type: 'agentMessage', text: 'Alpha 的原生历史' } }], 'native-1': [{ turnId: 'b', item: { id: 'b', type: 'agentMessage', text: 'Beta 的原生历史' } }] } }))
writeFileSync(join(paths[1], 'main.ts'), 'export const count = 1\n')
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron/preload/service and files; synthetic native protocol, no model request', checks: [] }, errors = []
async function resize(width, height = 900) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), { width, height })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
}
async function shot(name) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.screenshot({ path: join(root, `.verification/settings-${name}.png`), scale: 'css', animations: 'disabled' })
}
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message))
  await resize(1440)
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const projects = await page.evaluate(async ({ paths, command }) => { await window.desktop.configureAgent('codex', command); const out = []; for (const path of paths.slice(0, 2)) out.push(await window.desktop.addProject(path)); return out }, { paths, command })
  await page.getByRole('combobox', { name: 'Agent', exact: true }).click(); await page.getByRole('option', { name: /^Codex/ }).click()
  const actions = page.locator('.navigation-footer .navigation-settings')
  await expect(actions.getByRole('button')).toHaveCount(2)
  const boxes = await actions.getByRole('button').evaluateAll(nodes => nodes.map(node => node.getBoundingClientRect().toJSON()))
  assert(boxes.every(box => box.y === boxes[0].y)); assert(boxes.every(box => box.width >= 36))
  await expect(page.locator('.navigation-footer .project-native-sessions')).toHaveCount(0)
  for (let i = 0; i < projects.length; i++) {
    await openNativeSessions(page, projects[i].id)
    const native = page.getByRole('dialog', { name: `${projects[i].name} 的原生会话`, exact: true })
    await expect(native.getByRole('combobox', { name: '原生会话项目', exact: true })).toHaveCount(0)
    await expect(native.getByRole('button', { name: new RegExp(`^${projects[i].name} 原生任务`) })).toBeVisible()
    await expect(native.getByRole('button', { name: new RegExp(`^${projects[1 - i].name} 原生任务`) })).toHaveCount(0)
    await shot(`native-${projects[i].name.toLowerCase()}`)
    if (i === 0) await native.locator('.au-sheet-header').getByRole('button', { name: '关闭', exact: true }).click()
    else {
      await native.getByRole('button', { name: /^Beta 原生任务/ }).click()
      const history = page.getByRole('dialog', { name: 'Beta 原生任务', exact: true })
      await expect(history).toContainText('Beta 的原生历史')
      await history.getByRole('button', { name: '在 Kona 中继续', exact: true }).click()
    }
  }
  await expect(page.locator('.conversation-heading')).toContainText('Beta 原生任务')
  const snapshot = await page.evaluate(() => window.desktop.snapshot())
  assert.equal(snapshot.sessions.length, 1); assert.equal(snapshot.sessions[0].projectId, projects[1].id)
  const input = page.getByRole('textbox', { name: '消息', exact: true })
  await input.fill('保留待发送的草稿')
  const files = await openWorkspace(page, '文件')
  await files.getByRole('treeitem', { name: 'main.ts', exact: true }).click()
  await files.getByRole('button', { name: '编辑', exact: true }).click()
  const editor = files.getByRole('textbox', { name: '代码编辑器', exact: true })
  await editor.fill('export const count = 2\n// unsaved\n')
  await page.locator('.navigation-footer').getByRole('button', { name: '设置', exact: true }).click()
  const settings = page.getByRole('region', { name: '设置', exact: true }), nav = page.getByRole('navigation', { name: '设置分类', exact: true })
  await expect(settings).toBeVisible(); await expect(page.locator('.conversation')).not.toBeVisible()
  await expect(nav.getByRole('button')).toHaveCount(5)
  await settings.getByRole('combobox', { name: '外观', exact: true }).click(); await page.getByRole('option', { name: '浅色', exact: true }).click()
  await shot('general-light')
  await settings.getByRole('combobox', { name: '新会话历史保存', exact: true }).click(); await page.getByRole('option', { name: '同时保留 Kona 运行记录', exact: true }).click()
  await settings.getByRole('switch', { name: '新会话使用独立工作副本', exact: true }).click()
  await settings.getByRole('combobox', { name: '外观', exact: true }).click(); await page.getByRole('option', { name: '深色', exact: true }).click()
  await expect(page.locator('.workspace')).toHaveAttribute('data-theme', 'dark'); await shot('general-dark')
  await nav.getByRole('button', { name: '工作区', exact: true }).click()
  for (let i = 0; i < 8; i++) await settings.getByRole('slider', { name: '对话栏宽度', exact: true }).press('ArrowLeft')
  await settings.getByRole('switch', { name: '展开桌面工作区', exact: true }).click()
  await settings.getByRole('switch', { name: '展开会话导航', exact: true }).click()
  await settings.getByRole('button', { name: '恢复默认布局', exact: true }).click()
  await expect(settings.getByRole('slider', { name: '对话栏宽度', exact: true })).toHaveValue('58')
  await shot('workspace')
  await nav.getByRole('button', { name: 'Agent', exact: true }).click()
  const agentToggle = settings.locator('.agent-setting').filter({ has: page.getByText('Codex', { exact: true }) }).locator('button[aria-expanded]').first()
  await agentToggle.click()
  const agent = settings.getByRole('region', { name: 'Codex 设置', exact: true })
  await expect(agent).toBeVisible()
  await expect(agentToggle).toHaveAttribute('aria-expanded', 'true')
  await agentToggle.click()
  await expect(agent).toBeHidden()
  await shot('agents')
  await nav.getByRole('button', { name: '项目', exact: true }).click()
  await app.evaluate(({ dialog }, path) => { dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path] }) }, paths[2])
  await settings.getByRole('button', { name: '添加项目', exact: true }).click(); await expect(settings.getByText('Gamma', { exact: true })).toBeVisible()
  await shot('projects')
  await nav.getByRole('button', { name: '关于', exact: true }).click(); await expect(settings).toContainText(JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version)
  await nav.getByRole('button', { name: '通用', exact: true }).click()
  await resize(390, 844); await expect(nav.getByRole('button', { name: '通用', exact: true })).toBeInViewport(); await shot('narrow')
  await page.getByRole('button', { name: '返回工作台', exact: true }).click()
  await resize(1440)
  await expect(input).toHaveValue('保留待发送的草稿')
  await expect(editor).toContainText('export const count = 2')
  await expect(editor).toContainText('// unsaved')
  assert.equal(readFileSync(join(paths[1], 'main.ts'), 'utf8'), 'export const count = 1\n')
  await shot('sidebar')
  const originalSession = await page.evaluate(id => window.desktop.session(id), snapshot.sessions[0].id)
  assert.equal(originalSession.session.historyMode, 'native'); assert.equal(originalSession.session.worktree, false)
  await files.getByRole('button', { name: '放弃修改', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改', exact: true }).click()
  await page.reload()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeVisible()
  await page.locator('.navigation-footer').getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByRole('combobox', { name: '外观', exact: true })).toContainText('深色')
  await expect(page.getByRole('combobox', { name: '新会话历史保存', exact: true })).toContainText('同时保留 Kona 运行记录')
  await expect(page.getByRole('switch', { name: '新会话使用独立工作副本', exact: true })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('button', { name: '返回工作台', exact: true }).click()
  await resize(390, 844)
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await page.getByRole('dialog', { name: '会话', exact: true }).getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByRole('region', { name: '设置', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '返回工作台', exact: true }).click()
  await openNativeSessions(page, projects[0].id)
  await expect(page.getByRole('dialog', { name: 'Alpha 的原生会话', exact: true })).toContainText('Alpha 原生任务')
  assert.deepEqual(errors, [])
  for (const path of paths.slice(0, 2)) assert(!readFileSync(join(path, '.native-history-calls.jsonl'), 'utf8').includes('turn/start'))
  report.passed = true
  report.checks = ['project-scoped native buttons and cross-project exclusion', 'single-row desktop and narrow actions', 'settings page with existing functional controls', 'theme/default/layout persistence', 'shared Agent configuration', 'project addition', 'conversation/file draft preservation', 'desktop/light/dark/narrow and keyboard navigation', 'native history protocol fixture only, no model request']
  console.log('PASS: project native history, settings actions and persistence, drafts, desktop/light/dark/narrow; synthetic native protocol only.')
} catch (error) {
  report.error = String(error)
  if (page) await shot('failure').catch(() => {})
  throw error
} finally {
  writeFileSync(join(root, '.verification/settings.json'), JSON.stringify(report, null, 2))
  if (app) { await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().forEach(window => window.destroy())).catch(() => {}); await app.close() }
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  rmSync(home, { recursive: true, force: true })
}
