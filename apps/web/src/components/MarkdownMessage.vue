<script lang="ts">
import { t } from '../i18n'
import { computed, defineComponent, getCurrentInstance, h, inject, ref, type PropType } from 'vue'
import { markdownBlockNodes, markdownBlocks, type MarkdownBlock, type MarkdownImageAttributes } from '../markdown'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import MarkdownCode from './MarkdownCode.vue'
import MarkdownInlineImage from './MarkdownInlineImage.vue'
import ConversationResource from './ConversationResource.vue'
import { conversationWorkspaceKey, isHtmlFile, resolveMarkdownFile, workspaceFileUrl, type ConversationFile } from '../conversation-workspace'
import { openBrowserKey } from '../browser-context'

const MarkdownBlockView = defineComponent({
  name: 'MarkdownBlockView',
  props: {
    block: { type: Object as PropType<MarkdownBlock>, required: true },
    streaming: { type: Boolean, default: false },
    cwd: { type: String, default: '' },
    sessionId: { type: String, default: '' },
    basePath: { type: String, default: '' },
    inlineImages: { type: Boolean, default: false },
    openLink: { type: Function as PropType<(url: string) => void>, required: true },
    openFile: { type: Function as PropType<(file: ConversationFile) => void>, default: undefined },
    copyCode: { type: Function as PropType<(text: string) => void>, required: true },
  },
  setup(props) {
    const workspace = inject(conversationWorkspaceKey, undefined)
    return () => markdownBlockNodes(props.block, props.openLink, text => h(BButton, { size: 'sm', variant: 'ghost', 'aria-label': t('复制代码'), onClick: () => props.copyCode(text) }, () => t('复制')), {
      streaming: props.streaming,
      table: table => h(BScrollArea, { class: 'markdown-table', label: t('表格'), orientation: 'horizontal' }, () => table),
      code: (text, language, streaming) => h(MarkdownCode, { text, language, streaming: !!streaming }),
      file: (url, children) => {
        const target = props.cwd ? resolveMarkdownFile(url, props.cwd, props.basePath || undefined) : null
        const handler = props.openFile ?? workspace?.value?.openFile
        return target && handler
          ? h(BButton, { variant: 'ghost', size: 'sm', class: 'markdown-file-link', title: target.path, onClick: () => handler(target) }, () => children)
          : h('span', [children])
      },
      image: (url, alt, attrs?: MarkdownImageAttributes) => {
        const target = props.cwd && props.sessionId ? resolveMarkdownFile(url, props.cwd, props.basePath || undefined) : null
        if (!target) return h('span', { class: 'markdown-image-label' }, alt)
        if (props.inlineImages) {
          return h(MarkdownInlineImage, {
            key: `${props.sessionId}:${target.path}`,
            sessionId: props.sessionId,
            path: target.path,
            alt,
            ...(attrs?.width ? { width: attrs.width } : {}),
            ...(attrs?.height ? { height: attrs.height } : {}),
            ...(attrs?.title ? { title: attrs.title } : {}),
          })
        }
        return h(ConversationResource, { key: url, sessionId: props.sessionId, path: target.path, name: alt })
      },
    })
  },
})

export default defineComponent({
  props: {
    text: { type: String, required: true },
    streaming: { type: Boolean, default: false },
    sessionId: { type: String, default: '' },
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
