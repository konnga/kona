<script lang="ts">
import { t } from '../i18n'
import { computed, defineComponent, Fragment, getCurrentInstance, h, inject, ref, type PropType, type VNodeChild } from 'vue'
import { markdownBlockNodes, markdownBlocks, type MarkdownBlock, type MarkdownImageAttributes } from '../markdown'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import MarkdownCode from './MarkdownCode.vue'
import MarkdownInlineImage from './MarkdownInlineImage.vue'
import MarkdownImageStrip, { type MarkdownStripImage } from './MarkdownImageStrip.vue'
import ConversationResource from './ConversationResource.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import ImageContextMenu from './ImageContextMenu.vue'
import { isSvgText } from '@kona/shared/image-actions'
import { svgPreviewFile, type ViewerImage } from '../image-viewer'
import { conversationLinkPath, conversationWorkspaceKey, isHtmlFile, resolveMarkdownFile, workspaceFileUrl, type ConversationFile } from '../conversation-workspace'
import { openBrowserKey } from '../browser-context'

// The extension only decides whether to offer a preview; the backend verifies the record and the raster bytes.
const LINKED_IMAGE = /\.(?:png|jpe?g|gif|webp|bmp|ico|avif)$/i

const MarkdownBlockView = defineComponent({
  name: 'MarkdownBlockView',
  props: {
    block: { type: Object as PropType<MarkdownBlock>, required: true },
    streaming: { type: Boolean, default: false },
    cwd: { type: String, default: '' },
    sessionId: { type: String, default: '' },
    itemId: { type: String, default: '' },
    basePath: { type: String, default: '' },
    inlineImages: { type: Boolean, default: false },
    openLink: { type: Function as PropType<(url: string) => void>, required: true },
    openFile: { type: Function as PropType<(file: ConversationFile) => void>, default: undefined },
    copyCode: { type: Function as PropType<(text: string) => void>, required: true },
  },
  setup(props) {
    const workspace = inject(conversationWorkspaceKey, undefined)
    // A local file Kona cannot open stays a file reference instead of collapsing into bare text.
    const reference = (path: string, label: VNodeChild) => h('span', { class: 'markdown-file-reference', 'aria-description': path }, [h(FileEntryIcon, { path }), label])
    // An image linked outside the workspace is previewable on demand; the backend re-reads the record that links it.
    const linkedImage = (path: string, name: string, label: VNodeChild, directLightbox = false) => props.sessionId && props.itemId && LINKED_IMAGE.test(path)
      ? h(ConversationResource, { key: `${props.itemId}:${path}`, sessionId: props.sessionId, name, cwd: props.cwd, link: { itemId: props.itemId, href: path }, directLightbox }, () => label)
      : null
    const plainText = (node: VNodeChild): string => {
      if (typeof node === 'string' || typeof node === 'number') return String(node)
      if (Array.isArray(node)) return node.map(plainText).join('')
      return ''
    }
    const loadWorkspaceImage = async (path: string, name: string): Promise<ViewerImage | null> => {
      if (!window.desktop || !props.sessionId) return null
      const result = await window.desktop.readWorkspaceFile(props.sessionId, path)
      const file = result.kind === 'image'
        ? result
        : result.kind === 'text' && /\.svg$/i.test(result.path) && isSvgText(result.text)
          ? svgPreviewFile(result.path, result.text, result.revision)
          : null
      if (!file) return null
      return {
        id: path,
        alt: name,
        file,
        location: { kind: 'workspace', sessionId: props.sessionId, path, revision: file.revision },
      }
    }
    return () => {
      const seenThumbnails = new Set<string>()
      const linkedThumbnails: MarkdownStripImage[] = []
      const showStrip = !props.inlineImages && !!props.sessionId
      const rendered = markdownBlockNodes(props.block, props.openLink, text => h(BButton, { size: 'sm', variant: 'ghost', 'aria-label': t('复制代码'), onClick: () => props.copyCode(text) }, () => t('复制')), {
        streaming: props.streaming,
        table: table => h(BScrollArea, { class: 'markdown-table', label: t('表格'), orientation: 'horizontal' }, () => table),
        code: (text, language, streaming) => h(MarkdownCode, { text, language, streaming: !!streaming }),
        file: (url, children) => {
          const target = props.cwd ? resolveMarkdownFile(url, props.cwd, props.basePath || undefined) : null
          const handler = props.openFile ?? workspace?.value?.openFile
          const path = target?.path ?? conversationLinkPath(url)
          if (!path) return h('span', [children])
          const content = [h(FileEntryIcon, { path }), children]
          if (target && handler) {
            const button = h(BButton, { variant: 'ghost', size: 'sm', class: 'markdown-file-link', 'aria-description': path, onClick: () => handler(target) }, () => content)
            if (props.sessionId && LINKED_IMAGE.test(target.path)) {
              const name = target.path.slice(target.path.lastIndexOf('/') + 1)
              const key = `ws:${target.path}`
              if (showStrip && !seenThumbnails.has(key)) {
                seenThumbnails.add(key)
                linkedThumbnails.push({ key, alt: plainText(children).trim() || name, path: target.path })
              }
              return h(ImageContextMenu, {
                inline: true,
                path: target.path,
                cwd: props.cwd,
                load: () => loadWorkspaceImage(target.path, name),
                onOpen: () => handler(target),
              }, () => button)
            }
            return button
          }
          if (props.sessionId && props.itemId && LINKED_IMAGE.test(path)) {
            const name = path.slice(path.lastIndexOf('/') + 1)
            const key = `link:${props.itemId}:${path}`
            if (showStrip && !seenThumbnails.has(key)) {
              seenThumbnails.add(key)
              linkedThumbnails.push({ key, alt: plainText(children).trim() || name, link: { itemId: props.itemId, href: path } })
            }
            return linkedImage(path, name, children, showStrip) ?? reference(path, children)
          }
          return reference(path, children)
        },
        image: (url, alt, attrs?: MarkdownImageAttributes) => {
          const target = props.cwd && props.sessionId ? resolveMarkdownFile(url, props.cwd, props.basePath || undefined) : null
          if (!target) {
            const path = conversationLinkPath(url)
            if (path && props.sessionId && props.itemId && LINKED_IMAGE.test(path)) {
              seenThumbnails.add(`link:${props.itemId}:${path}`)
              return h(MarkdownInlineImage, {
                key: `${props.itemId}:${path}`,
                sessionId: props.sessionId,
                link: { itemId: props.itemId, href: path },
                alt,
                thumbnail: !props.inlineImages,
                cwd: props.cwd,
                ...(attrs?.width ? { width: attrs.width } : {}),
                ...(attrs?.height ? { height: attrs.height } : {}),
                ...(attrs?.title ? { title: attrs.title } : {}),
              })
            }
            return path ? linkedImage(path, alt, alt) ?? reference(path, alt) : h('span', { class: 'markdown-image-label' }, alt)
          }
          seenThumbnails.add(`ws:${target.path}`)
          return h(MarkdownInlineImage, {
            key: `${props.sessionId}:${target.path}`,
            sessionId: props.sessionId,
            path: target.path,
            alt,
            thumbnail: !props.inlineImages,
            cwd: props.cwd,
            ...(attrs?.width ? { width: attrs.width } : {}),
            ...(attrs?.height ? { height: attrs.height } : {}),
            ...(attrs?.title ? { title: attrs.title } : {}),
          })
        },
      })
      if (!linkedThumbnails.length) return rendered
      return h(Fragment, [
        rendered,
        h(MarkdownImageStrip, {
          key: `strip:${props.itemId || 'local'}:${linkedThumbnails.map(item => item.key).join('|')}`,
          sessionId: props.sessionId,
          cwd: props.cwd,
          items: linkedThumbnails,
        }),
      ])
    }
  },
})

export default defineComponent({
  props: {
    text: { type: String, required: true },
    streaming: { type: Boolean, default: false },
    sessionId: { type: String, default: '' },
    itemId: { type: String, default: '' },
    cwd: { type: String, default: '' },
    basePath: { type: String, default: '' },
    inlineImages: { type: Boolean, default: false },
  },
  emits: {
    openFile: (_file: ConversationFile) => true,
  },
  setup(props, { emit }) {
    const notice = ref('')
    const instance = getCurrentInstance()
    const workspace = inject(conversationWorkspaceKey, undefined)
    const openBrowser = inject(openBrowserKey, undefined)
    async function link(url: string) { try { if (openBrowser) await openBrowser(url); else await window.desktop?.openExternal(url) } catch { notice.value = t('无法打开链接。') } }
    async function copy(text: string) { try { await navigator.clipboard.writeText(text); notice.value = t('代码已复制。') } catch { notice.value = t('复制失败，请选择代码手动复制。') } }
    let previous: MarkdownBlock[] = []
    const blocks = computed(() => {
      const next = markdownBlocks(props.text)
      const reused = next.map((block, index) => {
        const old = previous[index]
        return old && old.kind === block.kind && old.raw === block.raw ? old : block
      })
      previous = reused
      return reused
    })
    const hasOpenFileListener = computed(() => typeof instance?.vnode.props?.onOpenFile === 'function')
    const handleOpenFile = (file: ConversationFile) => {
      if (!file.line && isHtmlFile(file.path) && openBrowser) {
        const cwd = props.cwd || workspace?.value?.cwd || ''
        const fileUrl = workspaceFileUrl(cwd, file.path)
        if (fileUrl) {
          void openBrowser(fileUrl).catch(() => { notice.value = t('无法打开链接。') })
          return
        }
      }
      if (hasOpenFileListener.value) emit('openFile', file)
      else workspace?.value?.openFile(file)
    }
    return () => {
      const list = blocks.value
      const cwd = props.cwd || workspace?.value?.cwd || ''
      const sessionId = props.sessionId || workspace?.value?.sessionId || ''
      const canOpenFile = hasOpenFileListener.value || !!workspace?.value?.openFile
      return h('div', { class: 'markdown-message' }, [
        ...list.map((block, index) => h(MarkdownBlockView, {
          key: index,
          block,
          streaming: props.streaming && index === list.length - 1,
          cwd,
          sessionId,
          itemId: props.itemId,
          basePath: props.basePath,
          inlineImages: props.inlineImages,
          openLink: link,
          ...(canOpenFile ? { openFile: handleOpenFile } : {}),
          copyCode: copy,
        })),
        notice.value ? h('p', { class: 'muted', role: 'status' }, notice.value) : null,
      ])
    }
  },
})
</script>
