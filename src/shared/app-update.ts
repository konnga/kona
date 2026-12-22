export type AppUpdateMode = 'auto' | 'mac-replace' | 'manual'

export type AppUpdatePhase =
  | 'idle'
  | 'checking'
  | 'available'
  | 'up-to-date'
  | 'downloading'
  | 'downloaded'
  | 'error'

export interface AppUpdateProgress {
  percent: number
  transferred: number
  total: number
  bytesPerSecond: number
}

export interface AppUpdatePreferences {
  autoCheck: boolean
  autoDownload: boolean
  includePrerelease: boolean
}

export interface AppUpdateState {
  currentVersion: string
  mode: AppUpdateMode
  phase: AppUpdatePhase
  silentDownload: boolean
  availableVersion: string | null
  releaseName: string | null
  releaseNotes: string | null
  releaseDate: string | null
  releaseUrl: string | null
  downloadUrl: string | null
  assetName: string | null
  downloadedFilePath: string | null
  progress: AppUpdateProgress | null
  checkedAt: string | null
  error: string | null
  preferences: AppUpdatePreferences
}

export interface AppUpdateBridge {
  appUpdateState?(): Promise<AppUpdateState>
  checkForAppUpdate?(options?: { manual?: boolean }): Promise<AppUpdateState>
  downloadAppUpdate?(): Promise<AppUpdateState>
  installAppUpdate?(): Promise<void>
  openAppUpdateRelease?(): Promise<void>
  setAppUpdatePreferences?(patch: Partial<AppUpdatePreferences>): Promise<AppUpdateState>
  onAppUpdateChange?(listener: (state: AppUpdateState) => void): () => void
}

export interface ReleaseAssetCandidate {
  name: string
  browser_download_url: string
  size?: number
}

export const DEFAULT_APP_UPDATE_PREFERENCES: AppUpdatePreferences = {
  autoCheck: true,
  autoDownload: true,
  includePrerelease: false,
}

export const KONA_GITHUB_OWNER = 'konnga'
export const KONA_GITHUB_REPO = 'kona'
export const KONA_RELEASES_URL = `https://github.com/${KONA_GITHUB_OWNER}/${KONA_GITHUB_REPO}/releases`

interface ParsedSemver {
  major: number
  minor: number
  patch: number
  prerelease: string[]
}

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '')
}

export function parseSemver(raw: string): ParsedSemver | null {
  const cleaned = normalizeVersion(raw).split('+')[0] ?? ''
  const match = cleaned.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: match[4] ? match[4].split('.').filter(Boolean) : [],
  }
}

export function compareSemver(left: string, right: string): number {
  const a = parseSemver(left)
  const b = parseSemver(right)
  if (!a && !b) return normalizeVersion(left).localeCompare(normalizeVersion(right))
  if (!a) return -1
  if (!b) return 1
  if (a.major !== b.major) return a.major - b.major
  if (a.minor !== b.minor) return a.minor - b.minor
  if (a.patch !== b.patch) return a.patch - b.patch
  const aPre = a.prerelease
  const bPre = b.prerelease
  if (aPre.length === 0 && bPre.length === 0) return 0
  if (aPre.length === 0) return 1
  if (bPre.length === 0) return -1
  const len = Math.max(aPre.length, bPre.length)
  for (let i = 0; i < len; i++) {
    const ai = aPre[i]
    const bi = bPre[i]
    if (ai === undefined) return -1
    if (bi === undefined) return 1
    if (ai === bi) continue
    const aNum = /^\d+$/.test(ai)
    const bNum = /^\d+$/.test(bi)
    if (aNum && bNum) return Number(ai) - Number(bi)
    if (aNum) return -1
    if (bNum) return 1
    return ai < bi ? -1 : 1
  }
  return 0
}

export function isNewerVersion(candidate: string, current: string): boolean {
  return compareSemver(candidate, current) > 0
}

function archPatterns(arch: string): RegExp[] {
  if (arch === 'arm64') return [/(?:^|[-_.])(arm64|aarch64)(?:[-_.]|$)/i]
  if (arch === 'x64') return [/(?:^|[-_.])(x64|x86_64|amd64)(?:[-_.]|$)/i]
  return [new RegExp(`(?:^|[-_.])${arch.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[-_.]|$)`, 'i')]
}

function matchesArch(name: string, arch: string): boolean {
  return archPatterns(arch).some(re => re.test(name))
}

export function selectReleaseAsset<T extends ReleaseAssetCandidate>(
  assets: readonly T[],
  platform: string,
  arch: string,
  options?: { preferZip?: boolean },
): T | null {
  const usable = assets.filter(asset => {
    const lower = asset.name.toLowerCase()
    return !lower.endsWith('.blockmap') && !lower.endsWith('.yml') && !lower.endsWith('.yaml') && lower !== 'sha256sums.txt'
  })

  const pickByExt = (exts: readonly string[], requireOs?: RegExp): T | null => {
    for (const ext of exts) {
      const byExt = usable.filter(asset => asset.name.toLowerCase().endsWith(ext) && (!requireOs || requireOs.test(asset.name)))
      const exactArch = byExt.find(asset => matchesArch(asset.name, arch))
      if (exactArch) return exactArch
    }
    return null
  }

  if (platform === 'darwin') {
    const exts = options?.preferZip ? ['.zip', '.dmg'] : ['.dmg', '.zip']
    return pickByExt(exts, /mac|darwin|osx/i) ?? pickByExt(exts)
  }
  if (platform === 'win32') {
    return pickByExt(['.exe', '.zip'], /win/i) ?? pickByExt(['.exe'])
  }
  if (platform === 'linux') {
    return pickByExt(['.appimage', '.deb'], /linux/i) ?? pickByExt(['.appimage', '.deb'])
  }
  return null
}

export function parseSha256Sums(content: string): Map<string, string> {
  const map = new Map<string, string>()
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue
    const match = line.match(/^([a-f0-9]{64})\s+\*?(.+)$/i)
    if (!match) continue
    const hash = match[1]!.toLowerCase()
    const fileName = match[2]!.trim().replace(/^\.\//, '')
    if (fileName) map.set(fileName, hash)
  }
  return map
}

export function formatReleaseNotes(raw: unknown): string | null {
  if (typeof raw === 'string') {
    const trimmed = raw.trim()
    return trimmed ? trimmed.slice(0, 16000) : null
  }
  if (Array.isArray(raw)) {
    const parts = raw
      .map(entry => {
        if (!entry || typeof entry !== 'object') return ''
        const note = (entry as { note?: unknown }).note
        const version = (entry as { version?: unknown }).version
        if (typeof note !== 'string' || !note.trim()) return ''
        return typeof version === 'string' && version.trim() ? `v${normalizeVersion(version)}\n${note.trim()}` : note.trim()
      })
      .filter(Boolean)
    return parts.length ? parts.join('\n\n').slice(0, 16000) : null
  }
  return null
}

type ReleaseNotesLang = 'zh' | 'en' | 'ja' | 'ko'

function normalizeReleaseLang(tag: string): ReleaseNotesLang | null {
  const lower = tag.trim().toLowerCase()
  if (lower === 'cn' || lower === 'zh' || lower === 'zh-cn' || lower === 'zh_cn' || lower === '中文' || lower === '简体中文') return 'zh'
  if (lower === 'en' || lower === 'en-us' || lower === 'english') return 'en'
  if (lower === 'ja' || lower === 'jp' || lower === 'ja-jp' || lower === '日本語') return 'ja'
  if (lower === 'ko' || lower === 'kr' || lower === 'ko-kr' || lower === '한국어') return 'ko'
  return null
}

function stripDownloadsAndBoilerplate(input: string): string {
  let text = input.replace(/\r\n/g, '\n')
  // Remove explicitly marked download blocks.
  text = text.replace(/<!--\s*kona:downloads-start\s*-->[\s\S]*?<!--\s*kona:downloads-end\s*-->/gi, '')
  // Remove legacy unmarked Downloads sections (up to next top-level changelog heading or end of text).
  text = text.replace(
    /(?:^|\n)(?:---\s*\n+)?#{2,3}\s+(?:Downloads|下载|安装包下载)\b[\s\S]*?(?=\n(?:##\s+What's Changed|<h[23]\b|#{2}\s+(?:中文|English|New Features|新增功能))|$)/gi,
    '\n',
  )
  // Remove language anchor navigation bar like "[中文](#cn-v0.2.0) | [English](#en-v0.2.0)".
  text = text.replace(/^\s*(?:\[[^\]]+\]\(#[^)]+\)\s*(?:\||·|\/)\s*)+\[[^\]]+\]\(#[^)]+\)\s*$/gm, '')
  // Remove trailing GitHub Full Changelog compare line (the UI already links to the release page).
  text = text.replace(/^\s*\*{0,2}Full Changelog\*{0,2}:\s*https?:\/\/\S+\s*$/gim, '')
  // Remove dangling horizontal rules at the very start or end.
  text = text.replace(/^(?:\s*---\s*\n)+/, '').replace(/(?:\n\s*---\s*)+$/, '')
  return text.trim()
}

function convertHtmlHeadingsToMarkdown(input: string): string {
  return input.replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi, (_m, levelStr: string, inner: string) => {
    const level = Math.max(1, Math.min(6, Number(levelStr)))
    const title = inner.replace(/<[^>]+>/g, '').trim()
    return title ? `${'#'.repeat(level)} ${title}` : ''
  })
}

function parseLanguageSections(text: string): Map<ReleaseNotesLang, string> {
  const sections = new Map<ReleaseNotesLang, string>()
  const lines = text.split('\n')
  interface Marker {
    lineIndex: number
    lang: ReleaseNotesLang
    replacementHeading: string | null
  }
  const markers: Marker[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim()
    // DeepSeek-Harness style: <h3 id="cn-v0.2.0">新增功能</h3> or <h2 id="en-v0.2.0">New Features</h2>
    const htmlMatch = line.match(/^<h([1-6])\b[^>]*\bid=["'](cn|zh-cn|zh|en|ja|ko)(?:[-_][^"']*)?["'][^>]*>([\s\S]*?)<\/h\1>$/i)
    if (htmlMatch) {
      const lang = normalizeReleaseLang(htmlMatch[2]!)
      if (lang) {
        const level = Math.max(1, Math.min(6, Number(htmlMatch[1])))
        const headingText = htmlMatch[3]!.replace(/<[^>]+>/g, '').trim()
        markers.push({
          lineIndex: i,
          lang,
          replacementHeading: headingText ? `${'#'.repeat(level)} ${headingText}` : null,
        })
        continue
      }
    }
    // Anchor-only tag: <a id="cn-v0.2.0"></a>
    const anchorMatch = line.match(/^<a\b[^>]*\b(?:id|name)=["'](cn|zh-cn|zh|en|ja|ko)(?:[-_][^"']*)?["'][^>]*><\/a>$/i)
    if (anchorMatch) {
      const lang = normalizeReleaseLang(anchorMatch[1]!)
      if (lang) {
        markers.push({ lineIndex: i, lang, replacementHeading: null })
        continue
      }
    }
    // Markdown heading style: ## 中文 / ## English / ### 简体中文
    const mdMatch = line.match(/^#{2,3}\s+(中文|简体中文|English|日本語|한국어)\s*$/i)
    if (mdMatch) {
      const lang = normalizeReleaseLang(mdMatch[1]!)
      if (lang) {
        markers.push({ lineIndex: i, lang, replacementHeading: null })
      }
    }
  }

  if (markers.length < 2) return sections

  for (let idx = 0; idx < markers.length; idx++) {
    const current = markers[idx]!
    const nextLineIndex = markers[idx + 1]?.lineIndex ?? lines.length
    const chunkLines: string[] = []
    if (current.replacementHeading) chunkLines.push(current.replacementHeading)
    for (let li = current.lineIndex + 1; li < nextLineIndex; li++) {
      chunkLines.push(lines[li]!)
    }
    const body = convertHtmlHeadingsToMarkdown(chunkLines.join('\n'))
      .replace(/^(?:\s*---\s*\n)+/, '')
      .replace(/(?:\n\s*---\s*)+$/, '')
      .trim()
    if (body && !sections.has(current.lang)) {
      sections.set(current.lang, body)
    }
  }

  return sections
}

export function selectLocalizedReleaseNotes(raw: string | null | undefined, locale: string): string | null {
  if (!raw) return null
  const cleaned = stripDownloadsAndBoilerplate(raw)
  if (!cleaned) return null

  const targetLang: ReleaseNotesLang = normalizeReleaseLang(locale) ?? (locale.toLowerCase().startsWith('zh') ? 'zh' : 'en')
  const sections = parseLanguageSections(cleaned)
  if (sections.size > 0) {
    const picked = sections.get(targetLang)
      ?? (targetLang !== 'en' ? sections.get('en') : undefined)
      ?? sections.get('zh')
      ?? [...sections.values()][0]
    if (picked) return picked
  }

  const normalized = convertHtmlHeadingsToMarkdown(cleaned).replace(/\n{3,}/g, '\n\n').trim()
  return normalized || null
}

export function formatTransferBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB']
  let value = bytes
  let idx = 0
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024
    idx++
  }
  return `${value >= 100 || idx === 0 ? value.toFixed(0) : value.toFixed(1)} ${units[idx]}`
}
