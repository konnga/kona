// Real Electron, bounded file search, native browser and PTY. No Agent/model messages.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { createServer as createViteServer } from 'vite'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { changeScope, changedFile, fileWorkspace, openWorkspace } from './workspace-ui.mjs'
const root = process.cwd(), require = createRequire(import.meta.url), home = mkdtempSync(join(tmpdir(), 'kona-workspace-tabs-')), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(join(project, 'src'), { recursive: true }); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
writeFileSync(join(project, 'src/main.ts'), 'export const answer = 42\n'); writeFileSync(join(project, 'README.md'), '# Workspace tabs\n')
git(['init', '-qb', 'main']); git(['add', '.']); git(['commit', '-qm', 'baseline']); writeFileSync(join(project, 'src/main.ts'), 'export const answer = 43\n')
const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html', 'x-frame-options': 'DENY' }); res.end(`<title>${req.url === '/two' ? 'Second page' : 'Local preview'}</title><input id="draft"><a id="popup" href="/two" target="_blank">Open tab</a>`) })
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); const base = `http://127.0.0.1:${server.address().port}`
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid, vite
const errors = [], prefix = process.env.KONA_VERIFY_DEV === '1' ? 'workspace-tabs-development' : 'workspace-tabs'
const mod = process.platform === 'darwin' ? 'Meta' : 'Control'
const report = { date: new Date().toISOString(), passed: false, checks: [] }
const shot = name => page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), animations: 'disabled' })
const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.filter(view => view.webContents && view.getVisible()).length)
const native = script => app.evaluate(async ({ BrowserWindow }, script) => BrowserWindow.getAllWindows()[0].contentView.children.find(view => view.webContents && view.getVisible()).webContents.executeJavaScript(script, true), script)
async function nativeShortcut(keyCode, inPage = false) {
  await app.evaluate(({ BrowserWindow }, { keyCode, inPage }) => {
    const win = BrowserWindow.getAllWindows()[0]
    const contents = inPage ? win.contentView.children.find(view => view.getVisible() && view.webContents).webContents : win.webContents
    contents.focus()
    const modifiers = [process.platform === 'darwin' ? 'meta' : 'control']
    contents.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
    contents.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
  }, { keyCode, inPage })
}
const overflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
const add = async () => { await page.getByRole('button', { name: '新建标签页', exact: true }).click(); await expect(page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeFocused() }
async function reopenAfterLastTab() {
  await expect(page.locator('.session-workspace')).toBeHidden()
  await page.getByRole('button', { name: '工作区', exact: true }).click()
  const tabs = page.getByRole('tablist', { name: '工作区视图', exact: true })
  await expect(tabs.getByRole('tab')).toHaveCount(1)
  await expect(tabs.getByRole('tab', { name: '新标签页', exact: true })).toHaveAttribute('aria-selected', 'true')
  await expect(page.getByRole('tabpanel', { name: '新标签页', exact: true }).getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeVisible()
}
try {
  if (process.env.KONA_VERIFY_DEV === '1') { vite = await createViteServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen(); env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${vite.httpServer.address().port}/` }
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.setContentSize(1440, 960); window.show() })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }).catch(() => 0), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  // Browsing is available before a session; choosing content must not create an Agent session.
  await expect(page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeVisible()
  await page.getByRole('button', { name: '关闭标签 新标签页', exact: true }).click()
  await reopenAfterLastTab()
  const workTabs = page.getByRole('tablist', { name: '工作区视图' }).getByRole('tab')
  await page.keyboard.press(mod + '+t')
  await expect(workTabs).toHaveCount(2)
  await page.keyboard.press('Control+Shift+Tab')
  await expect(workTabs.first()).toBeFocused()
  await page.keyboard.press('Control+Tab')
  await expect(workTabs.last()).toBeFocused()
  await nativeShortcut('W')
  await expect(workTabs).toHaveCount(1)
  await nativeShortcut('W')
  await expect(page.locator('.session-workspace')).toBeHidden()
  await page.keyboard.press(mod + '+t')
  await expect(workTabs).toHaveCount(1)
  await expect(page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeFocused()
  const choices = page.locator('.workspace-launcher-actions:visible')
  const choiceLabels = ['终端', '文件', '变更', '网页', '历史', '结果', '任务']
  await expect(choices.getByRole('button')).toHaveText(choiceLabels)
  for (const label of choiceLabels.filter(label => label !== '任务')) await expect(choices.getByRole('button', { name: label, exact: true })).toBeEnabled()
  await expect(choices.getByRole('button', { name: '任务', exact: true })).toBeDisabled()
  // Only the OS directory picker is substituted. All file, Git and terminal calls use the service.
  await app.evaluate(({ dialog }, folder) => {
    const original = dialog.showOpenDialog
    let cancelled = false
    dialog.showOpenDialog = async (...args) => {
      if (args.at(-1)?.title !== '选择项目') return original.apply(dialog, args)
      if (!cancelled) { cancelled = true; return { canceled: true, filePaths: [] } }
      dialog.showOpenDialog = original
      return { canceled: false, filePaths: [folder] }
    }
  }, project)
  await choices.getByRole('button', { name: '文件', exact: true }).click()
  await expect(choices).toBeVisible()
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).projects.length, 0)
  await choices.getByRole('button', { name: '文件', exact: true }).click()
  const projectFiles = fileWorkspace(page)
  await expect(projectFiles).toHaveAccessibleName('project')
  await expect(projectFiles.getByText('选择左侧文件查看内容')).toBeVisible()
  const divider = projectFiles.getByRole('separator', { name: '文件目录 / 文件内容' })
  const width = Number(await divider.getAttribute('aria-valuenow'))
  await divider.press('ArrowRight')
  await expect(divider).toHaveAttribute('aria-valuenow', String(width + 2))
  const filter = projectFiles.getByRole('searchbox', { name: '搜索文件' })
  await filter.fill('main.ts')
  await projectFiles.getByRole('button', { name: '搜索整个项目', exact: true }).click()
  await expect(filter).toHaveValue('?main.ts')
  await projectFiles.getByRole('button', { name: 'src/main.ts', exact: true }).click()
  const crumbs = projectFiles.getByRole('navigation', { name: '文件路径' })
  await expect(crumbs).toContainText('main.ts')
  await crumbs.getByRole('link', { name: 'src', exact: true }).click()
  await expect(projectFiles.getByRole('treeitem', { name: 'src', exact: true })).toHaveAttribute('aria-selected', 'true')
  await filter.fill('main.ts')
  await projectFiles.getByRole('button', { name: 'src/main.ts', exact: true }).click()
  await expect(projectFiles).toHaveAccessibleName('project')
  await shot('project-file')
  await projectFiles.getByRole('treeitem', { name: 'README.md', exact: true }).click()
  await expect(projectFiles.getByRole('region', { name: '文件编辑', exact: true })).toContainText('Workspace tabs')
  await projectFiles.getByRole('button', { name: '引用文件路径', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue(/README\.md/)
  await page.keyboard.press(mod + '+p')
  const projectSearch = page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })
  await expect(projectSearch).toBeFocused()
  const projectTabCount = await workTabs.count()
  await projectSearch.fill('src/main')
  await projectSearch.press(mod + '+p')
  await expect(workTabs).toHaveCount(projectTabCount)
  await expect(projectSearch).toHaveValue('src/main')
  await page.getByRole('button', { name: 'src/main.ts', exact: true }).click()
  await expect(fileWorkspace(page)).toContainText('answer = 43')
  for (const label of ['变更', '历史', '结果', '终端']) {
    await add()
    await choices.getByRole('button', { name: label, exact: true }).click()
    const panel = page.getByRole('tabpanel', { name: label, exact: true })
    if (label === '变更') {
      await changeScope(panel, '会话变更')
      await changedFile(panel, 'src/main.ts').click()
      await expect(panel.getByRole('region', { name: '文件差异', exact: true })).toContainText('answer = 43')
      const panelId = await panel.getAttribute('id')
      await changeScope(panel, '未暂存')
      await expect(panel).toHaveAttribute('id', panelId)
      await changedFile(panel, 'src/main.ts').click()
      await panel.getByRole('button', { name: '暂存整个文件', exact: true }).click()
      await expect(changedFile(panel, 'src/main.ts')).toHaveCount(0)
      await changeScope(panel, '已暂存')
      await changedFile(panel, 'src/main.ts').click()
      await panel.getByRole('button', { name: '取消暂存文件', exact: true }).click()
      await expect(changedFile(panel, 'src/main.ts')).toHaveCount(0)
      await changeScope(panel, '未暂存')
      await expect(changedFile(panel, 'src/main.ts')).toBeVisible()
    } else if (label === '历史') {
      await expect(panel.getByRole('button', { name: /查看提交 .* baseline/ })).toBeVisible()
    } else if (label === '结果') {
      await expect(panel.getByRole('status')).toHaveText('此项目尚无执行记录。')
    } else {
      await expect(panel.locator('.terminal-location')).toHaveText(realpathSync(project))
    }
    await page.getByRole('button', { name: `关闭标签 ${label}`, exact: true }).click()
  }
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 0)
  const otherProject = join(home, 'other-project')
  mkdirSync(otherProject)
  writeFileSync(join(otherProject, 'other.txt'), 'Second project\n')
  await page.evaluate(path => window.desktop.addProject(path), otherProject)
  const projectPicker = page.getByRole('combobox', { name: '项目', exact: true })
  await projectPicker.click()
  await page.getByRole('option', { name: 'other-project', exact: true }).click()
  await choices.getByRole('button', { name: '文件', exact: true }).click()
  await expect(projectFiles.getByRole('treeitem', { name: 'other.txt', exact: true })).toBeVisible()
  await expect(projectFiles.getByRole('treeitem', { name: 'README.md', exact: true })).toHaveCount(0)
  await projectPicker.click()
  await page.getByRole('option', { name: 'project', exact: true }).click()
  await expect(fileWorkspace(page)).toContainText('answer = 43')
  const sessionId = await page.evaluate(async ({ project, command }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '标签页验证'); return s.id }, { project, command })
  await page.getByRole('button', { name: '标签页验证', exact: true }).click()
  for (const label of choiceLabels) { if (label === '任务') await expect(choices.getByRole('button', { name: label, exact: true })).toBeDisabled(); else await expect(choices.getByRole('button', { name: label, exact: true })).toBeEnabled() }
  await shot('launcher-light'); await overflow()
  for (const label of ['变更', '历史', '结果']) {
    await choices.getByRole('button', { name: label, exact: true }).click()
    const panel = page.getByRole('tabpanel', { name: label, exact: true })
    await expect(panel).toBeVisible()
    await page.getByRole('button', { name: `关闭标签 ${label}`, exact: true }).click()
    await reopenAfterLastTab()
    await expect(choices.getByRole('button')).toHaveText(choiceLabels)
  }
  const list = page.getByRole('tablist', { name: '工作区视图', exact: true })
  const search = page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })
  await search.fill('main'); await page.getByRole('button', { name: 'src/main.ts', exact: true }).click()
  const fileId = await fileWorkspace(page).getAttribute('id')
  const file = page.locator('#' + fileId)
  const folderTab = list.locator(`[role="tab"][aria-controls="${fileId}"]`)
  await expect(folderTab).toHaveText('project')
  await expect(file.getByRole('region', { name: '文件编辑', exact: true })).toContainText('answer = 43')
  await file.getByRole('treeitem', { name: 'README.md', exact: true }).click(); await expect(folderTab).toHaveText('project'); await add(); await folderTab.click(); await expect(file.getByRole('region', { name: '文件编辑', exact: true })).toContainText('Workspace tabs'); await file.getByRole('tab', { name: 'src/main.ts', exact: true }).click()
  await file.getByRole('textbox', { name: '代码编辑器', exact: true }).fill('export const unsaved = true\n')
  await add(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '变更', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: '变更', exact: true })).toBeVisible()
  await folderTab.click(); await expect(file.getByRole('textbox', { name: '代码编辑器', exact: true })).toContainText('unsaved')
  await nativeShortcut('W'); await expect(page.locator('.workspace-tab-error')).toContainText('未保存修改'); await expect(file).toBeVisible()
  await file.getByRole('button', { name: '放弃修改', exact: true }).click(); await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改', exact: true }).click()
  await add(); await search.fill('README'); await page.getByRole('button', { name: 'README.md', exact: true }).click()
  await expect(fileWorkspace(page).getByRole('region', { name: '文件编辑', exact: true })).toContainText('Workspace tabs')
  await folderTab.click(); await expect(file.getByRole('region', { name: '文件编辑', exact: true })).toContainText('answer = 43')
  await folderTab.press('End'); await expect(list.getByRole('tab', { name: 'project', exact: true }).last()).toBeFocused()
  await page.getByRole('button', { name: '展开工作区', exact: true }).click(); await expect(page.locator('.conversation-primary')).not.toBeVisible()
  await page.getByRole('button', { name: '还原工作区', exact: true }).click(); await expect(page.locator('.conversation-primary')).toBeVisible()
  await add(); await search.fill(`${base}/one`); await search.press('Enter')
  await expect(list.getByRole('tab', { name: 'Local preview', exact: true })).toBeVisible(); await expect.poll(visible).toBe(1)
  await native("document.getElementById('draft').value='kept'")
  await nativeShortcut('T', true)
  await expect(search).toBeFocused()
  await page.keyboard.press(mod + '+w')
  await list.getByRole('tab', { name: 'Local preview', exact: true }).click()
  await expect.poll(visible).toBe(1)
  await folderTab.click(); await expect.poll(visible).toBe(0)
  await list.getByRole('tab', { name: 'Local preview', exact: true }).click(); await expect.poll(visible).toBe(1); assert.equal(await native("document.getElementById('draft').value"), 'kept')
  await native("document.getElementById('popup').click()"); await expect(list.getByRole('tab', { name: 'Second page', exact: true })).toHaveAttribute('aria-selected', 'true'); await expect.poll(visible).toBe(1)
  // A failed native close retains its tab; a lost successful response is confirmed by browserState.
  await app.evaluate(({ ipcMain }) => {
    const original = ipcMain._invokeHandlers.get('browser:close')
    let calls = 0
    ipcMain.removeHandler('browser:close')
    ipcMain.handle('browser:close', async (event, id) => {
      calls++
      if (calls === 1) throw new Error('BROWSER_CLOSE_RETRY')
      const result = await original(event, id)
      if (calls === 2) throw new Error('BROWSER_CLOSE_RESPONSE_LOST')
      return result
    })
  })
  await page.getByRole('button', { name: '关闭标签 Second page', exact: true }).click()
  await expect(page.locator('.workspace-tab-error')).toContainText('BROWSER_CLOSE_RETRY')
  await expect(list.getByRole('tab', { name: 'Second page', exact: true })).toHaveAttribute('aria-selected', 'true')
  assert.equal((await page.evaluate(() => window.desktop.browserState())).tabs.length, 2)
  await page.getByRole('button', { name: '关闭标签 Second page', exact: true }).click(); await expect.poll(async () => (await page.evaluate(() => window.desktop.browserState())).tabs.length).toBe(1)
  await expect(list.getByRole('tab', { name: 'Second page', exact: true })).toHaveCount(0)
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click(); await expect.poll(visible).toBe(0)
  await page.getByRole('button', { name: '工作区', exact: true }).click(); await expect.poll(visible).toBe(1)
  await add(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '终端', exact: true }).click()
  await expect(page.locator('.terminal-screen:visible .xterm-helper-textarea')).toBeFocused()
  await expect(page.locator('.terminal-toolbar')).toHaveCount(0)
  const terminalId = (await page.evaluate(id => window.desktop.terminals(id), sessionId))[0].id
  await page.keyboard.press('Control+Backquote')
  await expect(page.locator('.session-workspace')).toBeHidden()
  await page.keyboard.press('Control+Backquote')
  await expect(page.locator('.terminal-screen:visible .xterm-helper-textarea')).toBeFocused()
  assert.equal((await page.evaluate(id => window.desktop.terminals(id), sessionId))[0].id, terminalId)
  await page.locator('.terminal-screen:visible .xterm-helper-textarea').focus(); await page.keyboard.type('printf KONA_TAB_TERMINAL'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await page.evaluate(({ sessionId, terminalId }) => window.desktop.readTerminal(sessionId, terminalId), { sessionId, terminalId })).data).toContain('KONA_TAB_TERMINAL')
  await add(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '终端', exact: true }).click()
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).length).toBe(2)
  const secondTerminalId = (await page.evaluate(id => window.desktop.terminals(id), sessionId))[1].id; assert.notEqual(secondTerminalId, terminalId)
  await list.getByRole('tab', { name: '终端', exact: true }).first().click(); await expect(page.locator('.terminal-screen:visible')).toContainText('KONA_TAB_TERMINAL')
  await shot('mixed-tabs-light'); await overflow()
  await add(); await page.emulateMedia({ colorScheme: 'dark' }); await shot('launcher-dark')
  await page.setViewportSize({ width: 390, height: 844 }); await expect(search).toBeVisible(); await overflow(); await shot('launcher-narrow'); for (const label of choiceLabels) await expect(choices.getByRole('button', { name: label, exact: true })).toBeInViewport()
  await folderTab.click(); await expect(file.getByRole('region', { name: '文件编辑', exact: true })).toContainText('answer = 43'); await overflow(); await shot('file-narrow')
  await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light' })
  // Reloading the renderer retains shells and restores each PTY as a separate tab.
  await page.reload()
  await page.getByRole('button', { name: '标签页验证', exact: true }).click()
  await page.locator('.conversation-header').getByRole('button', { name: '终端', exact: true }).click()
  await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(2)
  async function selectTerminal(id) {
    const panel = page.locator(`.terminal-panel[data-terminal-id="${id}"]`)
    const label = await panel.evaluate(element => element.closest('[role="tabpanel"]').getAttribute('aria-labelledby'))
    await page.locator(`#${label}`).click()
  }
  await selectTerminal(terminalId)
  await expect(page.locator('.terminal-screen:visible')).toContainText('KONA_TAB_TERMINAL')
  // Inject transport failure/delay only; creation and shutdown still use the real native PTY backend.
  await app.evaluate(({ ipcMain }) => {
    const original = ipcMain._invokeHandlers.get('runtime:call')
    globalThis.terminalTest = { failClose: false, delayOpen: false, delayClose: false, closing: false, closeCalls: 0 }
    ipcMain.removeHandler('runtime:call')
    ipcMain.handle('runtime:call', async (event, request) => {
      if (request.method === 'terminal.close') globalThis.terminalTest.closeCalls++
      if (request.method === 'terminal.close' && globalThis.terminalTest.delayClose) {
        globalThis.terminalTest.delayClose = false; globalThis.terminalTest.closing = true
        await new Promise(resolve => setTimeout(resolve, 1000))
        globalThis.terminalTest.closing = false
      }
      if (request.method === 'terminal.close' && globalThis.terminalTest.failClose) { globalThis.terminalTest.failClose = false; throw new Error('TERMINAL_CLOSE_RETRY') }
      const result = await original(event, request)
      if (request.method === 'terminal.open' && globalThis.terminalTest.delayOpen) { globalThis.terminalTest.delayOpen = false; await new Promise(resolve => setTimeout(resolve, 1000)) }
      return result
    })
  })
  await page.getByRole('button', { name: '关闭标签 终端', exact: true }).filter({ visible: true }).first().click()
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).filter(item => item.state === 'running').length).toBe(1)
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).find(item => item.id === secondTerminalId).state).toBe('exited')
  assert.equal((await page.evaluate(id => window.desktop.terminals(id), sessionId)).find(item => item.id === terminalId).state, 'running')
  await app.evaluate(() => { globalThis.terminalTest.failClose = true })
  await page.getByRole('button', { name: '关闭标签 终端', exact: true }).click()
  await expect(page.locator('.workspace-tab-error')).toContainText('TERMINAL_CLOSE_RETRY')
  await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(1)
  assert.equal((await page.evaluate(id => window.desktop.terminals(id), sessionId)).find(item => item.id === terminalId).state, 'running')
  await page.getByRole('button', { name: '关闭标签 终端', exact: true }).click()
  await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(0)
  await app.evaluate(() => { globalThis.terminalTest.delayOpen = true })
  await reopenAfterLastTab(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '终端', exact: true }).click()
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).filter(item => item.state === 'running').length).toBe(1)
  await page.getByRole('button', { name: '关闭标签 终端', exact: true }).click()
  await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(0)
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).filter(item => item.state === 'running').length).toBe(0)
  await reopenAfterLastTab()
  const preserved = await list.getByRole('tab').count()
  await page.evaluate(async sessionId => { const prior = (await window.desktop.session(sessionId)).session; const next = await window.desktop.createSession({ projectId: prior.projectId, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(next.id, '第二个会话') }, sessionId)
  await page.getByRole('button', { name: '第二个会话', exact: true }).click(); await expect(list.getByRole('tab')).toHaveCount(1)
  await list.getByRole('tab', { name: '新标签页', exact: true }).press('Delete')
  await reopenAfterLastTab()
  await page.getByRole('button', { name: '标签页验证', exact: true }).click(); await expect(list.getByRole('tab')).toHaveCount(preserved)
  // A close finishing after navigation must never select or focus a tab in the other session.
  for (const failClose of [false, true]) {
    await page.locator('.conversation-header').getByRole('button', { name: '终端', exact: true }).click()
    await expect(page.locator('.terminal-screen:visible .xterm-helper-textarea')).toBeFocused()
    await app.evaluate((_electron, failClose) => { globalThis.terminalTest.delayClose = true; globalThis.terminalTest.failClose = failClose }, failClose)
    await page.getByRole('button', { name: '关闭标签 终端', exact: true }).click()
    await expect.poll(() => app.evaluate(() => globalThis.terminalTest.closing)).toBe(true)
    await page.getByRole('button', { name: '第二个会话', exact: true }).click()
    await expect(list.getByRole('tab', { name: '新标签页', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect.poll(() => app.evaluate(() => globalThis.terminalTest.closing)).toBe(false)
    await expect(list.getByRole('tab')).toHaveCount(1)
    await expect(list.getByRole('tab', { name: '新标签页', exact: true })).toHaveAttribute('aria-selected', 'true')
    await expect(page.locator('.workspace-tab-error')).toHaveCount(0)
    await page.getByRole('button', { name: '标签页验证', exact: true }).click()
    if (failClose) {
      await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(1)
      await expect(page.locator('.workspace-tab-error')).toContainText('TERMINAL_CLOSE_RETRY')
      const closeCalls = await app.evaluate(() => globalThis.terminalTest.closeCalls)
      await page.getByRole('button', { name: '关闭标签 终端', exact: true }).click()
      await expect.poll(() => app.evaluate(() => globalThis.terminalTest.closeCalls)).toBe(closeCalls + 1)
    }
    await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(0)
  }
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['generic add/close tabs and launcher', 'project picker, project tools and file search before creating a session', 'real bounded filename search', 'independent file tabs and dirty close protection', 'keyboard and maximize/restore', 'native webpage retention, popup and resource cleanup', 'browser close failure retains the original tab; lost close response is confirmed by native state', 'two independent real PTYs with output retained and restored as separate tabs', 'closing a tab ends only its bound PTY', 'failed close preserves tab for retry', 'closing during delayed creation leaves no running PTY', 'close completion and failure after session switch preserve the active session and retain scoped errors', 'desktop/dark/narrow without horizontal overflow', 'no Agent message or source file write']
} catch (cause) { report.error = String(cause); console.error(errors); if (page) await shot('failure').catch(() => {}); throw cause }
finally { if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 }).catch(() => {}); await app.close() }; if (vite) await vite.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; await new Promise(resolve => server.close(resolve)); writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: generic workspace tabs, file search, native webpages and terminals, drafts and responsive layouts')
