import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, copyFileSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { PiDriver } from '@kona/service/agents/pi'
import type { DriverItem } from '@kona/service/agents/driver'

test('Pi does not complete on retryable agent_end and handles non-model commands', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-pi-test-')), command = join(cwd, 'pi-fixture')
  copyFileSync(fileURLToPath(new URL('../../../tests/fixtures/pi-agent.mjs', import.meta.url)), command); chmodSync(command, 0o755)
  const items: DriverItem[] = []
  const driver = new PiDriver({ command, cwd, nativeId: null, model: '' }, event => { if (event.type === 'item') items.push(event.item) })
  try {
    await driver.ready()
    let finished = false
    const turn = driver.prompt('retry').then(() => { finished = true })
    await new Promise(resolve => setTimeout(resolve, 60))
    assert.equal(finished, false)
    await turn
    assert.equal(items.filter(item => item.kind === 'assistant').at(-1)?.text, 'recovered result')
    await driver.prompt('handled')
  } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
})

test('Pi refuses a missing native transcript before starting the CLI', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-pi-missing-'))
  try { assert.throws(() => new PiDriver({ command: '/must-not-be-started', cwd, nativeId: join(cwd, 'gone.jsonl'), model: '' }, () => {}), /不存在或为空/) }
  finally { rmSync(cwd, { recursive: true, force: true }) }
})
