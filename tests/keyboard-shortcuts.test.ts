import assert from 'node:assert/strict'
import test from 'node:test'
import { formatShortcut, matchWorkbenchShortcut, shortcutKeys, workbenchShortcuts, type ShortcutInput, type WorkbenchShortcut } from '../src/shared/keyboard-shortcuts.ts'

function stroke(key: string, modifiers: Partial<ShortcutInput> = {}): ShortcutInput {
  return { key, code: '', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, ...modifiers }
}

test('all advertised workbench chords resolve to one action on each platform', () => {
  for (const mac of [true, false]) {
    for (const id of Object.keys(workbenchShortcuts) as WorkbenchShortcut[]) {
      const parts = shortcutKeys(id, mac).split('+'), key = parts.pop()!
      const input = stroke(key.length === 1 ? key.toLowerCase() : key, {
        metaKey: parts.includes('Meta'), ctrlKey: parts.includes('Control'), shiftKey: parts.includes('Shift'),
      })
      assert.equal(matchWorkbenchShortcut(input, mac), id, shortcutKeys(id, mac))
    }
  }
  assert.equal(formatShortcut('newTask', true), '⇧⌘N')
  assert.equal(formatShortcut('newTask', false), 'Ctrl+Shift+N')
  assert.equal(formatShortcut('nextTab', false), 'Ctrl+Tab')
  assert.equal(shortcutKeys('toggleTerminal', true), 'Control+`')
})

test('typing, IME composition, AltGr, and extra modifiers do not invoke commands', () => {
  for (const mac of [true, false]) {
    const primary = mac ? { metaKey: true } : { ctrlKey: true }
    assert.equal(matchWorkbenchShortcut(stroke('n'), mac), undefined)
    assert.equal(matchWorkbenchShortcut(stroke('n', { ...primary, isComposing: true }), mac), undefined)
    assert.equal(matchWorkbenchShortcut(stroke('n', { ...primary, altKey: true }), mac), undefined)
    assert.equal(matchWorkbenchShortcut(stroke('n', { ctrlKey: true, metaKey: true }), mac), undefined)
    assert.equal(matchWorkbenchShortcut(stroke('Dead', { ...primary, code: 'KeyN' }), mac), undefined)
    assert.equal(matchWorkbenchShortcut(stroke('т', { ...primary, code: 'KeyN' }), mac), 'newConversation')
    assert.equal(matchWorkbenchShortcut(stroke('，', { ...primary, code: 'Comma' }), mac), 'settings')
  }
  assert.equal(matchWorkbenchShortcut(stroke('n', { ctrlKey: true }), true), undefined)
  assert.equal(matchWorkbenchShortcut(stroke('n', { metaKey: true }), false), undefined)
})
