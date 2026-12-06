import { extractFile, listPackage, statFile } from '@electron/asar'
import { readdirSync, readFileSync, writeFileSync, statSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { runtimeBuildId } from '../build/runtime-id.ts'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
const archive = resolve('release/mac-arm64/Kona.app/Contents/Resources/app.asar'), zip = resolve('release/Kona-0.1.0-mac-arm64.zip')
const digest = value => createHash('sha256').update(value).digest('hex'), files = readdirSync('out', { recursive: true }).map(p => 'out/' + p).filter(p => statSync(p).isFile())
for (const file of files) assert.equal(digest(extractFile(archive, file)), digest(readFileSync(file)), file)
const native = files.filter(p => p.startsWith('out/main/native/'))
for (const file of native) assert.equal(digest(readFileSync(archive + '.unpacked/' + file)), digest(readFileSync(file)), file)
const entries = listPackage(archive)
for (const path of entries) { const info = statFile(archive, path.replace(/^\//, '')); assert(!info.link, path); assert(!/node_modules|tests\/|\.verification|\.agents/.test(path), path) }
assert.equal(extractFile(archive, 'licenses/SkillBuddy.txt').toString(), readFileSync('../../konnga/skill-buddy/LICENSE', 'utf8'))
const worker = extractFile(archive, 'out/main/capability-worker.js').toString(), preload = extractFile(archive, 'out/preload/index.cjs').toString()
for (const name of ['inspectAgentCapabilities', 'readCapabilitySkill', 'cancelCapabilityInspection', 'prepareMcpToggle', 'prepareMcpRestore', 'applyMcpConfiguration', 'discardMcpConfiguration', 'mcpConfigurationRecoveries', 'capabilityEdit', 'prepareCapabilityChange', 'applyCapabilityChange', 'discardCapabilityChange', 'capabilityRecoveries', 'prepareCapabilityRecovery', 'inspectCapabilityRuntime']) assert(preload.includes(name))
const provider = JSON.parse(readFileSync('.verification/skillbuddy-build.json', 'utf8')); assert(worker.includes(provider.revision)); assert(worker.includes(provider.sourceHash))
assert(!/^import .*from ["']@skillbuddy\/core/m.test(worker)); assert(!/^import .*from ["']yaml["']/m.test(worker))
const runtimeBuild = runtimeBuildId(resolve('.')); assert(files.filter(p => p.startsWith('out/main/chunks/') && p.endsWith('.js')).some(p => extractFile(archive, p).toString().includes(runtimeBuild))); assert(extractFile(archive, 'out/main/index.js').toString().includes(runtimeBuild))
assert(statSync(archive + '.unpacked/out/main/native/node-pty/prebuilds/darwin-arm64/spawn-helper').mode & 0o111)
const manifest = JSON.parse(readFileSync(process.env.KONA_SOURCE_MANIFEST || '.verification/capabilities-source-manifest.json', 'utf8')), changedSources = Object.entries(manifest).filter(([file, expected]) => digest(readFileSync(file)) !== expected).map(([file]) => file)
const currentFiles = ['package.json', 'pnpm-lock.yaml', 'electron.vite.config.ts', ...['src', 'build'].flatMap(d => readdirSync(d, { recursive: true }).map(p => d + '/' + p).filter(p => /\.(ts|vue|css|html)$/.test(p)))].sort()
for (const file of currentFiles) if (!(file in manifest)) changedSources.push(file)
const temp = mkdtempSync(join(tmpdir(), 'kona-integrity-'))
try {
  execFileSync('unzip', ['-q', zip, 'Kona.app/Contents/Resources/app.asar*', '-d', temp])
  const zipped = join(temp, 'Kona.app/Contents/Resources/app.asar'); assert.equal(digest(readFileSync(zipped)), digest(readFileSync(archive)))
  for (const file of native) assert.equal(digest(readFileSync(zipped + '.unpacked/' + file)), digest(readFileSync(file)))
} finally { rmSync(temp, { recursive: true, force: true }) }
const result = { date: new Date().toISOString(), passed: changedSources.length === 0, platform: 'macOS arm64', archive, fileCount: files.length, nativeFileCount: native.length, sourceFiles: Object.keys(manifest).length, changedSources, sha256: digest(readFileSync(archive)), zipSha256: digest(readFileSync(zip)), zipBytes: statSync(zip).size, provider, runtimeBuild, checks: ['all production outputs match ASAR and unpacked files', 'no external SkillBuddy runtime dependency', 'SkillBuddy main provenance and MIT license bundled', 'named capability APIs and separate worker bundled', 'no development modules or tests in archive', 'ZIP ASAR/native files match application', 'source manifest compared after verification'] }
writeFileSync('.verification/package-integrity.json', JSON.stringify(result, null, 2) + '\n'); console.log(JSON.stringify(result, null, 2)); assert.equal(result.passed, true)
