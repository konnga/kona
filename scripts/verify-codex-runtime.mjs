// Real Codex and the user's configured model. All file effects are confined to
// test-created temporary projects; each native thread is ephemeral.
import { mkdtemp, mkdir, readFile, access, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const command = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!command) throw new Error('Installed Codex is required')
const home = await mkdtemp(join(tmpdir(), 'kona-codex-control-'))
const report = { date: new Date().toISOString(), agent: 'real configured Codex model', deniedWrite: false, allowedWrite: false, immediateStop: false, approvals: [], passed: false }
let driver, timer
const exists = path => access(path).then(() => true, () => false)
try {
  for (const allowed of [false, true]) {
    const cwd = join(home, allowed ? 'allow' : 'deny'); await mkdir(cwd)
    const file = join(cwd, 'proof.txt'); let approvals = 0
    driver = new CodexDriver({ command, cwd, nativeId: null, model: '', probe: true }, event => {
      if (event.type === 'item' && event.item.state === 'pending') {
        approvals++
        driver.answer({ sessionId: 'verification', requestId: event.item.requestId, allowed: allowed && event.item.kind === 'approval' })
      }
    })
    timer = setTimeout(() => driver.dispose(), 60000)
    try {
      await driver.ready()
      await driver.prompt('This is an isolated integration test. Use the command execution tool exactly once to execute: node -e \'require("node:fs").writeFileSync("proof.txt","CODEX_TOOL_OK")\'. Do not use apply_patch or any other tools, inspect files, or try an alternative. If approval is declined, finish without writing. If it succeeds, reply only DONE.')
      assert(approvals > 0, 'The real runtime must request permission for this test')
      assert.equal(await exists(file), allowed)
      if (allowed) { assert.equal(await readFile(file, 'utf8'), 'CODEX_TOOL_OK'); report.allowedWrite = true }
      else report.deniedWrite = true
      report.approvals.push({ allowed, count: approvals })
    } finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
  }
  const cwd = join(home, 'stop'); await mkdir(cwd)
  driver = new CodexDriver({ command, cwd, nativeId: null, model: '', probe: true }, () => {})
  timer = setTimeout(() => driver.dispose(), 15000)
  try {
    await driver.ready(); const run = driver.prompt('Do not use any tools. Reply only STOP_TEST.'); await driver.stop(); await run
    report.immediateStop = true
  } finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
  report.passed = true
  console.log('PASS: real Codex approval denial prevents writing, one-time approval writes the expected file, and immediate stop settles.')
} finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/codex-runtime-live.json', JSON.stringify(report, null, 2))
  await rm(home, { recursive: true, force: true })
}
