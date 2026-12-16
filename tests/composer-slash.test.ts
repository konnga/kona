import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createPromptHistoryNavigator,
  extractPromptHistory,
  filterSlashCommands,
  filterSlashSkills,
  matchSlashDraft,
} from '../src/renderer/src/composer-slash.ts'

test('matchSlashDraft matches leading slash token only', () => {
  assert.equal(matchSlashDraft('/'), '')
  assert.equal(matchSlashDraft('/pl'), 'pl')
  assert.equal(matchSlashDraft('/my-skill_1'), 'my-skill_1')
  assert.equal(matchSlashDraft('/plan now'), null)
  assert.equal(matchSlashDraft('hello /plan'), null)
  assert.equal(matchSlashDraft(''), null)
})

test('filterSlashCommands respects session context and matches Chinese/English keywords', () => {
  const newSessionIds = filterSlashCommands('', { hasSession: false, canDelegate: false }).map(c => c.id)
  assert.ok(newSessionIds.includes('worktree'))
  assert.ok(!newSessionIds.includes('compact'))
  assert.ok(!newSessionIds.includes('delegate'))

  const activeSessionIds = filterSlashCommands('', { hasSession: true, canDelegate: true }).map(c => c.id)
  assert.ok(!activeSessionIds.includes('worktree'))
  assert.ok(activeSessionIds.includes('compact'))
  assert.ok(activeSessionIds.includes('delegate'))

  assert.deepEqual(
    filterSlashCommands('规划', { hasSession: true, canDelegate: true }).map(c => c.id),
    ['plan'],
  )
  assert.deepEqual(
    filterSlashCommands('auto', { hasSession: true, canDelegate: true }).map(c => c.id),
    ['auto'],
  )
})

test('filterSlashSkills filters by name and description', () => {
  const skills = [
    { id: '1', name: 'code-review', description: 'Review git diff for bugs', scope: 'global' as const },
    { id: '2', name: 'dataviz', description: 'Build clean charts', scope: 'project' as const },
  ]
  assert.deepEqual(filterSlashSkills('chart', skills).map(s => s.name), ['dataviz'])
  assert.deepEqual(filterSlashSkills('review', skills).map(s => s.name), ['code-review'])
})

test('prompt history extracts deduplicated user turns and restores unsent draft', () => {
  const history = extractPromptHistory([
    { kind: 'user', text: 'first prompt' },
    { kind: 'assistant', text: 'reply 1' },
    { kind: 'user', text: 'first prompt' },
    { kind: 'user', text: '   ' },
    { kind: 'user', text: 'second prompt' },
  ])
  assert.deepEqual(history, ['first prompt', 'second prompt'])

  const nav = createPromptHistoryNavigator()
  assert.equal(nav.step('down', history, 'draft'), null)
  assert.equal(nav.step('up', history, 'unsent draft'), 'second prompt')
  assert.equal(nav.step('up', history, 'second prompt'), 'first prompt')
  assert.equal(nav.step('up', history, 'first prompt'), null)
  assert.equal(nav.step('down', history, 'first prompt'), 'second prompt')
  assert.equal(nav.step('down', history, 'second prompt'), 'unsent draft')
  assert.equal(nav.cursor.value, null)
})
