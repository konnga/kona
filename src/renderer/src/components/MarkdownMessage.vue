<script lang="ts">
import { computed, defineComponent, h, inject, ref, type PropType } from 'vue'
import { markdownBlockNodes, markdownBlocks, type MarkdownBlock } from '../markdown'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import MarkdownCode from './MarkdownCode.vue'
import ConversationResource from './ConversationResource.vue'
import { conversationFile, conversationWorkspaceKey } from '../conversation-workspace'
import { openBrowserKey } from '../browser-context'

const MarkdownBlockView = defineComponent({
  name: 'MarkdownBlockView',
  props: {
    block: { type: Object as PropType<MarkdownBlock>, required: true },
    streaming: { type: Boolean, default: false },
    cwd: { type: String, default: '' },
    sessionId: { type: String, default: '' },
    openLink: { type: Function as PropType<(url: string) => void>, required: true },
    copyCode: { type: Function as PropType<(text: string) => void>, required: true },
  },
  setup(props) {
    const workspace = inject(conversationWorkspaceKey, undefined)
    return () => markdownBlockNodes(props.block, props.openLink, text => h(BButton, { size: 'sm', variant: 'ghost', 'aria-label': '复制代码', onClick: () => props.copyCode(text) }, () => '复制'), {
      streaming: props.streaming,
      table: table => h(BScrollArea, { class: 'markdown-table', label: '表格', orientation: 'horizontal' }, () => table),
      code: (text, language, streaming) => h(MarkdownCode, { text, language, streaming: !!streaming }),
      file: (url, children) => { const target = props.cwd ? conversationFile(url, props.cwd) : null; return target ? h(BButton, { variant: 'ghost', size: 'sm', class: 'markdown-file-link', title: target.path, onClick: () => workspace?.value?.openFile(target) }, () => children) : h('span', [children]) },
      image: (url, alt) => { const target = props.cwd && props.sessionId ? conversationFile(url, props.cwd) : null; return target ? h(ConversationResource, { key: url, sessionId: props.sessionId, path: target.path, name: alt }) : h('span', { class: 'markdown-image-label' }, alt) },
    })
  },
})

export default defineComponent({
  props: { text: { type: String, required: true }, streaming: { type: Boolean, default: false } },
  setup(props) {
    const notice = ref('')
    const workspace = inject(conversationWorkspaceKey, undefined)
    const openBrowser = inject(openBrowserKey, undefined)
    async function link(url: string) { try { if (openBrowser) await openBrowser(url); else await window.desktop?.openExternal(url) } catch { notice.value = '无法打开链接。' } }
    async function copy(text: string) { try { await navigator.clipboard.writeText(text); notice.value = '代码已复制。' } catch { notice.value = '复制失败，请选择代码手动复制。' } }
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
    return () => {
      const list = blocks.value
      const cwd = workspace?.value?.cwd ?? ''
      const sessionId = workspace?.value?.sessionId ?? ''
      return h('div', { class: 'markdown-message' }, [
        ...list.map((block, index) => h(MarkdownBlockView, {
          key: index,
          block,
          streaming: props.streaming && index === list.length - 1,
          cwd,
          sessionId,
          openLink: link,
          copyCode: copy,
        })),
        notice.value ? h('p', { class: 'muted', role: 'status' }, notice.value) : null,
      ])
    }
  },
})
</script>
