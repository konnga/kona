import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, chmodSync, copyFileSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'
import { outputSample, addOutputSample, acpTokens, claudeModelTokens, claudeTokens, codexUsage, context, emptySessionUsage, inferClaudeContextLimit, mergeUsage, piTokens, tokens, tokenDifference, sumTokens } from '@kona/service/session-usage'
import { SessionMetricsService } from '@kona/service/session-metrics'
import { parseSessionGit, SessionGitReader } from '@kona/service/session-git'
import { gitInit } from '@kona/service/git/workspace'
import { CodexDriver } from '@kona/service/agents/codex'
import { AcpDriver } from '@kona/service/agents/acp'
import type { SessionUsageUpdate } from '@kona/shared/session-metrics'
import { Store } from '@kona/service/store'

test('native token accounting distinguishes disjoint cache counts and cumulative totals, without double counting reasoning', () => {
  assert.deepEqual(tokens(100, 20, 40, 10), { input: 100, output: 20, total: 120, cacheRead: 40, cacheWrite: 10 })
  assert.equal(claudeTokens({ input_tokens: 100, output_tokens: 20, cache_read_input_tokens: 40, cache_creation_input_tokens: 10 })?.total, 170)
  const cumulative = claudeModelTokens({ a: { inputTokens: 100, outputTokens: 20, cacheReadInputTokens: 40, cacheCreationInputTokens: 10, thinkingTokens: 8 }, b: { inputTokens: 50, outputTokens: 10, cacheReadInputTokens: 0, cacheCreationInputTokens: 0 } })!
  assert.equal(cumulative.total, 230)
  let usage = mergeUsage(emptySessionUsage(), { tokens: cumulative, scope: 'session' }, 1)
  usage = mergeUsage(usage, { tokens: cumulative, scope: 'session' }, 2)
  assert.equal(usage.tokens?.total, 230, 'repeated cumulative snapshots replace, never add')
  const codex = codexUsage({ total: { inputTokens: 100, outputTokens: 20, totalTokens: 120, cachedInputTokens: 40, cacheWriteInputTokens: 10, reasoningOutputTokens: 10 }, last: { totalTokens: 60 }, modelContextWindow: 1000 })
  assert.equal(codex.tokens?.total, 120); assert.deepEqual(codex.context, { used: 60, limit: 1000, basis: 'agent' })
  assert.equal(piTokens({ input: 100, output: 20, cacheRead: 40, cacheWrite: 10, totalTokens: 170 })?.total, 170)
})
test('missing and malformed usage never becomes zero or a fabricated context percentage', () => {
  for (const value of [undefined, null, -1, NaN, Infinity, '100', 1.5, Number.MAX_SAFE_INTEGER + 1]) assert.equal(tokens(value, 20), null)
  assert.equal(tokens(20, 10, 50), null); assert.equal(tokens(20, 10, undefined, undefined, false, 99), null)
  assert.equal(tokens(Number.MAX_SAFE_INTEGER, 1), null)
  assert.equal(claudeModelTokens({}), null); assert.deepEqual(codexUsage({}), {})
  assert.deepEqual(context(20, 0, 'agent'), { used: 20, limit: null, basis: 'agent' })
  assert.deepEqual(mergeUsage(emptySessionUsage(), {}), emptySessionUsage())
  assert.equal(tokens(0, 0)?.total, 0, 'explicit zero is a valid native fact')
})
test('Git summary uses real read-only status, distinguishes staged/unstaged/untracked and does not modify the index', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-hud-git-'))
  try {
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false', ...args], { cwd, stdio: 'pipe' })
    git('init', '-qb', 'main'); writeFileSync(join(cwd, 'a.txt'), 'one\n'); git('add', '.'); git('commit', '-qm', 'initial')
    writeFileSync(join(cwd, 'a.txt'), 'two\n'); git('add', '.'); writeFileSync(join(cwd, 'a.txt'), 'three\n'); writeFileSync(join(cwd, 'new.txt'), 'new')
    const index = readFileSync(join(cwd, '.git/index')), reader = new SessionGitReader()
    const [a, b] = await Promise.all([reader.read(cwd), reader.read(cwd)])
    assert.equal(a, b); assert.equal(a.branch, 'main'); assert.equal(a.changed, 2); assert.equal(a.staged, 1); assert.equal(a.unstaged, 1); assert.equal(a.untracked, 1); assert.equal(a.counts?.modified, 1); assert.equal(a.counts?.untracked, 1)
    assert.deepEqual(readFileSync(join(cwd, '.git/index')), index)
    const plain = join(cwd, 'plain'); mkdirSync(plain)
    assert.equal((await reader.read(tmpdir())).state, 'not-git')
    const renamed = parseSessionGit(Buffer.from('# branch.head main\0# branch.ab +2 -1\x002 R. N... 100644 100644 100644 a b R100 new\0? old-name\0'))
    assert.equal(renamed.changed, 1); assert.equal(renamed.untracked, 0); assert.equal(renamed.counts?.renamed, 1); assert.equal(renamed.ahead, 2); assert.equal(renamed.behind, 1)
  } finally { rmSync(cwd, { recursive: true, force: true }) }
})
test('execution timing includes running/finished turns, excludes idle gaps and survives backend restart', () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-hud-timing-')); let store = new Store(home)
  try {
    const project = store.addProject(home), session = store.createSession(project.id, 'claude', '', { cwd: home, baseCommit: null, worktree: false }, 'local')
    assert.deepEqual(store.sessionTiming(session.id), { startedAt: null, executionMs: 0, runs: 0, activeStartedAt: null, latest: null })
    const run = store.startRun(session.id, 'test'); assert.equal(store.sessionTiming(session.id).runs, 1); assert(store.sessionTiming(session.id).activeStartedAt)
    store.endRun(run, 'completed'); assert.equal(store.sessionTiming(session.id).activeStartedAt, null)
    const before = store.sessionTiming(session.id); store.close(); store = new Store(home)
    assert.deepEqual(store.sessionTiming(session.id), before)
  } finally { store.close(); rmSync(home, { recursive: true, force: true }) }
})

test('generation speed uses matching token and time totals and survives unrelated usage updates', () => {
  const decode = addOutputSample(outputSample(10, 1000), { output: 80, durationMs: 2000 })
  assert.deepEqual(decode, { output: 90, durationMs: 3000 })
  const usage = mergeUsage(emptySessionUsage(), { decode })
  assert.deepEqual(mergeUsage(usage, { context: context(100, 200, 'agent')! }).decode, decode)
  for (const invalid of [0, -1, 1.5, NaN, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal(outputSample(5, invalid), undefined)
    assert.equal(outputSample(invalid, 1000), undefined)
    assert.equal(mergeUsage(usage, { decode: { output: 10, durationMs: invalid } }), usage)
  }
})

test('Codex scopes speed to the active turn and ACP context updates never produce speed', async () => {
  for (const Driver of [CodexDriver, AcpDriver]) {
    const cwd = mkdtempSync(join(tmpdir(), 'kona-usage-scope-')), command = join(cwd, 'agent.mjs'), values: SessionUsageUpdate[] = []
    copyFileSync(new URL('../../../tests/fixtures/session-metrics-agent.mjs', import.meta.url), command); chmodSync(command, 0o755)
    const outputs: number[] = []
    const driver = new Driver({ command, cwd, model: '', nativeId: null }, event => {
      if (event.type === 'usage') values.push(event.usage)
      if (event.type === 'decode') outputs.push(event.sample.output)
    })
    try {
      await driver.ready(); await new Promise(resolve => setTimeout(resolve, 30))
      // ACP can report session context before/after a prompt. Only Codex has turn-bound usage here.
      assert.deepEqual(values.map(v => v.context?.used), Driver === CodexDriver ? [] : [999])
      assert.deepEqual(outputs, [])
      await driver.prompt('scope'); await new Promise(resolve => setTimeout(resolve, 30))
      assert.deepEqual(values.map(v => v.context?.used), Driver === CodexDriver ? [100] : [999, 100, 666])
      if (Driver === CodexDriver) assert.equal(values[0]?.tokens?.total, 110)
      assert.deepEqual(outputs, Driver === CodexDriver ? [7] : [])
    } finally { driver.dispose(); await driver.process.closed; rmSync(cwd, { recursive: true, force: true }) }
  }
})

test('Git change categories count each path once with index precedence, conflicts and paired rename/copy names', () => {
  const records = [
    '# branch.head topic',
    '1 MM N... 100644 100644 100644 a b modified.txt',
    '1 AM N... 000000 100644 100644 a b added then edited.txt',
    '1 .D N... 100644 100644 000000 a b deleted.txt',
    '2 RM N... 100644 100644 100644 a b R100 renamed.txt', '? old-name-looking-like-status',
    '2 C. N... 100644 100644 100644 a b C100 copied.txt', '1 M. misleading-old-name',
    '1 .T N... 100644 100644 120000 a b changed-type',
    '? folder/',
    'u UU N... 100644 100644 100644 100644 a b c conflict.txt',
    '! ignored.txt',
  ]
  const value = parseSessionGit(Buffer.from(records.join('\0') + '\0'))
  assert.deepEqual(value.counts, { modified: 1, added: 1, deleted: 1, renamed: 1, copied: 1, typeChanged: 1, untracked: 1, conflicted: 1 })
  assert.equal(value.changed, 8); assert.equal(value.staged, 5); assert.equal(value.unstaged, 6)
  assert.equal(Object.values(value.counts!).reduce((a, b) => a + b, 0), value.changed)
  const clean = parseSessionGit(Buffer.from('# branch.head main\0'))
  assert.equal(clean.changed, 0); assert(Object.values(clean.counts!).every(value => value === 0))
})

test('per-turn token deltas never reuse cumulative totals after resets, and sums do not duplicate cache subsets', () => {
  const before = tokens(100, 20, 40, 10)!, after = tokens(160, 30, 60, 10)!
  assert.deepEqual(tokenDifference(after, before), tokens(60, 10, 20, 0))
  assert.equal(tokenDifference(before, after), null)
  assert.deepEqual(sumTokens([before, before]), tokens(200, 40, 80, 20))
  assert.equal(sumTokens([]), null)
  assert.equal(sumTokens([tokens(Number.MAX_SAFE_INTEGER, 0)!, tokens(1, 0)!]), null)
  assert.equal(tokenDifference(tokens(100, 20)!, before)?.cacheRead, null)
})

test('inferClaudeContextLimit recognizes [1m] and Claude models without fabricating unknown gateway limits', () => {
  assert.equal(inferClaudeContextLimit('gateway-model', 'gateway-model[1m]'), 1_000_000)
  assert.equal(inferClaudeContextLimit('claude-opus-4-6[1m]'), 1_000_000)
  assert.equal(inferClaudeContextLimit('claude-sonnet-4-6'), 200_000)
  assert.equal(inferClaudeContextLimit('us.anthropic.claude-sonnet-4-6'), 200_000)
  assert.equal(inferClaudeContextLimit('gateway-model'), null)
  assert.equal(inferClaudeContextLimit(undefined, undefined), null)
})

test('acpTokens validates disjoint and inclusive ACP PromptResponse usage payloads', () => {
  const turn1 = acpTokens({ inputTokens: 10783, outputTokens: 20, cachedReadTokens: 0, cachedWriteTokens: 0, thoughtTokens: 18, totalTokens: 10803 })
  assert.deepEqual(turn1, { input: 10783, output: 20, total: 10803, cacheRead: 0, cacheWrite: 0 })
  const turn2 = acpTokens({ inputTokens: 2292, outputTokens: 20, cachedReadTokens: 8588, cachedWriteTokens: 0, thoughtTokens: 18, totalTokens: 10900 })
  assert.deepEqual(turn2, { input: 10880, output: 20, total: 10900, cacheRead: 8588, cacheWrite: 0 })
  assert.deepEqual(sumTokens([turn1!, turn2!]), { input: 21663, output: 40, total: 21703, cacheRead: 8588, cacheWrite: 0 })
  assert.deepEqual(acpTokens({ inputTokens: 1000, outputTokens: 50, cachedReadTokens: 400, totalTokens: 1050 }), { input: 1000, output: 50, total: 1050, cacheRead: 400, cacheWrite: null })
  assert.equal(acpTokens({ inputTokens: 100, outputTokens: 10, totalTokens: 999 }), null)
  assert.equal(acpTokens(undefined), null)
})

test('SessionMetricsService backfills missing context limit and preserves known limit when idle snapshot lacks one', async () => {
  const home = mkdtempSync(join(tmpdir(), 'kona-metrics-backfill-'))
  const store = new Store(home)
  try {
    const project = store.addProject(home)
    const session = store.createSession(project.id, 'claude', '', { cwd: home, baseCommit: null, worktree: false }, 'local')
    store.nativeId(session.id, 'native-1')

    let snapshot = { usage: { context: context(232_732, 1_000_000, 'last-input')! }, observedAt: 1000 }
    const metrics = new SessionMetricsService({
      store,
      profiles: { bound: () => null },
      history: {
        use: async (_spec, fn) => fn({ metrics: async () => snapshot } as never),
      },
      running: () => false,
    })

    // Existing live usage had a newer updatedAt with limit: null; idle backfill should still recover limit.
    metrics.record(session.id, { context: context(232_732, null, 'last-input')! }, 5000)
    const recovered = await metrics.read(session.id, true)
    assert.deepEqual(recovered.usage.context, { used: 232_732, limit: 1_000_000, basis: 'last-input' })

    // If a later idle snapshot for the exact same used count has limit: null, keep the known live limit.
    snapshot = { usage: { context: context(232_732, null, 'last-input')! }, observedAt: 9000 }
    const preserved = await metrics.read(session.id, true)
    assert.deepEqual(preserved.usage.context, { used: 232_732, limit: 1_000_000, basis: 'last-input' })
  } finally {
    store.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('gitInit initializes a plain directory and is idempotent for existing repositories', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'kona-git-init-'))
  try {
    writeFileSync(join(cwd, 'hello.txt'), 'world\n')
    const reader = new SessionGitReader()
    assert.equal((await reader.read(cwd, true)).state, 'not-git')

    const created = await gitInit(cwd)
    assert.equal(created.alreadyInitialized, false)
    assert.ok(created.branch.length > 0)

    const summary = await reader.read(cwd, true)
    assert.equal(summary.state, 'ready')
    assert.equal(summary.branch, created.branch)
    assert.equal(summary.untracked, 1)

    const repeated = await gitInit(cwd)
    assert.equal(repeated.alreadyInitialized, true)
    assert.equal(repeated.root, created.root)
  } finally {
    rmSync(cwd, { recursive: true, force: true })
  }
})

