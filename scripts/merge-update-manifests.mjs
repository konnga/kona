import { cp, mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { basename, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import YAML from 'yaml'

export function mergeUpdateManifestObjects(manifests) {
  if (!Array.isArray(manifests) || manifests.length === 0) {
    throw new Error('At least one manifest is required')
  }
  const sorted = [...manifests].sort((a, b) => {
    const aIsX64 = typeof a.path === 'string' && /x64/i.test(a.path) ? 0 : 1
    const bIsX64 = typeof b.path === 'string' && /x64/i.test(b.path) ? 0 : 1
    return aIsX64 - bIsX64
  })
  const base = { ...sorted[0] }
  const mergedFiles = []
  const seenUrls = new Set()
  for (const item of sorted) {
    const entries = Array.isArray(item.files) ? item.files : []
    for (const entry of entries) {
      if (!entry || typeof entry.url !== 'string' || seenUrls.has(entry.url)) continue
      seenUrls.add(entry.url)
      mergedFiles.push({ ...entry })
    }
    if (typeof item.releaseDate === 'string' && (!base.releaseDate || item.releaseDate > base.releaseDate)) {
      base.releaseDate = item.releaseDate
    }
  }
  base.files = mergedFiles
  if (!base.path && mergedFiles[0]) {
    base.path = mergedFiles[0].url
    base.sha512 = mergedFiles[0].sha512
  }
  return base
}

async function collectFiles(dir, out = []) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) await collectFiles(full, out)
    else if (entry.isFile()) out.push(full)
  }
  return out
}

export async function mergeReleaseArtifacts(sourceDir, targetDir) {
  await mkdir(targetDir, { recursive: true })
  const allFiles = await collectFiles(sourceDir)
  const manifestGroups = new Map()

  for (const filePath of allFiles) {
    const name = basename(filePath)
    if (/^latest.*\.yml$/i.test(name)) {
      const list = manifestGroups.get(name) ?? []
      list.push(filePath)
      manifestGroups.set(name, list)
      continue
    }
    const targetPath = join(targetDir, name)
    await cp(filePath, targetPath, { force: true })
  }

  for (const [name, paths] of manifestGroups.entries()) {
    const parsed = []
    for (const filePath of paths.sort()) {
      const content = await readFile(filePath, 'utf8')
      const doc = YAML.parse(content)
      if (doc && typeof doc === 'object' && typeof doc.version === 'string') {
        parsed.push(doc)
      }
    }
    if (parsed.length === 0) continue
    const merged = mergeUpdateManifestObjects(parsed)
    await writeFile(join(targetDir, name), YAML.stringify(merged), 'utf8')
  }
}

async function main() {
  const [srcArg, dstArg] = process.argv.slice(2)
  if (!srcArg || !dstArg) {
    console.error('Usage: node scripts/merge-update-manifests.mjs <raw-artifacts-dir> <dist-release-dir>')
    process.exit(1)
  }
  const src = resolve(srcArg)
  const dst = resolve(dstArg)
  const info = await stat(src).catch(() => null)
  if (!info?.isDirectory()) {
    console.error(`Source directory not found: ${src}`)
    process.exit(1)
  }
  await mergeReleaseArtifacts(src, dst)
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await main()
}
