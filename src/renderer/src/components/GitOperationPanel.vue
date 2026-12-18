<script setup lang="ts">
import { t } from '../i18n'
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
const title = computed(() => `${props.action === 'continue' ? t('继续') : t('中止')}${label.value || t(' Git 操作')}`)
const unsaved = computed(() => workspaceDirtyFiles(plan.value?.root ?? props.session.cwd, props.sessions))
const cannotApply = computed(() => props.disabled || writing.value || loading.value || !plan.value || !!plan.value.blocked || !!unsaved.value.length)
let generation = 0
let opener: HTMLElement | null = null
function returnFocus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('Git 操作失败。') }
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
      <div v-if="loading || writing" class="git-remote-loading"><BSpinner :label="writing ? t('执行 Git 操作') : t('检查 Git 操作')" size="sm" /></div>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <template v-if="result">
        <section class="sheet-card">
          <p role="status" class="git-push-result-msg" :data-status="result.status === 'completed' ? 'pushed' : 'uncertain'">{{ result.message }}</p>
          <div class="sheet-context-bar">
            <strong>{{ result.branch }}</strong>
            <code v-if="result.head" class="history-oid-chip">{{ result.head }}</code>
          </div>
          <BScrollArea v-if="result.conflicts.length" :label="t('新的冲突文件')" class="git-operation-files">
            <code v-for="path in result.conflicts" :key="path">{{ path }}</code>
          </BScrollArea>
        </section>
        <section class="sheet-card">
          <BDisclosureGroup v-model:open="recoveryOpen" :label="t('本次恢复副本')" variant="plain">
            <code class="git-recovery-path">{{ result.recoveryPath }}</code>
            <p class="muted">{{ t('保存操作前的文件、暂存内容及 Git 元数据，供手动恢复；不会自动还原。') }}</p>
          </BDisclosureGroup>
        </section>
      </template>
      <template v-else-if="plan">
        <section class="sheet-card">
          <dl class="sheet-kv-grid">
            <div><dt>{{ t('当前引用') }}</dt><dd><strong>{{ plan.fromRef?.replace('refs/heads/', '') || t('分离 HEAD') }}</strong> <code class="history-oid-chip">{{ plan.fromOid }}</code></dd></div>
            <div v-if="action === 'abort'"><dt>{{ t('还原目标') }}</dt><dd><strong>{{ plan.targetRef?.replace('refs/heads/', '') || t('分离 HEAD') }}</strong> <code class="history-oid-chip">{{ plan.targetOid }}</code></dd></div>
            <div class="sheet-kv-wide"><dt>{{ t('仓库目录') }}</dt><dd><code>{{ plan.root }}</code></dd></div>
          </dl>
          <p class="muted" v-if="action === 'continue'">{{ t('提交当前暂存内容并继续原生 Git 操作；可能进入下一处冲突，沿用仓库提交说明、钩子和签名。') }}</p>
          <p class="muted" v-else>{{ t('中止会还原文件与暂存区，已编辑的冲突结果可能被移除；执行前会保存本地恢复副本。') }}</p>
        </section>
        <p v-if="plan.blocked" class="inspection-error" role="alert">{{ plan.blocked }}</p>
        <p v-if="unsaved.length" class="inspection-error" role="alert">{{ t('有') }} {{ unsaved.length }} {{ t('个未保存草稿，请先保存或放弃。') }}</p>
        <section v-if="plan.files.length" class="sheet-card sheet-card-flush">
          <BScrollArea :label="t('操作涉及的文件')" class="git-operation-files">
            <div v-for="file in plan.files" :key="file.path">
              <code>{{ file.path }}</code>
              <span class="sheet-pill" :data-tone="file.conflict ? 'danger' : 'neutral'">{{ file.conflict ? t('冲突') : file.index !== ' ' ? t('已暂存') : file.worktree !== ' ' ? t('未暂存') : action === 'abort' ? t('还原') : t('后续提交') }}</span>
            </div>
          </BScrollArea>
        </section>
        <section v-if="plan.commits.length" class="sheet-card">
          <BDisclosureGroup v-model:open="commitsOpen" :label="t('涉及的提交')" variant="plain">
            <div v-for="commit in plan.commits" :key="commit.oid" class="git-operation-commit">
              <code class="history-commit-sha">{{ commit.oid.slice(0, 12) }}</code>
              <span>{{ commit.subject }}</span>
            </div>
          </BDisclosureGroup>
        </section>
        <section v-if="plan.message && action === 'continue'" class="sheet-card">
          <BDisclosureGroup v-model:open="messageOpen" :label="t('原生提交说明')" variant="plain">
            <pre class="git-operation-message">{{ plan.message }}</pre>
          </BDisclosureGroup>
        </section>
      </template>
    </div>
    <template #footer>
      <template v-if="!result">
        <BButton :disabled="writing" @click="close">{{ t('取消') }}</BButton>
        <BButton variant="secondary" :disabled="loading || writing || disabled" @click="prepare(true)">{{ error || plan ? t('重新检查') : t('检查 Git 操作') }}</BButton>
        <BButton v-if="plan" :variant="action === 'abort' ? 'danger' : 'primary'" :disabled="cannotApply" @click="apply">{{ action === 'abort' ? t('确认中止') : t('确认继续') }}</BButton>
      </template>
      <BButton v-else variant="primary" @click="close">{{ result.status === 'completed' ? t('完成') : t('查看当前状态') }}</BButton>
    </template>
  </BSheet>
</template>
