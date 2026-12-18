<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch } from 'vue'
import { BButton } from '@buddy-ui/vue'
import { changeFileTotals, type ChangeScope } from '../change-workspace'
import { parseUnifiedDiff } from '../diff-review'
import type { RecordedChangeFile } from '../turn-file-changes'
import ChangeWorkspaceLayout from './ChangeWorkspaceLayout.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'

const props = defineProps<{ files: RecordedChangeFile[]; refreshing?: boolean | undefined }>()
const treeOpen = defineModel<boolean>('treeOpen', { required: true })
const emit = defineEmits<{ scope: [scope: ChangeScope]; openFile: [path: string]; refresh: []; history: [] }>()
const path = ref('')
const totals = computed(() => props.files.length ? changeFileTotals(props.files) : undefined)
const file = computed(() => props.files.find(file => file.path === path.value))
const rows = computed(() => file.value?.patches.map(parseUnifiedDiff) ?? [])
watch(() => props.files, files => {
  if (!files.some(file => file.path === path.value)) path.value = files[0]?.path ?? ''
}, { immediate: true })
</script>

<template>
  <ChangeWorkspaceLayout v-model:tree-open="treeOpen" scope="turn" :files="files" :selected="path"
    :turn-available="!!files.length" :totals="totals" :refresh-disabled="refreshing"
    @scope="emit('scope', $event)" @select="path = $event" @open-file="emit('openFile', $event)" @refresh="emit('refresh')" @history="emit('history')">
    <template v-if="file">
      <header class="change-diff-heading">
        <BButton variant="ghost" size="sm" class="change-diff-name" :title="file.path" :disabled="file.status === 'D'" @click="emit('openFile', file.path)"><FileEntryIcon :path="file.path" /><span>{{ file.path }}</span></BButton>
      </header>
      <template v-for="(patch, index) in rows" :key="index">
        <p v-if="rows.length > 1" class="change-empty">{{ t('第') }} {{ index + 1 }} {{ t('次编辑') }}</p>
        <WorkspaceReviewDiff :rows="patch" :file-path="file.path" :selection="null" :reference-rows="[]" :reviewable="false" />
      </template>
    </template>
    <p v-else class="change-empty">{{ t('最近一轮没有完整的文件补丁记录。') }}</p>
  </ChangeWorkspaceLayout>
</template>
