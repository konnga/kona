import { openWorkspace } from './workspace-ui.mjs'
// Real Electron, preload, backend and Git repository. No model requests.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const require = createRequire(import.meta.url), root = fileURLToPath(new URL('..', import.meta.url))
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-git-ui-'))), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(join(project, 'src'), { recursive: true }); mkdirSync(join(home, 'hooks'))
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['--literal-pathspecs', ...args], { cwd: project, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
git(['init', '-qb', 'git-workspace']); git(['config', 'user.name', 'Kona UI Test']); git(['config', 'user.email', 'test@example.invalid']); git(['config', 'commit.gpgsign', 'false']); git(['config', 'core.hooksPath', join(home, 'hooks')])
const hunkLines = Array.from({ length: 42 }, (_, i) => `export const item_${i + 1} = ${i + 1}`)
hunkLines[4] = `export const longLine = "${'x'.repeat(240)}"`
const hunkBase = hunkLines.join('\n') + '\n', hunkFirst = hunkBase.replace('item_3 = 3', 'item_3 = 103'), hunkWorking = hunkFirst.replace('item_31 = 31', 'item_31 = 131')
writeFileSync(join(project, 'src/hunks.ts'), hunkBase)
writeFileSync(join(project, 'deleted.txt'), 'remove this line\n')
writeFileSync(join(project, 'binary.dat'), Buffer.from([1, 0, 2]))
writeFileSync(join(project, 'src/main.ts'), 'export const count = 1\n'); git(['add', '.']); git(['commit', '-qm', 'baseline'])
const baseline = git(['rev-parse', 'HEAD']).trim()
writeFileSync(join(project, 'src/main.ts'), 'export const count = 2\n'); git(['add', '.']); writeFileSync(join(project, 'src/main.ts'), 'export const count = 3\n')
writeFileSync(join(project, 'notes.txt'), 'initial notes\n')
rmSync(join(project, 'deleted.txt'))
writeFileSync(join(project, 'binary.dat'), Buffer.from([1, 0, 3]))
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-git-workspace' : 'git-workspace'
const report = { date: new Date().toISOString(), evidence: 'real Electron/preload/backend and real temporary Git repository; no Agent model', packaged: Boolean(process.env.KONA_EXECUTABLE), passed: false }
let app, page, pid
const errors = []
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.on('pageerror', error => errors.push(error.message)); page.setDefaultTimeout(15000)
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ project, command }) => {
    await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project)
    const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, 'Git 工作区验证'); return s
  }, { project, command })
  await page.getByRole('button', { name: 'Git 工作区验证', exact: true }).click()
  await openWorkspace(page, '提交')
  const panel = page.getByRole('tabpanel', { name: '提交', exact: true }), preview = panel.getByRole('region', { name: '提交差异', exact: true })
  await expect(panel.locator('.git-summary')).toContainText('4 个变更文件')
  await expect(panel.locator('.git-summary')).toContainText('修改 2')
  await expect(panel.locator('.git-summary')).toContainText('删除 1')
  await expect(panel.locator('.git-summary')).toContainText('未跟踪 1')
  await expect(panel.getByRole('button', { name: '未暂存 src/main.ts', exact: true })).toHaveAttribute('data-status', 'M')
  await expect(panel.getByRole('button', { name: '未暂存 deleted.txt', exact: true })).toHaveAttribute('data-status', 'D')
  await expect(panel.getByRole('button', { name: '未暂存 notes.txt', exact: true })).toHaveAttribute('data-status', '?')
  await expect(panel.getByRole('button', { name: '未暂存 binary.dat', exact: true })).toContainText('二进制')
  const unstagedGroup = panel.getByRole('button', { name: '未暂存 4 个文件', exact: true })
  await expect(unstagedGroup).toContainText('+2−2')
  await unstagedGroup.focus(); await page.keyboard.press('Enter')
  await expect(panel.getByRole('button', { name: '未暂存 notes.txt', exact: true })).toHaveCount(0)
  await page.keyboard.press('Enter')
  await expect(panel.getByRole('button', { name: '未暂存 notes.txt', exact: true })).toBeVisible()
  await expect(page.locator('.navigation-agent-label [data-agent-icon="claude"]').first()).toBeVisible()
  assert(await page.locator('.navigation-agent-label [data-agent-icon="claude"]').first().evaluate(element => element instanceof HTMLImageElement ? element.complete && element.naturalWidth > 0 : getComputedStyle(element).maskImage.includes('url(')))
  await expect(panel.locator('.git-toolbar .lucide')).toHaveCount(2)
  await panel.getByRole('button', { name: '已暂存 src/main.ts', exact: true }).click()
  await expect(preview).toContainText('+export const count = 2'); await expect(preview).not.toContainText('+export const count = 3')
  await panel.getByRole('textbox', { name: '提交信息', exact: true }).fill('保留已审阅的暂存改动')
  const showFileList = async () => {
    await panel.locator('.git-workspace').evaluate(element => { element.scrollTop = 0 })
    await panel.locator('.git-files > .au-scroll-area-viewport').evaluate(element => { element.scrollTop = 0 })
    await expect(panel.getByRole('button', { name: '未暂存 4 个文件', exact: true })).toBeInViewport()
  }
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await showFileList()
  await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await showFileList()
  await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await panel.getByRole('button', { name: '未暂存 notes.txt', exact: true }).click(); await expect(preview).toContainText('+initial notes')
  writeFileSync(join(project, 'notes.txt'), 'later notes\n')
  await panel.getByRole('button', { name: '暂存整个文件', exact: true }).click()
  await panel.getByRole('alert').filter({ hasText: '已变化' }).waitFor()
  assert.equal(git(['diff', '--cached', '--name-only']).trim(), 'src/main.ts')
  await panel.getByRole('button', { name: '刷新', exact: true }).click(); await expect(preview).toContainText('+later notes')
  await panel.getByRole('button', { name: '暂存整个文件', exact: true }).click()
  await panel.getByRole('button', { name: '取消暂存文件', exact: true }).waitFor(); await expect(panel.getByRole('button', { name: '取消暂存文件', exact: true })).toBeEnabled()
  assert.equal(git(['show', ':notes.txt']), 'later notes\n')
  await panel.getByRole('button', { name: '取消暂存文件', exact: true }).click()
  await expect(panel.getByRole('button', { name: '暂存整个文件', exact: true })).toBeEnabled()
  assert.equal(readFileSync(join(project, 'notes.txt'), 'utf8'), 'later notes\n')
  await panel.getByRole('button', { name: '提交已暂存内容（1）', exact: true }).click()
  await panel.getByRole('status').filter({ hasText: '已提交暂存区内容' }).waitFor()
  assert.equal(git(['show', 'HEAD:src/main.ts']), 'export const count = 2\n'); assert.equal(readFileSync(join(project, 'src/main.ts'), 'utf8'), 'export const count = 3\n')
  assert.equal(git(['show', '-s', '--format=%P', 'HEAD']).trim(), baseline)
  await expect(panel.getByRole('textbox', { name: '提交信息', exact: true })).toHaveValue('')
  assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).session.baseCommit, baseline)
  writeFileSync(join(project, 'src/hunks.ts'), hunkWorking)
  await panel.getByRole('button', { name: '刷新', exact: true }).click()
  await panel.getByRole('button', { name: '未暂存 src/hunks.ts', exact: true }).click()
  await expect(preview.getByRole('button', { name: /^暂存第 \d+ 块$/ })).toHaveCount(2)
  await expect(preview.getByRole('button', { name: '暂存第 1 块', exact: true })).toBeEnabled()
  const checkHunkButtons = async () => {
    const region = await preview.boundingBox()
    for (const button of await preview.getByRole('button').all()) {
      const box = await button.boundingBox()
      assert(box && region && box.x >= region.x && box.x + box.width <= region.x + region.width + 1, 'hunk actions must stay horizontally reachable beside long source lines')
    }
  }
  await checkHunkButtons()
  await preview.evaluate(element => { element.scrollLeft = 500 })
  await checkHunkButtons()
  await preview.evaluate(element => { element.scrollLeft = 0 })
  await page.screenshot({ path: join(root, `.verification/${prefix}-hunks-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-hunks-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 })
  await preview.getByRole('button', { name: '暂存第 1 块', exact: true }).scrollIntoViewIfNeeded()
  await checkHunkButtons()
  await preview.evaluate(element => { element.scrollLeft = 500 })
  await checkHunkButtons()
  await preview.evaluate(element => { element.scrollLeft = 0 })
  await page.screenshot({ path: join(root, `.verification/${prefix}-hunks-narrow.png`), scale: 'css', animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await preview.getByRole('button', { name: '暂存第 2 块', exact: true }).click()
  await expect(preview.getByRole('button', { name: /^暂存第 \d+ 块$/ })).toHaveCount(1)
  await expect(preview.getByRole('button', { name: '暂存第 1 块', exact: true })).toBeEnabled()
  assert.equal(git(['show', ':src/hunks.ts']), hunkBase.replace('item_31 = 31', 'item_31 = 131'))
  await preview.getByRole('button', { name: '暂存第 1 块', exact: true }).focus(); await page.keyboard.press('Enter')
  await expect(preview.getByRole('button', { name: '取消暂存第 2 块', exact: true })).toBeEnabled()
  assert.equal(git(['show', ':src/hunks.ts']), hunkWorking)
  await preview.getByRole('button', { name: '取消暂存第 2 块', exact: true }).click()
  await expect(preview.getByRole('button', { name: /^取消暂存第 \d+ 块$/ })).toHaveCount(1)
  await expect(preview.getByRole('button', { name: '取消暂存第 1 块', exact: true })).toBeEnabled()
  assert.equal(git(['show', ':src/hunks.ts']), hunkFirst); assert.equal(readFileSync(join(project, 'src/hunks.ts'), 'utf8'), hunkWorking)
  await panel.getByRole('textbox', { name: '提交信息', exact: true }).fill('仅提交选中的差异块')
  await panel.getByRole('button', { name: '提交已暂存内容（1）', exact: true }).click()
  await panel.getByRole('status').filter({ hasText: '已提交暂存区内容' }).waitFor()
  assert.equal(git(['show', 'HEAD:src/hunks.ts']), hunkFirst); assert.equal(readFileSync(join(project, 'src/hunks.ts'), 'utf8'), hunkWorking)
  assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).session.baseCommit, baseline)
  await panel.getByRole('button', { name: '未暂存 notes.txt', exact: true }).click(); await expect(panel.getByRole('button', { name: '暂存整个文件', exact: true })).toBeEnabled(); await panel.getByRole('button', { name: '暂存整个文件', exact: true }).click()
  await expect(panel.getByRole('button', { name: '取消暂存文件', exact: true })).toBeEnabled()
  writeFileSync(join(home, 'hooks/pre-commit'), '#!/bin/sh\necho KONA_TEST_HOOK_REJECTED >&2\nexit 1\n'); chmodSync(join(home, 'hooks/pre-commit'), 0o755)
  await panel.getByRole('textbox', { name: '提交信息', exact: true }).fill('钩子失败后保留信息')
  await panel.getByRole('button', { name: '提交已暂存内容（1）', exact: true }).click()
  await panel.getByRole('alert').filter({ hasText: 'KONA_TEST_HOOK_REJECTED' }).waitFor()
  await expect(panel.getByRole('textbox', { name: '提交信息', exact: true })).toHaveValue('钩子失败后保留信息')
  assert.equal(git(['show', ':notes.txt']), 'later notes\n'); assert(!existsSync(join(project, '.git/index.lock')))
  rmSync(join(home, 'hooks/pre-commit'))
  await page.keyboard.press('Escape'); await openWorkspace(page, '改动')
  await page.getByRole('tabpanel', { name: '改动', exact: true }).waitFor(); await page.getByRole('button', { name: /^src\/main.ts/ }).click()
  await expect(page.getByRole('region', { name: '文件差异', exact: true })).toContainText('+export const count = 3')
  assert.deepEqual(errors, []); report.passed = true
  report.checks = ['unique file counts and change types', 'per-side line statistics and binary file labels', 'keyboard group folding', 'bundled LobeHub brand and Lucide controls', 'staged/unstaged partial file diffs', 'stale snapshot rejected', 'stage and unstage actual index', 'independent hunk stage/unstage with original-side selection retained', 'keyboard hunk action', 'long-line hunk controls reachable on desktop/narrow', 'commit selected hunk only', 'commit staged tree only', 'unstaged content retained', 'task baseline retained', 'real pre-commit failure preserves draft and index', 'desktop/dark/narrow']
} finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 100; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  if (pid) throw new Error(`Backend still running; retained ${home}`)
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: actual Git file/hunk staging/unstaging and commit with partial index, real Electron and desktop/dark/narrow.')
