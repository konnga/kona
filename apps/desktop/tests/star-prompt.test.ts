import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  STAR_PROMPT_COOLDOWN_MS,
  STAR_PROMPT_FILE,
  STAR_PROMPT_MAX_STEP,
  deferStarPrompt,
  emptyStarPromptState,
  parseStarPromptState,
  starPromptDue,
  type StarredCheck,
} from '@kona/shared/star-prompt'
import { StarPrompt, ghStarRunner, type StarRunner } from '@kona/desktop/main/star-prompt'

const DAY = 24 * 60 * 60 * 1000

function fakeRunner(initial: StarredCheck) {
  const seen = { starred: initial, star: true, probes: 0, stars: 0 }
  const runner: StarRunner = {
    starred: async () => { seen.probes++; return seen.starred },
    star: async () => { seen.stars++; return seen.star },
  }
  return { seen, runner }
}

async function withHome(run: (home: string) => Promise<void>): Promise<void> {
  const home = await mkdtemp(join(tmpdir(), 'kona-star-prompt-'))
  try { await run(home) } finally { await rm(home, { recursive: true, force: true }) }
}

const saved = async (home: string) => JSON.parse(await readFile(join(home, STAR_PROMPT_FILE), 'utf8'))

test('state parsing tolerates corrupt files and keeps counters coherent', () => {
  assert.deepEqual(parseStarPromptState(null), emptyStarPromptState())
  assert.deepEqual(parseStarPromptState('junk'), emptyStarPromptState())
  const state = parseStarPromptState({ completedRuns: 4, baselineRuns: 9, step: 1, deferredUntil: 5, completed: 'yes' })
  assert.equal(state.baselineRuns, 4)
  assert.equal(state.step, 3)
  assert.equal(state.deferredUntil, 5)
  assert.equal(state.completed, false)
  assert.equal(parseStarPromptState({ deferredUntil: -1 }).deferredUntil, null)
})

test('due requires the step distance since the baseline and no active cooldown', () => {
  const now = 1_000_000
  const state = { ...emptyStarPromptState(), completedRuns: 2 }
  assert.equal(starPromptDue(state, now), false)
  assert.equal(starPromptDue({ ...state, completedRuns: 3 }, now), true)
  const deferred = deferStarPrompt({ ...state, completedRuns: 3 }, now)
  assert.deepEqual(deferred, { completedRuns: 3, baselineRuns: 3, step: 6, deferredUntil: now + STAR_PROMPT_COOLDOWN_MS, completed: false })
  assert.equal(starPromptDue({ ...deferred, completedRuns: 20 }, now + STAR_PROMPT_COOLDOWN_MS - 1), false)
  assert.equal(starPromptDue({ ...deferred, completedRuns: 8 }, now + STAR_PROMPT_COOLDOWN_MS), false)
  assert.equal(starPromptDue({ ...deferred, completedRuns: 9 }, now + STAR_PROMPT_COOLDOWN_MS), true)
  assert.equal(starPromptDue({ ...deferred, completedRuns: 99, completed: true }, now + 10 * STAR_PROMPT_COOLDOWN_MS), false)
})

test('asks in gh mode on the third clean completion and persists the count', () => withHome(async home => {
  const { seen, runner } = fakeRunner(false)
  const prompt = new StarPrompt(home, runner)
  assert.deepEqual(await prompt.runCompleted(), { prompt: false })
  assert.deepEqual(await prompt.runCompleted(), { prompt: false })
  assert.equal(seen.probes, 0)
  assert.deepEqual(await prompt.runCompleted(), { prompt: true, mode: 'gh' })
  assert.equal(seen.probes, 1)
  assert.deepEqual(await saved(home), { completedRuns: 3, baselineRuns: 0, step: 3, deferredUntil: null, completed: false })
}))

test('a burst of completions counts every run and shares one probe', () => withHome(async home => {
  const { seen, runner } = fakeRunner(false)
  const prompt = new StarPrompt(home, runner)
  const decisions = await Promise.all([prompt.runCompleted(2), prompt.runCompleted(), prompt.runCompleted()])
  assert.deepEqual(decisions, [{ prompt: false }, { prompt: true, mode: 'gh' }, { prompt: true, mode: 'gh' }])
  assert.equal(seen.probes, 1)
  assert.equal((await saved(home)).completedRuns, 4)
}))

test('a confirmed star silences the prompt for good', () => withHome(async home => {
  const { seen, runner } = fakeRunner(true)
  const prompt = new StarPrompt(home, runner)
  for (let i = 0; i < 3; i++) assert.deepEqual(await prompt.runCompleted(), { prompt: false })
  assert.equal(seen.probes, 1)
  assert.equal((await saved(home)).completed, true)
  const reloaded = new StarPrompt(home, fakeRunner(false).runner)
  assert.deepEqual(await reloaded.runCompleted(), { prompt: false })
  await reloaded.dismiss()
  assert.equal((await saved(home)).completed, true)
}))

test('unknown gh state falls back to the browser', () => withHome(async home => {
  const { runner } = fakeRunner(null)
  const prompt = new StarPrompt(home, runner)
  await prompt.runCompleted(3)
  assert.deepEqual(await prompt.runCompleted(), { prompt: true, mode: 'web' })
}))

test('later doubles the distance and holds a three day cooldown', () => withHome(async home => {
  const { runner } = fakeRunner(false)
  let now = 1_000_000
  const prompt = new StarPrompt(home, runner, () => now)
  await prompt.runCompleted(2)
  assert.deepEqual(await prompt.runCompleted(), { prompt: true, mode: 'gh' })
  await prompt.dismiss()
  assert.deepEqual(await saved(home), { completedRuns: 3, baselineRuns: 3, step: 6, deferredUntil: now + 3 * DAY, completed: false })
  assert.deepEqual(await prompt.runCompleted(6), { prompt: false })
  now += 3 * DAY - 1
  assert.deepEqual(await prompt.runCompleted(), { prompt: false })
  now += 1
  assert.deepEqual(await prompt.runCompleted(), { prompt: true, mode: 'gh' })
  const reloaded = new StarPrompt(home, runner, () => now)
  assert.deepEqual(await reloaded.runCompleted(), { prompt: true, mode: 'gh' })
  await reloaded.dismiss()
  assert.equal((await saved(home)).step, 12)
}))

test('a direct star completes the prompt while a failed one leaves it pending', () => withHome(async home => {
  const { seen, runner } = fakeRunner(false)
  const prompt = new StarPrompt(home, runner)
  await prompt.runCompleted(3)
  seen.star = false
  assert.equal(await prompt.star(), false)
  assert.equal((await saved(home)).completed, false)
  assert.deepEqual(await prompt.runCompleted(), { prompt: true, mode: 'gh' })
  seen.star = true
  assert.equal(await prompt.star(), true)
  assert.equal((await saved(home)).completed, true)
  assert.equal(seen.stars, 2)
  assert.equal(await new StarPrompt(home, runner).star(), true)
  assert.equal(seen.stars, 2)
}))

test('runner failures degrade instead of rejecting', () => withHome(async home => {
  const runner: StarRunner = { starred: async () => { throw new Error('offline') }, star: async () => { throw new Error('offline') } }
  const prompt = new StarPrompt(home, runner)
  assert.deepEqual(await prompt.runCompleted(3), { prompt: true, mode: 'web' })
  assert.equal(await prompt.star(), false)
}))

test('ghStarRunner talks to github.com through the user gh login', { skip: process.platform === 'win32' }, async () => {
  const dir = await mkdtemp(join(tmpdir(), 'kona-fake-gh-'))
  const log = join(dir, 'calls.log')
  const originalPath = process.env.PATH
  const fakeGh = async (body: string) => {
    await writeFile(join(dir, 'gh'), `#!/bin/sh\nprintf '%s\\n' "$*" >> ${JSON.stringify(log)}\n${body}\n`)
    await chmod(join(dir, 'gh'), 0o755)
    await rm(log, { force: true })
  }
  process.env.PATH = `${dir}${originalPath ? `:${originalPath}` : ''}`
  try {
    await fakeGh('exit 0')
    assert.equal(await ghStarRunner().starred(), true)

    await fakeGh('echo "gh: Not Found (HTTP 404)" >&2\nexit 1')
    assert.equal(await ghStarRunner().starred(), false)
    assert.deepEqual((await readFile(log, 'utf8')).trim().split('\n'), ['api --hostname github.com user/starred/konnga/kona'])

    await fakeGh('echo "gh: To get started with GitHub CLI, please run:  gh auth login" >&2\nexit 4')
    assert.equal(await ghStarRunner().starred(), null)
    assert.equal((await readFile(log, 'utf8')).trim().split('\n').length, 1)

    await fakeGh('case "$*" in *" -X PUT "*) exit 0;; *) exit 1;; esac')
    assert.equal(await ghStarRunner().star(), true)
    assert.equal((await readFile(log, 'utf8')).trim(), 'api --hostname github.com -X PUT user/starred/konnga/kona')

    await fakeGh('echo "gh: Forbidden (HTTP 403)" >&2\nexit 1')
    assert.equal(await ghStarRunner().star(), false)
  } finally {
    if (originalPath === undefined) delete process.env.PATH
    else process.env.PATH = originalPath
    await rm(dir, { recursive: true, force: true })
  }
})

test('deferStarPrompt and parseStarPromptState cap step at STAR_PROMPT_MAX_STEP', () => {
  const capped = deferStarPrompt({ ...emptyStarPromptState(), step: STAR_PROMPT_MAX_STEP }, 1000)
  assert.equal(capped.step, STAR_PROMPT_MAX_STEP)
  const nearCap = deferStarPrompt({ ...emptyStarPromptState(), step: STAR_PROMPT_MAX_STEP - 10 }, 1000)
  assert.equal(nearCap.step, STAR_PROMPT_MAX_STEP)
  assert.equal(parseStarPromptState({ completedRuns: 0, baselineRuns: 0, step: STAR_PROMPT_MAX_STEP * 10 }).step, STAR_PROMPT_MAX_STEP)
})

test('dismiss during an in-flight probe cancels the prompt and dismiss after completion is a no-op', () => withHome(async home => {
  let resolveProbe!: (value: StarredCheck) => void
  let markStarted!: () => void
  const probeStarted = new Promise<void>(resolve => { markStarted = resolve })
  const runner: StarRunner = {
    starred: () => { markStarted(); return new Promise<StarredCheck>(resolve => { resolveProbe = resolve }) },
    star: async () => true,
  }
  const prompt = new StarPrompt(home, runner, () => 10_000)
  const pending = prompt.runCompleted(3)
  await probeStarted
  await prompt.dismiss()
  resolveProbe(false)
  assert.deepEqual(await pending, { prompt: false })
  const afterDismiss = await saved(home)
  assert.equal(afterDismiss.step, 6)
  assert.equal(afterDismiss.deferredUntil, 10_000 + STAR_PROMPT_COOLDOWN_MS)

  assert.equal(await prompt.star(), true)
  const afterStar = await saved(home)
  assert.equal(afterStar.completed, true)
  await prompt.dismiss()
  assert.deepEqual(await saved(home), afterStar)
}))

test('duplicate runIds across windows are counted only once', () => withHome(async home => {
  const { seen, runner } = fakeRunner(false)
  const prompt = new StarPrompt(home, runner)
  assert.deepEqual(await prompt.runCompleted(1, ['r1']), { prompt: false })
  assert.deepEqual(await prompt.runCompleted(1, ['r1']), { prompt: false })
  assert.deepEqual(await prompt.runCompleted(1, ['r2']), { prompt: false })
  assert.deepEqual(await prompt.runCompleted(1, ['r2']), { prompt: false })
  assert.equal((await saved(home)).completedRuns, 2)
  assert.equal(seen.probes, 0)
  assert.deepEqual(await prompt.runCompleted(1, ['r3']), { prompt: true, mode: 'gh' })
  assert.deepEqual(await prompt.runCompleted(1, ['r3']), { prompt: false })
  assert.equal((await saved(home)).completedRuns, 3)
  assert.equal(seen.probes, 1)
}))
