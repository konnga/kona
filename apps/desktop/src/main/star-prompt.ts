import { execFile } from 'node:child_process'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { KONA_GITHUB_OWNER, KONA_GITHUB_REPO } from '@kona/shared/app-update'
import {
  STAR_PROMPT_FILE,
  deferStarPrompt,
  emptyStarPromptState,
  parseStarPromptState,
  starPromptDue,
  type StarPromptDecision,
  type StarPromptState,
  type StarredCheck,
} from '@kona/shared/star-prompt'

// Optional prompts stay more tightly bounded than user work.
const GH_TIMEOUT_MS = 15_000
const STAR_CHECK_TTL_MS = 10 * 60_000
const STAR_CHECK_FAILURE_TTL_MS = 60_000
const NOT_DUE: StarPromptDecision = { prompt: false }

export interface StarRunner {
  /** false only on gh's confirmed 404; null when the state is unknown. */
  starred(): Promise<StarredCheck>
  star(): Promise<boolean>
}

function hostCliPath(): string {
  const sep = process.platform === 'win32' ? ';' : ':'
  const extra = process.platform === 'darwin' ? ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin'] : process.platform === 'linux' ? ['/usr/local/bin', '/usr/bin'] : []
  return [...new Set([...(process.env.PATH ?? '').split(sep).filter(Boolean), ...extra])].join(sep)
}

async function gh(args: string[]): Promise<{ ok: boolean; output: string }> {
  const env: NodeJS.ProcessEnv = { ...process.env, PATH: hostCliPath(), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }
  // Always read the github.com account; an enterprise default host must not answer for the public repository.
  delete env.GH_HOST
  return new Promise(resolve => {
    execFile('gh', ['api', '--hostname', 'github.com', ...args], { env, timeout: GH_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      resolve({ ok: !error, output: `${stdout ?? ''}\n${stderr ?? ''}\n${error?.message ?? ''}` })
    })
  })
}

export function ghStarRunner(repository = { owner: KONA_GITHUB_OWNER, name: KONA_GITHUB_REPO }): StarRunner {
  const endpoint = `user/starred/${repository.owner}/${repository.name}`
  return {
    async starred() {
      const check = await gh([endpoint])
      // Only gh's own 404 report proves the repository is not starred.
      return check.ok ? true : /HTTP 404\b/.test(check.output) ? false : null
    },
    async star() { return (await gh(['-X', 'PUT', endpoint])).ok },
  }
}

export class StarPrompt {
  private state: StarPromptState = emptyStarPromptState()
  private loaded: Promise<void> | null = null
  private writes: Promise<unknown> = Promise.resolve()
  private queue: Promise<unknown> = Promise.resolve()
  private check: { value: StarredCheck; expiresAt: number } | null = null
  private inFlight: Promise<StarredCheck> | null = null

  constructor(private home: string, private runner: StarRunner, private now: () => number = () => Date.now()) {}

  private load(): Promise<void> {
    return this.loaded ??= (async () => {
      try { this.state = parseStarPromptState(JSON.parse(await readFile(join(this.home, STAR_PROMPT_FILE), 'utf8'))) } catch { /* Missing or unreadable state starts fresh. */ }
    })()
  }

  private save(): Promise<void> {
    const snapshot = JSON.stringify(this.state)
    const job = this.writes.then(async () => {
      await mkdir(this.home, { recursive: true })
      const file = join(this.home, STAR_PROMPT_FILE)
      await writeFile(`${file}.tmp`, snapshot, { mode: 0o600 })
      await rename(`${file}.tmp`, file)
    })
    this.writes = job.catch(() => {})
    return job
  }

  private async complete(): Promise<void> {
    this.state = { ...this.state, completed: true, deferredUntil: null }
    await this.save()
  }

  private async starred(): Promise<StarredCheck> {
    if (this.check && this.check.expiresAt > this.now()) return this.check.value
    // Concurrent callers share one probe so prompts cannot spend GitHub admission.
    this.inFlight ??= this.runner.starred().then(value => {
      this.check = { value, expiresAt: this.now() + (value === null ? STAR_CHECK_FAILURE_TTL_MS : STAR_CHECK_TTL_MS) }
      return value
    }).finally(() => { this.inFlight = null })
    return this.inFlight
  }

  private async ask(): Promise<StarPromptDecision> {
    let starred: StarredCheck
    try { starred = await this.starred() } catch { starred = null }
    if (this.state.completed) return NOT_DUE
    if (starred === null) return { prompt: true, mode: 'web' }
    if (starred) { await this.complete(); return NOT_DUE }
    return { prompt: true, mode: 'gh' }
  }

  private async record(count: number): Promise<StarPromptDecision> {
    await this.load()
    if (this.state.completed) return NOT_DUE
    this.state.completedRuns += count
    await this.save()
    return starPromptDue(this.state, this.now()) ? this.ask() : NOT_DUE
  }

  /** Reports are queued so a burst of completions counts every run without racing the probe. */
  runCompleted(count = 1): Promise<StarPromptDecision> {
    const job = this.queue.then(() => this.record(count))
    this.queue = job.then(() => {}, () => {})
    return job
  }

  async dismiss(): Promise<void> {
    await this.load()
    this.state = deferStarPrompt(this.state, this.now())
    await this.save()
  }

  async star(): Promise<boolean> {
    await this.load()
    if (this.state.completed) return true
    let starred = false
    try { starred = await this.runner.star() } catch { starred = false }
    if (starred) await this.complete()
    return starred
  }
}
