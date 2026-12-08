import test from 'node:test'
import assert from 'node:assert/strict'
import { conversationFile } from '../src/renderer/src/conversation-workspace.ts'
import { highlightCode, codePreview } from '../src/renderer/src/code-highlight.ts'
import { acpToolDetails, codexToolDetails } from '../src/service/agents/tool-presentation.ts'
import { conversationWindow } from '../src/renderer/src/conversation-window.ts'
import { conversationEntries } from '../src/renderer/src/conversation-presentation.ts'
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
test('highlighting preserves every character, stays inert and bounds expensive parsing', () => {
  const source = 'const x = "<script>alert(1)</script>";\n// hello\nconsole.log(x)'
  const parts = highlightCode(source, 'typescript')
  assert.equal(parts.map(part => part.text).join(''), source)
  assert(parts.some(part => part.class?.includes('tok-keyword')))
  assert.deepEqual(highlightCode(source, 'unknown'), [{ text: source }])
  const large = 'const value = 1;\n'.repeat(2000)
  assert.deepEqual(highlightCode(large, 'js'), [{ text: large }])
  assert.equal(codePreview(large).split('\n').length, 16)
  assert.equal(codePreview('x'.repeat(5000)).length, 2400)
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
