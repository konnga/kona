import { relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const repo = fileURLToPath(new URL('../', import.meta.url))

// The repository has its own language switcher and links relative to each Markdown file.
export default function remarkDocs({ base }) {
  return (tree, file) => {
    const path = relative(repo, file.path).split(sep).join('/')
    if (!path.startsWith('docs/')) return

    const switcher = tree.children[1]
    if (switcher?.type === 'paragraph' && switcher.children.some(node =>
      node.type === 'link' && /^(?:zh-CN|\.\.)\/[^/]+\.md$/.test(node.url) &&
      ['English', '简体中文'].includes(node.children[0]?.value),
    )) tree.children.splice(1, 1)

    for (const node of tree.children) {
      if (node.type === 'table' && node.children[0].children.length > 2) {
        node.data = { hProperties: { className: 'wide-table' } }
      }
    }

    const source = new URL(path, 'https://github.com/konnga/kona/blob/main/')
    function resolveLinks(node) {
      if (node.type === 'link' && !/^(?:[a-z]+:|#|\/)/i.test(node.url)) {
        const target = new URL(node.url, source)
        const doc = target.pathname.match(/^\/konnga\/kona\/blob\/main\/docs\/(zh-CN\/)?([\w-]+)\.md$/)
        if (doc) {
          const prefix = doc[1] ? '' : 'en/'
          node.url = `${base}/${prefix}docs/${doc[2]}/${target.hash}`
        } else {
          node.url = target.href
        }
      }
      node.children?.forEach(resolveLinks)
    }
    resolveLinks(tree)
  }
}
