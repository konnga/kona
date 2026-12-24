import { build } from 'electron-builder'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

for (const key of [
  'CSC_LINK',
  'CSC_KEY_PASSWORD',
  'CSC_NAME',
  'WIN_CSC_LINK',
  'WIN_CSC_KEY_PASSWORD',
  'APPLE_API_KEY',
  'APPLE_API_KEY_ID',
  'APPLE_API_ISSUER',
  'APPLE_ID',
  'APPLE_APP_SPECIFIC_PASSWORD',
  'APPLE_TEAM_ID',
]) {
  if (typeof process.env[key] === 'string' && process.env[key].trim() === '') {
    delete process.env[key]
  }
}

const archFlag = process.argv.find(arg => arg.startsWith('--arch='))?.slice('--arch='.length)
  ?? (process.argv.includes('--arch') ? process.argv[process.argv.indexOf('--arch') + 1] : undefined)
const targetArch = archFlag || process.env.KONA_TARGET_ARCH || process.arch
if (targetArch !== 'arm64' && targetArch !== 'x64') throw new Error(`Unsupported target architecture: ${targetArch}`)

const root = fileURLToPath(new URL('..', import.meta.url))
const stage = join(root, '.package'), manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const require = createRequire(import.meta.url)
const electronPkgPath = require.resolve('electron/package.json')
const electronPkg = JSON.parse(await readFile(electronPkgPath, 'utf8'))
const expectedElectronVersion = manifest.devDependencies.electron === 'catalog:'
  ? (await readFile(join(root, 'pnpm-workspace.yaml'), 'utf8')).match(/^\s*electron:\s*['"]?([^\s'"]+)/m)?.[1]
  : manifest.devDependencies.electron
if (!expectedElectronVersion || electronPkg.version !== expectedElectronVersion) {
  throw new Error(`Installed Electron package (${electronPkg.version}) does not match the pinned packaging version (${expectedElectronVersion})`)
}
const electronDist = join(dirname(electronPkgPath), 'dist')
const electronDistVersionFile = join(electronDist, 'version')
let useLocalElectronDist = false
if (targetArch === process.arch && existsSync(electronDistVersionFile)) {
  const distVersion = (await readFile(electronDistVersionFile, 'utf8')).trim().replace(/^v/, '')
  if (distVersion !== expectedElectronVersion) {
    throw new Error(`Local Electron dist (${distVersion}) does not match the pinned packaging version (${expectedElectronVersion})`)
  }
  useLocalElectronDist = true
}
const installedVersion = electronPkg.version

const expectedPtyPrebuild = join(root, `out/main/native/node-pty/prebuilds/${process.platform}-${targetArch}`)
const expectedPtyRelease = join(root, 'out/main/native/node-pty/build/Release')
if (!existsSync(expectedPtyPrebuild) && !(targetArch === process.arch && existsSync(expectedPtyRelease))) {
  throw new Error(`Built output does not contain native node-pty binary for ${process.platform}-${targetArch}; run build with KONA_TARGET_ARCH=${targetArch}`)
}

await rm(stage, { recursive: true, force: true })
await mkdir(stage, { recursive: true })
await cp(join(root, 'out'), join(stage, 'out'), { recursive: true })
// The shared parser is bundled into the scanner. Carry the upstream notice.
const serviceRequire = createRequire(new URL('../packages/service/package.json', import.meta.url))
let fzstdDir = dirname(serviceRequire.resolve('fzstd'))
while (!existsSync(join(fzstdDir, 'package.json')) && fzstdDir !== dirname(fzstdDir)) {
  fzstdDir = dirname(fzstdDir)
}
await mkdir(join(stage, 'licenses'), { recursive: true })
await cp(join(root, 'resources/licenses/juejin-usage.txt'), join(stage, 'licenses/juejin-usage.txt'))
await cp(join(root, 'packages/service/src/usage-adapters/NOTICE.md'), join(stage, 'licenses/usage-adapters-NOTICE.md'))
await cp(join(fzstdDir, 'LICENSE'), join(stage, 'licenses/fzstd.txt'))
await cp(join(root, 'LICENSE'), join(stage, 'licenses/AGPL-3.0.txt'))
await writeFile(join(stage, 'package.json'), JSON.stringify({
  name: manifest.name,
  version: manifest.version,
  productName: 'Kona',
  type: 'module',
  main: manifest.main,
  description: 'A local-first desktop workbench for multi-agent coding',
  homepage: 'https://github.com/konnga/kona',
  license: manifest.license,
  author: { name: 'Kona', email: 'kona@users.noreply.github.com' },
  private: true,
}, null, 2))
const signed = process.env.KONA_SIGN_RELEASE === '1'
if (signed && process.platform === 'darwin' && !process.env.CSC_NAME) throw new Error('Signed release requires CSC_NAME for a Developer ID Application identity')
const notarize = signed && process.platform === 'darwin'
if (notarize && !(process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER || process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID)) throw new Error('Notarized release requires configured Apple notarization credentials')
const result = await build({
  projectDir: stage,
  publish: 'never',
  config: {
    appId: 'app.kona.desktop',
    productName: 'Kona',
    electronVersion: installedVersion,
    ...(useLocalElectronDist ? { electronDist } : {}),
    publish: [{
      provider: 'github',
      owner: 'konnga',
      repo: 'kona',
      releaseType: 'release',
    }],
    directories: { output: join(root, 'release') },
    files: ['out/**/*', 'licenses/**/*', 'package.json', '!node_modules/**/*'],
    asar: true,
    asarUnpack: ['out/main/native/node-pty/**/*'],
    npmRebuild: false,
    mac: {
      target: [
        { target: 'dmg', arch: [targetArch] },
        { target: 'zip', arch: [targetArch] },
      ],
      category: 'public.app-category.developer-tools',
      identity: signed ? process.env.CSC_NAME : '-',
      hardenedRuntime: signed,
      notarize,
      icon: join(root, 'resources/icon.icns'),
    },
    dmg: {
      artifactName: 'Kona-${version}-mac-${arch}.${ext}',
    },
    win: {
      target: [
        { target: 'nsis', arch: [targetArch] },
        { target: 'zip', arch: [targetArch] },
      ],
      icon: join(root, 'resources/icon.png'),
    },
    nsis: {
      oneClick: false,
      allowToChangeInstallationDirectory: true,
      createDesktopShortcut: true,
      createStartMenuShortcut: true,
      artifactName: 'Kona-${version}-win-${arch}.${ext}',
    },
    linux: {
      target: [
        { target: 'AppImage', arch: [targetArch] },
        { target: 'deb', arch: [targetArch] },
      ],
      category: 'Development',
      executableName: 'kona',
      maintainer: 'Kona <kona@users.noreply.github.com>',
      desktop: {
        entry: {
          Name: 'Kona',
          Comment: 'Local-first desktop workbench for multi-agent coding',
          StartupWMClass: 'kona',
        },
      },
      icon: join(root, 'resources/icon.png'),
    },
    artifactName: 'Kona-${version}-${os}-${arch}.${ext}',
  },
})
console.log(result.join('\n'))
