import test from 'node:test'
import assert from 'node:assert/strict'
import { conversationFile } from '../src/renderer/src/conversation-workspace.ts'
import { highlightCode, ensureCodeLanguage, codePreview } from '../src/renderer/src/code-highlight.ts'
import { acpToolDetails, codexToolDetails } from '../src/service/agents/tool-presentation.ts'
import { conversationLayout, conversationSlots, conversationWindow } from '../src/renderer/src/conversation-window.ts'
import { restoreConversationScroll } from '../src/renderer/src/conversation-scroll.ts'
import { conversationEntries } from '../src/renderer/src/conversation-presentation.ts'
import { turnFileChanges } from '../src/renderer/src/turn-file-changes.ts'
import type { ChatItem } from '../src/shared/protocol.ts'

test('long conversation windows keep old actionable requests, including completed-turn containers', () => {
  const items: ChatItem[] = Array.from({ length: 240 }, (_, i) => ({ id: `item-${i}`, sessionId: 'session', runId: `run-${i}`, kind: 'assistant', state: 'done', text: String(i), title: '', createdAt: i }))
  items[0] = { ...items[0]!, kind: 'approval', state: 'pending', requestId: 'live' }
  const entries = conversationEntries(items)
  const first = conversationWindow(entries, 80)
  assert.equal(first.visible.length, 81); assert.equal(first.hidden, 159)
  assert.equal(first.visible[0]!.id, 'item-0'); assert.equal(first.visible[1]!.id, 'item-160')
  assert.equal(conversationWindow(entries, 160).visible.length, 161)
  assert.equal(conversationWindow(entries, 400).hidden, 0)
  assert(conversationWindow(entries, 80, 'item-239').visible.length <= 80)
  assert(conversationWindow(entries, 80, 'item-1').visible.some(entry => entry.id === 'item-1'))
  const nested = { id: 'turn', turn: items[0]!, work: [], visible: [entries[0]! as { id: string; item: ChatItem; records: ChatItem[] }], calls: 0 }
  assert.equal(conversationWindow([nested, ...entries.slice(1)], 80).visible[0]!.id, 'turn')
})

test('explicit conversation paths remain in the current workspace and preserve a line reference', () => {
  const cwd = '/project/kona'
  for (const path of ['src/main.ts:42:3', '/project/kona/src/main.ts#L42', 'file:///project/kona/src/main.ts#L42-L45', './src/main.ts:42']) assert.deepEqual(conversationFile(path, cwd), { path: 'src/main.ts', line: 42 })
  assert.deepEqual(conversationFile('docs/a%20b.md', cwd), { path: 'docs/a b.md' })
  for (const path of ['/project/kona-other/a', '/etc/passwd', '../secret', 'src/../secret', '%2e%2e/secret', '//remote/file', 'javascript:alert(1)', 'https://example.com/file', 'data:text/plain,hello', 'file://host/project/kona/a', '.git/config', 'src/.GIT/config', 'C:\\secret', 'a%00.txt', 'x?query', 'x#arbitrary', 'a%ZZ']) assert.equal(conversationFile(path, cwd), null, path)
})
test('highlighting preserves every character, stays inert and bounds expensive parsing', async () => {
  const source = 'const x = "<script>alert(1)</script>";\n// hello\nconsole.log(x)'
  await ensureCodeLanguage(source, 'typescript')
  const parts = highlightCode(source, 'typescript')
  assert.equal(parts.map(part => part.text).join(''), source)
  assert(parts.some(part => part.class?.includes('tok-keyword')))
  assert.deepEqual(highlightCode(source, 'unknown'), [{ text: source }])
  const large = 'const value = 1;\n'.repeat(2000)
  assert.deepEqual(highlightCode(large, 'js'), [{ text: large }])
  assert.equal(codePreview(large).split('\n').length, 16)
  assert.equal(codePreview('x'.repeat(5000)).length, 2400)

  // Extended languages: shell (.sh), dockerfile, toml, go, sql, env, shebang fallback
  const shSource = '#!/usr/bin/env bash\nif [ -f "$HOME/.zshrc" ]; then\n  echo "ok"\nfi'
  await ensureCodeLanguage(shSource, 'deploy.sh')
  const shParts = highlightCode(shSource, 'deploy.sh')
  assert.equal(shParts.map(part => part.text).join(''), shSource)
  assert(shParts.some(part => part.class?.includes('tok-keyword')))
  assert(shParts.some(part => part.class?.includes('tok-string')))

  const shebangParts = highlightCode(shSource, 'bin/run-task')
  assert.equal(shebangParts.map(part => part.text).join(''), shSource)
  assert(shebangParts.some(part => part.class?.includes('tok-keyword')))

  for (const [lang, sample] of [
    ['Dockerfile', 'FROM node:22-alpine\nRUN npm ci\n'],
    ['Cargo.toml', '[package]\nname = "kona"\nversion = "1.0.0"\n'],
    ['main.go', 'package main\nfunc main() { println("hi") }\n'],
    ['query.sql', 'SELECT id, name FROM users WHERE active = 1;\n'],
    ['.env.local', 'API_KEY=secret\n# comment\n'],
    ['App.vue', '<template><div class="a">{{ msg }}</div></template>\n<script setup lang="ts">\nconst msg = "hi"\n</script>\n'],
  ] as const) {
    await ensureCodeLanguage(sample, lang)
    const highlighted = highlightCode(sample, lang)
    assert.equal(highlighted.map(part => part.text).join(''), sample, lang)
    assert(highlighted.some(part => Boolean(part.class)), `expected tokens for ${lang}`)
  }
})
test('file references come from structured vendor fields and survive partial updates', () => {
  const codex = codexToolDetails({ type: 'fileChange', id: 'patch', changes: [{ path: '/project/a.ts', kind: { type: 'update' }, diff: '+ok' }, { path: 'gone.ts', kind: { type: 'delete' } }] })
  assert.deepEqual(codex.files, [{ path: '/project/a.ts', change: 'update' }, { path: 'gone.ts', change: 'delete' }])
  assert.deepEqual(codexToolDetails({ type: 'fileChange', id: 'patch', status: 'completed' }, codex).files, codex.files)
  const acp = acpToolDetails({ locations: [{ path: 'src/a.ts' }], content: [{ type: 'diff', path: 'src/b.ts', oldText: '', newText: 'ok' }] })
  assert.deepEqual(acp.files, [{ path: 'src/a.ts' }, { path: 'src/b.ts' }])
  assert.equal(acpToolDetails({ rawInput: { command: 'cat guessed.ts' }, rawOutput: '/private/secret' }).files, undefined)
  assert.equal(codexToolDetails({ type: 'commandExecution', command: 'cat guessed.ts', aggregatedOutput: '/private/secret' }).files, undefined)
})

test('turn file summaries count completed patch hunks and leave incomplete totals unreported', () => {
  const end: ChatItem = { id: 'end', sessionId: 'session', runId: 'turn', kind: 'notice', state: 'done', title: '', text: '', createdAt: 1, turn: { status: 'completed' } }
  const edit = (id: string, path: string, diff: string, state: ChatItem['state'] = 'done'): ChatItem => ({
    ...end, id, kind: 'tool', nativeType: 'fileChange', state,
    tool: { phase: 'complete', files: [{ path, change: 'update' }], diffs: [{ path, diff }] },
  })
  const first = edit('first', '/project/src/a.ts', '@@ -1 +1,2 @@\n-before\n+after\n+more')
  const second = edit('second', './src/a.ts', '@@ -2 +2 @@\n-more\n+later')
  const failed = edit('failed', 'src/failed.ts', '@@ -0,0 +1 @@\n+no', 'error')
  const summary = turnFileChanges(end, [first, first, second, failed], '/project')!
  assert.equal(summary.total, 1)
  assert.deepEqual(summary.counts, { additions: 3, deletions: 2 })
  assert.deepEqual(summary.files.map(file => [file.path, file.target]), [['src/a.ts', 'src/a.ts']])
  const incomplete = edit('incomplete', 'src/b.ts', '@@ -1 +1,2 @@\n-before\n+missing')
  const withIncomplete = turnFileChanges(end, [first, incomplete], '/project')!
  assert.equal(withIncomplete.total, 2)
  assert.equal(withIncomplete.counts, undefined)
  assert.equal(withIncomplete.files[1]!.counts, undefined)
  assert.equal(turnFileChanges({ ...end, turn: { status: 'completed', partial: true } }, [first], '/project')?.partial, true)
  const deferred = { ...second, tool: { phase: 'complete', outputDeferred: true } } as const
  assert.equal(turnFileChanges(end, [first, deferred], '/project')?.counts, undefined)
})

test('virtual conversation layout calculates dynamic offsets, binary search and retained slots', () => {
  const empty = conversationLayout([], new Map(), 16)
  assert.equal(empty.total, 0)
  assert.deepEqual(empty.range(0, 800), { start: 0, end: 0 })

  const items: ChatItem[] = Array.from({ length: 120 }, (_, i) => ({
    id: `m-${i}`, sessionId: 's', runId: `r-${i}`, kind: i % 2 ? 'assistant' : 'user',
    state: 'done', text: `msg ${i}`, title: '', createdAt: i,
  }))
  items[5] = { ...items[5]!, kind: 'approval', state: 'pending', requestId: 'req-5' }
  const entries = conversationEntries(items)
  const heights = new Map<string, number>([['m-0', 50], ['m-5', 140], ['m-60', 220]])
  const gap = 16
  const layout = conversationLayout(entries, heights, gap)

  assert.equal(layout.offsets[0], 0)
  assert.equal(layout.offsets[1], 50 + gap)
  assert.equal(layout.indexAt(-10), 0)
  assert.equal(layout.indexAt(0), 0)
  assert.equal(layout.indexAt(49), 0)
  assert.equal(layout.indexAt(50), 1)
  assert.equal(layout.indexAt(layout.offsets[60]!), 60)
  assert.equal(layout.indexAt(layout.total + 500), entries.length - 1)

  const slots = conversationSlots(layout, 58, 64, ['m-20', 'm-100'])
  assert.deepEqual(slots.rows.map(row => row.entry.id), [
    'm-5', 'm-20', 'm-58', 'm-59', 'm-60', 'm-61', 'm-62', 'm-63', 'm-100',
  ])
  // Verify non-contiguous spacers + row heights + flex gaps sum back to layout.total
  let renderedHeight = 0
  slots.rows.forEach((row, i) => {
    if (i > 0) renderedHeight += gap
    renderedHeight += row.before
    const idx = layout.indexes.get(row.entry.id)!
    renderedHeight += layout.offsets[idx + 1]! - layout.offsets[idx]! - gap
  })
  renderedHeight += slots.after
  assert.equal(renderedHeight, layout.total)

  // Reuses previous entry object identity when IPC snapshot replaces unchanged items
  const cloned = conversationEntries(items.map(item => ({ ...item, text: item.id === 'm-63' ? 'updated' : item.text })))
  const nextLayout = conversationLayout(cloned, heights, gap)
  const previous = new Map(slots.rows.map(({ entry }) => [entry.id, entry]))
  const nextSlots = conversationSlots(nextLayout, 58, 64, ['m-20', 'm-100'], previous)
  const byId = new Map(nextSlots.rows.map(({ entry }) => [entry.id, entry]))
  assert.strictEqual(byId.get('m-60'), previous.get('m-60'))
  assert.notStrictEqual(byId.get('m-63'), previous.get('m-63'))
  assert.equal('item' in byId.get('m-63')! && byId.get('m-63')!.item.text, 'updated')
})

test('restoreConversationScroll prefers virtual timeline anchor before DOM fallback', () => {
  const previousCss = (globalThis as { CSS?: unknown }).CSS
  ;(globalThis as { CSS?: { escape: (value: string) => string } }).CSS = { escape: value => value }
  try {
    let anchorCalls = 0
    let queryCalls = 0
    const viewport = {
      scrollTop: 0,
      querySelector() { queryCalls++; return null },
      getBoundingClientRect: () => ({ top: 0 }),
    } as unknown as HTMLElement

    restoreConversationScroll(viewport, { top: 400, entryId: 'e1', anchor: 'e1', offset: 20 }, {
      restoreAnchor() { anchorCalls++; viewport.scrollTop = 1234; return true },
    })
    assert.equal(anchorCalls, 1)
    assert.equal(queryCalls, 0)
    assert.equal(viewport.scrollTop, 1234)

    restoreConversationScroll(viewport, { top: 400, entryId: 'missing', anchor: 'missing', offset: 20 }, {
      restoreAnchor() { anchorCalls++; return false },
    })
    assert.equal(anchorCalls, 2)
    assert.equal(queryCalls, 1)
    assert.equal(viewport.scrollTop, 400)
  } finally {
    if (previousCss === undefined) delete (globalThis as { CSS?: unknown }).CSS
    else (globalThis as { CSS?: unknown }).CSS = previousCss
  }
})
