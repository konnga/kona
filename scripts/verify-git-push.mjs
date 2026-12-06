// Real Electron/preload/backend/Git and isolated local bare remotes. No cloud/model calls.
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
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-push-ui-'))), project = join(home, 'project'), remote = join(home, 'origin.git'), fork = join(home, 'fork.git'), command = join(home, 'claude')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true }); copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = (args, input, cwd = project) => execFileSync('git', ['--literal-pathspecs', '-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Push UI', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd, input, stdio: 'pipe', encoding: 'utf8', env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_SYSTEM: '/dev/null' } })
git(['init', '-qb', 'main']); git(['config', 'push.default', 'simple']); writeFileSync(join(project, 'main.ts'), 'export const base = true\n'); git(['add', '.']); git(['commit', '-qm', 'base']); const base = git(['rev-parse', 'HEAD']).trim(), tree = git(['rev-parse', 'HEAD^{tree}']).trim()
git(['clone', '--bare', '--no-hardlinks', '-q', project, remote]); git(['clone', '--bare', '--no-hardlinks', '-q', project, fork]); git(['remote', 'add', 'origin', remote]); git(['config', 'remote.origin.pushurl', fork]); git(['config', 'branch.main.remote', 'origin']); git(['config', 'branch.main.merge', 'refs/heads/main']); git(['update-ref', 'refs/remotes/origin/main', base])
let tip = base
for (let at = 1; at <= 4; at++) tip = git(['commit-tree', tree, '-p', tip], `待推送 ${at}\n\n<script>window.PUSH_XSS=true</script>\n`).trim()
git(['update-ref', 'refs/heads/main', tip]); writeFileSync(join(project, 'main.ts'), 'staged\n'); git(['add', 'main.ts']); writeFileSync(join(project, 'main.ts'), 'working\n'); writeFileSync(join(project, '.git/FETCH_HEAD'), 'before\n')
const beforeIndex = readFileSync(join(project, '.git/index')), beforeRefs = git(['show-ref']), beforeConfig = readFileSync(join(project, '.git/config'))
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-git-push' : 'git-push', errors = [], report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/preload/service/Git against temporary local bare repositories; no cloud/model requests', passed: false, checks: [] }
let app, page, pid
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env }); page = await app.firstWindow({ timeout: 20000 }); page.setDefaultTimeout(60000); page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0); pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '推送流程验证'); return s }, { command, project })
  await page.getByRole('button', { name: '推送流程验证', exact: true }).click(); const history = await openWorkspace(page, '历史'); await history.getByRole('button', { name: '远程', exact: true }).click()
  const remotes = page.getByRole('dialog', { name: '远程与待推送', exact: true }), panel = page.getByRole('dialog', { name: '推送分支', exact: true })
  const open = async () => { await remotes.getByRole('button', { name: '检查推送', exact: true }).click(); await expect(panel).toBeVisible() }
  const prepare = async () => { await panel.getByRole('button', { name: /^(连接并检查|重新检查推送)$/ }).click(); await expect(panel.getByRole('region', { name: '推送预览', exact: true })).toBeVisible() }
  const close = async () => { await panel.locator('.au-sheet-footer').getByRole('button', { name: /^(取消|关闭)$/ }).click(); await expect(panel).not.toBeVisible() }
  await open(); await expect(panel.getByRole('button', { name: '确认推送', exact: true })).toHaveCount(0); assert.equal(git(['rev-parse', 'main'], undefined, fork).trim(), base)
  await prepare(); await expect(panel.getByRole('button', { name: '确认推送', exact: true })).toBeEnabled(); await expect(panel.getByRole('region', { name: '推送预览', exact: true })).toContainText('待推送 4 条提交'); await expect(panel).toContainText(fork); assert.equal(git(['rev-parse', 'main'], undefined, fork).trim(), base)
  for (const [name, size, scheme] of [['light', { width: 1180, height: 800 }, 'light'], ['dark', { width: 1180, height: 800 }, 'dark'], ['narrow', { width: 390, height: 844 }, 'dark']]) {
    await page.setViewportSize(size); await page.emulateMedia({ colorScheme: scheme }); await page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), scale: 'css', animations: 'disabled' }); assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await expect(panel.getByRole('button', { name: '确认推送', exact: true })).toBeVisible()
  }
  await close(); assert.equal(git(['rev-parse', 'main'], undefined, fork).trim(), base)
  await page.setViewportSize({ width: 1180, height: 800 }); await open(); await prepare(); writeFileSync(join(project, 'main.ts'), 'external change\n'); await panel.getByRole('button', { name: '确认推送', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('变化'); assert.equal(git(['rev-parse', 'main'], undefined, fork).trim(), base); writeFileSync(join(project, 'main.ts'), 'working\n')
  await prepare(); const lock = join(project, '.git/kona-push.lock'); writeFileSync(lock, 'foreign'); await panel.getByRole('button', { name: '确认推送', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('锁'); assert.equal(readFileSync(lock, 'utf8'), 'foreign'); rmSync(lock)
  await prepare(); await panel.getByRole('textbox', { name: '远端分支', exact: true }).fill('review/new'); await expect(panel.getByRole('button', { name: '确认推送', exact: true })).toHaveCount(0); await prepare(); await expect(panel.getByRole('region', { name: '推送预览', exact: true })).toContainText('新建远端分支'); await expect(panel.getByRole('button', { name: '确认新建并推送', exact: true })).toBeEnabled(); await close(); assert.throws(() => git(['rev-parse', '--verify', 'refs/heads/review/new'], undefined, fork))
  const hook = join(project, '.git/hooks/pre-push'); writeFileSync(hook, '#!/bin/sh\necho SYNTHETIC_SERVER_SECRET >&2\nexit 1\n'); chmodSync(hook, 0o755)
  await open(); await prepare(); await expect(panel).toContainText('pre-push'); await panel.getByRole('button', { name: '确认推送', exact: true }).click(); await expect(panel.getByRole('region', { name: '推送结果', exact: true })).toContainText('未收到明确推送回执'); assert(!(await panel.textContent()).includes('SYNTHETIC_SERVER_SECRET')); assert.equal(git(['rev-parse', 'main'], undefined, fork).trim(), base); rmSync(hook)
  await prepare(); await panel.getByRole('button', { name: '确认推送', exact: true }).click(); await expect(panel.getByRole('region', { name: '推送结果', exact: true })).toContainText('推送完成'); assert.equal(git(['rev-parse', 'main'], undefined, fork).trim(), tip); assert.equal(git(['rev-parse', 'main'], undefined, remote).trim(), base); await close()
  await open(); await prepare(); await expect(panel.getByRole('region', { name: '推送预览', exact: true })).toContainText('无需推送'); await expect(panel.getByRole('button', { name: '确认推送', exact: true })).toHaveCount(0); await close()
  await open(); await panel.getByRole('textbox', { name: '远端分支', exact: true }).fill('review/new'); await prepare(); await panel.getByRole('button', { name: '确认新建并推送', exact: true }).click(); await expect(panel.getByRole('region', { name: '推送结果', exact: true })).toContainText('推送完成'); assert.equal(git(['rev-parse', 'refs/heads/review/new'], undefined, fork).trim(), tip)
  assert.deepEqual(readFileSync(join(project, '.git/index')), beforeIndex); assert.equal(readFileSync(join(project, 'main.ts'), 'utf8'), 'working\n'); assert.equal(readFileSync(join(project, '.git/FETCH_HEAD'), 'utf8'), 'before\n'); assert.equal(git(['show-ref']), beforeRefs); assert.deepEqual(readFileSync(join(project, '.git/config')), beforeConfig); assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).session.baseCommit, tip); assert.equal(await page.evaluate(() => window.PUSH_XSS), undefined); assert.deepEqual(errors, [])
  report.passed = true; report.checks = ['opening/check/cancel never push', 'push URL differs from fetch URL and only the chosen endpoint changes', 'true remote preview and fixed-tip confirmation', 'desktop/dark/390px controls', 'stale worktree and foreign lock refuse execution', 'editing destination discards old approval', 'new-branch preview/cancel and confirmed creation', 'native pre-push rejection and redacted output; fresh confirmation required', 'real fast-forward success and fresh remote equality', 'HEAD/index/worktree/FETCH_HEAD/config/local refs/task baseline preserved', 'untrusted commit HTML stays text']
} catch (error) { report.error = String(error); console.error(error); if (page) await page.screenshot({ path: join(root, `.verification/${prefix}-failure.png`), scale: 'css' }).catch(() => {}); throw error }
finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let at = 0; pid && at < 200; at++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2))
  if (!pid) rmSync(home, { recursive: true, force: true })
}
console.log('PASS: real local-remote check/confirm/push, native hook/stale/lock protections, destination binding and desktop/dark/narrow.')
