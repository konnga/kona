<script setup lang="ts">
import { computed, ref } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { codePreview, highlightCode } from '../code-highlight'
const props = defineProps<{ text: string; language: string }>()
const expanded = ref(false), notice = ref('')
const preview = computed(() => codePreview(props.text))
const folded = computed(() => preview.value.length < props.text.length)
const parts = computed(() => highlightCode(folded.value && !expanded.value ? preview.value : props.text, props.language))
async function copy() { try { await navigator.clipboard.writeText(props.text); notice.value = '代码已复制。' } catch { notice.value = '复制失败，请手动选择代码。' } }
</script>
<template>
  <div class="markdown-code">
    <div class="markdown-code-heading"><span>{{ language.slice(0, 60) }}</span><BButton size="sm" variant="ghost" aria-label="复制代码" @click="copy">复制</BButton></div>
    <BScrollArea label="代码块" orientation="horizontal"><pre><code><template v-for="(part, index) in parts" :key="index"><span v-if="part.class" :class="part.class">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></code></pre></BScrollArea>
    <BButton v-if="folded" size="sm" variant="ghost" class="markdown-code-expand" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? '收起代码' : `展开完整代码（${text.split('\n').length} 行）` }}</BButton>
    <span v-if="notice" class="markdown-copy-notice" role="status">{{ notice }}</span>
  </div>
</template>
