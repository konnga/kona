import test from 'node:test'
import assert from 'node:assert/strict'
import { ServiceLifecycle } from '@kona/service/lifecycle'
import { readServiceHealth } from '@kona/shared/runtime'

test('idle shutdown rejects concurrent operations and freezes new admission atomically', () => {
  let running = 1
  const lifecycle = new ServiceLifecycle(() => running)
  assert.equal(lifecycle.requestIdleShutdown(), false)
  running = 0
  const release = lifecycle.enter()
  assert.equal(lifecycle.requestIdleShutdown(), false)
  release(); release()
  assert.equal(lifecycle.status().activeOperations, 0)
  assert.equal(lifecycle.requestIdleShutdown(), true)
  assert.throws(() => lifecycle.enter(), /切换版本/)
  assert.equal(lifecycle.requestIdleShutdown(), false)
})

test('health checks require identity and valid idle counters, including a legacy response', () => {
  assert.equal(readServiceHealth({ version: 1, pid: 42 }, 42)?.pid, 42)
  assert.equal(readServiceHealth({ version: 1, pid: 43 }, 42), null)
  assert.equal(readServiceHealth({ version: 1, pid: 42, activeRuns: -1 }, 42), null)
  assert.equal(readServiceHealth({ version: 1, pid: 42, activeOperations: '0' }, 42), null)
  assert.equal(readServiceHealth({ version: 1, pid: 42, shutdownIfIdle: 'true' }, 42), null)
  assert.equal(readServiceHealth({ version: 1, pid: 42, closing: 'true' }, 42), null)
  assert.equal(readServiceHealth({ version: 1, pid: 42, activeBlockers: 'usage' }, 42), null)
  assert.equal(readServiceHealth({ version: 1, pid: 42, activeBlockers: [''] }, 42), null)
  assert.deepEqual(readServiceHealth({ version: 1, pid: 42, closing: true, activeBlockers: ['usage', 'terminals'] }, 42)?.activeBlockers, ['usage', 'terminals'])
  assert.equal(readServiceHealth({ version: 1, pid: 42, closing: true }, 42)?.closing, true)
  assert.equal(readServiceHealth({ version: 2, pid: 42 }, 42), null)
})
