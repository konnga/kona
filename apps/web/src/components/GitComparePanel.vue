<script setup lang="ts">
import { t } from '../i18n'
import { computed, ref, watch, onUnmounted } from 'vue'
import { BButton, BSelectButton } from '@buddy-ui/vue'
import type { GitComparison, GitRepository } from '@kona/shared/git-history'
import type { WorkspaceContext } from '@kona/shared/workspace'
import type { ChangeScope } from '../change-workspace'
import { conversationWorkspacePath } from '../conversation-workspace'
import { splitSourceLines } from '@kona/editor/diff-highlight'
import { parseUnifiedDiff, unifiedDiffLineCounts } from '../diff-review'
import ChangeDiffSkeleton from './ChangeDiffSkeleton.vue'
import ChangeWorkspaceLayout from './ChangeWorkspaceLayout.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'

const props = defineProps<{ session: WorkspaceContext; open: boolean; scope: 'branch'; turnAvailable: boolean }>()
const treeOpen = defineModel<boolean>('treeOpen', { required: true })
const emit = defineEmits<{ scope: [scope: ChangeScope]; openFile: [path: string]; history: [] }>()
const repo = ref<GitRepository | null>(null), comparison = ref<GitComparison | null>(null)
const options = ref<{ value: string; label: string }[]>([]), choice = ref('')
const path = ref(''), patch = ref(''), loading = ref(false), reading = ref(false), truncated = ref(false)
const error = ref(''), fileError = ref('')
const rows = computed(() => parseUnifiedDiff(patch.value))
const counts = computed(() => truncated.value ? undefined : unifiedDiffLineCounts(patch.value))
const selectedFile = computed(() => comparison.value?.files.find(file => file.path === path.value))
let generation = 0, fileGeneration = 0

function resetFile() {
  fileGeneration++
  path.value = ''; patch.value = ''; reading.value = false; fileError.value = ''; truncated.value = false
}
function editorPath(file: string) {
  return repo.value ? conversationWorkspacePath(`${repo.value.root}/${file}`, props.session.cwd) : null
}
function openFile(file: string) {
  const target = editorPath(file)
  if (target) emit('openFile', target)
}
function errorMessage(value: unknown) {
  return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('无法读取比较结果。')
}
async function select(file: string) {
  const base = comparison.value, id = props.session.id
  if (!window.desktop || !base?.files.some(option => option.path === file)) return
  const seq = ++fileGeneration
  path.value = file; patch.value = ''; reading.value = true; fileError.value = ''; truncated.value = false
  try {
    const result = await window.desktop.gitHistoryPatch(id, base.from, base.to, file)
    if (seq === fileGeneration) { patch.value = result.patch; truncated.value = result.truncated }
  } catch (cause) { if (seq === fileGeneration) fileError.value = errorMessage(cause) }
  finally { if (seq === fileGeneration) reading.value = false }
}
async function loadBranchContext(): Promise<string[] | null> {
  const base = comparison.value, id = props.session.id, filePath = path.value
  if (!window.desktop || !base || !filePath) return null
  const entry = base.files.find(item => item.path === filePath)
  const targetOid = entry?.status === 'D' ? base.from : base.to
  if (!targetOid) return null
  const file = await window.desktop.gitHistoryFile(id, targetOid, filePath)
  if (file.binary || file.truncated) return null
  return splitSourceLines(file.text)
}
async function compare(value: string, seq: number) {
  const api = window.desktop, current = repo.value, id = props.session.id
  if (!api || !current?.head || !value) return
  const branch = current.branches.find(option => option.ref === value)
  if (!branch) return
  const result = await api.gitBranchComparison(id, branch.oid, current.head)
  if (seq !== generation) return
  comparison.value = result
  if (result.files[0]) void select(result.files[0].path)
}
async function changeChoice(value: string) {
  if (!options.value.some(option => option.value === value)) return
  const seq = ++generation
  choice.value = value; comparison.value = null; resetFile(); loading.value = true; error.value = ''
  try { await compare(value, seq) }
  catch (cause) { if (seq === generation) error.value = errorMessage(cause) }
  finally { if (seq === generation) loading.value = false }
}
async function refresh() {
  if (!window.desktop) return
  const seq = ++generation, id = props.session.id, previous = choice.value
  resetFile(); comparison.value = null; repo.value = null; options.value = []; loading.value = true; error.value = ''
  try {
    const next = await window.desktop.gitRepository(id)
    if (seq !== generation) return
    repo.value = next
    if (!next.head) return
    const branches = next.branches.filter(branch => branch.ref !== next.currentRef)
    options.value = branches.map(branch => ({ value: branch.ref, label: branch.name }))
    choice.value = options.value.some(option => option.value === previous) ? previous : options.value[0]?.value ?? ''
    await compare(choice.value, seq)
  } catch (cause) { if (seq === generation) error.value = errorMessage(cause) }
  finally { if (seq === generation) loading.value = false }
}
watch([() => props.open, () => props.session.id, () => props.scope], ([open, id, scope], [_oldOpen, oldId, oldScope]) => {
  generation++; resetFile(); loading.value = false
  if (id !== oldId || scope !== oldScope) choice.value = ''
  if (open) void refresh()
}, { immediate: true })
onUnmounted(() => { generation++; fileGeneration++ })
</script>

<template>
  <ChangeWorkspaceLayout v-model:tree-open="treeOpen" :scope="scope" :files="comparison?.files ?? []" :selected="path" :loading="loading" :turn-available="turnAvailable"
    :totals="comparison?.totals" :refresh-disabled="loading"
    @scope="emit('scope', $event)" @select="select" @open-file="openFile" @refresh="refresh">
    <template #status>
      <div v-if="options.length" class="change-compare-selector">
        <BSelectButton :model-value="choice" :options="options" :label="t('基准分支')"
          size="sm" :disabled="loading" @update:model-value="changeChoice" />
      </div>
    </template>
    <p v-if="error" role="alert" class="change-empty inspection-error">{{ error }}</p>
    <ChangeDiffSkeleton v-else-if="loading" variant="panel" :label="t('读取版本比较')" />
    <p v-else-if="!repo?.head" class="change-empty">{{ t('当前仓库没有可比较的提交。') }}</p>
    <p v-else-if="!options.length" class="change-empty">{{ t('没有其他可比较的分支。') }}</p>
    <p v-else-if="!path" class="change-empty">{{ t('所选版本没有文件变更。') }}</p>
    <template v-else>
      <header class="change-diff-heading">
        <BButton size="sm" variant="ghost" class="change-diff-name" :title="path" :aria-label="t('打开当前文件 {0}', { 0: path })" :disabled="!editorPath(path) || selectedFile?.status === 'D'" @click="openFile(path)"><FileEntryIcon :path="path" /><span>{{ path }}</span></BButton>
        <template v-if="counts"><span class="git-additions">+{{ counts.additions }}</span><span class="git-deletions">−{{ counts.deletions }}</span></template>
      </header>
      <p v-if="fileError" role="alert" class="change-empty inspection-error">{{ fileError }}</p>
      <ChangeDiffSkeleton v-else-if="reading" variant="diff" :label="t('读取版本差异')" />
      <WorkspaceReviewDiff v-else :rows="rows" :file-path="path" :selection="null" :reference-rows="[]" :reviewable="false" :load-context="loadBranchContext" />
      <p v-if="truncated" class="change-empty">{{ t('差异过长，已截断。') }}</p>
    </template>
  </ChangeWorkspaceLayout>
</template>

<style scoped>
.change-compare-selector { padding: 5px 8px; border-bottom: 1px solid var(--au-line); }
.change-compare-selector > * { max-width: 100%; }
</style>
