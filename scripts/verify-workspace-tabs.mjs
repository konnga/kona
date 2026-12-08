// Real Electron, bounded file search, native browser and PTY. No Agent/model messages.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { createServer as createViteServer } from 'vite'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { openWorkspace } from './workspace-ui.mjs'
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
const report = { date: new Date().toISOString(), passed: false, checks: [] }
const shot = name => page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), animations: 'disabled' })
const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.filter(view => view.webContents && view.getVisible()).length)
const native = script => app.evaluate(async ({ BrowserWindow }, script) => BrowserWindow.getAllWindows()[0].contentView.children.find(view => view.webContents && view.getVisible()).webContents.executeJavaScript(script, true), script)
const overflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
const add = async () => { await page.getByRole('button', { name: '新建标签页', exact: true }).click(); await expect(page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeFocused() }
try {
  if (process.env.KONA_VERIFY_DEV === '1') { vite = await createViteServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await vite.listen(); env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${vite.httpServer.address().port}/` }
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.setContentSize(1440, 960); window.show() })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }).catch(() => 0), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  // Browsing is available before a session; choosing content must not create an Agent session.
  await expect(page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeVisible()
  const choices = page.locator('.workspace-launcher-actions:visible')
  const choiceLabels = ['终端', '文件', '改动', '网页', '提交', '历史', '结果', '任务']
  await expect(choices.getByRole('button')).toHaveText(choiceLabels)
  for (const label of choiceLabels) { if (label === '网页') await expect(choices.getByRole('button', { name: label, exact: true })).toBeEnabled(); else await expect(choices.getByRole('button', { name: label, exact: true })).toBeDisabled() }
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 0)
  const sessionId = await page.evaluate(async ({ project, command }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '标签页验证'); return s.id }, { project, command })
  await page.getByRole('button', { name: '标签页验证', exact: true }).click()
  for (const label of choiceLabels) { if (label === '任务') await expect(choices.getByRole('button', { name: label, exact: true })).toBeDisabled(); else await expect(choices.getByRole('button', { name: label, exact: true })).toBeEnabled() }
  await shot('launcher-light'); await overflow()
  for (const label of ['提交', '历史', '结果']) {
    await choices.getByRole('button', { name: label, exact: true }).click()
    await expect(page.getByRole('tabpanel', { name: label, exact: true })).toBeVisible()
    await page.getByRole('button', { name: `关闭标签 ${label}`, exact: true }).click()
    await expect(choices.getByRole('button')).toHaveText(choiceLabels)
  }
  const list = page.getByRole('tablist', { name: '工作区视图', exact: true })
  const search = page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })
  await search.fill('main'); await page.getByRole('button', { name: 'src/main.ts', exact: true }).click()
  const file = page.locator('#' + await page.getByRole('tabpanel', { name: 'main.ts', exact: true }).getAttribute('id'))
  await expect(file.getByRole('region', { name: '文件预览', exact: true })).toContainText('answer = 43')
  await file.getByRole('treeitem', { name: 'README.md', exact: true }).click(); await add(); await list.getByRole('tab', { name: 'README.md', exact: true }).click(); await expect(file.getByRole('region', { name: '文件预览', exact: true })).toContainText('Workspace tabs'); await file.getByRole('tab', { name: 'src/main.ts', exact: true }).click()
  await file.getByRole('button', { name: '编辑', exact: true }).click(); await file.getByRole('textbox', { name: '代码编辑器', exact: true }).fill('export const unsaved = true\n')
  await add(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '改动', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: '改动', exact: true })).toBeVisible()
  await list.getByRole('tab', { name: 'main.ts', exact: true }).click(); await expect(file.getByRole('textbox', { name: '代码编辑器', exact: true })).toContainText('unsaved')
  await page.getByRole('button', { name: '关闭标签 main.ts', exact: true }).click(); await expect(page.locator('.workspace-tab-error')).toContainText('未保存修改'); await expect(file).toBeVisible()
  await file.getByRole('button', { name: '放弃修改', exact: true }).click(); await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改', exact: true }).click()
  await add(); await search.fill('README'); await page.getByRole('button', { name: 'README.md', exact: true }).click()
  await expect(page.getByRole('tabpanel', { name: 'README.md', exact: true }).getByRole('region', { name: '文件预览', exact: true })).toContainText('Workspace tabs')
  await list.getByRole('tab', { name: 'main.ts', exact: true }).click(); await expect(file.getByRole('region', { name: '文件预览', exact: true })).toContainText('answer = 43')
  await list.getByRole('tab', { name: 'main.ts', exact: true }).press('End'); await expect(list.getByRole('tab', { name: 'README.md', exact: true })).toBeFocused()
  await page.getByRole('button', { name: '展开工作区', exact: true }).click(); await expect(page.locator('.conversation-primary')).not.toBeVisible()
  await page.getByRole('button', { name: '还原工作区', exact: true }).click(); await expect(page.locator('.conversation-primary')).toBeVisible()
  await add(); await search.fill(`${base}/one`); await search.press('Enter')
  await expect(list.getByRole('tab', { name: 'Local preview', exact: true })).toBeVisible(); await expect.poll(visible).toBe(1)
  await native("document.getElementById('draft').value='kept'")
  await list.getByRole('tab', { name: 'main.ts', exact: true }).click(); await expect.poll(visible).toBe(0)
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
  await page.locator('.terminal-screen:visible .xterm-helper-textarea').focus(); await page.keyboard.type('printf KONA_TAB_TERMINAL'); await page.keyboard.press('Enter')
  await expect.poll(async () => (await page.evaluate(({ sessionId, terminalId }) => window.desktop.readTerminal(sessionId, terminalId), { sessionId, terminalId })).data).toContain('KONA_TAB_TERMINAL')
  await add(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '终端', exact: true }).click()
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).length).toBe(2)
  const secondTerminalId = (await page.evaluate(id => window.desktop.terminals(id), sessionId))[1].id; assert.notEqual(secondTerminalId, terminalId)
  await list.getByRole('tab', { name: '终端', exact: true }).first().click(); await expect(page.locator('.terminal-screen:visible')).toContainText('KONA_TAB_TERMINAL')
  await shot('mixed-tabs-light'); await overflow()
  await add(); await page.emulateMedia({ colorScheme: 'dark' }); await shot('launcher-dark')
  await page.setViewportSize({ width: 390, height: 844 }); await expect(search).toBeVisible(); await overflow(); await shot('launcher-narrow'); for (const label of choiceLabels) await expect(choices.getByRole('button', { name: label, exact: true })).toBeInViewport()
  await list.getByRole('tab', { name: 'main.ts', exact: true }).click(); await expect(file.getByRole('region', { name: '文件预览', exact: true })).toContainText('answer = 43'); await overflow(); await shot('file-narrow')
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
  await add(); await page.locator('.workspace-launcher-actions').getByRole('button', { name: '终端', exact: true }).click()
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).filter(item => item.state === 'running').length).toBe(1)
  await page.getByRole('button', { name: '关闭标签 终端', exact: true }).click()
  await expect(list.getByRole('tab', { name: '终端', exact: true })).toHaveCount(0)
  await expect.poll(async () => (await page.evaluate(id => window.desktop.terminals(id), sessionId)).filter(item => item.state === 'running').length).toBe(0)
  const preserved = await list.getByRole('tab').count()
  await page.evaluate(async sessionId => { const prior = (await window.desktop.session(sessionId)).session; const next = await window.desktop.createSession({ projectId: prior.projectId, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(next.id, '第二个会话') }, sessionId)
  await page.getByRole('button', { name: '第二个会话', exact: true }).click(); await expect(list.getByRole('tab')).toHaveCount(1)
  await list.getByRole('tab', { name: '新标签页', exact: true }).press('Delete'); await expect(list.getByRole('tab')).toHaveCount(1); await expect(list.getByRole('tab', { name: '新标签页', exact: true })).toBeFocused()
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
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['generic add/close tabs and launcher', 'real bounded filename search', 'independent file tabs and dirty close protection', 'keyboard and maximize/restore', 'native webpage retention, popup and resource cleanup', 'browser close failure retains the original tab; lost close response is confirmed by native state', 'two independent real PTYs with output retained and restored as separate tabs', 'closing a tab ends only its bound PTY', 'failed close preserves tab for retry', 'closing during delayed creation leaves no running PTY', 'close completion and failure after session switch preserve the active session and retain scoped errors', 'desktop/dark/narrow without horizontal overflow', 'no Agent message or source file write']
} catch (cause) { report.error = String(cause); console.error(errors); if (page) await shot('failure').catch(() => {}); throw cause }
finally { if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 }).catch(() => {}); await app.close() }; if (vite) await vite.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; await new Promise(resolve => server.close(resolve)); writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: generic workspace tabs, file search, native webpages and terminals, drafts and responsive layouts')
