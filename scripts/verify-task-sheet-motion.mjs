import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-sheet-motion-')), project = join(home, 'project')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true })
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }
delete env.ELECTRON_RUN_AS_NODE
const report = { evidence: 'real Electron, preload and service; no Agent or model request', passed: false, cases: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000)
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  await page.evaluate(path => window.desktop.addProject(path), project)
  await page.locator('.navigation').getByRole('button', { name: '任务', exact: true }).click()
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
          const element = document.querySelector('.task-sheet[role="dialog"]')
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
    const sheet = page.getByRole('dialog', { name: '新建任务', exact: true })
    await expect(sheet).toBeVisible()
    const frames = await page.evaluate(async () => { await window.konaSheetSampling; return window.konaSheetFrames })
    report.cases.push({ name, frames })
    assert(frames.length > 2, 'must capture entrance frames')
    const settled = frames.at(-1)
    assert(Math.abs(settled.x + settled.width - width) < 2, 'drawer settles at the right edge')
    for (const frame of frames) {
      assert(Math.abs(frame.y) < 2, `right drawer must not jump vertically: ${JSON.stringify(frame)}`)
      assert(frame.x >= settled.x - 2 && frame.x <= settled.x + 18, `drawer must stay on its entrance axis: ${JSON.stringify(frame)}`)
      assert(Math.abs(frame.width - settled.width) < 2 && Math.abs(frame.height - settled.height) < 2, 'drawer dimensions must remain stable')
    }
    if (motion === 'reduce') assert(frames.every(frame => frame.duration === '0s' || frame.animation === 'none'))
    else assert(frames.some(frame => frame.duration !== '0s' && frame.animation !== 'none'), 'normal motion stays enabled')
    await sheet.getByRole('textbox', { name: '目标与验收要求', exact: true }).fill('检查弹窗位置')
    await expect(sheet.getByRole('textbox', { name: '目标与验收要求', exact: true })).toHaveValue('检查弹窗位置')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await page.screenshot({ path: join(root, `.verification/task-sheet-${name}.png`), animations: 'disabled' })
    await page.keyboard.press('Escape')
    await expect(sheet).toBeHidden()
  }
  assert.equal(await page.evaluate(async () => (await window.desktop.snapshot()).tasks.length), 0)
  report.passed = true
} catch (cause) {
  report.error = String(cause)
  if (page) await page.screenshot({ path: join(root, '.verification/task-sheet-failure.png') }).catch(() => {})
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
console.log('PASS: task sheet entrance frames, stable geometry, desktop/dark/narrow/reduced-motion and editing; no Agent request.')
