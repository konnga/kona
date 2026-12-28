import { createHash } from 'node:crypto'
import { execFile } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  compareSemver,
  isNewerVersion,
  parseSha256Sums,
  selectLocalizedReleaseNotes,
  selectReleaseAsset,
} from '@kona/shared/app-update'
import { AppUpdaterService, type AutoUpdaterLike } from '@kona/desktop/main/app-updater'
import { canSelfReplaceMacBundle, launchMacSelfReplace, resolveMacAppBundle } from '@kona/desktop/main/mac-self-replace'
import { mergeReleaseArtifacts, mergeUpdateManifestObjects } from '../../../scripts/merge-update-manifests.mjs'
import { composeReleaseNotes, hasSubstantiveReleaseNotes, validateTagReleaseNotes } from '../../../scripts/build-release-notes.mjs'

const execFileAsync = promisify(execFile)

class FakeAutoUpdater extends EventEmitter implements AutoUpdaterLike {
  autoDownload = true
  autoInstallOnAppQuit = false
  allowPrerelease = false
  quitCalled = false

  async checkForUpdates(): Promise<void> {
    this.emit('checking-for-update')
    this.emit('update-available', {
      version: '0.2.0',
      releaseName: 'Kona v0.2.0',
      releaseNotes: '- Added in-app updater',
      releaseDate: '2026-12-21T00:00:00.000Z',
    })
  }

  async downloadUpdate(): Promise<void> {
    this.emit('download-progress', { percent: 50, transferred: 512, total: 1024, bytesPerSecond: 256 })
    this.emit('update-downloaded', {
      version: '0.2.0',
      releaseName: 'Kona v0.2.0',
      releaseNotes: '- Added in-app updater',
      releaseDate: '2026-12-21T00:00:00.000Z',
    })
  }

  quitAndInstall(): void {
    this.quitCalled = true
  }
}

test('semver comparison handles stable and prerelease versions', () => {
  assert.equal(compareSemver('0.2.0', '0.1.9') > 0, true)
  assert.equal(compareSemver('v1.0.0', '1.0.0'), 0)
  assert.equal(isNewerVersion('0.2.0', '0.2.0-rc.1'), true)
  assert.equal(isNewerVersion('0.2.0-beta.2', '0.2.0-beta.1'), true)
  assert.equal(isNewerVersion('0.1.0', '0.2.0'), false)
})

test('selectReleaseAsset picks platform and architecture matching installers', () => {
  const assets = [
    { name: 'Kona-0.2.0-mac-arm64.dmg', browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-arm64.dmg' },
    { name: 'Kona-0.2.0-mac-arm64.dmg.blockmap', browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-arm64.dmg.blockmap' },
    { name: 'Kona-0.2.0-mac-x64.dmg', browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-x64.dmg' },
    { name: 'Kona-0.2.0-win-x64.exe', browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-win-x64.exe' },
    { name: 'Kona-0.2.0-linux-arm64.AppImage', browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-linux-arm64.AppImage' },
    { name: 'latest-mac.yml', browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/latest-mac.yml' },
  ]
  assert.equal(selectReleaseAsset(assets, 'darwin', 'arm64')?.name, 'Kona-0.2.0-mac-arm64.dmg')
  assert.equal(selectReleaseAsset(assets, 'darwin', 'x64')?.name, 'Kona-0.2.0-mac-x64.dmg')
  assert.equal(selectReleaseAsset(assets, 'win32', 'x64')?.name, 'Kona-0.2.0-win-x64.exe')
  assert.equal(selectReleaseAsset(assets, 'linux', 'arm64')?.name, 'Kona-0.2.0-linux-arm64.AppImage')
})

test('parseSha256Sums parses standard sha256sum output', () => {
  const hash = 'a'.repeat(64)
  const map = parseSha256Sums(`${hash}  Kona-0.2.0-mac-arm64.dmg\n${hash} *./Kona-0.2.0-win-x64.exe\n`)
  assert.equal(map.get('Kona-0.2.0-mac-arm64.dmg'), hash)
  assert.equal(map.get('Kona-0.2.0-win-x64.exe'), hash)
})

test('AppUpdaterService manual mode checks GitHub Releases, verifies SHA-256, and opens installer', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-updater-manual-'))
  try {
    const payload = Buffer.from('kona-dmg-installer-bytes')
    const expectedSha = createHash('sha256').update(payload).digest('hex')
    let openedPath = ''

    const fetchMock = (async (input: string | URL) => {
      const url = String(input)
      if (url.includes('api.github.com')) {
        return new Response(JSON.stringify([
          {
            tag_name: 'v0.3.0-beta.1',
            name: 'Kona v0.3.0-beta.1',
            body: 'Beta notes',
            html_url: 'https://github.com/konnga/kona/releases/tag/v0.3.0-beta.1',
            published_at: '2026-12-21T01:00:00Z',
            draft: false,
            prerelease: true,
            assets: [],
          },
          {
            tag_name: 'v0.2.0',
            name: 'Kona v0.2.0',
            body: 'Stable release notes',
            html_url: 'https://github.com/konnga/kona/releases/tag/v0.2.0',
            published_at: '2026-12-21T00:00:00Z',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'Kona-0.2.0-mac-arm64.dmg',
                browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-arm64.dmg',
                size: payload.length,
              },
              {
                name: 'SHA256SUMS.txt',
                browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/SHA256SUMS.txt',
              },
            ],
          },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url.endsWith('SHA256SUMS.txt')) {
        return new Response(`${expectedSha}  Kona-0.2.0-mac-arm64.dmg\n`, { status: 200 })
      }
      if (url.endsWith('Kona-0.2.0-mac-arm64.dmg')) {
        return new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } })
      }
      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    const service = new AppUpdaterService({
      currentVersion: '0.1.0',
      userDataDir: join(root, 'userData'),
      downloadsDir: join(root, 'downloads'),
      platform: 'darwin',
      arch: 'arm64',
      isPackaged: true,
      mode: 'manual',
      disableAutoSchedule: true,
      fetchImpl: fetchMock,
      openPath: async p => { openedPath = p; return '' },
    })

    const checked = await service.check({ manual: true })
    assert.equal(checked.phase, 'available')
    assert.equal(checked.availableVersion, '0.2.0')
    assert.equal(checked.assetName, 'Kona-0.2.0-mac-arm64.dmg')

    const downloaded = await service.download()
    assert.equal(downloaded.phase, 'downloaded')
    assert.ok(downloaded.downloadedFilePath?.endsWith('Kona-0.2.0-mac-arm64.dmg'))

    await service.install()
    assert.equal(openedPath, downloaded.downloadedFilePath)

    // Enabling prerelease picks up v0.3.0-beta.1
    await service.setPreferences({ includePrerelease: true })
    const savedPrefs = JSON.parse(await readFile(join(root, 'userData', 'app-update.json'), 'utf8'))
    assert.equal(savedPrefs.includePrerelease, true)
    service.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('AppUpdaterService auto mode delegates check, download, and quitAndInstall to electron-updater', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-updater-auto-'))
  try {
    const fake = new FakeAutoUpdater()
    const service = new AppUpdaterService({
      currentVersion: '0.1.0',
      userDataDir: join(root, 'userData'),
      downloadsDir: join(root, 'downloads'),
      platform: 'win32',
      arch: 'x64',
      isPackaged: true,
      mode: 'auto',
      disableAutoSchedule: true,
      loadAutoUpdater: async () => fake,
    })

    const checked = await service.check({ manual: true })
    assert.equal(checked.phase, 'available')
    assert.equal(checked.availableVersion, '0.2.0')
    assert.equal(fake.autoDownload, false)

    const downloaded = await service.download()
    assert.equal(downloaded.phase, 'downloaded')
    assert.equal(downloaded.progress?.percent, 100)

    await service.install()
    assert.equal(fake.quitCalled, true)
    service.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('AppUpdaterService background check silently downloads when autoDownload is enabled', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-updater-silent-'))
  try {
    const fake = new FakeAutoUpdater()
    const states: string[] = []
    const service = new AppUpdaterService({
      currentVersion: '0.1.0',
      userDataDir: join(root, 'userData'),
      downloadsDir: join(root, 'downloads'),
      platform: 'win32',
      arch: 'x64',
      isPackaged: true,
      mode: 'auto',
      disableAutoSchedule: true,
      loadAutoUpdater: async () => fake,
      onChange: next => {
        states.push(`${next.phase}:${next.silentDownload}`)
      },
    })

    await service.check({ manual: false })
    // Let the background silent download finish
    await new Promise(resolve => setTimeout(resolve, 20))
    const finalState = await service.getState()
    assert.equal(finalState.phase, 'downloaded')
    assert.equal(finalState.silentDownload, false)
    assert.ok(states.includes('downloading:true'))
    service.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('AppUpdaterService mac-replace mode prefers mac zip and invokes applyMacSelfReplace', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-updater-mac-replace-'))
  try {
    const payload = Buffer.from('fake-mac-zip-archive')
    const expectedSha = createHash('sha256').update(payload).digest('hex')
    let replacedZipPath = ''

    const fetchMock = (async (input: string | URL) => {
      const url = String(input)
      if (url.includes('api.github.com')) {
        return new Response(JSON.stringify([
          {
            tag_name: 'v0.2.0',
            name: 'Kona v0.2.0',
            body: '- Unsigned mac self-replace',
            html_url: 'https://github.com/konnga/kona/releases/tag/v0.2.0',
            published_at: '2026-12-22T00:00:00Z',
            draft: false,
            prerelease: false,
            assets: [
              {
                name: 'Kona-0.2.0-mac-arm64.dmg',
                browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-arm64.dmg',
              },
              {
                name: 'Kona-0.2.0-mac-arm64.zip',
                browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-arm64.zip',
              },
              {
                name: 'SHA256SUMS.txt',
                browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/SHA256SUMS.txt',
              },
            ],
          },
        ]), { status: 200, headers: { 'content-type': 'application/json' } })
      }
      if (url.endsWith('SHA256SUMS.txt')) {
        return new Response(`${expectedSha}  Kona-0.2.0-mac-arm64.zip\n`, { status: 200 })
      }
      if (url.endsWith('Kona-0.2.0-mac-arm64.zip')) {
        return new Response(payload, { status: 200, headers: { 'content-length': String(payload.length) } })
      }
      return new Response('Not found', { status: 404 })
    }) as typeof fetch

    const service = new AppUpdaterService({
      currentVersion: '0.1.0',
      userDataDir: join(root, 'userData'),
      downloadsDir: join(root, 'downloads'),
      platform: 'darwin',
      arch: 'arm64',
      isPackaged: true,
      mode: 'mac-replace',
      disableAutoSchedule: true,
      fetchImpl: fetchMock,
      applyMacSelfReplace: async zipPath => { replacedZipPath = zipPath },
    })

    const checked = await service.check({ manual: true })
    assert.equal(checked.mode, 'mac-replace')
    assert.equal(checked.assetName, 'Kona-0.2.0-mac-arm64.zip')

    const downloaded = await service.download()
    assert.equal(downloaded.phase, 'downloaded')

    await service.install()
    assert.equal(replacedZipPath, downloaded.downloadedFilePath)
    service.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('macOS self-replace helper validates bundle and atomically swaps .app from zip', { skip: process.platform !== 'darwin' }, async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-mac-swap-'))
  try {
    const installedApp = join(root, 'Applications', 'Kona.app')
    await mkdir(join(installedApp, 'Contents', 'MacOS'), { recursive: true })
    await writeFile(join(installedApp, 'Contents', 'Info.plist'), 'v0.1.0')
    assert.equal(resolveMacAppBundle(join(installedApp, 'Contents', 'MacOS', 'Kona')), installedApp)
    assert.equal(await canSelfReplaceMacBundle(installedApp), true)
    assert.equal(await canSelfReplaceMacBundle('/Volumes/Kona/Kona.app'), false)

    // Create a new v0.2.0 bundle and zip it with ditto
    const srcApp = join(root, 'src', 'Kona.app')
    await mkdir(join(srcApp, 'Contents', 'MacOS'), { recursive: true })
    await writeFile(join(srcApp, 'Contents', 'Info.plist'), 'v0.2.0')
    await writeFile(join(srcApp, 'Contents', 'MacOS', 'Kona'), '#!/bin/sh\n')
    const zipPath = join(root, 'Kona-0.2.0-mac-arm64.zip')
    await execFileAsync('/usr/bin/ditto', ['-c', '-k', '--keepParent', srcApp, zipPath])

    // Use a non-existent PID so the detached swap script proceeds immediately without killing anything
    await launchMacSelfReplace({
      zipPath,
      targetAppPath: installedApp,
      workRoot: join(root, 'work'),
      parentPid: 99999999,
      skipRelaunch: true,
    })

    let swapped = false
    for (let i = 0; i < 60; i++) {
      const plist = await readFile(join(installedApp, 'Contents', 'Info.plist'), 'utf8').catch(() => '')
      if (plist === 'v0.2.0') {
        swapped = true
        break
      }
      await new Promise(resolve => setTimeout(resolve, 100))
    }
    assert.equal(swapped, true)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('mergeUpdateManifestObjects combines multi-arch files into a single latest-mac.yml', async () => {
  const merged = mergeUpdateManifestObjects([
    {
      version: '0.2.0',
      files: [{ url: 'Kona-0.2.0-mac-arm64.zip', sha512: 'aaa', size: 100 }],
      path: 'Kona-0.2.0-mac-arm64.zip',
      sha512: 'aaa',
      releaseDate: '2026-12-21T00:00:00.000Z',
    },
    {
      version: '0.2.0',
      files: [{ url: 'Kona-0.2.0-mac-x64.zip', sha512: 'bbb', size: 110 }],
      path: 'Kona-0.2.0-mac-x64.zip',
      sha512: 'bbb',
      releaseDate: '2026-12-21T00:05:00.000Z',
    },
  ])
  assert.equal(merged.files?.length, 2)
  assert.equal(merged.path, 'Kona-0.2.0-mac-x64.zip')
  assert.equal(merged.releaseDate, '2026-12-21T00:05:00.000Z')

  const root = await mkdtemp(join(tmpdir(), 'kona-manifest-merge-'))
  try {
    const raw = join(root, 'raw')
    const out = join(root, 'out')
    await mkdir(join(raw, 'kona-mac-arm64'), { recursive: true })
    await mkdir(join(raw, 'kona-mac-x64'), { recursive: true })
    await writeFile(join(raw, 'kona-mac-arm64', 'latest-mac.yml'), 'version: 0.2.0\nfiles:\n  - url: Kona-0.2.0-mac-arm64.zip\n    sha512: aaa\npath: Kona-0.2.0-mac-arm64.zip\nsha512: aaa\n')
    await writeFile(join(raw, 'kona-mac-x64', 'latest-mac.yml'), 'version: 0.2.0\nfiles:\n  - url: Kona-0.2.0-mac-x64.zip\n    sha512: bbb\npath: Kona-0.2.0-mac-x64.zip\nsha512: bbb\n')
    await writeFile(join(raw, 'kona-mac-arm64', 'Kona-0.2.0-mac-arm64.dmg'), 'dmg-arm64')
    await mergeReleaseArtifacts(raw, out)
    const finalYaml = await readFile(join(out, 'latest-mac.yml'), 'utf8')
    assert.ok(finalYaml.includes('Kona-0.2.0-mac-arm64.zip'))
    assert.ok(finalYaml.includes('Kona-0.2.0-mac-x64.zip'))
    assert.equal(await readFile(join(out, 'Kona-0.2.0-mac-arm64.dmg'), 'utf8'), 'dmg-arm64')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('selectLocalizedReleaseNotes picks active language section and strips downloads boilerplate', () => {
  const authored = `[中文](#cn-v0.2.0) | [English](#en-v0.2.0)

<h3 id="cn-v0.2.0">新增功能</h3>

- 新增应用内自更新与后台静默下载

### 问题修复

- 修复 macOS 主题切换闪烁

<h3 id="en-v0.2.0">New Features</h3>

- Added in-app updater with silent background downloads

### Bug Fixes

- Fixed macOS theme switch flicker`

  const fullReleaseBody = composeReleaseNotes({
    authoredNotes: authored,
    generatedNotes: '',
    previousTag: 'v0.1.0',
    tag: 'v0.2.0',
  })

  // GitHub release body keeps bilingual notes first and downloads table at the bottom.
  assert.ok(fullReleaseBody.indexOf('新增功能') < fullReleaseBody.indexOf('### Downloads'))
  assert.ok(fullReleaseBody.includes('Full Changelog: https://github.com/konnga/kona/compare/v0.1.0...v0.2.0'))

  const zhNotes = selectLocalizedReleaseNotes(fullReleaseBody, 'zh-CN')
  assert.ok(zhNotes?.startsWith('### 新增功能'))
  assert.ok(zhNotes?.includes('修复 macOS 主题切换闪烁'))
  assert.equal(zhNotes?.includes('New Features'), false)
  assert.equal(zhNotes?.includes('Downloads'), false)
  assert.equal(zhNotes?.includes('Full Changelog'), false)

  const enNotes = selectLocalizedReleaseNotes(fullReleaseBody, 'en')
  assert.ok(enNotes?.startsWith('### New Features'))
  assert.ok(enNotes?.includes('Fixed macOS theme switch flicker'))
  assert.equal(enNotes?.includes('新增功能'), false)
  assert.equal(enNotes?.includes('Downloads'), false)

  // Non-Chinese locales without a dedicated section fall back to English.
  const jaNotes = selectLocalizedReleaseNotes(fullReleaseBody, 'ja')
  assert.equal(jaNotes, enNotes)

  // Legacy release body with Downloads prepended before What's Changed strips Downloads cleanly.
  const legacyBody = `### Downloads\n\n| OS | Arch |\n| --- | --- |\n| macOS | arm64 |\n\n> xattr -cr /Applications/Kona.app\n\nChecksums are included in \`SHA256SUMS.txt\`.\n\n## What's Changed\n* feat: add split panes\n\n**Full Changelog**: https://github.com/konnga/kona/compare/v0.1.0...v0.1.1`
  const legacyClean = selectLocalizedReleaseNotes(legacyBody, 'zh-CN')
  assert.equal(legacyClean, `## What's Changed\n* feat: add split panes`)
})

test('validateTagReleaseNotes requires annotated bilingual tag notes and hasSubstantiveReleaseNotes ignores boilerplate', () => {
  assert.equal(validateTagReleaseNotes({ objectType: 'commit', tagNotes: 'chore(release): bump version to 0.1.4', tag: 'v0.1.4' }).ok, false)
  assert.equal(validateTagReleaseNotes({ objectType: 'tag', tagNotes: 'Release v0.1.5', tag: 'v0.1.5' }).ok, false)
  assert.equal(validateTagReleaseNotes({ objectType: 'tag', tagNotes: 'chore(release): bump version to 0.1.5', tag: 'v0.1.5' }).ok, false)
  assert.equal(validateTagReleaseNotes({ objectType: 'tag', tagNotes: '<h3 id="cn-v0.1.5">中文更新日志</h3>\n\n- 新增功能', tag: 'v0.1.5' }).ok, false)
  assert.equal(validateTagReleaseNotes({ objectType: 'tag', tagNotes: '<h3 id="cn-v0.1.5">中文更新日志</h3>\n\n<h3 id="en-v0.1.5">English Release Notes</h3>\n\n- Added feature', tag: 'v0.1.5' }).ok, false)

  const htmlNotes = `<p align="center"><a href="#cn-v0.1.5">中文更新日志</a> · <a href="#en-v0.1.5">English Release Notes</a></p>\n\n<h3 id="cn-v0.1.5">中文更新日志</h3>\n\n- 新增功能\n\n---\n\n<h3 id="en-v0.1.5">English Release Notes</h3>\n\n- Added feature`
  assert.deepEqual(validateTagReleaseNotes({ objectType: 'tag', tagNotes: htmlNotes, tag: 'v0.1.5' }), { ok: true, errors: [] })

  const mdNotes = `## 中文\n\n- 新增功能\n\n## English\n\n- Added feature`
  assert.deepEqual(validateTagReleaseNotes({ objectType: 'tag', tagNotes: mdNotes, tag: 'v0.1.5' }), { ok: true, errors: [] })

  const dshNotes = `[中文](#cn-v0.1.5) | [English](#en-v0.1.5)\n\n<h3 id="cn-v0.1.5">新增功能</h3>\n\n- 新增功能\n\n### 体验优化\n\n- 优化体验\n\n<h3 id="en-v0.1.5">New Features</h3>\n\n- Added feature\n\n### Improvements\n\n- Improved UX`
  assert.deepEqual(validateTagReleaseNotes({ objectType: 'tag', tagNotes: dshNotes, tag: 'v0.1.5' }), { ok: true, errors: [] })

  assert.equal(hasSubstantiveReleaseNotes(''), false)
  assert.equal(hasSubstantiveReleaseNotes('[中文](#cn-v0.1.5) | [English](#en-v0.1.5)\n\n**Full Changelog**: https://github.com/konnga/kona/compare/v0.1.4...v0.1.5'), false)
  assert.equal(hasSubstantiveReleaseNotes(composeReleaseNotes({ authoredNotes: '', generatedNotes: '**Full Changelog**: https://github.com/konnga/kona/compare/v0.1.3...v0.1.4', previousTag: 'v0.1.3', tag: 'v0.1.4' })), false)
  assert.equal(hasSubstantiveReleaseNotes(composeReleaseNotes({ authoredNotes: htmlNotes, generatedNotes: '', previousTag: 'v0.1.4', tag: 'v0.1.5' })), true)
})

test('AppUpdaterService uses ETag 304 for background checks, honors foreground cooldown, and retries transient failures', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-updater-etag-'))
  try {
    let clock = 1_700_000_000_000
    let callCount = 0
    const seenIfNoneMatch: Array<string | null> = []
    let mode: 'fail-once' | 'up-to-date' | 'new-release' = 'fail-once'

    const fetchMock = (async (_input: string | URL, init?: RequestInit) => {
      callCount++
      const headers = new Headers(init?.headers)
      const etag = headers.get('if-none-match')
      seenIfNoneMatch.push(etag)
      if (mode === 'fail-once') {
        mode = 'up-to-date'
        throw new Error('fetch failed')
      }
      if (mode === 'up-to-date') {
        if (etag === '"v0.1.0-etag"') {
          return new Response(null, { status: 304 })
        }
        return new Response(JSON.stringify([
          { tag_name: 'v0.1.0', name: 'Kona v0.1.0', body: '', draft: false, prerelease: false, assets: [] },
        ]), { status: 200, headers: { 'content-type': 'application/json', etag: '"v0.1.0-etag"' } })
      }
      return new Response(JSON.stringify([
        {
          tag_name: 'v0.2.0',
          name: 'Kona v0.2.0',
          body: 'Fresh notes',
          html_url: 'https://github.com/konnga/kona/releases/tag/v0.2.0',
          draft: false,
          prerelease: false,
          assets: [
            {
              name: 'Kona-0.2.0-mac-arm64.dmg',
              browser_download_url: 'https://github.com/konnga/kona/releases/download/v0.2.0/Kona-0.2.0-mac-arm64.dmg',
            },
          ],
        },
      ]), { status: 200, headers: { 'content-type': 'application/json', etag: '"v0.2.0-etag"' } })
    }) as typeof fetch

    const service = new AppUpdaterService({
      currentVersion: '0.1.0',
      userDataDir: join(root, 'userData'),
      downloadsDir: join(root, 'downloads'),
      platform: 'darwin',
      arch: 'arm64',
      isPackaged: true,
      mode: 'manual',
      now: () => clock,
      initialDelayMs: 10,
      checkIntervalMs: 60 * 60 * 1000,
      foregroundCooldownMs: 30 * 60 * 1000,
      foregroundDebounceMs: 10,
      retryBackoffMs: [25],
      fetchImpl: fetchMock,
    })

    await service.init()
    // Initial check fails transiently, then backoff retry (25ms) succeeds and caches ETag.
    await new Promise(resolve => setTimeout(resolve, 90))
    assert.equal(callCount, 2)
    assert.equal((await service.getState()).phase, 'up-to-date')

    // Foreground focus within 30min cooldown is a pure in-memory no-op.
    clock += 10 * 60 * 1000
    service.notifyForegroundActivity()
    await new Promise(resolve => setTimeout(resolve, 30))
    assert.equal(callCount, 2)

    // After cooldown expires, foreground focus sends If-None-Match and handles 304 cleanly.
    clock += 25 * 60 * 1000
    service.notifyForegroundActivity()
    await new Promise(resolve => setTimeout(resolve, 40))
    assert.equal(callCount, 3)
    assert.equal(seenIfNoneMatch[2], '"v0.1.0-etag"')
    assert.equal((await service.getState()).phase, 'up-to-date')

    // Manual check bypasses If-None-Match to always inspect fresh release metadata.
    mode = 'new-release'
    const manual = await service.check({ manual: true })
    assert.equal(seenIfNoneMatch[3], null)
    assert.equal(manual.phase, 'available')
    assert.equal(manual.availableVersion, '0.2.0')
    service.close()
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
