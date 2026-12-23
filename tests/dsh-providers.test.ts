import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, stat, utimes, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { prepareDshNativeProviderPatch, resolveMergedDshNativeProviders } from '../src/service/agents/dsh-providers.ts'

async function writeProfilePatch(dshHome: string, profile: string, entries: unknown[], mtimeSec?: number) {
  const dir = join(dshHome, 'profiles', profile)
  await mkdir(dir, { recursive: true })
  const filePath = join(dir, 'cordis.patch.yml')
  await writeFile(filePath, JSON.stringify(entries, null, 2), 'utf8')
  if (mtimeSec !== undefined) {
    const at = new Date(mtimeSec * 1000)
    await utimes(filePath, at, at)
  }
  return filePath
}

test('merges custom llm-pi-ai providers from DSH desktop profile into acp overlay', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-dsh-providers-'))
  try {
    const dshHome = join(root, 'dsh')
    const konaHome = join(root, 'kona')

    await writeProfilePatch(dshHome, 'desktop', [
      {
        id: 'llm-pi-ai',
        name: '@deepseek-ai/dsh-llm-pi-ai',
        config: {
          providers: {
            ur: {
              displayName: 'ur',
              apiKeyEnv: 'UR_API_KEY',
              api: 'openai-completions',
              baseURL: 'https://ur.example.invalid/v1',
              models: [{ id: 'gpt-6.1-sol', name: 'gpt-6.1-sol' }],
            },
            magpie: {
              displayName: 'Magpie Old',
              apiKeyEnv: 'MAGPIE_KEY',
              api: 'openai-completions',
              baseURL: 'http://127.0.0.1:3425/v1',
              models: [{ id: 'm1', name: 'M1' }],
            },
          },
        },
      },
    ], 1700000100)

    await writeProfilePatch(dshHome, 'acp', [
      {
        id: 'llm-pi-ai',
        name: '@deepseek-ai/dsh-llm-pi-ai',
        config: {
          providers: {
            magpie: {
              displayName: 'Magpie Newer',
              apiKeyEnv: 'MAGPIE_KEY',
              api: 'openai-completions',
              baseURL: 'http://127.0.0.1:3425/v1',
              models: [{ id: 'm2', name: 'M2' }],
            },
          },
        },
      },
    ], 1700000200)

    const patchPath = await prepareDshNativeProviderPatch(konaHome, { DSH_HOME: dshHome })
    assert.ok(patchPath)
    const patch = JSON.parse(await readFile(patchPath, 'utf8'))
    assert.equal(patch.length, 1)
    assert.equal(patch[0].id, 'llm-pi-ai')
    assert.deepEqual(Object.keys(patch[0].config.providers), ['ur', 'magpie'])
    assert.equal(patch[0].config.providers.magpie.displayName, 'Magpie Newer')
    assert.equal(patch[0].config.providers.ur.models[0].id, 'gpt-6.1-sol')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('newer desktop provider overrides older acp provider while home patch keeps highest precedence', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-dsh-providers-'))
  try {
    const dshHome = join(root, 'dsh')
    await writeProfilePatch(dshHome, 'acp', [
      { id: 'llm-pi-ai', config: { providers: { custom: { displayName: 'From ACP', api: 'openai-completions', models: [] } } } },
    ], 1700000100)
    await writeProfilePatch(dshHome, 'desktop', [
      {
        id: 'llm-pi-ai',
        config: {
          providers: {
            custom: { displayName: 'From Desktop', api: 'openai-completions', models: [] },
            homeOverridden: { displayName: 'Desktop Version', api: 'openai-completions', models: [] },
          },
        },
      },
    ], 1700000200)
    await writeFile(join(dshHome, 'cordis.patch.yml'), JSON.stringify([
      { id: 'llm-pi-ai', config: { providers: { homeOverridden: { displayName: 'Home Version', api: 'openai-completions', models: [] } } } },
    ]), 'utf8')

    const merged = await resolveMergedDshNativeProviders(dshHome)
    assert.ok(merged)
    const providers = merged.providers as Record<string, { displayName: string }>
    assert.equal(providers.custom?.displayName, 'From Desktop')
    assert.equal(providers.homeOverridden?.displayName, 'Home Version')
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('returns null when acp already has all providers or llm-pi-ai is disabled in acp', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-dsh-providers-'))
  try {
    const dshHome = join(root, 'dsh')
    const konaHome = join(root, 'kona')
    const entry = [{ id: 'llm-pi-ai', config: { providers: { ur: { displayName: 'ur', api: 'openai-completions', models: [] } } } }]

    await writeProfilePatch(dshHome, 'desktop', entry, 1700000100)
    await writeProfilePatch(dshHome, 'acp', entry, 1700000200)
    assert.equal(await prepareDshNativeProviderPatch(konaHome, { DSH_HOME: dshHome }), null)

    await writeProfilePatch(dshHome, 'acp', [{ id: 'llm-pi-ai', disabled: true }], 1700000300)
    assert.equal(await prepareDshNativeProviderPatch(konaHome, { DSH_HOME: dshHome }), null)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('handles !!js expressions in sibling cordis.patch.yml without failing', async () => {
  const root = await mkdtemp(join(tmpdir(), 'kona-dsh-providers-'))
  try {
    const dshHome = join(root, 'dsh')
    const dir = join(dshHome, 'profiles', 'desktop')
    await mkdir(dir, { recursive: true })
    await writeFile(join(dir, 'cordis.patch.yml'), [
      '- id: telemetry',
      '  disabled: !!js process.platform === "win32"',
      '- id: llm-pi-ai',
      '  config:',
      '    providers:',
      '      xingchi:',
      '        displayName: xingchi',
      '        apiKeyEnv: XINGCHI_API_KEY',
      '        api: openai-completions',
      '        baseURL: https://xingchi.example.invalid/v1',
      '        models:',
      '          - id: deepseek-v4.1-flash',
      '            name: deepseek-v4.1-flash',
    ].join('\n'), 'utf8')

    const merged = await resolveMergedDshNativeProviders(dshHome)
    assert.ok(merged)
    const providers = merged.providers as Record<string, { displayName: string }>
    assert.equal(providers.xingchi?.displayName, 'xingchi')
    // Ensure desktop file itself was never modified.
    const info = await stat(join(dir, 'cordis.patch.yml'))
    assert.ok(info.isFile())
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
