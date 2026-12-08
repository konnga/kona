import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { WorkspaceTerminals, type WorkspaceTerminalState } from '../src/renderer/src/workspace-terminals'
import { Terminals } from '../src/service/terminals'

test('workspace controller retains real PTYs across view disposal and closes only the selected instance', { skip: process.platform === 'win32' }, async () => {
  const cwd = realpathSync(mkdtempSync(join(tmpdir(), 'kona-workspace-pty-')))
  const backend = new Terminals(() => {})
  const createView = () => {
    const states = new Map<string, WorkspaceTerminalState>()
    const controller = new WorkspaceTerminals(states, {
      bridge: () => ({
        terminals: async id => backend.list(id),
        openTerminal: (sessionId, requestId, cols, rows) => backend.open(sessionId, requestId, cwd, cwd, cols, rows),
        closeTerminal: (sessionId, terminalId) => backend.close(sessionId, terminalId),
      }),
      canCreate: () => true,
      restore: (_origin, terminal) => `restored-${terminal.id}`,
    })
    return { states, controller }
  }
  const first = createView()
  let second: ReturnType<typeof createView> | undefined
  try {
    first.controller.register({ tabId: 'first', sessionId: 'session', fresh: true })
    first.controller.register({ tabId: 'second', sessionId: 'session', fresh: true })
    await Promise.all([first.controller.connect('first'), first.controller.connect('second')])
    const one = first.states.get('first')!.terminalId!, two = first.states.get('second')!.terminalId!
    assert.notEqual(one, two)
    assert.equal(backend.activeCount(), 2)
    await backend.write('session', one, randomUUID(), 'printf WORKSPACE_CONTROLLER_PROOF\\n\r')
    let seen = false
    for (let i = 0; i < 100; i++) {
      if ((await backend.read('session', one)).data.includes('WORKSPACE_CONTROLLER_PROOF')) { seen = true; break }
      await new Promise(resolve => setTimeout(resolve, 20))
    }
    assert(seen)
    first.controller.dispose()
    assert.equal(backend.activeCount(), 2, 'view disposal must leave both shells running')

    second = createView()
    second.controller.register({ tabId: 'reopened', sessionId: 'session', fresh: false })
    await second.controller.connect('reopened')
    assert.equal(backend.list('session').length, 2, 'reconnection must not create a replacement shell')
    assert.deepEqual(new Set([...second.states.values()].map(state => state.terminalId)), new Set([one, two]))
    const firstTab = [...second.states].find(([, state]) => state.terminalId === one)![0]
    assert.equal(await second.controller.close(firstTab), true)
    assert.equal(backend.list('session').find(terminal => terminal.id === one)?.state, 'exited')
    assert.equal(backend.list('session').find(terminal => terminal.id === two)?.state, 'running')
    const secondTab = [...second.states].find(([, state]) => state.terminalId === two)![0]
    assert.equal(await second.controller.close(secondTab), true)
    assert.equal(backend.activeCount(), 0)
  } finally {
    first.controller.dispose()
    second?.controller.dispose()
    await backend.dispose()
    rmSync(cwd, { recursive: true, force: true })
  }
})
