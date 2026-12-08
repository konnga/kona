import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseCodexTokenCount, readCodexRolloutUsage } from '../src/service/agents/codex-rollout-usage.ts'
const event = (input: number, output: number) => JSON.stringify({ timestamp: '2026-12-07T10:00:00Z', type: 'event_msg', payload: { type: 'token_count', info: { total_token_usage: { input_tokens: input, cached_input_tokens: input / 2, output_tokens: output, total_tokens: input + output }, last_token_usage: { total_tokens: 100 }, model_context_window: 200000 } } })
test('Codex rollover reads the latest cumulative total, keeps caches as subsets and ignores quota-only records', () => {
  const parsed = parseCodexTokenCount(event(1000, 50))!
  assert.equal(parsed.usage.tokens?.total, 1050); assert.equal(parsed.usage.tokens?.input, 1000); assert.equal(parsed.usage.tokens?.cacheRead, 500)
  assert.equal(parsed.usage.context?.used, 100); assert.equal(parsed.observedAt, Date.parse('2026-12-07T10:00:00Z'))
  assert.equal(parseCodexTokenCount(JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: null, rate_limits: {} } })), null)
  assert.throws(() => parseCodexTokenCount(event(10, 2).replace('"total_tokens":12', '"total_tokens":99')), /不兼容/)
})
test('bound rollout reads preserve exact session/profile/cwd identity, reset totals and incomplete trailing records', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-codex-rollout-')), cwd = join(home, 'project'), folder = join(home, 'sessions', '2026', '12', '07'), path = join(folder, 'rollout.jsonl')
  mkdirSync(cwd); mkdirSync(folder, { recursive: true })
  const header = JSON.stringify({ type: 'session_meta', payload: { id: 'native', cwd } }) + '\n'
  const env = { CODEX_HOME: home }
  try {
    const source = header + event(1000, 100) + '\n' + JSON.stringify({ type: 'response_item', payload: { text: 'PRIVATE_BODY'.repeat(35000) } }) + '\n' + event(200, 20) + '\n' + JSON.stringify({ type: 'event_msg', payload: { type: 'token_count', info: null } }) + '\n' + event(9998, 1)
    writeFileSync(path, source)
    const found = await readCodexRolloutUsage(path, 'native', cwd, env)
    assert.equal(found?.usage.tokens?.total, 220, 'a lower last observation is a reset, not an old higher maximum')
    assert.equal(readFileSync(path, 'utf8'), source)
    await assert.rejects(() => readCodexRolloutUsage(path, 'foreign', cwd, env), /不匹配/)
    await assert.rejects(() => readCodexRolloutUsage(path, 'native', folder, env), /不匹配/)
    const other = join(home, 'other'); mkdirSync(other)
    await assert.rejects(() => readCodexRolloutUsage(path, 'native', cwd, { CODEX_HOME: other }), /不属于/)
    const link = join(folder, 'alias.jsonl'); symlinkSync(path, link)
    await assert.rejects(() => readCodexRolloutUsage(link, 'native', cwd, env), /不属于/)
    writeFileSync(path, header + event(200, 20) + '\n' + JSON.stringify({ type: 'response_item', payload: { text: 'unfinished'.repeat(60000) } }).slice(0, -2))
    assert.equal((await readCodexRolloutUsage(path, 'native', cwd, env))?.usage.tokens?.total, 220)
    writeFileSync(path, header + event(200, 20) + '\n' + JSON.stringify({ type: 'response_item', payload: { text: 'completed'.repeat(60000) } }) + '\n')
    assert.equal((await readCodexRolloutUsage(path, 'native', cwd, env))?.usage.tokens?.total, 220, 'scan backwards across a large complete unrelated record')
    writeFileSync(path, header)
    assert.equal(await readCodexRolloutUsage(path, 'native', cwd, env), null)
  } finally { rmSync(home, { recursive: true, force: true }) }
})
