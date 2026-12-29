<script setup lang="ts">
import { BButton, BTextArea } from '@buddy-ui/vue'
import { ref, watch } from 'vue'
import { reviewLocation, type DiffSelection } from '../diff-review'
import { t } from '../i18n'

const props = defineProps<{ selection: DiffSelection }>()
const text = defineModel<string>({ required: true })
const emit = defineEmits<{ cancel: []; add: [] }>()
const form = ref<HTMLFormElement>()
watch([form, () => props.selection], ([element], _, onCleanup) => {
  if (!element) return
  element.querySelector('textarea')?.focus({ preventScroll: true })
  const frame = requestAnimationFrame(() => element.scrollIntoView({ block: 'nearest', inline: 'nearest' }))
  onCleanup(() => cancelAnimationFrame(frame))
}, { flush: 'post' })

function keydown(event: KeyboardEvent) {
  if (event.isComposing) return
  if (event.key === 'Escape') emit('cancel')
  else if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) emit('add')
  else return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <form ref="form" class="git-inline-comment" @submit.prevent="emit('add')" @keydown="keydown">
    <BTextArea v-model="text" :label="t('修改建议')" hidden-label :placeholder="t('写下修改建议…')" :maxlength="4000" :rows="2" auto-resize :max-rows="6" />
    <div class="git-comment-actions">
      <span>{{ reviewLocation(selection) }}</span>
      <BButton size="sm" type="button" variant="ghost" @click="emit('cancel')">{{ t('取消') }}</BButton>
      <BButton size="sm" type="submit" variant="primary" :disabled="!text.trim()">{{ t('加入反馈草稿{0}', { 0: '' }) }}</BButton>
    </div>
  </form>
</template>

<style scoped>
.git-inline-comment {
  display: grid;
  scroll-margin-block: 60px 8px;
  gap: 8px;
  padding: 10px 12px;
  background: var(--au-surface);
  font: 12px/1.5 var(--au-font);
  white-space: normal;
}
.git-comment-actions { display: flex; align-items: center; flex-wrap: wrap; justify-content: flex-end; gap: 6px; }
.git-comment-actions :deep(.au-button) { min-height: 28px; padding: 3px 8px; font-size: 12px; }
.git-comment-actions span { margin-right: auto; color: var(--au-text-secondary); }
</style>
