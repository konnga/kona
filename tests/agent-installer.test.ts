import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, rm, access } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { AgentInstaller, type InstallRuntime } from '../src/service/agent-installer.ts'

function deferred<T = void>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done }); return { promise, resolve } }
const tick = () => new Promise<void>(resolve => setImmediate(resolve))
async function fixture(t: test.TestContext, overrides: Partial<InstallRuntime> = {}, activated?: (id: string, command: string) => Promise<void>) {
  const home = await mkdtemp(join(tmpdir(), 'kona-install-lifecycle-')), commands: string[] = []
  const dependencies: Partial<InstallRuntime> = {
    metadata: async name => ({ name, version: '1.2.3', dist: { integrity: 'sha512-fixture' } }),
    findNpm: async () => '/fixture/npm',
    install: async ({ plan, staging }) => {
      const pkg = join(staging, 'node_modules', plan.packageName)
      await mkdir(pkg, { recursive: true })
      await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: plan.packageName, version: plan.version, bin: { codex: 'cli.mjs' } }))
      await writeFile(join(pkg, 'cli.mjs'), '#!/usr/bin/env node\nconsole.log("fixture 1.2.3")\n', { mode: 0o755 })
    },
    ...overrides,
  }
  const installer = new AgentInstaller(home, async (id, command) => { if (activated) await activated(id, command); commands.push(command) }, () => {}, dependencies)
  t.after(async () => { await installer.close(); await rm(home, { recursive: true, force: true }) })
  const start = async () => { const plan = await installer.prepare('codex'); installer.start('codex', plan.id); return plan }
  const finish = async () => { for (let i = 0; i < 200 && installer.activeCount(); i++) await new Promise(resolve => setTimeout(resolve, 10)); assert.equal(installer.activeCount(), 0) }
  return { home, installer, commands, start, finish }
}

test('installation validates the actual executable before promotion and consumes the plan once', async t => {
  const f = await fixture(t), plan = await f.start()
  assert.throws(() => f.installer.start('codex', plan.id), /过期/)
  await f.finish()
  assert.equal(f.installer.status('codex')?.state, 'completed')
  assert.equal(f.commands.length, 1)
  assert.match(await readFile(f.commands[0]!, 'utf8'), /fixture 1.2.3/)
  assert(!(await readdir(join(f.home, 'agent-installs'))).some(name => name.startsWith('.install-')))
})

test('shutdown waits for metadata preparation and rejects its late plan', async t => {
  const metadata = deferred<unknown>(), entered = deferred()
  const f = await fixture(t, { metadata: async () => { entered.resolve(); return metadata.promise } })
  const preparing = f.installer.prepare('codex'), rejected = assert.rejects(preparing)
  await entered.promise
  assert.equal(f.installer.activeCount(), 1)
  let closed = false
  const closing = f.installer.close().then(() => { closed = true })
  await tick(); assert.equal(closed, false)
  metadata.resolve({ name: '@openai/codex', version: '1.2.3', dist: { integrity: 'sha512-fixture' } })
  await Promise.all([rejected, closing])
  assert.equal(f.installer.activeCount(), 0)
  await assert.rejects(f.installer.prepare('codex'), /等待/)
})

test('cancellation during environment preparation never starts installation', async t => {
  const npm = deferred<string>(), entered = deferred()
  let installed = false
  const f = await fixture(t, { findNpm: async () => { entered.resolve(); return npm.promise }, install: async () => { installed = true } })
  await f.start(); await entered.promise
  const cancelling = f.installer.cancel('codex')
  npm.resolve('/fixture/npm'); await cancelling
  assert.equal(installed, false)
  assert.equal(f.installer.status('codex')?.state, 'cancelled')
  assert.equal(f.installer.activeCount(), 0)
})

test('cancellation aborts version verification and removes staging without activation', async t => {
  const entered = deferred()
  const f = await fixture(t, { verify: async (_command, signal) => {
    entered.resolve()
    await new Promise<void>((_resolve, reject) => signal.addEventListener('abort', () => reject(signal.reason), { once: true }))
  } })
  await f.start(); await entered.promise; await f.installer.cancel('codex')
  assert.equal(f.installer.status('codex')?.state, 'cancelled')
  assert.equal(f.commands.length, 0)
  assert.deepEqual(await readdir(join(f.home, 'agent-installs')), [])
})

test('activation is a commit boundary: shutdown waits and never reports a false cancellation', async t => {
  const entered = deferred(), release = deferred()
  const f = await fixture(t, {}, async () => { entered.resolve(); await release.promise })
  await f.start(); await entered.promise
  const closing = f.installer.close()
  assert.equal(f.installer.activeCount(), 1)
  release.resolve(); await closing
  assert.equal(f.installer.status('codex')?.state, 'completed')
  assert.equal(f.commands.length, 1)
})

test('activation failure retains the promoted executable and reports failure during shutdown', async t => {
  const entered = deferred(), release = deferred(); let command = ''
  const f = await fixture(t, {}, async (_id, value) => { command = value; entered.resolve(); await release.promise; throw new Error('activation') })
  await f.start(); await entered.promise
  const closing = f.installer.close(); release.resolve(); await closing
  assert.equal(f.installer.status('codex')?.state, 'failed')
  assert.match(f.installer.status('codex')!.detail, /启用未完成/)
  await access(command)
})

test('cleanup failure releases the busy slot, surfaces an error and permits retry', async t => {
  let fail = true
  const f = await fixture(t, { verify: async () => { if (fail) throw new Error('verify'); }, remove: async path => { if (fail) throw new Error('disk'); await rm(path, { recursive: true, force: true }) } })
  await f.start(); await f.finish()
  assert.equal(f.installer.status('codex')?.state, 'failed')
  assert.match(f.installer.status('codex')!.detail, /清理失败/)
  fail = false; await f.start(); await f.finish()
  assert.equal(f.installer.status('codex')?.state, 'completed')
})

test('manifest version mismatch prevents activation and removes the temporary package', async t => {
  const f = await fixture(t, { install: async ({ plan, staging }) => {
    const pkg = join(staging, 'node_modules', plan.packageName)
    await mkdir(pkg, { recursive: true }); await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: plan.packageName, version: '9.9.9' }))
  } })
  await f.start(); await f.finish()
  assert.match(f.installer.status('codex')!.detail, /版本校验失败/)
  assert.equal(f.commands.length, 0)
  assert.deepEqual(await readdir(join(f.home, 'agent-installs')), [])
})

test('default installer supervises a real child, runs --version and aborts an in-flight install', async t => {
  const home = await mkdtemp(join(tmpdir(), 'kona-install-process-')), npm = join(home, 'npm.cjs')
  const marker = join(home, 'started'), mode = join(home, 'mode')
  await writeFile(npm, `
const fs = require('node:fs'), path = require('node:path')
const staging = process.argv[process.argv.indexOf('--prefix') + 1]
if (fs.existsSync(${JSON.stringify(mode)})) {
  fs.writeFileSync(${JSON.stringify(marker)}, String(process.pid))
  setInterval(() => {}, 1000)
} else {
  const pkg = path.join(staging, 'node_modules/@openai/codex')
  fs.mkdirSync(pkg, { recursive: true })
  fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@openai/codex', version: '1.2.3', bin: 'cli.cjs' }))
  fs.writeFileSync(path.join(pkg, 'cli.cjs'), '#!/usr/bin/env node\\nconsole.log("1.2.3")\\n', { mode: 0o755 })
}
`)
  let activated = 0
  const installer = new AgentInstaller(home, async () => { activated++ }, () => {}, {
    metadata: async name => ({ name, version: '1.2.3', dist: { integrity: 'sha512-fixture' } }), findNpm: async () => npm,
  })
  t.after(async () => { await installer.close(); await rm(home, { recursive: true, force: true }) })
  let plan = await installer.prepare('codex'); installer.start('codex', plan.id)
  for (let i = 0; i < 200 && installer.activeCount(); i++) await new Promise(resolve => setTimeout(resolve, 10))
  assert.equal(installer.status('codex')?.state, 'completed'); assert.equal(activated, 1)
  await writeFile(mode, 'hang')
  plan = await installer.prepare('codex'); installer.start('codex', plan.id)
  let pid = 0
  for (let i = 0; i < 200 && !pid; i++) { pid = Number(await readFile(marker, 'utf8').catch(() => '0')); if (!pid) await new Promise(resolve => setTimeout(resolve, 10)) }
  assert(pid > 0)
  await installer.cancel('codex')
  assert.equal(installer.status('codex')?.state, 'cancelled'); assert.equal(activated, 1)
  assert.throws(() => process.kill(pid, 0), /ESRCH/)
  assert(!(await readdir(join(home, 'agent-installs'))).some(name => name.startsWith('.install-')))
})
