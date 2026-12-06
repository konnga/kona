import { openWorkspace } from './workspace-ui.mjs'
// Actual Electron/preload/backend and temporary Git; no model or remote requests.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-lines-ui-'))), project = join(home, 'project'), command = join(home, 'claude')
mkdirSync(project); copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Lines Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
const file = join(project, 'main.ts'), parts = Array.from({ length: 26 }, (_, i) => `export const item_${i + 1} = ${i + 1}`)
parts[5] = `export const text = "${'x'.repeat(240)}"`
const base = parts.join('\n') + '\n', first = base.replace('item_2 = 2', 'item_2 = 102'), chosen = first.replace('item_25 = 25', 'item_25 = 125'), work = chosen.replace('item_4 = 4', 'item_4 = 104')
git(['init', '-qb', 'main']); writeFileSync(file, base); writeFileSync(join(project, 'other.txt'), 'base\n'); git(['add', '.']); git(['commit', '-qm', 'baseline']); const baseline = git(['rev-parse', 'HEAD']).trim()
writeFileSync(file, work); writeFileSync(join(project, 'other.txt'), 'already staged\n'); git(['add', 'other.txt'])
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-git-lines' : 'git-lines', errors = []
const report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/backend/Git; no model requests', passed: false, checks: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env }); page = await app.firstWindow({ timeout: 20000 }); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0); pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '单行暂存验证'); return s }, { command, project })
  await page.getByRole('button', { name: '单行暂存验证', exact: true }).click(); await openWorkspace(page, '提交')
  const panel = page.getByRole('tabpanel', { name: '提交', exact: true }), diff = panel.getByRole('region', { name: '提交差异', exact: true })
  const checkbox = (kind, n) => diff.getByRole('checkbox', { name: `选择${kind}行 ${n}`, exact: true })
  const ready = () => expect(panel.getByRole('button', { name: '刷新', exact: true })).toBeEnabled()
  await panel.getByRole('button', { name: '未暂存 main.ts', exact: true }).click(); await expect(checkbox('删除', 2)).toBeEnabled()
  await checkbox('删除', 2).focus(); await page.keyboard.press('Space'); await expect(checkbox('删除', 2)).toBeChecked()
  await checkbox('新增', 2).check(); await expect(panel.getByRole('button', { name: '暂存所选行（2）', exact: true })).toBeEnabled()
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await checkbox('删除', 2).scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  // Selection controls stay reachable when source code scrolls horizontally.
  await diff.evaluate(element => { element.scrollLeft = 500 }); const region = await diff.boundingBox(), box = await checkbox('删除', 2).boundingBox(); assert(box && region && box.x >= region.x && box.x + box.width <= region.x + region.width)
  await diff.evaluate(element => { element.scrollLeft = 0 }); await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  // A range within a hunk and an independent hunk can share one transaction.
  await checkbox('删除', 25).check(); await checkbox('新增', 25).click({ modifiers: ['Shift'] })
  await expect(panel.getByRole('button', { name: '暂存所选行（4）', exact: true })).toBeEnabled(); await panel.getByRole('button', { name: '暂存所选行（4）', exact: true }).click(); await ready()
  await expect(checkbox('删除', 4)).toBeEnabled(); assert.equal(git(['show', ':main.ts']), chosen); assert.equal(git(['show', ':other.txt']), 'already staged\n'); assert.equal(readFileSync(file, 'utf8'), work)
  await expect(panel.getByRole('button', { name: '暂存所选行（0）', exact: true })).toBeDisabled()
  // Selection belongs to the current preview and is cleared on file/side changes.
  await checkbox('删除', 4).check(); await panel.getByRole('button', { name: '已暂存 main.ts', exact: true }).click(); await expect(checkbox('删除', 25)).toBeEnabled(); await expect(diff.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await checkbox('删除', 25).check(); await checkbox('新增', 25).click({ modifiers: ['Shift'] }); await panel.getByRole('button', { name: '取消暂存所选行（2）', exact: true }).click(); await ready(); await expect(checkbox('删除', 2)).toBeEnabled(); assert.equal(git(['show', ':main.ts']), first); assert.equal(readFileSync(file, 'utf8'), work)
  await panel.getByRole('button', { name: '未暂存 main.ts', exact: true }).click(); await expect(checkbox('删除', 4)).toBeEnabled(); await checkbox('删除', 4).check(); await checkbox('新增', 4).check()
  // An external edit cannot reinterpret already selected rows.
  writeFileSync(file, work.replace('item_4 = 104', 'item_4 = 204'))
  await panel.getByRole('button', { name: '暂存所选行（2）', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('已变化'); assert.equal(git(['show', ':main.ts']), first)
  await expect(panel.getByRole('button', { name: '暂存所选行（2）', exact: true })).toBeDisabled(); await expect(diff.getByRole('checkbox', { checked: true })).toHaveCount(2)
  await panel.getByRole('button', { name: '刷新', exact: true }).click(); await expect(diff).toContainText('+export const item_4 = 204'); await expect(diff.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await checkbox('删除', 4).check(); await panel.getByRole('button', { name: '清除选择', exact: true }).click(); await expect(diff.getByRole('checkbox', { checked: true })).toHaveCount(0)
  await panel.getByRole('textbox', { name: '提交信息', exact: true }).fill('仅提交已选择的行和既有暂存内容'); await panel.getByRole('button', { name: '提交已暂存内容（2）', exact: true }).click()
  await expect(panel.getByRole('status').filter({ hasText: '已提交暂存区内容' })).toBeVisible(); await ready()
  assert.equal(git(['show', 'HEAD:main.ts']), first); assert.equal(git(['show', 'HEAD:other.txt']), 'already staged\n'); assert.equal(readFileSync(file, 'utf8'), work.replace('item_4 = 104', 'item_4 = 204')); assert.equal(git(['diff', '--cached']), '')
  assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).session.baseCommit, baseline)
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['checkbox and Space selection', 'Shift range', 'two-hunk selection in one transaction', 'exact selected index content, other staged file and working bytes preserved', 'selected-line unstage', 'file/side/refresh clears selections', 'stale external edits refuse line write', 'commit selected content only and preserve task baseline', 'desktop/dark/narrow and horizontal selection reachability']
} catch (error) { console.error(errors); if (page) await page.screenshot({ path: join(root, '.verification/git-lines-failure.png'), scale: 'css' }).catch(() => {}); throw error }
finally { if (app) await app.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} } for (let i = 0; pid && i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) } if (pid) throw new Error(`Backend running; retained ${home}`); writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: line selection stage/unstage, keyboard/Shift, stale protection, exact index commit and desktop/dark/narrow.')
