import test from 'node:test'
import assert from 'node:assert/strict'
import type { ChatItem } from '@kona/shared/protocol'
import { runtimeTurnSummary } from '../src/runtime-turn-status'

function item(partial: Partial<ChatItem> & Pick<ChatItem, 'id' | 'kind'>): ChatItem {
  return {
    sessionId: 's1',
    runId: 'r1',
    title: '',
    text: '',
    state: 'done',
    createdAt: 1,
    ...partial,
  }
}

test('runtimeTurnSummary returns null for idle, awaiting, and error sessions', () => {
  assert.equal(runtimeTurnSummary('idle', []), null)
  assert.equal(runtimeTurnSummary('awaiting', []), null)
  assert.equal(runtimeTurnSummary('error', []), null)
})

test('runtimeTurnSummary distinguishes starting, stopping, and idle gaps between steps', () => {
  assert.deepEqual(runtimeTurnSummary('starting', []), { phase: 'starting' })
  assert.deepEqual(runtimeTurnSummary('stopping', []), { phase: 'stopping' })
  assert.deepEqual(
    runtimeTurnSummary('running', [
      item({ id: 'u1', kind: 'user', text: 'fix bug' }),
      item({ id: 't1', kind: 'thinking', text: 'checking', state: 'done' }),
      item({ id: 'tool1', kind: 'tool', title: 'Edit', state: 'done' }),
      item({ id: 'a1', kind: 'approval', title: 'Edit', state: 'approved' }),
    ]),
    { phase: 'processing' },
  )
})

test('runtimeTurnSummary surfaces active tool, subagent, thinking, and assistant in current turn only', () => {
  const previousTurnRunning = item({ id: 'old-tool', kind: 'tool', title: 'Old tool', state: 'running' })
  const userTurn = item({ id: 'u2', kind: 'user', text: 'next turn' })
  assert.deepEqual(runtimeTurnSummary('running', [previousTurnRunning, userTurn]), { phase: 'processing' })

  assert.deepEqual(
    runtimeTurnSummary('running', [
      userTurn,
      item({ id: 'tool2', kind: 'tool', title: 'Edit', state: 'running', tool: { phase: 'complete', summary: '修改 app.ts' } }),
    ]),
    { phase: 'tool', detail: '修改 app.ts' },
  )

  assert.deepEqual(
    runtimeTurnSummary('running', [
      userTurn,
      item({ id: 'sub1', kind: 'notice', nativeType: 'subAgent', title: 'Explore · inspect updater', state: 'running' }),
    ]),
    { phase: 'tool', detail: 'Explore · inspect updater' },
  )

  assert.deepEqual(
    runtimeTurnSummary('running', [
      userTurn,
      item({ id: 'th1', kind: 'thinking', text: 'analyzing', state: 'running' }),
    ]),
    { phase: 'thinking' },
  )

  assert.deepEqual(
    runtimeTurnSummary('running', [
      userTurn,
      item({ id: 'as1', kind: 'assistant', text: 'Here is the fix', state: 'running' }),
    ]),
    { phase: 'assistant' },
  )
})
