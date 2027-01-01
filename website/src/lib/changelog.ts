import bundled from '../data/changelog.json'
import type { Locale } from '../i18n/content'

type Release = (typeof bundled)[number]
interface Note { text: string; children: string[] }
interface Group { title: string; notes: Note[] }

function groups(lines: string[]) {
  const sections: Group[] = []
  for (const line of lines) {
    const heading = line.match(/^#{3,4}\s+(.+)$/)
    if (heading) {
      sections.push({ title: heading[1], notes: [] })
      continue
    }
    const notes = sections.at(-1)?.notes
    const item = line.match(/^(\s*)[-*]\s+(.+)$/)
    if (!item || !notes) continue
    const parent = notes.at(-1)
    if (item[1] && parent) parent.children.push(item[2])
    else notes.push({ text: item[2], children: [] })
  }
  return sections.filter(section => section.notes.length)
}

// Published notes start each language with an HTML heading. Never inject remote HTML.
function parseRelease(raw: unknown): Release | undefined {
  if (!raw || typeof raw !== 'object') return
  const { tag_name: version, published_at: publishedAt, body, draft, prerelease } = raw as Record<string, unknown>
  if (draft || prerelease || typeof version !== 'string' || !/^v\d+\.\d+\.\d+$/.test(version)) return
  if (typeof publishedAt !== 'string' || !Number.isFinite(Date.parse(publishedAt)) || typeof body !== 'string') return
  const entry: Release = { version, publishedAt, zh: [], en: [] }
  let lang: Locale | undefined
  for (const line of body.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (/^(?:Full Changelog:|<!--\s*kona:downloads-start|###\s+Downloads\b)/i.test(trimmed)) break
    const marker = trimmed.match(/^<h3 id="(cn|en)-([^"]+)">(.+)<\/h3>$/)
    if (marker?.[2] === version) {
      lang = marker[1] === 'cn' ? 'zh' : 'en'
      entry[lang].push('### ' + marker[3])
    } else if (lang) entry[lang].push(line)
  }
  if (groups(entry.zh).length && groups(entry.en).length) return entry
}

export function localizedReleases(lang: Locale, releases: Release[] = bundled) {
  return releases.map(entry => ({
    version: entry.version,
    publishedAt: entry.publishedAt,
    sections: groups(entry[lang]),
  }))
}

export async function refreshChangelog(lang: Locale, signal: AbortSignal) {
  const response = await fetch('https://api.github.com/repos/konnga/kona/releases?per_page=100', {
    signal,
    headers: { Accept: 'application/vnd.github+json' },
  })
  if (!response.ok) return
  const payload: unknown = await response.json()
  if (!Array.isArray(payload)) return
  // The snapshot also covers early releases without language markers.
  const releases = new Map(bundled.map(entry => [entry.version, entry]))
  for (const raw of payload) {
    const entry = parseRelease(raw)
    if (entry) releases.set(entry.version, entry)
  }
  const ordered = [...releases.values()].sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
  return localizedReleases(lang, ordered)
}
