<script setup lang="ts">
import { t } from '../i18n'
import ActionButton from './ActionButton.vue'
import { onBeforeUnmount, ref, watch } from 'vue'
import { Check, Copy, GitBranch, Quote } from '@lucide/vue'

const props = defineProps<{ text: string; editable?: boolean }>()
const emit = defineEmits<{ reference: [text: string]; edit: [text: string] }>()
const copied = ref(false), copying = ref(false), error = ref('')
let generation = 0
let reset: ReturnType<typeof setTimeout> | undefined
function clear() {
  generation++; copied.value = false; copying.value = false; error.value = ''
  clearTimeout(reset)
}
watch(() => props.text, clear)
onBeforeUnmount(clear)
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
    if (seq === generation) error.value = t('复制失败，请选择正文复制。')
  } finally { if (seq === generation) copying.value = false }
}
</script>
<template>
  <div class="message-actions" :data-active="copied || !!error || undefined" role="group" :aria-label="t('消息操作')">
    <ActionButton variant="ghost" size="sm" icon-only :label="t('复制此消息')" :hint="copied ? t('已复制') : t('复制消息')" :disabled="copying" @click="copy">
      <Check v-if="copied" aria-hidden="true" /><Copy v-else aria-hidden="true" />
    </ActionButton>
    <ActionButton variant="ghost" size="sm" icon-only :label="t('引用此消息')" :hint="text.length > 12000 ? t('消息过长，请选择需要的片段') : t('引用消息')" :disabled="text.length > 12000" @click="emit('reference', text)">
      <Quote aria-hidden="true" />
    </ActionButton>
    <ActionButton v-if="editable" variant="ghost" size="sm" icon-only :label="t('编辑并分叉重发')" :hint="t('编辑此消息并从此处分叉会话')" @click="emit('edit', text)">
      <GitBranch aria-hidden="true" />
    </ActionButton>
    <span v-if="copied" class="message-action-status" role="status">{{ t('消息已复制') }}</span>
    <span v-if="error" class="message-action-error" role="alert">{{ error }}</span>
  </div>
</template>
<style>
.message-actions { display: flex; align-items: center; gap: 2px; flex-wrap: wrap; margin-top: 6px; }
.message-actions > button { color: var(--au-text-secondary); }
.message-action-status { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.message-action-error { font-size: 12px; color: var(--au-danger); }
</style>
