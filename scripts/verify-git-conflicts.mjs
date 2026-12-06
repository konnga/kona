import { openWorkspace } from './workspace-ui.mjs'
// Actual Electron, preload, backend and isolated Git. No model or remote calls.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'

const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-conflicts-ui-'))), project = join(home, 'project'), command = join(home, 'claude')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true }); copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Conflict Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null', GIT_EDITOR: 'true' } })
const file = join(project, 'main.ts'), lines = Array.from({ length: 26 }, (_, i) => `export const item_${i + 1} = ${i + 1}`)
const baseText = lines.join('\n') + '\n', ours = baseText.replace('item_2 = 2', 'item_2 = 102').replace('item_25 = 25', 'item_25 = 125'), theirs = baseText.replace('item_2 = 2', 'item_2 = 202').replace('item_25 = 25', 'item_25 = 225')
git(['init', '-qb', 'main']); writeFileSync(file, baseText); writeFileSync(join(project, 'second.txt'), 'base\n'); writeFileSync(join(project, 'binary.bin'), 'base\0'); writeFileSync(join(project, 'keep.txt'), 'keep\n'); git(['add', '.']); git(['commit', '-qm', 'base'])
git(['checkout', '-qb', 'feature']); writeFileSync(file, theirs); writeFileSync(join(project, 'second.txt'), 'theirs\n'); writeFileSync(join(project, 'binary.bin'), 'theirs\0'); git(['add', '.']); git(['commit', '-qm', 'theirs']); const theirsOid = git(['rev-parse', 'HEAD']).trim()
git(['checkout', '-q', 'main']); writeFileSync(file, ours); writeFileSync(join(project, 'second.txt'), 'ours\n'); writeFileSync(join(project, 'binary.bin'), 'ours\0'); git(['add', '.']); git(['commit', '-qm', 'ours']); const baseline = git(['rev-parse', 'HEAD']).trim()
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-git-conflicts' : 'git-conflicts', errors = []
const report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/preload/backend/Git; no model or remote calls', passed: false, checks: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env }); page = await app.firstWindow({ timeout: 20000 }); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0); pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const sessions = await page.evaluate(async ({ command, project }) => {
    await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project)
    const first = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }), second = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' })
    await window.desktop.rename(first.id, '冲突编辑验证'); await window.desktop.rename(second.id, '另一会话'); return { first, second }
  }, { command, project })
  assert.throws(() => git(['merge', 'feature'])); writeFileSync(join(project, 'keep.txt'), 'already staged\n'); git(['add', 'keep.txt']); writeFileSync(join(project, 'keep.txt'), 'unstaged\n')
  const originalIndex = readFileSync(join(project, '.git/index')), operation = readFileSync(join(project, '.git/MERGE_HEAD')), original = readFileSync(file, 'utf8')
  await page.getByRole('button', { name: '冲突编辑验证', exact: true }).click(); await openWorkspace(page, '提交')
  const panel = page.getByRole('tabpanel', { name: '提交', exact: true }), conflict = panel.getByRole('region', { name: '解决冲突', exact: true })
  const editor = () => conflict.getByRole('textbox', { name: '代码编辑器', exact: true })
  const ready = async () => { await expect(panel.getByRole('button', { name: '刷新', exact: true })).toBeEnabled(); await expect(conflict.getByRole('status').filter({ hasText: '读取冲突版本' })).toHaveCount(0) }
  const refresh = async () => { await panel.getByRole('button', { name: '刷新', exact: true }).click(); await ready() }
  const select = async path => { await panel.getByRole('button', { name: `冲突 ${path}`, exact: true }).click(); await ready() }
  await select('main.ts'); await expect(editor()).toContainText('<<<<<<<'); await expect(conflict.getByRole('region', { name: '当前 HEAD', exact: true })).toContainText('item_2 = 102'); await expect(conflict.getByRole('region', { name: '正在合入的版本', exact: true })).toContainText('item_2 = 202')
  await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeDisabled(); await expect(panel.getByRole('button', { name: '提交已暂存内容（1）', exact: true })).toBeDisabled()
  await conflict.getByRole('button', { name: '共同祖先', exact: true }).click(); await expect(conflict.getByRole('region', { name: '共同祖先', exact: true })).toContainText('item_2 = 2')
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' }); await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await conflict.getByRole('button', { name: '第 2 行采用左侧', exact: true }).scrollIntoViewIfNeeded(); await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  // Both source versions and every editing action remain available on narrow screens.
  await expect(editor()).toHaveCount(1); await expect(conflict.getByRole('button', { name: '采用正在合入的版本全文', exact: true })).toBeEnabled()
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' }); await conflict.getByRole('button', { name: '共同祖先', exact: true }).click()
  await conflict.getByRole('button', { name: '第 2 行采用左侧', exact: true }).click(); await expect(editor()).toContainText('item_2 = 102'); await expect(conflict).toContainText('1 处冲突'); assert.equal(readFileSync(file, 'utf8'), original)
  await select('second.txt'); await select('main.ts'); await expect(conflict).toContainText('1 处冲突'); await page.keyboard.press('Escape'); await page.getByRole('button', { name: '另一会话', exact: true }).click(); await page.getByRole('button', { name: '冲突编辑验证', exact: true }).click(); await openWorkspace(page, '提交'); await select('main.ts'); await expect(conflict).toContainText('1 处冲突')
  await conflict.getByRole('button', { name: /第 \d+ 行保留双方/ }).click(); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeDisabled(); await expect(editor()).toContainText('item_25 = 125'); await expect(editor()).toContainText('item_25 = 225')
  // Exercise Electron's real close event; only choose "continue editing" in its native prompt.
  await app.evaluate(({ dialog }) => { globalThis.conflictOriginalDialog = dialog.showMessageBoxSync; dialog.showMessageBoxSync = () => 0 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].close()); await expect(editor()).toContainText('item_25 = 225'); assert.equal(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length), 1)
  await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = globalThis.conflictOriginalDialog })
  assert.equal(await page.evaluate(() => Object.values(localStorage).some(value => typeof value === 'string' && value.includes('export const item_25'))), false)
  await editor().focus(); await page.keyboard.press('Meta+s'); await ready(); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeEnabled(); assert(originalIndex.equals(readFileSync(join(project, '.git/index')))); assert(git(['ls-files', '-u', '--', 'main.ts']).length > 0)
  const combined = ours.replace('export const item_25 = 125\n', 'export const item_25 = 125\nexport const item_25 = 225\n'); assert.equal(readFileSync(file, 'utf8'), combined)
  const lock = join(project, '.git/index.lock'); writeFileSync(lock, 'foreign lock'); await conflict.getByRole('button', { name: '标记已解决', exact: true }).click(); await expect(conflict.getByRole('alert')).toContainText('锁定'); assert.equal(readFileSync(lock, 'utf8'), 'foreign lock'); assert(originalIndex.equals(readFileSync(join(project, '.git/index')))); rmSync(lock); await refresh()
  // Operation metadata may change without changing git status or its revision.
  writeFileSync(join(project, '.git/MERGE_MSG'), 'externally changed merge message\n'); await conflict.getByRole('button', { name: '标记已解决', exact: true }).click(); await expect(conflict.getByRole('alert')).toContainText('已变化'); assert(originalIndex.equals(readFileSync(join(project, '.git/index')))); await refresh(); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeEnabled()
  await conflict.getByRole('button', { name: '标记已解决', exact: true }).click(); await expect(panel.getByRole('button', { name: '冲突 main.ts', exact: true })).toHaveCount(0); assert.equal(git(['ls-files', '-u', '--', 'main.ts']), ''); assert.equal(git(['show', ':main.ts']), combined); assert(git(['ls-files', '-u', '--', 'second.txt']).length > 0)
  assert.equal(git(['show', ':keep.txt']), 'already staged\n'); assert.equal(readFileSync(join(project, 'keep.txt'), 'utf8'), 'unstaged\n'); assert.equal(git(['rev-parse', 'HEAD']).trim(), baseline); assert(operation.equals(readFileSync(join(project, '.git/MERGE_HEAD'))))
  await select('second.txt'); await editor().fill('my unsaved result\n'); writeFileSync(join(project, 'second.txt'), 'external result\n'); await conflict.getByRole('button', { name: '保存结果', exact: true }).click(); await expect(conflict.getByRole('alert')).toContainText('已变化'); await expect(editor()).toContainText('my unsaved result'); assert.equal(readFileSync(join(project, 'second.txt'), 'utf8'), 'external result\n')
  await refresh(); await expect(conflict.getByRole('button', { name: '保存结果', exact: true })).toBeDisabled(); await conflict.getByRole('button', { name: '新的磁盘结果', exact: true }).click(); await expect(conflict.getByRole('region', { name: '新的磁盘结果', exact: true })).toContainText('external result'); await conflict.getByRole('button', { name: '采用新基准继续编辑', exact: true }).click(); await expect(editor()).toContainText('my unsaved result')
  await conflict.getByRole('button', { name: '放弃草稿', exact: true }).click(); await conflict.getByRole('button', { name: '继续编辑', exact: true }).click(); await expect(editor()).toContainText('my unsaved result')
  await conflict.getByRole('button', { name: '放弃草稿', exact: true }).click(); await conflict.getByRole('button', { name: '确认放弃草稿', exact: true }).click(); await expect(editor()).toContainText('external result'); assert.equal(readFileSync(join(project, 'second.txt'), 'utf8'), 'external result\n')
  // Another ordinary editor's unsaved draft blocks writes to this same file.
  await page.keyboard.press('Escape'); await openWorkspace(page, '文件'); const files = page.getByRole('tabpanel', { name: '文件', exact: true }); await files.getByRole('treeitem', { name: 'second.txt', exact: true }).click(); await files.getByRole('button', { name: '编辑', exact: true }).click(); await files.getByRole('textbox', { name: '代码编辑器', exact: true }).fill('ordinary editor draft\n'); await page.keyboard.press('Escape')
  await openWorkspace(page, '提交'); await select('second.txt'); await expect(conflict).toContainText('此文件在其他编辑器中还有未保存草稿'); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeDisabled()
  await select('binary.bin'); await expect(conflict.getByRole('alert')).toContainText('不是 UTF-8 文本'); await expect(editor()).toHaveCount(0); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeDisabled()
  await page.keyboard.press('Escape'); await openWorkspace(page, '文件'); await files.getByRole('button', { name: '放弃修改', exact: true }).click(); await page.getByRole('alertdialog', { name: '放弃未保存的修改？', exact: true }).getByRole('button', { name: '放弃修改', exact: true }).click(); await page.keyboard.press('Escape')
  await openWorkspace(page, '提交'); await select('second.txt'); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeEnabled(); await conflict.getByRole('button', { name: '标记已解决', exact: true }).click(); await expect(panel.getByRole('button', { name: '冲突 second.txt', exact: true })).toHaveCount(0)
  assert.equal(git(['show', ':second.txt']), 'external result\n'); assert(existsSync(join(project, '.git/MERGE_HEAD'))); assert.equal((await page.evaluate(id => window.desktop.session(id), sessions.first.id)).session.baseCommit, baseline)
  // Start a real rebase conflict to verify the source labels from actual stages.
  await page.keyboard.press('Escape'); git(['restore', '--source=HEAD', '--staged', '--worktree', '--', 'keep.txt']); git(['merge', '--abort']); git(['checkout', '-q', 'feature']); assert.throws(() => git(['rebase', 'main'])); await openWorkspace(page, '提交'); await select('main.ts')
  await expect(conflict.getByRole('region', { name: '变基目标与已重放提交', exact: true })).toContainText('item_2 = 102'); await expect(conflict.getByRole('region', { name: '正在重放的提交', exact: true })).toContainText('item_2 = 202'); await conflict.getByRole('button', { name: '采用正在重放的提交全文', exact: true }).click(); await conflict.getByRole('button', { name: '保存结果', exact: true }).click(); await ready(); await expect(conflict.getByRole('button', { name: '标记已解决', exact: true })).toBeEnabled(); await conflict.getByRole('button', { name: '标记已解决', exact: true }).click(); await expect(panel.getByRole('button', { name: '冲突 main.ts', exact: true })).toHaveCount(0); assert.equal(git(['show', ':main.ts']), theirs); assert(existsSync(join(project, '.git/rebase-merge'))); assert.equal(git(['rev-parse', 'HEAD']).trim(), baseline)
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['real merge stages and ancestor', 'two blocks: left/both and whole-source choices', 'file/panel/session draft retention', 'native window close canceled with dirty conflict draft; no body in localStorage', 'Cmd+S saves exact worktree without changing index', 'markers and unsaved results cannot resolve', 'foreign index lock preserved', 'operation-metadata stale refusal and explicit refresh', 'resolve selected path only; staged/unstaged files, HEAD and operation preserved', 'external edits preserve draft and disk; compare/rebase/discard', 'ordinary editor draft blocks conflict writes', 'binary conflict read-only', 'real rebase labels and stages with no automatic continue', 'task baseline preserved', 'desktop/dark/390px layout']
} catch (error) { console.error(errors); if (page) await page.screenshot({ path: join(root, `.verification/${prefix}-failure.png`), scale: 'css' }).catch(() => {}); throw error }
finally {
  if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 }).catch(() => {}); await app.close() }
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  if (pid) throw new Error(`Backend running; retained ${home}`)
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: real merge/rebase conflict editing, exact save/resolve, draft/stale/lock protections, desktop/dark/narrow.')
