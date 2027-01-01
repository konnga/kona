import { fileWorkspace, openWorkspace } from './workspace-ui.mjs'
// Actual Electron/preload/backend and isolated Git; no model or remote requests.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-delete-ui-'))), project = join(home, 'project'), command = join(home, 'claude')
mkdirSync(project); copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Delete Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
const file = join(project, 'file.txt')
git(['init', '-qb', 'main']); writeFileSync(file, 'base\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(); git(['branch', 'completed'])
git(['checkout', '-qb', 'feature']); writeFileSync(file, 'feature\n'); git(['add', '.']); git(['commit', '-qm', '尚未合入的工作']); const tip = git(['rev-parse', 'HEAD']).trim(); git(['checkout', '-q', 'main'])
git(['worktree', 'add', '-b', 'occupied', join(home, 'occupied')]); git(['remote', 'add', 'origin', 'https://example.invalid/no-network']); git(['update-ref', 'refs/remotes/origin/completed', base]); git(['branch', '--set-upstream-to=origin/completed', 'completed'])
writeFileSync(file, 'staged\n'); git(['add', '.']); writeFileSync(file, 'working\n'); writeFileSync(join(project, 'untracked.txt'), 'keep\n')
const beforeIndex = readFileSync(join(project, '.git/index')), status = git(['status', '--porcelain=v1', '-z'])
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-git-delete' : 'git-delete', errors = []
const report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/backend/Git; no model or network requests', passed: false, checks: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env }); page = await app.firstWindow({ timeout: 20000 }); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0); pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '分支删除验证'); return s }, { command, project })
  await page.getByRole('button', { name: '分支删除验证', exact: true }).click(); await openWorkspace(page, '文件')
  let files = fileWorkspace(page); await files.getByRole('treeitem', { name: 'file.txt', exact: true }).click(); await files.getByRole('textbox', { name: '代码编辑器', exact: true }).fill('unsaved draft\n'); await page.keyboard.press('Escape')
  await openWorkspace(page, '历史'); const history = page.getByRole('tabpanel', { name: '历史', exact: true })
  const choose = async name => { await expect(history.getByRole('button', { name: `查看分支 ${name}`, exact: true })).toBeEnabled(); await history.getByRole('button', { name: `查看分支 ${name}`, exact: true }).click(); await expect(history.getByRole('button', { name: '刷新历史', exact: true })).toBeEnabled() }
  await choose('main'); await expect(history.getByRole('button', { name: '删除此分支', exact: true })).toHaveCount(0)
  await choose('origin/completed'); await expect(history.getByRole('button', { name: '删除此分支', exact: true })).toHaveCount(0)
  await choose('feature'); await history.getByRole('button', { name: '删除此分支', exact: true }).click(); let dialog = page.getByRole('dialog', { name: '删除分支', exact: true })
  await expect(dialog.getByRole('alert')).toContainText('1 个提交尚未合入当前分支'); await expect(dialog.getByRole('region', { name: '尚未合入的提交', exact: true })).toContainText('尚未合入的工作'); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toBeDisabled(); assert.equal(git(['rev-parse', 'feature']).trim(), tip)
  await page.screenshot({ path: join(root, `.verification/${prefix}-blocked.png`), scale: 'css', animations: 'disabled' }); await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await choose('occupied'); await history.getByRole('button', { name: '删除此分支', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('其他工作副本'); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toHaveCount(0); await dialog.getByRole('button', { name: '取消', exact: true }).click()
  await choose('completed'); await history.getByRole('button', { name: '删除此分支', exact: true }).click(); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toBeEnabled(); await expect(dialog).toContainText(base); assert.equal(git(['rev-parse', 'completed']).trim(), base)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' }); await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await dialog.getByRole('button', { name: '取消', exact: true }).click(); assert.equal(git(['rev-parse', 'completed']).trim(), base)
  await history.getByRole('button', { name: '删除此分支', exact: true }).click(); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toBeEnabled()
  git(['branch', '-f', 'completed', tip]); await dialog.getByRole('button', { name: '确认删除', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('已变化'); assert.equal(git(['rev-parse', 'completed']).trim(), tip)
  await dialog.getByRole('button', { name: '重新检查', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('尚未合入当前分支'); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toBeDisabled()
  git(['branch', '-f', 'completed', base]); await dialog.getByRole('button', { name: '重新检查', exact: true }).click(); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toBeEnabled()
  const lock = join(project, '.git/index.lock'); writeFileSync(lock, 'foreign lock'); await dialog.getByRole('button', { name: '确认删除', exact: true }).click(); await expect(dialog.getByRole('alert')).toContainText('锁定'); assert.equal(readFileSync(lock, 'utf8'), 'foreign lock'); rmSync(lock)
  await dialog.getByRole('button', { name: '重新检查', exact: true }).click(); await expect(dialog.getByRole('button', { name: '确认删除', exact: true })).toBeEnabled(); await dialog.getByRole('button', { name: '确认删除', exact: true }).click(); await dialog.waitFor({ state: 'hidden' }); const deletionNotice = page.getByRole('status').filter({ hasText: '本地分支已删除' }); await expect(deletionNotice).toBeVisible(); await expect(history.locator('.git-notice')).toHaveCount(0); await expect(deletionNotice).toBeHidden({ timeout: 10000 }); await expect(history.getByRole('button', { name: '刷新历史', exact: true })).toBeEnabled()
  await expect(history.getByRole('button', { name: '查看分支 completed', exact: true })).toHaveCount(0); assert.throws(() => git(['rev-parse', '--verify', 'refs/heads/completed'])); assert.equal(git(['rev-parse', 'refs/remotes/origin/completed']).trim(), base); assert.throws(() => git(['config', '--get', 'branch.completed.remote'])); assert(!existsSync(join(project, '.git/logs/refs/heads/completed')))
  assert(beforeIndex.equals(readFileSync(join(project, '.git/index')))); assert.equal(git(['status', '--porcelain=v1', '-z']), status); assert.equal(readFileSync(file, 'utf8'), 'working\n'); assert.equal(git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main'); assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).session.baseCommit, base)
  await page.keyboard.press('Escape'); await openWorkspace(page, '文件'); files = fileWorkspace(page); await expect(files.getByRole('textbox', { name: '代码编辑器', exact: true })).toContainText('unsaved draft')
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['current/remote delete actions unavailable', 'unmerged commit preview with disabled delete', 'occupied worktree rejection', 'check and cancel do not delete', 'desktop/dark/narrow', 'moved reference rejected and rechecked', 'foreign lock preserved', 'explicit delete removes local ref/config/reflog only', 'HEAD/index/dirty files/unsaved draft/task baseline preserved']
} catch (error) { console.error(errors); if (page) await page.screenshot({ path: join(root, '.verification/git-delete-failure.png'), scale: 'css' }).catch(() => {}); throw error }
finally { if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 }).catch(() => {}); await app.close() } if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} } for (let i = 0; pid && i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) } if (pid) throw new Error(`Backend running; retained ${home}`); writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: safe branch deletion, unmerged/worktree/stale/lock protections, unchanged files and desktop/dark/narrow.')
