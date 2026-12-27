import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import {
  desktopCliCandidates,
  desktopCliDetail,
  isClaudeDesktopCli,
  isCodexDesktopCli,
  isDshDesktopCli,
  isGooseDesktopCli,
  isOpencodeDesktopCli,
} from '@kona/service/agents/desktop-cli'
import { discoverAgents, findExecutable } from '@kona/service/agents/catalog'
import { Store } from '@kona/service/store'

function writeExecutable(filePath: string, version = '1.0.0', mtimeSec?: number): string {
  mkdirSync(dirname(filePath), { recursive: true })
  writeFileSync(filePath, `#!/bin/sh\necho "${version}"\n`, 'utf8')
  chmodSync(filePath, 0o755)
  if (mtimeSec !== undefined) {
    const dt = new Date(mtimeSec * 1000)
    utimesSync(filePath, dt, dt)
  }
  return filePath
}

test('desktopCliCandidates and matchers cover darwin and win32 desktop bundles', () => {
  const root = mkdtempSync(join(tmpdir(), 'kona-desktop-cli-'))
  try {
    // --- darwin ---
    const macHome = join(root, 'mac-home')
    const codexMac = desktopCliCandidates('codex', { platform: 'darwin', home: macHome })
    assert.deepEqual(codexMac, [
      '/Applications/Codex.app/Contents/Resources/codex',
      join(macHome, 'Applications/Codex.app/Contents/Resources/codex'),
      '/Applications/Codex.app/Contents/Resources/codex-cli/bin/codex',
      join(macHome, 'Applications/Codex.app/Contents/Resources/codex-cli/bin/codex'),
      '/Applications/Codex.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
      join(macHome, 'Applications/Codex.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'),
      '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex',
      join(macHome, 'Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'),
      '/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex',
      join(macHome, 'Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'),
    ])
    assert.equal(isCodexDesktopCli('/Applications/Codex.app/Contents/Resources/codex'), true)
    assert.equal(isCodexDesktopCli('/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex'), true)
    assert.equal(isCodexDesktopCli('/usr/local/bin/codex'), false)

    // Claude darwin: highest semver first
    const claudeMacBase = join(macHome, 'Library', 'Application Support', 'Claude', 'claude-code')
    const claude19 = writeExecutable(join(claudeMacBase, '1.9.0', 'claude'), '1.9.0')
    const claude210 = writeExecutable(join(claudeMacBase, '2.10.0', 'claude'), '2.10.0')
    const claude22 = writeExecutable(join(claudeMacBase, '2.2.0', 'claude'), '2.2.0')
    assert.deepEqual(
      desktopCliCandidates('claude', { platform: 'darwin', home: macHome }),
      [claude210, claude22, claude19],
    )
    assert.equal(isClaudeDesktopCli(claude210), true)
    assert.equal(isClaudeDesktopCli('/opt/homebrew/bin/claude'), false)

    // DeepSeek Harness darwin
    const dshMac = desktopCliCandidates('dsh', { platform: 'darwin', home: macHome })
    assert.equal(dshMac.includes('/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh'), true)
    assert.equal(dshMac.includes(join(macHome, 'Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin/dsh')), true)
    assert.equal(isDshDesktopCli(dshMac[0]!), true)
    assert.equal(isDshDesktopCli('/usr/local/bin/dsh'), false)

    // ZCode darwin
    const zcodeMac = desktopCliCandidates('zcode', { platform: 'darwin', home: macHome })
    assert.equal(zcodeMac.includes('/Applications/ZCode.app/Contents/Resources/glm/zcode.cjs'), true)
    assert.equal(zcodeMac.includes(join(macHome, 'Applications/ZCode.app/Contents/Resources/glm/zcode.cjs')), true)

    // WorkBuddy & WorkBuddy AI darwin
    const wbMac = desktopCliCandidates('workbuddy', { platform: 'darwin', home: macHome })
    assert.equal(wbMac.includes('/Applications/WorkBuddy.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy'), true)
    const wbAiMac = desktopCliCandidates('workbuddy-ai', { platform: 'darwin', home: macHome })
    assert.equal(wbAiMac.includes('/Applications/WorkBuddy AI.app/Contents/Resources/app.asar.unpacked/cli/bin/codebuddy'), true)

    // OpenCode darwin
    const opencodeMac = desktopCliCandidates('opencode', { platform: 'darwin', home: macHome })
    assert.equal(opencodeMac.includes('/Applications/OpenCode.app/Contents/MacOS/opencode-cli'), true)
    assert.equal(opencodeMac.includes('/Applications/OpenCode.app/Contents/Resources/opencode-cli'), true)
    assert.equal(isOpencodeDesktopCli('/Applications/OpenCode.app/Contents/MacOS/opencode-cli'), true)
    assert.equal(isOpencodeDesktopCli('/opt/homebrew/bin/opencode'), false)

    // Goose darwin
    const gooseMac = desktopCliCandidates('goose', { platform: 'darwin', home: macHome })
    assert.equal(gooseMac.includes('/Applications/Goose.app/Contents/Resources/bin/goose'), true)
    assert.equal(isGooseDesktopCli('/Applications/Goose.app/Contents/Resources/bin/goose'), true)
    assert.equal(isGooseDesktopCli('/opt/homebrew/bin/goose'), false)

    // --- win32 ---
    const localAppData = join(root, 'LocalAppData')
    const appData = join(root, 'AppData')
    const winEnv = { LOCALAPPDATA: localAppData, APPDATA: appData }

    // Codex win32: static paths first, then hashed auto-update dirs sorted by newest mtime
    const codexOldHash = writeExecutable(join(localAppData, 'OpenAI', 'Codex', 'bin', 'aaaa1111', 'codex.exe'), '0.1', 1700000000)
    const codexNewHash = writeExecutable(join(localAppData, 'OpenAI', 'Codex', 'bin', 'zzzz9999', 'codex.exe'), '0.2', 1700005000)
    const codexWin = desktopCliCandidates('codex', { platform: 'win32', env: winEnv })
    assert.deepEqual(codexWin, [
      join(localAppData, 'Programs', 'OpenAI', 'Codex', 'bin', 'codex.exe'),
      join(localAppData, 'Programs', 'OpenAI', 'Codex', 'resources', 'codex-cli', 'bin', 'codex.exe'),
      join(localAppData, 'Programs', 'OpenAI', 'Codex', 'resources', 'codex.exe'),
      codexNewHash,
      codexOldHash,
    ])
    assert.equal(isCodexDesktopCli(codexNewHash), true)

    // Claude win32: semver descending across APPDATA then LOCALAPPDATA
    const claudeWinOld = writeExecutable(join(appData, 'Claude', 'claude-code', '1.0.1', 'claude.exe'), '1.0.1')
    const claudeWinNew = writeExecutable(join(appData, 'Claude', 'claude-code', '1.12.0', 'claude.exe'), '1.12.0')
    const claudeWinLocal = writeExecutable(join(localAppData, 'Claude', 'claude-code', '2.0.0', 'claude.exe'), '2.0.0')
    assert.deepEqual(
      desktopCliCandidates('claude', { platform: 'win32', env: winEnv }),
      [claudeWinNew, claudeWinOld, claudeWinLocal],
    )
    assert.equal(isClaudeDesktopCli(claudeWinNew), true)

    // DeepSeek Harness win32
    const dshWin = desktopCliCandidates('dsh', { platform: 'win32', env: winEnv })
    assert.deepEqual(dshWin, [
      join(localAppData, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.exe'),
      join(localAppData, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'),
    ])
    assert.equal(isDshDesktopCli(dshWin[0]!), true)

    // ZCode win32
    assert.deepEqual(
      desktopCliCandidates('zcode', { platform: 'win32', env: winEnv }),
      [join(localAppData, 'Programs', 'ZCode', 'resources', 'glm', 'zcode.cjs')],
    )

    // WorkBuddy & WorkBuddy AI win32
    assert.deepEqual(
      desktopCliCandidates('workbuddy', { platform: 'win32', env: winEnv }),
      [
        join(localAppData, 'Programs', 'WorkBuddy', 'resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy'),
        join(localAppData, 'Programs', 'WorkBuddy', 'resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy.cmd'),
        join(localAppData, 'Programs', 'WorkBuddy', 'resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy.exe'),
      ],
    )
    assert.deepEqual(
      desktopCliCandidates('workbuddy-ai', { platform: 'win32', env: winEnv }),
      [
        join(localAppData, 'Programs', 'WorkBuddy AI', 'resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy'),
        join(localAppData, 'Programs', 'WorkBuddy AI', 'resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy.cmd'),
        join(localAppData, 'Programs', 'WorkBuddy AI', 'resources', 'app.asar.unpacked', 'cli', 'bin', 'codebuddy.exe'),
      ],
    )

    // OpenCode win32: versioned APPDATA dir descending + static LOCALAPPDATA paths
    const ocOld = writeExecutable(join(appData, 'ai.opencode.desktop', 'cli', '0.9.0', 'opencode-cli.exe'), '0.9.0')
    const ocNew = writeExecutable(join(appData, 'ai.opencode.desktop', 'cli', '1.2.0', 'opencode-cli.exe'), '1.2.0')
    assert.deepEqual(
      desktopCliCandidates('opencode', { platform: 'win32', env: winEnv }),
      [
        ocNew,
        ocOld,
        join(localAppData, 'Programs', 'OpenCode', 'opencode-cli.exe'),
        join(localAppData, 'OpenCode', 'opencode-cli.exe'),
      ],
    )
    assert.equal(isOpencodeDesktopCli(ocNew), true)

    // Goose win32
    const gooseWin = desktopCliCandidates('goose', { platform: 'win32', env: winEnv })
    assert.deepEqual(gooseWin, [join(localAppData, 'Programs', 'Goose', 'resources', 'bin', 'goose.exe')])
    assert.equal(isGooseDesktopCli(gooseWin[0]!), true)

    // Detail helper returns non-null only for matching desktop paths
    assert.ok(desktopCliDetail('codex', '/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex')?.includes('Codex'))
    assert.equal(desktopCliDetail('codex', '/opt/homebrew/bin/codex'), null)
    assert.ok(desktopCliDetail('claude', claude210)?.includes('Claude'))
    assert.ok(desktopCliDetail('dsh', dshMac[0]!)?.includes('DeepSeek Harness'))
    assert.ok(desktopCliDetail('opencode', opencodeMac[0]!)?.includes('OpenCode'))
    assert.ok(desktopCliDetail('goose', gooseMac[0]!)?.includes('Goose'))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('findExecutable ignores directories matching the command name on PATH', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kona-find-exec-'))
  try {
    const dirA = join(root, 'a')
    const dirB = join(root, 'b')
    mkdirSync(join(dirA, 'codex'), { recursive: true })
    const realBin = writeExecutable(join(dirB, 'codex'), 'codex-cli 0.99.0')

    const found = await findExecutable('codex', `${dirA}:${dirB}`)
    assert.equal(found, realpathSync(realBin))
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('discoverAgents enforces priority: configured command > PATH CLI > desktop fallback', async () => {
  const root = mkdtempSync(join(tmpdir(), 'kona-discover-priority-'))
  const dataDir = join(root, 'data')
  const store = new Store(dataDir)
  try {
    const fakeHome = join(root, 'home')
    const emptyBin = join(root, 'empty-bin')
    const cliBin = join(root, 'cli-bin')
    mkdirSync(emptyBin, { recursive: true })
    mkdirSync(cliBin, { recursive: true })

    // Place a fake Claude desktop binary inside fakeHome so desktop fallback works without touching /Applications.
    const claudeDesktop = writeExecutable(
      join(fakeHome, 'Library', 'Application Support', 'Claude', 'claude-code', '2.5.0', 'claude'),
      'claude 2.5.0 (desktop)',
    )
    const desktopEnv = { platform: 'darwin' as const, home: fakeHome, env: {} }

    // 1. No configured path, no PATH CLI -> falls back to desktop-bundled CLI with desktop detail.
    const fallbackAgents = await discoverAgents(store, { pathEnv: emptyBin, desktopEnv })
    const claudeFallback = fallbackAgents.find(a => a.id === 'claude')!
    assert.equal(claudeFallback.installed, true)
    assert.equal(claudeFallback.command, realpathSync(claudeDesktop))
    assert.equal(claudeFallback.version, 'claude 2.5.0 (desktop)')
    assert.ok(claudeFallback.detail.includes('Claude'))

    // 2. Standalone PATH CLI beats desktop fallback.
    const pathClaude = writeExecutable(join(cliBin, 'claude'), 'claude 2.9.0 (path)')
    const pathAgents = await discoverAgents(store, { pathEnv: cliBin, desktopEnv })
    const claudePath = pathAgents.find(a => a.id === 'claude')!
    assert.equal(claudePath.installed, true)
    assert.equal(claudePath.command, realpathSync(pathClaude))
    assert.equal(claudePath.version, 'claude 2.9.0 (path)')
    assert.equal(isClaudeDesktopCli(claudePath.command!), false)

    // 3. Explicit configured command beats both PATH CLI and desktop fallback.
    const customClaude = writeExecutable(join(root, 'custom-claude'), 'claude 3.0.0 (custom)')
    store.setSetting('agent.claude.command', customClaude)
    const customAgents = await discoverAgents(store, { pathEnv: cliBin, desktopEnv })
    const claudeCustom = customAgents.find(a => a.id === 'claude')!
    assert.equal(claudeCustom.installed, true)
    assert.equal(claudeCustom.command, realpathSync(customClaude))
    assert.equal(claudeCustom.version, 'claude 3.0.0 (custom)')
  } finally {
    store.close()
    rmSync(root, { recursive: true, force: true })
  }
})
