<script setup lang="ts">
import { computed, ref, watch, onUnmounted } from 'vue'
import { BButton, BSelectButton, BSpinner } from '@buddy-ui/vue'
import type { GitComparison, GitRepository } from '../../../shared/git-history'
import type { WorkspaceContext } from '../../../shared/workspace'
import type { ChangeScope } from '../change-workspace'
import { conversationWorkspacePath } from '../conversation-workspace'
import { parseUnifiedDiff, unifiedDiffLineCounts } from '../diff-review'
import ChangeWorkspaceLayout from './ChangeWorkspaceLayout.vue'
import FileEntryIcon from './FileEntryIcon.vue'
import WorkspaceReviewDiff from './WorkspaceReviewDiff.vue'

const props = defineProps<{ session: WorkspaceContext; open: boolean; scope: 'commit' | 'branch'; turnAvailable: boolean }>()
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
  return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '无法读取比较结果。'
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
async function compare(value: string, seq: number) {
  const api = window.desktop, current = repo.value, id = props.session.id
  if (!api || !current?.head || !value) return
  let result: GitComparison
  if (props.scope === 'branch') {
    const branch = current.branches.find(option => option.ref === value)
    if (!branch) return
    result = await api.gitBranchComparison(id, branch.oid, current.head)
  } else {
    const commit = await api.gitCommitDetail(id, value)
    if (seq !== generation) return
    result = await api.gitComparison(id, commit.parents[0] ?? null, commit.oid)
  }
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
    if (props.scope === 'branch') {
      const branches = next.branches.filter(branch => branch.ref !== next.currentRef)
      options.value = branches.map(branch => ({ value: branch.ref, label: branch.name }))
    } else {
      const page = await window.desktop.gitLog(id, { ref: next.currentRef ?? 'HEAD', tip: next.head, revision: next.revision, offset: 0, search: '', path: '' })
      if (seq !== generation) return
      options.value = page.commits.map(commit => ({ value: commit.oid, label: `${commit.oid.slice(0, 8)} ${commit.subject || '无提交说明'}` }))
    }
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
  <ChangeWorkspaceLayout v-model:tree-open="treeOpen" :scope="scope" :files="comparison?.files ?? []" :selected="path" :turn-available="turnAvailable"
    :totals="comparison?.totals" :refresh-disabled="loading"
    @scope="emit('scope', $event)" @select="select" @open-file="openFile" @refresh="refresh" @history="emit('history')">
    <template #status>
      <div v-if="options.length" class="change-compare-selector">
        <BSelectButton :model-value="choice" :options="options" :label="scope === 'branch' ? '基准分支' : '选择提交'"
          size="sm" :disabled="loading" @update:model-value="changeChoice" />
      </div>
    </template>
    <p v-if="error" role="alert" class="change-empty inspection-error">{{ error }}</p>
    <BSpinner v-else-if="loading" label="读取版本比较" />
    <p v-else-if="!repo?.head" class="change-empty">当前仓库没有可比较的提交。</p>
    <p v-else-if="!options.length" class="change-empty">{{ scope === 'branch' ? '没有其他可比较的分支。' : '没有可比较的提交。' }}</p>
    <p v-else-if="!path" class="change-empty">所选版本没有文件变更。</p>
    <template v-else>
      <header class="change-diff-heading">
        <BButton size="sm" variant="ghost" class="change-diff-name" :title="path" :aria-label="`打开当前文件 ${path}`" :disabled="!editorPath(path) || selectedFile?.status === 'D'" @click="openFile(path)"><FileEntryIcon :path="path" /><span>{{ path }}</span></BButton>
        <template v-if="counts"><span class="git-additions">+{{ counts.additions }}</span><span class="git-deletions">−{{ counts.deletions }}</span></template>
      </header>
      <p v-if="fileError" role="alert" class="change-empty inspection-error">{{ fileError }}</p>
      <BSpinner v-else-if="reading" label="读取版本差异" />
      <WorkspaceReviewDiff v-else :rows="rows" :file-path="path" :selection="null" :reference-rows="[]" :reviewable="false" />
      <p v-if="truncated" class="change-empty">差异过长，已截断。</p>
    </template>
  </ChangeWorkspaceLayout>
</template>

<style scoped>
.change-compare-selector { padding: 5px 8px; border-bottom: 1px solid var(--au-line); }
.change-compare-selector > * { max-width: 100%; }
</style>
