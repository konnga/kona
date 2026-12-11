import test from 'node:test'
import assert from 'node:assert/strict'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { markdownNodes, markdownBlocks, markdownBlockNodes, externalLink } from '../src/renderer/src/markdown.ts'
import { formatCodeLanguage } from '../src/renderer/src/code-language.ts'

const render = (text: string) => renderToString(h('div', markdownNodes(text, () => {}, () => h('button', { 'aria-label': '复制代码' }, '复制'))))
test('Markdown renders code, lists and tables through Vue while HTML and active URL schemes remain inert', async () => {
  const result = await render('# Heading\n\n**strong &amp; clear**\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) ![remote image](https://example.invalid/track.png)\n\n[safe](https://example.invalid/path)\n\n```html\n<img onerror="attack" src="x">\n```\n\n| A | B |\n|---|---|\n| one | two |\n\n- [x] checked\n- plain\n')
  assert(result.includes('<h1>Heading</h1>')); assert(result.includes('<strong>strong &amp; clear</strong>'))
  assert(result.includes('<table>')); assert(result.includes('复制代码')); assert(result.includes('<ul>'))
  assert(!result.includes('<script')); assert(!result.includes('<img')); assert(!result.includes('href="javascript:'))
  assert(result.includes('&lt;script&gt;')); assert(result.includes('href="https://example.invalid/path"'))
  assert.equal(externalLink('file:///etc/passwd'), null); assert.equal(externalLink('data:text/html,hello'), null); assert.equal(externalLink('https://user:secret@example.invalid'), null)
})
test('oversized or deeply nested Markdown falls back to plain text without hiding content', async () => {
  const long = '<script>'.repeat(11000), result = await render(long)
  assert(result.includes('markdown-fallback')); assert(!result.includes('<script>')); assert(result.includes('&lt;script&gt;'))
  const nested = await render('> '.repeat(40) + 'nested')
  assert(nested.includes('markdown-fallback')); assert(nested.includes('nested'))
})
test('markdownBlocks splits independent blocks for streaming stability while keeping reference definitions intact', async () => {
  const blocks = markdownBlocks('# Title\n\nFirst paragraph.\n\n```ts\nconst x = 1\n```')
  assert.equal(blocks.length, 3)
  let streamingSeen: boolean | undefined
  const rendered = await renderToString(h('div', markdownBlockNodes(blocks[2]!, () => {}, () => null, {
    streaming: true,
    code: (text, language, streaming) => { streamingSeen = streaming; return h('pre', { 'data-lang': language }, text) },
  })))
  assert.equal(streamingSeen, true)
  assert(rendered.includes('const x = 1'))

  const refDoc = markdownBlocks('See [guide][ref].\n\n[ref]: https://example.invalid/guide')
  assert.equal(refDoc.length, 1)
  const refHtml = await renderToString(h('div', markdownBlockNodes(refDoc[0]!, () => {}, () => null)))
  assert(refHtml.includes('href="https://example.invalid/guide"'))

  assert.equal(formatCodeLanguage('ts'), 'TypeScript')
  assert.equal(formatCodeLanguage('python'), 'Python')
  assert.equal(formatCodeLanguage('bash'), 'Bash')
  assert.equal(formatCodeLanguage('custom-lang'), 'custom-lang')
  assert.equal(formatCodeLanguage('   '), '')
})
