import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { codexRolloutActivity, readCodexRolloutActivity } from '../src/service/agents/codex-rollout-state.ts'
const event = (type: string, time: number, turnId = 'turn', extra = {}) => JSON.stringify({ type: 'event_msg', timestamp: new Date(time).toISOString(), payload: { type, turn_id: turnId, ...extra } })

test('explicit external turn start appears before any model text and terminal records clear running', () => {
  const start = event('task_started', 1000)
  assert.deepEqual(codexRolloutActivity([start], 'turn', 1500), { turnId: 'turn', state: 'running', startedAt: 1000, updatedAt: 1000, observedAt: 1500 })
  const completed = codexRolloutActivity([start, event('task_complete', 5000)], 'turn', 6000)!
  assert.equal(completed.state, 'completed'); assert.equal(completed.endedAt, 5000)
  assert.equal(codexRolloutActivity([start, event('turn_aborted', 4000)], 'turn', 5000)?.state, 'cancelled')
  assert.equal(codexRolloutActivity([event('task_started', 1000, 'foreign')], 'turn', 2000), null)
})
test('a stale unclosed start becomes unconfirmed instead of an endless running indicator', () => {
  const lines = [event('task_started', 1000), event('item_completed', 2000)]
  assert.equal(codexRolloutActivity(lines, 'turn', 123000)?.state, 'unconfirmed')
  lines.push(event('item_completed', 123000, 'foreign'))
  assert.equal(codexRolloutActivity(lines, 'turn', 123000)?.state, 'unconfirmed')
  lines.push(event('item_completed', 123000))
  assert.equal(codexRolloutActivity(lines, 'turn', 123100)?.state, 'running')
  assert.equal(codexRolloutActivity([JSON.stringify({type:'response_item',payload:{role:'user',text:'new task'}})],'turn',1000),null)
})
test('sidebar activity follows the newest explicit turn and ignores late older-turn updates', () => {
  const lines = [event('task_started', 1000, 'old'), event('task_started', 2000, 'new'), event('task_complete', 3000, 'old'), event('item_completed', 4000, 'new')]
  assert.equal(codexRolloutActivity(lines, undefined, 5000)?.turnId, 'new')
  assert.equal(codexRolloutActivity(lines, undefined, 5000)?.state, 'running')
  lines.push(event('task_complete', 6000, 'new'))
  assert.equal(codexRolloutActivity(lines, undefined, 7000)?.state, 'completed')
  assert.equal(codexRolloutActivity([event('item_completed', 1000)], undefined, 2000), null)
})
test('bounded status read validates account, native identity and cwd, ignores partial lines and never modifies the log', async t => {
  const home = mkdtempSync(join(tmpdir(), 'kona-rollout-state-')), cwd = join(home, 'project'), account = join(home, 'account')
  mkdirSync(cwd); mkdirSync(join(account, 'sessions'), {recursive:true})
  t.after(() => rmSync(home, {recursive:true,force:true}))
  const path = join(account, 'sessions', 'rollout.jsonl'), now = Date.now()
  const data = JSON.stringify({type:'session_meta',payload:{id:'native',cwd}})+'\n'+event('task_started',now)+'\n'+event('task_complete',now+1).slice(0,20)
  writeFileSync(path,data)
  const env={CODEX_HOME:account}
  assert.equal((await readCodexRolloutActivity(path,'native',cwd,'turn',env))?.state,'running')
  assert.equal(readFileSync(path,'utf8'),data)
  await assert.rejects(readCodexRolloutActivity(path,'foreign',cwd,'turn',env),/身份/)
  await assert.rejects(readCodexRolloutActivity(path,'native',home,'turn',env),/身份/)
  const outside=join(home,'outside.jsonl');writeFileSync(outside,data)
  await assert.rejects(readCodexRolloutActivity(outside,'native',cwd,'turn',env),/账号/)
  const link=join(account,'sessions','link.jsonl');symlinkSync(path,link)
  await assert.rejects(readCodexRolloutActivity(link,'native',cwd,'turn',env),/账号/)
})

test('cold-read turn metadata supplies end time but never fabricates a running signal', async () => {
  const { codexTurnActivity } = await import('../src/service/agents/codex-history.ts')
  assert.equal(codexTurnActivity({id:'turn',status:'interrupted',startedAt:1,completedAt:null}, 3000)?.state,'unconfirmed')
  const ended=codexTurnActivity({id:'turn',status:'completed',startedAt:1,completedAt:2}, 3000)!
  assert.equal(ended.state,'completed');assert.equal(ended.endedAt,2000)
  assert.equal(codexTurnActivity(undefined,3000),null)
})
