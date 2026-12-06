// Explicit real-model verification of request_permissions. The feature is enabled
// only on the test-owned process command line; no user configuration is changed.
import { mkdtemp, mkdir, writeFile, chmod, rm, realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import assert from 'node:assert/strict'
import { CodexDriver } from '../src/service/agents/codex.ts'
import { findExecutable } from '../src/service/agents/catalog.ts'

const executable = await findExecutable(process.env.KONA_CODEX_BINARY || 'codex')
if (!executable) throw new Error('Installed Codex required')
const root = await realpath(await mkdtemp(join(tmpdir(), 'kona-codex-grants-'))), cwd = join(root, 'project'), target = join(root, 'read-target.txt'), command = join(root, 'codex-with-permission-tool')
await mkdir(cwd); await writeFile(target, 'KONA_PERMISSION_TEST')
const quote = value => "'" + value.replaceAll("'", "'\\''") + "'"
await writeFile(command, '#!/bin/sh\nexec ' + quote(executable) + ' -c features.request_permissions_tool=true "$@"\n'); await chmod(command, 0o755)
const report = { date: new Date().toISOString(), model: 'real configured Codex model', feature: 'request_permissions_tool enabled only in the test process', userConfigurationChanged: false, allowed: false, denied: false, phase: 'starting', timedOut: false, observations: [], passed: false }
let driver, timer
try {
  for (const allowed of [false, true]) {
    let request, grant, count = 0, unexpected = false
    driver = new CodexDriver({ command, cwd, nativeId: null, model: '', probe: true }, event => {
      if (event.type !== 'item' || event.item.state !== 'pending') return
      const fs = request?.params.permissions?.fileSystem
      const read = fs?.read ?? [], entries = fs?.entries ?? []
      const requestedRead = read.length + entries.length > 0 && read.every(path => path === target) && entries.every(entry => entry.access === 'read' && entry.path?.type === 'path' && entry.path.path === target)
      const exact = event.item.approval?.duration === 'turn' && request?.params.permissions?.network?.enabled !== true && !(fs?.write?.length) && requestedRead
      if (!exact) unexpected = true
      else count++
      driver.answer({ sessionId: 'test', requestId: event.item.requestId, allowed: allowed && exact })
    })
    driver.process.prependListener('frame', frame => { if (frame.method === 'item/permissions/requestApproval') request = frame })
    const observe = value => { report.observations.push(value); if (report.observations.length > 30) report.observations.shift() }
    driver.process.on('frame', frame => observe({ direction: 'in', method: frame.method, serverRequest: frame.id !== undefined, scoped: typeof frame.params?.threadId === 'string' && typeof frame.params?.turnId === 'string' }))
    const rpc = driver.process.request.bind(driver.process)
    driver.process.request = (...args) => {
      observe({ direction: 'out', method: args[0] })
      return rpc(...args).then(value => { observe({ direction: 'response', method: args[0] }); return value }, error => { observe({ direction: 'failed', method: args[0] }); throw error })
    }
    const send = driver.process.send.bind(driver.process)
    driver.process.send = frame => { if (request && frame.id === request.id && frame.result?.scope) grant = frame.result; send(frame) }
    timer = setTimeout(() => { report.timedOut = true; driver.dispose() }, 90000)
    try {
      await driver.ready(); report.phase = allowed ? 'allow-prompt' : 'deny-prompt'
      await driver.prompt(`Integration test: call request_permissions exactly once to request read-only filesystem access to this exact file: ${target}. Request no network or write access and no other paths. Do not read the file or run commands. After the permission result, reply briefly whether it was granted and finish. Do not retry a denial.`)
      assert(!unexpected, 'The model requested a different scope than the test authorizes')
      assert.equal(count, 1); assert(grant); assert.equal(grant.scope, 'turn')
      if (allowed) { assert(Object.keys(grant.permissions).length > 0); report.allowed = true }
      else { assert.deepEqual(grant.permissions, {}); report.denied = true }
    } finally { clearTimeout(timer); driver.dispose(); await driver.process.closed }
  }
  report.passed = true
  console.log('PASS: real Codex request_permissions accepts exact read-only turn-scoped grants and empty denials; user configuration unchanged.')
} catch (error) { console.log(JSON.stringify({ phase: report.phase, timedOut: report.timedOut, observations: report.observations })); throw error }
finally {
  clearTimeout(timer); driver?.dispose(); if (driver) await driver.process.closed
  await mkdir('.verification', { recursive: true }); await writeFile('.verification/codex-extra-permissions-live.json', JSON.stringify(report, null, 2))
  await rm(root, { recursive: true, force: true })
}
