// Real Electron/preload/backend/Git. Agent output is an explicitly synthetic UI fixture.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { openWorkspace } from './workspace-ui.mjs'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-three-column-'))), project = join(home, 'Kona'), command = join(home, 'claude-fixture')
mkdirSync(join(project, 'src'), { recursive: true }); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
git(['init', '-qb', 'main'])
writeFileSync(join(project, 'src/layout.ts'), 'export const columns = 2\n')
git(['add', '.']); git(['commit', '-qm', 'baseline'])
writeFileSync(join(project, 'src/layout.ts'), 'export const columns = 3\n')
writeFileSync(join(project, 'README.md'), '# Kona\n\n会话、对话与工作区。\n')
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron/preload/backend/Git; synthetic CLI response, no cloud model', checks: [] }, errors = []
const shot = name => page.screenshot({ path: join(root, `.verification/three-column-${name}.png`), animations: 'disabled', scale: 'css' })
const overflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
async function verifyToggle(name) {
  const compact = await page.evaluate(() => matchMedia('(max-width: 767px)').matches)
  await expect(page.locator('.workspace')).toHaveAttribute('data-layout', compact ? 'mobile' : 'desktop')
  const toggle = page.locator('.workspace-toggle:visible')
  await expect(toggle).toHaveCSS('width', compact ? '44px' : '36px')
  await expect(toggle).toHaveCount(1)
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  const opened = await toggle.boundingBox(), icon = await toggle.locator('svg').evaluate(element => element.outerHTML)
  assert.equal(await page.evaluate(() => innerWidth) - opened.x - opened.width, 12, 'toggle stays at the window right edge')
  await toggle.click()
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await expect(toggle).toBeFocused()
  const closed = await toggle.boundingBox()
  assert.deepEqual(closed, opened, 'opening and closing must keep the toggle in the same position')
  assert.equal(await toggle.locator('svg').evaluate(element => element.outerHTML), icon)
  await overflow(); await shot(`${name}-closed`)
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(toggle).toBeFocused()
  await toggle.press('Space')
  await expect(toggle).toHaveAttribute('aria-expanded', 'false')
  await toggle.press('Enter')
  await expect(toggle).toHaveAttribute('aria-expanded', 'true')
  await expect(toggle).toBeFocused()
  await overflow()
}
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await page.setViewportSize({ width: 1440, height: 900 }); await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  await page.evaluate(async ({ project, command }) => { await window.desktop.configureAgent('claude', command); await window.desktop.addProject(project) }, { project, command })
  await expect(page.locator('.workspace-new-tab:visible')).toBeVisible()
  await expect(page.getByRole('textbox', { name: '搜索文件或输入 URL', exact: true })).toBeVisible()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toBeVisible()
  assert.equal((await page.evaluate(() => window.desktop.snapshot())).sessions.length, 0, 'empty right column must not create sessions')
  await verifyToggle('new')
  await shot('new')
  const session = await page.evaluate(async () => {
    const snapshot = await window.desktop.snapshot(), project = snapshot.projects[0]
    const session = await window.desktop.createSession({ projectId: project.id, agentId: 'claude', historyMode: 'local' })
    await window.desktop.rename(session.id, '整理三栏工作区'); return session
  })
  await page.getByRole('button', { name: '整理三栏工作区', exact: true }).click()
  await expect(page.getByRole('tab', { name: '新标签页', exact: true })).toHaveAttribute('aria-selected', 'true')
  const input = page.getByRole('textbox', { name: '消息', exact: true })
  await input.fill('把会话、对话和文件整理为三栏，方便边聊边查看改动。')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await page.getByRole('button', { name: '允许此次操作', exact: true }).waitFor()
  await page.getByRole('button', { name: '等待确认', exact: true }).click()
  await expect(page.locator('.session-workspace')).toBeVisible()
  await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, session.id)).toBe('idle')
  await input.fill('继续核对窄屏布局，保留这段草稿。')
  const panel = await openWorkspace(page, '提交')
  await panel.getByRole('button', { name: '未暂存 src/layout.ts', exact: true }).click()
  await expect(panel.getByRole('region', { name: '提交差异', exact: true })).toContainText('+export const columns = 3')
  const geometry = async () => {
    const nav = await page.locator('.navigation').boundingBox(), chat = await page.locator('.conversation-primary').boundingBox(), dock = await page.locator('.session-workspace').boundingBox()
    assert(nav && chat && dock)
    assert(nav.x + nav.width <= chat.x + 1 && chat.x + chat.width <= dock.x + 1)
    assert.equal(chat.y, dock.y, 'conversation and workspace both start at the top')
    assert(chat.width >= 350 && dock.width >= 310, 'both columns retain a readable minimum width')
    await overflow()
  }
  await geometry(); await verifyToggle('desktop'); await shot('desktop')
  const handle = page.getByRole('separator', { name: '对话工作区 / 任务与文件工作区', exact: true })
  const before = Number(await handle.getAttribute('aria-valuenow'))
  await handle.press('ArrowLeft')
  await expect.poll(async () => Number(await handle.getAttribute('aria-valuenow'))).toBeLessThan(before)
  const box = await handle.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await page.mouse.down(); await page.mouse.move(box.x - 35, box.y + box.height / 2); await page.mouse.up()
  const saved = await page.evaluate(() => localStorage.getItem('kona.layout.split'))
  assert(saved && Number(saved) < before)
  await page.getByRole('button', { name: '收起会话导航', exact: true }).click()
  await expect(page.locator('.navigation')).toBeVisible()
  assert.equal((await page.locator('.navigation').boundingBox()).width, 64)
  await expect(input).toHaveValue('继续核对窄屏布局，保留这段草稿。')
  await page.getByRole('button', { name: '展开会话导航', exact: true }).click()
  await geometry()
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'dark' })
  await geometry(); await verifyToggle('dark'); await shot('dark')
  await page.setViewportSize({ width: 900, height: 800 })
  await expect(page.locator('.navigation')).not.toBeVisible(); await expect(input).toBeVisible(); await expect(panel).toBeVisible(); await verifyToggle('tablet'); await overflow(); await shot('tablet')
  await page.getByRole('tab', { name: '提交', exact: true }).focus()
  await page.setViewportSize({ width: 390, height: 844 })
  await expect(panel).toBeVisible(); await expect(input).not.toBeVisible(); await verifyToggle('narrow'); await overflow(); await shot('narrow-workspace')
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await expect(input).toHaveValue('继续核对窄屏布局，保留这段草稿。'); await expect(input).toBeVisible()
  await overflow(); await shot('narrow-chat')
  await page.getByRole('button', { name: '打开会话导航', exact: true }).click()
  await page.getByRole('dialog', { name: '会话', exact: true }).getByRole('button', { name: '整理三栏工作区', exact: true }).click()
  await expect(input).toBeVisible()
  await page.setViewportSize({ width: 1440, height: 900 })
  await expect(panel).toBeVisible(); await geometry()
  await expect(input).toHaveValue('继续核对窄屏布局，保留这段草稿。')
  await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.reload()
  await expect(page.locator('.session-workspace:visible')).toHaveCount(0)
  await page.getByRole('button', { name: '工作区', exact: true }).click()
  await expect(page.locator('.session-workspace')).toBeVisible()
  assert.equal(await page.evaluate(() => localStorage.getItem('kona.layout.split')), saved)
  assert.deepEqual(errors, [])
  report.passed = true
  report.checks = ['three columns by default, including empty conversation', 'independent full-height conversation and workspace', 'workspace toggle retains right edge position and icon when open/closed, with keyboard focus and Enter/Space operation', 'desktop approval keeps workspace visible', 'keyboard and pointer resizing with saved preference', 'navigation collapse/reopen', 'no draft loss', 'tablet and narrow layouts', 'desktop workspace preference survives narrow close', 'manual close persists after reload', 'desktop/dark/narrow screenshots']
} catch (error) { report.error = String(error); throw error }
finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  writeFileSync(join(root, '.verification/three-column.json'), JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true })
}
console.log('PASS: three-column layout, resize/collapse persistence, drafts, desktop/dark/tablet/narrow; synthetic CLI output only.')
