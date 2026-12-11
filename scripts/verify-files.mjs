import { fileWorkspace, openWorkspace } from './workspace-ui.mjs'
// Real Electron/service and files; assistant output is a declared protocol fixture.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-files-ui-'))), project = join(home, 'project'), command = join(home, 'claude-fixture')
mkdirSync(join(project, 'src'), { recursive: true })
const markdown = '# Result\n\n**Implemented** the task.\n\n```ts\nconst result = "<safe>"\n```\n\n<script>window.KONA_MARKDOWN_XSS = true</script>\n\n![remote](https://example.invalid/track.png)\n\n| Item | Result |\n|---|---|\n| Test | Passed |'
const original = readFileSync(join(root, 'tests/fixtures/claude-agent.mjs'), 'utf8')
writeFileSync(command, original.replaceAll("'你好，Kona'", JSON.stringify(markdown))); chmodSync(command, 0o755)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' })
const source = 'export const count = 1\nexport const label = "safe"\nexport const longLine = "' + 'a'.repeat(200) + '"\n'
writeFileSync(join(project, 'src/main.ts'), source); writeFileSync(join(project, 'README.md'), markdown)
writeFileSync(join(project, 'src/helper.js'), 'export const answer = 42\n')
writeFileSync(join(project, 'mixed.txt'), 'first\r\nsecond\n')
writeFileSync(join(project, '.env'), 'LOCAL_ONLY'); writeFileSync(join(project, 'binary.dat'), Buffer.from([0, 1, 2])); writeFileSync(join(project, 'pixel.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jYuoAAAAASUVORK5CYII=', 'base64'))
writeFileSync(join(home, 'outside.txt'), 'DO_NOT_READ'); symlinkSync(join(home, 'outside.txt'), join(project, 'external.txt'))
git(['init', '-q']); git(['add', '.']); git(['commit', '-qm', 'files baseline'])
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
const prefix = process.env.KONA_EXECUTABLE ? 'packaged-files' : 'files', errors = [], requests = []
const report = { date: new Date().toISOString(), packaged: !!process.env.KONA_EXECUTABLE, evidence: 'real Electron/service/files; assistant protocol fixture', passed: false, checks: [] }
let app, page, pid
async function expectIcon(row, name) {
  const icon = row.locator('img.file-entry-icon')
  await expect(icon).toHaveAttribute('src', new RegExp('/' + name + '\\.svg$'))
  await expect.poll(() => icon.evaluate(image => image.complete && image.naturalWidth > 0)).toBe(true)
}
try {
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message)); page.on('request', request => { if (request.url().includes('example.invalid')) requests.push(request.url()) })
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ command, project }) => { await window.desktop.configureAgent('claude', command); const p = await window.desktop.addProject(project); const s = await window.desktop.createSession({ projectId: p.id, agentId: 'claude', historyMode: 'local' }); await window.desktop.rename(s.id, '文件工作区验证'); return s }, { command, project })
  await page.getByRole('button', { name: '文件工作区验证', exact: true }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('保留原有草稿')
  await openWorkspace(page, '文件')
  const panel = fileWorkspace(page), tree = panel.getByRole('tree', { name: '工作目录文件', exact: true })
  await expect(tree.getByRole('treeitem', { name: 'external.txt', exact: true })).toHaveAttribute('aria-disabled', 'true')
  assert.equal(await tree.getByRole('treeitem', { name: '.git', exact: true }).count(), 0)
  const src = tree.getByRole('treeitem', { name: 'src', exact: true })
  await expectIcon(src, 'folder-src')
  await src.focus(); await page.keyboard.press('ArrowRight')
  await expectIcon(src, 'folder-src-open')
  await expectIcon(tree.getByRole('treeitem', { name: 'main.ts', exact: true }), 'typescript')
  await expectIcon(tree.getByRole('treeitem', { name: 'helper.js', exact: true }), 'javascript')
  await tree.getByRole('treeitem', { name: 'mixed.txt', exact: true }).click()
  await expect(panel.getByRole('textbox', { name: '代码预览', exact: true })).toHaveAttribute('contenteditable', 'false')
  await tree.getByRole('treeitem', { name: 'main.ts', exact: true }).click()
  await expectIcon(panel.getByRole('tab', { name: 'src/main.ts', exact: true }), 'typescript')
  await expect(panel.getByRole('region', { name: '文件编辑', exact: true })).toContainText('export const count = 1')
  await panel.getByRole('button', { name: '选择第 1 行', exact: true }).click(); await panel.getByRole('button', { name: '选择第 2 行', exact: true }).click({ modifiers: ['Shift'] })
  await panel.getByRole('button', { name: '引用选中代码', exact: true }).click(); await expect(panel.getByRole('status')).toContainText('已加入会话草稿')
  assert.equal((await page.evaluate(id => window.desktop.session(id), session.id)).items.length, 0)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await page.screenshot({ path: join(root, `.verification/${prefix}-light.png`), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-dark.png`), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(root, `.verification/${prefix}-narrow.png`), animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  writeFileSync(join(project, 'src/main.ts'), source.replace('count = 1', 'count = 2'))
  await panel.getByRole('button', { name: '引用选中代码', exact: true }).click(); await expect(panel.getByRole('alert')).toContainText('文件已变化')
  await panel.getByRole('button', { name: '刷新文件', exact: true }).click(); await expect(panel.getByRole('region', { name: '文件编辑', exact: true })).toContainText('count = 2')
  await tree.getByRole('treeitem', { name: 'README.md', exact: true }).click(); await panel.getByRole('button', { name: '预览 Markdown', exact: true }).click()
  const md = panel.getByRole('region', { name: 'Markdown 预览', exact: true })
  await expect(md.getByRole('heading', { name: 'Result', exact: true })).toBeVisible(); await expect(md.locator('table')).toBeVisible(); assert.equal(await md.locator('img,script').count(), 0)
  await tree.getByRole('treeitem', { name: 'pixel.png', exact: true }).click(); await expect(panel.getByRole('img', { name: 'pixel.png', exact: true })).toBeVisible()
  await panel.getByRole('button', { name: '文件选项', exact: true }).click()
  await page.getByRole('checkbox', { name: '显示隐藏文件', exact: true }).check()
  await page.getByRole('checkbox', { name: '自动换行', exact: true }).uncheck()
  await page.keyboard.press('Escape'); await tree.getByRole('treeitem', { name: '.env', exact: true }).waitFor()
  assert.equal(await tree.getByRole('treeitem', { name: '.git', exact: true }).count(), 0)
  await panel.getByRole('tab', { name: 'src/main.ts', exact: true }).click(); await expect(panel.getByRole('region', { name: '文件编辑', exact: true })).toContainText('count = 2')
  await page.keyboard.press('Escape')
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue(/保留原有草稿/)
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue(/src\/main.ts/)
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('生成 Markdown 验证回复')
  await page.getByRole('button', { name: '发送消息', exact: true }).click(); await page.getByRole('button', { name: '允许此次操作', exact: true }).click()
  await page.locator('.markdown-message').getByRole('heading', { name: 'Result', exact: true }).waitFor()
  assert.equal(await page.evaluate(() => window.KONA_MARKDOWN_XSS), undefined)
  assert.deepEqual(requests, [])
  await page.screenshot({ path: join(root, `.verification/${prefix}-markdown-light.png`), animations: 'disabled' })
  await page.emulateMedia({ colorScheme: 'dark' }); await page.screenshot({ path: join(root, `.verification/${prefix}-markdown-dark.png`), animations: 'disabled' })
  await page.setViewportSize({ width: 390, height: 844 }); await page.screenshot({ path: join(root, `.verification/${prefix}-markdown-narrow.png`), animations: 'disabled' })
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
  await page.setViewportSize({ width: 1180, height: 800 }); await page.emulateMedia({ colorScheme: 'light' })
  await page.getByRole('button', { name: '会话操作', exact: true }).click(); await page.getByRole('menuitem', { name: /^搜索已加载消息/ }).click()
  await page.getByRole('searchbox', { name: '搜索已加载消息', exact: true }).fill('Implemented')
  await expect(page.locator('.message-search [aria-live]')).toHaveText('1 / 1')
  await page.getByRole('button', { name: '引用此消息', exact: true }).click()
  await expect(page.getByRole('textbox', { name: '消息', exact: true })).toHaveValue(/关于以下消息/)
  await page.getByRole('searchbox', { name: '搜索已加载消息', exact: true }).fill('no-such-message')
  await expect(page.getByText('已加载消息中没有匹配结果。', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: '关闭消息搜索', exact: true }).click()
  const saved = await page.evaluate(() => localStorage.getItem('kona.files'))
  assert(saved.includes('src/main.ts')); assert(!saved.includes('export const')); assert(!saved.includes('LOCAL_ONLY'))
  await app.close()
  app = await _electron.launch({ executablePath: process.env.KONA_EXECUTABLE || require('electron'), args: process.env.KONA_EXECUTABLE ? [] : [root], env })
  page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
  await page.getByRole('button', { name: '文件工作区验证', exact: true }).click()
  await openWorkspace(page, '文件')
  const restored = fileWorkspace(page)
  await restored.getByRole('tab', { name: 'src/main.ts', exact: true }).waitFor()
  await expect(restored.getByRole('region', { name: '文件编辑', exact: true })).toContainText('count = 2')
  await expect(restored.locator('.cm-content')).not.toHaveClass(/cm-lineWrapping/)
  assert.deepEqual(errors, [])
  report.checks = ['lazy tree and keyboard navigation', 'symlinks disabled and Git internals excluded', 'text and raster previews', 'line range reference only appends to existing draft', 'stale file reference rejected', 'file refresh and tab switching', 'file tabs restored after window restart with paths only persisted', 'hidden files explicit toggle', 'Markdown HTML inert and no remote image requests', 'loaded-message search and quote', 'desktop/dark/narrow']
  report.passed = true
} finally {
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }
  for (let i = 0; pid && i < 200; i++) { try { process.kill(pid, 0) } catch { pid = undefined; break }; await new Promise(resolve => setTimeout(resolve, 50)) }
  if (pid) throw new Error(`Backend still running; retained ${home}`)
  writeFileSync(join(root, `.verification/${prefix}.json`), JSON.stringify(report, null, 2)); rmSync(home, { recursive: true, force: true })
}
console.log('PASS: file tree, previews, references, Markdown safety, loaded-message search and desktop/dark/narrow.')
