import { existsSync } from 'node:fs'
import { readFile, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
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
  const [tag, outputArg, generatedArg, previousTag] = process.argv.slice(2)
  if (!tag || !outputArg) {
    console.error('Usage: node scripts/build-release-notes.mjs <tag> <output-file> [generated-notes-file] [previous-tag]')
    process.exit(1)
  }
  const authoredPath = join(process.cwd(), 'docs', 'releases', `${tag}.md`)
  const authoredNotes = existsSync(authoredPath) ? await readFile(authoredPath, 'utf8') : ''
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
