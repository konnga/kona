<script setup lang="ts">
import { t } from '../i18n'
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BScrollArea, BSpinner, BTextField } from '@buddy-ui/vue'
import { shortcutAria } from '../keyboard-shortcuts'
import { ArrowUpRight, ClipboardCheck, FolderOpen, GitCompare, Globe, ListTodo, Search, Terminal } from '@lucide/vue'
import FileEntryIcon from './FileEntryIcon.vue'
import type { FileSearch } from '../../../shared/files'
const props = defineProps<{ workspaceId: string | null; active: boolean; task: boolean }>()
const emit = defineEmits<{ open: [kind: string]; file: [path: string]; url: [url: string]; chooseProject: [] }>()
const query = ref(''), result = ref<FileSearch>({ paths: [], truncated: false }), loading = ref(false), error = ref('')
const field = ref<InstanceType<typeof BTextField>>()
const explicitURL = computed(() => /^(?:[a-z][a-z\d+.-]*:\/\/|localhost(?::|\/|$)|127\.\d+\.\d+\.\d+|\[::1\])/i.test(query.value.trim()))
const possibleURL = computed(() => explicitURL.value || /^[^\s/]+\.[a-z]{2,}(?::\d+)?(?:\/|$)/i.test(query.value.trim()))
const choices = computed(() => [
  { id: 'terminal', label: t('终端'), icon: Terminal },
  { id: 'files', label: t('文件'), icon: FolderOpen },
  { id: 'changes', label: t('变更'), icon: GitCompare },
  { id: 'browser', label: t('网页'), icon: Globe },
  { id: 'results', label: t('结果'), icon: ClipboardCheck },
  { id: 'task', label: t('任务'), icon: ListTodo },
].map(item => ({ ...item, unavailable: item.id === 'task' && !props.task ? t('当前会话未关联任务') : '' })))
let searchChain = Promise.resolve()
let sequence = 0, timer: ReturnType<typeof setTimeout> | undefined
watch([query, () => props.workspaceId, () => props.active], ([text, id, active]) => {
  const seq = ++sequence; clearTimeout(timer); loading.value = false; error.value = ''; result.value = { paths: [], truncated: false }
  if (!text.trim() || !id || !active || explicitURL.value) return
  loading.value = true
  timer = setTimeout(() => { searchChain = searchChain.then(async () => {
    if (seq !== sequence) return
    try { const value = await window.desktop!.searchFiles(id, text); if (seq === sequence) result.value = value }
    catch (cause) { if (seq === sequence) error.value = cause instanceof Error ? cause.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('搜索失败。') }
    finally { if (seq === sequence) loading.value = false }
  }) }, 180)
})
function submit() {
  if (loading.value || !query.value.trim()) return
  if (explicitURL.value) emit('url', query.value.trim())
  else if (result.value.paths[0]) emit('file', result.value.paths[0])
  else if (possibleURL.value) emit('url', query.value.trim())
}
onUnmounted(() => { sequence++; clearTimeout(timer) })
</script>
<template>
  <BScrollArea class="workspace-new-tab" :label="t('工作区新标签页')">
    <div class="workspace-launcher">
      <form class="workspace-search" @submit.prevent="submit"><Search aria-hidden="true" /><BTextField ref="field" v-model="query" :label="t('搜索文件或输入 URL')" hidden-label clearable :placeholder="t('搜索文件或输入 URL')" :aria-keyshortcuts="shortcutAria('searchFiles')" autocomplete="off" spellcheck="false" :maxlength="8192" /><BSpinner v-if="loading" size="sm" :label="t('搜索文件')" /></form>
      <BScrollArea v-if="query.trim()" :label="t('搜索结果')" class="workspace-search-results">
        <BButton v-for="path in result.paths" :key="path" variant="ghost" :title="path" @click="emit('file', path)"><FileEntryIcon :path="path" /><span>{{ path }}</span></BButton>
        <BButton v-if="possibleURL" variant="ghost" @click="emit('url', query.trim())"><Globe aria-hidden="true" /><span>{{ t('打开') }} {{ query.trim() }}</span><ArrowUpRight aria-hidden="true" /></BButton>
        <p v-if="error" role="alert">{{ error }}</p>
        <BButton v-else-if="!workspaceId && !possibleURL" variant="ghost" @click="emit('chooseProject')"><FolderOpen aria-hidden="true" />{{ t('选择项目文件夹') }}</BButton>
        <p v-else-if="!loading && !result.paths.length && !possibleURL" role="status">{{ t('未找到文件') }}</p>
        <p v-if="result.truncated" role="status">{{ t('仅显示部分结果，请输入更完整的路径。') }}</p>
      </BScrollArea>
      <template v-else>
        <div class="workspace-launcher-heading">{{ t('打开') }}</div>
        <div class="workspace-launcher-actions">
          <BButton v-for="choice in choices" :key="choice.id" variant="ghost" :disabled="!!choice.unavailable" :title="choice.unavailable || choice.label" @click="emit('open', choice.id)"><component :is="choice.icon" aria-hidden="true" /><span>{{ choice.label }}</span></BButton>
        </div>
      </template>
    </div>
  </BScrollArea>
</template>
