// Real Electron, preload, service and persistence; synthetic Codex/ACP messages, no cloud model.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-runtime-chat-'))), command = join(home, 'agent')
copyFileSync(join(root, 'tests/fixtures/conversation-stream-agent.mjs'), command); chmodSync(command, 0o755)
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron/preload/backend; Codex and ACP protocol fixture for Codex/Antigravity/DSH, no model call', agents: [] }, errors = []
async function shot(name) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: join(root, `.verification/conversation-runtime-${name}.png`), scale: 'css', animations: 'disabled' }) }
async function menu(name) { await page.getByRole('button', { name: '会话操作', exact: true }).click(); await page.getByRole('menuitem', { name, exact: true }).click() }
try {
 app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(20000); page.on('pageerror', error => errors.push(error.message))
 await page.setViewportSize({ width: 1440, height: 900 })
 await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
 pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
 // Configure before adding projects, which starts background native-history discovery.
 await page.evaluate(async command => { for (const id of ['codex', 'antigravity', 'dsh']) await window.desktop.configureAgent(id, command) }, command)
 for (const agentId of ['codex', 'antigravity', 'dsh']) {
  const cwd = join(home, agentId); mkdirSync(cwd)
  const session = await page.evaluate(async ({ agentId, cwd }) => { const p = await window.desktop.addProject(cwd); const s = await window.desktop.createSession({ projectId: p.id, agentId, historyMode: 'local' }); await window.desktop.rename(s.id, `${agentId} 实时验证`); return s }, { agentId, cwd })
  await page.getByRole('button', { name: `${agentId} 实时验证`, exact: true }).click()
  if (await page.getByRole('button', { name: '关闭工作区', exact: true }).count()) await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('检查工具输入输出')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  const tool = page.locator('.transcript .tool-step').last()
  await tool.getByRole('button', { name: 'cat src/example.ts', exact: true }).click()
  await expect(tool).toContainText('FIRST_OUTPUT'); await expect(tool.locator('.tool-record-label')).toHaveCount(2)
  const viewport = page.locator('.conversation-scroll > .au-scroll-area-viewport')
  await viewport.evaluate(element => { element.scrollTop = 150; element.dispatchEvent(new Event('scroll')) })
  const before = await viewport.evaluate(element => element.scrollTop)
  writeFileSync(join(cwd, '.conversation-release'), 'progress')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).items.find(item => item.kind === 'tool')?.tool?.output, session.id)).toContain('MORE_OUTPUT')
  await expect.poll(() => viewport.evaluate(element => element.scrollTop)).toBe(before)
  writeFileSync(join(cwd, '.conversation-release'), 'complete')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, session.id)).toBe('idle')
  const final = await page.evaluate(id => window.desktop.session(id), session.id)
  const call = final.items.find(item => item.kind === 'tool')
  assert(call.tool.input.includes('cat src/example.ts')); assert(call.tool.output.includes('FINAL_OUTPUT')); assert.equal(call.tool.status, 'done'); assert.equal(final.items.at(-1).turn.status, 'completed')
  const fold = page.getByRole('button', { name: '本轮过程 · 1 次工具调用', exact: true })
  await expect(fold).toBeVisible(); await expect(page.getByText('FINAL_REPLY', { exact: true })).toBeVisible()
  await expect(page.getByText('进度第 1 行', { exact: true })).not.toBeVisible()
  await viewport.evaluate(element => { element.scrollTop = 0 }); await shot(`${agentId}-completed`)
  await fold.click(); await expect(tool).toContainText('FINAL_OUTPUT')
  await menu('查看原生历史')
  if (agentId !== 'dsh') {
    await expect(page.locator('.conversation')).toHaveAttribute('data-history-source', 'native')
    // Native history can now contain an enriched completion row and its own collapsed turn.
    if (await fold.count() && await fold.getAttribute('aria-expanded') !== 'true') await fold.click()
    const nativeTool = page.locator('.transcript .tool-step').last()
    if (await nativeTool.getByRole('button').getAttribute('aria-expanded') !== 'true') await nativeTool.getByRole('button').click()
    await expect(nativeTool).toContainText('cat src/example.ts'); await expect(nativeTool).toContainText('FINAL_OUTPUT')
    await menu('查看运行记录')
    await expect(fold).toHaveAttribute('aria-expanded', 'true')
  } else {
    await expect(page.locator('.conversation')).toHaveAttribute('data-history-source', 'runtime')
    await expect(page.getByText('FINAL_REPLY', { exact: true })).toBeVisible()
  }
  // The DSH fixture deliberately exposes only ACP. Its real read-only history is tested separately.
  rmSync(join(cwd, '.conversation-release'))
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('停止测试')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).items.filter(item => item.kind === 'tool').length, session.id)).toBe(2)
  await page.getByRole('button', { name: '停止生成', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, session.id)).toBe('idle')
  const stopped = await page.evaluate(id => window.desktop.session(id), session.id)
  assert.equal(stopped.items.at(-1).turn.status, 'cancelled')
  assert.equal(stopped.items.filter(item => item.kind === 'tool').at(-1).tool.status, 'cancelled')
  await page.getByRole('textbox', { name: '消息', exact: true }).fill('失败测试')
  await page.getByRole('button', { name: '发送消息', exact: true }).click()
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).items.filter(item => item.kind === 'tool').length, session.id)).toBe(3)
  writeFileSync(join(cwd, '.conversation-release'), 'fail')
  await expect.poll(() => page.evaluate(async id => (await window.desktop.session(id)).session.state, session.id)).toBe('error')
  const failed = await page.evaluate(id => window.desktop.session(id), session.id)
  assert.equal(failed.items.at(-1).turn.status, 'failed'); assert.equal(failed.items.filter(item => item.kind === 'tool').at(-1).tool.status, 'unknown')
  assert.equal(failed.items.filter(item => item.turn).length, 3)
  report.agents.push({ agentId, inputOutput: true, completed: true, stopped: true, failed: true, scrollPreserved: true, historyRead: agentId !== 'dsh' })
 }
 for (const [name, width, scheme] of [['light', 1440, 'light'], ['dark', 1180, 'dark'], ['narrow', 390, 'dark']]) { await page.setViewportSize({ width, height: 900 }); await page.emulateMedia({ colorScheme: scheme }); await page.locator('.conversation-scroll > .au-scroll-area-viewport').evaluate(element => { element.scrollTop = element.scrollHeight }); await shot(name) }
 assert.deepEqual(errors, []); report.passed = true
 console.log('PASS: live input/output, explicit turn outcomes, stop/failure, source switching and scroll retention for Codex/ACP protocol fixtures.')
} catch (error) { report.error = String(error); if (page) await shot('failure').catch(() => {}); throw error }
finally { writeFileSync(join(root, '.verification/conversation-runtime.json'), JSON.stringify(report, null, 2)); if (app) await app.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; rmSync(home, { recursive: true, force: true }) }
