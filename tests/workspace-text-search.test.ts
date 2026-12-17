import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { searchWorkspaceText } from '../src/service/files.ts'

test('searchWorkspaceText finds matches with case, wholeWord, regex, and include/exclude filters', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'kona-text-search-'))
  try {
    mkdirSync(join(dir, 'packages/table/src/mixin'), { recursive: true })
    mkdirSync(join(dir, 'node_modules/pkg'), { recursive: true })
    writeFileSync(join(dir, 'packages/table/src/mixin/affix-table-header.js'), '// 表头固定相关，仅适用绘管家\nconst app = "绘管家"\nconst AppName = "app"\n')
    writeFileSync(join(dir, 'CHANGELOG.md'), '- 支持固定表头，兼容绘管家\n- other note\n')
    writeFileSync(join(dir, 'node_modules/pkg/index.js'), '绘管家 should be ignored\n')
    writeFileSync(join(dir, 'binary.dat'), Buffer.from([0x00, 0x01, 0x02, ...Buffer.from('绘管家')]))

    const basic = await searchWorkspaceText(dir, '绘管家')
    assert.equal(basic.totalFiles, 2)
    assert.equal(basic.totalMatches, 3)
    assert.deepEqual(basic.files.map(f => f.path), ['CHANGELOG.md', 'packages/table/src/mixin/affix-table-header.js'])
    const changelogHit = basic.files[0]!.matches[0]!
    assert.equal(changelogHit.line, 1)
    assert.equal(changelogHit.text.slice(changelogHit.matchStart, changelogHit.matchEnd), '绘管家')

    // Case sensitive & whole word
    const ci = await searchWorkspaceText(dir, 'app')
    assert.equal(ci.totalMatches, 3)
    const cs = await searchWorkspaceText(dir, 'app', { caseSensitive: true })
    assert.equal(cs.totalMatches, 2)
    const ww = await searchWorkspaceText(dir, 'app', { caseSensitive: true, wholeWord: true })
    assert.equal(ww.totalMatches, 2)

    // Regex
    const rx = await searchWorkspaceText(dir, 'App\\w+', { regex: true, caseSensitive: true })
    assert.equal(rx.totalMatches, 1)
    assert.equal(rx.files[0]!.matches[0]!.line, 3)

    // Include / exclude filters
    const onlyMd = await searchWorkspaceText(dir, '绘管家', { include: '*.md' })
    assert.deepEqual(onlyMd.files.map(f => f.path), ['CHANGELOG.md'])
    const excludeMd = await searchWorkspaceText(dir, '绘管家', { exclude: '*.md' })
    assert.deepEqual(excludeMd.files.map(f => f.path), ['packages/table/src/mixin/affix-table-header.js'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
