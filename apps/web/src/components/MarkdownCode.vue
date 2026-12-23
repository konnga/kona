<script setup lang="ts">
import { t } from '../i18n'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { BButton, BScrollArea } from '@buddy-ui/vue'
import { Check, Copy } from '@lucide/vue'
import { codePreview, ensureCodeLanguage, highlightCode } from '@kona/editor/code-highlight'
import { formatCodeLanguage } from '@kona/editor/code-language'

const props = withDefaults(defineProps<{ text: string; language: string; streaming?: boolean }>(), { streaming: false })
const expanded = ref(false), copied = ref(false), copying = ref(false), error = ref(''), languageTick = ref(0)
let generation = 0, languageGeneration = 0
let reset: ReturnType<typeof setTimeout> | undefined
function clearCopyState() {
  generation++; copied.value = false; copying.value = false; error.value = ''
  clearTimeout(reset)
}
watch(() => props.text, () => { if (copied.value || error.value) clearCopyState() })
onBeforeUnmount(() => { languageGeneration++; clearCopyState() })

const languageLabel = computed(() => formatCodeLanguage(props.language))
const preview = computed(() => codePreview(props.text))
const folded = computed(() => preview.value.length < props.text.length)
const displayed = computed(() => folded.value && !expanded.value ? preview.value : props.text)
const lineCount = computed(() => props.text.split('\n').length)
watch(() => [props.streaming, props.language, displayed.value] as const, ([streaming, language, text]) => {
  if (streaming) return
  const seq = ++languageGeneration
  void ensureCodeLanguage(text, language).then(loaded => {
    if (loaded && seq === languageGeneration) languageTick.value++
  })
}, { immediate: true })
const parts = computed(() => {
  void languageTick.value
  return props.streaming ? [{ text: displayed.value }] : highlightCode(displayed.value, props.language)
})

async function copy() {
  if (copying.value) return
  const seq = ++generation, text = props.text
  copying.value = true; error.value = ''; copied.value = false; clearTimeout(reset)
  try {
    await navigator.clipboard.writeText(text)
    if (seq !== generation) return
    copied.value = true
    reset = setTimeout(() => { copied.value = false }, 2000)
  } catch {
    if (seq === generation) error.value = t('复制失败，请手动选择代码。')
  } finally {
    if (seq === generation) copying.value = false
  }
}
</script>
<template>
  <div class="markdown-code">
    <div class="markdown-code-heading">
      <span class="markdown-code-lang">{{ languageLabel }}</span>
      <BButton size="sm" variant="ghost" class="markdown-code-copy" :aria-label="t('复制代码')" :disabled="copying" @click="copy">
        <Check v-if="copied" aria-hidden="true" /><Copy v-else aria-hidden="true" />
        <span>{{ copied ? t('已复制') : t('复制') }}</span>
      </BButton>
    </div>
    <BScrollArea :label="t('代码块')" orientation="horizontal"><pre><code><template v-for="(part, index) in parts" :key="index"><span v-if="part.class" :class="part.class">{{ part.text }}</span><template v-else>{{ part.text }}</template></template></code></pre></BScrollArea>
    <BButton v-if="folded" size="sm" variant="ghost" class="markdown-code-expand" :aria-expanded="expanded" @click="expanded = !expanded">{{ expanded ? t('收起代码') : t('展开完整代码（{0} 行）', { 0: lineCount }) }}</BButton>
    <span v-if="copied" class="markdown-copy-status" role="status">{{ t('代码已复制。') }}</span>
    <span v-if="error" class="markdown-copy-error" role="alert">{{ error }}</span>
  </div>
</template>
