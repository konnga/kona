import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const DOWNLOADS_SECTION = `<!-- kona:downloads-start -->
### Downloads

| OS | Architecture | Installers |
| --- | --- | --- |
| **macOS** | Apple Silicon (\`arm64\`) / Intel (\`x64\`) | \`.dmg\` / \`.zip\` |
| **Windows** | \`x64\` / \`arm64\` | \`.exe\` / \`.zip\` |
| **Linux** | \`x64\` / \`arm64\` | \`.AppImage\` / \`.deb\` |

> **macOS first launch**: If this build is not notarized with an Apple Developer ID, clear the quarantine attribute after moving \`Kona.app\` to \`/Applications\`:
> \`\`\`sh
> xattr -cr /Applications/Kona.app
> \`\`\`

Checksums are included in \`SHA256SUMS.txt\`.
<!-- kona:downloads-end -->`

function normalizeNoteLang(raw) {
  const value = String(raw ?? '').trim().toLowerCase()
  if (value === 'cn' || value === 'zh-cn' || value === 'zh' || value === '中文' || value === '简体中文') return 'zh'
  if (value === 'en' || value === 'english') return 'en'
  return null
}

export function stripReleaseBoilerplate(body) {
  let text = String(body ?? '').replace(/\r\n/g, '\n')
  text = text.replace(/<!--\s*kona:downloads-start\s*-->[\s\S]*?<!--\s*kona:downloads-end\s*-->/gi, '')
  text = text.replace(/(?:^|\n)###\s+Downloads\b[\s\S]*$/i, '')
  text = text.replace(/^\s*(?:\[[^\]]+\]\(#[^)]+\)\s*(?:\||·|\/)\s*)+\[[^\]]+\]\(#[^)]+\)\s*$/gm, '')
  text = text.replace(/^[ \t]*(?:\*\*)?Full Changelog(?:\*\*)?\s*:.*$/gim, '')
  text = text.replace(/^[ \t]*---[ \t]*$/gm, '')
  return text.replace(/\n{3,}/g, '\n\n').trim()
}

export function hasSubstantiveReleaseNotes(body) {
  return stripReleaseBoilerplate(body).length > 0
}

function parseBilingualSections(text) {
  const sections = new Map()
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n')
  const markers = []
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim()
    const htmlMatch = line.match(/^<h([1-6])\b[^>]*\bid=["'](cn|zh-cn|zh|en)(?:[-_][^"']*)?["'][^>]*>([\s\S]*?)<\/h\1>$/i)
    if (htmlMatch) {
      const lang = normalizeNoteLang(htmlMatch[2])
      if (lang) { markers.push({ lineIndex: i, lang }); continue }
    }
    const anchorMatch = line.match(/^<a\b[^>]*\b(?:id|name)=["'](cn|zh-cn|zh|en)(?:[-_][^"']*)?["'][^>]*><\/a>$/i)
    if (anchorMatch) {
      const lang = normalizeNoteLang(anchorMatch[1])
      if (lang) { markers.push({ lineIndex: i, lang }); continue }
    }
    const mdMatch = line.match(/^#{2,3}\s+(中文|简体中文|English)\s*$/i)
    if (mdMatch) {
      const lang = normalizeNoteLang(mdMatch[1])
      if (lang) markers.push({ lineIndex: i, lang })
    }
  }
  for (let idx = 0; idx < markers.length; idx++) {
    const current = markers[idx]
    const nextLineIndex = markers[idx + 1]?.lineIndex ?? lines.length
    const chunk = stripReleaseBoilerplate(lines.slice(current.lineIndex + 1, nextLineIndex).join('\n'))
    const body = chunk.replace(/^(?:#{1,6}\s+[^\n]*|<[^>]+>|\s)+$/gm, '').trim()
    if (!sections.has(current.lang)) sections.set(current.lang, body)
  }
  return sections
}

export function validateTagReleaseNotes({ objectType, tagNotes, tag }) {
  const errors = []
  if (objectType !== 'tag') {
    errors.push(`Tag ${tag} is not an annotated tag (objecttype=${objectType || 'missing'}). Use: git tag -a ${tag} --cleanup=verbatim -F <notes.md>`)
    return { ok: false, errors }
  }
  const trimmed = String(tagNotes ?? '').replace(/\r\n/g, '\n').trim()
  if (!trimmed || trimmed === tag || trimmed === `Release ${tag}` || (!trimmed.includes('\n') && /^chore\(release\):/i.test(trimmed))) {
    errors.push(`Tag ${tag} is missing authored release notes (found empty or placeholder message).`)
    return { ok: false, errors }
  }
  const sections = parseBilingualSections(trimmed)
  if (!sections.has('zh')) errors.push(`Tag ${tag} is missing a Chinese section (e.g. <h3 id="cn-${tag}">中文更新日志</h3> or ## 中文).`)
  else if (!sections.get('zh')) errors.push(`Tag ${tag} has an empty Chinese section.`)
  if (!sections.has('en')) errors.push(`Tag ${tag} is missing an English section (e.g. <h3 id="en-${tag}">English Release Notes</h3> or ## English).`)
  else if (!sections.get('en')) errors.push(`Tag ${tag} has an empty English section.`)
  return { ok: errors.length === 0, errors }
}

export function composeReleaseNotes({ authoredNotes, generatedNotes, previousTag, tag, repo = 'konnga/kona' }) {
  const parts = []
  const primary = (authoredNotes ?? '').trim() || (generatedNotes ?? '').trim()
  if (primary) {
    parts.push(primary)
  }
  if (authoredNotes?.trim() && previousTag && tag && !primary.includes('Full Changelog:')) {
    parts.push(`Full Changelog: https://github.com/${repo}/compare/${previousTag}...${tag}`)
  }
  parts.push(`---\n\n${DOWNLOADS_SECTION}`)
  return `${parts.join('\n\n')}\n`
}

async function main() {
  const args = process.argv.slice(2)
  if (args[0] === '--verify-tag') {
    const tag = args[1]
    if (!tag) {
      console.error('Usage: node scripts/build-release-notes.mjs --verify-tag <tag>')
      process.exit(1)
    }
    const ref = `refs/tags/${tag}`
    const objectType = execFileSync('git', ['for-each-ref', '--format=%(objecttype)', ref], { encoding: 'utf8' }).trim()
    const tagNotes = objectType === 'tag'
      ? execFileSync('git', ['for-each-ref', '--format=%(contents)', ref], { encoding: 'utf8' })
      : ''
    const result = validateTagReleaseNotes({ objectType, tagNotes, tag })
    if (!result.ok) {
      for (const error of result.errors) console.error(error)
      console.error(`Create an annotated bilingual tag with: git tag -a ${tag} --cleanup=verbatim -F <notes.md>`)
      console.error(`Expected format: [中文](#cn-${tag}) | [English](#en-${tag}), <h3 id="cn-${tag}">新增功能</h3>, <h3 id="en-${tag}">New Features</h3>`)
      process.exitCode = 1
      return
    }
    console.log(`Release notes verified for annotated tag ${tag}.`)
    return
  }
  if (args[0] === '--has-notes') {
    const file = args[1]
    if (!file) {
      console.error('Usage: node scripts/build-release-notes.mjs --has-notes <file>')
      process.exit(1)
    }
    const content = existsSync(file) ? await readFile(file, 'utf8') : ''
    process.exitCode = hasSubstantiveReleaseNotes(content) ? 0 : 1
    return
  }
  const [tag, outputArg, generatedArg, previousTag, tagNotesArg] = args
  if (!tag || !outputArg) {
    console.error('Usage: node scripts/build-release-notes.mjs <tag> <output-file> [generated-notes-file] [previous-tag] [tag-notes-file]')
    process.exit(1)
  }
  const authoredNotes = tagNotesArg && existsSync(tagNotesArg) ? await readFile(tagNotesArg, 'utf8') : ''
  const generatedNotes = generatedArg && existsSync(generatedArg) ? await readFile(generatedArg, 'utf8') : ''
  const content = composeReleaseNotes({
    authoredNotes,
    generatedNotes,
    previousTag: previousTag || undefined,
    tag,
    repo: process.env.GH_REPO || 'konnga/kona',
  })
  await writeFile(resolve(outputArg), content, 'utf8')
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
