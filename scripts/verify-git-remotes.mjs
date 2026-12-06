// Real Electron/preload/service/Git. App Git commands are restricted to reads.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
import { openWorkspace } from './workspace-ui.mjs'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-remote-ui-'))), project = join(home, 'project'), command = join(home, 'claude'), guardDir = join(home, 'guard'), blocked = join(home, 'blocked-git'), transport = join(home, 'transport-called')
mkdirSync(project); mkdirSync(guardDir); mkdirSync(join(root, '.verification'), { recursive: true }); copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const realGit = execFileSync('which', ['git'], { encoding: 'utf8' }).trim(), quote = value => `'${value.replaceAll("'", "'\\''")}'`
writeFileSync(join(guardDir, 'git'), `#!/bin/bash
task_skip=0
task_command=''
for task_arg in "$@"; do
  if [ "$task_skip" = 1 ]; then task_skip=0; continue; fi
  case "$task_arg" in -c|-C|--git-dir|--work-tree) task_skip=1 ;; -*) ;; *) task_command="$task_arg"; break ;; esac
done
task_allowed=0
case "$task_command" in rev-parse|symbolic-ref|for-each-ref|cat-file|rev-list|log|status|diff|diff-tree|ls-files|ls-tree|show|show-ref|merge-base|check-ref-format) task_allowed=1 ;; config)
  for task_arg in "$@"; do case "$task_arg" in --list|--get|--get-all|--get-regexp) task_allowed=1 ;; esac; done ;;
remote|worktree)
  task_next=0
  for task_arg in "$@"; do
    if [ "$task_next" = 1 ]; then
      if [ "$task_command" = remote ] && [ "$task_arg" = get-url ]; then task_allowed=1; fi
      if [ "$task_command" = worktree ] && [ "$task_arg" = list ]; then task_allowed=1; fi
      task_next=2; break
    fi
    if [ "$task_arg" = "$task_command" ]; then task_next=1; fi
  done
  if [ "$task_command" = remote ] && [ "$task_next" = 1 ]; then task_allowed=1; fi ;;
esac
if [ "$task_allowed" != 1 ]; then printf blocked >> ${quote(blocked)}; exit 97; fi
exec ${quote(realGit)} "$@"
`); chmodSync(join(guardDir, 'git'), 0o755)
const git = (args, input) => execFileSync(realGit, ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Remote UI', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, input, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
git(['init', '-qb', 'main']); git(['config', 'push.default', 'simple']); git(['config', 'remote.pushDefault', 'fork']); writeFileSync(join(project, 'main.ts'), 'export const base = true\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(), tree = git(['rev-parse', 'HEAD^{tree}']).trim()
let tip = base
for (let at = 1; at <= 62; at++) tip = git(['commit-tree', tree, '-p', tip], `待交付 ${at}\n\nBody <script>window.REMOTE_XSS=true</script>\n`).trim()
git(['update-ref', 'refs/heads/main', tip]); const remoteOnly = git(['commit-tree', tree, '-p', base], 'remote-only\n').trim()
const secret = 'SYNTHETIC_REMOTE_SECRET'
git(['remote', 'add', 'origin', `https://reader:${secret}@example.invalid/source.git?token=${secret}#private`]); git(['remote', 'add', 'fork', `https://reader:${secret}@example.invalid/fork.git`]); git(['config', 'remote.fork.pushurl', `ssh://writer:${secret}@example.invalid/fork.git?token=${secret}#private`]); git(['remote', 'add', 'helper', `ext::sh -c 'touch ${transport}' ${secret}`]); git(['config', 'protocol.ext.allow', 'always'])
git(['config', 'branch.main.remote', 'origin']); git(['config', 'branch.main.merge', 'refs/heads/main']); git(['update-ref', 'refs/remotes/origin/main', remoteOnly]); git(['update-ref', 'refs/remotes/fork/main', base]); git(['branch', 'missing', tip]); git(['branch', 'equal', base]); git(['update-ref', 'refs/remotes/fork/equal', base]); git(['branch', 'diverged', tip]); git(['update-ref', 'refs/remotes/fork/diverged', remoteOnly])
writeFileSync(join(project, 'main.ts'), 'staged\n'); git(['add', 'main.ts']); writeFileSync(join(project, 'main.ts'), 'working\n')
const beforeIndex = readFileSync(join(project, '.git/index')), beforeStatus = git(['status', '--porcelain=v1', '-z']), beforeRefs = git(['for-each-ref', '--format=%(refname) %(objectname)']), beforeFetch = existsSync(join(project, '.git/FETCH_HEAD'))
const env = { ...process.env, PATH: `${guardDir}:${process.env.PATH}`, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-git-remotes' : 'git-remotes', errors = [], report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/preload/service/Git with read-only Git guard; no model or remote requests', passed: false, checks: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env }); page = await app.firstWindow({ timeout: 20000 }); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0); pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '远程检查验证'); return s }, { command, project })
  await page.getByRole('button', { name: '远程检查验证', exact: true }).click(); const history = await openWorkspace(page, '历史'); await history.getByRole('button', { name: `查看提交 ${tip.slice(0, 12)} 待交付 62`, exact: true }).click(); await history.getByRole('button', { name: '设为比较起点', exact: true }).click(); await history.getByRole('button', { name: '远程', exact: true }).click(); const panel = page.getByRole('dialog', { name: '远程与待推送', exact: true }), pending = panel.getByRole('region', { name: '待推送检查', exact: true }), list = panel.getByRole('region', { name: '待推送提交', exact: true })
  const ready = () => expect(panel.getByRole('button', { name: '刷新远程信息', exact: true })).toBeEnabled()
  const refresh = async () => { await panel.getByRole('button', { name: '刷新远程信息', exact: true }).click(); await ready() }
  const choose = async name => { await panel.getByRole('combobox', { name: '本地分支', exact: true }).click(); await page.getByRole('option', { name, exact: true }).click(); await ready() }
  await ready(); await expect(pending).toContainText('待推送 62'); await expect(pending).toContainText('本机目标独有 0'); await expect(pending).toContainText('origin · main'); await expect(pending).toContainText('fork · main'); await expect(list.getByRole('button')).toHaveCount(50)
  await expect(panel.getByRole('region', { name: '远程 origin', exact: true })).toContainText('https://example.invalid/source.git'); await expect(panel.getByRole('region', { name: '远程 fork', exact: true })).toContainText('ssh://example.invalid/fork.git'); await expect(panel.getByRole('region', { name: '远程 helper', exact: true })).toContainText('自定义传输地址（已隐藏）'); assert(!(await panel.textContent()).includes(secret)); assert(!(await panel.textContent()).includes(transport))
  const serialized = await page.evaluate(async id => JSON.stringify(await window.desktop.gitRemotes(id)), session.id); assert(!serialized.includes(secret)); await expect(panel).toContainText('未连接远端')
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' }); await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), scale: 'css', animations: 'disabled' }); await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), scale: 'css', animations: 'disabled' }); await page.setViewportSize({ width: 390, height: 844 }); await pending.scrollIntoViewIfNeeded(); await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), scale: 'css', animations: 'disabled' }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await panel.getByRole('button', { name: '加载更多待推送提交', exact: true }).click(); await ready(); await expect(list.getByRole('button')).toHaveCount(62); await expect(panel.getByRole('button', { name: '加载更多待推送提交', exact: true })).toHaveCount(0)
  await choose('missing'); await expect(pending.getByRole('status')).toContainText('无法判断远端分支是否存在'); await expect(list).toHaveCount(0); await expect(pending).not.toContainText('待推送 0')
  await choose('equal'); await expect(pending).toContainText('待推送 0'); await expect(pending).toContainText('本地没有该目标缓存之外的提交')
  await choose('diverged'); await expect(pending).toContainText('本机目标独有 1'); await expect(pending).toContainText('不是快进关系'); assert.equal(git(['symbolic-ref', 'HEAD']).trim(), 'refs/heads/main'); await choose('main')
  const old = await page.evaluate(id => window.desktop.gitRemotes(id), session.id); git(['config', 'remote.fork.pushurl', 'ssh://writer:CHANGED_SECRET@example.invalid/fork.git?token=CHANGED_SECRET']); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await expect(panel.getByRole('status').filter({ hasText: '引用或远程配置已变化' })).toBeVisible(); await expect(panel.getByRole('button', { name: '加载更多待推送提交', exact: true })).toBeDisabled(); await expect(list.getByRole('button')).toHaveCount(50)
  const rejected = await page.evaluate(async ({ id, old }) => { try { await window.desktop.gitOutgoing(id, { ref: 'refs/heads/main', tip: old.branches.find(branch => branch.ref === 'refs/heads/main').oid, revision: old.revision, offset: 50 }); return '' } catch (error) { return error.message } }, { id: session.id, old }); assert(rejected.includes('已变化')); await refresh(); assert(!(await panel.textContent()).includes('CHANGED_SECRET'))
  await list.getByRole('button', { name: `查看待推送提交 ${tip.slice(0, 12)} 待交付 62`, exact: true }).click(); await panel.waitFor({ state: 'hidden' }); await expect(history.getByRole('region', { name: '提交详情', exact: true })).toContainText(tip); await expect(history.locator('.history-base')).toContainText(tip.slice(0, 12)); await history.getByRole('button', { name: '完整提交说明', exact: true }).click(); await expect(history.getByRole('region', { name: '完整提交说明', exact: true })).toContainText('window.REMOTE_XSS=true'); assert.equal(await page.evaluate(() => window.REMOTE_XSS), undefined)
  await history.getByRole('button', { name: '远程', exact: true }).click(); await ready(); git(['update-ref', 'refs/remotes/fork/main', remoteOnly]); await page.evaluate(() => window.dispatchEvent(new Event('focus'))); await expect(panel.getByRole('status').filter({ hasText: '引用或远程配置已变化' })).toBeVisible(); await refresh(); await expect(pending).toContainText('本机目标独有 1'); await expect(pending).toContainText('不是快进关系')
  git(['config', 'remote.fork.push', 'refs/heads/main:refs/heads/review']); await refresh(); await expect(pending.getByRole('status')).toContainText('显式推送规则'); await expect(pending).toContainText('推送远程'); await expect(pending).toContainText('fork'); await expect(list).toHaveCount(0); await expect(panel.getByRole('button', { name: /^推送/ })).toHaveCount(0); await panel.locator('.au-sheet-footer').getByRole('button', { name: '关闭', exact: true }).click()
  assert.equal(git(['rev-parse', 'HEAD']).trim(), tip); assert.equal(git(['status', '--porcelain=v1', '-z']), beforeStatus); assert(beforeIndex.equals(readFileSync(join(project, '.git/index')))); assert.equal(readFileSync(join(project, 'main.ts'), 'utf8'), 'working\n'); assert.equal(existsSync(join(project, '.git/FETCH_HEAD')), beforeFetch); assert(!existsSync(blocked)); assert(!existsSync(transport)); assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).session.baseCommit, tip); assert(beforeRefs.includes(tip)); assert.deepEqual(errors, [])
  report.passed = true; report.checks = ['read-only Git command guard, no transport/helper execution', 'redacted expanded fetch/push addresses and opaque helper hidden', 'upstream differs from push remote', 'exact 62 pending commits with 50+12 pagination', 'missing cache unknown rather than zero', 'equal and diverged cached relations', 'local branch inspection without checkout', 'credential/config and target-ref changes refuse old pages and preserve old display', 'pending commit opens exact history object and HTML stays text', 'custom push rule remains unexpanded; no push action', 'HEAD/index/worktree/FETCH_HEAD/task baseline preserved', 'desktop/dark/390px']
} catch (error) { console.error(errors); if (page) await page.screenshot({ path: join(root, `.verification/${prefix}-failure.png`), scale: 'css' }).catch(() => {}); throw error }
finally {
  if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 }).catch(() => {}); await app.close() }
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let at = 0; pid && at < 200; at++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  if (pid) throw new Error(`Backend running; retained ${home}`)
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: read-only remotes/outgoing, credential redaction, cached target/pagination/stale boundaries and desktop/dark/narrow.')
