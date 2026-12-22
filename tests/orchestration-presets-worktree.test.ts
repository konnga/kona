import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { Store } from '../src/service/store'
import { PlatformGovernanceService } from '../src/service/platform-governance'
import { OrchestrationService, type OrchestrationLimits } from '../src/service/orchestration'
import { prepareWorkspace } from '../src/service/workspace'
import type { CreateSession, Session, SessionUsage } from '../src/shared/protocol'

function gitSync(cwd: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
  }).trim()
}

function setupTestEnv(options?: { limits?: Partial<OrchestrationLimits> }) {
  const root = mkdtempSync(join(tmpdir(), 'kona-orch-test-'))
  const home = join(root, 'home')
  const repo = join(root, 'repo')
  execFileSync('mkdir', ['-p', home, repo])

  gitSync(repo, ['init', '-b', 'main'])
  gitSync(repo, ['config', 'user.name', 'Test User'])
  gitSync(repo, ['config', 'user.email', 'test@example.com'])
  writeFileSync(join(repo, 'README.md'), '# Kona Test\n', 'utf8')
  gitSync(repo, ['add', '-A'])
  gitSync(repo, ['commit', '-m', 'init'])

  const store = new Store(home)
  const project = store.addProject(repo)

  const sent: { id: string; text: string }[] = []
  let busyIds = new Set<string>()
  let spendState = { dailyUsd: 0, monthlyUsd: 0 }
  const usageMap = new Map<string, SessionUsage>()

  const createSession = async (input: CreateSession): Promise<Session> => {
    const p = store.project(input.projectId)
    const ws = await prepareWorkspace(p.path, store.home, input.isolated ?? false)
    return store.createSession(p.id, input.agentId, input.model ?? '', ws, input.historyMode ?? 'local')
  }

  const governance = new PlatformGovernanceService(store, {
    createSession,
    send: async (id, text) => { sent.push({ id, text }) },
    archive: (id, archived) => { store.archive(id, archived) },
    isSessionBusy: id => busyIds.has(id),
    hasActiveTerminal: () => false,
    dailyAndMonthlySpend: async () => spendState,
    agentSpend30d: async () => ({}),
    dispatchAutoReview: async () => {},
    isWorkerOrReviewSession: () => false,
    attachedProjectsMarkdown: () => '',
    notifyChanged: () => {},
  })

  const orchestration = new OrchestrationService(store, governance, {
    createSession,
    send: async (id, text) => { sent.push({ id, text }) },
    stop: async () => {},
    isSessionBusy: id => busyIds.has(id),
    hasActiveTerminal: () => false,
    sessionUsage: id => usageMap.get(id) ?? {},
    pendingRequests: () => [],
    notifyChanged: () => {},
  }, options?.limits)

  const cleanup = () => {
    orchestration.close()
    store.close()
    rmSync(root, { recursive: true, force: true })
  }

  return {
    root,
    home,
    repo,
    store,
    project,
    governance,
    orchestration,
    sent,
    setBusy: (ids: string[]) => { busyIds = new Set(ids) },
    setSpend: (dailyUsd: number, monthlyUsd: number) => { spendState = { dailyUsd, monthlyUsd } },
    setUsage: (id: string, usage: SessionUsage) => { usageMap.set(id, usage) },
    createSession,
    cleanup,
  }
}

test('collaboration presets support builtin listing, custom CRUD, and launching with MCP injection', async () => {
  const env = setupTestEnv()
  try {
    const initial = env.orchestration.listPresets()
    assert.ok(initial.some(p => p.id === 'builtin:plan-implement' && p.leadAgentId === 'codex'))
    assert.throws(() => env.orchestration.deletePreset('builtin:plan-implement'))

    const saved = env.orchestration.savePreset({
      name: 'Codex + DeepSeek Custom',
      description: 'Plan in Codex, implement in dsh',
      leadAgentId: 'codex',
      autoOrchestrationMcp: true,
      leadPrompt: 'Draft plan then delegate',
      members: [
        { role: 'implementer', label: 'Impl', agentId: 'dsh', mode: 'worktree', instruction: 'Write clean code' },
      ],
    })
    assert.equal(saved.builtin, false)
    assert.equal(env.orchestration.listPresets().some(p => p.id === saved.id), true)

    const launched = await env.orchestration.launchPreset({
      projectId: env.project.id,
      presetId: saved.id,
      goal: 'Implement feature X',
    })
    assert.equal(launched.session.agentId, 'codex')
    assert.equal(env.orchestration.shouldInjectMcp(launched.session.id), true)
    assert.equal(env.orchestration.sessionPreset(launched.session.id)?.id, saved.id)
    assert.equal(env.sent.length, 1)
    assert.match(env.sent[0]!.text, /agentId=`dsh`/)
    assert.match(env.sent[0]!.text, /Implement feature X/)

    env.orchestration.deletePreset(saved.id)
    assert.equal(env.orchestration.listPresets().some(p => p.id === saved.id), false)
    assert.equal(env.orchestration.sessionPreset(launched.session.id), null)
  } finally {
    env.cleanup()
  }
})

test('worktree preview and one-click merge auto-commit dirty changes, merge into parent, and clean up worktree', async () => {
  const env = setupTestEnv()
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'codex', isolated: false })
    const worker = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Implement greeting',
      goal: 'Add hello.txt',
      mode: 'worktree',
    })
    const child = env.store.session(worker.childSessionId)
    assert.equal(child.worktree, true)
    assert.equal(existsSync(child.cwd), true)

    // Write both a committed change and an uncommitted change inside the child worktree
    writeFileSync(join(child.cwd, 'committed.txt'), 'from commit\n', 'utf8')
    gitSync(child.cwd, ['add', '-A'])
    gitSync(child.cwd, ['commit', '-m', 'add committed file'])
    writeFileSync(join(child.cwd, 'uncommitted.txt'), 'from dirty tree\n', 'utf8')

    await env.orchestration.onSessionFinished(child.id, 'completed')

    const preview = await env.orchestration.previewWorktreeMerge({ workerId: worker.id })
    assert.equal(preview.canMerge, true)
    assert.equal(preview.commitCount, 1)
    assert.equal(preview.dirtyCount, 1)
    assert.equal(preview.targetBranch, 'main')
    assert.ok(preview.files.some(f => f.path === 'committed.txt'))
    assert.ok(preview.files.some(f => f.path === 'uncommitted.txt'))

    const merged = await env.orchestration.mergeWorktree({
      workerId: worker.id,
      mode: 'merge',
      autoCommitDirty: true,
      cleanupWorktree: true,
    })
    assert.equal(merged.status, 'merged')
    assert.equal(merged.autoCommitted, true)
    assert.equal(merged.commitsApplied, 2)
    assert.equal(merged.worktreeCleaned, true)
    assert.equal(merged.branchDeleted, true)

    // Verify files landed on parent main branch and worktree was removed
    assert.equal(readFileSync(join(env.repo, 'committed.txt'), 'utf8'), 'from commit\n')
    assert.equal(readFileSync(join(env.repo, 'uncommitted.txt'), 'utf8'), 'from dirty tree\n')
    assert.equal(existsSync(child.cwd), false)

    const updated = env.orchestration.listWorkers(parent.id).find(w => w.id === worker.id)!
    assert.ok(updated.mergedAt)
    assert.equal(updated.worktreeCleaned, true)
  } finally {
    env.cleanup()
  }
})

test('worktree squash merge collapses multiple commits and deletes branch safely, and conflicts preserve worktree', async () => {
  const env = setupTestEnv()
  try {
    // 1. Standalone isolated worktree squash merge
    const isolated = await env.createSession({ projectId: env.project.id, agentId: 'dsh', isolated: true })
    writeFileSync(join(isolated.cwd, 'a.txt'), 'a\n', 'utf8')
    gitSync(isolated.cwd, ['add', '-A'])
    gitSync(isolated.cwd, ['commit', '-m', 'c1'])
    writeFileSync(join(isolated.cwd, 'b.txt'), 'b\n', 'utf8')
    gitSync(isolated.cwd, ['add', '-A'])
    gitSync(isolated.cwd, ['commit', '-m', 'c2'])

    const beforeCount = Number(gitSync(env.repo, ['rev-list', '--count', 'HEAD']))
    const squashRes = await env.orchestration.mergeWorktree({
      sessionId: isolated.id,
      mode: 'squash',
      cleanupWorktree: true,
    })
    assert.equal(squashRes.status, 'merged')
    assert.equal(squashRes.worktreeCleaned, true)
    assert.equal(squashRes.branchDeleted, true)
    const afterCount = Number(gitSync(env.repo, ['rev-list', '--count', 'HEAD']))
    assert.equal(afterCount, beforeCount + 1)
    assert.equal(readFileSync(join(env.repo, 'a.txt'), 'utf8'), 'a\n')
    assert.equal(readFileSync(join(env.repo, 'b.txt'), 'utf8'), 'b\n')

    // 2. Conflict case preserves worktree directory
    const conflictSession = await env.createSession({ projectId: env.project.id, agentId: 'dsh', isolated: true })
    writeFileSync(join(conflictSession.cwd, 'README.md'), '# Branch Version\n', 'utf8')
    gitSync(conflictSession.cwd, ['add', '-A'])
    gitSync(conflictSession.cwd, ['commit', '-m', 'branch edit'])

    writeFileSync(join(env.repo, 'README.md'), '# Main Version\n', 'utf8')
    gitSync(env.repo, ['add', '-A'])
    gitSync(env.repo, ['commit', '-m', 'main edit'])

    const conflictRes = await env.orchestration.mergeWorktree({
      sessionId: conflictSession.id,
      mode: 'merge',
      cleanupWorktree: true,
    })
    assert.equal(conflictRes.status, 'conflicts')
    assert.deepEqual(conflictRes.conflictFiles, ['README.md'])
    assert.equal(conflictRes.worktreeCleaned, false)
    assert.equal(existsSync(conflictSession.cwd), true)
  } finally {
    env.cleanup()
  }
})

test('silent delivery skips parent wake-up, records honest savings, and revokes savings if manually delivered', async () => {
  const env = setupTestEnv()
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'codex', model: 'gpt-5', isolated: false })
    env.setUsage(parent.id, { context: { used: 40_000, size: 200_000 } })

    const worker = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      model: 'deepseek-chat',
      title: 'Silent refactor',
      goal: 'Refactor util.ts',
      mode: 'readonly',
      deliveryMode: 'silent',
      contextMode: 'full',
    })
    assert.equal(worker.deliveryMode, 'silent')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 0)

    await env.orchestration.onSessionFinished(worker.childSessionId, 'completed')

    // Parent was NOT woken up automatically
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 0)

    const summaryAfterSilent = env.orchestration.tokenSavings(parent.id)
    const silentBucket = summaryAfterSilent.buckets.find(b => b.kind === 'silent_delivery')
    assert.ok(silentBucket)
    assert.equal(silentBucket.tokensSaved, 40_000)
    assert.ok(silentBucket.costSavedUsd > 0)
    assert.equal(summaryAfterSilent.totalTokensSaved, 40_000)

    // User manually delivers worker result to parent -> wakes parent and revokes silent_delivery saving
    const delivered = await env.orchestration.deliverWorker(worker.id)
    assert.equal(delivered.delivered, true)
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 1)

    const summaryAfterDeliver = env.orchestration.tokenSavings(parent.id)
    assert.equal(summaryAfterDeliver.buckets.find(b => b.kind === 'silent_delivery')?.tokensSaved ?? 0, 0)
    assert.equal(summaryAfterDeliver.totalTokensSaved, 0)
  } finally {
    env.cleanup()
  }
})

test('parallel batch barrier merges concurrent auto-delivery workers into 1 parent wake-up and records savings', async () => {
  const env = setupTestEnv()
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'claude', model: 'claude-sonnet-4-6', isolated: false })
    env.setUsage(parent.id, { context: { used: 30_000, size: 200_000 } })

    const w1 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Worker A',
      goal: 'Implement A',
      mode: 'readonly',
      deliveryMode: 'auto',
      contextMode: 'full',
    })
    const w2 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Worker B',
      goal: 'Implement B',
      mode: 'readonly',
      deliveryMode: 'auto',
      contextMode: 'full',
    })

    // First worker completes while second is still running -> barrier holds delivery
    await env.orchestration.onSessionFinished(w1.childSessionId, 'completed')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 0)

    // Second worker completes -> both delivered in a single parent wake-up
    await env.orchestration.onSessionFinished(w2.childSessionId, 'completed')
    const parentMessages = env.sent.filter(m => m.id === parent.id)
    assert.equal(parentMessages.length, 1)
    assert.match(parentMessages[0]!.text, /Worker A/)
    assert.match(parentMessages[0]!.text, /Worker B/)

    const savings = env.orchestration.tokenSavings(parent.id)
    const batchBucket = savings.buckets.find(b => b.kind === 'batched_delivery')
    assert.ok(batchBucket)
    assert.equal(batchBucket.count, 1)
    assert.equal(batchBucket.tokensSaved, 30_000)
    assert.ok(batchBucket.costSavedUsd > 0)
  } finally {
    env.cleanup()
  }
})

test('compact context trims workspace bundle and model tiering records real cross-model USD savings', async () => {
  const env = setupTestEnv()
  try {
    // Create enough dirty files and commit history so full context bundle is larger than compact mode
    for (let i = 0; i < 12; i++) {
      writeFileSync(join(env.repo, `feature-module-file-${i}.ts`), `export const value${i} = ${i}\n`.repeat(10), 'utf8')
    }
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'codex', model: 'gpt-5', isolated: false })

    const worker = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      model: 'deepseek-chat',
      title: 'Cheap worker',
      goal: 'Implement module',
      mode: 'readonly',
      deliveryMode: 'silent',
      contextMode: 'compact',
    })

    // Simulate real observed token usage on the cheaper child model
    env.setUsage(worker.childSessionId, {
      tokens: {
        input: 50_000,
        output: 10_000,
        cachedRead: 0,
        cachedWrite: 0,
        total: 60_000,
      },
    })
    await env.orchestration.onSessionFinished(worker.childSessionId, 'completed')

    const savings = env.orchestration.tokenSavings(parent.id)
    const compactBucket = savings.buckets.find(b => b.kind === 'compact_context')
    assert.ok(compactBucket, 'expected compact_context savings bucket')
    assert.ok(compactBucket.tokensSaved >= 40)

    const tieringBucket = savings.buckets.find(b => b.kind === 'model_tiering')
    assert.ok(tieringBucket, 'expected model_tiering savings bucket')
    // Model tiering saves cost (USD) via cheaper rate without misreporting offloaded tokens as eliminated tokens
    assert.equal(tieringBucket.tokensSaved, 0)
    assert.ok(tieringBucket.costSavedUsd > 0.1)
  } finally {
    env.cleanup()
  }
})

test('readonly workers queued while parent is busy drain in FIFO order with bounded concurrency and no deadlock', async () => {
  const env = setupTestEnv({ limits: { maxConcurrentPerParent: 2 } })
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'claude', isolated: false })
    env.setBusy([parent.id])

    const w1 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'codex',
      title: 'Research 1',
      goal: 'Inspect module A',
      mode: 'readonly',
    })
    const w2 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Research 2',
      goal: 'Inspect module B',
      mode: 'readonly',
    })
    const w3 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Research 3',
      goal: 'Inspect module C',
      mode: 'readonly',
    })

    // While parent is busy, all 3 readonly workers remain queued without sending prompts yet.
    assert.equal(w1.status, 'queued')
    assert.equal(w2.status, 'queued')
    assert.equal(w3.status, 'queued')
    assert.equal(env.sent.length, 0)

    // Parent finishes -> first 2 launch in FIFO order (w1, w2) with preserved workspace context; w3 stays queued.
    env.setBusy([])
    await env.orchestration.onSessionFinished(parent.id, 'completed')
    assert.deepEqual(
      env.sent.map(m => m.id),
      [w1.childSessionId, w2.childSessionId],
    )
    assert.match(env.sent[0]!.text, /工作目录：/)
    const afterParentFinish = env.orchestration.listWorkers(parent.id)
    assert.equal(afterParentFinish.find(w => w.id === w1.id)?.status, 'running')
    assert.equal(afterParentFinish.find(w => w.id === w2.id)?.status, 'running')
    assert.equal(afterParentFinish.find(w => w.id === w3.id)?.status, 'queued')

    // w1 completes -> frees a slot -> w3 immediately starts; barrier still holds delivery to parent.
    await env.orchestration.onSessionFinished(w1.childSessionId, 'completed')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 0)
    assert.equal(env.sent.some(m => m.id === w3.childSessionId), true)
    assert.equal(env.orchestration.listWorkers(parent.id).find(w => w.id === w3.id)?.status, 'running')

    // w2 completes -> w3 still running -> barrier holds.
    await env.orchestration.onSessionFinished(w2.childSessionId, 'completed')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 0)

    // w3 completes -> single batched wake-up in FIFO order (Research 1, 2, 3).
    await env.orchestration.onSessionFinished(w3.childSessionId, 'completed')
    const parentMsgs = env.sent.filter(m => m.id === parent.id)
    assert.equal(parentMsgs.length, 1)
    const msg = parentMsgs[0]!.text
    assert.ok(msg.indexOf('Research 1') < msg.indexOf('Research 2'))
    assert.ok(msg.indexOf('Research 2') < msg.indexOf('Research 3'))
  } finally {
    env.cleanup()
  }
})

test('stopping a running worker drains queued workers and unblocks batch delivery', async () => {
  const env = setupTestEnv({ limits: { maxConcurrentPerParent: 1 } })
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'claude', isolated: false })
    const w1 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'codex',
      title: 'Worker 1',
      goal: 'Task 1',
      mode: 'readonly',
    })
    const w2 = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Worker 2',
      goal: 'Task 2',
      mode: 'readonly',
    })
    assert.equal(w1.status, 'running')
    assert.equal(w2.status, 'queued')

    await env.orchestration.stopWorker(w1.id)
    assert.equal(env.orchestration.listWorkers(parent.id).find(w => w.id === w2.id)?.status, 'running')
    assert.equal(env.sent.some(m => m.id === w2.childSessionId), true)

    await env.orchestration.onSessionFinished(w2.childSessionId, 'completed')
    const parentMsgs = env.sent.filter(m => m.id === parent.id)
    assert.equal(parentMsgs.length, 1)
    assert.match(parentMsgs[0]!.text, /Worker 2/)
  } finally {
    env.cleanup()
  }
})

test('askCaller flushes queued question when busy parent finishes and enforces per-worker question limit', async () => {
  const env = setupTestEnv({ limits: { maxQuestionsPerWorker: 2 } })
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'claude', isolated: false })
    const worker = await env.orchestration.dispatchWorker({
      parentSessionId: parent.id,
      agentId: 'dsh',
      title: 'Worker Q',
      goal: 'Build feature',
      mode: 'readonly',
    })

    // Parent becomes busy right when child asks a question -> wake-up is deferred, not dropped.
    env.setBusy([parent.id])
    const q1 = env.orchestration.askCaller(worker.childSessionId, 'Use SQLite or JSON?', ['SQLite', 'JSON'])
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 0)

    // Parent finishes its turn -> deferred question is immediately flushed to parent once.
    env.setBusy([])
    await env.orchestration.onSessionFinished(parent.id, 'completed')
    const wakes = env.sent.filter(m => m.id === parent.id)
    assert.equal(wakes.length, 1)
    assert.match(wakes[0]!.text, /Use SQLite or JSON\?/)

    // A second parent idle event does not duplicate the same question wake-up.
    await env.orchestration.onSessionFinished(parent.id, 'completed')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 1)

    // Reply and allow up to maxQuestionsPerWorker (2), then block the 3rd question.
    env.orchestration.replyQuestion(worker.id, q1.id, 'Use SQLite', 'caller')
    const q2 = env.orchestration.askCaller(worker.childSessionId, 'Add index?')
    assert.ok(q2.id)
    assert.throws(() => env.orchestration.askCaller(worker.childSessionId, 'Third question?'))
  } finally {
    env.cleanup()
  }
})

test('guardrails enforce budget circuit breaker, pending cap, auto-delivery round cap, and total delivery char cap', async () => {
  const env = setupTestEnv({
    limits: {
      maxConcurrentPerParent: 4,
      maxPendingPerParent: 3,
      maxAutoDeliveryRounds: 2,
      maxDeliveryTotalChars: 1200,
      maxDeliveryWorkerChars: 1000,
      minDeliveryWorkerChars: 300,
    },
  })
  try {
    const parent = await env.createSession({ projectId: env.project.id, agentId: 'claude', isolated: false })

    // 1. Budget circuit breaker blocks dispatch when pauseQueueOnExceed is enabled and budget exceeded
    const cfg = env.governance.getSettings()
    env.governance.saveSettings({
      ...cfg,
      budget: { dailyLimitUsd: 5, monthlyLimitUsd: null, pauseQueueOnExceed: true },
    })
    env.setSpend(6.2, 6.2)
    await assert.rejects(
      () => env.orchestration.dispatchWorker({
        parentSessionId: parent.id,
        agentId: 'dsh',
        title: 'Blocked by budget',
        goal: 'Should not launch',
        mode: 'readonly',
      }),
      /预算/,
    )
    assert.ok(env.governance.listAudit(10, 'tool', parent.id).some(a => a.outcome === 'denied'))

    // Clear budget block for subsequent checks
    env.setSpend(0, 0)

    // 2. Pending worker cap blocks runaway fan-out
    const b1 = await env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'B1', goal: 'G1', mode: 'readonly' })
    const b2 = await env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'B2', goal: 'G2', mode: 'readonly' })
    const b3 = await env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'B3', goal: 'G3', mode: 'readonly' })
    await assert.rejects(
      () => env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'B4', goal: 'G4', mode: 'readonly' }),
      /上限/,
    )

    // 3. Total delivery char cap bounds multi-worker summary payload (Round 1)
    for (const w of [b1, b2, b3]) {
      env.store.put({
        id: `msg-${w.id}`,
        sessionId: w.childSessionId,
        runId: `run-${w.id}`,
        kind: 'assistant',
        title: '',
        text: 'X'.repeat(1500),
        state: 'done',
        createdAt: Date.now(),
      })
      await env.orchestration.onSessionFinished(w.childSessionId, 'completed')
    }
    const round1Msgs = env.sent.filter(m => m.id === parent.id)
    assert.equal(round1Msgs.length, 1)
    // 3 workers share maxDeliveryTotalChars=1200 -> each summary truncated to ~400 chars (well below 3 * 1000)
    assert.ok(round1Msgs[0]!.text.length < 1800, `Expected bounded batch message, got ${round1Msgs[0]!.text.length}`)

    // 4. Round 2 succeeds automatically, Round 3 pauses automatic wake-up until user intervenes
    const r2 = await env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'R2', goal: 'G', mode: 'readonly' })
    await env.orchestration.onSessionFinished(r2.childSessionId, 'completed')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 2)

    const r3 = await env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'R3', goal: 'G', mode: 'readonly' })
    await env.orchestration.onSessionFinished(r3.childSessionId, 'completed')
    // Round 3 did NOT auto-wake parent; result stays undelivered for manual confirmation
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 2)
    assert.equal(env.orchestration.listWorkers(parent.id).find(w => w.id === r3.id)?.delivered, false)

    // Manual deliverWorker wakes parent and re-arms the auto-delivery round counter
    await env.orchestration.deliverWorker(r3.id)
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 3)

    const r4 = await env.orchestration.dispatchWorker({ parentSessionId: parent.id, agentId: 'dsh', title: 'R4', goal: 'G', mode: 'readonly' })
    await env.orchestration.onSessionFinished(r4.childSessionId, 'completed')
    assert.equal(env.sent.filter(m => m.id === parent.id).length, 4)
  } finally {
    env.cleanup()
  }
})

