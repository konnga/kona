// Real Electron, preload and scoped filesystem; seeded transcript, no model response claimed.
import { _electron, expect } from '@playwright/test'
import { createServer } from 'vite'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, realpathSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { Store } from '../src/service/store.ts'
import { importAttachment } from '../src/service/attachments.ts'
const root = process.cwd(), require = createRequire(import.meta.url), home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-reading-'))), project = join(home, 'project'), data = join(home, 'data')
mkdirSync(join(project, 'src'), { recursive: true }); mkdirSync('.verification', { recursive: true })
const source = Array.from({ length: 120 }, (_, i) => `export const value${i + 1} = ${i + 1}`).join('\n')
writeFileSync(join(project, 'src/example.ts'), source)
const git = args => execFileSync('git', ['-c', 'core.hooksPath=/dev/null', '-c', 'user.name=Kona Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: project, stdio: 'pipe' }).toString().trim()
git(['init', '-qb', 'main']); git(['add', '.']); git(['commit', '-qm', 'baseline']); const baseCommit = git(['rev-parse', 'HEAD'])
writeFileSync(join(project, 'src/example.ts'), source.replace('value42 = 42', 'value42 = 43'))
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
writeFileSync(join(project, 'preview.png'), Buffer.from(png, 'base64'))
const store = new Store(data), p = store.addProject(project), session = store.createSession(p.id, 'codex', '', { cwd: project, baseCommit, worktree: false })
store.rename(session.id, '会话阅读验证')
const attachment = await importAttachment(store, { name: 'brief.txt', data: Buffer.from('ATTACHMENT_REAL_CONTENT\n<script>inert</script>').toString('base64') })
const run = store.startRun(session.id, '查看文件', [attachment]); const time = Date.now() + 1000
const messageTime = index => time + index * 60_000
for (let i = 0; i < 240; i++) store.put({ id: `history-${i}`, sessionId: session.id, runId: run, kind: i % 2 ? 'assistant' : 'user', title: '', text: `SEARCH_MARKER ${String(i).padStart(3, '0')}\n历史消息正文`, state: 'done', createdAt: messageTime(i) })
store.put({ id: 'files', sessionId: session.id, runId: run, kind: 'tool', title: '文件改动', text: 'VENDOR_CHANGE_RECORD', state: 'done', createdAt: messageTime(241), tool: { phase: 'complete', output: 'VENDOR_CHANGE_RECORD', files: [{ path: join(project, 'src/example.ts'), change: 'update' }] } })
const code = Array.from({ length: 48 }, (_, i) => `const row${i} = "line ${i}";`).join('\n')
const text = `已完成文件调整。\n\n[查看第 42 行](<${join(project, 'src/example.ts')}:42>)\n\n[相对路径](src/example.ts)\n\n[不可读取](../../outside.txt)\n\n![项目预览](preview.png) ![远程图片](https://example.invalid/tracker.png)\n\n\`\`\`typescript\n${code}\n\`\`\`\n\n| 类型 | 状态 |\n| --- | --- |\n| 文件 | 已更新 |`
store.put({ id: 'rich', sessionId: session.id, runId: run, kind: 'assistant', title: '', text, state: 'done', createdAt: messageTime(242), attachments: [attachment] })
store.endRun(run, 'completed'); store.state(session.id, 'idle'); store.close()
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid, vite; const errors = [], requests = []
const report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron and filesystem; seeded transcript, no model response', checks: [] }
async function shot(name) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: `.verification/conversation-reading-${name}.png`, animations: 'disabled', scale: 'css' }) }
async function menu(name) { await page.getByRole('button', { name: '会话操作', exact: true }).click(); await page.getByRole('menuitem', { name, exact: true }).click() }
async function expectFullTrail(rail, count) {
 await expect(rail.locator('.trail-tick')).toHaveCount(count)
 await expect(rail.locator('.au-scroll-area')).toHaveCount(0)
 assert(await rail.evaluate(element => {
   const { top, bottom } = element.getBoundingClientRect()
   return [...element.querySelectorAll('.trail-tick')].every(tick => {
     const bounds = tick.getBoundingClientRect()
     return bounds.height > 0 && bounds.top >= top && bounds.bottom <= bottom
   })
 }), 'every trail tick fits inside the conversation')
}
async function hoverTrail(marker, createdAt) {
 await marker.hover()
 const stamp = marker.locator('time'), tick = marker.locator('.trail-tick')
 await expect(stamp).toBeVisible()
 await expect(stamp).toHaveText(/^\d{2}:\d{2}$/)
 const previewTime = page.getByRole('dialog', { name: '轮次预览' }).locator('time')
 await expect(previewTime).toHaveAttribute('datetime', new Date(createdAt).toISOString())
 const timeBox = await stamp.boundingBox(), tickBox = await tick.boundingBox()
 assert(timeBox && tickBox && timeBox.x + timeBox.width <= tickBox.x, 'marker time is to the left of the tick')
}
try {
 if (process.env.KONA_VERIFY_DEV === '1') {
   vite = await createServer({ configFile: join(root, 'vite.renderer.config.ts'), server: { host: '127.0.0.1', port: 0 } })
   await vite.listen()
   env.ELECTRON_RENDERER_URL = vite.resolvedUrls.local[0]
 }
 app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message)); page.on('request', request => requests.push(request.url()))
 await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light' })
 await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).sessions.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
 pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
 await page.locator('.navigation').getByRole('button', { name: '会话阅读验证', exact: true }).click()
 if (await page.getByRole('button', { name: '关闭工作区', exact: true }).count()) await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
 const transcript = page.locator('.transcript'), viewport = page.locator('.conversation-scroll > .au-scroll-area-viewport')
 const timeline = transcript.locator('.conversation-timeline'), rows = timeline.locator(':scope > .conversation-row')
 const pageSize = async () => Number(await timeline.getAttribute('data-entry-count'))
 const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
 const loadEarlier = async () => {
   const before = await pageSize()
   await viewport.evaluate(el => { el.scrollTop = 300 })
   await settle()
   const first = rows.first(), id = await first.getAttribute('data-entry-id')
   const expectedTop = (await first.boundingBox()).y + await viewport.evaluate(el => el.scrollTop)
   await viewport.evaluate(el => { el.scrollTop = 0 })
   await expect.poll(pageSize).toBeGreaterThan(before)
   await settle()
   const actualTop = (await timeline.locator(`[data-entry-id="${id}"]`).boundingBox()).y
   assert(Math.abs(actualTop - expectedTop) < 3, `older page moved ${id} from ${expectedTop} to ${actualTop}`)
   assert(await rows.count() < before, 'paging must not mount the full history')
 }
 await expect.poll(pageSize).toBe(80)
 assert(await rows.count() < 40)
 await expect(transcript.getByText('SEARCH_MARKER 000', { exact: false })).toHaveCount(0)
 await expect(transcript.locator('.tok-keyword')).toHaveCount(16)
 assert(await transcript.locator('.tok-keyword').first().evaluate(el => getComputedStyle(el).color !== getComputedStyle(el.parentElement).color), 'syntax color must be visible, not just token spans')
 await expect(transcript.locator('.markdown-code pre')).not.toContainText('row47')
 await app.evaluate(({ BrowserWindow }) => { const win = BrowserWindow.getAllWindows()[0]; win.show(); win.focus() })
 await transcript.getByRole('button', { name: '复制代码', exact: true }).click()
 await expect(transcript.getByRole('status')).toContainText('代码已复制')
 await expect.poll(() => app.evaluate(({ clipboard }) => clipboard.readText())).toBe(code)
 await transcript.getByRole('button', { name: '展开完整代码（48 行）', exact: true }).click()
 await expect(transcript.locator('.markdown-code pre')).toContainText('row47')
 await transcript.getByRole('button', { name: '收起代码', exact: true }).click()
 await transcript.getByRole('button', { name: '预览图片 项目预览', exact: true }).click()
 await expect(transcript.locator('img[alt="项目预览"]')).toBeVisible()
 await expect.poll(() => transcript.locator('img[alt="项目预览"]').evaluate(img => img.naturalWidth)).toBe(1)
 assert(!requests.some(url => url.includes('example.invalid')))
 await transcript.getByRole('button', { name: '预览附件 brief.txt', exact: true }).click()
 await expect(transcript).toContainText('ATTACHMENT_REAL_CONTENT')
 assert.equal(await transcript.locator('script').count(), 0)
 await transcript.getByRole('button', { name: '查看第 42 行', exact: true }).click()
 const files = page.locator('.file-panel:visible')
 await expect(files.locator('.cm-content')).toContainText('value42 = 43')
 await expect.poll(() => files.locator('.code-editor > .au-scroll-area-viewport').evaluate(el => el.scrollTop)).toBeGreaterThan(0)
 await expect(page.getByRole('tablist', { name: '工作区视图' }).getByRole('tab', { name: 'project', exact: true })).toBeVisible()
 await transcript.getByRole('button', { name: '查看当前差异 src/example.ts', exact: true }).click()
 await expect(page.locator('.review-diff-content:visible')).toContainText('value42 = 43')
 await expect(page.locator('.review-diff-content:visible')).toContainText('value42 = 42')
 await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
 await loadEarlier()
 assert.equal(await pageSize(), 140)
 const searchTop = await viewport.evaluate(el => el.scrollTop)
 await menu(/^搜索已加载消息/); await page.getByRole('searchbox', { name: '搜索已加载消息', exact: true }).fill('SEARCH_MARKER')
 await expect(transcript.locator('[data-search-current]')).toContainText('SEARCH_MARKER 000')
 assert(await transcript.locator('.conversation-row').count() <= 80)
 await page.getByRole('button', { name: '下一个匹配', exact: true }).click()
 await expect(transcript.locator('[data-search-current]')).toContainText('SEARCH_MARKER 001')
 await page.getByRole('button', { name: '上一个匹配', exact: true }).click(); await page.getByRole('button', { name: '上一个匹配', exact: true }).click()
 await expect(transcript.locator('[data-search-current]')).toContainText('SEARCH_MARKER 239')
 assert(await transcript.locator('.conversation-row').count() <= 80)
 await page.getByRole('button', { name: '关闭消息搜索', exact: true }).click()
 await expect.poll(pageSize).toBe(140)
 await expect.poll(async () => Math.abs(await viewport.evaluate(el => el.scrollTop) - searchTop)).toBeLessThan(3)
 await viewport.evaluate(el => { el.scrollTop = el.scrollHeight })
 await transcript.getByRole('button', { name: '查看第 42 行', exact: true }).scrollIntoViewIfNeeded()
 await shot('light')
 const rail = page.getByRole('navigation', { name: '会话轨迹' })
 const marker = rail.locator('[data-stop="history-236"]'), neighbor = rail.locator('[data-stop="history-238"] time')
 const handle = page.getByRole('separator', { name: '会话区右侧宽度' })
 await handle.hover()
 await page.mouse.down()
 try {
   await expect(handle).toHaveAttribute('data-dragging', 'true')
   await expect.poll(() => handle.evaluate(element => getComputedStyle(element, '::after').opacity)).toBe('1')
   await shot('width-handle')
 } finally { await page.mouse.up() }
 for (const [name, width, scheme] of [['light', 1440, 'light'], ['dark', 1180, 'dark'], ['narrow', 390, 'dark']]) {
   await page.setViewportSize({ width, height: 960 }); await page.emulateMedia({ colorScheme: scheme })
   await transcript.locator('.markdown-code').scrollIntoViewIfNeeded()
   if (name !== 'light') await shot(name)
   await expectFullTrail(rail, 121)
   await expect(marker.locator('time')).toBeHidden()
   await hoverTrail(marker, messageTime(236))
   await expect(neighbor).toBeHidden()
   await expectFullTrail(rail, 121)
   if (name === 'narrow') await expect(handle).toBeHidden()
   await shot(`trail-${name}`)
   await page.mouse.move(width - 1, 1)
   await expect(marker.locator('time')).toBeHidden()
 }
 await page.setViewportSize({ width: 1440, height: 960 })
 const firstMarker = rail.locator('[data-stop="history-0"]')
 await marker.hover()
 await page.mouse.down()
 try {
   const destination = await firstMarker.boundingBox()
   assert(destination)
   await page.mouse.move(destination.x + destination.width / 2, destination.y + destination.height / 2)
   await expect(firstMarker).toHaveAttribute('aria-expanded', 'true')
 } finally { await page.mouse.up() }
 await expect(transcript.getByText('SEARCH_MARKER 000', { exact: false })).toBeInViewport()
 const dsh = join(home, 'dsh-history')
 copyFileSync(join(root, 'tests/fixtures/dsh-history-agent.mjs'), dsh); chmodSync(dsh, 0o755)
 const events = Array.from({ length: 130 }, (_, i) => ({ seq: i, time: messageTime(i), type: i % 2 ? 'assistant/message' : 'user/message', data: i % 2 ? { message: { content: [{ type: 'text', text: `Native page ${i}` }] } } : { source: { kind: 'user' }, content: [{ type: 'text', text: `Native page ${i}` }] } }))
 writeFileSync(join(project, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [{ header: { id: 'paged', cwd: project, createdAt: 1 }, title: '原生分页验证', persisted: true, live: false, sizeBytes: 20000 }], events: { paged: events } }))
 await page.evaluate(async ({ projectId, command }) => { await window.desktop.configureAgent('dsh', command); const linked = await window.desktop.linkNativeSession({ projectId, agentId: 'dsh', nativeId: 'paged' }); await window.desktop.rename(linked.id, '原生分页验证') }, { projectId: p.id, command: dsh })
 await page.locator('.navigation').getByRole('button', { name: '原生分页验证', exact: true }).click()
 await expect(transcript.getByText('Native page 129', { exact: true })).toBeVisible()
 const firstPageCount = await pageSize()
 assert(firstPageCount < 130)
 await page.setViewportSize({ width: 1440, height: 1200 })
 await expectFullTrail(rail, 65)
 await hoverTrail(rail.getByRole('button', { name: /Native page 0$/ }), messageTime(0))
 await expect(rail.getByRole('button', { name: /Native page 2$/ }).locator('time')).toBeVisible()
 await shot('trail-native')
 await page.mouse.move(1439, 1)
 await page.setViewportSize({ width: 1440, height: 960 })
 while (await pageSize() < 130) await loadEarlier()
 await viewport.evaluate(el => { el.scrollTop = 0 })
 await expect(transcript.getByText('Native page 0', { exact: true })).toHaveCount(1)
 await expect(transcript.getByText('Native page 129', { exact: true })).toHaveCount(0)
 await viewport.evaluate(el => { el.scrollTop = el.scrollHeight })
 await expect(transcript.getByText('Native page 129', { exact: true })).toHaveCount(1)
 await viewport.evaluate(el => { el.scrollTop = 300; el.dispatchEvent(new Event('scroll')) })
 await menu(/^搜索已加载消息/); await page.getByRole('searchbox', { name: '搜索已加载消息', exact: true }).fill('Native page 10')
 await expect(transcript.locator('[data-search-current]')).toContainText('Native page 10')
 await page.locator('.navigation').getByRole('button', { name: '会话阅读验证', exact: true }).click()
 await expect(page.getByRole('searchbox', { name: '搜索已加载消息', exact: true })).toHaveCount(0)
 await expect.poll(() => viewport.evaluate(el => el.scrollHeight - el.scrollTop - el.clientHeight)).toBeLessThan(3)
 assert.deepEqual(errors, []); assert(!requests.some(url => url.includes('example.invalid')))
 report.passed = true; report.checks = ['80 initial rows out of 243 records', 'syntax colors, bounded folding and exact full copy', 'real scoped file link and line 42', 'real current Git diff', 'explicit local image and owned attachment preview; no remote image request', 'older-message scroll anchor', 'DSH protocol history pagination preserves anchor and all 130 records', 'all loaded messages searched with 80-row search window and wraparound navigation', 'search close restores expanded message window and scroll position', 'session selection during search resets search and follows the new conversation', 'all trail ticks fit without scrolling and drag to the target prompt', 'prompt timestamps on the trail and preview, including unloaded native history', 'desktop/narrow/dark without overflow']
 console.log('PASS: conversation reading, real files/diff/attachments and bounded rendering.')
} catch (error) { report.error = String(error); if (page) await shot('failure').catch(() => {}); throw error }
finally { writeFileSync('.verification/conversation-reading.json', JSON.stringify(report, null, 2)); if (app) await app.close(); await vite?.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; rmSync(home, { recursive: true, force: true }) }
