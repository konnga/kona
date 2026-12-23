import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const appsDir = resolve(root, 'apps')
const packagesDir = resolve(root, 'packages')

function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'dist') continue
    const full = resolve(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) walk(full, out)
    else if (/\.(?:ts|mts|cts|vue)$/.test(entry)) out.push(full)
  }
  return out
}

const IMPORT_RE = /(?:^|\n)\s*(?:import|export)\s+(?:type\s+)?(?:[\s\S]*?\s+from\s+)?['"]([^'"]+)['"]/g
const DYNAMIC_IMPORT_RE = /\bimport\(\s*['"]([^'"]+)['"]\s*\)/g

function layerOfFile(file) {
  const relFromApps = relative(appsDir, file).replaceAll('\\', '/')
  if (!relFromApps.startsWith('..')) {
    const parts = relFromApps.split('/')
    if (parts[0] === 'web') return { layer: 'app:web', label: `apps/${relFromApps}` }
    if (parts[0] === 'desktop') {
      const sub = parts[2]
      if (sub === 'main' || sub === 'preload') return { layer: `app:desktop:${sub}`, label: `apps/${relFromApps}` }
      return { layer: 'app:desktop', label: `apps/${relFromApps}` }
    }
    return { layer: `app:${parts[0]}`, label: `apps/${relFromApps}` }
  }
  const relFromPkgs = relative(packagesDir, file).replaceAll('\\', '/')
  if (!relFromPkgs.startsWith('..')) return { layer: `pkg:${relFromPkgs.split('/')[0]}`, label: `packages/${relFromPkgs}` }
  return { layer: 'other', label: relative(root, file).replaceAll('\\', '/') }
}

const violations = []
const files = [
  ...walk(resolve(appsDir, 'web/src')),
  ...walk(resolve(appsDir, 'desktop/src')),
  ...walk(resolve(packagesDir, 'shared/src')),
  ...walk(resolve(packagesDir, 'editor/src')),
  ...walk(resolve(packagesDir, 'service/src')),
]

for (const file of files) {
  const { layer, label } = layerOfFile(file)
  const content = readFileSync(file, 'utf8')

  const checkSpecifier = (specifier, isStatic) => {
    if (isStatic && /^@kona\/shared\/i18n\/messages\/(?:en|ja|ko)(?:\.ts)?$/.test(specifier)) {
      violations.push(`[lazy-i18n] ${label} statically imports locale catalog ${specifier}; use ensureLocaleCatalog()`)
    }
    if ((layer === 'app:desktop:main' || layer === 'app:desktop:preload') && (specifier.startsWith('@kona/editor') || specifier.startsWith('@kona/service') || specifier.startsWith('@kona/web'))) {
      violations.push(`[layer] ${label} must not import from ${specifier}`)
    }
    if (layer === 'app:web' && (specifier.startsWith('@kona/service') || specifier.startsWith('@kona/desktop'))) {
      violations.push(`[layer] ${label} must not import from ${specifier}`)
    }
    if (layer === 'pkg:service' && (specifier.startsWith('@kona/editor') || specifier.startsWith('@kona/web') || specifier.startsWith('@kona/desktop'))) {
      violations.push(`[layer] ${label} must not import from ${specifier}`)
    }
    if (layer === 'pkg:shared' && specifier.startsWith('@kona/') && !specifier.startsWith('@kona/shared')) {
      violations.push(`[layer] ${label} must not import from ${specifier}`)
    }
    if (layer === 'pkg:editor' && (specifier.startsWith('@kona/service') || specifier.startsWith('@kona/web') || specifier.startsWith('@kona/desktop'))) {
      violations.push(`[layer] ${label} must not import from ${specifier}`)
    }
    if (!specifier.startsWith('.')) return

    const target = resolve(dirname(file), specifier)
    const relFromRoot = relative(root, target).replaceAll('\\', '/')
    if (relFromRoot.startsWith('..')) {
      violations.push(`[cross-repo] ${label} imports outside repository: ${specifier}`)
      return
    }
    const { layer: targetLayer } = layerOfFile(target)

    if ((layer === 'app:desktop:main' || layer === 'app:desktop:preload') && (targetLayer === 'pkg:service' || targetLayer === 'app:web' || targetLayer === 'pkg:editor')) {
      violations.push(`[layer] ${label} must not import from ${targetLayer}: ${specifier}`)
    }
    if (layer === 'app:web' && (targetLayer.startsWith('app:desktop') || targetLayer === 'pkg:service')) {
      violations.push(`[layer] ${label} must not import from ${targetLayer}: ${specifier}`)
    }
    if (layer === 'pkg:shared' && targetLayer !== 'pkg:shared') {
      violations.push(`[layer] ${label} must not import from ${targetLayer}: ${specifier}`)
    }
    if (layer === 'pkg:editor' && targetLayer !== 'pkg:editor' && targetLayer !== 'pkg:shared') {
      violations.push(`[layer] ${label} must not import from ${targetLayer}: ${specifier}`)
    }
    if (layer === 'pkg:service' && targetLayer !== 'pkg:service' && targetLayer !== 'pkg:shared') {
      violations.push(`[layer] ${label} must not import from ${targetLayer}: ${specifier}`)
    }
    if (isStatic && /^packages\/shared\/src\/i18n\/messages\/(?:en|ja|ko)(?:\.ts)?$/.test(relFromRoot)) {
      violations.push(`[lazy-i18n] ${label} statically imports locale catalog ${specifier}; use ensureLocaleCatalog()`)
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
