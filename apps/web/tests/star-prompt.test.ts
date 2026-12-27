import test from 'node:test'
import assert from 'node:assert/strict'
import type { Session } from '@kona/shared/protocol'
import { starPromptQuiet } from '../src/star-prompt'

const session = (state: Session['state'], archived = false): Session =>
  ({ id: `${state}:${archived}`, state, archived } as Session)

test('the star prompt waits for idle sessions, no overlay and a typing pause', () => {
  const idle = { sessions: [session('idle'), session('error'), session('running', true)] }
  assert.equal(starPromptQuiet(idle, 0, 10_000, false), true)
  for (const state of ['starting', 'running', 'awaiting', 'stopping'] as const) {
    assert.equal(starPromptQuiet({ sessions: [...idle.sessions, session(state)] }, 0, 10_000, false), false, state)
  }
  assert.equal(starPromptQuiet(idle, 0, 10_000, true), false)
  assert.equal(starPromptQuiet(idle, 8_800, 10_000, false), true)
  assert.equal(starPromptQuiet(idle, 8_801, 10_000, false), false)
})
