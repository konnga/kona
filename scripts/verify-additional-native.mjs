// Live local runtimes and configured models. Only test-created conversations are read.
import { mkdtempSync, mkdirSync, realpathSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomBytes } from 'node:crypto'
import assert from 'node:assert/strict'
import { ClaudeDriver } from '../src/service/agents/claude.ts'
import { AcpDriver } from '../src/service/agents/acp.ts'
import { ClaudeHistory } from '../src/service/agents/claude-history.ts'
import { AcpHistory } from '../src/service/agents/acp-history.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const root = process.cwd(), home = realpathSync(mkdtempSync(join(tmpdir(), 'kona-additional-native-')))
mkdirSync(join(root, '.verification'), { recursive: true })
const reports = []
for (const agent of (process.env.KONA_HISTORY_AGENT ? ['antigravity', 'claude'].filter(agent => agent === process.env.KONA_HISTORY_AGENT) : ['antigravity', 'claude'])) {
  const command = await findExecutable(agent === 'claude' ? 'claude' : 'agy')
  const report = { agent, date: new Date().toISOString(), installed: !!command, nativeCreated: false, modelReply: false, listed: false, historyRead: false, nativeResume: false, failure: '' }; reports.push(report)
  if (!command) continue
  const cwd = join(home, agent); mkdirSync(cwd)
  const Driver = agent === 'claude' ? ClaudeDriver : AcpDriver, token = `NATIVE_${randomBytes(4).toString('hex')}`
  let driver, reader, nativeId = '', timer, replies = []
  const emit = event => {
    if (event.type === 'native') nativeId = event.id
    if (event.type === 'item' && event.item.kind === 'assistant') replies.push(event.item.text)
    if (event.type === 'item' && event.item.state === 'pending' && event.item.requestId) driver.answer({ sessionId: '', requestId: event.item.requestId, allowed: false })
  }
  try {
    driver = new Driver({ command, cwd, nativeId: null, model: '' }, emit)
    timer = setTimeout(() => driver.dispose(), 45000)
    await driver.ready()
    try { await driver.prompt(`Remember ${token} for our next turn. Reply only SAVED. Do not use tools.`); report.modelReply = replies.some(text => text.includes('SAVED')) }
    catch { report.failure = 'Model request did not complete within the verification window; native history is checked separately.' }
    clearTimeout(timer); driver.dispose(); await driver.process.closed
    assert(nativeId); report.nativeCreated = true
    reader = agent === 'claude' ? new ClaudeHistory(cwd) : new AcpHistory(command, cwd)
    const list = await reader.list(); assert(list.threads.some(thread => thread.id === nativeId)); report.listed = true
    const history = await reader.read(nativeId)
    assert(history.items.some(item => item.kind === 'user' && item.text.includes(token))); report.historyRead = true
    if (report.modelReply) {
      assert(history.items.some(item => item.kind === 'assistant' && item.text.includes('SAVED')))
      await reader.close(); reader = undefined
      replies = []; driver = new Driver({ command, cwd, nativeId, model: '' }, emit)
      timer = setTimeout(() => driver.dispose(), 45000)
      await driver.ready(); await driver.prompt('What token did I ask you to remember? Reply only that token. Do not use tools.')
      assert(replies.some(text => text.trim() === token)); report.nativeResume = true
    }
  } catch (error) { report.failure = (error instanceof assert.AssertionError ? 'Native history assertion failed.' : error.message).slice(0, 400) }
  finally { clearTimeout(timer); driver?.dispose(); await driver?.process.closed; await reader?.close() }
  console.log(JSON.stringify(report))
}
writeFileSync(join(root, '.verification', process.env.KONA_HISTORY_AGENT ? `native-${process.env.KONA_HISTORY_AGENT}-live.json` : 'additional-native-live.json'), JSON.stringify(reports, null, 2))
rmSync(home, { recursive: true, force: true })
if (reports.some(report => !report.listed || !report.historyRead)) process.exitCode = 1
