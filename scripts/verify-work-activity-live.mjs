// Real installed Codex and configured model; ephemeral session, read-only command in a temporary directory.
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'
import { RunActivity } from '../src/service/work-activity.ts'

const command = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!command) throw new Error('Installed Codex is required')
const cwd = await mkdtemp(join(tmpdir(), 'kona-activity-live-'))
const activity = new RunActivity('verification', 'run', cwd), items = new Map(), observations = []
const report = { date: new Date().toISOString(), evidence: 'real installed Codex and configured model, ephemeral native session; actual command events summarized by RunActivity; no Electron UI assertion', passed: false, observations }
let driver, timer
try {
  driver = new CodexDriver({ command, cwd, nativeId: null, model: '', probe: true }, event => {
    if (event.type === 'item') {
      const old = items.get(event.item.key)
      const item = { ...event.item, title: event.item.title || old?.title || '', id: `run:${event.item.key}`, sessionId: 'verification', runId: 'run', createdAt: old?.createdAt ?? Date.now() }
      items.set(event.item.key, item); activity.item(event.item.key, item)
      if (item.state === 'pending') {
        // Only allow the harmless diagnostic command requested below; no broader permission grants.
        const allowed = item.kind === 'approval' && !item.approval && item.text.includes('KONA_ACTIVITY_OK') && item.text.includes('setTimeout')
        driver.answer({ sessionId: 'verification', requestId: item.requestId, allowed })
      }
    } else if (event.type === 'evidence') activity.evidence(event.evidence.key, event.evidence)
    const summary = activity.current()
    if (summary && !observations.some(entry => entry.kind === summary.kind && entry.label === summary.label)) observations.push({ kind: summary.kind, label: summary.label })
  })
  timer = setTimeout(() => driver.dispose(), 90000)
  await driver.ready()
  await driver.prompt('This is an isolated UI activity integration check. Use the command execution tool exactly once to run: node -e \'setTimeout(() => console.log("KONA_ACTIVITY_OK"), 3000)\'. Do not edit files, inspect files, access the network, or run any other tools. If approval is denied, stop. After the command finishes, reply only DONE.')
  assert(observations.some(item => item.kind === 'tool' && item.label.includes('KONA_ACTIVITY_OK')), 'Observed the actual running command in the activity summary')
  assert([...items.values()].some(item => item.kind === 'tool' && item.state === 'done' && item.text.includes('KONA_ACTIVITY_OK')), 'Actual command completed and produced expected output')
  assert.equal(activity.current(), null, 'No completed tool remains current')
  report.passed = true
  console.log('PASS: real Codex command appears while running and clears when completed.')
} catch (error) { report.error = String(error); throw error }
finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/work-activity-live.json', JSON.stringify(report, null, 2))
  await rm(cwd, { recursive: true, force: true })
}
