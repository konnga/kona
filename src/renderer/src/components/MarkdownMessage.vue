<script lang="ts">
import { defineComponent, h, ref } from 'vue'
import { markdownNodes } from '../markdown'
import { BButton } from '@buddy-ui/vue'
export default defineComponent({
  props: { text: { type: String, required: true } },
  setup(props) {
    const notice = ref('')
    async function link(url: string) { try { await window.desktop?.openExternal(url) } catch { notice.value = '无法打开链接。' } }
    async function copy(text: string) { try { await navigator.clipboard.writeText(text); notice.value = '代码已复制。' } catch { notice.value = '复制失败，请选择代码手动复制。' } }
    return () => h('div', { class: 'markdown-message' }, [...markdownNodes(props.text, link, text => h(BButton, { size: 'sm', variant: 'ghost', 'aria-label': '复制代码', onClick: () => copy(text) }, () => '复制')), notice.value ? h('p', { class: 'muted', role: 'status' }, notice.value) : null])
  },
})
</script>
