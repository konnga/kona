import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'
import type { SessionDetail, ServiceDescriptor } from '@kona/shared/protocol'

const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms))
async function until<T>(read: () => Promise<T | null> | T | null): Promise<T> {
  for (let i = 0; i < 400; i++) { const value = await read(); if (value !== null) return value; await pause(50) }
  throw new Error('Private input compatibility verification timed out')
}

test('old HTTP clients cannot display or answer private fields; capable clients can answer and old clients can stop', { timeout: 40000 }, async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-private-client-')), project = join(home, 'project'), command = join(home, 'fixture'), entry = join(home, 'service.mjs')
  mkdirSync(project)
  copyFileSync(new URL('../../../tests/fixtures/codex-runtime-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
  copyFileSync(new URL('../../../tests/fixtures/mcp-form-schema.mjs', import.meta.url), join(home, 'mcp-form-schema.mjs'))
  writeFileSync(entry, `import {register} from ${JSON.stringify(import.meta.resolve('tsx/esm/api'))}; register(); await import(${JSON.stringify(new URL('../src/index.ts', import.meta.url).href)});`)
  const service = spawn(process.execPath, [entry], { env: { ...process.env, KONA_HOME: home }, stdio: 'ignore' })
  const exited = new Promise<void>(resolve => service.once('close', () => resolve()))
  try {
    const descriptor = await until<ServiceDescriptor>(() => { try { return JSON.parse(readFileSync(join(home, 'service.json'), 'utf8')) } catch { return null } })
    async function rpc(body: Record<string, unknown>, capabilities = ''): Promise<any> {
      const response = await fetch(`http://127.0.0.1:${descriptor.port}/rpc`, { method: 'POST', headers: { Authorization: `Bearer ${descriptor.token}`, 'Content-Type': 'application/json', ...(capabilities ? { 'X-Kona-Client-Capabilities': capabilities } : {}) }, body: JSON.stringify(body) })
      const result = await response.json() as { result: unknown; error?: string }
      if (result.error) throw new Error(result.error)
      return result.result
    }
    const capable = 'private-input-v1'
    await rpc({ method: 'agents.configure', id: 'codex', command })
    const p = await rpc({ method: 'projects.add', path: project })
    for (const action of ['answer', 'stop']) {
      const session = await rpc({ method: 'sessions.create', projectId: p.id, agentId: 'codex', historyMode: 'local' })
      await rpc({ method: 'sessions.send', id: session.id, text: action === 'stop' ? 'secret-stop' : 'secret' })
      const detail = await until<SessionDetail>(async () => { const value = await rpc({ method: 'sessions.get', id: session.id }, capable); return value.session.state === 'awaiting' ? value : null })
      const question = detail.items.find(item => item.kind === 'question')!
      assert.equal(question.questions?.[0]?.secret, true)
      for (const capability of ['', 'private-input-v10']) {
        const old = await rpc({ method: 'sessions.get', id: session.id }, capability) as SessionDetail
        assert(!old.items.some(item => item.kind === 'question' || item.questions || item.requestId))
        assert(old.items.some(item => item.title === '需要新版 Kona 处理私密输入'))
        for (const allowed of [true, false]) await assert.rejects(() => rpc({ method: 'sessions.answer', sessionId: session.id, requestId: question.requestId, allowed, answers: { password: 'never-forward' } }, capability), /不支持私密/)
      }
      if (action === 'stop') await rpc({ method: 'sessions.stop', id: session.id })
      else await rpc({ method: 'sessions.answer', sessionId: session.id, requestId: question.requestId, allowed: true, answers: { password: 'SYNTHETIC_PRIVATE_CLIENT' } }, capable)
      await until(async () => { const value = await rpc({ method: 'sessions.get', id: session.id }); return value.session.state === 'idle' ? true : null })
      const calls = readFileSync(join(project, '.codex-runtime-calls.jsonl'), 'utf8')
      assert(!calls.includes('never-forward'))
      assert.equal(calls.includes('SYNTHETIC_PRIVATE_CLIENT'), true)
    }
  } finally {
    service.kill('SIGTERM'); await exited
    rmSync(home, { recursive: true, force: true })
  }
})
