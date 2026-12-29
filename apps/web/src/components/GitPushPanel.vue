<script setup lang="ts">
import { t } from '../i18n'
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BScrollArea, BSelectButton, BSheet, BSpinner, BTextField } from '@buddy-ui/vue'
import { FolderGit2, GitBranch, Upload } from '@lucide/vue'
import type { WorkspaceContext } from '@kona/shared/workspace'
import type { GitRemoteState } from '@kona/shared/git-remotes'
import type { GitPushPlan, GitPushResult } from '@kona/shared/git-push'
const props = defineProps<{ open: boolean; session: WorkspaceContext; state: GitRemoteState; sourceRef: string; initialRemote: string; initialTarget: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; finished: [value: GitPushResult] }>()
const remote = ref(''), target = ref(''), plan = ref<GitPushPlan | null>(null), result = ref<GitPushResult | null>(null)
const checking = ref(false), writing = ref(false), error = ref(''), requestId = ref(''), owner = ref(''), now = ref(Date.now())
const busy = computed(() => checking.value || writing.value)
const expired = computed(() => !!plan.value && now.value >= plan.value.expiresAt)
const cannotApply = computed(() => busy.value || !plan.value || !!plan.value.blocked || expired.value || !!result.value)
const address = computed(() => props.state.remotes.find(value => value.name === remote.value)?.push.map(value => value.label).join('\n'))
const repoName = computed(() => props.state.root.split(/[\\/]/).filter(Boolean).pop() || props.state.root)
const kind = computed(() => plan.value ? ({ new: t('新建远端分支'), 'fast-forward': t('快进推送'), equal: t('无需推送'), behind: t('本地落后'), diverged: t('分支已分叉'), unknown: t('无法确认提交关系') })[plan.value.kind] : '')
let generation = 0, opener: HTMLElement | null = null, timer: ReturnType<typeof setInterval> | undefined
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : t('推送检查失败，请重新检查。') }
function returnFocus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function discard(id = requestId.value, sessionId = owner.value) { if (id && sessionId) await window.desktop!.discardGitPush(sessionId, id).catch(() => {}) }
function reset() {
  generation++; void discard(); requestId.value = ''; plan.value = null; result.value = null; error.value = ''; checking.value = false
}
async function prepare() {
  if (busy.value || !remote.value || !target.value.trim()) return
  const old = requestId.value, previousOwner = owner.value, seq = ++generation, id = props.session.id, request = crypto.randomUUID()
  await discard(old, previousOwner)
  if (seq !== generation) return
  requestId.value = request; owner.value = id; plan.value = null; result.value = null; error.value = ''; checking.value = true
  try {
    const state = await window.desktop!.gitRemotes(id), branch = state.branches.find(value => !value.remote && value.ref === props.sourceRef)
    if (seq !== generation) return
    if (!branch) throw new Error(t('本地分支已不存在，请重新选择。'))
    const value = await window.desktop!.prepareGitPush(id, request, { revision: state.revision, ref: branch.ref, tip: branch.oid, remote: remote.value, remoteRef: `refs/heads/${target.value.trim()}` })
    if (seq !== generation) { await discard(request, id); return }
    plan.value = value; now.value = Date.now()
  } catch (cause) { if (seq === generation) error.value = failure(cause) }
  finally { if (seq === generation) checking.value = false }
}
async function apply() {
  const value = plan.value
  if (!value || cannotApply.value) return
  const seq = generation, id = owner.value; writing.value = true; error.value = ''; requestId.value = ''
  try {
    const outcome = await window.desktop!.applyGitPush(id, value.id)
    if (seq === generation) result.value = outcome
    emit('finished', outcome)
  } catch (cause) { if (seq === generation) { error.value = failure(cause); plan.value = null } }
  finally { writing.value = false }
}
function close() { if (!writing.value) { reset(); emit('update:open', false) } }
watch([remote, target], () => { if (!writing.value) reset() })
watch([() => props.open, () => props.session.id, () => props.sourceRef], () => {
  reset()
  if (props.open) { opener = document.activeElement instanceof HTMLElement ? document.activeElement : null; remote.value = props.initialRemote || props.state.remotes[0]?.name || ''; target.value = props.initialTarget.replace(/^refs\/heads\//, '') || props.sourceRef.replace(/^refs\/heads\//, '') }
}, { immediate: true })
onMounted(() => { timer = setInterval(() => { now.value = Date.now() }, 1000) })
onUnmounted(() => { generation++; void discard(); if (timer) clearInterval(timer) })
</script>
<template>
  <BSheet :open="open" :title="t('推送分支')" description="" side="right" :close-on-outside="!writing" class="git-push-panel" @update:open="!$event && close()" @close-auto-focus="returnFocus">
    <div class="git-push-content">
      <div class="sheet-context-bar git-push-source">
        <span class="sheet-context-primary"><GitBranch aria-hidden="true" /><strong>{{ sourceRef.replace(/^refs\/heads\//, '') }}</strong></span>
        <span class="sheet-context-secondary" :aria-description="state.root"><FolderGit2 aria-hidden="true" /><span>{{ repoName }}</span></span>
      </div>
      <section class="sheet-card">
        <div class="git-push-fields">
          <BSelectButton v-model="remote" :label="t('推送远程')" :options="state.remotes.map(value => ({ value: value.name, label: value.name }))" :disabled="busy" />
          <BTextField v-model="target" :label="t('远端分支')" :disabled="busy" />
        </div>
        <code v-if="plan?.address || address" class="git-push-address">{{ plan?.address || address }}</code>
        <p v-if="!plan && !result" class="muted">{{ t('检查会连接此推送地址，必要时下载提交对象；确认后才推送已提交内容。') }}</p>
      </section>
      <div v-if="busy" class="git-remote-loading"><BSpinner :label="writing ? t('正在推送并核对结果') : t('正在检查真实远端')" size="sm" /></div>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <template v-if="plan">
        <section :aria-label="t('推送预览')" class="sheet-card git-push-preview">
          <div class="sheet-card-head">
            <span class="sheet-card-title"><Upload aria-hidden="true" /><strong>{{ kind }}</strong></span>
            <span v-if="plan.ahead !== null" class="sheet-pill" :data-tone="plan.ahead > 0 ? 'accent' : 'neutral'">{{ plan.kind === 'new' ? t('分支包含') : t('待推送') }} {{ plan.ahead }} {{ t('条提交') }}<template v-if="plan.behind">{{ t('，远端独有') }} {{ plan.behind }} {{ t('条') }}</template></span>
          </div>
          <dl class="sheet-kv-grid">
            <div><dt>{{ t('远端目标') }}</dt><dd>{{ plan.remote }} · {{ plan.remoteRef.replace(/^refs\/heads\//, '') }}</dd></div>
            <div><dt>{{ t('检查时远端提交') }}</dt><dd><code class="history-oid-chip">{{ plan.remoteOid ? plan.remoteOid.slice(0, 12) : t('分支尚不存在') }}</code></dd></div>
            <div class="sheet-kv-wide"><dt>{{ t('本次推送提交') }}</dt><dd><code>{{ plan.tip }}</code></dd></div>
          </dl>
          <p v-if="plan.blocked" role="status" class="git-remote-banner">{{ plan.blocked }}</p>
          <p v-if="plan.prePushHook" class="muted">{{ t('确认时会运行本地 pre-push 钩子。') }}</p>
          <p v-if="expired && !result" role="status" class="git-remote-banner">{{ t('检查已过期，请重新检查。') }}</p>
        </section>
        <BScrollArea v-if="plan.commits.length && !result" :label="t('本次推送提交列表')" class="git-push-commits">
          <div v-for="commit in plan.commits" :key="commit.oid" class="git-push-commit-row">
            <strong>{{ commit.subject || t('（无提交说明）') }}</strong>
            <code class="history-commit-sha">{{ commit.oid.slice(0, 12) }}</code>
          </div>
          <p v-if="plan.capped" class="muted git-push-capped">{{ t('仅列出前 50 条，推送范围为上方完整提交区间。') }}</p>
        </BScrollArea>
      </template>
      <section v-if="result" :aria-label="t('推送结果')" class="sheet-card git-push-result">
        <p :role="result.status === 'pushed' ? 'status' : 'alert'" class="git-push-result-msg" :data-status="result.status">{{ result.message }}</p>
        <code v-if="result.remoteOid" class="history-oid-chip">{{ result.remoteOid }}</code>
        <p v-if="result.localChanged" role="alert" class="git-remote-banner">{{ t('推送期间本地内容发生变化，请检查文件与任务验收状态。') }}</p>
      </section>
    </div>
    <template #footer>
      <BButton :disabled="writing" @click="close">{{ checking ? t('取消检查') : result ? t('关闭') : t('取消') }}</BButton>
      <BButton v-if="!result || result.status !== 'pushed'" variant="secondary" :disabled="busy || !remote || !target.trim()" @click="prepare">{{ plan || error || result ? t('重新检查推送') : t('连接并检查') }}</BButton>
      <BButton v-if="plan && !plan.blocked && !result" variant="primary" :disabled="cannotApply" @click="apply">{{ plan.kind === 'new' ? t('确认新建并推送') : t('确认推送') }}</BButton>
    </template>
  </BSheet>
</template>
