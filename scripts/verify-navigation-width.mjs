// Real Electron/preload/backend; layout-only checks, no Agent/model request.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url), root = process.cwd(), home = mkdtempSync(join(tmpdir(), 'kona-nav-width-'))
const project = join(home, 'Kona'); mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
const env = { ...process.env, KONA_HOME: home, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const errors = [], report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron/preload/backend; layout only, no Agent/model request', checks: [] }
const shot = name => page.screenshot({ path: join(root, `.verification/navigation-width-${name}.png`), animations: 'disabled', scale: 'css' })
const stored = () => page.evaluate(() => Number(localStorage.getItem('kona.layout.navigationWidth')))
const width = () => page.locator('.navigation').evaluate(element => element.getBoundingClientRect().width)
async function resize(width) { await page.setViewportSize({ width, height: 900 }); await expect.poll(() => page.evaluate(() => innerWidth)).toBe(width) }
async function geometry() {
  const boxes = await page.evaluate(() => {
    const box = selector => { const r = document.querySelector(selector)?.getBoundingClientRect(); return r && { x: r.x, y: r.y, width: r.width, right: r.right, bottom: r.bottom } }
    return { nav: box('.navigation'), chat: box('.conversation-primary'), workspace: box('.session-workspace'), footer: box('.agent-status-bar'), width: innerWidth, height: innerHeight, overflow: document.documentElement.scrollWidth > innerWidth }
  })
  assert.equal(boxes.overflow, false); assert.equal(boxes.footer.width, boxes.width); assert.equal(boxes.footer.bottom, boxes.height)
  if (boxes.width > 1050) { assert(boxes.nav.width >= 232 && boxes.nav.width <= 420); assert(boxes.chat.width >= 350); assert(boxes.workspace.width >= 310); assert(boxes.nav.right <= boxes.chat.x + 1); assert.equal(boxes.nav.bottom, boxes.footer.y) }
}
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message)); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')).pid
  await page.evaluate(path => window.desktop.addProject(path), project)
  await resize(1440)
  const handle = page.getByRole('separator', { name: '侧边栏宽度', exact: true }), input = page.getByRole('textbox', { name: '消息', exact: true })
  await expect(input).toBeEnabled(); await input.fill('调整侧栏时保留这段草稿。'); await expect(handle).toBeVisible(); assert.equal(await width(), 232)
  const box = await handle.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + 300); await page.mouse.down(); await page.mouse.move(box.x + box.width / 2 + 120, box.y + 300, { steps: 10 }); await page.mouse.up()
  await expect.poll(width).toBe(352); await expect.poll(stored).toBe(352); await expect(input).toHaveValue('调整侧栏时保留这段草稿。'); await geometry(); await shot('desktop')
  const edge = await handle.evaluate(element => ({ line: element.getBoundingClientRect().left + parseFloat(getComputedStyle(element, '::after').left), edge: element.parentElement.getBoundingClientRect().right - 1 }))
  assert.equal(edge.line, edge.edge, 'hover line paints over the existing sidebar boundary')
  await handle.focus(); await handle.press('ArrowLeft'); await expect.poll(width).toBe(344); await handle.press('Shift+ArrowRight'); await expect.poll(width).toBe(376)
  await handle.press('Home'); await expect.poll(width).toBe(232); await handle.press('End'); await expect.poll(width).toBe(420)
  await expect(handle).toHaveAttribute('aria-valuenow', '420'); await expect(handle).toHaveAttribute('aria-valuetext', '420 像素')
  await resize(1100); await expect.poll(width).toBe(380); assert.equal(await stored(), 420); await geometry()
  await resize(1051); await expect.poll(width).toBe(331); assert.equal(await stored(), 420); await geometry()
  await resize(390); await expect(handle).toHaveCount(0); await expect(page.locator('.navigation')).not.toBeVisible(); await expect(input).toHaveValue('调整侧栏时保留这段草稿。'); await geometry(); await shot('narrow')
  await resize(1440); await expect.poll(width).toBe(420); await geometry()
  await page.getByRole('button', { name: '收起会话导航', exact: true }).click(); await expect(handle).toHaveCount(0)
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click(); await expect.poll(width).toBe(420)
  const cancelBox = await handle.boundingBox()
  await page.mouse.move(cancelBox.x + cancelBox.width / 2, cancelBox.y + 250); await page.mouse.down(); await page.mouse.move(cancelBox.x - 90, cancelBox.y + 250); await page.keyboard.press('Escape'); await page.mouse.up(); await expect.poll(width).toBe(420)
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' }); await handle.focus(); await shot('dark'); await geometry()
  await page.reload(); await expect.poll(width).toBe(420)
  await handle.dblclick(); await expect.poll(width).toBe(232); await expect.poll(stored).toBe(232)
  await handle.press('End'); await expect.poll(width).toBe(420)
  await page.getByRole('button', { name: '设置', exact: true }).click(); await expect(handle).toHaveCount(0)
  await page.getByRole('navigation', { name: '设置分类' }).getByRole('button', { name: '工作区', exact: true }).click()
  await page.getByRole('button', { name: '恢复默认布局', exact: true }).click(); await page.getByRole('button', { name: '返回工作台', exact: true }).click()
  await expect.poll(width).toBe(232); await expect.poll(stored).toBe(232); await geometry()
  await page.evaluate(() => localStorage.setItem('kona.layout.navigationWidth', 'NaN')); await page.reload(); await expect.poll(width).toBe(232)
  assert.deepEqual(errors, [])
  report.passed = true; report.checks = ['pointer drag grows sidebar and preserves draft', 'keyboard arrows/Shift/Home/End and accessible pixel values', '232–420px limits preserve readable workspace', 'smaller window clamps without overwriting saved width', 'narrow drawer/collapse/reopen preserve desktop preference', 'Escape cancels active drag', 'reload restores width', 'double-click and settings reset restore 232px', 'invalid saved width safely defaults', 'single boundary and full-width status bar; light/dark/narrow screenshots']
} catch (error) { report.error = String(error); if (page) await shot('failure').catch(() => {}); throw error }
finally { if (app) await app.close(); if (!pid) { try { pid = JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')).pid } catch {} }; if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; writeFileSync(join(root, '.verification/navigation-width.json'), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: sidebar drag/keyboard/reset, persistence, responsive bounds, drafts and light/dark/narrow layouts')
