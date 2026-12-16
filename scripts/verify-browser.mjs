// Real Electron WebContentsView and HTTP pages; no mocked browser responses or model calls.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-browser-ui-'))), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
const requests = [], server = createServer((req, res) => {
  requests.push(req.url)
  if (req.url === '/redirect') { res.writeHead(302, { location: '/two' }); res.end(); return }
  if (req.url === '/slow') return
  if (req.url === '/download') { res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-disposition': 'attachment; filename="test.txt"' }); res.end('download'); return }
  if (req.url === '/favicon.ico') { res.writeHead(204); res.end(); return }
  const second = req.url === '/two'
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'x-frame-options': 'DENY', 'content-security-policy': "frame-ancestors 'none'" })
  res.end(`<!doctype html><html lang="zh-CN"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${second ? '第二页' : '本地项目预览'}</title><style>body{margin:0;font:16px/1.7 system-ui;background:#f5f3ed;color:#293930}main{padding:32px;max-width:650px;margin:auto}small{color:#6c7a70}h1{font-size:34px;line-height:1.3;margin:24px 0}p{color:#58675f}nav{display:flex;gap:16px;flex-wrap:wrap}a{color:#267551}input{box-sizing:border-box;width:100%;padding:12px;border:1px solid #becbc2;border-radius:8px;font:inherit}section{margin-top:28px;padding:20px;background:white;border-radius:14px}</style><main><small>KONA · LOCAL PREVIEW</small><h1>${second ? '继续浏览' : '让想法成为作品。'}</h1><p>在对话旁查看真实网页，预览项目与检查交互。</p><nav><a id="next" href="/two">下一页</a><a id="popup" href="/popup" target="_blank">新标签</a><a id="redirect" href="/redirect">跳转</a></nav><section><label for="draft">页面草稿</label><input id="draft" placeholder="切换工作区后内容仍保留"><p id="count">网页已经加载。</p></section></main><script>window.previewLoaded=true;document.cookie='browserTest=1; SameSite=Lax';</script></html>`)
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const base = `http://127.0.0.1:${server.address().port}`
const fixture = readFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), 'utf8').replaceAll('你好，Kona', `[打开本地预览](${base}/one)`)
writeFileSync(command, fixture); chmodSync(command, 0o755)
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const errors = [], report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron WebContentsView and real local HTTP server (X-Frame-Options DENY); synthetic existing Agent protocol only for Markdown link entry', checks: [] }
const browserState = () => page.evaluate(() => window.desktop.browserState())
const visible = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.filter(view => view.webContents && view.getVisible()).length)
const native = script => app.evaluate(async ({ BrowserWindow }, script) => {
  const view = BrowserWindow.getAllWindows()[0].contentView.children.find(view => view.webContents && view.getVisible())
  if (!view) throw new Error('No visible browser view')
  return view.webContents.executeJavaScript(script, true)
}, script)
const loaded = async url => {
  await expect.poll(async () => { const state = await browserState(); const tab = state.tabs.find(tab => tab.id === state.activeId); return tab?.url === url && !tab.loading && !tab.error }).toBe(true)
  await expect.poll(visible).toBe(1)
}
const shot = async name => {
  await expect.poll(visible).toBe(1)
  const png = await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].capturePage()).toPNG().toString('base64'))
  writeFileSync(join(root, `.verification/browser-${name}.png`), Buffer.from(png, 'base64'))
  const web = await app.evaluate(async ({ BrowserWindow }) => {
    const view = BrowserWindow.getAllWindows()[0].contentView.children.find(view => view.webContents && view.getVisible())
    return { bounds: view.getBounds(), png: (await view.webContents.capturePage()).toPNG().toString('base64') }
  })
  writeFileSync(join(root, `.verification/browser-${name}-page.png`), Buffer.from(web.png, 'base64'))
  writeFileSync(join(root, `.verification/browser-${name}-bounds.json`), JSON.stringify(web.bounds))
}
const resize = async (width, height) => {
  await app.evaluate(({ BrowserWindow }, { width, height }) => BrowserWindow.getAllWindows()[0].setContentSize(width, height), { width, height })
  await page.setViewportSize({ width, height })
}
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await resize(1440, 900); await page.emulateMedia({ colorScheme: 'light' })
  // Native child views need a visible window to exercise focus, painting and clipping.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].show())
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  await page.getByRole('button', { name: '浏览器', exact: true }).click()
  const address = page.getByRole('textbox', { name: '网址', exact: true })
  await address.fill(`${base}/one`); await address.press('Enter'); await loaded(`${base}/one`)
  assert.equal(await native('window.previewLoaded'), true)
  assert.equal(await app.evaluate(async ({ session }, url) => (await session.defaultSession.cookies.get({ url })).length, base), 0, 'website cookies must not enter the application partition')
  assert.deepEqual(await native('({desktop:typeof window.desktop,require:typeof require,process:typeof process})'), { desktop: 'undefined', require: 'undefined', process: 'undefined' })
  await native("document.getElementById('draft').value='保留网页草稿'")
  const toggle = page.locator('.workspace-toggle:visible'), openedToggle = await toggle.boundingBox()
  await toggle.click(); await expect.poll(visible).toBe(0)
  await expect(toggle).toBeFocused()
  assert.deepEqual(await toggle.boundingBox(), openedToggle, 'browser toggle stays fixed at the right edge when closed')
  await toggle.press('Enter'); await expect.poll(visible).toBe(1)
  await expect(toggle).toBeFocused()
  assert.deepEqual(await toggle.boundingBox(), openedToggle, 'browser toggle stays fixed at the right edge when opened')
  assert.equal(await native("document.getElementById('draft').value"), '保留网页草稿')
  await shot('desktop')
  await native("document.getElementById('next').click()"); await loaded(`${base}/two`)
  await expect(address).toHaveValue(`${base}/two`)
  await page.getByRole('button', { name: '网页后退', exact: true }).click(); await loaded(`${base}/one`)
  await page.getByRole('button', { name: '网页前进', exact: true }).click(); await loaded(`${base}/two`)
  const beforeReload = requests.filter(url => url === '/two').length
  await page.getByRole('button', { name: '刷新网页', exact: true }).click()
  await expect.poll(() => requests.filter(url => url === '/two').length).toBeGreaterThan(beforeReload); await loaded(`${base}/two`)
  await native("document.getElementById('redirect').click()"); await loaded(`${base}/two`)
  await native("document.getElementById('popup').click()"); await loaded(`${base}/popup`)
  assert.equal((await browserState()).tabs.length, 2)
  const selected = (await browserState()).activeId
  await native("document.getElementById('draft').value='切换后仍保留'")
  await page.getByRole('button', { name: '新建标签页', exact: true }).click(); await expect.poll(visible).toBe(0)
  await page.getByRole('button', { name: '浏览器', exact: true }).click(); await loaded(`${base}/popup`)
  assert.equal(await native("document.getElementById('draft').value"), '切换后仍保留')
  // Modal content must cover the browser; native views cannot remain above dialogs.
  await page.locator('.navigation-settings .nav-action').click()
  await page.getByRole('dialog', { name: 'Agent', exact: true }).waitFor(); await expect.poll(visible).toBe(0)
  await page.keyboard.press('Escape'); await expect.poll(visible).toBe(1)
  await page.locator('.navigation-footer').getByRole('button', { name: '设置', exact: true }).click()
  await expect(page.getByRole('region', { name: '设置', exact: true })).toBeVisible()
  await expect.poll(visible).toBe(0)
  await page.getByRole('button', { name: '返回应用', exact: true }).click()
  await expect.poll(visible).toBe(1)
  assert.equal(await native("document.getElementById('draft').value"), '切换后仍保留')
  const forbidden = ['file://evil.test/share/a.html', 'javascript:alert(1)', 'https://user:pass@example.com', 'data:text/html,test']
  for (const url of forbidden) assert.equal(await page.evaluate(async ({ id, url }) => { try { await window.desktop.browserNavigate(id, url); return false } catch { return true } }, { id: selected, url }), true)
  assert.equal((await browserState()).tabs.find(tab => tab.id === selected).url, `${base}/popup`)
  assert.equal(await native("Notification.requestPermission()"), 'denied')
  const preferences = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.filter(view => view.webContents).map(view => view.webContents.getLastWebPreferences()))
  for (const value of preferences) { assert.equal(value.sandbox, true); assert.equal(value.contextIsolation, true); assert.equal(value.nodeIntegration, false); assert(!value.preload) }
  await resize(1180, 800); await page.emulateMedia({ colorScheme: 'dark' }); await loaded(`${base}/popup`); await shot('dark')
  await address.focus(); await resize(390, 844); await loaded(`${base}/popup`); await shot('narrow')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  const bounds = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.find(view => view.webContents && view.getVisible()).getBounds())
  const host = await page.locator('.browser-surface').boundingBox()
  assert(Math.abs(bounds.x - host.x) <= 1 && Math.abs(bounds.y - host.y) <= 1 && Math.abs(bounds.width - host.width) <= 1)
  await page.getByRole('button', { name: '引用网页链接', exact: true }).click(); await expect.poll(visible).toBe(0)
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue(new RegExp(base.replaceAll('.', '\\.') + '/popup'))
  await resize(1440, 900); await page.emulateMedia({ colorScheme: 'light' })
  await page.getByRole('button', { name: '浏览器', exact: true }).click(); await loaded(`${base}/popup`)
  await address.fill(`${base}/slow`); await address.press('Enter')
  await page.getByRole('button', { name: '停止加载网页', exact: true }).click()
  await expect.poll(async () => (await browserState()).tabs.find(tab => tab.id === selected).loading).toBe(false)
  await address.fill('http://127.0.0.1:1/fail'); await address.press('Enter')
  await expect(page.locator('.browser-empty[role="alert"]')).toContainText('网页加载失败')
  await expect.poll(visible).toBe(0)
  await page.getByRole('button', { name: '重新加载', exact: true }).click()
  await expect(page.locator('.browser-empty[role="alert"]')).toContainText('网页加载失败')
  await address.fill(`${base}/one`); await address.press('Enter'); await loaded(`${base}/one`)
  await address.fill(`${base}/download`); await address.press('Enter')
  await expect(page.locator('.browser-empty[role="alert"]')).toContainText('系统浏览器')
  await address.fill(`${base}/one`); await address.press('Enter'); await loaded(`${base}/one`)
  // Validate the message link route using the app's existing protocol fixture.
  const sessionId = await page.evaluate(async ({ project, command }) => {
    await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project)
    const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '浏览器链接验证'); return s.id
  }, { project, command })
  await page.getByRole('button', { name: '浏览器链接验证', exact: true }).click()
  const input = page.getByRole('textbox', { name: '消息', exact: true }); await input.fill('打开网页'); await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, sessionId)).toBe('idle')
  const count = (await browserState()).tabs.length
  await page.getByRole('link', { name: '打开本地预览', exact: true }).click(); await loaded(`${base}/one`)
  assert.equal((await browserState()).tabs.length, count + 1)
  await page.locator('.navigation .task-nav').click(); await expect.poll(visible).toBe(0)
  await page.getByRole('button', { name: '浏览器链接验证', exact: true }).click(); await loaded(`${base}/one`)
  await page.getByRole('button', { name: '新建标签页', exact: true }).click(); await page.getByRole('button', { name: '浏览器', exact: true }).click(); await loaded(`${base}/one`)
  const all = await browserState()
  for (const tab of all.tabs) await page.evaluate(id => window.desktop.browserClose(id), tab.id)
  assert.equal((await browserState()).tabs.length, 0); await expect.poll(visible).toBe(0)
  assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].contentView.children.filter(view => view.webContents).length), 0)
  assert.deepEqual(errors, []); report.passed = true
  report.checks = ['real navigation despite iframe-denial headers', 'history, reload, redirects and target=_blank tabs', 'remote pages have no native bridge/Node/preload or application cookies', 'permission denial and protocol/credential rejection', 'native view bounds follow desktop/dark/narrow', 'workspace/modal/task-view hide and restore preserve page state', 'quote URL into draft', 'stop and failure/retry/recovery', 'downloads blocked with explicit system browser alternative', 'Markdown links open in app', 'tab close destroys native webContents']
} catch (error) { report.error = String(error); throw error }
finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  writeFileSync(join(root, '.verification/browser.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: real embedded browser, navigation, isolation, lifecycle, message links and desktop/dark/narrow.')
