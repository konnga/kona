import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { JsonProcess } from '@kona/service/agents/json-process'
import { nodeExecPath } from '@kona/service/node-exec'
import { macElectronHelperPath } from '@kona/shared/runtime'

async function until(predicate: () => boolean): Promise<void> {
  for (let i = 0; i < 150; i++) { if (predicate()) return; await new Promise(resolve => setTimeout(resolve, 30)) }
  assert.fail('Timed out waiting for process termination')
}
function alive(pid: number): boolean { try { process.kill(pid, 0); return true } catch { return false } }

test('process host stops a TERM-resistant agent when its owning service is SIGKILLed', { skip: process.platform === 'win32' }, async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-owner-loss-'))
  const agent = join(cwd, 'agent.cjs'), owner = join(cwd, 'owner.mjs'), pidFile = join(cwd, 'pid')
  writeFileSync(agent, `require('node:fs').writeFileSync(process.argv[2],String(process.pid));process.on('SIGTERM',()=>{});setInterval(()=>{},1000);`)
  const module = new URL('../src/agents/json-process.ts', import.meta.url).href
  writeFileSync(owner, `import {JsonProcess} from ${JSON.stringify(module)};const child=new JsonProcess(process.execPath,[${JSON.stringify(agent)},${JSON.stringify(pidFile)}],${JSON.stringify(cwd)});child.on('fault',()=>{});setInterval(()=>{},1000);`)
  const service = spawn(process.execPath, ['--import', 'tsx', owner], { stdio: 'ignore' })
  const exited = new Promise<void>(resolve => service.once('close', () => resolve()))
  let pid = 0
  try {
    await until(() => { try { pid = Number(readFileSync(pidFile, 'utf8')); return pid > 0 } catch { return false } })
    assert(alive(pid))
    service.kill('SIGKILL'); await exited
    await until(() => !alive(pid))
  } finally {
    if (service.exitCode === null && service.signalCode === null) service.kill('SIGKILL')
    if (pid && alive(pid)) process.kill(pid, 'SIGKILL')
    rmSync(cwd, { recursive: true, force: true })
  }
})

test('closing a JSON transport drains output then stops its process host', async () => {
  const process = new JsonProcess(globalThis.process.execPath, ['-e', "process.stdout.write(JSON.stringify({type:'ready',text:'complete'})+'\\n');setInterval(()=>{},1000)"], globalThis.process.cwd())
  const frames: unknown[] = []
  process.on('fault', error => assert.fail(error.message))
  process.on('frame', frame => frames.push(frame))
  try {
    await until(() => frames.length > 0)
    process.kill(); await process.closed
    assert.deepEqual(frames, [{ type: 'ready', text: 'complete' }])
    assert.equal(process.alive, false)
  } finally { process.kill(); await process.closed }
})

test('macElectronHelperPath and nodeExecPath prefer the LSUIElement Helper binary on macOS Electron', () => {
  const devMain = '/repo/node_modules/electron/dist/Electron.app/Contents/MacOS/Electron'
  const devHelper = '/repo/node_modules/electron/dist/Electron.app/Contents/Frameworks/Electron Helper.app/Contents/MacOS/Electron Helper'
  const prodMain = '/Applications/Kona.app/Contents/MacOS/Kona'
  const prodHelper = '/Applications/Kona.app/Contents/Frameworks/Kona Helper.app/Contents/MacOS/Kona Helper'

  assert.equal(macElectronHelperPath(devMain), devHelper)
  assert.equal(macElectronHelperPath(prodMain), prodHelper)
  assert.equal(macElectronHelperPath(devHelper), null)
  assert.equal(macElectronHelperPath(prodHelper), null)
  assert.equal(macElectronHelperPath('/usr/local/bin/node'), null)

  assert.equal(nodeExecPath(devMain, path => path === devHelper, 'darwin', true), devHelper)
  assert.equal(nodeExecPath(prodMain, path => path === prodHelper, 'darwin', true), prodHelper)
  assert.equal(nodeExecPath(prodMain, () => false, 'darwin', true), prodMain)
  assert.equal(nodeExecPath(prodMain, () => true, 'darwin', false), prodMain)
  assert.equal(nodeExecPath(prodMain, () => true, 'linux', true), prodMain)
  assert.equal(nodeExecPath(prodMain, () => true, 'win32', true), prodMain)
})
