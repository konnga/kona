<script setup lang="ts">
import { t, intlLocale } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton, BSheet, BSpinner } from '@buddy-ui/vue'
import type { ArtifactFilePreview } from '../../../shared/run-results'
import MarkdownMessage from './MarkdownMessage.vue'

const props = defineProps<{ open: boolean; sessionId: string; runId: string; path: string; recordedAt?: number | null; taskId?: string; receiptId?: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; currentFile: [path: string] }>()
const preview = ref<ArtifactFilePreview | null>(null), loading = ref(false), saving = ref(false), error = ref(''), markdown = ref(true), saved = ref(false)
const isMarkdown = computed(() => /\.(md|markdown)$/i.test(props.path))
let generation = 0
watch([() => props.open, () => props.sessionId, () => props.runId, () => props.path, () => props.taskId, () => props.receiptId], async ([open]) => {
  const seq = ++generation; preview.value = null; error.value = ''; loading.value = false; saved.value = false
  if (!open || !props.path) return
  loading.value = true; markdown.value = true
  try {
    if (!window.desktop) throw new Error(t('请在桌面应用中查看文件快照。'))
    const file = props.taskId && props.receiptId ? await window.desktop.taskArtifact(props.taskId, props.receiptId, props.path) : await window.desktop.runArtifact(props.sessionId, props.runId, props.path)
    if (seq === generation) preview.value = file
  } catch (cause) { if (seq === generation) error.value = cause instanceof Error ? cause.message : t('文件快照读取失败。') }
  finally { if (seq === generation) loading.value = false }
}, { immediate: true })
async function save() {
  if (!window.desktop || saving.value) return
  saving.value = true; error.value = ''
  const seq = generation
  try { const result = props.taskId && props.receiptId ? await window.desktop.saveTaskArtifact(props.taskId, props.receiptId, props.path) : await window.desktop.saveRunArtifact(props.sessionId, props.runId, props.path); if (seq === generation) saved.value = result }
  catch (cause) { if (seq === generation) error.value = cause instanceof Error ? cause.message : t('保存失败。') }
  finally { saving.value = false }
}
</script>
<template>
  <BSheet :open="open" :title="t('文件快照：{0}', { 0: path })" description="" side="right" @update:open="emit('update:open', $event)">
    <p v-if="error" role="alert" class="inspection-error">{{ error }}</p>
    <BSpinner v-if="loading" :label="t('读取文件快照')" />
    <p v-if="saved" role="status">{{ t('副本已保存。') }}</p>
    <p v-if="preview?.origin === 'current'" class="muted">{{ t('未保留内容副本；当前文件与验收记录的版本一致。') }}</p>
    <div v-if="preview" class="run-artifact-preview">
      <div class="run-artifact-toolbar"><time v-if="recordedAt">{{ new Date(recordedAt).toLocaleString(intlLocale()) }}</time><span>{{ preview.size }} B</span><BButton v-if="preview.kind === 'text' && isMarkdown" size="sm" variant="ghost" @click="markdown = !markdown">{{ markdown ? t('查看源码') : t('预览 Markdown') }}</BButton></div>
      <img v-if="preview.kind === 'image'" :src="`data:${preview.mime};base64,${preview.data}`" :alt="path" />
      <MarkdownMessage v-else-if="preview.kind === 'text' && isMarkdown && markdown" :text="preview.text" />
      <pre v-else-if="preview.kind === 'text'">{{ preview.text }}</pre>
      <p v-else class="muted">{{ preview.reason }}</p>
    </div>
    <template #footer><BButton :disabled="!preview || loading || saving" @click="save">{{ t('保存副本') }}</BButton><BButton :disabled="saving" @click="emit('currentFile', path); emit('update:open', false)">{{ t('查看当前文件') }}</BButton></template>
  </BSheet>
</template>
<style>
.run-artifact-preview { min-width: 0; }
.run-artifact-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 12px; color: var(--au-text-secondary); font-size: 12px; margin-bottom: 16px; }
.run-artifact-preview pre { white-space: pre-wrap; overflow-wrap: anywhere; font-family: var(--au-font-mono); font-size: 13px; line-height: 1.7; }
.run-artifact-preview img { max-width: 100%; height: auto; }
</style>
