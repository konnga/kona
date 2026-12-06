import test from 'node:test'
import assert from 'node:assert/strict'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { markdownNodes, externalLink } from '../src/renderer/src/markdown.ts'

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
