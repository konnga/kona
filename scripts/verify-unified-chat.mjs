// Real Electron/preload/backend; DSH native event protocol fixture, no model request or user history.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
const root = fileURLToPath(new URL('..', import.meta.url)), require = createRequire(import.meta.url)
const home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-unified-chat-'))), project = join(home, 'Kona'), command = join(home, 'dsh')
mkdirSync(project); mkdirSync(join(root, '.verification'), { recursive: true }); copyFileSync(join(root, 'tests/fixtures/dsh-history-agent.mjs'), command); chmodSync(command, 0o755)
const metadata = id => ({ header: { id, cwd: project, createdAt: 1 }, title: id === 'main' ? '统一聊天验证' : '另一个会话', persisted: true, live: false, sizeBytes: 2048 })
const context = 'Time sampled while preparing turn 7: original time and timezone', error = 'SyntaxError: identifier f has already been declared\nFULL_DETAIL_SECOND_LINE\nFile sandbox: danger-full-access.'
const event = (seq, type, data) => ({ seq, time: seq + 1, type, data })
const events = [
 event(0, 'session/title', { title: '统一聊天验证' }),
 event(1, 'user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '开始检查项目' }] }),
 event(2, 'user/message', { source: { kind: 'context' }, content: [{ type: 'text', text: context }] }),
 event(3, 'assistant/message', { message: { content: [{ type: 'reasoning', text: '检查配置与命令' }, { type: 'tool-call', id: 'read', name: 'Read', arguments: '{"path":"src/main.ts"}' }] } }),
 event(4, 'tool/result', { message: { toolCallId: 'read', content: [{ type: 'text', text: 'EXACT_READ_RESULT' }] } }),
 event(5, 'assistant/message', { message: { content: [{ type: 'tool-call', id: 'check', name: 'Check', arguments: '{"command":"pnpm check"}' }] } }),
 event(6, 'tool/result', { message: { toolCallId: 'check', content: [{ type: 'text', text: 'CHECK_PASSED' }] } }),
 event(7, 'assistant/message', { message: { content: [{ type: 'text', text: '配置已核对，继续检查运行结果。' }] } }),
 event(8, 'assistant/message', { message: { content: [{ type: 'tool-call', id: 'run', name: 'Run', arguments: '{"command":"node script.mjs"}' }] } }),
 event(9, 'tool/result', { message: { toolCallId: 'run', isError: true, content: [{ type: 'text', text: error }] } }),
 event(10, 'turn/end', { reason: { kind: 'interrupted' } }),
]
writeFileSync(join(project, '.dsh-history-fixture.json'), JSON.stringify({ sessions: [metadata('main'), metadata('other')], events: { main: events, other: [event(0, 'session/title', { title: '另一个会话' }), event(1, 'user/message', { source: { kind: 'user' }, content: [{ type: 'text', text: '另一个会话内容' }] })] } }))
const env = { ...process.env, KONA_HOME: join(home, 'data'), KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
let app, page, pid
const errors = [], report = { date: new Date().toISOString(), passed: false, evidence: 'real Electron and backend; DSH protocol fixture; no model call', checks: [] }
async function menu(name) { await page.getByRole('button', { name: '会话操作', exact: true }).click(); await page.getByRole('menuitem', { name, exact: true }).click() }
async function shot(name) { assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false); await page.screenshot({ path: join(root, `.verification/unified-chat-${name}.png`), scale: 'css', animations: 'disabled' }) }
try {
 app = await _electron.launch({ executablePath: require('electron'), args: [root], env }); page = await app.firstWindow(); page.setDefaultTimeout(15000); page.on('pageerror', e => errors.push(e.message))
 await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light' })
 await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
 pid = JSON.parse(readFileSync(join(env.KONA_HOME, 'service.json'), 'utf8')).pid
 const p = await page.evaluate(async ({ project, command }) => { await window.desktop.configureAgent('dsh', command); return window.desktop.addProject(project) }, { project, command })
 await page.getByRole('combobox', { name: 'Agent', exact: true }).click(); await page.getByRole('option', { name: /^DeepSeek Harness/ }).click()
 await page.getByRole('button', { name: '查看 Kona 的原生会话', exact: true }).click()
 await page.getByRole('button', { name: /^统一聊天验证/ }).click()
 const preview = page.getByRole('dialog', { name: '统一聊天验证', exact: true })
 await expect(preview.getByText(context, { exact: true })).not.toBeVisible()
 await expect(preview.getByRole('button', { name: '执行过程 · 2 次工具调用', exact: true })).toBeVisible()
 await preview.getByRole('button', { name: '逐条记录', exact: true }).click()
 await expect(preview.getByText(context, { exact: true })).toBeVisible()
 await expect(preview.locator('.tool-step')).toHaveCount(6)
 await preview.getByRole('button', { name: '在 Kona 中继续', exact: true }).click()
 await expect(page.locator('.conversation-heading')).toContainText('统一聊天验证')
 await page.getByRole('button', { name: '关闭工作区', exact: true }).click()
 const transcript = page.locator('.transcript')
 await expect(transcript.getByText(context, { exact: true })).not.toBeVisible()
 await expect(transcript.getByRole('alert')).toHaveText('SyntaxError: identifier f has already been declared')
 await expect(transcript.getByRole('button', { name: '原生历史尚未记录轮次结束', exact: true })).toBeVisible()
 await expect(transcript.getByText('interrupted', { exact: true })).not.toBeVisible()
 await shot('light')
 const group = transcript.getByRole('button', { name: '执行过程 · 2 次工具调用', exact: true })
 await group.click(); await transcript.getByRole('button', { name: 'Read', exact: true }).click()
 const read = transcript.locator('.tool-step').filter({ has: page.getByRole('button', { name: 'Read', exact: true }) })
 await expect(read).toContainText('src/main.ts'); await expect(read).toContainText('EXACT_READ_RESULT')
 await transcript.getByRole('button', { name: 'Run', exact: true }).click()
 const failed = transcript.locator('.tool-step[data-state="error"]')
 await expect(failed).toContainText('node script.mjs'); await expect(failed).toContainText('FULL_DETAIL_SECOND_LINE')
 await group.click(); await group.click(); await expect(read.getByText('EXACT_READ_RESULT', { exact: true })).toBeVisible()
 await page.evaluate(async projectId => { await window.desktop.linkNativeSession({ projectId, agentId: 'dsh', nativeId: 'other' }) }, p.id)
 await page.getByRole('button', { name: '另一个会话', exact: true }).click()
 await page.getByRole('button', { name: '统一聊天验证', exact: true }).click()
 await expect(group).toHaveAttribute('aria-expanded', 'true'); await expect(read.getByText('EXACT_READ_RESULT', { exact: true })).toBeVisible()
 await menu('查看逐条记录')
 await expect(transcript.locator('.tool-step')).toHaveCount(6)
 await expect(transcript.getByText(context, { exact: true })).toBeVisible()
 await expect(transcript.getByText(error, { exact: true })).toBeVisible()
 await expect(transcript.getByText('interrupted', { exact: true })).toBeVisible()
 await shot('records')
 await menu('返回精简会话'); await expect(group).toHaveAttribute('aria-expanded', 'true')
 await group.click()
 await menu(/^搜索已加载消息/); await page.getByRole('searchbox', { name: '搜索已加载消息', exact: true }).fill('Time sampled')
 await expect(transcript.getByText(context, { exact: true })).toBeVisible()
 await page.getByRole('button', { name: '关闭消息搜索', exact: true }).click()
 await expect(transcript.getByText(context, { exact: true })).not.toBeVisible(); await expect(group).toHaveAttribute('aria-expanded', 'false')
 await transcript.getByRole('button', { name: 'Run', exact: true }).click()
 for (const [name, width, scheme] of [['dark', 1180, 'dark'], ['narrow', 390, 'dark']]) { await page.setViewportSize({ width, height: 960 }); await page.emulateMedia({ colorScheme: scheme }); await shot(name) }
 assert.deepEqual(errors, [])
 const calls = readFileSync(join(project, '.dsh-history-calls.jsonl'), 'utf8').trim().split('\n').map(line => JSON.parse(line))
 assert(calls.every(call => ['launch', 'stat', 'listSessions', 'readTitleSnapshots', 'readSession'].includes(call.method)))
 report.passed = true; report.checks = ['DSH context remains accessible but collapsed', 'tool input/output paired and counted once', 'failed tools stay visible with full expandable details', 'record view preserves loaded ordering', 'search reveals context without changing saved disclosure state', 'disclosure state survives unmounts/session switching', 'native preview and main conversation share presentation', 'desktop/light/dark/narrow', 'no Agent/model execution']
 console.log('PASS: unified conversation projection, native preview, paired calls, raw records, search and layouts; DSH protocol fixture only.')
} catch (error) { report.error = String(error); if (page) await shot('failure').catch(() => {}); throw error }
finally { writeFileSync(join(root, '.verification/unified-chat.json'), JSON.stringify(report, null, 2)); if (app) await app.close(); if (pid) { try { process.kill(pid, 'SIGTERM') } catch {} }; rmSync(home, { recursive: true, force: true }) }
