import { computed, onMounted, shallowRef } from 'vue'
import bundledRelease from '../data/release.json'
import { GITHUB_RELEASES_URL } from '../i18n/content'

export const systemNames = { mac: 'macOS', win: 'Windows', linux: 'Linux' } as const
export type DownloadSystem = keyof typeof systemNames
export type DownloadArch = 'arm64' | 'x64'
export type DownloadFormat = 'dmg' | 'zip' | 'exe' | 'AppImage' | 'deb'

export interface DownloadTarget {
  system: DownloadSystem | null
  arch: DownloadArch | null
}

export interface DownloadAsset {
  name: string
  url: string
  system: DownloadSystem
  arch: DownloadArch
  format: DownloadFormat
  size: number
}

export interface DownloadRelease {
  version: string
  publishedAt?: string
  assets: DownloadAsset[]
  checksumUrl?: string
}

interface BrowserPlatform {
  userAgent: string
  platform?: string
  maxTouchPoints?: number
  userAgentData?: {
    platform?: string
    getHighEntropyValues?: (hints: string[]) => Promise<{ architecture?: string; bitness?: string }>
  }
}

export const RELEASE_API_URL = 'https://api.github.com/repos/konnga/kona/releases/latest'

export function parseRelease(value: unknown): DownloadRelease | null {
  if (!value || typeof value !== 'object') return null
  const release = value as Record<string, unknown>
  if (typeof release.tag_name !== 'string' || !/^v?\d+\.\d+\.\d+(?:[-+][\w.-]+)?$/.test(release.tag_name) || !Array.isArray(release.assets)) return null

  const assets: DownloadAsset[] = []
  const base = `${GITHUB_RELEASES_URL}/download/${encodeURIComponent(release.tag_name)}/`
  let checksumUrl: string | undefined
  for (const asset of release.assets) {
    if (!asset || typeof asset.name !== 'string') continue
    const url = base + encodeURIComponent(asset.name)
    if (asset.browser_download_url !== url) continue
    if (asset.name === 'SHA256SUMS.txt') {
      checksumUrl = url
      continue
    }
    const match = /^Kona-(.+)-(mac|win|linux)-(arm64|x64|x86_64|amd64)\.(dmg|zip|exe|AppImage|deb)$/.exec(asset.name)
    if (!match || match[1] !== release.tag_name.replace(/^v/, '')) continue
    const system = match[2] as DownloadSystem
    const format = match[4] as DownloadFormat
    const allowedFormats = { mac: ['dmg', 'zip'], win: ['exe', 'zip'], linux: ['AppImage', 'deb'] }
    if (!allowedFormats[system].includes(format)) continue
    assets.push({ name: asset.name, url, system, arch: match[3] === 'arm64' ? 'arm64' : 'x64', format, size: typeof asset.size === 'number' && asset.size > 0 ? asset.size : 0 })
  }
  const publishedAt = typeof release.published_at === 'string' && Number.isFinite(Date.parse(release.published_at))
    ? release.published_at : undefined
  return assets.length ? { version: release.tag_name, publishedAt, assets, checksumUrl } : null
}

export function detectDownloadTarget(browser: BrowserPlatform): DownloadTarget {
  const identity = `${browser.userAgentData?.platform ?? ''} ${browser.platform ?? ''} ${browser.userAgent}`
  if (/Android|iPhone|iPad|iPod/i.test(identity) || (/Mac/i.test(identity) && (browser.maxTouchPoints ?? 0) > 1)) {
    return { system: null, arch: null }
  }
  const system = /Windows|Win32|Win64/i.test(identity) ? 'win'
    : /Mac/i.test(identity) ? 'mac'
      : /Linux|X11/i.test(identity) && !/CrOS/i.test(identity) ? 'linux' : null
  const arch = /aarch64|arm64/i.test(identity) ? 'arm64'
    : system !== 'mac' && /x86_64|amd64|Win64|WOW64|x64/i.test(identity) ? 'x64' : null
  return { system, arch }
}

export function chooseDownload(release: DownloadRelease, target: DownloadTarget): DownloadAsset | null {
  if (!target.system) return null
  // Safari conceals Mac CPU architecture. Keep both Mac builds in the picker.
  const arch = target.arch ?? (target.system === 'mac' ? 'arm64' : 'x64')
  const preferredFormat = { mac: 'dmg', win: 'exe', linux: 'AppImage' }[target.system]
  const candidates = release.assets.filter(asset => asset.system === target.system && asset.arch === arch)
  return candidates.find(asset => asset.format === preferredFormat) ?? candidates[0] ?? null
}

export function formatDownloadSize(bytes: number): string {
  return bytes > 0 ? `${Math.round(bytes / 1_000_000)} MB` : ''
}

export function downloadGroups(release: DownloadRelease) {
  return (['mac', 'win', 'linux'] as const).map(system => ({
    system,
    name: systemNames[system],
    rows: (system === 'mac' ? ['arm64', 'x64'] as const : ['x64', 'arm64'] as const).flatMap(arch => {
      const primary = chooseDownload(release, { system, arch })
      return primary ? [{
        arch,
        primary,
        alternates: release.assets.filter(asset => asset.system === system && asset.arch === arch && asset !== primary),
      }] : []
    }),
  })).filter(group => group.rows.length)
}

const release = shallowRef<DownloadRelease>(parseRelease(bundledRelease)!)
const target = shallowRef<DownloadTarget>({ system: null, arch: null })
let initialization: Promise<void> | undefined

async function refreshRelease() {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 6000)
  try {
    const response = await fetch(RELEASE_API_URL, { signal: controller.signal, headers: { Accept: 'application/vnd.github+json' } })
    if (!response.ok) return
    const latest = parseRelease(await response.json())
    if (latest) release.value = latest
  } catch {
    // The bundled, verified assets remain usable when the release API is unavailable.
  } finally {
    clearTimeout(timeout)
  }
}

async function initializeDownloads() {
  const browser = navigator as Navigator & BrowserPlatform
  target.value = detectDownloadTarget(browser)
  const detectArchitecture = async () => {
    if (!target.value.system || !browser.userAgentData?.getHighEntropyValues) return
    try {
      const hints = await browser.userAgentData.getHighEntropyValues(['architecture', 'bitness'])
      if (hints.bitness && hints.bitness !== '64') return
      if (/^arm(64)?$/i.test(hints.architecture ?? '')) target.value = { ...target.value, arch: 'arm64' }
      else if (/^(x86|x64|amd64)$/i.test(hints.architecture ?? '')) target.value = { ...target.value, arch: 'x64' }
    } catch {}
  }
  await Promise.allSettled([refreshRelease(), detectArchitecture()])
}

export function useDownloads() {
  onMounted(() => { initialization ??= initializeDownloads() })
  return {
    release,
    target,
    groups: computed(() => downloadGroups(release.value)),
    primaryDownload: computed(() => chooseDownload(release.value, target.value)),
  }
}
