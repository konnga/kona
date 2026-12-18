<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
const props = defineProps<{ text: string }>()
const expanded = ref(false), copyLabel = ref(t('复制差异'))
const lines = computed(() => props.text.split('\n'))
const visible = computed(() => expanded.value ? lines.value : lines.value.slice(0, 16))
function kind(line: string) { return line.startsWith('@@') ? 'hunk' : line.startsWith('+') && !line.startsWith('+++') ? 'add' : line.startsWith('-') && !line.startsWith('---') ? 'delete' : 'context' }
async function copy() {
  try { await navigator.clipboard.writeText(props.text); copyLabel.value = t('已复制') }
  catch { copyLabel.value = t('复制失败，重试') }
}
</script>
<template>
  <div class="native-diff">
    <div class="native-diff-toolbar"><span>{{ t('执行时差异') }}</span><BButton variant="ghost" size="sm" @click="copy">{{ copyLabel }}</BButton></div>
    <BScrollArea :label="t('执行时差异内容')" orientation="both" :style="{ height: `${Math.min(420, visible.length * 20 + 16)}px` }"><pre><code><span v-for="(line, index) in visible" :key="index" :data-change="kind(line)">{{ line || ' ' }}</span></code></pre></BScrollArea>
    <BButton v-if="lines.length > 16" variant="ghost" size="sm" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? t('收起差异') : t('展开完整差异（{0} 行）', { 0: lines.length }) }}</BButton>
  </div>
</template>
<style scoped>
.native-diff { border: 1px solid var(--au-line); border-radius: var(--au-radius-md, 10px); overflow: hidden; }
.native-diff-toolbar { display: flex; align-items: center; justify-content: space-between; padding: 4px 10px; font-size: 12px; color: var(--au-text-secondary); background: var(--au-bg); }
.native-diff pre { margin: 0; padding-block: 8px; font-size: 12px; line-height: 20px; tab-size: 2; }
.native-diff code { display: block; width: max-content; min-width: 100%; }
.native-diff code > span { display: block; min-height: 20px; min-width: 100%; padding-inline: 10px; }
.native-diff [data-change='add'] { color: var(--au-success-text); background: color-mix(in srgb, var(--au-success-text) 8%, transparent); }
.native-diff [data-change='delete'] { color: var(--au-danger); background: color-mix(in srgb, var(--au-danger) 8%, transparent); }
.native-diff [data-change='hunk'] { color: var(--au-text-secondary); background: var(--au-bg); }
</style>
