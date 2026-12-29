import test from 'node:test'
import assert from 'node:assert/strict'
import { h } from 'vue'
import { renderToString } from 'vue/server-renderer'
import { markdownNodes, markdownBlocks, markdownBlockNodes, externalLink, headingSlug } from '@kona/web/markdown'
import { conversationLinkPath, resolveMarkdownFile } from '@kona/web/conversation-workspace'
import { formatCodeLanguage } from '@kona/editor/code-language'

const render = (text: string) => renderToString(h('div', markdownNodes(text, () => {}, () => h('button', { 'aria-label': '复制代码' }, '复制'))))
test('Markdown renders code, lists and tables through Vue while HTML and active URL schemes remain inert', async () => {
  const result = await render('# Heading\n\n**strong &amp; clear**\n\n<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n\n[x](javascript:alert(1)) ![remote image](https://example.invalid/track.png)\n\n[safe](https://example.invalid/path)\n\n```html\n<img onerror="attack" src="x">\n```\n\n| A | B |\n|---|---|\n| one | two |\n\n- [x] checked\n- plain\n')
  assert(result.includes('<h1>Heading</h1>')); assert(result.includes('<strong>strong &amp; clear</strong>'))
  assert(result.includes('<table>')); assert(result.includes('复制代码')); assert(result.includes('<ul>'))
  assert(!result.includes('<script')); assert(!result.includes('<img')); assert(!result.includes('href="javascript:'))
  assert(result.includes('&lt;script&gt;')); assert(result.includes('href="https://example.invalid/path"'))
  assert.equal(externalLink('file:///etc/passwd'), null); assert.equal(externalLink('data:text/html,hello'), null); assert.equal(externalLink('https://user:secret@example.invalid'), null)
})
test('Markdown keeps link and inline descriptions without native hover titles', async () => {
  const html = await render('[Guide](https://example.invalid "Manual") [Jump](#topic "Section") <abbr title="Hypertext">HT</abbr> <span title="Detail">Text</span>')
  assert.doesNotMatch(html, /\stitle=/)
  for (const description of ['Manual', 'Section', 'Hypertext', 'Detail']) {
    assert(html.includes(`aria-description="${description}"`))
  }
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

test('Markdown renders safe GFM HTML containers, inline tags, anchors and strips dangerous attributes', async () => {
  const source = [
    '<!-- hidden comment -->',
    '<div align="center" onclick="evil()">',
    '',
    '<img src="resources/icon.png" alt="Kona" width="76" onerror="evil()" />',
    '',
    '# Kona',
    '',
    'Line 1<br>Line 2',
    '',
    '[跳到表格](#核心体验)',
    '',
    '</div>',
    '',
    '## 核心体验',
    '',
    '<table>',
    '<tr>',
    '<td width="50%" valign="top">',
    '',
    '### 左侧卡片',
    '',
    '内容含 <kbd>Codex</kbd> 与 <b>加粗</b>。',
    '',
    '</td>',
    '<td width="50%" valign="top">',
    '',
    '### 右侧卡片',
    '',
    '</td>',
    '</tr>',
    '</table>',
    '',
    '<details>',
    '<summary><b>展开说明</b></summary>',
    '',
    '| A | B |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '</details>',
    '',
    '<iframe src="https://evil.invalid"></iframe>',
  ].join('\n')

  const images: Array<{ url: string; alt: string; width?: string }> = []
  const blocks = markdownBlocks(source)
  const html = (await Promise.all(blocks.map(block => renderToString(h('div', markdownBlockNodes(block, () => {}, () => null, {
    image: (url, alt, attrs) => {
      images.push({ url, alt, ...(attrs?.width ? { width: attrs.width } : {}) })
      return h('span', { class: 'local-img', 'data-src': url, 'data-width': attrs?.width }, alt)
    },
  })))))).join('')

  assert(!html.includes('hidden comment'))
  assert(!html.includes('onclick'))
  assert(!html.includes('onerror'))
  assert(!html.includes('<iframe'))
  assert(html.includes('&lt;iframe'))
  assert(html.includes('class="markdown-align-center"'))
  assert(html.includes('text-align:center'))
  assert(html.includes('<h1>Kona</h1>'))
  assert(html.includes('Line 1<br>Line 2'))
  assert(html.includes('href="#核心体验"'))
  assert(html.includes('<h2>核心体验</h2>'))
  assert(html.includes('<td style="vertical-align:top;width:50%;">'))
  assert(html.includes('<kbd>Codex</kbd>'))
  assert(html.includes('<b>加粗</b>'))
  assert(html.includes('<details><summary><b>展开说明</b></summary>'))
  assert.deepEqual(images, [{ url: 'resources/icon.png', alt: 'Kona', width: '76px' }])
  assert.equal(headingSlug('支持的 Agent'), '支持的-agent')
  assert.deepEqual(resolveMarkdownFile('resources/icon.png', '/repo', 'README.md'), { path: 'resources/icon.png' })
  assert.deepEqual(resolveMarkdownFile('../resources/icon.png', '/repo', 'docs/guide.md'), { path: 'resources/icon.png' })
  assert.deepEqual(resolveMarkdownFile('git-workspace.md#section', '/repo', 'docs/guide.md'), { path: 'docs/git-workspace.md' })
  assert.equal(resolveMarkdownFile('../../etc/passwd', '/repo', 'docs/guide.md'), null)
  assert.equal(resolveMarkdownFile('https://example.invalid/a.png', '/repo', 'README.md'), null)
  assert.equal(resolveMarkdownFile('/Users/a/promo/images/en/01-hero.png', '/repo', 'README.md'), null)
  // References outside the workspace keep their file identity for display without becoming openable.
  assert.equal(conversationLinkPath('/Users/a/promo/images/en/01-hero.png'), '/Users/a/promo/images/en/01-hero.png')
  assert.equal(conversationLinkPath('file:///repo/docs/a%20b.md#L3'), '/repo/docs/a b.md')
  assert.equal(conversationLinkPath('docs/%E6%96%87%E6%A1%88.md'), 'docs/文案.md')
  assert.equal(conversationLinkPath('https://example.invalid/a.png'), null)
  assert.equal(conversationLinkPath('mailto:a@b.invalid'), null)
  assert.equal(conversationLinkPath('#section'), null)
  assert.equal(conversationLinkPath('%'), null)
})
