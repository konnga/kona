<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { BButton, BScrollArea, BSelectButton, BSheet, BSpinner } from '@buddy-ui/vue'
import { workspaceProjectId, type WorkspaceContext } from '../../../shared/workspace'
import type { GitCommit } from '../../../shared/git-history'
import type { GitOutgoingPage, GitRemoteState } from '../../../shared/git-remotes'
import GitPushPanel from './GitPushPanel.vue'
import PullRequestPanel from './PullRequestPanel.vue'
const props = defineProps<{ open: boolean; session: WorkspaceContext; initialRef: string }>()
const emit = defineEmits<{ 'update:open': [value: boolean]; inspect: [ref: string, commit: GitCommit] }>()
const state = ref<GitRemoteState | null>(null), selectedRef = ref(''), page = ref<GitOutgoingPage | null>(null), commits = ref<GitCommit[]>([])
const loading = ref(false), reading = ref(false), error = ref(''), stale = ref(false)
const pushOpen = ref(false)
const prOpen = ref(false)
const local = computed(() => state.value?.branches.filter(branch => !branch.remote) ?? [])
const branch = computed(() => local.value.find(branch => branch.ref === selectedRef.value))
let generation = 0, readGeneration = 0, checking = false, timer: ReturnType<typeof setInterval> | undefined, opener: HTMLElement | null = null
function failure(value: unknown) { return value instanceof Error ? value.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : '读取本机远程信息失败。' }
function returnFocus(event: Event) { if (opener?.isConnected) { event.preventDefault(); opener.focus() } }
async function load(more = false) {
  const id = props.session.id, current = state.value, value = branch.value, seq = ++readGeneration
  if (!current || !value || stale.value) return
  if (!more) { page.value = null; commits.value = [] }
  reading.value = true; error.value = ''
  try {
    const result = await window.desktop!.gitOutgoing(id, { ref: value.ref, tip: value.oid, revision: current.revision, offset: more ? page.value?.nextOffset ?? 0 : 0 })
    if (seq !== readGeneration) return
    page.value = result; commits.value = more ? [...commits.value, ...result.commits] : result.commits
  } catch (value) { if (seq === readGeneration) { error.value = failure(value); stale.value = true } }
  finally { if (seq === readGeneration) reading.value = false }
}
async function refresh() {
  const id = props.session.id, seq = ++generation
  readGeneration++; loading.value = true; reading.value = false; error.value = ''; page.value = null; commits.value = []
  try {
    const value = await window.desktop!.gitRemotes(id)
    if (seq !== generation) return
    state.value = value; stale.value = false
    if (!value.branches.some(branch => !branch.remote && branch.ref === selectedRef.value)) selectedRef.value = value.currentRef && value.branches.some(branch => branch.ref === value.currentRef) ? value.currentRef : local.value[0]?.ref ?? ''
    if (selectedRef.value) await load()
  } catch (value) { if (seq === generation) { error.value = failure(value); stale.value = true } }
  finally { if (seq === generation) loading.value = false }
}
async function check() {
  if (!props.open || pushOpen.value || prOpen.value || document.hidden || loading.value || reading.value || checking || stale.value || !state.value?.isGit) return
  const seq = generation; checking = true
  try { const value = await window.desktop!.gitRemotes(props.session.id); if (seq === generation && value.revision !== state.value?.revision) stale.value = true }
  catch { if (seq === generation) stale.value = true }
  finally { checking = false }
}
function chooseCommit(commit: GitCommit) { if (!reading.value && !loading.value) emit('inspect', selectedRef.value, commit) }
watch([() => props.open, () => props.session.id], () => {
  generation++; readGeneration++; pushOpen.value = false; prOpen.value = false; state.value = null; page.value = null; commits.value = []; error.value = ''; stale.value = false; loading.value = false; reading.value = false; selectedRef.value = props.initialRef
  if (props.open) { opener = document.activeElement instanceof HTMLElement ? document.activeElement : null; void refresh() }
}, { immediate: true })
onMounted(() => { timer = setInterval(() => void check(), 5000); window.addEventListener('focus', check) })
onUnmounted(() => { generation++; readGeneration++; if (timer) clearInterval(timer); window.removeEventListener('focus', check) })
</script>
<template>
  <BSheet :open="open" title="远程与待推送" description="" side="right" class="git-remote-panel" @update:open="emit('update:open', $event)" @close-auto-focus="returnFocus">
    <div class="git-remote-content">
      <div class="git-toolbar"><code>{{ state?.root || session.cwd }}</code><BButton size="sm" :disabled="loading || reading" @click="refresh">刷新远程信息</BButton></div>
      <p class="muted">根据本机配置与已有远程引用计算，未连接远端。</p>
      <p v-if="error" class="inspection-error" role="alert">{{ error }}</p>
      <p v-if="stale" role="status" class="git-notice">引用或远程配置已变化，请刷新。下方保留原检查结果。</p>
      <BSpinner v-if="loading && !state" label="读取远程信息" />
      <p v-else-if="state && !state.isGit" class="muted">当前目录不属于 Git 仓库。</p>
      <div v-else-if="state?.isGit" class="git-remote-layout">
        <BScrollArea label="已配置远程" class="git-remote-list">
          <section v-for="remote in state.remotes" :key="remote.name" :aria-label="`远程 ${remote.name}`" class="git-remote-item">
            <h3>{{ remote.name }}</h3>
            <template v-if="remote.sameAddresses"><code v-for="(url, index) in remote.fetch" :key="index">{{ url.label }}</code></template>
            <dl v-else><dt>获取</dt><dd v-for="(url, index) in remote.fetch" :key="`fetch-${index}`"><code>{{ url.label }}</code></dd><dt>推送</dt><dd v-for="(url, index) in remote.push" :key="`push-${index}`"><code>{{ url.label }}</code></dd></dl>
            <p v-if="remote.fetchProblem" class="muted">{{ remote.fetchProblem }}</p><p v-if="remote.pushProblem && remote.pushProblem !== remote.fetchProblem" class="muted">{{ remote.pushProblem }}</p>
          </section>
          <p v-if="!state.remotes.length" class="muted">尚未配置远程。</p>
        </BScrollArea>
        <section class="git-outgoing" aria-label="待推送检查">
          <BSelectButton v-if="local.length" v-model="selectedRef" label="本地分支" :options="local.map(branch => ({ value: branch.ref, label: branch.name }))" :disabled="loading || reading || stale" @update:model-value="load()" />
          <p v-else class="muted">{{ state.head ? '分离 HEAD，没有可选择的本地分支。' : '尚无本地提交。' }}</p>
          <BSpinner v-if="reading" label="读取待推送提交" />
          <template v-if="page">
            <dl class="git-outgoing-target"><template v-if="page.upstream"><dt>上游</dt><dd>{{ page.upstream.remote }} · {{ page.upstream.remoteRef.replace('refs/heads/', '') }}</dd></template><template v-if="page.target"><dt>推送目标</dt><dd>{{ page.target.remote }} · {{ page.target.remoteRef.replace('refs/heads/', '') }}</dd><dt>本机目标引用</dt><dd><code>{{ page.target.trackingRef || '未找到映射' }}</code><code v-if="page.target.oid">{{ page.target.oid }}</code></dd></template><template v-else-if="page.pushRemote"><dt>推送远程</dt><dd>{{ page.pushRemote }}</dd></template></dl>
            <p v-if="page.upstreamProblem" class="muted">{{ page.upstreamProblem }}</p>
            <p v-if="page.reason" class="git-notice" role="status">{{ page.reason }}</p>
            <template v-else>
              <div class="git-outgoing-counts"><strong>待推送 {{ page.ahead }}</strong><span>本机目标独有 {{ page.behind }}</span></div>
              <p v-if="page.status === 'diverged'" class="git-notice">双方都有独有提交，当前本机比较不是快进关系。</p>
              <BScrollArea label="待推送提交" class="git-outgoing-commits"><BButton v-for="commit in commits" :key="commit.oid" variant="ghost" class="history-commit" :disabled="loading || reading" :aria-label="`查看待推送提交 ${commit.oid.slice(0, 12)} ${commit.subject}`" @click="chooseCommit(commit)"><strong>{{ commit.subject || '（无提交说明）' }}</strong><span><code>{{ commit.oid.slice(0, 12) }}</code> · {{ commit.author }} · {{ new Date(commit.authoredAt).toLocaleString('zh-CN') }}</span></BButton><p v-if="!commits.length" class="muted">本地没有该目标缓存之外的提交。</p></BScrollArea>
              <BButton v-if="page.nextOffset !== null" size="sm" :disabled="loading || reading || stale" @click="load(true)">加载更多待推送提交</BButton>
              <p v-if="page.capped" class="muted">已显示 10000 条，请在原工具检查完整范围。</p>
            </template>
          </template>
        </section>
      </div>
    </div>
    <template #footer><BButton v-if="branch && state?.remotes.length" variant="primary" :disabled="loading || reading || stale || session.archived || ['starting', 'running', 'awaiting', 'stopping'].includes(session.state)" @click="pushOpen = true">检查推送</BButton><BButton v-if="branch && workspaceProjectId(session.id) === null" :disabled="loading || reading || session.archived" @click="prOpen = true">Pull Request</BButton><BButton @click="emit('update:open', false)">关闭</BButton></template>
  </BSheet>
  <GitPushPanel v-if="state" v-model:open="pushOpen" :session="session" :state="state" :source-ref="selectedRef" :initial-remote="page?.target?.remote || page?.pushRemote || ''" :initial-target="page?.target?.remoteRef || selectedRef" />
  <PullRequestPanel v-if="workspaceProjectId(session.id) === null" v-model:open="prOpen" :session="session" :initial-ref="selectedRef" />
</template>
