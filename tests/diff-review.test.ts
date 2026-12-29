import test from 'node:test'
import assert from 'node:assert/strict'
import { parseUnifiedDiff, selectDiffLines, splitReviewRange, reviewNote, reviewFeedback, reviewFeedbackBatch, reviewReferenceRows } from '@kona/web/diff-review'
import { buildHunkLabels, ensureDiffLanguage, highlightDiffRows } from '@kona/editor/diff-highlight'

const patch = 'diff --git a/file.ts b/file.ts\n--- a/file.ts\n+++ b/file.ts\n@@ -2,3 +2,4 @@ title\n unchanged\n-old\n+new\n+added\n end\n@@ -20 +21 @@\n-before\n+after\n\\ No newline at end of file\n'
test('unified diff maps old and new line numbers, preserving markers inside file text', () => {
  const rows = parseUnifiedDiff(patch), content = rows.filter(row => row.oldLine !== null || row.newLine !== null)
  assert.deepEqual(content.map(row => [row.text, row.oldLine, row.newLine]), [[' unchanged', 2, 2], ['-old', 3, null], ['+new', null, 3], ['+added', null, 4], [' end', 4, 5], ['-before', 20, null], ['+after', null, 21]])
  const headerText = parseUnifiedDiff('@@ -0,0 +1,3 @@\n++++ code\n+@@ -1 +1 @@\n+--- literal\n')
  assert.deepEqual(headerText.filter(row => row.newLine).map(row => row.newLine), [1, 2, 3])
  assert.equal(parseUnifiedDiff('Binary files a/x and b/x differ\n').some(row => row.newLine || row.oldLine), false)
})

test('truncated, malformed and count-overflow hunks never receive actionable line numbers', () => {
  for (const input of ['@@ -1,2 +1,2 @@\n only one\n', '@@ -1 +1 @@\n-old\n', '@@ -0 +1 @@\n invalid-zero\n', '@@ -1 +1 @@\n line\n+extra\n', '@@ -9007199254740991,2 +1,2 @@\n a\n b\n']) assert.equal(parseUnifiedDiff(input).some(row => row.oldLine !== null || row.newLine !== null), false)
  const rows = parseUnifiedDiff('@@ -1 +1 @@\n line\n@@ -5,2 +5,2 @@\n partial\n')
  assert.equal(rows.find(row => row.text === ' line')?.newLine, 1)
  assert.equal(rows.find(row => row.text === ' partial')?.newLine, null)
  assert.equal(parseUnifiedDiff('@@ -0,0 +0,0 @@\n').filter(row => row.newLine).length, 0)
})

test('review selections stay on one side and one hunk, and feedback preserves exact snapshot coordinates and comments', () => {
  const rows = parseUnifiedDiff(patch), at = (text: string) => rows.find(row => row.text === text)!.index
  const selection = selectDiffLines(rows, { side: 'new', index: at(' end') }, { side: 'new', index: at('+new') })
  assert.equal(selection.start, 3); assert.equal(selection.end, 5)
  assert.deepEqual(selection.rows.map(row => row.text), ['+new', '+added', ' end'])
  const old = selectDiffLines(rows, { side: 'old', index: at('-old') })
  const first = reviewNote('first', 'file\nname.ts', patch, selection, '合并这段逻辑。')
  const second = { ...reviewNote('second', 'file.ts', patch, old, '保留原校验。'), stale: true }
  const feedback = reviewFeedback([first, second])
  assert.match(feedback, /当前文件第 3–5 行/); assert.match(feedback, /原文件第 3 行/)
  assert(feedback.includes('"file\\nname.ts"')); assert(feedback.includes('> new\n> added\n> end')); assert(!first.code.includes('-old'))
  assert(feedback.includes('差异已变化')); assert(feedback.includes('保留原校验。'))
  assert.throws(() => selectDiffLines(rows, { side: 'new', index: at('+new') }, { side: 'old', index: at('-old') }), /同一侧/)
  assert.throws(() => selectDiffLines(rows, { side: 'new', index: at('+new') }, { side: 'new', index: at('+after') }), /同一差异块/)
  assert.throws(() => reviewNote('x', 'f', patch, selection, '   '), /修改建议/)
})

test('split comments align with the last selected row and leave unmatched additions unpaired', () => {
  const rows = parseUnifiedDiff(patch), at = (text: string) => rows.find(row => row.text === text)!.index
  const range = selectDiffLines(rows, { side: 'new', index: at(' end') }, { side: 'new', index: at('+new') })
  assert.deepEqual(splitReviewRange(rows, range), { side: 'new', start: 3, end: 5, opposite: 4 })
  assert.equal(splitReviewRange(rows, selectDiffLines(rows, { side: 'old', index: at(' end') })).opposite, 5)
  assert.equal(splitReviewRange(rows, selectDiffLines(rows, { side: 'new', index: at('+added') })).opposite, null)
})

test('review selection and feedback bounds do not silently truncate comments or source lines', () => {
  const rows = parseUnifiedDiff('@@ -0,0 +1,201 @@\n' + Array.from({ length: 201 }, (_, i) => `+${i}\n`).join(''))
  assert.throws(() => selectDiffLines(rows, { side: 'new', index: 1 }, { side: 'new', index: 201 }), /200 行/)
  const long = parseUnifiedDiff('@@ -0,0 +1 @@\n+' + 'x'.repeat(12001) + '\n')
  assert.throws(() => selectDiffLines(long, { side: 'new', index: 1 }), /过长/)
  const large = parseUnifiedDiff('@@ -0,0 +1,5001 @@\n' + '+x\n'.repeat(5001))
  assert.equal(large.length, 5001); assert.equal(large.at(-1)?.newLine, null)
  const note = reviewNote('one', 'file', '', selectDiffLines(rows, { side: 'new', index: 1 }), 'change')
  assert.throws(() => reviewFeedback(Array.from({ length: 21 }, () => note)), /20 条/)
})

test('draft links match each quoted excerpt and resolve only on the same diff and side', () => {
  const rows = parseUnifiedDiff(patch)
  const start = rows.find(row => row.text === '+new')!
  const end = rows.find(row => row.text === '+added')!
  const old = rows.find(row => row.text === '-old')!
  const first = reviewNote('first', 'folder/file.ts', patch, selectDiffLines(rows, { side: 'new', index: start.index }, { side: 'new', index: end.index }), '改这里。')
  const second = reviewNote('second', 'folder/file.ts', patch, selectDiffLines(rows, { side: 'old', index: old.index }), '核对旧值。')
  const { text, references } = reviewFeedbackBatch([first, second])
  assert.deepEqual(references.map(reference => reference.note), [first, second])
  assert(references.every(reference => text.includes(reference.quote)))
  assert(references.every(reference => !reference.quote.includes('修改建议')))
  assert.deepEqual(reviewReferenceRows(first, patch, rows), [start, end])
  assert.deepEqual(reviewReferenceRows(second, patch, rows), [old])
  const shifted = patch.replace('@@ -2,3 +2,4', '@@ -3,3 +3,4')
  assert.deepEqual(reviewReferenceRows(first, shifted, parseUnifiedDiff(shifted)), [])
  assert.deepEqual(reviewReferenceRows(first, patch, rows.filter(row => row !== end)), [])
})

test('diff highlighting computes hunk gaps, syntax tokens, and word-level inline changes without raw diff prefixes', async () => {
  const sample = [
    '@@ -16,3 +16,3 @@ function syncStatus()',
    ' const keep = true',
    '-import { BButton, BMenu, BProvider } from "@buddy-ui/vue"',
    '+import { BButton, BMenu, BPopover, BProvider } from "@buddy-ui/vue"',
    ' const other = true',
    '@@ -31,3 +31,3 @@',
    ' // 注释',
    '-Codex 和 DSH 的原生统计',
    '+Codex、DSH 和 Claude 的原生统计',
    ' // 结束',
  ].join('\n')
  const rows = parseUnifiedDiff(sample)
  const labels = buildHunkLabels(rows)
  const hunks = rows.filter(r => r.kind === 'range')
  assert.deepEqual(labels.get(hunks[0]!.index), { label: '15 行未改动', context: 'function syncStatus()', gap: { oldStart: 1, newStart: 1, count: 15, isStart: true } })
  assert.deepEqual(labels.get(hunks[1]!.index), { label: '12 行未改动', context: '', gap: { oldStart: 19, newStart: 19, count: 12, isStart: false } })

  await ensureDiffLanguage('src/App.vue', rows)
  const segs = highlightDiffRows(rows, 'src/App.vue')
  const addImport = rows.find(r => r.text.includes('BPopover'))!
  const addImportSegs = segs.get(addImport.index)!
  assert.equal(addImportSegs.map(s => s.text).join(''), 'import { BButton, BMenu, BPopover, BProvider } from "@buddy-ui/vue"')
  assert(addImportSegs.some(s => s.className?.includes('tok-keyword') && s.text === 'import'))
  assert(addImportSegs.some(s => s.changed && s.text.includes('BPopover')))
  assert(!addImportSegs.some(s => s.changed && s.text.includes('BProvider')))

  const addZh = rows.find(r => r.text.includes('Claude'))!
  const addZhSegs = segs.get(addZh.index)!
  assert(addZhSegs.some(s => s.changed && s.text.includes('Claude')))
  assert(!addZhSegs.some(s => s.changed && s.text.includes('原生统计')))
})
