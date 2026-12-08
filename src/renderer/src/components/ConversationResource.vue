<script setup lang="ts">
import { ref, watch } from 'vue'
import { BButton, BSpinner } from '@buddy-ui/vue'
import { File, Image } from '@lucide/vue'
import type { FilePreview } from '../../../shared/files'
const props = defineProps<{ sessionId: string; name: string; attachmentId?: string; path?: string }>()
const preview = ref<FilePreview>(), error = ref(''), loading = ref(false), expanded = ref(false)
let generation = 0
watch(() => [props.sessionId, props.attachmentId, props.path], () => { generation++; preview.value = undefined; error.value = ''; loading.value = false; expanded.value = false })
async function show() {
  expanded.value = !expanded.value
  if (!expanded.value || preview.value || loading.value) return
  const request = ++generation; loading.value = true; error.value = ''
  try {
    if (!window.desktop) throw new Error('请在桌面应用中查看附件。')
    const result = props.attachmentId ? await window.desktop.readAttachment(props.sessionId, props.attachmentId) : await window.desktop.readWorkspaceFile(props.sessionId, props.path!)
    if (request === generation) preview.value = result
  } catch (cause) { if (request === generation) error.value = cause instanceof Error ? cause.message : '无法读取附件。' }
  finally { if (request === generation) loading.value = false }
}
</script>
<template>
  <span class="conversation-resource">
    <BButton size="sm" variant="ghost" :aria-expanded="expanded" :aria-label="`预览${attachmentId ? '附件' : '图片'} ${name}`" @click="show"><File v-if="attachmentId" aria-hidden="true" /><Image v-else aria-hidden="true" />{{ name }}</BButton>
    <span v-if="expanded" class="conversation-resource-preview">
      <BSpinner v-if="loading" label="正在读取附件" size="sm" />
      <span v-else-if="error" role="alert">{{ error }}</span>
      <img v-else-if="preview?.kind === 'image'" :src="`data:${preview.mime};base64,${preview.data}`" :alt="name" />
      <pre v-else-if="preview?.kind === 'text'">{{ preview.text }}</pre>
      <span v-else-if="preview?.kind === 'unsupported'">{{ preview.reason }}</span>
    </span>
  </span>
</template>
