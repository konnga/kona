import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, existsSync } from 'node:fs'
import { mkdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { Readable } from 'node:stream'
import type { ReadableStream as NodeReadableStream } from 'node:stream/web'
import {
  compareSemver,
  DEFAULT_APP_UPDATE_PREFERENCES,
  formatReleaseNotes,
  isNewerVersion,
  KONA_GITHUB_OWNER,
  KONA_GITHUB_REPO,
  KONA_RELEASES_URL,
  normalizeVersion,
  parseSha256Sums,
  selectReleaseAsset,
  type AppUpdateMode,
  type AppUpdatePreferences,
  type AppUpdateState,
  type ReleaseAssetCandidate,
} from '@kona/shared/app-update'
import { t } from '@kona/shared/i18n'

const CHECK_INITIAL_DELAY_MS = 8_000
const CHECK_INTERVAL_MS = 60 * 60 * 1000
const FOREGROUND_CHECK_COOLDOWN_MS = 30 * 60 * 1000
const FOREGROUND_CHECK_DEBOUNCE_MS = 1_500
const FOREGROUND_RETRY_FLOOR_MS = 60 * 1000
const RETRY_BACKOFF_MS = [2 * 60 * 1000, 10 * 60 * 1000, 30 * 60 * 1000] as const
const REQUEST_TIMEOUT_MS = 15_000
const DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000
const RELEASES_API_URL = `https://api.github.com/repos/${KONA_GITHUB_OWNER}/${KONA_GITHUB_REPO}/releases?per_page=10`
const ALLOWED_RELEASE_HOST = new Set(['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'codeload.github.com'])

interface StoredUpdatePreferences extends Partial<AppUpdatePreferences> {
  lastCheckedAt?: number
  releasesEtag?: string
  releasesEtagVersion?: string
  releasesEtagPrerelease?: boolean
}

interface GitHubReleaseRecord {
  tag_name?: string
  name?: string | null
  body?: string | null
  html_url?: string
  published_at?: string | null
  draft?: boolean
  prerelease?: boolean
  assets?: ReleaseAssetCandidate[]
}

export interface AutoUpdaterLike {
  autoDownload: boolean
  autoInstallOnAppQuit: boolean
  allowPrerelease: boolean
  on(event: 'checking-for-update', listener: () => void): this
  on(event: 'update-available', listener: (info: { version?: string; releaseName?: string | null; releaseNotes?: unknown; releaseDate?: string }) => void): this
  on(event: 'update-not-available', listener: () => void): this
  on(event: 'download-progress', listener: (progress: { percent?: number; transferred?: number; total?: number; bytesPerSecond?: number }) => void): this
  on(event: 'update-downloaded', listener: (info: { version?: string; releaseName?: string | null; releaseNotes?: unknown; releaseDate?: string }) => void): this
  on(event: 'error', listener: (error: Error) => void): this
  checkForUpdates(): Promise<unknown>
  downloadUpdate(): Promise<unknown>
  quitAndInstall(isSilent?: boolean, isForceRunAfter?: boolean): void
}

export interface AppUpdaterOptions {
  currentVersion: string
  userDataDir: string
  downloadsDir: string
  platform?: NodeJS.Platform
  arch?: string
  isPackaged: boolean
  resourcesPath?: string
  mode?: AppUpdateMode
  detectMode?: () => Promise<AppUpdateMode>
  disableAutoSchedule?: boolean
  now?: () => number
  initialDelayMs?: number
  checkIntervalMs?: number
  foregroundCooldownMs?: number
  foregroundDebounceMs?: number
  retryBackoffMs?: readonly number[]
  fetchImpl?: typeof fetch
  openExternal?: (url: string) => Promise<void>
  openPath?: (path: string) => Promise<string>
  loadAutoUpdater?: () => Promise<AutoUpdaterLike | null>
  applyMacSelfReplace?: (zipPath: string) => Promise<void>
  onChange?: (state: AppUpdateState) => void
}

function isAllowedGithubUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return url.protocol === 'https:' && ALLOWED_RELEASE_HOST.has(url.hostname)
  } catch {
    return false
  }
}

function sanitizeAssetFileName(name: string): string {
  const base = basename(name).replace(/[\\/:*?"<>|]/g, '_')
  if (!base || base === '.' || base === '..') return 'Kona-Update'
  return base
}

function hashFileSha256(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(filePath)
    stream.on('error', reject)
    stream.on('data', chunk => hash.update(chunk))
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

function formatErrorMessage(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error ?? '')
  if (/abort|timeout/i.test(raw)) return t('检查更新超时，请稍后重试。')
  if (/ENOTFOUND|ECONNREFUSED|ECONNRESET|ERR_NETWORK|fetch failed|net::/i.test(raw)) return t('无法连接到 GitHub，请检查网络或代理设置。')
  if (/403|rate limit/i.test(raw)) return t('GitHub API 请求频率受限，请稍后重试或前往发布页查看。')
  const cleaned = raw.replace(/^Error:\s*/i, '').trim()
  return cleaned ? cleaned.slice(0, 240) : t('检查更新失败，请稍后重试。')
}

export class AppUpdaterService {
  private readonly currentVersion: string
  private readonly prefsPath: string
  private readonly downloadsDir: string
  private readonly platform: NodeJS.Platform
  private readonly arch: string
  private readonly isPackaged: boolean
  private readonly fetchImpl: typeof fetch
  private readonly openExternalFn: (url: string) => Promise<void>
  private readonly openPathFn: (path: string) => Promise<string>
  private readonly loadAutoUpdaterFn: () => Promise<AutoUpdaterLike | null>
  private readonly applyMacSelfReplaceFn: ((zipPath: string) => Promise<void>) | undefined
  private readonly onChange: ((state: AppUpdateState) => void) | undefined
  private readonly detectModeFn: () => Promise<AppUpdateMode>
  private readonly disableAutoSchedule: boolean
  private readonly nowFn: () => number
  private readonly initialDelayMs: number
  private readonly checkIntervalMs: number
  private readonly foregroundCooldownMs: number
  private readonly foregroundDebounceMs: number
  private readonly retryBackoffMs: readonly number[]

  private stateValue: AppUpdateState
  private modeResolved: Promise<AppUpdateMode> | null = null
  private prefsLoaded: Promise<void> | null = null
  private autoUpdaterPromise: Promise<AutoUpdaterLike | null> | null = null
  private autoUpdaterWired = false
  private checkInFlight: Promise<AppUpdateState> | null = null
  private downloadInFlight: Promise<AppUpdateState> | null = null
  private activeDownloadAbort: AbortController | null = null
  private lastCheckWasManual = false
  private downloadSilent = false
  private pendingChecksumsUrl: string | null = null
  private lastCheckedAtMs: number | null = null
  private lastAttemptAtMs = 0
  private releasesEtag: string | null = null
  private releasesEtagPrerelease = false
  private consecutiveBackgroundFailures = 0
  private initialTimer: NodeJS.Timeout | undefined
  private intervalTimer: NodeJS.Timeout | undefined
  private retryTimer: NodeJS.Timeout | undefined
  private foregroundTimer: NodeJS.Timeout | undefined
  private cleanupHooks: Array<() => void> = []
  private closed = false

  constructor(options: AppUpdaterOptions) {
    this.currentVersion = normalizeVersion(options.currentVersion)
    this.prefsPath = join(options.userDataDir, 'app-update.json')
    this.downloadsDir = options.downloadsDir
    this.platform = options.platform ?? process.platform
    this.arch = options.arch ?? process.arch
    this.isPackaged = options.isPackaged
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch
    this.openExternalFn = options.openExternal ?? (async () => {})
    this.openPathFn = options.openPath ?? (async () => '')
    this.loadAutoUpdaterFn = options.loadAutoUpdater ?? (async () => null)
    this.applyMacSelfReplaceFn = options.applyMacSelfReplace
    this.onChange = options.onChange
    this.disableAutoSchedule = options.disableAutoSchedule ?? false
    this.nowFn = options.now ?? (() => Date.now())
    this.initialDelayMs = options.initialDelayMs ?? CHECK_INITIAL_DELAY_MS
    this.checkIntervalMs = options.checkIntervalMs ?? CHECK_INTERVAL_MS
    this.foregroundCooldownMs = options.foregroundCooldownMs ?? FOREGROUND_CHECK_COOLDOWN_MS
    this.foregroundDebounceMs = options.foregroundDebounceMs ?? FOREGROUND_CHECK_DEBOUNCE_MS
    this.retryBackoffMs = options.retryBackoffMs ?? RETRY_BACKOFF_MS
    this.detectModeFn = options.detectMode ?? (async () => options.mode ?? 'manual')

    this.stateValue = {
      currentVersion: this.currentVersion,
      mode: options.mode ?? 'manual',
      phase: 'idle',
      silentDownload: false,
      availableVersion: null,
      releaseName: null,
      releaseNotes: null,
      releaseDate: null,
      releaseUrl: null,
      downloadUrl: null,
      assetName: null,
      downloadedFilePath: null,
      progress: null,
      checkedAt: null,
      error: null,
      preferences: { ...DEFAULT_APP_UPDATE_PREFERENCES },
    }
  }

  async init(): Promise<void> {
    await this.ensureInitialized()
    this.scheduleChecks()
  }

  private async ensureInitialized(): Promise<void> {
    if (!this.prefsLoaded) {
      this.prefsLoaded = this.loadPreferences()
    }
    await this.prefsLoaded
    if (!this.modeResolved) {
      this.modeResolved = this.detectModeFn().catch(() => 'manual' as const)
    }
    const mode = await this.modeResolved
    if (this.stateValue.mode !== mode) {
      this.patchState({ mode })
    }
  }

  private async loadPreferences(): Promise<void> {
    try {
      const raw = await readFile(this.prefsPath, 'utf8')
      const parsed = JSON.parse(raw) as StoredUpdatePreferences
      const includePrerelease = typeof parsed.includePrerelease === 'boolean' ? parsed.includePrerelease : DEFAULT_APP_UPDATE_PREFERENCES.includePrerelease
      this.stateValue = {
        ...this.stateValue,
        preferences: {
          autoCheck: typeof parsed.autoCheck === 'boolean' ? parsed.autoCheck : DEFAULT_APP_UPDATE_PREFERENCES.autoCheck,
          autoDownload: typeof parsed.autoDownload === 'boolean' ? parsed.autoDownload : DEFAULT_APP_UPDATE_PREFERENCES.autoDownload,
          includePrerelease,
        },
      }
      if (typeof parsed.lastCheckedAt === 'number' && Number.isFinite(parsed.lastCheckedAt) && parsed.lastCheckedAt > 0) {
        this.lastCheckedAtMs = parsed.lastCheckedAt
      }
      if (
        typeof parsed.releasesEtag === 'string'
        && parsed.releasesEtag.trim().length > 0
        && parsed.releasesEtagVersion === this.currentVersion
        && parsed.releasesEtagPrerelease === includePrerelease
      ) {
        this.releasesEtag = parsed.releasesEtag.trim()
        this.releasesEtagPrerelease = includePrerelease
      }
    } catch {
      // Missing or invalid preference file falls back to defaults.
    }
  }

  private async savePreferences(preferences: AppUpdatePreferences): Promise<void> {
    try {
      await mkdir(join(this.prefsPath, '..'), { recursive: true })
      const payload: StoredUpdatePreferences = {
        ...preferences,
        ...(this.lastCheckedAtMs !== null ? { lastCheckedAt: this.lastCheckedAtMs } : {}),
        ...(this.releasesEtag ? {
          releasesEtag: this.releasesEtag,
          releasesEtagVersion: this.currentVersion,
          releasesEtagPrerelease: this.releasesEtagPrerelease,
        } : {}),
      }
      await writeFile(this.prefsPath, JSON.stringify(payload, null, 2), 'utf8')
    } catch {
      // Ignore disk persistence errors.
    }
  }

  private scheduleChecks(): void {
    this.clearTimers()
    if (this.closed || this.disableAutoSchedule || !this.isPackaged || !this.stateValue.preferences.autoCheck) return
    this.initialTimer = setTimeout(() => {
      this.initialTimer = undefined
      if (!this.closed && this.stateValue.preferences.autoCheck) {
        void this.check({ manual: false }).catch(() => {})
      }
    }, this.initialDelayMs)
    this.initialTimer.unref()
    this.intervalTimer = setInterval(() => {
      if (!this.closed && this.stateValue.preferences.autoCheck) {
        void this.check({ manual: false }).catch(() => {})
      }
    }, this.checkIntervalMs)
    this.intervalTimer.unref()
  }

  private scheduleBackgroundRetry(): void {
    if (this.closed || this.disableAutoSchedule || !this.isPackaged || !this.stateValue.preferences.autoCheck) return
    if (this.consecutiveBackgroundFailures >= this.retryBackoffMs.length) return
    const delay = this.retryBackoffMs[this.consecutiveBackgroundFailures]
    this.consecutiveBackgroundFailures += 1
    if (delay === undefined || delay <= 0) return
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = undefined
      if (!this.closed && this.stateValue.preferences.autoCheck && !this.checkInFlight) {
        void this.check({ manual: false }).catch(() => {})
      }
    }, delay)
    this.retryTimer.unref()
  }

  private recordSuccessfulCheck(etag?: string | null): void {
    this.consecutiveBackgroundFailures = 0
    if (this.retryTimer) {
      clearTimeout(this.retryTimer)
      this.retryTimer = undefined
    }
    this.lastCheckedAtMs = this.nowFn()
    if (etag !== undefined) {
      this.releasesEtag = etag
      this.releasesEtagPrerelease = this.stateValue.preferences.includePrerelease
    }
    void this.savePreferences(this.stateValue.preferences)
  }

  /**
   * Called on window focus or system resume. Performs only an in-memory timestamp
   * check so frequent focus switches have zero disk/network overhead; only when the
   * cooldown has elapsed does it schedule a debounced silent check.
   */
  notifyForegroundActivity(): void {
    if (
      this.closed
      || this.disableAutoSchedule
      || !this.isPackaged
      || !this.stateValue.preferences.autoCheck
      || this.checkInFlight
      || this.downloadInFlight
      || this.initialTimer
      || this.foregroundTimer
      || this.stateValue.phase === 'downloading'
      || this.stateValue.phase === 'downloaded'
    ) {
      return
    }
    const now = this.nowFn()
    if (this.lastCheckedAtMs !== null && now - this.lastCheckedAtMs < this.foregroundCooldownMs) return
    if (this.lastAttemptAtMs > 0 && now - this.lastAttemptAtMs < Math.min(FOREGROUND_RETRY_FLOOR_MS, this.foregroundCooldownMs)) return
    this.foregroundTimer = setTimeout(() => {
      this.foregroundTimer = undefined
      if (!this.closed && this.stateValue.preferences.autoCheck && !this.checkInFlight) {
        void this.check({ manual: false }).catch(() => {})
      }
    }, this.foregroundDebounceMs)
    this.foregroundTimer.unref()
  }

  onClose(cleanup: () => void): void {
    if (this.closed) {
      cleanup()
      return
    }
    this.cleanupHooks.push(cleanup)
  }

  private clearTimers(): void {
    if (this.initialTimer) clearTimeout(this.initialTimer)
    if (this.intervalTimer) clearInterval(this.intervalTimer)
    if (this.retryTimer) clearTimeout(this.retryTimer)
    if (this.foregroundTimer) clearTimeout(this.foregroundTimer)
    this.initialTimer = undefined
    this.intervalTimer = undefined
    this.retryTimer = undefined
    this.foregroundTimer = undefined
  }

  private patchState(patch: Partial<AppUpdateState>): void {
    const next: AppUpdateState = {
      ...this.stateValue,
      ...patch,
      preferences: patch.preferences ? { ...patch.preferences } : { ...this.stateValue.preferences },
      progress: patch.progress !== undefined ? (patch.progress ? { ...patch.progress } : null) : (this.stateValue.progress ? { ...this.stateValue.progress } : null),
    }
    this.stateValue = next
    if (!this.closed) this.onChange?.(this.snapshot())
  }

  snapshot(): AppUpdateState {
    return {
      ...this.stateValue,
      preferences: { ...this.stateValue.preferences },
      progress: this.stateValue.progress ? { ...this.stateValue.progress } : null,
    }
  }

  async getState(): Promise<AppUpdateState> {
    await this.ensureInitialized()
    return this.snapshot()
  }

  async setPreferences(patch: { autoCheck?: boolean | undefined; autoDownload?: boolean | undefined; includePrerelease?: boolean | undefined }): Promise<AppUpdateState> {
    await this.ensureInitialized()
    const nextPrefs: AppUpdatePreferences = {
      autoCheck: typeof patch.autoCheck === 'boolean' ? patch.autoCheck : this.stateValue.preferences.autoCheck,
      autoDownload: typeof patch.autoDownload === 'boolean' ? patch.autoDownload : this.stateValue.preferences.autoDownload,
      includePrerelease: typeof patch.includePrerelease === 'boolean' ? patch.includePrerelease : this.stateValue.preferences.includePrerelease,
    }
    const prereleaseChanged = nextPrefs.includePrerelease !== this.stateValue.preferences.includePrerelease
    if (prereleaseChanged) {
      this.releasesEtag = null
    }
    this.patchState({ preferences: nextPrefs })
    await this.savePreferences(nextPrefs)
    if (this.autoUpdaterPromise) {
      const updater = await this.autoUpdaterPromise.catch(() => null)
      if (updater) updater.allowPrerelease = nextPrefs.includePrerelease
    }
    this.scheduleChecks()
    if (prereleaseChanged && this.stateValue.phase === 'up-to-date') {
      this.patchState({ phase: 'idle' })
    }
    return this.snapshot()
  }

  private async ensureAutoUpdater(): Promise<AutoUpdaterLike | null> {
    if (!this.autoUpdaterPromise) {
      this.autoUpdaterPromise = this.loadAutoUpdaterFn().catch(() => null)
    }
    const updater = await this.autoUpdaterPromise
    if (!updater) return null
    updater.autoDownload = false
    updater.autoInstallOnAppQuit = true
    updater.allowPrerelease = this.stateValue.preferences.includePrerelease
    if (!this.autoUpdaterWired) {
      this.autoUpdaterWired = true
      updater.on('checking-for-update', () => {
        if (this.stateValue.phase !== 'downloading' && this.stateValue.phase !== 'downloaded') {
          this.patchState({ phase: 'checking', error: null })
        }
      })
      updater.on('update-available', info => {
        const version = info.version ? normalizeVersion(info.version) : null
        this.patchState({
          phase: 'available',
          availableVersion: version,
          releaseName: info.releaseName ?? (version ? `Kona v${version}` : null),
          releaseNotes: formatReleaseNotes(info.releaseNotes),
          releaseDate: info.releaseDate ?? null,
          releaseUrl: version ? `${KONA_RELEASES_URL}/tag/v${version}` : KONA_RELEASES_URL,
          progress: null,
          checkedAt: new Date().toISOString(),
          error: null,
        })
      })
      updater.on('update-not-available', () => {
        this.patchState({
          phase: 'up-to-date',
          availableVersion: null,
          releaseName: null,
          releaseNotes: null,
          releaseDate: null,
          releaseUrl: null,
          downloadUrl: null,
          assetName: null,
          downloadedFilePath: null,
          progress: null,
          checkedAt: new Date().toISOString(),
          error: null,
        })
      })
      updater.on('download-progress', progress => {
        this.patchState({
          phase: 'downloading',
          progress: {
            percent: Math.max(0, Math.min(100, Math.round((progress.percent ?? 0) * 10) / 10)),
            transferred: Math.max(0, Math.round(progress.transferred ?? 0)),
            total: Math.max(0, Math.round(progress.total ?? 0)),
            bytesPerSecond: Math.max(0, Math.round(progress.bytesPerSecond ?? 0)),
          },
          error: null,
        })
      })
      updater.on('update-downloaded', info => {
        const version = info.version ? normalizeVersion(info.version) : this.stateValue.availableVersion
        this.downloadSilent = false
        this.patchState({
          phase: 'downloaded',
          silentDownload: false,
          availableVersion: version,
          releaseName: info.releaseName ?? this.stateValue.releaseName ?? (version ? `Kona v${version}` : null),
          releaseNotes: formatReleaseNotes(info.releaseNotes) ?? this.stateValue.releaseNotes,
          releaseDate: info.releaseDate ?? this.stateValue.releaseDate,
          releaseUrl: version ? `${KONA_RELEASES_URL}/tag/v${version}` : this.stateValue.releaseUrl,
          progress: {
            percent: 100,
            transferred: this.stateValue.progress?.total ?? this.stateValue.progress?.transferred ?? 0,
            total: this.stateValue.progress?.total ?? 0,
            bytesPerSecond: 0,
          },
          error: null,
        })
      })
      updater.on('error', error => {
        if (!this.lastCheckWasManual && this.stateValue.phase === 'checking') {
          this.patchState({ phase: 'idle', error: null })
          return
        }
        if (this.downloadSilent && this.stateValue.phase === 'downloading') {
          this.downloadSilent = false
          this.patchState({ phase: 'available', silentDownload: false, progress: null, error: null })
          return
        }
        this.downloadSilent = false
        this.patchState({
          phase: 'error',
          silentDownload: false,
          progress: null,
          error: formatErrorMessage(error),
        })
      })
    }
    return updater
  }

  async check(options?: { manual?: boolean | undefined }): Promise<AppUpdateState> {
    await this.ensureInitialized()
    const manual = options?.manual !== false
    if (this.stateValue.phase === 'downloading' || this.stateValue.phase === 'downloaded') {
      return this.snapshot()
    }
    if (this.checkInFlight) return this.checkInFlight
    this.lastCheckWasManual = manual
    this.checkInFlight = this.runCheck(manual).finally(() => {
      this.checkInFlight = null
    })
    return this.checkInFlight
  }

  private async runCheck(manual: boolean): Promise<AppUpdateState> {
    this.lastAttemptAtMs = this.nowFn()
    this.patchState({ phase: 'checking', error: null })
    if (this.stateValue.mode === 'auto') {
      const updater = await this.ensureAutoUpdater()
      if (updater) {
        try {
          await updater.checkForUpdates()
          // If autoUpdater found a newer release, keep its state; otherwise enrich or keep up-to-date.
          if (this.stateValue.phase === 'checking') {
            this.patchState({ phase: 'up-to-date', checkedAt: new Date(this.nowFn()).toISOString() })
          }
          this.recordSuccessfulCheck()
          if (this.stateValue.phase === 'available' && !manual && this.stateValue.preferences.autoDownload) {
            void this.download({ silent: true }).catch(() => {})
          }
          return this.snapshot()
        } catch (error) {
          if (!manual) {
            this.patchState({ phase: 'idle', error: null })
            this.scheduleBackgroundRetry()
            return this.snapshot()
          }
          this.patchState({ phase: 'error', error: formatErrorMessage(error), checkedAt: new Date(this.nowFn()).toISOString() })
          return this.snapshot()
        }
      }
      // Fallback to manual mode if autoUpdater failed to load
      this.patchState({ mode: 'manual' })
    }

    return this.checkViaGithubReleases(manual)
  }

  private async checkViaGithubReleases(manual: boolean): Promise<AppUpdateState> {
    try {
      const useConditionalEtag = !manual
        && Boolean(this.releasesEtag)
        && this.releasesEtagPrerelease === this.stateValue.preferences.includePrerelease
      const headers: Record<string, string> = {
        Accept: 'application/vnd.github+json',
        'User-Agent': `Kona/${this.currentVersion}`,
        ...(useConditionalEtag && this.releasesEtag ? { 'If-None-Match': this.releasesEtag } : {}),
      }
      const response = await this.fetchImpl(RELEASES_API_URL, {
        headers,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      const nowIso = new Date(this.nowFn()).toISOString()
      if (response.status === 304 && useConditionalEtag) {
        this.patchState({
          phase: 'up-to-date',
          checkedAt: nowIso,
          error: null,
        })
        this.recordSuccessfulCheck()
        return this.snapshot()
      }
      if (!response.ok) {
        if (response.status === 404) {
          this.patchState({
            phase: 'up-to-date',
            availableVersion: null,
            releaseName: null,
            releaseNotes: null,
            releaseDate: null,
            releaseUrl: null,
            downloadUrl: null,
            assetName: null,
            downloadedFilePath: null,
            progress: null,
            checkedAt: nowIso,
            error: null,
          })
          this.recordSuccessfulCheck(null)
          return this.snapshot()
        }
        throw new Error(`HTTP ${response.status}`)
      }
      const responseEtag = response.headers.get('etag')?.trim() || null
      const releases = await response.json() as unknown
      if (!Array.isArray(releases)) throw new Error('Invalid release response')

      const candidates = (releases as GitHubReleaseRecord[])
        .filter(item => item && !item.draft && typeof item.tag_name === 'string' && item.tag_name.trim().length > 0)
        .filter(item => this.stateValue.preferences.includePrerelease || !item.prerelease)
        .sort((a, b) => compareSemver(b.tag_name!, a.tag_name!))

      const latest = candidates[0]
      if (!latest || !isNewerVersion(latest.tag_name!, this.currentVersion)) {
        this.pendingChecksumsUrl = null
        this.patchState({
          phase: 'up-to-date',
          availableVersion: null,
          releaseName: null,
          releaseNotes: null,
          releaseDate: null,
          releaseUrl: null,
          downloadUrl: null,
          assetName: null,
          downloadedFilePath: null,
          progress: null,
          checkedAt: nowIso,
          error: null,
        })
        this.recordSuccessfulCheck(responseEtag)
        return this.snapshot()
      }

      const version = normalizeVersion(latest.tag_name!)
      const assets = Array.isArray(latest.assets) ? latest.assets : []
      const preferZip = this.stateValue.mode === 'mac-replace'
      const selected = selectReleaseAsset(assets, this.platform, this.arch, { preferZip })
      const resolvedMode: AppUpdateMode = preferZip && selected && !selected.name.toLowerCase().endsWith('.zip')
        ? 'manual'
        : this.stateValue.mode
      const checksumsAsset = assets.find(asset => asset.name.toLowerCase() === 'sha256sums.txt')
      this.pendingChecksumsUrl = checksumsAsset && isAllowedGithubUrl(checksumsAsset.browser_download_url)
        ? checksumsAsset.browser_download_url
        : null

      const releaseUrl = latest.html_url && isAllowedGithubUrl(latest.html_url)
        ? latest.html_url
        : `${KONA_RELEASES_URL}/tag/v${version}`
      const downloadUrl = selected && isAllowedGithubUrl(selected.browser_download_url)
        ? selected.browser_download_url
        : null

      this.patchState({
        mode: resolvedMode,
        phase: 'available',
        silentDownload: false,
        availableVersion: version,
        releaseName: latest.name?.trim() || `Kona v${version}`,
        releaseNotes: formatReleaseNotes(latest.body),
        releaseDate: latest.published_at ?? null,
        releaseUrl,
        downloadUrl,
        assetName: selected?.name ?? null,
        downloadedFilePath: null,
        progress: null,
        checkedAt: nowIso,
        error: null,
      })
      // Never cache ETag when an update is available so subsequent checks can pick up edited notes or assets.
      this.recordSuccessfulCheck(null)
      if (!manual && this.stateValue.preferences.autoDownload && downloadUrl && selected?.name) {
        void this.download({ silent: true }).catch(() => {})
      }
      return this.snapshot()
    } catch (error) {
      if (!manual) {
        this.patchState({ phase: 'idle', error: null })
        this.scheduleBackgroundRetry()
        return this.snapshot()
      }
      this.patchState({
        phase: 'error',
        progress: null,
        checkedAt: new Date(this.nowFn()).toISOString(),
        error: formatErrorMessage(error),
      })
      return this.snapshot()
    }
  }

  async download(options?: { silent?: boolean | undefined }): Promise<AppUpdateState> {
    await this.ensureInitialized()
    const silent = options?.silent === true
    if (this.stateValue.phase === 'downloaded') return this.snapshot()
    if (this.downloadInFlight) {
      if (!silent && this.downloadSilent) {
        this.downloadSilent = false
        this.patchState({ silentDownload: false })
      }
      return this.downloadInFlight
    }
    if (this.stateValue.phase !== 'available' && this.stateValue.phase !== 'error') {
      return this.snapshot()
    }
    this.downloadSilent = silent
    this.downloadInFlight = this.runDownload(silent).finally(() => {
      this.downloadInFlight = null
      this.activeDownloadAbort = null
      this.downloadSilent = false
    })
    return this.downloadInFlight
  }

  private async runDownload(silent: boolean): Promise<AppUpdateState> {
    if (this.stateValue.mode === 'auto') {
      const updater = await this.ensureAutoUpdater()
      if (updater) {
        this.patchState({
          phase: 'downloading',
          silentDownload: silent,
          progress: { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 },
          error: null,
        })
        try {
          await updater.downloadUpdate()
          return this.snapshot()
        } catch (error) {
          if (this.downloadSilent) {
            this.patchState({ phase: 'available', silentDownload: false, progress: null, error: null })
            return this.snapshot()
          }
          this.patchState({
            phase: 'error',
            silentDownload: false,
            progress: null,
            error: formatErrorMessage(error),
          })
          return this.snapshot()
        }
      }
    }

    const downloadUrl = this.stateValue.downloadUrl
    const assetName = this.stateValue.assetName
    if (!downloadUrl || !assetName || !isAllowedGithubUrl(downloadUrl)) {
      if (!silent) await this.openRelease()
      return this.snapshot()
    }

    const safeName = sanitizeAssetFileName(assetName)
    await mkdir(this.downloadsDir, { recursive: true })
    const finalPath = join(this.downloadsDir, safeName)
    const tempPath = join(this.downloadsDir, `${safeName}.kona-download`)

    const expectedSha = await this.fetchExpectedSha256(assetName)
    if (expectedSha && existsSync(finalPath)) {
      try {
        const existingHash = await hashFileSha256(finalPath)
        if (existingHash === expectedSha) {
          const info = await stat(finalPath)
          this.patchState({
            phase: 'downloaded',
            silentDownload: false,
            downloadedFilePath: finalPath,
            progress: { percent: 100, transferred: info.size, total: info.size, bytesPerSecond: 0 },
            error: null,
          })
          return this.snapshot()
        }
      } catch {
        // Re-download if existing file cannot be hashed.
      }
    }

    const abort = new AbortController()
    this.activeDownloadAbort = abort
    const timeout = setTimeout(() => abort.abort(), DOWNLOAD_TIMEOUT_MS)
    this.patchState({
      phase: 'downloading',
      silentDownload: silent,
      progress: { percent: 0, transferred: 0, total: 0, bytesPerSecond: 0 },
      error: null,
    })

    try {
      const response = await this.fetchImpl(downloadUrl, {
        headers: { 'User-Agent': `Kona/${this.currentVersion}` },
        redirect: 'follow',
        signal: abort.signal,
      })
      if (!response.ok || !response.body) {
        throw new Error(`HTTP ${response.status}`)
      }
      const total = Number(response.headers.get('content-length') ?? '0') || 0
      const hash = createHash('sha256')
      const out = createWriteStream(tempPath)
      const stream = Readable.fromWeb(response.body as unknown as NodeReadableStream)
      let transferred = 0
      const startedAt = Date.now()
      let lastReportAt = 0

      await new Promise<void>((resolve, reject) => {
        out.on('error', reject)
        stream.on('error', reject)
        stream.on('data', (chunk: Buffer) => {
          hash.update(chunk)
          transferred += chunk.length
          const now = Date.now()
          if (now - lastReportAt >= 120 || (total > 0 && transferred >= total)) {
            lastReportAt = now
            const elapsedSec = Math.max(0.05, (now - startedAt) / 1000)
            const percent = total > 0 ? Math.min(100, Math.round((transferred / total) * 1000) / 10) : 0
            this.patchState({
              phase: 'downloading',
              progress: {
                percent,
                transferred,
                total,
                bytesPerSecond: Math.round(transferred / elapsedSec),
              },
            })
          }
        })
        out.on('finish', resolve)
        stream.pipe(out)
      })

      const actualSha = hash.digest('hex')
      if (expectedSha && actualSha !== expectedSha) {
        await rm(tempPath, { force: true }).catch(() => {})
        throw new Error(t('安装包校验失败（SHA-256 不匹配），请重试或前往发布页下载。'))
      }

      await rm(finalPath, { force: true }).catch(() => {})
      await rename(tempPath, finalPath)
      this.patchState({
        phase: 'downloaded',
        silentDownload: false,
        downloadedFilePath: finalPath,
        progress: {
          percent: 100,
          transferred,
          total: total || transferred,
          bytesPerSecond: 0,
        },
        error: null,
      })
      return this.snapshot()
    } catch (error) {
      await rm(tempPath, { force: true }).catch(() => {})
      if (this.closed) return this.snapshot()
      if (this.downloadSilent) {
        this.patchState({
          phase: 'available',
          silentDownload: false,
          progress: null,
          error: null,
        })
        return this.snapshot()
      }
      this.patchState({
        phase: 'error',
        silentDownload: false,
        progress: null,
        error: formatErrorMessage(error),
      })
      return this.snapshot()
    } finally {
      clearTimeout(timeout)
    }
  }

  private async fetchExpectedSha256(assetName: string): Promise<string | null> {
    if (!this.pendingChecksumsUrl || !isAllowedGithubUrl(this.pendingChecksumsUrl)) return null
    try {
      const response = await this.fetchImpl(this.pendingChecksumsUrl, {
        headers: { 'User-Agent': `Kona/${this.currentVersion}` },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
      if (!response.ok) return null
      const sums = parseSha256Sums(await response.text())
      return sums.get(assetName) ?? null
    } catch {
      return null
    }
  }

  async install(): Promise<void> {
    await this.ensureInitialized()
    if (this.stateValue.phase !== 'downloaded') return

    if (this.stateValue.mode === 'auto') {
      const updater = await this.ensureAutoUpdater()
      if (updater) {
        updater.quitAndInstall(false, true)
        return
      }
    }

    const filePath = this.stateValue.downloadedFilePath
    if (this.stateValue.mode === 'mac-replace' && filePath && filePath.toLowerCase().endsWith('.zip') && existsSync(filePath) && this.applyMacSelfReplaceFn) {
      try {
        await this.applyMacSelfReplaceFn(filePath)
        return
      } catch (error) {
        this.patchState({
          phase: 'error',
          error: formatErrorMessage(error),
        })
        return
      }
    }

    if (filePath && existsSync(filePath)) {
      const errorMessage = await this.openPathFn(filePath)
      if (!errorMessage) return
    }
    await this.openRelease()
  }

  async openRelease(): Promise<void> {
    await this.ensureInitialized()
    const target = this.stateValue.releaseUrl && isAllowedGithubUrl(this.stateValue.releaseUrl)
      ? this.stateValue.releaseUrl
      : KONA_RELEASES_URL
    await this.openExternalFn(target)
  }

  close(): void {
    this.closed = true
    this.clearTimers()
    this.activeDownloadAbort?.abort()
    this.activeDownloadAbort = null
    for (const cleanup of this.cleanupHooks) {
      try { cleanup() } catch { /* ignore listener cleanup errors */ }
    }
    this.cleanupHooks = []
  }
}
