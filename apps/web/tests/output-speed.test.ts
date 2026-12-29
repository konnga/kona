import test from 'node:test'
import assert from 'node:assert/strict'
import { liveOutputSpeed, outputSpeed } from '../src/conversation-format'

test('stream speed is visibly estimated and updates with both new content and elapsed time', () => {
  const progress = { output: 20, startedAt: 1000, updatedAt: 2000 }
  assert.equal(liveOutputSpeed(progress, 2000)?.compact, '≈20.0 tok/s')
  assert.equal(liveOutputSpeed(progress, 3000)?.compact, '≈10.0 tok/s')
  assert.equal(liveOutputSpeed({ ...progress, output: 80, updatedAt: 3000 }, 3000)?.compact, '≈40.0 tok/s')
  assert.equal(outputSpeed({ output: 80, durationMs: 2000 }, undefined, 'session')?.compact, '40.0 tok/s')
  assert.equal(outputSpeed({ output: 80, durationMs: 2000 }, undefined, 'session')?.precise, true)
  assert.equal(outputSpeed({ output: 0, durationMs: 0 }, { output: 50, durationMs: 2000 }, 'session')?.compact, '整轮 25.0 tok/s')
  assert.equal(outputSpeed({ output: 0, durationMs: 0 }, { output: 50, durationMs: 2000 }, 'session')?.precise, false)
  assert.equal(liveOutputSpeed(progress, 2000)?.precise, true)
  assert.equal(liveOutputSpeed({ output: 1, startedAt: 1000, updatedAt: 1000 }, 1100), null)
  assert.equal(liveOutputSpeed(progress, 1900), null)
  assert.equal(liveOutputSpeed(undefined, 2000), null)
  assert.equal(liveOutputSpeed({ ...progress, output: NaN }, 2000), null)
})
