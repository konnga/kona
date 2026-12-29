// Real installed DSH and Electron, driven by an isolated local model endpoint.
import { _electron, expect } from '@playwright/test'
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { Store } from '@kona/service/store'
const require = createRequire(import.meta.url)
const home = mkdtempSync(join(tmpdir(), 'kona-live-output-ui-')), data = join(home, 'data'), project = join(home, 'project')
mkdirSync(project); mkdirSync('.verification', { recursive: true })
const store = new Store(data), p = store.addProject(project)
const command = process.env.KONA_DSH_BINARY ?? '/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'
store.setSetting('agent.dsh.command', command); store.close()
const report = { evidence: 'real DSH and Electron with an isolated local model endpoint, no cloud requests', passed: false, readings: [], checks: [] }
let app, page, pid, finished = false, requests = 0, serverFailure
const server = createServer(async (req, res) => {
  try {
    const parts = []; for await (const part of req) parts.push(part)
    if (req.url.includes('count_tokens')) { res.end(JSON.stringify({ input_tokens: 10 })); return }
    assert(req.url.includes('messages'), req.url)
    const body = JSON.parse(Buffer.concat(parts).toString()); requests++
    assert.equal(req.headers['x-api-key'], 'LOCAL_ONLY')
    res.writeHead(200, { 'Content-Type': 'text/event-stream' })
    const event = value => res.write('event: ' + value.type + '\ndata: ' + JSON.stringify(value) + '\n\n')
    event({ type: 'message_start', message: { id: 'msg_' + requests, type: 'message', role: 'assistant', model: body.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 10, output_tokens: 1 } } })
    event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } })
    let index = 0
    while (!finished && !res.destroyed && index < 100) {
      event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: index++ % 2 ? 'More streamed content is arriving. ' : 'Streaming a live response. ' } })
      await new Promise(resolve => setTimeout(resolve, 400))
    }
    if (!res.destroyed) {
      event({ type: 'content_block_stop', index: 0 })
      event({ type: 'message_delta', delta: { stop_reason: 'end_turn', stop_sequence: null }, usage: { output_tokens: 100 } })
      event({ type: 'message_stop' }); res.end()
    }
  } catch (error) { serverFailure = error; res.end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const env = { ...process.env, KONA_HOME: data, KONA_TEST_MODE: '1' }; delete env.ELECTRON_RUN_AS_NODE
try {
  app = await _electron.launch({ executablePath: require('electron'), args: [process.cwd()], env })
  page = await app.firstWindow(); page.setDefaultTimeout(15000)
  const errors = []; page.on('pageerror', error => errors.push(error.message))
  await expect.poll(() => page.evaluate(async () => { try { return (await window.desktop.snapshot()).agents.length } catch { return 0 } }), { timeout: 30000 }).toBeGreaterThan(0)
  pid = JSON.parse(readFileSync(join(data, 'service.json'), 'utf8')).pid
  const session = await page.evaluate(async ({ projectId, endpoint }) => {
    const profile = await window.desktop.createAgentProfile({ agentId: 'dsh', name: 'local', kind: 'api', endpoint, model: '["deepseek-official","deepseek-v4-flash"]', apiKey: 'LOCAL_ONLY' })
    await window.desktop.selectAgentProfile('dsh', profile.id)
    const session = await window.desktop.createSession({ projectId, agentId: 'dsh', historyMode: 'native' })
    await window.desktop.rename(session.id, '实时速度验证')
    return session
  }, { projectId: p.id, endpoint: 'http://127.0.0.1:' + server.address().port })
  await page.getByRole('button', { name: '实时速度验证', exact: true }).click()
  await page.setViewportSize({ width: 1440, height: 960 }); await page.emulateMedia({ colorScheme: 'light', reducedMotion: 'reduce' })
  await page.evaluate(id => window.desktop.send(id, 'Return the streamed text. Do not use tools.'), session.id)
  const speed = page.locator('.session-output-rate[data-live]')
  await expect(speed).toContainText('≈', { timeout: 30000 })
  assert.equal(finished, false)
  assert.equal(await page.locator('.turn-completion').count(), 0)
  for (let i = 0; i < 3; i++) { report.readings.push(await speed.innerText()); await page.waitForTimeout(1100) }
  assert(new Set(report.readings).size > 1, JSON.stringify(report.readings))
  const shot = async name => {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), false)
    await expect(speed).toBeVisible()
    await page.screenshot({ path: '.verification/live-output-' + name + '.png', animations: 'disabled' })
  }
  await shot('light')
  await page.getByRole('button', { name: '查看上下文与 token 用量', exact: true }).click()
  await expect(page.getByRole('dialog')).toContainText('当前生成速度（估算）')
  await page.keyboard.press('Escape')
  await page.emulateMedia({ colorScheme: 'dark' }); await shot('dark')
  await page.getByRole('textbox', { name: '消息', exact: true }).focus()
  await page.setViewportSize({ width: 390, height: 844 }); await shot('narrow')
  await page.setViewportSize({ width: 1440, height: 960 })
  finished = true
  await expect(speed).toHaveCount(0)
  await expect.poll(async () => (await page.evaluate(id => window.desktop.session(id), session.id)).session.state).toBe('idle')
  await expect(page.locator('.session-output-rate')).not.toContainText('≈')
  const metrics = await page.evaluate(id => window.desktop.sessionMetrics(id), session.id)
  assert.equal(metrics.live, undefined); assert.equal(metrics.usage.decode.output, 100)
  await page.screenshot({ path: '.verification/live-output-completed.png' })
  finished = false
  await page.evaluate(id => window.desktop.send(id, 'Stream again. Do not use tools.'), session.id)
  await expect(speed).toContainText('≈')
  await page.evaluate(id => window.desktop.stop(id), session.id)
  await expect(speed).toHaveCount(0)
  assert.equal((await page.evaluate(id => window.desktop.sessionMetrics(id), session.id)).live, undefined)
  assert.deepEqual(errors, []); if (serverFailure) throw serverFailure
  report.passed = true
  report.checks = ['updates during first model call', 'estimate marker and details', 'desktop light and dark', '390px narrow without overflow', 'settlement replaces estimate with measured sample', 'stop clears live estimate']
} catch (error) {
  report.error = String(error)
  if (page) await page.screenshot({ path: '.verification/live-output-failure.png' }).catch(() => {})
  throw error
} finally {
  finished = true
  if (app) await app.close()
  if (pid) { try { process.kill(pid, 'SIGTERM'); for (let i = 0; i < 120; i++) { await new Promise(resolve => setTimeout(resolve, 50)); process.kill(pid, 0) } } catch {} }
  server.closeAllConnections(); await new Promise(resolve => server.close(resolve))
  writeFileSync('.verification/live-output-ui.json', JSON.stringify(report, null, 2))
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
}
console.log('PASS: native DSH live TPS, completion, cancellation and three layouts')
