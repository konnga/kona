import assert from 'node:assert/strict'
import test from 'node:test'
import {
  PASTE_TEXT_AS_FILE_CHARS,
  PASTE_TEXT_AS_FILE_LINES,
  attachmentExtensionLabel,
  countPastedTextLines,
  detectAttachmentMediaKind,
  extractDroppedFiles,
  extractPasteAttachments,
  formatAttachmentSize,
  hasTransferFiles,
  isRasterPreviewableImage,
  shouldAttachPastedText,
  validateAttachmentBatch,
} from '../src/renderer/src/composer-attachments.ts'

test('detects media kinds, raster previewability, extensions and formatted sizes', () => {
  assert.equal(detectAttachmentMediaKind('shot.png'), 'image')
  assert.equal(detectAttachmentMediaKind('clip.MP4'), 'video')
  assert.equal(detectAttachmentMediaKind('voice.m4a'), 'audio')
  assert.equal(detectAttachmentMediaKind('spec.pdf'), 'pdf')
  assert.equal(detectAttachmentMediaKind('notes.md'), 'file')
  assert.equal(detectAttachmentMediaKind('blob', 'image/webp'), 'image')
  assert.equal(isRasterPreviewableImage('photo.jpg'), true)
  assert.equal(isRasterPreviewableImage('vector.svg'), false)
  assert.equal(isRasterPreviewableImage('clip.mp4'), false)
  assert.equal(attachmentExtensionLabel('report.pdf'), 'PDF')
  assert.equal(attachmentExtensionLabel('blob', 'image/png'), 'PNG')
  assert.equal(formatAttachmentSize(512), '512 B')
  assert.equal(formatAttachmentSize(1536), '2 KB')
  assert.equal(formatAttachmentSize(2.5 * 1024 * 1024), '2.5 MB')
})

test('extractPasteAttachments names pasted screenshots and avoids duplicating Finder filenames', () => {
  const fixedDate = new Date(2026, 11, 15, 9, 5, 3)
  const screenshot = new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' })
  const screenshotResult = extractPasteAttachments({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => screenshot }],
    getData: () => '',
  }, fixedDate)
  assert.equal(screenshotResult.shouldPreventDefault, true)
  assert.equal(screenshotResult.files.length, 1)
  assert.equal(screenshotResult.files[0]?.name, 'image-090503.png')

  const finderFile = new File([new Uint8Array([1, 2, 3])], 'design-spec.pdf', { type: 'application/pdf' })
  const finderResult = extractPasteAttachments({
    items: [
      { kind: 'string', type: 'text/plain', getAsFile: () => null },
      { kind: 'file', type: 'application/pdf', getAsFile: () => finderFile },
    ],
    getData: format => (format === 'text/plain' ? 'design-spec.pdf' : ''),
  }, fixedDate)
  assert.equal(finderResult.shouldPreventDefault, true)
  assert.equal(finderResult.files[0]?.name, 'design-spec.pdf')

  const mixedResult = extractPasteAttachments({
    items: [{ kind: 'file', type: 'image/png', getAsFile: () => screenshot }],
    getData: format => (format === 'text/plain' ? '请结合这段说明一起看' : ''),
  }, fixedDate)
  assert.equal(mixedResult.shouldPreventDefault, false)
  assert.equal(mixedResult.files.length, 1)

  const textOnly = extractPasteAttachments({
    items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
    getData: () => 'hello world',
  }, fixedDate)
  assert.equal(textOnly.shouldPreventDefault, false)
  assert.equal(textOnly.files.length, 0)
})

test('hasTransferFiles and extractDroppedFiles skip directories cleanly', () => {
  assert.equal(hasTransferFiles({ types: ['Files'] }), true)
  assert.equal(hasTransferFiles({ types: ['text/plain'] }), false)

  const photo = new File([new Uint8Array([1, 2, 3])], 'photo.webp', { type: 'image/webp' })
  const result = extractDroppedFiles({
    types: ['Files'],
    items: [
      { kind: 'file', type: '', getAsFile: () => new File([], 'folder'), webkitGetAsEntry: () => ({ isDirectory: true }) },
      { kind: 'file', type: 'image/webp', getAsFile: () => photo, webkitGetAsEntry: () => ({ isDirectory: false }) },
    ],
  })
  assert.equal(result.skippedDirectories, 1)
  assert.equal(result.files.length, 1)
  assert.equal(result.files[0]?.name, 'photo.webp')
})

test('validateAttachmentBatch enforces count, per-file and total size limits', () => {
  assert.doesNotThrow(() => validateAttachmentBatch([{ size: 1024 }], [{ size: 2048 }]))
  assert.throws(
    () => validateAttachmentBatch(Array.from({ length: 6 }, () => ({ size: 100 })), Array.from({ length: 5 }, () => ({ size: 100 }))),
    /最多添加 10 个附件/,
  )
  assert.throws(
    () => validateAttachmentBatch([{ size: 10 * 1024 * 1024 + 1 }], []),
    /不能超过 10 MB/,
  )
  assert.throws(
    () => validateAttachmentBatch([{ size: 8 * 1024 * 1024 }], [{ size: 9 * 1024 * 1024 }, { size: 9 * 1024 * 1024 }, { size: 5 * 1024 * 1024 }]),
    /总大小不能超过 30 MB/,
  )
})

test('extractPasteAttachments converts long pasted text into a text file attachment', async () => {
  const fixedDate = new Date(2026, 11, 16, 10, 20, 30)
  assert.equal(countPastedTextLines('a\nb\n'), 2)
  assert.equal(shouldAttachPastedText('short text'), false)

  const longByChars = 'x'.repeat(PASTE_TEXT_AS_FILE_CHARS)
  assert.equal(shouldAttachPastedText(longByChars), true)
  const charResult = extractPasteAttachments({
    items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }],
    getData: format => (format === 'text/plain' ? longByChars : ''),
  }, fixedDate)
  assert.equal(charResult.shouldPreventDefault, true)
  assert.equal(charResult.pastedText, true)
  assert.equal(charResult.files.length, 1)
  assert.equal(charResult.files[0]?.name, 'pasted-text-102030.txt')
  assert.equal(await charResult.files[0]?.text(), longByChars)

  const longByLines = Array.from({ length: PASTE_TEXT_AS_FILE_LINES }, (_, i) => `line ${i + 1}`).join('\n')
  assert.equal(shouldAttachPastedText(longByLines), true)
  const lineResult = extractPasteAttachments({
    items: [],
    getData: format => (format === 'text/plain' ? longByLines : ''),
  }, fixedDate)
  assert.equal(lineResult.shouldPreventDefault, true)
  assert.equal(lineResult.pastedText, true)
  assert.equal(lineResult.files.length, 1)
})
