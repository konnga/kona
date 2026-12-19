import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const srcDir = resolve(root, 'src')

function walk(dir, out = []) {
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else if (/\.(?:ts|mts|cts|vue)$/.test(entry)) out.push(full)
  }
  return out
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
const DYNAMIC_IMPORT_RE = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function layerOf(relPath) {
  const first = relPath.split('/')[0]
  return first
}

const violations = []

for (const file of walk(srcDir)) {
  const rel = relative(srcDir, file).replaceAll('\\', '/')
  const layer = layerOf(rel)
  const content = readFileSync(file, 'utf8')

  const checkSpecifier = (specifier, isStatic) => {
    if (!specifier.startsWith('.')) return
    const target = resolve(dirname(file), specifier)
    const relFromRoot = relative(root, target).replaceAll('\\', '/')
    if (relFromRoot.startsWith('..')) {
      violations.push(`[cross-repo] src/${rel} imports outside repository: ${specifier}`)
      return
    }
    const relFromSrc = relative(srcDir, target).replaceAll('\\', '/')
    if (relFromSrc.startsWith('..')) {
      violations.push(`[outside-src] src/${rel} imports outside src/: ${specifier}`)
      return
    }
    const targetLayer = layerOf(relFromSrc)

    if (layer === 'main' && (targetLayer === 'service' || targetLayer === 'renderer')) {
      violations.push(`[layer] src/${rel} must not import from src/${targetLayer}: ${specifier}`)
    }
    if (layer === 'renderer' && (targetLayer === 'main' || targetLayer === 'service')) {
      violations.push(`[layer] src/${rel} must not import from src/${targetLayer}: ${specifier}`)
    }
    if (layer === 'shared' && (targetLayer === 'main' || targetLayer === 'service' || targetLayer === 'renderer')) {
      violations.push(`[layer] src/${rel} must not import from src/${targetLayer}: ${specifier}`)
    }
    if (isStatic && /^shared\/i18n\/messages\/(?:en|ja|ko|zh-TW)(?:\.ts)?$/.test(relFromSrc)) {
      violations.push(`[lazy-i18n] src/${rel} statically imports locale catalog ${specifier}; use ensureLocaleCatalog()`)
    }
  }

  for (const match of content.matchAll(IMPORT_RE)) {
    checkSpecifier(match[1], true)
  }
  for (const match of content.matchAll(DYNAMIC_IMPORT_RE)) {
    checkSpecifier(match[1], false)
  }
}

if (violations.length) {
  console.error(`Architecture check failed (${violations.length} violation(s)):`)
  for (const item of violations) console.error(`  - ${item}`)
  process.exit(1)
}

console.log('Architecture check passed: zero layer, cross-repo, or eager-i18n violations.')
