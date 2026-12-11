<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { BButton, BDisclosureGroup, BScrollArea, BSheet, BSpinner } from '@buddy-ui/vue'
import type { WorkspaceContext } from '../../../shared/workspace'
import type { GitOperationAction, GitOperationPlan, GitOperationResult } from '../../../shared/git-operations'
import { workspaceDirtyFiles } from '../file-drafts'
const props = defineProps<{ open: boolean; session: WorkspaceContext; sessions: WorkspaceContext[]; action: GitOperationAction; revision: string; disabled: boolean }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; busy: [value: boolean]; finished: [result: GitOperationResult] }>()
const plan = ref<GitOperationPlan | null>(null), result = ref<GitOperationResult | null>(null), error = ref(''), loading = ref(false), writing = ref(false), messageOpen = ref(false)
const planOwner = ref('')
const label = ref('')
const recoveryOpen = ref(false), commitsOpen = ref(false)
const title = computed(() => `${props.action === 'continue' ? '继续' : '中止'}${label.value || ' Git 操作'}`)
const unsaved = computed(() => workspaceDirtyFiles(plan.value?.root ?? props.session.cwd, props.sessions))
const cannotApply = computed(() => props.disabled || writing.value || loading.value || !plan.value || !!plan.value.blocked || !!unsaved.value.length)
let generation = 0
let opener: HTMLElement | null = null
function returnFocus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Git 操作失败。' }
async function discard(value: GitOperationPlan | null, id = planOwner.value) { if (value) await window.desktop!.discardGitOperation(id, value.id).catch(() => {}) }
async function prepare(fresh = false) {
  if (writing.value) return
  const seq = ++generation, id = props.session.id, action = props.action, previous = plan.value
  plan.value = null; error.value = ''; loading.value = true; messageOpen.value = false; commitsOpen.value = false
  await discard(previous)
  try {
    const revision = fresh ? (await window.desktop!.gitState(id)).revision : props.revision
    const value = await window.desktop!.prepareGitOperation(id, action, revision)
    if (seq !== generation) { await discard(value, id); return }
    plan.value = value; planOwner.value = id; label.value = value.label
  } catch (value) { if (seq === generation) error.value = failure(value) }
  finally { if (seq === generation) loading.value = false }
}
function close() {
  if (writing.value) return
  const value = plan.value, id = planOwner.value
  generation++; plan.value = null; loading.value = false; void discard(value, id); emit('update:open', false)
}
async function apply() {
  const value = plan.value, id = props.session.id, seq = generation
  if (!value || cannotApply.value) return
  writing.value = true; plan.value = null; error.value = ''; emit('busy', true)
  try {
    const outcome = await window.desktop!.applyGitOperation(id, value.id)
    if (seq === generation) result.value = outcome
    emit('finished', outcome)
  } catch (cause) { if (seq === generation) error.value = failure(cause) }
  finally { writing.value = false; emit('busy', false) }
}
watch([() => props.open, () => props.session.id, () => props.action], () => {
  generation++
  if (writing.value) { result.value = null; return }
  const previous = plan.value; plan.value = null; result.value = null; error.value = ''; loading.value = false; label.value = ''; recoveryOpen.value = false; commitsOpen.value = false
  void discard(previous)
  if (props.open) { opener = document.activeElement instanceof HTMLElement ? document.activeElement : null; void prepare() }
}, { immediate: true })
onUnmounted(() => { generation++; void discard(plan.value) })
</script>
<template>
  <BSheet :open="open" :title="title" description="" side="right" class="git-operation-panel" @update:open="!$event && close()" @close-auto-focus="returnFocus">
    <div class="git-operation-content">
      <BSpinner v-if="loading || writing" :label="writing ? '执行 Git 操作' : '检查 Git 操作'" />
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <template v-if="result">
        <p role="status">{{ result.message }}</p>
        <p><strong>{{ result.branch }}</strong><code v-if="result.head">{{ result.head }}</code></p>
        <BScrollArea v-if="result.conflicts.length" label="新的冲突文件" class="git-operation-files"><code v-for="path in result.conflicts" :key="path">{{ path }}</code></BScrollArea>
        <BDisclosureGroup v-model:open="recoveryOpen" label="本次恢复副本"><code class="git-recovery-path">{{ result.recoveryPath }}</code><p class="muted">保存操作前的文件、暂存内容及 Git 元数据，供手动恢复；不会自动还原。</p></BDisclosureGroup>
      </template>
      <template v-else-if="plan">
        <p><code>{{ plan.root }}</code></p>
        <div class="git-operation-target"><span>{{ plan.fromRef?.replace('refs/heads/', '') || '分离 HEAD' }}</span><code>{{ plan.fromOid }}</code><template v-if="action === 'abort'"><span>还原到 {{ plan.targetRef?.replace('refs/heads/', '') || '分离 HEAD' }}</span><code>{{ plan.targetOid }}</code></template></div>
        <p v-if="action === 'continue'">提交当前暂存内容并继续原生 Git 操作；可能进入下一处冲突。沿用仓库提交说明、钩子和签名。</p>
        <p v-else>中止会还原文件与暂存区，已编辑的冲突结果可能被移除。执行前保存本地恢复副本。</p>
        <p v-if="plan.blocked" class="inspection-error" role="alert">{{ plan.blocked }}</p>
        <p v-if="unsaved.length" class="inspection-error" role="alert">有 {{ unsaved.length }} 个未保存草稿，请先保存或放弃。</p>
        <BScrollArea v-if="plan.files.length" label="操作涉及的文件" class="git-operation-files"><div v-for="file in plan.files" :key="file.path"><code>{{ file.path }}</code><span>{{ file.conflict ? '冲突' : file.index !== ' ' ? '已暂存' : file.worktree !== ' ' ? '未暂存' : action === 'abort' ? '还原' : '后续提交' }}</span></div></BScrollArea>
        <BDisclosureGroup v-if="plan.commits.length" v-model:open="commitsOpen" label="涉及的提交"><div v-for="commit in plan.commits" :key="commit.oid" class="git-operation-commit"><code>{{ commit.oid.slice(0, 12) }}</code><span>{{ commit.subject }}</span></div></BDisclosureGroup>
        <BDisclosureGroup v-if="plan.message && action === 'continue'" v-model:open="messageOpen" label="原生提交说明"><pre class="git-operation-message">{{ plan.message }}</pre></BDisclosureGroup>
      </template>
    </div>
    <template #footer>
      <template v-if="!result"><BButton v-if="plan" :variant="action === 'abort' ? 'danger' : 'primary'" :disabled="cannotApply" @click="apply">{{ action === 'abort' ? '确认中止' : '确认继续' }}</BButton><BButton :disabled="loading || writing || disabled" @click="prepare(true)">{{ error || plan ? '重新检查' : '检查 Git 操作' }}</BButton><BButton :disabled="writing" @click="close">取消</BButton></template>
      <BButton v-else variant="primary" @click="close">{{ result.status === 'completed' ? '完成' : '查看当前状态' }}</BButton>
    </template>
  </BSheet>
</template>
