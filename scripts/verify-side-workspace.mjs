// Real Electron/preload/service/files/Git. No model task is started.
import { _electron, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { openWorkspace } from './workspace-ui.mjs'
const root = process.cwd(), require = createRequire(import.meta.url), home = mkdtempSync(join(tmpdir(), 'kona-side-workspace-')), project = join(home, 'Kona'), command = join(home, 'claude-fixture')
mkdirSync(join(project, 'src'), { recursive: true }); mkdirSync(join(root, '.verification'), { recursive: true })
copyFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), command); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
git(['init', '-qb', 'main'])
const source = Array.from({ length: 70 }, (_, i) => `export const value${i} = ${i}`).join('\n') + '\n'
writeFileSync(join(project, 'src/main.ts'), source); writeFileSync(join(project, 'src/helpers.ts'), 'export const greeting = "Hello"\n'); writeFileSync(join(project, 'README.md'), '# Kona\n\nProject workspace.\n')
git(['add', '.']); git(['commit', '-qm', 'baseline']); writeFileSync(join(project, 'src/main.ts'), source.replace('value0 = 0', 'value0 = 42')); writeFileSync(join(project, 'src/helpers.ts'), 'export const greeting = "Hello Kona"\n')
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1', CLAUDE_CONFIG_DIR: join(home, 'claude') }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid, server
const prefix = process.env.KONA_VERIFY_DEV === '1' ? 'side-workspace-development' : 'side-workspace'
const errors = [], report = { date: new Date().toISOString(), evidence: 'real Electron/preload/service/files/Git; no model task', passed: false, checks: [] }
const shot = name => page.screenshot({ path: join(root, `.verification/${prefix}-${name}.png`), animations: 'disabled', scale: 'css' })
const overflow = async () => assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
try {
  if (process.env.KONA_VERIFY_DEV === '1') { server = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } }); await server.listen(); env.ELECTRON_RENDERER_URL = `http://127.0.0.1:${server.httpServer.address().port}/` }
  app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', error => errors.push(error.message))
  await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' }); await page.setViewportSize({ width: 1440, height: 960 })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }).catch(() => 0), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const sessionId = await page.evaluate(async ({ project, command }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '检查工作区'); return s.id }, { project, command })
  await page.getByRole('button', { name: '检查工作区', exact: true }).click()
  let files = await openWorkspace(page, '文件'), tree = files.getByRole('tree', { name: '工作目录文件', exact: true })
  await tree.getByRole('treeitem', { name: 'src', exact: true }).press('ArrowRight')
  await tree.getByRole('treeitem', { name: 'main.ts', exact: true }).click(); await expect(files.getByRole('region', { name: '文件预览', exact: true })).toContainText('value0 = 42')
  await tree.getByRole('treeitem', { name: 'helpers.ts', exact: true }).click()
  const tabs = files.getByRole('tablist', { name: '文件标签', exact: true })
  await tabs.getByRole('tab', { name: 'src/main.ts', exact: true }).click(); await tabs.getByRole('tab', { name: 'src/main.ts', exact: true }).press('ArrowRight'); await expect(tabs.getByRole('tab', { name: 'src/helpers.ts', exact: true })).toBeFocused()
  await tabs.getByRole('tab', { name: 'src/helpers.ts', exact: true }).press('Home'); await expect(tabs.getByRole('tab', { name: 'src/main.ts', exact: true })).toBeFocused()
  assert.equal((await tabs.getByRole('tab', { name: 'src/main.ts', exact: true }).textContent()).trim(), 'main.ts')
  const before = (await files.locator('.file-code-content').boundingBox()).height
  await files.getByRole('button', { name: '切换文件目录', exact: true }).click(); await expect(tree).not.toBeVisible()
  await expect.poll(async () => (await files.locator('.file-code-content').boundingBox()).height).toBeGreaterThan(before + 100)
  await overflow(); await shot('file-light')
  await files.getByRole('button', { name: '编辑', exact: true }).click(); await files.getByRole('textbox', { name: '代码编辑器', exact: true }).fill('export const unsaved = true\n')
  await page.getByRole('button', { name: '工作区视图菜单', exact: true }).click(); await page.getByRole('menuitem', { name: '提交', exact: true }).click(); await expect(page.getByRole('tabpanel', { name: '提交', exact: true })).toBeVisible()
  files = await openWorkspace(page, '文件'); await expect(files.getByRole('textbox', { name: '代码编辑器', exact: true })).toContainText('unsaved')
  await files.getByRole('button', { name: '关闭文件 src/main.ts', exact: true }).click(); await page.getByRole('alertdialog').getByRole('button', { name: '继续编辑', exact: true }).click(); await expect(files.getByRole('textbox', { name: '代码编辑器', exact: true })).toContainText('unsaved')
  await files.getByRole('button', { name: '放弃修改', exact: true }).click(); await page.getByRole('alertdialog').getByRole('button', { name: '放弃修改', exact: true }).click()
  let changes = await openWorkspace(page, '改动')
  await changes.getByRole('button', { name: 'src/main.ts', exact: true }).click(); await expect(changes.getByRole('region', { name: '文件差异', exact: true })).toContainText('+export const value0 = 42')
  await changes.getByRole('button', { name: 'src/main.ts', exact: true }).click(); await expect(changes.getByRole('region', { name: '文件差异', exact: true })).toHaveCount(0)
  await changes.getByRole('button', { name: 'src/helpers.ts', exact: true }).click(); await changes.getByRole('button', { name: '下一个改动文件', exact: true }).click(); await expect(changes.getByRole('button', { name: 'src/main.ts', exact: true })).toHaveAttribute('aria-expanded', 'true')
  await expect(changes.getByRole('region', { name: '文件差异', exact: true })).toContainText('+export const value0 = 42')
  await overflow(); await shot('changes-light')
  await changes.getByRole('button', { name: '打开文件 src/main.ts', exact: true }).click(); files = page.getByRole('tabpanel', { name: '文件', exact: true }); await expect(files.getByRole('region', { name: '文件预览', exact: true })).toContainText('value0 = 42')
  await files.getByRole('button', { name: '返回复审', exact: true }).click(); await expect(page.getByRole('tabpanel', { name: '改动', exact: true })).toBeVisible()
  await changes.getByRole('button', { name: '改动比较范围', exact: true }).click(); await page.getByRole('dialog', { name: '改动比较范围', exact: true }).getByRole('button', { name: '未暂存与已暂存', exact: true }).click()
  const commit = page.getByRole('tabpanel', { name: '提交', exact: true }); await expect(commit).toBeVisible(); await commit.getByRole('button', { name: '未暂存 src/main.ts', exact: true }).click(); await expect(commit.getByRole('region', { name: '提交差异', exact: true })).toContainText('value0 = 42'); await shot('commit-light')
  await page.emulateMedia({ colorScheme: 'dark', reducedMotion: 'reduce' }); files = await openWorkspace(page, '文件'); await shot('file-dark')
  await files.getByRole('button', { name: '切换文件目录', exact: true }).click(); await expect(files.getByRole('tree')).toBeVisible()
  await page.setViewportSize({ width: 1800, height: 960 }); await page.evaluate(() => localStorage.setItem('kona.layout.split', '35')); await page.reload(); await page.getByRole('button', { name: '检查工作区', exact: true }).click(); files = await openWorkspace(page, '文件'); await expect(files.getByRole('region', { name: '文件预览', exact: true })).toContainText('value0 = 42'); await overflow(); await shot('file-wide')
  await page.setViewportSize({ width: 390, height: 844 }); await openWorkspace(page, '文件'); await overflow(); await shot('file-narrow')
  changes = await openWorkspace(page, '改动'); await changes.getByRole('button', { name: 'src/main.ts', exact: true }).click(); await expect(changes.getByRole('region', { name: '文件差异', exact: true })).toContainText('+export const value0 = 42'); await overflow(); await shot('changes-narrow')
  assert.equal(readFileSync(join(project, 'src/main.ts'), 'utf8'), source.replace('value0 = 0', 'value0 = 42')); assert.equal((await page.evaluate(id => window.desktop.session(id), sessionId)).items.length, 0)
  assert.deepEqual(errors, []); report.passed = true; report.checks = ['compact workspace and filename tabs with full-path accessible names', 'file tab arrows/Home keep keyboard focus', 'directory collapse gives space to the file and survives view switches', 'unsaved editor survives menu navigation and close cancel', 'change rows expand/collapse and next/previous navigate', 'diff opens original file and returns to review', 'Git preview and actual files unchanged', 'wide directory/editor columns and light/dark/narrow geometry', 'no model task or message sent']
} catch (error) { report.error = String(error); if (page) await shot('failure').catch(() => {}); throw error }
finally { if (app) { await app.evaluate(({ dialog }) => { dialog.showMessageBoxSync = () => 1 }).catch(() => {}); await app.close() }; if (server) await server.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true }) }
console.log('PASS: compact side workspace, full-height files, directory toggle, file-tab keyboard, review navigation, drafts and layouts')
