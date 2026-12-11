<script lang="ts">
import { defineComponent, h, inject, ref } from 'vue'
import { markdownNodes } from '../markdown'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import MarkdownCode from './MarkdownCode.vue'
import ConversationResource from './ConversationResource.vue'
import { conversationFile, conversationWorkspaceKey } from '../conversation-workspace'
import { openBrowserKey } from '../browser-context'
export default defineComponent({
  props: { text: { type: String, required: true } },
  setup(props) {
    const notice = ref('')
    const workspace = inject(conversationWorkspaceKey, undefined)
    const openBrowser = inject(openBrowserKey, undefined)
    async function link(url: string) { try { if (openBrowser) await openBrowser(url); else await window.desktop?.openExternal(url) } catch { notice.value = '无法打开链接。' } }
    async function copy(text: string) { try { await navigator.clipboard.writeText(text); notice.value = '代码已复制。' } catch { notice.value = '复制失败，请选择代码手动复制。' } }
    return () => h('div', { class: 'markdown-message' }, [...markdownNodes(props.text, link, text => h(BButton, { size: 'sm', variant: 'ghost', 'aria-label': '复制代码', onClick: () => copy(text) }, () => '复制'), {
      table: table => h(BScrollArea, { class: 'markdown-table', label: '表格', orientation: 'horizontal' }, () => table),
      code: (text, language) => h(MarkdownCode, { text, language }),
      file: (url, children) => { const target = workspace?.value && conversationFile(url, workspace?.value.cwd); return target ? h(BButton, { variant: 'ghost', size: 'sm', class: 'markdown-file-link', title: target.path, onClick: () => workspace?.value?.openFile(target) }, () => children) : h('span', [children]) },
      image: (url, alt) => { const target = workspace?.value && conversationFile(url, workspace?.value.cwd); return target ? h(ConversationResource, { key: url, sessionId: workspace?.value!.sessionId, path: target.path, name: alt }) : h('span', { class: 'markdown-image-label' }, alt) },
    }), notice.value ? h('p', { class: 'muted', role: 'status' }, notice.value) : null])
  },
})
</script>
