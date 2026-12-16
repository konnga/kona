// Real Electron window/preload/service and UI interactions; no Agent or model request.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-titlebar-')))
const env = { ...process.env, KONA_HOME: home, KONA_TEST_MODE: '1' }
delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-titlebar' : 'titlebar'
const report = { date: new Date().toISOString(), platform: process.platform, packaged: Boolean(process.env.KONA_EXECUTABLE), passed: false, checks: [] }
mkdirSync(join(root, '.verification'), { recursive: true })
let app, page, pid
const errors = []
const region = locator => locator.evaluate(element => getComputedStyle(element).getPropertyValue('-webkit-app-region'))
async function resize(width, height) {
  await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setSize(size.width, size.height), { width, height })
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width)
}
async function screenshot(name) {
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), scale: 'css', animations: 'disabled' })
}
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000)
  page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')).pid
  const project = join(home, 'project'); mkdirSync(project)
  await page.evaluate(path => window.desktop.addProject(path), project)
  report.window = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    const preferences = window.webContents.getLastWebPreferences()
    return { bounds: window.getBounds(), content: window.getContentBounds(), controls: process.platform === 'darwin' ? window.getWindowButtonPosition() : null,
      contextIsolation: preferences.contextIsolation, sandbox: preferences.sandbox, nodeIntegration: preferences.nodeIntegration }
  })
  assert.equal(report.window.contextIsolation, true); assert.equal(report.window.sandbox, true); assert.equal(report.window.nodeIntegration, false)
  if (process.platform === 'darwin') {
    assert.deepEqual(report.window.controls, { x: 16, y: 20 })
    assert.equal(report.window.content.y, report.window.bounds.y)
    assert.equal(report.window.content.height, report.window.bounds.height)
    assert.equal(await page.evaluate(() => document.documentElement.dataset.windowChrome), 'macos')
    assert((await page.locator('.navigation-collapse').boundingBox()).x >= 90)
    assert((await page.locator('.navigation-brand-identity').boundingBox()).y >= 44)
    assert.equal(await region(page.locator('.navigation-brand')), 'drag')
    assert.equal(await region(page.locator('.conversation-header')), 'drag')
    assert.equal(await region(page.locator('.conversation-header .mobile-only')), 'no-drag')
    report.checks.push('native macOS controls retained; content fills window without native title strip; sandbox retained; draggable headers exclude buttons')
  } else {
    assert.equal(await page.evaluate(() => document.documentElement.dataset.windowChrome), undefined)
    report.checks.push('other platforms retain their native window chrome without macOS spacing')
  }
  await resize(1180, 800)
  await screenshot('light')
  await page.locator('.navigation').getByRole('button', { name: '切换外观', exact: true }).click()
  await screenshot('dark')
  await page.locator('.navigation').getByRole('button', { name: '总览', exact: true }).click()
  if (process.platform === 'darwin') {
    assert.equal(await region(page.locator('.overview-heading')), 'drag')
    assert.equal(await region(page.locator('.overview-heading').getByRole('button', { name: '新会话', exact: true })), 'no-drag')
  }
  await screenshot('overview')
  await page.locator('.navigation').getByRole('button', { name: '任务', exact: true }).click()
  if (process.platform === 'darwin') assert.equal(await region(page.locator('.task-heading')), 'drag')
  await screenshot('tasks')
  await resize(390, 844)
  await screenshot('tasks-narrow')
  if (process.platform === 'darwin') assert((await page.locator('.task-heading').boundingBox()).y >= 50)
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  const navigation = page.getByRole('dialog', { name: '会话', exact: true })
  await expect(navigation).toBeVisible()
  if (process.platform === 'darwin') assert((await navigation.locator('.au-sheet-title').boundingBox()).y >= 50)
  await screenshot('navigation-narrow')
  await navigation.getByRole('button', { name: '总览', exact: true }).click()
  await expect(navigation).toBeHidden()
  if (process.platform === 'darwin') assert((await page.locator('.overview-heading').boundingBox()).y >= 50)
  await screenshot('overview-narrow')
  await page.getByRole('button', { name: '新会话', exact: true }).click()
  if (process.platform === 'darwin') assert((await page.getByRole('button', { name: '打开会话导航', exact: true }).boundingBox()).y >= 50)
  await screenshot('conversation-narrow')
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await navigation.getByRole('button', { name: 'Agent', exact: true }).click()
  const settings = page.getByRole('dialog', { name: 'Agent', exact: true })
  await expect(settings).toBeVisible()
  if (process.platform === 'darwin') assert((await settings.locator('.au-sheet-title').boundingBox()).y >= 50)
  await screenshot('settings-narrow')
  await settings.getByRole('button', { name: '关闭', exact: true }).click()
  await expect(settings).toBeHidden()
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await navigation.getByRole('button', { name: '任务', exact: true }).click()
  await page.getByRole('button', { name: '角色与模板', exact: true }).click()
  const library = page.getByRole('dialog', { name: '角色与模板', exact: true })
  await expect(library).toBeVisible()
  if (process.platform === 'darwin') assert((await library.locator('.au-sheet-title').boundingBox()).y >= 50)
  await screenshot('library-narrow')
  await library.locator('.au-sheet-header').getByRole('button', { name: '关闭', exact: true }).click()
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await navigation.getByRole('button', { name: /新会话/ }).click()
  await page.getByRole('button', { name: '会话设置', exact: true }).click()
  const options = page.getByRole('dialog', { name: '会话设置', exact: true })
  assert.equal(await options.locator('.au-sheet-header').evaluate(element => getComputedStyle(element).paddingTop), '12px')
  await screenshot('options-narrow')
  await options.getByRole('button', { name: '完成', exact: true }).click()
  await resize(1180, 800)
  await page.locator('.navigation').getByRole('button', { name: '切换外观', exact: true }).click()
  await app.evaluate(({ BrowserWindow }) => { const window = BrowserWindow.getAllWindows()[0]; window.show(); window.minimize() })
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(true)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].restore())
  await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isMinimized())).toBe(false)
  report.checks.push('desktop/light/dark and actual 390px window resize; conversation/overview/tasks and lateral sheets avoid controls; bottom sheet keeps normal spacing', 'header actions and sheet close/navigation work; native minimize/restore works')
  assert.deepEqual(errors, [])
  if (process.env.KONA_TITLEBAR_INTERACTIVE === '1') {
    await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].focus())
    await page.evaluate(() => {
      window.__titlebarMouse = []
      document.addEventListener('mousedown', event => window.__titlebarMouse.push({ x: event.clientX, y: event.clientY, target: event.target.className }), true)
    })
    const before = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    console.log(`READY: visible isolated window, pid=${app.process().pid}, bounds=${JSON.stringify(before)}; press Enter to finish`)
    await new Promise(resolve => { process.stdin.resume(); process.stdin.once('data', resolve) })
    process.stdin.pause()
    const after = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getBounds())
    report.nativeInteraction = { before, after, moved: before.x !== after.x || before.y !== after.y, mouse: await page.evaluate(() => window.__titlebarMouse) }
    console.log(JSON.stringify(report.nativeInteraction))
  }
  report.passed = true
  console.log(`PASS: ${prefix} native window and UI checks; no Agent/model request`)
} catch (error) {
  report.error = String(error)
  if (page) await page.screenshot({ path: join(root, `.verification/${prefix}-failure.png`) }).catch(() => {})
  throw error
} finally {
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2) + '\n')
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  if (pid) await expect.poll(() => { try { process.kill(pid, 0); return true } catch { return false } }, { timeout: 15000 }).toBe(false)
  rmSync(home, { recursive: true, force: true })
}
