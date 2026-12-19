import { build } from 'electron-builder'
import { cp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'

const root = fileURLToPath(new URL('..', import.meta.url))
const stage = join(root, '.package'), manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8'))
const require = createRequire(import.meta.url)
const electronDist = join(dirname(require.resolve('electron/package.json')), 'dist')
const installedVersion = (await readFile(join(electronDist, 'version'), 'utf8')).trim().replace(/^v/, '')
if (installedVersion !== manifest.devDependencies.electron) throw new Error('Installed Electron does not match the pinned packaging version')
await rm(stage, { recursive: true, force: true })
await mkdir(stage, { recursive: true })
await cp(join(root, 'out'), join(stage, 'out'), { recursive: true })
// The shared parser is bundled into the scanner. Carry the upstream notice.
await mkdir(join(stage, 'licenses'), { recursive: true })
await cp(join(await realpath(join(root, 'node_modules/@skillbuddy/core')), '../../LICENSE'), join(stage, 'licenses/SkillBuddy.txt'))
await cp(join(root, 'resources/licenses/juejin-usage.txt'), join(stage, 'licenses/juejin-usage.txt'))
await cp(join(root, 'resources/licenses/Unicode-CLDR.txt'), join(stage, 'licenses/Unicode-CLDR.txt'))
await cp(join(root, 'src/service/usage-adapters/NOTICE.md'), join(stage, 'licenses/usage-adapters-NOTICE.md'))
await cp(join(root, 'node_modules/fzstd/LICENSE'), join(stage, 'licenses/fzstd.txt'))
await cp(join(root, 'LICENSE'), join(stage, 'licenses/AGPL-3.0.txt'))
await writeFile(join(stage, 'package.json'), JSON.stringify({
  name: manifest.name, version: manifest.version, productName: 'Kona', type: 'module', main: manifest.main,
  description: 'A desktop workspace for your agents', license: manifest.license, author: 'Kona', private: true,
}, null, 2))
const signed = process.env.KONA_SIGN_RELEASE === '1'
if (signed && process.platform === 'darwin' && !process.env.CSC_NAME) throw new Error('Signed release requires CSC_NAME for a Developer ID Application identity')
const notarize = signed && process.platform === 'darwin'
if (notarize && !(process.env.APPLE_API_KEY && process.env.APPLE_API_KEY_ID && process.env.APPLE_API_ISSUER || process.env.APPLE_ID && process.env.APPLE_APP_SPECIFIC_PASSWORD && process.env.APPLE_TEAM_ID)) throw new Error('Notarized release requires configured Apple notarization credentials')
const result = await build({
  projectDir: stage,
  publish: 'never',
  config: {
    appId: 'app.kona.desktop', productName: 'Kona', electronVersion: installedVersion, electronDist,
    directories: { output: join(root, 'release') },
    files: ['out/**/*', 'licenses/**/*', 'package.json', '!node_modules/**/*'], asar: true, asarUnpack: ['out/main/native/node-pty/**/*'], npmRebuild: false,
    mac: { target: ['dir', 'zip'], category: 'public.app-category.developer-tools', identity: signed ? process.env.CSC_NAME : null, hardenedRuntime: signed, notarize, icon: join(root, 'resources/icon.icns') },
    win: { target: ['portable'], icon: join(root, 'resources/icon.png') }, linux: { target: ['AppImage'], category: 'Development', icon: join(root, 'resources/icon.png') },
    artifactName: 'Kona-${version}-${os}-${arch}.${ext}',
  },
})
console.log(result.join('\n'))
